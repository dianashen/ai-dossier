"""Claude data export: conversations.json plus optional memory files (file, folder, or .zip)."""
from __future__ import annotations

import json
import re
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterator

from ..schema import Conversation, ImportResult, Message, Source
from .chatgpt_export import CONV_NAME, HEAD_BYTES, iter_json_members

MEMORY_NAME = re.compile(r'memor', re.IGNORECASE)
TEXT_KEYS = ('text', 'memory', 'content', 'summary', 'value', 'body')
CONTAINER_KEYS = ('conversations_memory', 'project_memories', 'memories')


def _iso(value) -> str | None:
    if not isinstance(value, str) or not value.strip():
        return None
    try:
        p = datetime.fromisoformat(value.strip().replace('Z', '+00:00'))
    except ValueError:
        return None
    if p.tzinfo is None:
        p = p.replace(tzinfo=timezone.utc)
    return p.astimezone(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')


def _message_text(msg: dict) -> str:
    blocks = msg.get('content')
    if isinstance(blocks, list):
        texts = [b['text'] for b in blocks if isinstance(b, dict) and isinstance(b.get('text'), str)
                 and b['text'].strip() and b.get('type', 'text') == 'text']
        if texts:
            return '\n'.join(texts)
    text = msg.get('text')
    return text if isinstance(text, str) else ''


def _convert(item) -> Conversation | None:
    if not isinstance(item, dict) or not isinstance(item.get('chat_messages'), list):
        return None
    conv_id = item.get('uuid') or item.get('id')
    if not conv_id:
        return None
    messages = []
    for i, m in enumerate(item['chat_messages']):
        if not isinstance(m, dict):
            continue
        role = {'human': 'user', 'assistant': 'assistant'}.get(m.get('sender'))
        text = _message_text(m)
        if not role or not text.strip():
            continue
        messages.append(Message(role=role, text=text, locator=f"conv/{conv_id}/msg/{m.get('uuid') or i}",
                                at=_iso(m.get('created_at'))))
    if not messages:
        return None
    return Conversation(assistant='claude', title=(item.get('name') or 'Claude conversation').strip(),
                        locator=f'conv/{conv_id}', messages=messages,
                        created_at=_iso(item.get('created_at')) or messages[0].at)


def _memory_texts(data, hint: str = '') -> Iterator[tuple[str, str]]:
    if isinstance(data, str):
        if data.strip():
            yield hint, data
    elif isinstance(data, list):
        for i, entry in enumerate(data):
            yield from _memory_texts(entry, f'{hint}{i}')
    elif isinstance(data, dict):
        found = False
        for key in TEXT_KEYS:
            if isinstance(data.get(key), str) and data[key].strip():
                yield str(data.get('uuid') or data.get('id') or hint), data[key]
                found = True
                break
        if not found:
            for key in CONTAINER_KEYS:
                if key in data:
                    yield from _memory_texts(data[key], f'{key}/')


def _memory_members(path: Path) -> Iterator[tuple[str, str]]:
    """Yield (name, text) for memory json/md files."""
    def ok(n: str) -> bool:
        return bool(MEMORY_NAME.search(n)) and n.lower().endswith(('.json', '.md'))
    if path.is_file() and path.suffix.lower() == '.zip':
        with zipfile.ZipFile(path) as zf:
            for name in sorted(zf.namelist()):
                if '__MACOSX' not in name and ok(Path(name).name):
                    yield name, zf.read(name).decode('utf-8-sig', 'ignore')
        return
    root = path if path.is_dir() else path.parent
    for f in sorted(set(root.glob('*')) | set(root.glob('*/*'))):
        if f.is_file() and ok(f.name):
            yield f.name, f.read_text('utf-8-sig', 'ignore')


def _memory_conversation(path: Path) -> Conversation | None:
    messages = []
    for name, raw in _memory_members(path):
        base = Path(name).name
        if base.lower().endswith('.json'):
            try:
                pairs = list(_memory_texts(json.loads(raw)))
            except ValueError:
                continue
        else:
            pairs = [(f'line/{n}', re.sub(r'^\s*(?:[-*+]|\d+[.)])\s+', '', ln).strip())
                     for n, ln in enumerate(raw.splitlines(), 1)
                     if ln.strip() and not ln.lstrip().startswith('#')]
        for j, (ident, text) in enumerate(pairs):
            if text.strip():
                messages.append(Message(role='memory', text=text.strip(),
                                        locator=f'memory/{base}/{ident or j}'))
    if not messages:
        return None
    return Conversation(assistant='claude', title='Claude memory', locator='conv/memory', messages=messages)


def detect(path: Path) -> bool:
    try:
        for _, data in iter_json_members(path, head=HEAD_BYTES):
            if '"chat_messages"' in data.decode('utf-8', 'ignore'):
                return True
    except (OSError, zipfile.BadZipFile):
        return False
    return False


def load(path: Path, source_id: str) -> ImportResult:
    convs: list[Conversation] = []
    for _, data in iter_json_members(path):
        try:
            items = json.loads(data.decode('utf-8-sig'))
        except ValueError:
            continue
        for item in items if isinstance(items, list) else []:
            conv = _convert(item)
            if conv:
                convs.append(conv)
    n = len(convs)
    mem = _memory_conversation(path)
    if mem:
        convs.append(mem)
    source = Source(id=source_id, kind='claude_export', assistant='claude', label=path.name, item_count=n)
    return ImportResult(source=source, conversations=convs)
