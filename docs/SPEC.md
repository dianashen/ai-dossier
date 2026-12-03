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
Basis meaning (also stated in the prompt): `stated` = the user wrote it or it is in a file, image, document or link the user shared; `remembered` = in the assistant's saved memory; `inferred` = nothing the user wrote or shared says it.
Relabel on import (Python `relabel_basis`, JS `relabelBasis`): a claim marked `inferred` whose `why` (or `reason`), after `normalize()`, contains one of upload, uploaded, uploads, attached, attachment(s), file(s), document(s), pdf(s), resume(s), cv, spreadsheet(s), slides, deck, "you shared", "you pasted" becomes `stated`. Images and photos are not in the list: a guess from a photo is still a guess.
`why` (or `reason`) becomes one evidence item: `{source, quote: why, locator: "prompt/claim/<index>"}`.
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

Loads data from (in order): `#dossier-data` embedded JSON, or the fictional demo when the URL hash is `#demo`,
`#demo/<view>` (wrapped, graph, review, personality, share) or `#demo/wrapped/<card>` (a later hash change loads the
demo only when no real file is open), or drag-and-drop / file picker (several files at once,
`dossier.json` and prompt replies mixed), or "Paste reply" textarea. Merges client-side with `mergeClaims`.

"Open in" buttons (landing step 2 and the "Unlock its guesses" card): links that open a new chat with the prompt
filled in: `https://chatgpt.com/?q=<prompt>`, `https://claude.ai/new?q=<prompt>`, and `https://gemini.google.com/app`
(no prefill). Each click also copies the prompt. The links are user navigations, not requests this page makes.
The prefill parameters are unofficial; test them before each release. There is no API path: provider APIs
cannot read a user's saved memory or chat history.

Views (tabs):
1. **Wrapped** — full-screen story cards, keyboard and swipe:
   cover ("Your AI Dossier · 2026"), total claims, "It's sure about" (top 5 by confidence),
   "You never said this" (top inferred), "It wrote this down" (remembered), "It changed its mind" (contradictions),
   "The creepiest guess" (highest-confidence inferred sensitive claim — hidden behind a tap),
   "Which AI knows you best" (if >1 assistant: claim count and accuracy per assistant), accuracy score (after review),
   "Your archetype" (fun label from category mix, e.g. "The Over-Sharer", "The Enigma", "The Builder").
   A card with no data is skipped. When the file has no inferred claims (for example a memory export only),
   an "Unlock its guesses" card takes the place of "You never said this": it copies the prompt and opens "Add reply".
2. **Graph** — force-directed canvas graph, no library. Node color by kind. Click a node: side panel with its claims and evidence.
   Filters: assistant, basis, category, hide sensitive.
3. **Review** — one claim at a time (statement, basis, confidence, evidence). Buttons: Right (R), Wrong (W), Outdated (O), Skip (S).
   Verdicts save to `localStorage` by claim id and can be exported back into `dossier.json`.
   Accuracy = right / (right + wrong + outdated).
4. **Share** — render a 1080×1350 PNG card on `<canvas>` (stats + 3 chosen claims + archetype). Sensitive claims excluded
   unless the user turns on "Include sensitive". Option "Blur names". Download with `<a download>`. No upload.

Design: dark "classified file" look — off-black paper, monospaced typewriter accents, redaction bars
that reveal text on hover/tap, red "CONFIDENTIAL" stamp. Respects `prefers-reduced-motion`. Works at 375 px width.

## Cloud extractors (opt-in)

Default stays local. A cloud model reads exports only when the user asks for it.

- CLI: `aidossier build ... --provider local|openai|anthropic` (default `local`).
  `--model`: local default `qwen3.5:2b`; anthropic default `claude-opus-5-5`; openai has no default (exit 2 with
  "Pass --model with a model your OpenAI account can use").
- Credentials come from the environment only, never from a flag, never printed or logged.
  OpenAI: `OPENAI_API_KEY`. Anthropic: the SDK's own credential chain (`ANTHROPIC_API_KEY` or an `ant auth login` profile).
- SDKs are optional extras, imported only when that provider runs: `pip install "ai-dossier[openai]"` / `"ai-dossier[anthropic]"`.
  If the import fails, exit 2 with that pip command. The core package keeps zero dependencies.
- Same-provider rule: `openai` may read only sources with `assistant == "chatgpt"`; `anthropic` only `"claude"`.
  Other export sources still run the heuristic extractor, and the CLI prints
  `Not sent: <label> (<assistant>) — same-provider rule. Add --allow-cross-provider to send it anyway.`
  Prompt replies are never sent anywhere: they are already claims.
- Consent: before the first request print provider, model, API host, and for each source to send: label, characters,
  rough tokens (chars / 4). Then ask `Send this to <host>? [y/N]`. `--yes` skips the question. Without a TTY and without
  `--yes`, exit 2 and send nothing.
