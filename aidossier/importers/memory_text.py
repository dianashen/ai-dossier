"""Pasted memory text (.txt/.md): one memory per line, or per sentence for ChatGPT "Memory summary" pages."""
from __future__ import annotations

import re
from pathlib import Path

from ..textutil import split_sentences
from ..schema import Conversation, ImportResult, Message, Source
from ..schema import assistant_from_name as _from_name

BULLET = re.compile(r'^\s*(?:[-*+•]|\d+[.)])\s+')
NAMES = ('chatgpt', 'claude', 'gemini', 'copilot')


def assistant_from_name(name: str) -> str:
    return _from_name(name) or 'other'


def _lines(path: Path) -> list[tuple[int, str]]:
    out = []
    for n, line in enumerate(path.read_text('utf-8-sig', 'ignore').splitlines(), 1):
        s = line.strip()
        if not s or s.startswith('#') or re.fullmatch(r'[-=_*\s]{3,}', s):
            continue
        s = BULLET.sub('', s).strip()
        if s:
            out.append((n, s))
    return out


def _words(s: str) -> int:
    return len(s.split())


def _is_heading(s: str) -> bool:
    return _words(s) <= 6 and not re.search(r'[.!?]["\'”’)]*$', s)


def _is_summary(path: Path) -> bool:
    lines = [l.strip() for l in path.read_text('utf-8-sig', 'ignore').splitlines() if l.strip()]
    if lines and lines[0].lower().rstrip(':') == 'memory summary':
        return True
    for i, l in enumerate(lines[1:], 1):
        if _words(l) >= 25 and len(split_sentences(l)) >= 2 and _is_heading(lines[i - 1]) \
                and not BULLET.match(l):
            return True
    return False


def _slug(s: str) -> str:
    return re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-') or 'section'


def _summary_messages(path: Path) -> list[Message]:
    msgs, section = [], None
    for n, line in enumerate(path.read_text('utf-8-sig', 'ignore').splitlines(), 1):
        s = line.strip()
        if not s or re.fullmatch(r'[-=_*\s]{3,}', s) or s.lower().rstrip(':') == 'memory summary' \
                or re.match(r'updated\b', s, re.I):
            continue
        s = BULLET.sub('', s).strip().lstrip('#').strip()
        if _is_heading(s):
            section = _slug(s)
            continue
        for k, sent in enumerate(split_sentences(s), 1):
            loc = f'line/{n}/s/{k}'
            msgs.append(Message(role='memory', text=sent, locator=f'sec/{section}/{loc}' if section else loc))
    return msgs


def detect(path: Path) -> bool:
    return path.is_file() and path.suffix.lower() in ('.txt', '.md')


def load(path: Path, source_id: str) -> ImportResult:
    assistant = assistant_from_name(path.name)
    if _is_summary(path):
        msgs = _summary_messages(path)
    else:
        msgs = [Message(role='memory', text=t, locator=f'line/{n}') for n, t in _lines(path)]
    conv = Conversation(assistant=assistant, title=f'{assistant} memory', locator=f'conv/{path.stem}',
                        messages=msgs)
    source = Source(id=source_id, kind='memory_text', assistant=assistant, label=path.name,
                    item_count=len(msgs))
    return ImportResult(source=source, conversations=[conv])
