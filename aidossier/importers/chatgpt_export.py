"""ChatGPT data export: conversations.json (file, folder, or .zip)."""
from __future__ import annotations

import json
import re
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterator

from ..schema import Conversation, ImportResult, Message, Source

CONV_NAME = re.compile(r'^conversations(-\d+)?\.json$', re.IGNORECASE)
HEAD_BYTES = 1_000_000


def iter_json_members(path: Path, name_ok=None, head: int | None = None) -> Iterator[tuple[str, bytes]]:
    """Yield (name, bytes) for matching .json files in a zip, folder (depth <= 2), or single file."""
    name_ok = name_ok or (lambda n: bool(CONV_NAME.match(n)))
    if path.is_file() and path.suffix.lower() == '.zip':
        with zipfile.ZipFile(path) as zf:
            for name in sorted(zf.namelist()):
                if '__MACOSX' not in name and name_ok(Path(name).name):
                    with zf.open(name) as fh:
                        yield name, fh.read(head) if head else fh.read()
    elif path.is_file():
        if path.suffix.lower() == '.json':
            with path.open('rb') as fh:
                yield path.name, fh.read(head) if head else fh.read()
    elif path.is_dir():
        for file in sorted(set(path.glob('*.json')) | set(path.glob('*/*.json'))):
            if name_ok(file.name):
                with file.open('rb') as fh:
                    yield str(file.relative_to(path)), fh.read(head) if head else fh.read()


def iso(ts) -> str | None:
    if not isinstance(ts, (int, float)) or isinstance(ts, bool):
        return None
    try:
        return datetime.fromtimestamp(ts, timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
    except (OverflowError, OSError, ValueError):
        return None


def _text_of(content) -> str:
    if not isinstance(content, dict) or content.get('content_type') not in ('text', 'multimodal_text'):
        return ''
    parts = [p for p in (content.get('parts') or []) if isinstance(p, str) and p.strip()]
    return '\n'.join(parts)


def _chain(mapping: dict, current) -> list[dict]:
    if current not in mapping:
        leaves = [n for n in mapping.values() if isinstance(n, dict) and not n.get('children')]
        if not leaves:
            return []
        current = max(leaves, key=lambda n: (n.get('message') or {}).get('create_time') or 0).get('id')
        if current not in mapping:
            return []
    out, seen = [], set()
    while current in mapping and current not in seen:
        seen.add(current)
        out.append(mapping[current])
        current = mapping[current].get('parent')
    out.reverse()
    return out


def _convert(item) -> Conversation | None:
    if not isinstance(item, dict) or not isinstance(item.get('mapping'), dict):
        return None
    conv_id = item.get('conversation_id') or item.get('id')
    if not conv_id:
        return None
    messages: list[Message] = []
    for node in _chain(item['mapping'], item.get('current_node')):
        msg = node.get('message')
        if not isinstance(msg, dict):
            continue
        author = msg.get('author') or {}
        role = author.get('role')
        if (msg.get('metadata') or {}).get('is_visually_hidden_from_conversation'):
            continue
        if msg.get('recipient') == 'bio' or author.get('name') == 'bio':
            role = 'memory'
        elif role not in ('user', 'assistant', 'system'):
            continue
        text = _text_of(msg.get('content'))
        if not text.strip():
            continue
        mid = msg.get('id') or node.get('id')
        messages.append(Message(role=role, text=text, locator=f'conv/{conv_id}/msg/{mid}',
                                at=iso(msg.get('create_time'))))
    if not messages:
        return None
    return Conversation(assistant='chatgpt', title=(item.get('title') or 'ChatGPT conversation').strip(),
                        locator=f'conv/{conv_id}', messages=messages,
                        created_at=iso(item.get('create_time')) or messages[0].at)


def detect(path: Path) -> bool:
    try:
        for _, data in iter_json_members(path, head=HEAD_BYTES):
            head = data.decode('utf-8', 'ignore')
            if '"mapping"' in head and '"chat_messages"' not in head:
                return True
    except (OSError, zipfile.BadZipFile):
        return False
    return False


def load(path: Path, source_id: str) -> ImportResult:
    convs: list[Conversation] = []
    for name, data in iter_json_members(path):
        try:
            items = json.loads(data.decode('utf-8-sig'))
        except ValueError:
            continue
        if not isinstance(items, list):
            continue
        for item in items:
            try:
                conv = _convert(item)
            except Exception:
                continue
            if conv:
                convs.append(conv)
    source = Source(id=source_id, kind='chatgpt_export', assistant='chatgpt', label=path.name,
                    item_count=len(convs))
    return ImportResult(source=source, conversations=convs)
