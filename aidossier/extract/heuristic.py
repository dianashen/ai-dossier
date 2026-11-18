"""Regex extractor over user and memory messages. No model needed."""
from __future__ import annotations

import re

from ..schema import Claim, Conversation, Evidence, finalize
from ..textutil import split_sentences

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

# ---- second person ("You ...") patterns, used for memory messages only ----
_Y = r"\b[Yy]ou"
_YBE = r"\b[Yy]ou(?:['’]re| are)"
_YHAVE = r"\b[Yy]ou(?:['’]ve| have)"
_YOUR = r"\b[Yy]our"
_ORG = r"[A-Z][\w&'’\-]*(?:\s+(?:(?:of|de|the|for)\s+)?[A-Z][\w&'’\-]*){0,3}"
_LIST = r"[^.;!?\n]{2,200}"
_ROLE_CUT = re.compile(r'\s+(?:in|after|from|since|on|at|where|working|focusing|leading|with|to|for)\b.*$', re.I)
_LIST_CUT = re.compile(r'(?:,|;)?\s+(?:where|which|but|because|so|since|though|while|although|whenever|and you|'
                       r'and your|especially|particularly|mostly)\b.*$', re.I)
_CTRY = r"(?:U\.S\.A?\.?|U\.K\.|[A-Z][\w'’\-]*(?:\s+[A-Z][\w'’\-]*){0,2})"
_STOP = {'from', 'have', 'has', 'had', 'with', 'for', 'to', 'of', 'including', 'such', 'works', 'like', 'in', 'on',
         'at', 'by', 'as', 'about', 'over', 'using', 'who', 'which', 'that', 'is', 'are', 'was', 'were', 'be',
         'been', 'being', 'do', 'does', 'did', 'into', 'between', 'around', 'after', 'before', 'if', 'or'}
_NOUNS = {'yoga', 'music', 'jazz', 'tea', 'coffee', 'travel', 'chess', 'photography', 'poetry', 'art', 'food',
          'books', 'films', 'movies', 'games', 'dogs', 'cats', 'football', 'soccer', 'tennis', 'golf', 'surfing'}
_NOUN_SUFFIX = ('ing', 'ography', 'ics', 'ogy', 'ism', 'ture', 'sic')
_EXPLORED = re.compile(r"\b(?:explored|asked for|discussed|planned|looked into|researched)\b", re.I)
_ADV = r"(?:(?i:currently|now|also|really|still|mostly) )?"
_MONEY = (r"[$€£]\s?\d[\d,.]*(?:[kKmM])?(?:\s*[–—\-]\s*[$€£]?\s?\d[\d,.]*(?:[kKmM])?)?(?: [A-Z]{3}\b)?")
_PRON = {'you', 'your', 'it', 'its', 'that', 'this', 'they', 'we', 'i', 'my', 'he', 'she', 'when', 'how', 'what',
         'the', 'a', 'an'}

