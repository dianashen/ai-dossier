"""Pasted memory text (.txt/.md): one memory per non-empty line."""
from __future__ import annotations

import re
from pathlib import Path

from ..schema import Conversation, ImportResult, Message, Source

BULLET = re.compile(r'^\s*(?:[-*+•]|\d+[.)])\s+')
NAMES = ('chatgpt', 'claude', 'gemini', 'copilot')


def assistant_from_name(name: str) -> str:
    low = name.lower()
    return next((a for a in NAMES if a in low), 'other')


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


def detect(path: Path) -> bool:
    return path.is_file() and path.suffix.lower() in ('.txt', '.md')


def load(path: Path, source_id: str) -> ImportResult:
    assistant = assistant_from_name(path.name)
    msgs = [Message(role='memory', text=t, locator=f'line/{n}') for n, t in _lines(path)]
    conv = Conversation(assistant=assistant, title=f'{assistant} memory', locator=f'conv/{path.stem}',
                        messages=msgs)
    source = Source(id=source_id, kind='memory_text', assistant=assistant, label=path.name,
                    item_count=len(msgs))
    return ImportResult(source=source, conversations=[conv])
