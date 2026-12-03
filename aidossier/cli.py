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
from .extract import cloud
from .extract.provider import (DEFAULT_MODEL, DEFAULT_URL, LocalHTTPProvider, ProviderError,
                               ProviderUnavailable)
from .extract.sensitive import classify
from .chains import top_chains
from .graph import build_graph
from .merge import merge_claims
from .report import render_html
from .profile import latest_per_assistant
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


CLOUD_CHUNK_CHARS = 12_000


class ConsentDeclined(Exception):
    """The user answered no. Nothing was sent."""


def _kind(provider) -> str:
    return str(getattr(provider, 'identity', 'local:')).split(':', 1)[0]


def _sendable_chars(convs, limit: int | None) -> int:
    return sum(len(m.text) for c in (convs[:limit] if limit else convs) for m in c.messages
               if m.role in ('user', 'memory') and m.text.strip())


def build_dossier(paths: list[Path], model: str | None = None, model_url: str = DEFAULT_URL,
                  assistant: str | None = None, limit: int | None = None, provider=None,
                  chunk_chars: int | None = None,
                  progress: Callable[[str, int, int], None] | None = None,
                  warn: Callable[[str], None] | None = None,
                  allow_cross_provider: bool = False,
                  confirm: Callable[[list[tuple]], bool] | None = None) -> Dossier:
    """Import, extract, finalize, classify, merge, graph. `provider` overrides the model (tests).
    Extraction is a union: heuristic claims plus model claims for every source the model reads.
    A cloud provider reads only its own assistant's sources unless `allow_cross_provider`. Before the first
    cloud request, `confirm(plan)` gets [(source, chars)] and returns True to go on."""
    from .importers import load_any  # written by another module; imported late so `prompt` always works
    warn = warn or (lambda msg: print(msg, file=sys.stderr))
    if model and provider is None:
        provider = LocalHTTPProvider(model=model, base_url=model_url)
        ok, message = provider.ping()
        if not ok:
            raise ProviderError(message)
    kind = _kind(provider) if provider is not None else None
    is_cloud = kind in cloud.OWN_ASSISTANT
    if is_cloud and chunk_chars is None:
        chunk_chars = CLOUD_CHUNK_CHARS
    loaded = []  # (source, conversations)
    claims = []
    profiles = []  # personality reads from prompt replies; latest per assistant wins
    for path in _expand(paths):
        source_id = f's{len(loaded) + 1}'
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
        for c in result.claims:
            if not c.assistants:
                c.assistants = [result.source.assistant]
            claims.append(finalize(c))
        if result.profile:
            result.profile['assistant'] = result.source.assistant
            profiles.append(result.profile)
        loaded.append((path, result.source, result.conversations[:limit] if limit else result.conversations))
    sources = [src for _, src, _ in loaded]
    # Decide which sources the model may read.
    reads: set[str] = set()
    for _, src, convs in loaded:
        if provider is None or not convs:
            continue
        if is_cloud and not allow_cross_provider and src.assistant != cloud.OWN_ASSISTANT[kind]:
            warn(f'Not sent: {src.label} ({src.assistant}) \u2014 same-provider rule. '
                 'Add --allow-cross-provider to send it anyway.')
            continue
        reads.add(src.id)
    plan = [(src, _sendable_chars(convs, None)) for _, src, convs in loaded if src.id in reads]
    plan = [(src, n) for src, n in plan if n > 0]
    reads = {src.id for src, _ in plan}
    # Consent is required for every cloud send. Library callers must pass `confirm` explicitly.
    if is_cloud and plan and (confirm is None or not confirm(plan)):
        raise ConsentDeclined('Nothing was sent.')
    for path, src, convs in loaded:
        if not convs:
            continue
        found = heuristic.extract(convs, src.id)
        src.extractor = 'heuristic'
        if src.id in reads:
            more, stats = llm_extract.extract(
                convs, src.id, provider,
                (lambda d, t, n=path.name: progress(n, d, t)) if progress else None,
                chunk_chars=chunk_chars)
            if stats['chunks'] and stats['failed'] == stats['chunks']:
                raise ProviderError(f'{path.name}: all {stats["chunks"]} model calls failed, so no file was written. '
                                    f'First error: {stats.get("first_error") or "unknown"}')
            src.extractor = f'heuristic+{provider.identity}'
            found = found + more
            warn(f'{path.name}: chunks {stats["chunks"]}, truncated {stats["truncated"]}, '
                 f'failed {stats["failed"]}, dropped quotes {stats["dropped"]}'
                 + (f'. First error: {stats["first_error"]}' if stats['failed'] else ''))
        claims.extend(found)
    claims = [classify(c) for c in claims]
    merged = [classify(c) for c in merge_claims(claims)]
    return Dossier(sources=sources, claims=merged, generated_at=now_utc(), graph=build_graph(merged),
                   profiles=latest_per_assistant(profiles))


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
    print(f'{name}: chunk {done}/{total}', file=sys.stderr, flush=True)


def _write_report(data: dict, out: Path, open_it: bool) -> None:
    out.write_text(render_html(data), encoding='utf-8')
    print(f'Wrote {out}')
    if open_it:
        webbrowser.open(out.resolve().as_uri())


