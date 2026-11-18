"""Small text helpers shared by importers and extractors."""
from __future__ import annotations

import re

_ABBREV = {'e.g.', 'i.e.', 'etc.', 'vs.', 'dr.', 'mr.', 'mrs.', 'ms.', 'prof.', 'st.', 'sr.', 'jr.',
           'inc.', 'ltd.', 'co.', 'no.', 'approx.', 'u.s.', 'u.k.', 'u.s.a.', 'a.m.', 'p.m.'}
_END = re.compile(r'[.!?]+["\'”’)\]]*(?=\s+)')


def _is_abbrev(before: str) -> bool:
    word = before.split()[-1].lower() if before.split() else ''
    if word in _ABBREV:
        return True
    return bool(re.fullmatch(r'(?:[a-z]\.){1,}', word)) or bool(re.fullmatch(r'[a-z]\.', word))


def split_sentences(text: str) -> list[str]:
    """Split a paragraph into sentences, keeping abbreviations, initials and decimals intact."""
    out, start = [], 0
    for m in _END.finditer(text):
        piece = text[start:m.end()]
        if m.group(0).startswith('.') and _is_abbrev(piece.rstrip()):
            rest = text[m.end():].lstrip()
            # an abbreviation ends a sentence only if a new capitalised sentence clearly starts
            if not rest[:1].isupper() or piece.rstrip().lower().endswith(('e.g.', 'i.e.', 'dr.', 'mr.', 'mrs.', 'ms.', 'st.', 'vs.')):
                continue
        s = piece.strip()
        if s:
            out.append(s)
        start = m.end()
    tail = text[start:].strip()
    if tail:
        out.append(tail)
    return out
