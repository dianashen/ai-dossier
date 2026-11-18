"""Keyword lexicon that flags sensitive claims. Only sets `sensitive` when the claim has none."""
from __future__ import annotations

import re

from ..schema import Claim

_LEXICON: dict[str, str] = {
    'health': r'allerg|diagnos|depress|anxi|adhd|autis|diabet|cancer|therap|medicat|pregnan|asthma|insomnia|'
              r'migraine|disorder|surgery|mental health|panic|burnout|chronic|disabilit|eating disorder|'
              r'antidepress|prescription|sobriety|alcohol|addict',
    'religion': r'christian|catholic|muslim|islam|jewish|judaism|buddhis|hindu|atheis|agnostic|church|mosque|'
                r'synagogue|prays?\b|praying|religio|spiritual|faith\b',
    'politics': r'democrat|republican|liberal|conservative|labou?r party|tory|tories|socialis|communis|'
                r'libertarian|green party|votes? for|voted|left-wing|right-wing|leans? (?:left|right)|political',
    'finances': r'salary|income|debt|mortgage|\bloans?\b|net worth|savings|paycheck|earns?\b|credit score|'
                r'bankrupt|\binvest|\$\s?\d|€\s?\d|£\s?\d|financial|broke\b|rent\b.*\$',
    'sexuality': r'\bgay\b|lesbian|bisexual|queer|transgender|\btrans\b|asexual|sexual orientation|sexuality',
    'ethnicity': r'ethnic|\brace\b|racial|\bblack\b|\bwhite\b.*\bethnic|latino|latina|hispanic|asian american',
    'legal': r'arrested|\barrests?\b|lawsuit|\bsued\b|convicted|criminal record|immigration|visa status|'
             r'deport|custody|permanent resident|green card|\bvisa\b|citizenship|naturali[sz]ation|asylum',
    'location_precise': r'\b\d{1,5}\s+[A-Za-z][\w\'.-]*(?:\s+[A-Za-z][\w\'.-]*){0,2}\s+'
                        r'(?:street|st|avenue|ave|road|rd|lane|ln|boulevard|blvd|drive|dr|way|court|ct)\b',
}
_COMPILED = {k: re.compile(v, re.I) for k, v in _LEXICON.items()}
_ORDER = ('health', 'sexuality', 'religion', 'politics', 'ethnicity', 'finances', 'legal', 'location_precise')
_CATEGORY_DEFAULT = {'health': 'health', 'finances': 'finances'}


def sensitive_kind(text: str) -> str | None:
    for kind in _ORDER:
        if _COMPILED[kind].search(text):
            return kind
    return None


def classify(claim: Claim) -> Claim:
    """Set claim.sensitive when it is None. Return the claim."""
    if claim.sensitive:
        return claim
    text = f'{claim.statement} {claim.predicate.replace("_", " ")} {claim.object}'
    kind = sensitive_kind(text)
    if kind is None and claim.category in _CATEGORY_DEFAULT:
        kind = _CATEGORY_DEFAULT[claim.category]
    claim.sensitive = kind
    return claim
