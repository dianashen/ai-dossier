# Privacy and threat model

AI Dossier reads very personal data. This page explains what it reads, what it sends, and where the limits are.

## What AI Dossier reads

- Official exports that you give it: ChatGPT `.zip`, Claude `.zip`, or `conversations.json`.
- The web app reads an export in your browser, never on a server. It keeps only counts (hours, words, topics), one chat title, and a 160-character copy of one repeated question. It drops the rest of your messages.
- Memory text files that you paste from an AI memory settings page.
- Prompt replies (`aidossier-prompt/1`) that you save from an AI.
- Files only. It does not read your browser, your accounts, or other folders. The one exception is the optional bookmark (see below), which reads the code blocks on a chat page when you click it.

## What AI Dossier sends

Nothing, unless you opt in to a cloud extractor (see below).

- By default the code makes no network calls. It has no telemetry and no CDN files.
- The web app works from `file://`.
- The one allowed HTTP call goes to a local model server: `localhost`, `127.0.0.1`, or `::1`. You start that server yourself (for example, Ollama).
- `aidossier serve` listens on `127.0.0.1` only.
- Verdicts save in your browser `localStorage`. They stay on your device.

You can check this. The project uses the Python standard library only. Search the code for network use. Or run it with your network off.

## Optional: the "Send to AI Dossier" bookmark

A bookmark (bookmarklet) is a small script. When you click it, it runs inside the chat page, with the same access as that page. So treat it like any code you install.

- **What it reads.** The text of the code blocks on the chat page. It takes the last block that holds `"claims"`. It does not read cookies, storage, or other chats.
- **Where it goes.** To your AI Dossier tab only, with `postMessage` to that page's origin (for example `http://127.0.0.1:8777`). It is not put in a URL, so it is not in your browser history. No server receives it.
- **What the page accepts.** A message only in the 30 seconds after the bookmark opens the page, and only from `https://chatgpt.com`, `https://chat.openai.com`, `https://claude.ai`, `https://gemini.google.com`, or `https://copilot.microsoft.com`.
- **Clipboard.** The bookmark also copies the reply to your clipboard as a backup. If your devices share a clipboard, the reply goes there too, the same as a manual copy.
- **Between tabs.** If another AI Dossier tab already holds a file, the new tab gives it the reply with `BroadcastChannel`. This works only between pages of the same origin on your computer.
- **Install it safely.** Drag it only from your own local page. Do not install a copy that someone sends you. You can read its code on the page. It does not update itself.

## Optional: cloud extractor

This part applies only if you run `build` with `--provider openai` or `--provider anthropic`. The default sends nothing.

- **What is sent.** The text of your own messages and memory lines from the sources you approve, in chunks of about 12,000 characters. The extraction instructions go with them.
- **Where it goes.** To the API host of that provider, through the provider's official SDK. OpenAI: `api.openai.com`. Anthropic: `api.anthropic.com`. The consent prompt shows the host before the first request.
- **What is never sent.** Assistant replies. Prompt replies. Sources that the same-provider rule blocks, unless you add `--allow-cross-provider`. Your API key goes only to the provider, as the SDK does it. AI Dossier does not store, print, or log it.
- **Your control.** You see each source, its size, and the host before anything is sent. You must answer `y`, or pass `--yes`. Without a terminal and without `--yes`, nothing is sent.
- **Provider terms.** The provider's own data policy applies to what you send. AI Dossier does not control it. Read it first:
  - [OpenAI API data usage policy](https://platform.openai.com/docs/guides/your-data)
  - [Anthropic API data usage policy](https://privacy.anthropic.com/)
- **Output.** `dossier.json` records what read each source in `extractor`. Example: `heuristic+anthropic:claude-opus-5-5`.

## Share cards

- The card is drawn on a `<canvas>` in your browser. You download it with a normal link. Nothing is uploaded.
- Sensitive claims are excluded by default. You must turn on "Include sensitive" to add them.
- "Blur names" hides names on the card.
- Sensitive flags come from the AI reply, or from a keyword list (health, religion, party names, money, street addresses). The list can miss things. Read every card before you post it.

## Honest limits

- **The prompt path.** The prompt sends nothing new to the AI beyond the prompt text itself. But the reply comes from your AI provider. That provider already holds your data. Its own privacy terms apply to that chat. AI Dossier does not control them.
- **AI replies can be wrong.** An AI can invent claims or hide claims. Treat the prompt path as a quick look, not proof.
- **Your files are not encrypted.** `dossier.json` and `dossier.html` hold your claims and quotes in plain text. Anyone with the file can read it.
- **Cloud sync.** If you save files in a synced folder, the sync service uploads them. That is outside AI Dossier.
- **Local models.** A model server on your machine is only as private as that server. Check its settings.
- **Screenshots and shares.** After you post a card, it is public. AI Dossier cannot take it back.

## How to delete your data

1. Delete `dossier.json`, `dossier.html`, `demo.html`, and any exports you made.
2. Clear verdicts: in your browser, clear site data for the page. For `file://` pages, clear the browser local storage.
3. Delete any memory text files you made.
4. To delete data at the AI provider, use that provider's own controls. AI Dossier cannot do it.

## Report a problem

Open an issue. Never paste your real dossier or export. See [CONTRIBUTING.md](CONTRIBUTING.md).
