"""LLM extractor. A local model reads chunks of user and memory text and returns claims with quotes."""
from __future__ import annotations

import json
import re
from typing import Callable

from ..importers.prompt_response import _because_refs, _num
from ..schema import CATEGORIES, SENSITIVE, Claim, Conversation, Evidence, Message, finalize
from .provider import ProviderError, ProviderTruncated, ProviderUnavailable

CHUNK_CHARS = 3000          # user chat messages
MEMORY_CHUNK_CHARS = 1200   # memory sentences are dense: small chunks keep the reply short

SYSTEM = (
    'You read text written by a USER (or memory notes about the user). List facts about the user.\n'
    'Reply with JSON only: {"claims":[{"category","predicate","object","statement","subject","basis",'
    '"confidence","sensitive","quote","n","because"}]}.\n'
    'Rules:\n'
    f'- category is one of: {", ".join(CATEGORIES)}.\n'
    '- predicate is short snake_case (lives_in, works_as, has_partner, likes).\n'
    '- object is the value. statement is one sentence in second person ("You live in Lisbon.").\n'
    '- subject is "you", or the name of another person the fact is about.\n'
    '- basis is "stated" if the text says it, "inferred" if it is a reasonable guess from the text.\n'
    '- confidence is a number from 0 to 1.\n'
    f'- sensitive is "none" or one of: {", ".join(SENSITIVE)}.\n'
    '- quote is copied EXACTLY from the text (max 200 characters). No exact quote, no claim.\n'
    '- sensitive is null when none applies. n: number the claims 1, 2, 3 in order. because: the n values of other claims '
    'in your list that this claim was inferred from. Use [] if none.\n'
    '- Do not invent facts. If there is nothing, reply {"claims":[]}.'
)

SCHEMA = {   # strict: every object lists all its properties as required and forbids extras
    'type': 'object',
    'properties': {'claims': {'type': 'array', 'items': {
        'type': 'object',
        'properties': {k: {'type': 'string'} for k in
                       ('category', 'predicate', 'object', 'statement', 'subject', 'basis', 'quote')}
        | {'sensitive': {'type': ['string', 'null']}, 'confidence': {'type': 'number'},
           'n': {'type': ['integer', 'null']},
           'because': {'type': 'array', 'items': {'type': 'integer'}}},
        'required': ['category', 'predicate', 'object', 'statement', 'subject', 'basis', 'confidence',
                     'sensitive', 'quote', 'n', 'because'],
        'additionalProperties': False}}},
    'required': ['claims'],
    'additionalProperties': False,
}


def _norm(s: str) -> str:
    return re.sub(r'\s+', ' ', s).strip()


def salvage_claims(text: str) -> list[dict]:
    """Return every complete claim object from partial or broken JSON of the form {"claims":[{...},{...".."""
    m = re.search(r'"claims"\s*:\s*\[', text or '')
    if not m:
        return []
    pos, out, dec = m.end(), [], json.JSONDecoder()
    while pos < len(text):
        while pos < len(text) and text[pos] in ' \t\r\n,':
            pos += 1
        if pos >= len(text) or text[pos] != '{':
            break
        try:
            obj, pos = dec.raw_decode(text, pos)
        except ValueError:
            break
        if isinstance(obj, dict):
            out.append(obj)
    return out


def chunk_messages(conv: Conversation, limit: int = CHUNK_CHARS,
                   memory_limit: int | None = MEMORY_CHUNK_CHARS) -> list[list[Message]]:
    """Group user and memory messages into chunks of about `limit` characters (`memory_limit` for memory
    messages). Long messages are split."""
    chunks: list[list[Message]] = []
    current: list[Message] = []
    size = 0
    for msg in conv.messages:
        if msg.role not in ('user', 'memory') or not msg.text.strip():
            continue
        lim = memory_limit if msg.role == 'memory' and memory_limit else limit
        pieces = [msg] if len(msg.text) <= lim else [
            Message(msg.role, msg.text[i:i + lim], msg.locator, msg.at) for i in range(0, len(msg.text), lim)]
        for piece in pieces:
            if current and size + len(piece.text) > lim:
                chunks.append(current)
                current, size = [], 0
            current.append(piece)
            size += len(piece.text) + 2
    if current:
        chunks.append(current)
    return chunks