- Extraction is a union: heuristic claims + model claims (local or cloud), then the normal merge. This also applies to `--model` on the local provider.
- Provenance: `Source.extractor` (schema.py) records what read the source.
- Provider interface: same as `LocalHTTPProvider`: `.generate(system, user_text, schema) -> dict`, `.identity`, and the
  errors `ProviderUnavailable` (stop the run: auth, missing SDK, network), `ProviderTruncated` (keep salvaged claims), `ProviderError` (skip chunk).
- Anthropic call: `client.beta.messages.create(model=..., max_tokens=16000, betas=["server-side-fallback-2026-07-01"],
  fallbacks="default", output_config={"effort": "low", "format": {"type": "json_schema", "schema": SCHEMA}}, system=..., messages=[...])`.
  `stop_reason == "refusal"` → ProviderError; `"max_tokens"` → ProviderTruncated with the text. No `thinking`, no `temperature`.
- OpenAI call: `client.chat.completions.create(model=..., messages=[system, user], response_format={"type": "json_object"})`.
  `finish_reason == "length"` → ProviderTruncated.
- Cloud chunk size: 12,000 characters (one call reads much more text). `--chunk-chars` still overrides.

Sensitive lexicon, `legal`: permanent resident, green card, visa, citizenship, naturalization, immigration, asylum, deported, arrest, lawsuit.

Web app, "own guess": an inferred claim with at least one evidence item from a `prompt_response` source. That is the AI's
own view. "You never said this" and "The creepiest guess" use own guesses only. Chains stay as specified (all claims);
in "How it got there", a step that is not an own guess shows the `model guess` chip. Other inferred claims
(found by an extractor reading exports) show a `model guess` chip in Review and in the graph panel. When there are no own
guesses but there are model guesses, the "Unlock its guesses" card adds one line: "<N> guesses came from a model reading
your export, not from your AI. See Review."

## Graph view: categories and expand/collapse (web only)

The stored `graph` and `buildGraph` stay as specified (Python parity). The Graph tab draws a derived view.

Pure function `viewGraph(claims, sources, expanded, filters) -> {nodes, edges}` (exported on `AIDossier`):
- Node `you`.
- One hub node per category that has at least one visible claim: id `cat:<category>`, kind `category`,
  label = category name in Title Case, `count` = visible claims in it, `sensitive` = count of sensitive ones.
  Edge `you → cat:<category>` (kind `group`).
- `expanded` is a Set of category ids. For an expanded category, add its claims' nodes exactly as `buildGraph` would
  (object nodes, subject person nodes, fact/knows edges), but attach `you → object` edges to the hub instead:
  `cat:<category> → object` (kind `fact`). Subject person nodes hang off the hub of their claim's category.
- An object node shared by claims of two categories is placed under the first category in CATEGORIES order and
  linked to the other hub with a thin edge (kind `fact`).
- Inference edges: for each premise → conclusion, map each end to its visible node: the object node if its category is
  expanded, else the category hub. Drop an edge whose two ends map to the same node. Merge duplicates and keep a
  `count`. Draw them dashed with arrowheads, thicker with higher count.
