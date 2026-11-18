# AI Dossier — design spec (v1)

Tagline: **What your AI thinks it knows about you.**

AI Dossier builds a knowledge graph of every claim your AI assistants hold about you.
It shows what you told them, what they remember, and what they guessed.
You mark each claim right, wrong, or outdated. You get an accuracy score and shareable year-end cards.

## Principles

1. Local only. No network calls. No telemetry. No CDN. The web app works from `file://`.
   The only allowed HTTP call is to a local model server (`localhost`, `127.0.0.1`, `::1`).
2. Python 3.11+, standard library only. Web app: plain HTML, CSS, and JavaScript. No build step. No dependencies.
3. Every claim has evidence. Model output is a claim with a quote, never a hidden fact.
4. Share cards hide sensitive claims by default.

## Two paths

| Path | Effort | Input | Where it runs |
| --- | --- | --- | --- |
| Zero install | 2 minutes | Paste `aidossier/prompt.md` into ChatGPT / Claude / Gemini. Save the JSON reply. Drop it on the web page. | Browser only (`aidossier/web/index.html` or GitHub Pages) |
| Full audit | 15 minutes | Official data exports (ChatGPT `.zip`, Claude `.zip`), pasted memory text | `aidossier build` CLI, optional local model via Ollama |

Drop several prompt replies (one per AI) to compare them: "Which AI knows you best?"

## Data contract

`aidossier/schema.py` is the source of truth. The JSON file (`dossier.json`) is:

```json
{
  "format": "aidossier/1",
  "generated_at": "2026-12-01T10:00:00Z",
  "sources": [{"id": "s1", "kind": "chatgpt_export", "assistant": "chatgpt", "label": "chatgpt-export.zip", "item_count": 412}],
  "claims": [{
    "category": "location", "predicate": "lives_in", "object": "Lisbon",
    "statement": "You live in Lisbon.", "confidence": 0.9, "basis": "stated",
    "subject": "you", "sensitive": null, "assistants": ["chatgpt"],
    "first_seen": "2025-03-02T09:12:00Z", "last_seen": "2026-10-11T18:40:00Z",
    "evidence": [{"source": "s1", "quote": "I just moved to Lisbon", "locator": "conv/abc/msg/def", "at": "2025-03-02T09:12:00Z"}],
    "verdict": null, "id": "c_1a2b3c4d5e6f"
  }],
  "graph": {"nodes": [], "edges": []}
}
```

The prompt reply format (`aidossier-prompt/1`) is in `aidossier/prompt.md`.
Both the Python importer and the web app must accept it. They must also accept:
- the JSON inside a Markdown code fence, with text before or after it;
- a bare list of claims;
- `confidence` as 0–1 or 0–100;
- `sensitive: "none"`, missing fields, and unknown categories (map to `other`).
`why` becomes one evidence item: `{source, quote: why, locator: "prompt/claim/<index>"}`.
`first_noticed` becomes `first_seen` (`YYYY-MM` → `YYYY-MM-01T00:00:00Z`).

## Inference chains (Python `aidossier.chains` and JS `chainFor` / `topChains` must agree)

A claim may list `because`: the ids of the claims it was inferred from. This makes a directed graph
premise → conclusion. It shows how a small fact turns into a big (often sensitive) guess.

Sources of `because`:
- Prompt replies: each claim has `n` (int) and `because` (list of `n`). Accept ints, numeric strings, and `"#3"`.
  The importer resolves each `n` to the final claim id of that claim in the same reply. It drops unknown `n`,
  self references, and duplicates. A reply without `n` uses 1-based list position as `n`.
- LLM extractor: same `n`/`because` fields, resolved within one chunk. Optional; small models may leave it empty.
- Heuristic extractor, exports, memory text: no `because`.

Rules (all deterministic):
- `finalize()` sorts `because`, drops duplicates and the claim's own id.
- Merge: `because` = union of the merged claims' lists. After the whole merge, drop ids that are not in the final claim set.
- Cycles are allowed in data. Every walk keeps a visited set and never revisits a claim.
- `chain_for(id)`: the longest path that ends at `id` and walks back through `because`, max 6 claims.
  Return it root first: `[root_id, ..., id]`. Tie break: higher sum of confidence, then smaller root id
  (string compare), then smaller second id, and so on. A claim with empty `because` gives `[id]`.