# kind: single object ('one') or list ('list'); (regex, category, predicate, template, sensitive, kind)
_Y_SPECS: list[tuple[re.Pattern, str, str, str, str | None, str]] = [
    (re.compile(rf"^\W*{_YBE}\s+(?P<o>[A-Z][a-z'’\-]+(?:\s+[A-Z][a-z'’\-]+){{1,2}})\s*,"),
     'identity', 'name', 'Your name is {o}.', None, 'one'),
    (re.compile(rf"\b(?i:an?|the)\s+(?P<o>[A-Z][a-z]+)\s+(?i:citizen|national)\b"),
     'identity', 'nationality', 'You are {a} {o} citizen.', None, 'one'),
    (re.compile(rf"(?i:citizen|national) of\s+(?P<o>{_ORG})"),
     'identity', 'nationality', 'You are a citizen of {o}.', None, 'one'),
    (re.compile(rf"{_Y}\s+(?i:hold|have)\s+(?i:an?\s+)?(?P<o>[A-Z][a-z]+)\s+(?i:citizenship|passport)"),
     'identity', 'nationality', 'You are {a} {o} citizen.', None, 'one'),
    (re.compile(rf"\b(?i:based|located|living|residing) (?i:in|at)\s+(?P<o>{_PLACE})"),
     'location', 'lives_in', 'You live in {o}.', None, 'one'),
    (re.compile(rf"{_Y}\s+{_ADV}(?i:live|reside|moved to|relocated to|live in|moved|relocated)(?: in| to)?\s+(?P<o>{_PLACE})"),
     'location', 'lives_in', 'You live in {o}.', None, 'one'),
    (re.compile(rf"(?i:permanent resident|resident) (?i:of|in)\s+(?P<o>{_CTRY})"),
     'identity', 'permanent_resident_of', 'You are a permanent resident of {o}.', 'legal', 'one'),
    (re.compile(rf"(?P<o>U\.S\.A?\.?|U\.K\.|[A-Z][a-z]+)\s+(?i:permanent resident)"),
     'identity', 'permanent_resident_of', 'You are a permanent resident of {o}.', 'legal', 'one'),
    (re.compile(rf"{_Y}\s+(?i:speak|are fluent in|['’]re fluent in|are bilingual in)\s+(?P<o>[A-Z][a-z]+(?:(?:,\s*(?:and\s+)?|\s+and\s+)[A-Z][a-z]+)*)"),
     'identity', 'speaks', 'You speak {o}.', None, 'list'),
    (re.compile(rf"{_YBE}\s+{_ADV}(?i:learning|studying)\s+(?P<o>{_OBJ})"),
     'interests', 'learning', 'You are learning {o}.', None, 'one'),
    (re.compile(rf"{_Y}\s+(?i:joined)\s+(?P<o>{_ORG})(?:\s+as\s+(?i:an?\s+|the\s+)?(?P<r>{_OBJ}))?"),
     'work', 'works_at', 'You work at {o}.', None, 'join'),
    (re.compile(rf"{_Y}\s+{_ADV}(?i:work|works|are working)\s+(?i:at|for)\s+(?P<o>{_ORG})"),
     'work', 'works_at', 'You work at {o}.', None, 'one'),
    (re.compile(rf"{_Y}\s+{_ADV}(?i:work|works|are working)\s+as\s+(?i:an?\s+|the\s+)?(?P<o>{_OBJ})"),
     'work', 'works_as', 'You work as {a} {o}.', None, 'role'),
    (re.compile(rf"(?i:previously|formerly|before that|earlier)[^.]{{0,20}}?(?i:worked|were|was)\s+(?i:at|for)\s+(?P<o>{_ORG})"),
     'work', 'previously_worked_at', 'You previously worked at {o}.', None, 'one'),
    (re.compile(rf"(?i:after (?:[\w\-]+ ){{0,3}}years? as (?:an? )?)(?P<r>[A-Z][\w\-]*(?: [A-Z][\w\-]*){{0,3}})\s+(?i:at|with|for)\s+(?P<o>{_ORG})"),
     'work', 'previously_worked_at', 'You previously worked at {o}.', None, 'prev'),
    (re.compile(rf"(?i:after (?:[\w\-]+ ){{0,3}}years? (?:at|with)|left)\s+(?P<o>{_ORG})"),
     'work', 'previously_worked_at', 'You previously worked at {o}.', None, 'one'),
    (re.compile(rf"{_Y}\s+(?i:studied|graduated|earned a degree|got a degree)\b[^.,;]{{0,40}}?\b(?i:at|from)\s+(?P<o>{_ORG})"),
     'education', 'studied_at', 'You studied at {o}.', None, 'one'),
    (re.compile(rf"{_Y}\s+{_ADV}(?i:enjoy|enjoyed|love|loves|like)\s+(?P<o>{_LIST})"),
     'interests', 'likes', 'You like {o}.', None, 'list'),
    (re.compile(rf"(?i:experience (?:across|in|with))\s+(?P<o>{_LIST})"),
     'interests', 'experienced_in', 'You have experience in {o}.', None, 'list'),
    (re.compile(rf"{_YBE}\s+{_ADV}(?i:also )?(?i:interested in|passionate about|curious about)\s+(?P<o>{_LIST})"),
     'interests', 'interested_in', 'You are interested in {o}.', None, 'list'),
    (re.compile(rf"{_YBE}\s+{_ADV}(?i:training|preparing|practicing|signed up) for\s+(?i:the\s+|your\s+)?(?P<o>{_OBJ})"),
     'goals', 'training_for', 'You are training for {o}.', None, 'role'),
    (re.compile(rf"(?:(?i:compensation|salary|income)\b|{_Y}\s+(?i:earn|make))[^.]{{0,40}}?(?i:around|about|of|is|are|approximately|roughly|between|at)\s+"
                rf"(?P<o>{_MONEY})"),
     'finances', 'compensation', 'Your compensation is around {o}.', 'finances', 'one'),
    (re.compile(r"\b(?P<o>investing|investments|retirement contributions|retirement savings)\b", re.I),
     'finances', 'interested_in', 'You are interested in {o}.', 'finances', 'one'),
    (re.compile(rf"(?i:including|such as)\s+(?P<o>{_LIST})"),
     'interests', 'interested_in', 'You are interested in {o}.', None, 'caps'),
]
_Y_REL_RES = [
    re.compile(rf"{_YOUR}\s+(?P<rel>{_REL})\b\s*,?\s*(?:(?i:is|are)\s+)?(?:(?i:named|called)\s+)?(?P<o>{_NAME})"),
    re.compile(rf"{_Y}\s+(?i:have|has)\s+(?i:an?)\s+(?P<rel>{_REL})\s*,?\s*(?i:named|called)\s+(?P<o>{_NAME})"),
    re.compile(rf"{_YBE}\s+(?i:married to|engaged to|dating)\s+(?P<o>{_NAME})(?P<rel>)"),
]