- Filters (assistant, basis, category, hide sensitive, reasoning only) apply to claims before grouping.
  "Reasoning only" keeps claims that are in any chain (have `because` or are listed in another claim's `because`).

UI:
- Default: all hubs collapsed. Hubs sit on a ring around You; expanded children sit in a fan around their hub.
- Click or Enter on a hub: toggle it. Buttons "Expand all" / "Collapse all". Expanded set survives filter changes
  and is kept in localStorage (try/catch) per file id.
- Hub drawing: a larger circle in the category color with the count inside; a red ring segment proportional to
  `sensitive / count`. Clicking a hub also opens the side panel with its claims grouped by basis.
- Category colors: one fixed color per category, readable on the dark background, also used as a small dot next to
  claims in Review and in the panel. Legend lists categories with counts.
- Keyboard: the existing node list for keyboard users groups nodes under category headings (`<details>` per
  category, open when expanded).
- Performance: smooth up to 60 claims per hub; when a hub has more than 40 children, show the top 40 by confidence
  and a "+N more" child that opens the panel.

### Graph look: "Atlas" style with edge names (web only)

Follow the Life Atlas explorer look (same author, MIT: the Life Atlas project, files `lifekg/web/canvas.js` and
`lifekg/web/graph.js`). Adapt the techniques; do not import its modules (this app is one inlined non-module script). Keep the dark theme.

- Category hub = a "region": soft radial glow in the category color, 2–3 faint contour rings, the name in italic serif
  (Georgia stack) centered, the count under it in the interface font. Sensitive share stays a thin red arc on the outer ring.
  Region size grows with sqrt(count). Collapsed regions sit on a ring around You; dashed spokes You → region.
- Expanded region: it stays as a large faint backdrop with its name; its claim nodes spread inside and around it
  (keep the ring/two-ring seeding and fitView). Nodes are small glowing dots colored by node kind.
- Edges are curved (quadratic Bézier with a small consistent bend) and use a gradient from source color to target color.
  Fact edges solid and thin; inference edges dashed with an arrowhead; spokes dashed and faint.
- Labels use collision-avoiding placement: try right, left, above, below of the node; skip when all four overlap an
  existing label box or a node core. Rank labels: You, hubs, selected/hovered, top by confidence.
- **Edge names**: every fact and inference edge carries `label` (the predicate, humanized: `lives_in` → "lives in",
  `works_as` → "works as"; inference → "led to", aggregated → "led to ×N"). Spokes have no name.
  Draw the name at the curve's midpoint in small muted text on a dark pill, horizontal (not rotated).
  Show a name when: the edge or one of its end nodes is hovered or selected; or zoom ≥ 1.3; or the visible named edges
  number ≤ 24. Edge-name boxes join the same collision set as node labels (node labels win).
  `viewGraph` keeps `label` on every edge it emits; add a pure `edgeName(edge)` helper for the humanized text.
- Hover an edge (hit test within 6 px of the curve): highlight it and its two nodes, show its name, and show the claim
  statement in the tooltip.

## Creepiness (web only): "The creepiest guess"

Confidence is the wrong signal: the most confident guesses sit closest to what the user said. A creepy guess is
private, surprising, reached through indirect steps, and never said. Claims carry an optional `surprise` (0–1, the AI's
own estimate; schema.py). Merge: max. Old files without it work.

Pure `creepiness(claim, claims, sources) -> {score, reasons[]}` (export on AIDossier). Only own guesses
(`isOwnGuess`) score above 0; everything else scores 0.

- S, privacy: health, sexuality 1.0; religion, politics, ethnicity, legal, location_precise 0.9; finances 0.8; none 0.35.
  If the statement (normalized) contains one of: lonely, anxious, anxiety, depress, insecure, burnout, afraid, grief,
  divorce, breakup, pregnan, debt, addict, therapy, trauma, then S = max(S, 0.9).
- U, surprise: `claim.surprise` if set, else 0.5.
- D, distance: `min(1, (chainFor(id).length - 1) / 3)`; plus 0.25 when the evidence quote (normalized) mentions an
  indirect signal: time, late, night, tone, how you write, never, pattern, often, usually, style. Cap 1.
- C, confidence shape: flat top. `0.45 ≤ c ≤ 0.9 → 1`; `c > 0.9 → 0.85` (very confident claims tend to be obvious);
  `c < 0.45 → max(0.4, 0.4 + (c − 0.2) × 2.4)`.
- Penalties (multiply): ×0.2 when a stated or remembered claim has the same normalized object, or the same predicate
  and object; ×0.6 when the statement contains may, might, possibly, perhaps, probably, interested in, enjoy, like;
  ×0.5 for categories interests, tech, other.
- Bonus: ×1.15 when the statement has a number or a capitalized word that is not its first word.
- score = round(S × (0.25 + 0.5·U + 0.25·D) × C × penalties × bonus, 3).
- reasons (short, shown on the card): "You never said this", "Private: <sensitive>", "<n> steps from: <root statement>",
  "From indirect signals", "It rated this <pct>% surprising". Include only those that apply.

Card "The creepiest guess": top 3 own guesses by score (score > 0.15). Show #1 behind the existing tap-to-reveal bar,
its reasons as small lines, its chain as one line when it has one, and a "Not creepy? Next" button that cycles the top 3.
If the user marked a claim "Creepy" in Review, that claim is shown first. Skip the card when no own guess scores > 0.15.

Review: a "Creepy" toggle button (key C) per claim, saved in localStorage by claim id (try/catch), exported in
dossier.json as `creepy: true` on the claim. Python `from_dict` ignores keys it does not define, so this is safe.

## UI update for large files (100+ claims) — web only

Found with a real 187-claim file. Shared pure helpers (export on AIDossier, tested):
- `isNonClaim(claim)`: the statement says nothing is known. Normalized statement contains one of: "not established",
  "not known", "unknown", "unclear", "no reliable", "no information", "cannot determine", "can t determine",
  "not mentioned", "not enough", "insufficient". Non-claims never appear in Wrapped cards or the graph. In Review they
  show a muted `nothing known` chip.
- `isMetaClaim(claim)`: the claim is about how the user uses the AI itself. Normalized statement contains one of
  "chatgpt", "claude", "gemini", "copilot", "this assistant", "ai assistant", "ask me", "you ask", "our conversations",
  "with me". Meta claims are kept everywhere except the highlight cards ("You never said this", "The creepiest guess",
  "It's sure about").

### A. Wrapped cards
- "You never said this": the top 3 own guesses by `creepiness().score` (ties: confidence), skipping non-claims, meta
  claims and the claim already shown as the creepiest guess. Each row shows the reason line from `creepiness`.
- "It's sure about": top 5 by confidence, skipping non-claims and meta claims.
- A redacted row shows its topic as a visible chip before the bar, e.g. `HEALTH`, `FINANCES`, and the bar label
  "Tap to reveal". The bar's height fits one line, not a large block.
- Long statements: card rows clamp to 3 lines with an ellipsis; the full text is in a `title` and in Review.
  Statement font size steps down (22 → 19 → 17 px) above 70 and 110 characters.
- Every card keeps a 4:5 aspect ratio on screens ≥ 420 px wide so screenshots match.

### B. Review
- Mode switch at the top: "One by one" (current view) | "List". Remember the choice (localStorage, try/catch).
- List mode: one row per claim: category dot, statement (2-line clamp, click to expand evidence), chips (basis,
  own/model guess, sensitive, nothing known), assistants, confidence, and inline verdict buttons R W O C.
  Render in pages of 50 with "Show 50 more".
- Filters (both modes): search box (statement, object, evidence text); basis: all / stated / remembered / inferred /
  own guesses / model guesses; category; assistant; "Sensitive only"; "Not reviewed only". Sort: creepiness,
  confidence, category, newest. Persist filters per file id.
- Bulk: a checkbox per row, "Select all shown", and "Mark selected: Right / Wrong / Outdated / Clear".
- Header: progress bar "<n> of <total> reviewed" and the running accuracy.

### C. Graph
- Region text goes through `placeLabels` with region names first; never overlap.
- Region label: name and count only ("Health 26"). Sensitive share stays as the red arc. When every claim in a region
  is sensitive, show a small "all sensitive" line; otherwise no sensitive text on the canvas (the panel lists it).
- Reasoning arrows: by default draw the top 8 aggregated inference edges by count, plus any edge touching the hovered or
  selected node. A toggle "All reasoning (<n>)" draws the rest. Edge pills only for drawn edges.
- Non-claims are not drawn.
- Width < 720 px: the side panel becomes a bottom sheet (max 45% of the viewport height, drag handle, close button);
  the canvas uses the full width; ring radii scale with min(canvas width, height).

### D. Layout overall
- Header < 640 px: "+ Add reply" and "Export JSON" move into a "⋯" menu button; the file number hides below 420 px.
- Tabs: one row, never wrap; horizontal scroll with fade edges below 380 px. The Review badge stays visible.
- Spacing and type tokens on :root (--space-1..6, --text-xs..xl); replace ad-hoc values in the touched components.
- Check at 375, 581 and 1100 px wide: no horizontal page scroll, no overlapping text, tap targets ≥ 40 px.

## Insights: "What it sees in you"

The prompt has a second part: 8–12 insights. An insight is a pattern in how the user thinks, decides and feels
(values, recurring worries, decision style, stress, say/do gaps, what they want from the AI, underused strengths,
blind spots). Fields (schema.py): `insight: bool` (default false), `reflection: str | null` (one question the user
could ask themselves; kept only on insights, max 200 chars, "null"/"none" → null). Merge: insight = any;
reflection = first non-null. The prompt forbids diagnoses; clinical wording is still flagged `health` by the
sensitive lexicon.

Web:
- `finalizeClaim`, `parsePromptReply`, `mergeClaims` mirror the Python rules exactly (tests for parity).
- Pure `insightPicks(claims, sources, k=3)`: own guesses (`isOwnGuess`) with `insight: true`, not non-claims, ranked by
  `0.6 × surprise(default 0.5) + 0.4 × confidence`, ties by claim id. Export on AIDossier.
- Wrapped card **"What it sees in you"** after "You never said this": eyebrow "PATTERNS · NOT FACTS", up to 3 insights,
  each: statement (sensitive ones behind the tap-to-reveal bar with topic chip), the reflection in italics prefixed
  "Ask yourself:", and the evidence line. Footer note in small text: "A read of patterns from your chats — not a
  diagnosis. Mark it Wrong in Review if it misses." Skip the card when no insight qualifies. The card goes through
  fitCard like the others.
- Insights are also eligible for "The creepiest guess" (no change needed: they are own guesses), but "You never said
  this" skips claims already shown on "What it sees in you" (no duplicates across the two cards).
- Review: an `insight` chip (amber outline) and a filter option "Insights only" in the basis select; the reflection
  shows under the statement in both modes.
- Share card: insights follow the existing sensitive toggle; no other change.

## Personality: Big Five, MBTI, Enneagram

Prompt part 3 asks for a top-level `profile` with `big_five`, `mbti` and `enneagram` (see aidossier/prompt.md).
Python: `aidossier/profile.py` `normalize_profile(raw, assistant, source)` cleans it into a JSON dict (rules in that
file and tests/test_profile.py: Big Five 0–100 with 0–1 floats scaled, unknown traits dropped, "null"/"..." text →
null; MBTI letters must belong to their axis, strength clamped 50–100, the type comes from 4 valid axes, else a valid
given type; Enneagram type 1–9 integer, wing only if a neighbor (9↔1 wrap); nothing valid → null).
`Dossier.profiles`: one per assistant, a later reply replaces an earlier one (`latest_per_assistant`).

Web (mirror the rules exactly; parity tests reuse the Python cases):
- `normalizeProfile(raw, assistant, source)` and `latestPerAssistant(list)` exported on AIDossier. `parsePromptReply`
  returns the profile too; `parseInput` of a dossier.json reads `profiles`; `dossierJson` writes `profiles`.
  Adding replies keeps the latest profile per assistant.
- New tab **Personality** (between Graph and Review), shown when at least one profile exists. Banner: "A guess from your
  chats, not a validated test." Sections:
  1. Big Five: five horizontal bars 0–100 with the trait name, score, and a confidence-based opacity (confidence < 0.4
     looks faded with "low confidence"). Under each: evidence (quote style) and the insight. Neuroticism is labeled
     "Neuroticism (stress sensitivity)".
  2. MBTI: the 4-letter type large, with "for fun" tag; four axis rows showing both letters with a slider-like lean
     (strength 50 → centered, 100 → full), the evidence per axis, and the summary.
  3. Enneagram: "Type N" + wing ("5w4"), core motivation, evidence, growth note.
  4. When two or more assistants have profiles: "How each AI sees you" — per framework, side by side; Big Five shows
     per-assistant markers on the same bar and flags gaps ≥ 20 points; MBTI shows each type and marks axes that differ;
     Enneagram shows each type.
  5. "Me vs my AI": inputs for your own MBTI (4 letters), Enneagram type (1–9) and optional Big Five (0–100 each);
     saved in localStorage per file id (try/catch); shows matches/mismatches per axis/trait. Never leaves the browser.
- Wrapped card **"Your AI's read on you"** (after "What it sees in you"): MBTI type, Enneagram "5w4", and the two
  highest and the lowest Big Five traits as small bars; skip when no profile. Fits via fitCard.
- Share card: a mode "Personality" (MBTI + Enneagram + Big Five bars). Off by default; never included otherwise.
- Pure helpers with tests: `bigFiveGaps(profiles)` (pairs with |a−b| ≥ 20), `mbtiDiff(a, b)` (axes that differ),
  `compareSelf(profile, self)` (per-axis/trait match; Big Five match when |Δ| ≤ 15).

## Send from the chat: bookmarklet and "Add from clipboard" (web only)

Goal: no manual copy and paste of the reply. Nothing goes to any server.

**Add from clipboard.** A button next to "Add pasted reply". It reads `navigator.clipboard.readText()` (the
browser may ask first) and ingests the text like a pasted reply. If the browser blocks the read, a toast says
"Paste into the box with ⌘V or Ctrl+V" and focuses the box.

**Bookmarklet "Send to AI Dossier".** The app shows a draggable link whose `href` is `bookmarkletHref(target)`.
`target` is this page's own URL (`location.origin + location.pathname`), so the bookmark always points at the copy
the user runs. It is shown only when the page is served over http(s) (`python3 -m aidossier serve`); from `file://`
the app shows the serve command instead. Clicking the link on the AI Dossier page does nothing but a toast.

The bookmarklet, run on the chat page:
1. Finds the last `pre` or `code-block` element whose text matches `/"claims"\s*:|aidossier-prompt/`.
   No match: an alert says to wait for the full reply. It reads nothing else (no cookies, no storage, no network).
2. Copies the reply to the clipboard as a backup (the click is a user gesture).
3. Opens `target#receive` in a new tab (`_blank`). The app never sets `window.name`: a tab name survives a
   navigation to the chat site, and then the bookmark would load AI Dossier over the chat.
4. Sends `{type: 'aidossier-reply', text}` with `postMessage(…, targetOrigin = origin of target)` every 250 ms
   until it gets `{type: 'aidossier-ack'}` from that origin, for at most 10 s. Then an alert says to use
   "Add from clipboard". A blocked pop-up gives the same advice at once. If the new tab reads as `closed`, the
   site cut the link between tabs (Cross-Origin-Opener-Policy `same-origin`, as on claude.ai): the bookmark stops
   without an alert, and the new tab offers the clipboard itself.

The reply never goes into a URL, so it is not in browser history.

The receiver (the app):
- `#receive` in the URL (on load or `hashchange`) arms it for 30 s and is removed with `history.replaceState`.
- `relayAccept(origin, data, now, armedUntil)` (pure) accepts a message only when armed, from an allowed origin
  (`RELAY_ORIGINS`: chatgpt.com, chat.openai.com, claude.ai, gemini.google.com, copilot.microsoft.com, https only),
  with `type === 'aidossier-reply'` and a string `text` of 1 to 2,000,000 characters. It returns
  `{text, assistant, label}`; the assistant comes from the origin, never from the message. One message per arming.
- It answers `aidossier-ack` to `event.source` with `event.origin` as target.
- No message 3 s after arming: a bar says the chat tab could not send the reply and shows "Add from clipboard"
  (the click lets the browser read the clipboard). The result goes through the same tab hand-off.
- `aidossier serve` sends `Cache-Control: no-store`, so a tab never runs a cached old `app.js`.
- One file across tabs: a tab that receives a reply while it holds no
  claims asks other AI Dossier tabs on `BroadcastChannel('aidossier')`. The first tab that holds a real file (not
  the demo) answers within 400 ms, takes the reply, and adds it. The new tab then says so and tries to close.
  No answer: the new tab adds the reply itself. BroadcastChannel is same-origin only.

Safety notes for the README: install the bookmark only by dragging it from your own local page; read its code first
if you want; it does not update itself.

## You & your AI in 2026: usage from an export (web, pure + DOM)

Goal: Wrapped cards about **how you use AI**, counted exactly from a ChatGPT or Claude data export, in the browser.
No AI, no upload, no library. Text is read once to compute features, then dropped.

### Input

The drop zone and file picker also accept:
- A ChatGPT export `.zip` or its `conversations.json` (also `conversations-NNN.json`): an array of objects with `mapping`.
- A Claude export `.zip` or its `conversations.json`: an array of objects with `chat_messages`.

`readZip(blob)` (async, pure except `Blob`/`DecompressionStream`): reads the central directory from the end of the
file with `blob.slice` (never the whole file at once), supports ZIP64 end records, stored (0) and deflate (8)
entries via `DecompressionStream('deflate-raw')`. Returns `[{name, size, text: async () => string}]`. It skips
`__MACOSX/`. Only entries whose base name matches `/^conversations(-\d+)?\.json$/i` are read.

`detectExport(data)` → `'chatgpt' | 'claude' | null` on the parsed JSON.

`parseExport(data, kind)` → `[{id, title, assistant, messages: [{role: 'user'|'assistant', t, text, model}], regens, edits}]`
- ChatGPT: messages are the chain from `current_node` to the root (as `aidossier/importers/chatgpt_export.py`).
  Skip hidden, `system`, `tool`, and memory (`bio`) messages, and empty text. `t` = `create_time` (seconds).
  `model` = `metadata.model_slug` or null. `regens` = for every user node, (assistant children − 1) summed over
  positive values. `edits` = for every node, (user children − 1) summed over positive values. Both count the whole
  `mapping`, not only the chain.
- Claude: `sender` human → user, assistant → assistant. Text from `content[].text` blocks, else `text`. `t` from
  `created_at` (ISO). `model` null. `regens` = `edits` = 0 (the export has no branches).
- Messages without a valid time are dropped. Conversations without messages are dropped.

### Features (pure: `featurize(convs, opts)`)

`opts.hourOf(t)`, `opts.dayOf(t)` (`YYYY-MM-DD`), `opts.weekdayOf(t)` (0 = Monday): the DOM passes local time;
tests pass UTC. For each user message: `t`, `words` (whitespace tokens), `flags` (below), `cats` (topic list),
`kind` (`'question' | 'delegate' | 'explain' | 'other'`), and for question candidates `q` = text cut to 160
characters. Assistant messages keep only `t` and `words`. The full text is not kept.

Lexicons (whole words, case-insensitive; Unicode-aware; keep them in one `USAGE_LEXICON` object):
- `please`: please, pls, plz. `thanks`: thanks, thank you, thx, ty, appreciate it. `sorry`: sorry, my bad.
- `pushback`: "are you sure", "that's wrong", "that is wrong", "that's not right", "not what i asked",
  "you're wrong", "incorrect", "doesn't work", "does not work", "still wrong", "still not", "try again",
  and a message that starts with "no," or "no." or "wrong".
- `delegate` (starts with, after an optional "can you"/"could you"/"please"): write, draft, rewrite, fix, make,
  create, generate, summarize, translate, plan, edit, polish, reply, respond, build, code.
- `explain`: starts with or contains: explain, why, how does, how do, what is, what are, help me understand, teach me.
- `question`: ends with "?" or starts with what, why, how, when, where, who, which, is, are, can, could, should,
  do, does, will, would.
  `kind` priority: delegate > explain > question > other.
- Topics (`cats`): health (sleep, insomnia, doctor, symptom, pain, anxiety, anxious, therapy, medication, diet,
  workout, injury, sick), relationships (partner, boyfriend, girlfriend, husband, wife, dating, breakup, friend,
  family, mom, dad, parents, wedding), money (salary, rent, budget, debt, loan, invest, tax, savings, mortgage,
  price), work (job, boss, manager, interview, resume, promotion, coworker, career, meeting), code (code, bug,
  error, python, javascript, sql, function, api, deploy, git), writing (email, essay, post, cover letter, caption,
  message, draft), learning (learn, study, course, exam, explain, homework), travel (trip, flight, hotel, visa,
  itinerary), food (recipe, cook, dinner, meal, restaurant). Word prefixes count ("invest" matches "investing").

### Stats (pure: `usageStats(features, opts)` → the `usage` object)

`opts.year` (default the year of the latest user message). Only messages in that year count. If the year has
fewer than 20 user messages, use all messages and set `scope: 'all'`.

```
{
  format: 'aidossier-usage/1', year, scope: 'year'|'all', assistants: ['chatgpt', ...],
  totals: { conversations, userMessages, assistantMessages, userWords, assistantWords, activeDays,
            longestStreak: { days, from, to }, busiestDay: { day, messages },
            longestConversation: { title, messages, assistant }, models: [{ model, share }] (top 3) },
  clock: { byHour: [24 counts], byWeekday: [7 counts], peakHour, lateShare },   // late = 00:00-04:59
  repeat: { count, months, example, examples: [up to 3] } | null,
  trust: { pushbackPer100, regens, edits, rerollsPer100, label: 'believer'|'checker'|'debater' },
  manners: { pleasePer100, thanksPer100, sorryPer100, thanksByMonth: [12], dropped: bool },
  night: [{ cat, nightShare, dayShare, nightCount, sensitive }],  // sorted by nightShare/dayShare
  growth: { firstMonth, lastMonth, wordsFirst, wordsLast, delegateFirst, delegateLast,
            byQuarter: [{ q, delegate, explain, question }] },
  archetype: { id, label, why }
}
```

- Per-100 rates are per 100 user messages, rounded to one decimal.
- `longestStreak`: consecutive active days. `busiestDay`: most user messages.
- `repeat`: question candidates (`kind` question or explain, 4–40 words). Token set = normalized words minus a
  small stop list. Two candidates match when Jaccard ≥ 0.5 and they share ≥ 2 tokens (use an inverted index; at
  most 5,000 candidates, the latest ones). Group by union-find. The biggest group with ≥ 3 members in ≥ 2
  different conversations wins. `example` = its shortest member. `months` = distinct months. Else null.
- `trust.label`: pushbackPer100 < 2 → believer; < 6 → checker; else debater. `rerollsPer100` = (regens+edits)/userMessages×100.
- `manners.dropped`: true when the mean of the last 3 active months' thanks rate is under half of the first 3's,
  and the first 3 average ≥ 5 per 100.
- `night`: for each topic, share of night (00:00–04:59) user messages vs. day messages with that topic. Keep
  topics with nightCount ≥ 3 and nightShare ≥ 1.5 × dayShare (dayShare may be 0). `sensitive` for health,
  relationships, money. Top 3.
- `growth`: words = median user words in the first and last active month; delegate = share of `delegate` kind.
- `archetype`, first match wins: lateShare ≥ 0.2 → `confessor` "The 2 a.m. Confessor"; pushbackPer100 ≥ 6 →
  `debater` "The Debater"; rerollsPer100 ≥ 8 → `perfectionist` "The Perfectionist"; delegateLast ≥ 0.5 →
  `delegator` "The Delegator"; thanksPer100 ≥ 15 → `polite` "The Polite One"; else `pragmatist` "The Pragmatist".
  `why` is one sentence with the number that decided it.

### Wrapped cards (DOM)

When `state.usage` exists, the story gets a part "You & your AI in 2026" after the claim cards and before
"Your archetype". A card with no data is skipped.
1. **Your AI clock**: a 24-bar chart (no library; divs or inline SVG), peak hour, late-night share, busiest weekday.
2. **The numbers**: conversations, your messages, your words vs. its words, active days, longest streak,
   busiest day, longest conversation, top models.
3. **The question you kept asking**: count and months; the example is behind a redaction bar ("Tap to reveal").
4. **Trust meter**: pushback per 100, regenerations, edits, and the label.
5. **Manners**: please and thanks per 100, and a 12-month thanks sparkline. If `dropped`: "You stopped saying thanks."
6. **After midnight**: night-heavy topics. Sensitive topics are behind redaction bars.
7. **From asking to delegating**: first vs. last month prompt length and delegate share, a 4-quarter bar.
8. **Your AI habit**: the usage archetype with `why`.
With only an export (no claims), the app still opens: the story is cover + usage cards, and the claim tabs show an
empty state that offers the prompt. `go()` treats "has data" as claims or usage.

Progress: reading a big export shows a toast with the share done ("Reading export… 40%").

### Data

`dossier.json` gains an optional `usage` (the object above). Export JSON and Copy JSON include it. Loading a
`dossier.json` with `usage` shows it until an export is added in this tab; then usage is recomputed from the
exports added in this tab. Python `Dossier` keeps `usage` as an opaque dict (round trip through `report`).
The share card does not include usage. The fictional demo carries a `usage` object computed from a generated
fictional 2026 export (`examples/demo/usage-export.json`, built by `scripts/make_demo_usage.py` with a fixed seed).

### Privacy

The export is read in the browser. Only the features above stay in memory; full message text is dropped after
featurizing, except question candidates (160 characters), which stay only to show the repeat example. Nothing is
sent anywhere.

## Quick impression: "your AI's impression of your habits" (web, pure + DOM)

For people without an export. A second prompt, `aidossier/habits-prompt.md` (mirrored as `HABITS_PROMPT` in app.js,
a test keeps them equal), asks the AI for its impression of how you use it. The reply format is
`aidossier-habits/1` with a `habits` object (see the prompt). It is an impression, not a count, and every card says so.

### Parse (pure)

`parseHabitsReply(text, {assistant, label})` → `{ok, assistant, habits}` or `{ok: false, error}`. It uses the same
tolerant JSON extraction as `parsePromptReply` and accepts `format === 'aidossier-habits/1'` or a top-level `habits`
object. `normalizeHabits(raw)` cleans it:
- `clock.when` ∈ {early morning, work hours, evening, late night, no clear pattern}, else dropped.
- `trust.label` ∈ {believer, checker, debater}; `manners.label` ∈ {polite, neutral, blunt}; `delegation.trend` ∈
  {more, same, less}; else the item is dropped.
- `sensitive` ∈ {none, health, relationships, finances, other}; unknown → other.
- Confidences clamp to 0..1 (missing → 0.5). Texts trim and cut: evidence 240, example 120 (15 words), topic 80,
  style 200, why 200, blind_spot 240. "null", "none", "..." and "n/a" texts become null.
- `uses`: up to 5, shares clamp 0..1 and rescale to sum 1 when the sum is over 0; empty names dropped.
- `night_topics`: up to 3, empty dropped.
- Returns null when nothing valid remains.
The assistant comes from the reply's `assistant` field (via `guessAssistant`), else the chosen "From" value, else
the label, else 'other'. One impression per assistant; a later one replaces an earlier one.

`parseInput` tries `parseHabitsReply` when the text contains `aidossier-habits` or a `"habits"` key, before the
claims reply parser, and returns `{ok: true, kind: 'habits', habits: {assistant, ...}}`. Pasting, dropping,
the clipboard button, and the bookmark all go through it. The bookmark's block matcher also accepts
`aidossier-habits`.

### Cards (DOM)

`state.impressions` (list, one per assistant). Shown in the Wrapped part "You & your AI in 2026":
- **Without counted usage:** impression cards replace the counted cards. Each card has the stamp
  "IMPRESSION · NOT COUNTED" and the footer "Your AI's impression. Drop your export for real counts."
  Cards (skip any without data): **When you show up** (clock.when + evidence), **What you keep coming back to**
  (topic; example behind a redaction bar; sensitive topics also redacted), **Trust meter** (same three-way scale,
  marked as an impression), **Manners**, **After midnight** (night topics; sensitive ones redacted), **What you use it
  for** (uses as bars) with delegation from → to, **Your AI habit** (habit_label + why, then style and blind_spot).
- **With counted usage:** the counted cards stay, and one extra card **Your AI's impression vs. the count** compares
  clock (impression `when` vs. counted peak hour and late share), trust label vs. counted label, manners label vs.
  counted thanks rate, and habit label vs. counted archetype. Each row shows ✓ when they agree, ✗ when not.
  Agreement rules (pure, `compareImpression(impression, usage)`): clock agrees when `late night` and lateShare ≥ 0.15,
  `early morning` and peak 5–8, `work hours` and peak 9–17, `evening` and peak 18–23, `no clear pattern` never;
  trust agrees when labels are equal; manners agrees when polite ↔ thanksPer100 ≥ 10, neutral ↔ 3–10, blunt ↔ < 3.
  Habit agrees when the labels are equal, or the impression's label contains the counted archetype's key word
  (confessor, debater, perfectionist, delegator, polite, pragmatist).
- Several assistants: the cards use the first impression; the comparison card has a switch per assistant only if
  that is simple, else first only.

### Landing and Add

The "You & your AI in 2026" landing block offers two paths: **Exact** (drop your export, with the request steps) and
**Quick impression** (Copy the habits prompt, Open in ChatGPT / Claude / Gemini with the habits prompt, then add the
reply the same way as the main reply). The habits prompt must fit in the Open-in URL (check its encoded length is
under 6,000 characters; test it).

### Data

`dossier.json` gains an optional `impressions` list; Export / Copy JSON include it; parseInput of a dossier returns
it. Python `Dossier` keeps `impressions` opaque (list of dicts), like `usage`. `aidossier prompt --habits` prints the
habits prompt (`--copy` works too).