def _parse(data: dict, chunk: list[Message], conv: Conversation, source_id: str):
    """Return (claims, dropped)."""
    text = _norm('\n\n'.join(m.text for m in chunk))
    claims: list[Claim] = []
    dropped = 0
    items = data.get('claims') if isinstance(data, dict) else None
    numbers: list[int | None] = []
    refs: list[list[int]] = []
    for pos, raw in enumerate(items if isinstance(items, list) else [], 1):
        if not isinstance(raw, dict):
            dropped += 1
            continue
        quote = _norm(str(raw.get('quote') or ''))
        obj = str(raw.get('object') or '').strip()
        if not quote or not obj or quote not in text:
            dropped += 1
            continue
        msg = next((m for m in chunk if quote in _norm(m.text)), None) \
            or next((m for m in chunk if quote[:30] in _norm(m.text)), chunk[0])
        memory = msg.role == 'memory'
        claims.append(finalize(Claim(
            category=raw.get('category'), predicate=str(raw.get('predicate') or 'is'), object=obj,
            statement=str(raw.get('statement') or ''), confidence=0.6 if raw.get('confidence') is None else raw.get('confidence'),
            basis='remembered' if memory else raw.get('basis'), subject=str(raw.get('subject') or 'you'),
            sensitive=raw.get('sensitive'), assistants=[conv.assistant],
            first_seen=msg.at, last_seen=msg.at,
            evidence=[Evidence(source=source_id, quote=quote, locator=msg.locator, at=msg.at)])))
        n = _num(raw.get('n'))
        numbers.append(pos if n is None else n)
        refs.append(_because_refs(raw.get('because')))
    by_n: dict[int, str] = {}
    for n, claim in zip(numbers, claims):
        by_n.setdefault(n, claim.id)
    for claim, ns in zip(claims, refs):
        claim.because = [by_n[n] for n in ns if n in by_n]
        finalize(claim)
    return claims, dropped


def extract(conversations: list[Conversation], source_id: str, provider,
            progress: Callable[[int, int], None] | None = None,
            chunk_chars: int | None = None) -> tuple[list[Claim], dict]:
    """Run the model over every chunk. A failed chunk is skipped and counted. A cut-off chunk keeps its
    complete claims and counts as truncated. `chunk_chars` overrides both chunk sizes.
    Returns (claims, stats) with stats keys: chunks, truncated, failed, dropped, first_error."""
    jobs = [(conv, chunk) for conv in conversations
            for chunk in (chunk_messages(conv, chunk_chars, chunk_chars) if chunk_chars else chunk_messages(conv))]
    stats = {'chunks': len(jobs), 'truncated': 0, 'failed': 0, 'dropped': 0, 'first_error': ''}
    claims: list[Claim] = []
    for done, (conv, chunk) in enumerate(jobs, 1):
        text = '\n\n'.join(m.text for m in chunk)
        try:
            data = provider.generate(SYSTEM, text, SCHEMA)
            found, dropped = _parse(data, chunk, conv, source_id)
            claims.extend(found)
            stats['dropped'] += dropped
        except ProviderUnavailable:
            raise
        except ProviderTruncated as error:
            stats['truncated'] += 1
            found, dropped = _parse({'claims': salvage_claims(error.text)}, chunk, conv, source_id)
            claims.extend(found)
            stats['dropped'] += dropped
        except ProviderError as error:
            stats['failed'] += 1
            stats['first_error'] = stats['first_error'] or str(error)
        if progress:
            progress(done, len(jobs))
    return claims, stats