def cmd_prompt(args) -> int:
    text = (PACKAGE_DIR / ('habits-prompt.md' if args.habits else 'prompt.md')).read_text(encoding='utf-8')
    if args.copy:
        for cmd in (['pbcopy'], ['xclip', '-selection', 'clipboard'], ['clip']):
            if shutil.which(cmd[0]):
                subprocess.run(cmd, input=text.encode(), check=False)
                print('Habits prompt copied to the clipboard.' if args.habits else 'Prompt copied to the clipboard.', file=sys.stderr)
                return 0
        print('No clipboard tool found. Printing instead.', file=sys.stderr)
    print(text)
    return 0


def _make_provider(args):
    """Build the cloud provider, or None for local. Raises ValueError / ProviderUnavailable (exit 2)."""
    if args.provider == 'openai':
        if not args.model:
            raise ValueError('Pass --model with a model your OpenAI account can use')
        return cloud.OpenAIProvider(args.model)
    if args.provider == 'anthropic':
        return cloud.AnthropicProvider(args.model or cloud.ANTHROPIC_DEFAULT_MODEL)
    return None


def _consent(provider, assume_yes: bool) -> Callable[[list[tuple]], bool]:
    def ask(plan: list[tuple]) -> bool:
        host = getattr(provider, 'host', None) or (
            cloud.OPENAI_HOST if _kind(provider) == 'openai' else cloud.ANTHROPIC_HOST)
        name = {'openai': 'OpenAI', 'anthropic': 'Anthropic'}.get(_kind(provider), _kind(provider))
        lines = [f'Provider: {name}', f'Model: {provider.model}', f'API host: {host}', 'Will send:']
        for src, chars in plan:
            lines.append(f'  {src.label} ({src.assistant}): {chars:,} characters, about {chars // 4:,} tokens')
        print('\n'.join(lines), file=sys.stderr)
        if assume_yes:
            return True
        if not sys.stdin.isatty():
            raise ValueError('No terminal to ask for consent. Nothing was sent. Run again with --yes to allow it.')
        return input(f'Send this to {host}? [y/N] ').strip().lower() in ('y', 'yes')
    return ask


def cmd_build(args) -> int:
    try:
        provider = _make_provider(args)
        model = args.model if args.provider == 'local' else None
        d = build_dossier([Path(p) for p in args.input], model=model, model_url=args.model_url,
                          assistant=args.assistant, limit=args.limit, progress=_progress,
                          chunk_chars=args.chunk_chars, provider=provider,
                          allow_cross_provider=args.allow_cross_provider,
                          confirm=_consent(provider, args.yes) if provider is not None else None)
    except ConsentDeclined as error:
        print(str(error), file=sys.stderr)
        return 1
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


def _bind_server(handler, port: int, tries: int = 10):
    """Bind 127.0.0.1 on `port`, or the next free port. Returns (server, port)."""
    last_error = None
    for p in range(port, port + tries):
        try:
            return http.server.ThreadingHTTPServer(('127.0.0.1', p), handler), p
        except OSError as error:  # port in use
            last_error = error
    raise OSError(f'No free port in {port}-{port + tries - 1}: {last_error}')


class _NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    """Always serve the current app files: a cached old app.js would miss new features."""

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()


def cmd_serve(args) -> int:
    handler = functools.partial(_NoCacheHandler, directory=str(PACKAGE_DIR / 'web'))
    try:
        server, port = _bind_server(handler, args.port)
    except OSError as error:
        print(f'Error: {error}. Try --port with another number.', file=sys.stderr)
        return 2
    url = f'http://127.0.0.1:{port}/'
    with server:
        print(f'AI Dossier is running at {url}', flush=True)
        print('Only this computer can open it. Press Ctrl+C to stop.', flush=True)
        if args.open:
            webbrowser.open(url)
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
    s.add_argument('--habits', action='store_true', help='print the habits prompt (a quick impression of how you use your AI)')
    s.set_defaults(func=cmd_prompt)
    s = sub.add_parser('build', help='build dossier.json from exports and replies')
    s.add_argument('input', nargs='+')
    s.add_argument('-o', '--output', default='dossier.json')
    s.add_argument('--provider', choices=('local', 'openai', 'anthropic'), default='local',
                   help='who reads your export: a local model (default) or an opt-in cloud API')
    s.add_argument('--model', default=None,
                   help=f'model for extraction. local: e.g. {DEFAULT_MODEL}. anthropic default: '
                        f'{cloud.ANTHROPIC_DEFAULT_MODEL}. openai: required')
    s.add_argument('--allow-cross-provider', action='store_true',
                   help='let a cloud provider read exports from other assistants')
    s.add_argument('--yes', action='store_true', help='skip the cloud consent question')
    s.add_argument('--model-url', default=DEFAULT_URL)
    s.add_argument('--chunk-chars', type=int, default=None, help='override characters per model chunk')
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
    s = sub.add_parser('serve', help='run the web app on 127.0.0.1 (no data needed)')
    s.add_argument('--port', type=int, default=8777, help='first port to try; the next free one is used if busy')
    s.add_argument('--open', action='store_true', help='open the app in your browser')
    s.set_defaults(func=cmd_serve)
    return p


def main(argv: list[str] | None = None) -> int:
    args = make_parser().parse_args(argv)
    return args.func(args)


if __name__ == '__main__':
    raise SystemExit(main())
