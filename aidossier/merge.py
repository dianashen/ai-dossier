"""Merge claims that share a claim_key. Mirrors mergeClaims in web/app.js. See docs/SPEC.md."""
from __future__ import annotations

import copy
from collections import defaultdict

from .schema import Claim, claim_id, claim_key, normalize

SINGLE_VALUED = {'lives_in', 'works_as', 'works_at', 'age', 'has_partner', 'named', 'studies_at'}
_BASIS_RANK = {'remembered': 3, 'stated': 2, 'inferred': 1}
MAX_EVIDENCE = 8
CONFIDENCE_CAP = 0.99


def merge_confidence(values: list[float]) -> float:
    miss = 1.0
    for c in values:
        miss *= 1 - c
    return round(min(CONFIDENCE_CAP, 1 - miss), 2)


def _merge_group(group: list[Claim]) -> Claim:
    best = max(group, key=lambda c: c.confidence)  # max() keeps the first on ties
    out = copy.deepcopy(group[0])
    out.statement = best.statement
    out.confidence = merge_confidence([c.confidence for c in group])
    out.basis = max((c.basis for c in group), key=lambda b: _BASIS_RANK.get(b, 0))
    out.sensitive = next((c.sensitive for c in group if c.sensitive), None)
    out.verdict = next((c.verdict for c in group if c.verdict), None)
    surprises = [c.surprise for c in group if c.surprise is not None]
    out.surprise = max(surprises) if surprises else None
    out.insight = any(c.insight for c in group)
    out.reflection = next((c.reflection for c in group if c.reflection), None)
    out.assistants = sorted({a for c in group for a in c.assistants})
    firsts = [c.first_seen for c in group if c.first_seen]
    lasts = [c.last_seen for c in group if c.last_seen]
    out.first_seen = min(firsts) if firsts else None
    out.last_seen = max(lasts) if lasts else None
    seen, evidence = set(), []
    for c in group:
        for e in c.evidence:
            if (e.source, e.quote) not in seen:
                seen.add((e.source, e.quote))
                evidence.append(copy.deepcopy(e))
    out.evidence = evidence[:MAX_EVIDENCE]
    out.because = sorted({b for c in group for b in c.because})
    out.id = claim_id(out)
    return out


def merge_claims(claims: list[Claim]) -> list[Claim]:
    groups: dict[str, list[Claim]] = defaultdict(list)
    for c in claims:
        groups[claim_key(c)].append(c)
    merged = [_merge_group(g) for g in groups.values()]
    ids = {c.id for c in merged}
    for c in merged:
        c.because = [b for b in c.because if b in ids and b != c.id]
    return merged


def find_contradictions(claims: list[Claim]) -> list[dict]:
    """Return one entry per (subject, category, predicate) that has several objects and a single-valued predicate.
    Entry: {"subject", "category", "predicate", "claims": [oldest ... newest by last_seen]}."""
    groups: dict[tuple, list[Claim]] = defaultdict(list)
    for c in claims:
        if c.predicate in SINGLE_VALUED:
            groups[(normalize(c.subject) or 'you', c.category, c.predicate)].append(c)
    out = []
    for (subject, category, predicate), group in groups.items():
        if len({normalize(c.object) for c in group}) > 1:
            group = sorted(group, key=lambda c: c.last_seen or '')
            out.append({'subject': subject, 'category': category, 'predicate': predicate, 'claims': group})
    return out
