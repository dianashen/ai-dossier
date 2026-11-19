"""An `aidossier-prompt/1` reply saved as .json, .txt, or .md."""
from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

from ..profile import normalize_profile
from ..schema import ASSISTANTS, Claim, Evidence, ImportResult, Source, assistant_from_name, coerce_basis, finalize, normalize

FENCE = re.compile(r'```[ \t]*(?:json|JSON)?[ \t]*\r?\n(.*?)```', re.DOTALL)
TRAILING_COMMA = re.compile(r',\s*([}\]])')
MAX_BYTES = 5_000_000


def _loads(text: str) -> Any:
    text = text.strip().lstrip('﻿')
    try:
        return json.loads(text)
    except ValueError:
        return json.loads(TRAILING_COMMA.sub(r'\1', text))


def _scan(text: str) -> Any:
    dec = json.JSONDecoder()
    for m in re.finditer(r'[\[{]', text):
        try:
            val, _ = dec.raw_decode(text[m.start():])
        except ValueError:
            continue
        if _usable(val):
            return val
    return None


def _usable(val: Any) -> bool:
    return (isinstance(val, dict) and isinstance(val.get('claims'), list)) or \
        (isinstance(val, list) and any(isinstance(x, dict) for x in val))


def extract_json(text: str) -> Any:
    """Return a dict with 'claims' or a list of claim dicts, or raise ValueError."""
    candidates = [text] + FENCE.findall(text)
    for cand in candidates:
        try:
            val = _loads(cand)
        except ValueError:
            continue
        if _usable(val):
            return val
    for cand in candidates[1:] + [text]:
        val = _scan(cand)
        if val is None:
            try:
                val = _scan(TRAILING_COMMA.sub(r'\1', cand))
            except Exception:
                val = None
        if val is not None:
            return val
    raise ValueError('No aidossier-prompt JSON found in the text.')


def _month_to_iso(value: Any) -> str | None:
    if not isinstance(value, str):
        return None
    m = re.match(r'^\s*(\d{4})-(\d{2})(?:-(\d{2}))?', value)
    if not m:
        return None
    return f'{m.group(1)}-{m.group(2)}-{m.group(3) or "01"}T00:00:00Z'


def _assistant(value: Any) -> str | None:
    if not isinstance(value, str) or '|' in value:
        return None
    n = normalize(value)
    return next((a for a in ASSISTANTS[:-1] if a in n), 'other' if n == 'other' else None)


def _s(value: Any) -> str:
    return value.strip() if isinstance(value, str) else ('' if value is None else str(value))


def _num(value: Any) -> int | None:
    """Accept 3, 3.0, "3", "#3", " # 3 ". Anything else is None."""
    if isinstance(value, bool):
        return None
    if isinstance(value, float):
        return int(value) if value.is_integer() else None
    if isinstance(value, int):
        return value
    if isinstance(value, str):
        m = re.fullmatch(r'\s*#?\s*(\d+)\s*', value)
        return int(m.group(1)) if m else None
    return None


def _because_refs(value: Any) -> list[int]:
    if not isinstance(value, list):
        value = [] if value is None else [value]
    return [n for n in (_num(v) for v in value) if n is not None]


_SHARED_SOURCE = re.compile(
    r'\b(upload|uploaded|uploads|attached|attachment|attachments|file|files|document|documents|pdf|pdfs|'
    r'resume|resumes|cv|spreadsheet|spreadsheets|slides|deck|you shared|you pasted)\b')


def relabel_basis(basis, why: str):
    """An 'inferred' claim whose reason cites a file the user shared is really 'stated'.
    Mirror: relabelBasis() in web/app.js. Matching runs on schema.normalize(why)."""
    if coerce_basis(basis) == 'inferred' and why and _SHARED_SOURCE.search(normalize(why)):
        return 'stated'
    return basis


def parse_prompt_reply(text: str, source_id: str, assistant_hint: str | None = None) -> list[Claim]:
    data = extract_json(text)
    raw = data.get('claims') if isinstance(data, dict) else data
    assistant = (_assistant(data.get('assistant')) if isinstance(data, dict) else None) \
        or _assistant(assistant_hint) or 'other'
    claims: list[Claim] = []
    numbers: list[int] = []
    refs: list[list[int]] = []
    for i, c in enumerate(raw):
        if not isinstance(c, dict):
            continue
        obj, statement = _s(c.get('object')), _s(c.get('statement'))
        predicate = _s(c.get('predicate'))
        if not obj and not statement:
            continue
        if not obj:
            obj = statement
        if not statement:
            statement = f"You {predicate.replace('_', ' ') or 'are'} {obj}."
        why = _s(c.get('why')) or _s(c.get('reason'))
        ev = [Evidence(source=source_id, quote=why, locator=f'prompt/claim/{i}')] if why else []
        first = _month_to_iso(c.get('first_noticed'))
        claims.append(finalize(Claim(
            category=c.get('category'), predicate=predicate, object=obj, statement=statement,
            confidence=c.get('confidence', 0.5), basis=relabel_basis(c.get('basis'), why), subject=_s(c.get('subject')) or 'you',
            sensitive=c.get('sensitive'), assistants=[assistant], first_seen=first, last_seen=None,
            surprise=c.get('surprise'),
            insight=c.get('insight', False), reflection=c.get('reflection'),
            evidence=ev)))
        n = _num(c.get('n'))
        numbers.append(i + 1 if n is None else n)
        refs.append(_because_refs(c.get('because')))
    by_n: dict[int, str] = {}
    for n, claim in zip(numbers, claims):
        by_n.setdefault(n, claim.id)
    for claim, ns in zip(claims, refs):
        claim.because = [by_n[n] for n in ns if n in by_n]
        finalize(claim)  # sorts, drops duplicates and self
    return claims


def _read(path: Path) -> str:
    return path.read_text('utf-8-sig', 'ignore')


def detect(path: Path) -> bool:
    if not path.is_file() or path.suffix.lower() not in ('.json', '.txt', '.md'):
        return False
    try:
        if path.stat().st_size > MAX_BYTES:
            return False
        text = _read(path)
        if not any(k in text for k in ('"claims"', 'aidossier-prompt', '"statement"')):
            return False
        data = extract_json(text)
    except (OSError, ValueError):
        return False
    return not (isinstance(data, dict) and str(data.get('format', '')).startswith('aidossier/'))


def load(path: Path, source_id: str) -> ImportResult:
    text = _read(path)
    hint = assistant_from_name(path.name)
    claims = parse_prompt_reply(text, source_id, hint)
    assistant = claims[0].assistants[0] if claims else (hint or 'other')
    source = Source(id=source_id, kind='prompt_response', assistant=assistant, label=path.name,
                    item_count=len(claims))
    data = extract_json(text)
    profile = normalize_profile(data.get('profile'), assistant, source_id) if isinstance(data, dict) else None
    return ImportResult(source=source, claims=claims, profile=profile)
