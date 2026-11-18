"""LLM extractor. A local model reads chunks of user and memory text and returns claims with quotes."""
from __future__ import annotations

from typing import Callable

from ..importers.prompt_response import _because_refs, _num
from ..schema import CATEGORIES, SENSITIVE, Claim, Conversation, Evidence, Message, finalize
from .provider import ProviderError, ProviderUnavailable

CHUNK_CHARS = 3000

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
    '- n is optional: number the claims 1, 2, 3 in order. because is optional: the n values of other claims '
    'in your list that this claim was inferred from. Use [] if none.\n'
    '- Do not invent facts. If there is nothing, reply {"claims":[]}.'
)

SCHEMA = {
    'type': 'object',
    'properties': {'claims': {'type': 'array', 'items': {
        'type': 'object',
        'properties': {k: {'type': 'string'} for k in
                       ('category', 'predicate', 'object', 'statement', 'subject', 'basis', 'sensitive', 'quote')}
        | {'confidence': {'type': 'number'}, 'n': {'type': 'integer'},
           'because': {'type': 'array', 'items': {'type': 'integer'}}},
        'required': ['category', 'predicate', 'object', 'statement', 'quote']}}},
    'required': ['claims'],
}


def chunk_messages(conv: Conversation, limit: int = CHUNK_CHARS) -> list[list[Message]]:
    """Group user and memory messages into chunks of about `limit` characters. Long messages are split."""
    chunks: list[list[Message]] = []
    current: list[Message] = []
    size = 0
    for msg in conv.messages:
        if msg.role not in ('user', 'memory') or not msg.text.strip():
            continue
        pieces = [msg] if len(msg.text) <= limit else [
            Message(msg.role, msg.text[i:i + limit], msg.locator, msg.at) for i in range(0, len(msg.text), limit)]
        for piece in pieces:
            if current and size + len(piece.text) > limit:
                chunks.append(current)
                current, size = [], 0
            current.append(piece)
            size += len(piece.text) + 2
    if current:
        chunks.append(current)
    return chunks


def _parse(data: dict, chunk: list[Message], conv: Conversation, source_id: str):
    """Return (claims, dropped)."""
    text = '\n\n'.join(m.text for m in chunk)
    claims: list[Claim] = []
    dropped = 0
    items = data.get('claims') if isinstance(data, dict) else None
    numbers: list[int | None] = []
    refs: list[list[int]] = []
    for pos, raw in enumerate(items if isinstance(items, list) else [], 1):
        if not isinstance(raw, dict):
            dropped += 1
            continue
        quote = str(raw.get('quote') or '').strip()
        obj = str(raw.get('object') or '').strip()
        if not quote or not obj or quote not in text:
            dropped += 1
            continue
        msg = next((m for m in chunk if quote in m.text), chunk[0])
        memory = msg.role == 'memory'
        claims.append(finalize(Claim(
            category=raw.get('category'), predicate=str(raw.get('predicate') or 'is'), object=obj,
            statement=str(raw.get('statement') or ''), confidence=raw.get('confidence', 0.6),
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
            progress: Callable[[int, int], None] | None = None) -> tuple[list[Claim], dict]:
    """Run the model over every chunk. A failed chunk is skipped and counted.
    Returns (claims, stats) with stats keys: chunks, failed, dropped."""
    jobs = [(conv, chunk) for conv in conversations for chunk in chunk_messages(conv)]
    stats = {'chunks': len(jobs), 'failed': 0, 'dropped': 0}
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
        except ProviderError:
            stats['failed'] += 1
        if progress:
            progress(done, len(jobs))
    return claims, stats
