"""Command line: aidossier prompt | build | report | demo | serve."""
from __future__ import annotations

import argparse
import functools
import http.server
import json
import shutil
import subprocess
import sys
import webbrowser
from collections import Counter
from pathlib import Path
from typing import Callable

from . import __version__
from .extract import heuristic
from .extract import llm as llm_extract
from .extract.provider import DEFAULT_MODEL, DEFAULT_URL, LocalHTTPProvider, ProviderError
from .extract.sensitive import classify
from .chains import top_chains
from .graph import build_graph
from .merge import merge_claims
from .report import render_html
from .schema import Claim, Dossier, dumps, finalize, now_utc, to_dict

PACKAGE_DIR = Path(__file__).parent
DEMO_DIR = PACKAGE_DIR.parent / 'examples' / 'demo'


def _expand(paths: list[Path]) -> list[Path]:
    files: list[Path] = []
    for p in paths:
        if p.is_dir():
            files.extend(sorted(f for f in p.iterdir() if f.is_file() and not f.name.startswith('.')))
        else:
            files.append(p)
    return files


def build_dossier(paths: list[Path], model: str | None = None, model_url: str = DEFAULT_URL,
                  assistant: str | None = None, limit: int | None = None, provider=None,
                  progress: Callable[[str, int, int], None] | None = None,
                  warn: Callable[[str], None] | None = None) -> Dossier:
    """Import, extract, finalize, classify, merge, graph. `provider` overrides the model (tests)."""
    from .importers import load_any  # written by another module; imported late so `prompt` always works
    warn = warn or (lambda msg: print(msg, file=sys.stderr))
    if model and provider is None:
        provider = LocalHTTPProvider(model=model, base_url=model_url)
        ok, message = provider.ping()
        if not ok:
            raise ProviderError(message)
    sources, claims = [], []
    for path in _expand(paths):
        source_id = f's{len(sources) + 1}'
        try:
            result = load_any(path, source_id)
        except Exception as error:  # an unreadable file must not stop the build
            warn(f'Skipped {path.name}: {error}')
            continue
        if assistant and result.source.assistant == 'other':
            result.source.assistant = assistant
            for conv in result.conversations:
                conv.assistant = assistant
            for c in result.claims:
                c.assistants = [assistant]
        sources.append(result.source)
        for c in result.claims:
            if not c.assistants:
                c.assistants = [result.source.assistant]
            claims.append(finalize(c))
        convs = result.conversations[:limit] if limit else result.conversations
        if provider is not None:
            found, stats = llm_extract.extract(
                convs, source_id, provider,
                (lambda d, t, n=path.name: progress(n, d, t)) if progress else None)
            if stats['failed']:
                warn(f'{path.name}: {stats["failed"]} of {stats["chunks"]} chunks failed and were skipped')
        else:
            found = heuristic.extract(convs, source_id)
        claims.extend(found)
    claims = [classify(c) for c in claims]
    merged = [classify(c) for c in merge_claims(claims)]
    return Dossier(sources=sources, claims=merged, generated_at=now_utc(), graph=build_graph(merged))


def summarize(d: Dossier) -> str:
    basis = Counter(c.basis for c in d.claims)
    who = Counter(a for c in d.claims for a in c.assistants)
    sensitive = sum(1 for c in d.claims if c.sensitive)
    lines = [f'{len(d.claims)} claims from {len(d.sources)} sources',
             'By basis: ' + ', '.join(f'{k} {basis.get(k, 0)}' for k in ('stated', 'inferred', 'remembered')),
             'By assistant: ' + (', '.join(f'{k} {v}' for k, v in sorted(who.items())) or 'none'),
             f'Sensitive: {sensitive}']
    chains = [c for c in (top_chains(d.claims, k=10_000)) if c]
    if chains:
        by_id = {c.id: c for c in d.claims}
        lines.append(f'Inference chains: {len(chains)} (longest: {max(len(c) for c in chains)} steps)')
        lines.append('Top chain: ' + ' → '.join(by_id[i].statement for i in top_chains(d.claims, k=1)[0]))
    else:
        lines.append('Inference chains: 0')
    return '\n'.join(lines)