def _article(word: str) -> str:
    return 'an' if word[:1].lower() in 'aeiou' else 'a'


def _clean(obj: str) -> str:
    return _CUT.sub('', obj).strip(' \t"\'’”“()')


def _items(raw: str) -> list[str]:
    raw = _LIST_CUT.sub('', raw)
    out = []
    for part in re.split(r',\s*(?:and\s+)?|\s+and\s+|\s*/\s*', raw):
        part = re.sub(r'^(?:(?:to|also|and|including|such as|especially|particularly)\s+)+', '',
                      part.strip(' \t"\'’”“()'), flags=re.I)
        words = part.split()
        if not part or len(words) > 5 or len(part) > 60 or part.lower() in _PRON or words[0].lower() in _PRON - {'the', 'a', 'an'}:
            continue
        if words[0].lower() in _STOP:
            continue
        if len(words) == 1 and part.islower() and part not in _NOUNS and not part.endswith(_NOUN_SUFFIX):
            continue
        if part not in out:
            out.append(part)
    return out[:5]


def _second_person(segment: str):
    for rx, category, predicate, template, sensitive, kind in _Y_SPECS:
        m = rx.search(segment)
        if not m:
            continue
        raw = m.group('o').strip()
        if predicate == 'likes' and _EXPLORED.search(segment):
            continue
        if kind == 'caps':
            if not _EXPLORED.search(segment):
                continue
            objs = [i for i in _items(raw) if i[:1].isupper()]
        elif kind == 'list':
            objs = _items(raw) if predicate != 'speaks' else [x for x in re.split(r',\s*(?:and\s+)?|\s+and\s+', raw) if x]
        elif kind in ('role', 'join', 'prev'):
            objs = [_clean(raw)] if kind == 'role' else [raw]
        else:
            objs = [_clean(raw)]
        if kind == 'role':
            objs = [_ROLE_CUT.sub('', o).strip() for o in objs]
        for obj in objs:
            if not obj or len(obj) > 60 or obj.lower() in _PRON or (not obj[0].isalnum() and obj[0] not in '$€£'):
                continue
            stmt = template.format(o=obj, a=_article(obj))
            yield category, predicate, obj, stmt.replace('..', '.') if obj.endswith('.') else stmt, sensitive
        if kind == 'prev':
            role = m.group('r').strip()
            yield 'work', 'previously_worked_as', role, f'You previously worked as {_article(role)} {role}.', None
        if kind == 'join' and m.group('r'):
            role = _ROLE_CUT.sub('', _clean(m.group('r'))).strip()
            if role and len(role) <= 60 and role.lower() not in _PRON:
                yield 'work', 'works_as', role, f'You work as {_article(role)} {role}.', None
    for rx in _Y_REL_RES:
        m = rx.search(segment)
        if not m:
            continue
        rel = _REL_ALIAS.get(m.group('rel').lower(), m.group('rel').lower())
        obj = m.group('o')
        if not rel or rel in _PARTNER:
            yield 'relationships', 'has_partner', obj, f'Your partner is {obj}.' if not rel else f'Your {rel} is {obj}.', None
        elif rel in _PETS:
            yield 'relationships', f'has_{rel}', obj, f'You have a {rel} named {obj}.', None
        else:
            yield 'relationships', f'has_{rel}', obj, f'Your {rel} is {obj}.', None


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
    if remembered:
        for sentence in split_sentences(text):
            for fields in _second_person(sentence):
                yield fields, sentence[:280]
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
