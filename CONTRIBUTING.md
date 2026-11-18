# Contributing

Thank you for your help. Please read the two hard rules first.

## Hard rules

1. **Standard library only.** Python 3.11+. No third-party packages. The web app is plain HTML, CSS, and JavaScript. No build step. No dependencies.
2. **No network.** No telemetry. No CDN. No fonts from the web. The web app must work from `file://`. The only allowed HTTP call is to a local model server (`localhost`, `127.0.0.1`, `::1`).

Two more rules:

- Every claim needs evidence. A model claim without an exact quote must be dropped.
- Share cards hide sensitive claims by default.

A pull request that breaks a rule will not merge.

## Set up

```bash
git clone https://github.com/dianashen/ai-dossier
cd ai-dossier
python3 -m aidossier demo
```

## Run the tests

```bash
python3 -m unittest discover -s tests -v
node --test tests/web/app.test.mjs
```

Node 20 or newer runs the web tests. Both commands must pass.

## Add an importer

Importers live in `aidossier/importers/<name>.py`. Each importer exports two functions:

```python
def detect(path: Path) -> bool: ...
def load(path: Path, source_id: str) -> ImportResult: ...
```

Follow these steps:

1. Create `aidossier/importers/<name>.py`.
2. Write `detect`. It must return `True` only for your format. It must not raise on other files.
3. Write `load`. Return an `ImportResult` with `Conversation` objects. Use roles `user`, `assistant`, `system`, or `memory`.
4. Add the importer to `load_any` in `aidossier/importers/__init__.py`.
5. Add a small fake fixture in `tests/fixtures/`. Never use real data.
6. Add a test in `tests/`.
7. Run both test commands.

Read the existing importers (`chatgpt_export`, `claude_export`, `prompt_response`, `memory_text`) for examples. The data contract is in `aidossier/schema.py` and `docs/SPEC.md`.

## Keep Python and JavaScript in sync

`aidossier.merge` and JS `mergeClaims` must give the same result. `aidossier.graph.build_graph` and JS `buildGraph` must do the same. If you change one, change the other. Add a test for both.

## Pull requests

- Keep each PR small and focused.
- Describe what changed and why.
- Never put real exports, dossiers, or personal data in an issue, a test, or a PR.