def _progress(name: str, done: int, total: int) -> None:
    print(f'\r{name}: chunk {done}/{total}', end='\n' if done == total else '', file=sys.stderr, flush=True)


def _write_report(data: dict, out: Path, open_it: bool) -> None:
    out.write_text(render_html(data), encoding='utf-8')
    print(f'Wrote {out}')
    if open_it:
        webbrowser.open(out.resolve().as_uri())


def cmd_prompt(args) -> int:
    text = (PACKAGE_DIR / 'prompt.md').read_text(encoding='utf-8')
    if args.copy:
        for cmd in (['pbcopy'], ['xclip', '-selection', 'clipboard'], ['clip']):
            if shutil.which(cmd[0]):
                subprocess.run(cmd, input=text.encode(), check=False)
                print('Prompt copied to the clipboard.', file=sys.stderr)
                return 0
        print('No clipboard tool found. Printing instead.', file=sys.stderr)
    print(text)
    return 0


def cmd_build(args) -> int:
    try:
        d = build_dossier([Path(p) for p in args.input], model=args.model, model_url=args.model_url,
                          assistant=args.assistant, limit=args.limit, progress=_progress)
    except (ProviderError, ValueError) as error:
        print(f'Error: {error}', file=sys.stderr)
        return 2
    out = Path(args.output)
    out.write_text(dumps(d), encoding='utf-8')
    print(summarize(d))
    print(f'Wrote {out}')
    return 0


def cmd_report(args) -> int:
    src = Path(args.dossier)
    out = Path(args.output) if args.output else src.with_suffix('.html')
    _write_report(json.loads(src.read_text(encoding='utf-8')), out, args.open)
    return 0


def cmd_demo(args) -> int:
    if not DEMO_DIR.is_dir():
        print(f'Demo inputs not found at {DEMO_DIR}. Run from a source checkout.', file=sys.stderr)
        return 2
    d = build_dossier([DEMO_DIR])
    print(summarize(d))
    _write_report(to_dict(d), Path(args.output), getattr(args, 'open', False))
    return 0


def cmd_serve(args) -> int:
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(PACKAGE_DIR / 'web'))
    with http.server.ThreadingHTTPServer(('127.0.0.1', args.port), handler) as server:
        print(f'Serving on http://127.0.0.1:{args.port}/ (Ctrl+C to stop)')
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
    return 0


def make_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog='aidossier', description='What your AI thinks it knows about you.')
    p.add_argument('--version', action='version', version=f'aidossier {__version__}')
    sub = p.add_subparsers(dest='command', required=True)
    s = sub.add_parser('prompt', help='print the audit prompt')
    s.add_argument('--copy', action='store_true')
    s.set_defaults(func=cmd_prompt)
    s = sub.add_parser('build', help='build dossier.json from exports and replies')
    s.add_argument('input', nargs='+')
    s.add_argument('-o', '--output', default='dossier.json')
    s.add_argument('--model', default=None, help=f'local model for extraction, e.g. {DEFAULT_MODEL}')
    s.add_argument('--model-url', default=DEFAULT_URL)
    s.add_argument('--assistant', default=None)
    s.add_argument('--limit', type=int, default=None, help='max conversations per input')
    s.set_defaults(func=cmd_build)
    s = sub.add_parser('report', help='write one self-contained HTML file')
    s.add_argument('dossier')
    s.add_argument('-o', '--output', default=None)
    s.add_argument('--open', action='store_true')
    s.set_defaults(func=cmd_report)
    s = sub.add_parser('demo', help='build the demo report (no model needed)')
    s.add_argument('-o', '--output', default='demo.html')
    s.add_argument('--open', action='store_true')
    s.set_defaults(func=cmd_demo)
    s = sub.add_parser('serve', help='serve the web app on 127.0.0.1')
    s.add_argument('--port', type=int, default=8777)
    s.set_defaults(func=cmd_serve)
    return p


def main(argv: list[str] | None = None) -> int:
    args = make_parser().parse_args(argv)
    return args.func(args)


if __name__ == '__main__':
    raise SystemExit(main())
