"""Regex extractor over user and memory messages. No model needed."""
from __future__ import annotations

import re

from ..schema import Claim, Conversation, Evidence, finalize

_I = r"(?:\bI|\b(?:[Tt]he )?[Uu]ser)"
_BE = r"(?:\bI(?:['’]m| am)|\b(?:[Tt]he )?[Uu]ser is)"
_HAVE = r"(?:\bI['’]ve|\bI have|\bI was|\b(?:[Tt]he )?[Uu]ser (?:has|was))"
_MY = r"(?:\b[Mm]y|\b(?:[Tt]he )?[Uu]ser['’]s)"
_PLACE = r"[A-Z][\w'’\-]*(?:\s+[A-Z][\w'’\-]*){0,2}"
_NAME = r"[A-Z][\w'’\-]+"
_OBJ = r"[^.,;!?\n]{2,60}"
_REL = (r"wife|husband|partner|girlfriend|boyfriend|fiancee|fianc[eé]|sister|brother|mom|mother|dad|father|"
        r"daughter|son|dog|cat|parrot|rabbit")
_PARTNER = {'wife', 'husband', 'partner', 'girlfriend', 'boyfriend', 'fiancee', 'fiancé', 'fiance'}
_PETS = {'dog', 'cat', 'parrot', 'rabbit'}
_REL_ALIAS = {'mom': 'mother', 'dad': 'father'}
_CUT = re.compile(r'\s+(?:and|but|because|so|since|which|who|where|while|though|now|lately|these days|'
                  r'right now|at the moment|for work|for fun)\b.*$', re.I)
_BAD_START = re.compile(r'^(?:it|that|this|when|how|to|you|your|my|the idea)\b', re.I)
_NOT_ROLE = r"(?!(?:bit|little|big|huge|lot|fan|sucker|morning|night)\b)"

# (regex, category, predicate, statement template, sensitive)
_SPECS: list[tuple[re.Pattern, str, str, str, str | None]] = [
    (re.compile(rf"{_I}\s+(?i:just |recently )?(?i:live|lives|moved|relocated)\s+(?i:in|to)\s+(?P<o>{_PLACE})"),
     'location', 'lives_in', 'You live in {o}.', None),
    (re.compile(rf"{_BE}\s+(?i:currently )?(?i:based|living) in\s+(?P<o>{_PLACE})"),
     'location', 'lives_in', 'You live in {o}.', None),
    (re.compile(rf"{_I}\s+(?i:work|works)\s+(?i:at|for)\s+(?P<o>{_PLACE})"),
     'work', 'works_at', 'You work at {o}.', None),
    (re.compile(rf"{_I}\s+(?i:work|works)\s+as\s+(?i:an?\s+)?(?P<o>{_OBJ})"),
     'work', 'works_as', 'You work as {a} {o}.', None),
    (re.compile(rf"{_BE}\s+(?i:an?)\s+{_NOT_ROLE}(?P<o>{_OBJ})"),
     'identity', 'is_a', 'You are {a} {o}.', None),
    (re.compile(rf"{_BE}\s+(?P<o>\d{{1,2}})\s+years?\s+old"),
     'identity', 'age', 'You are {o} years old.', None),
    (re.compile(rf"{_BE}\s+(?i:allergic to)\s+(?P<o>{_OBJ})"),
     'health', 'allergic_to', 'You are allergic to {o}.', 'health'),
    (re.compile(rf"{_HAVE}\s+(?i:(?:been )?diagnosed with)\s+(?:an?\s+)?(?P<o>{_OBJ})"),
     'health', 'has_condition', 'You have been diagnosed with {o}.', 'health'),
    (re.compile(rf"{_I}\s+(?i:really |absolutely )?(?i:love|loves|like|likes|enjoy|enjoys)\s+(?P<o>{_OBJ})"),
     'interests', 'likes', 'You like {o}.', None),
    (re.compile(rf"{_I}\s+(?i:hate|hates|can['’]t stand|dislike|dislikes)\s+(?P<o>{_OBJ})"),
     'interests', 'dislikes', 'You dislike {o}.', None),
    (re.compile(rf"{_BE}\s+(?i:learning|studying)\s+(?P<o>{_OBJ})"),
     'interests', 'learning', 'You are learning {o}.', None),
]
_REL_RES = [
    re.compile(rf"{_MY}\s+(?P<rel>{_REL})\b\s*,?\s*(?:(?i:is|are)\s+)?(?:(?i:named|called)\s+)?(?P<o>{_NAME})"),
    re.compile(rf"{_I}\s+(?i:have|has)\s+(?i:an?)\s+(?P<rel>{_REL})\s+(?i:named|called)\s+(?P<o>{_NAME})"),
]
_SEGMENT = re.compile(r'[^.!?\n]+')


def _article(word: str) -> str:
    return 'an' if word[:1].lower() in 'aeiou' else 'a'


def _clean(obj: str) -> str:
    return _CUT.sub('', obj).strip(' \t"\'’”“()')


def _hits(segment: str):
    """Yield (category, predicate, object, statement, sensitive) for one sentence."""
    for rx, category, predicate, template, sensitive in _SPECS:
        m = rx.search(segment)
        if not m:
            continue
        obj = _clean(m.group('o'))
        if not obj or (predicate in ('likes', 'dislikes') and _BAD_START.match(obj)):
            continue
        yield category, predicate, obj, template.format(o=obj, a=_article(obj)), sensitive
    for rx in _REL_RES:
        m = rx.search(segment)
        if not m:
            continue
        rel = m.group('rel').lower()
        rel = _REL_ALIAS.get(rel, rel)
        obj = m.group('o')
        if rel in _PARTNER:
            yield 'relationships', 'has_partner', obj, f'Your {rel} is {obj}.', None
        elif rel in _PETS:
            yield 'relationships', f'has_{rel}', obj, f'You have a {rel} named {obj}.', None
        else:
            yield 'relationships', f'has_{rel}', obj, f'Your {rel} is {obj}.', None


def extract_text(text: str, remembered: bool = False):
    """Yield (claim_fields, quote) for each match in text. quote is an exact substring of text."""
    for seg in _SEGMENT.finditer(text):
        sentence = seg.group(0).strip()
        for fields in _hits(sentence):
            yield fields, sentence[:280]


def extract(conversations: list[Conversation], source_id: str) -> list[Claim]:
    claims: list[Claim] = []
    for conv in conversations:
        for msg in conv.messages:
            if msg.role not in ('user', 'memory'):
                continue
            memory = msg.role == 'memory'
            for (category, predicate, obj, statement, sensitive), quote in extract_text(msg.text, memory):
                claims.append(finalize(Claim(
                    category=category, predicate=predicate, object=obj, statement=statement,
                    confidence=0.9 if memory else 0.8, basis='remembered' if memory else 'stated',
                    sensitive=sensitive, assistants=[conv.assistant],
                    first_seen=msg.at, last_seen=msg.at,
                    evidence=[Evidence(source=source_id, quote=quote, locator=msg.locator, at=msg.at)])))
    return claims
