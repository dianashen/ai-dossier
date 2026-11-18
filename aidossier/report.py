"""Write ONE self-contained HTML file: the web app with CSS and JS inlined and the dossier embedded."""
from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

from .schema import Dossier, to_dict

DEFAULT_WEB_DIR = Path(__file__).parent / 'web'
_LINK = re.compile(r'<link\b[^>]*href=["\']style\.css["\'][^>]*>', re.I)
_SCRIPT = re.compile(r'<script\b[^>]*src=["\']app\.js["\'][^>]*>\s*</script>', re.I)


def _escape_json(text: str) -> str:
    return text.replace('</', '<\\/').replace('<!--', '<\\!--')


def render_html(dossier: Dossier | dict[str, Any], web_dir: Path | str | None = None) -> str:
    web = Path(web_dir) if web_dir else DEFAULT_WEB_DIR
    html = (web / 'index.html').read_text(encoding='utf-8')
    data = to_dict(dossier) if isinstance(dossier, Dossier) else dossier
    payload = _escape_json(json.dumps(data, ensure_ascii=False))
    data_tag = f'<script type="application/json" id="dossier-data">{payload}</script>'

    def read(name: str) -> str:
        path = web / name
        return path.read_text(encoding='utf-8') if path.exists() else ''

    html = _LINK.sub(lambda m: '<style>\n' + re.sub(r'</style', r'<\\/style', read('style.css'), flags=re.I)
                     + '\n</style>', html)
    app = re.sub(r'</script', r'<\\/script', read('app.js'), flags=re.I)
    if _SCRIPT.search(html):
        html = _SCRIPT.sub(lambda m: data_tag + '\n<script>\n' + app + '\n</script>', html, count=1)
    elif '</body>' in html:
        html = html.replace('</body>', data_tag + '\n</body>', 1)
    else:
        html += data_tag
    return html