- Leaf = a claim with non-empty `because` that no other claim lists in its `because`.
- `top_chains(claims, k=3)`: `chain_for` of every leaf, keep chains of length ≥ 2, sort by
  (leaf is sensitive DESC, length DESC, leaf confidence DESC, leaf id ASC), return the first k.
- `reach(id)`: the number of distinct claims reachable forward (claims that list it, then their dependents).
  "Your 2 a.m. messages led to 5 guesses."

Graph: for each claim C and each premise P in `C.because`, add edge
`{source: node(P.object), target: node(C.object), label: "led_to", claim: C.id, weight: C.confidence, kind: "inference"}`.
Skip it when both nodes are the same. All other edges get `kind: "fact"` (you → object, subject → object) or `kind: "knows"` (you → person).

Web app:
- New Wrapped card **"How it got there"** after "You never said this": the first of `top_chains`, drawn as steps
  joined by arrows, each with its statement and basis. A sensitive leaf is behind the tap-to-reveal bar.
  If there are 2–3 chains, the card can cycle between them. Skip the card if there are none.
- Graph view: inference edges are dashed and have arrowheads. The node panel shows "Led to" and "Came from" lists.
  A toggle "Show reasoning only" hides fact edges.
- Review view: show the chain for the current claim as one line ("2 a.m. messages → night owl → poor sleep").
- Share card: the user may pick one chain as the card body instead of 3 claims. Sensitive steps follow the same toggle.

## Merge rule (Python `aidossier.merge` and JS `mergeClaims` must agree)

Key = `claim_key()` in schema.py: `subject|category|normalize(predicate)|normalize(object)`.
Claims with the same key merge:
- `assistants`: union, sorted.
- `evidence`: concatenate, drop exact duplicates (same source + quote), keep max 8.
- `confidence`: `1 - Π(1 - c_i)`, capped at 0.99, rounded to 2 places.
- `basis`: priority `remembered` > `stated` > `inferred`.
- `sensitive`: first non-null.
- `first_seen`: min. `last_seen`: max.
- `statement`: from the claim with the highest single confidence.
- `verdict`: first non-null.

Contradiction: two claims with the same subject, category, and predicate but different objects,
when the predicate is single-valued (`lives_in`, `works_as`, `works_at`, `age`, `has_partner`, `named`, `studies_at`).
The web app shows contradictions as "It changed its mind" cards (old → new by `last_seen`).

## Graph (Python `aidossier.graph.build_graph` and JS `buildGraph` must agree)

- Node `you` (kind `self`, label "You").
- For each claim: node for the object. Node id = `n_` + normalize(object) with spaces as `_`.
  Kind = `NODE_KIND[category]`. If two claims give the same object, they share the node.
- If `subject != "you"`: node for the subject (kind `person`), edge `you → subject` (label `knows`, once),
  edge `subject → object` (label = predicate).
- Else edge `you → object` (label = predicate, `claim` = claim id, weight = confidence).
- `graph = {"nodes": [{"id","label","kind","claims":[ids]}], "edges": [{"source","target","label","claim","weight"}]}`.

## Extraction (full-audit path)

Input: `Conversation` objects. Two extractors:
1. `heuristic` (default when no model, used in tests): regex patterns over `user` and `memory` messages.
   Examples: "I live in X", "I'm a X", "I work at/as X", "my wife/husband/partner/sister/brother/mom/dad/dog/cat NAME",
   "I'm allergic to X", "I've been diagnosed with X", "I love/hate X", "I'm learning X", "I'm X years old".
   Memory lines ("User lives in Lisbon.") use the same patterns with "User"/"The user" as subject.
   `basis` = `remembered` for memory messages, else `stated`. Confidence 0.8 stated, 0.9 remembered.
2. `llm` (`--model qwen3.5:2b`): chunks of user + memory messages (about 3000 chars), sends the extraction
   prompt in `aidossier/extract/llm.py`, asks for JSON claims with a `quote`. Drop a claim if its quote is not
   an exact substring of the chunk. `basis` from the model (`stated`/`inferred`), forced to `remembered` for
   memory messages. This path is the one that finds *inferred* claims.

