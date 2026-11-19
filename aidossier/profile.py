"""Personality profile from a prompt reply: Big Five, MBTI, Enneagram. Pure, standard library only.

A profile is a plain JSON-shaped dict (one per assistant) so it round-trips through dossier.json unchanged.
Mirror: normalizeProfile() in web/app.js. See docs/SPEC.md "Personality".
"""
from __future__ import annotations

import re
from typing import Any

from .schema import clamp_confidence

BIG_FIVE = ('openness', 'conscientiousness', 'extraversion', 'agreeableness', 'neuroticism')
MBTI_AXES = {'EI': 'EI', 'SN': 'SN', 'TF': 'TF', 'JP': 'JP'}
_MBTI_TYPE = re.compile(r'^[EI][SN][TF][JP]$')


def _text(value: Any, limit: int) -> str | None:
    if not isinstance(value, str):
        return None
    value = value.strip()
    if not value or value.lower() in ('null', 'none', '...', 'n/a'):
        return None
    return value[:limit]


def _number(value: Any) -> float | None:
    if isinstance(value, bool):
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _score(value: Any) -> int | None:
    """Big Five score 0..100. A float strictly between 0 and 1 is read as a fraction (parity with JS)."""
    v = _number(value)
    if v is None:
        return None
    if isinstance(value, float) and 0 < v < 1:  # strictly between: JS cannot tell 1.0 from 1
        v *= 100
    return int(round(min(100.0, max(0.0, v))))


def _big_five(raw: Any) -> dict:
    out = {}
    if not isinstance(raw, dict):
        return out
    for key, item in raw.items():
        trait = str(key).strip().lower()
        if trait not in BIG_FIVE or not isinstance(item, dict):
            continue
        score = _score(item.get('score'))
        if score is None:
            continue
        out[trait] = {'score': score, 'confidence': clamp_confidence(item.get('confidence')),
                      'evidence': _text(item.get('evidence'), 280), 'insight': _text(item.get('insight'), 200)}
    return out


def _mbti(raw: Any) -> dict | None:
    if not isinstance(raw, dict):
        return None
    axes = {}
    for key, item in (raw.get('axes') or {}).items() if isinstance(raw.get('axes'), dict) else []:
        axis = str(key).strip().upper()
        if axis not in MBTI_AXES or not isinstance(item, dict):
            continue
        letter = str(item.get('letter') or '').strip().upper()[:1]
        if letter not in MBTI_AXES[axis]:
            continue
        strength = _number(item.get('strength'))
        strength = 50 if strength is None else int(round(min(100.0, max(50.0, strength))))
        axes[axis] = {'letter': letter, 'strength': strength, 'confidence': clamp_confidence(item.get('confidence')),
                      'evidence': _text(item.get('evidence'), 280)}
    if len(axes) == 4:
        mtype = ''.join(axes[a]['letter'] for a in ('EI', 'SN', 'TF', 'JP'))
    else:
        given = str(raw.get('type') or '').strip().upper()
        mtype = given if _MBTI_TYPE.match(given) else None
    if not mtype and not axes:
        return None
    return {'type': mtype, 'axes': axes, 'summary': _text(raw.get('summary'), 400)}


def _enneagram(raw: Any) -> dict | None:
    if not isinstance(raw, dict):
        return None
    t = _number(raw.get('type'))
    if t is None or int(t) != t or not 1 <= t <= 9:
        return None
    t = int(t)
    w = _number(raw.get('wing'))
    neighbors = {9 if t == 1 else t - 1, 1 if t == 9 else t + 1}
    wing = int(w) if w is not None and int(w) == w and int(w) in neighbors else None
    return {'type': t, 'wing': wing, 'confidence': clamp_confidence(raw.get('confidence')),
            'core_motivation': _text(raw.get('core_motivation'), 240), 'evidence': _text(raw.get('evidence'), 280),
            'growth': _text(raw.get('growth'), 240)}


def normalize_profile(raw: Any, assistant: str, source: str | None) -> dict | None:
    """Clean a reply's "profile" object. Returns None when no framework has a valid result."""
    if not isinstance(raw, dict):
        return None
    big_five = _big_five(raw.get('big_five') or raw.get('bigFive') or raw.get('big5'))
    mbti = _mbti(raw.get('mbti'))
    enneagram = _enneagram(raw.get('enneagram'))
    if not big_five and not mbti and not enneagram:
        return None
    return {'assistant': assistant or 'other', 'source': source, 'big_five': big_five, 'mbti': mbti,
            'enneagram': enneagram}


def latest_per_assistant(profiles: list[dict]) -> list[dict]:
    """One profile per assistant; a later one replaces an earlier one. Order: first appearance."""
    order, latest = [], {}
    for p in profiles:
        if not p:
            continue
        a = p.get('assistant') or 'other'
        if a not in latest:
            order.append(a)
        latest[a] = p
    return [latest[a] for a in order]
