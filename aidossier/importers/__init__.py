"""Importers. `load_any` picks the first importer whose detect() accepts the path."""
from __future__ import annotations

import zipfile
from pathlib import Path

from ..schema import ImportResult
from . import chatgpt_export, claude_export, memory_text, prompt_response
from .prompt_response import parse_prompt_reply

IMPORTERS = (prompt_response, chatgpt_export, claude_export, memory_text)

__all__ = ['load_any', 'parse_prompt_reply', 'IMPORTERS']


def load_any(path, source_id: str) -> ImportResult:
    path = Path(path)
    if not path.exists():
        raise ValueError(f'File not found: {path}')
    for mod in IMPORTERS:
        try:
            ok = mod.detect(path)
        except (OSError, zipfile.BadZipFile):
            ok = False
        if ok:
            return mod.load(path, source_id)
    raise ValueError(
        f'Cannot read {path.name}: not a ChatGPT export, Claude export, AI Dossier prompt reply, '
        'or pasted memory text (.txt/.md).')