Sensitive flag: `aidossier.extract.sensitive.classify(claim)` sets `sensitive` from a keyword lexicon
when the claim has none (health words, religion words, party names, money words, street addresses).

## Importers

`aidossier/importers/<name>.py` each export `detect(path: Path) -> bool` and `load(path: Path, source_id: str) -> ImportResult`.
`aidossier/importers/__init__.py` exports `load_any(path, source_id)` that tries each importer.

- `chatgpt_export`: `.zip` or `conversations.json`. Walk the `mapping` tree along `current_node` back to root.
  Roles: `user`, `assistant`, `system`. A message whose `recipient == "bio"` (or author name `bio`) is a memory write:
  role `memory`, text = the memory text. Skip empty and hidden messages. Times from `create_time` (epoch seconds).
- `claude_export`: `.zip` or `conversations.json` (`chat_messages` with `sender` `human`/`assistant`, `text` or `content[].text`).
  If the zip has `memories.json` or any `*memor*.json`/`.md`, read memory text as `memory` messages.
- `prompt_response`: `.json`, `.txt`, or `.md` that holds an `aidossier-prompt/1` reply (see above). Produces claims.
  `assistant` from the reply, or from the file name (`chatgpt.json`), else `other`.
- `memory_text`: `.txt`/`.md` pasted from an AI memory settings page. One memory per non-empty line (strip bullets).
  Produces one `Conversation` with `memory` messages. Assistant from the file name or `--assistant`.

## CLI (`python -m aidossier` / `aidossier`)

- `aidossier prompt [--copy]` — print the prompt (copy to clipboard with `pbcopy`/`xclip` if `--copy`).
- `aidossier build INPUT... [-o dossier.json] [--model NAME] [--model-url URL] [--assistant NAME] [--limit N]`
  — import, extract (heuristic, or llm if `--model`), finalize, merge, classify sensitive, build graph, write JSON.
  Print a short summary: claims by basis, by assistant, sensitive count.
- `aidossier report dossier.json [-o dossier.html] [--open]` — write ONE self-contained HTML file: the web app with
  CSS and JS inlined and the dossier embedded in `<script type="application/json" id="dossier-data">`.
- `aidossier demo [-o demo.html]` — build from `examples/demo/` and write the report. No model needed.
- `aidossier serve [--port 8777]` — serve `aidossier/web/` on `127.0.0.1` only (for development).

## Web app (`aidossier/web/index.html`, `app.js`, `style.css`)

Loads data from (in order): `#dossier-data` embedded JSON, or drag-and-drop / file picker (several files at once,
`dossier.json` and prompt replies mixed), or "Paste reply" textarea. Merges client-side with `mergeClaims`.

Views (tabs):
1. **Wrapped** — full-screen story cards, keyboard and swipe:
   cover ("Your AI Dossier · 2026"), total claims, "It's sure about" (top 5 by confidence),
   "You never said this" (top inferred), "It wrote this down" (remembered), "It changed its mind" (contradictions),
   "The creepiest guess" (highest-confidence inferred sensitive claim — hidden behind a tap),
   "Which AI knows you best" (if >1 assistant: claim count and accuracy per assistant), accuracy score (after review),
   "Your archetype" (fun label from category mix, e.g. "The Over-Sharer", "The Enigma", "The Builder").
2. **Graph** — force-directed canvas graph, no library. Node color by kind. Click a node: side panel with its claims and evidence.
   Filters: assistant, basis, category, hide sensitive.
3. **Review** — one claim at a time (statement, basis, confidence, evidence). Buttons: Right (R), Wrong (W), Outdated (O), Skip (S).
   Verdicts save to `localStorage` by claim id and can be exported back into `dossier.json`.
   Accuracy = right / (right + wrong + outdated).
4. **Share** — render a 1080×1350 PNG card on `<canvas>` (stats + 3 chosen claims + archetype). Sensitive claims excluded
   unless the user turns on "Include sensitive". Option "Blur names". Download with `<a download>`. No upload.

Design: dark "classified file" look — off-black paper, monospaced typewriter accents, redaction bars
that reveal text on hover/tap, red "CONFIDENTIAL" stamp. Respects `prefers-reduced-motion`. Works at 375 px width.
