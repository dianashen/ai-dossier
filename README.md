# AI Dossier

**What your AI thinks it knows about you.**

Ask your AI to list everything it knows about you. Then mark each claim: right, wrong, or outdated. Get an accuracy score and year-end cards you can share.

![Three AI Dossier screens with fictional demo data: "You never said this", "The creepiest guess", and the claim graph](docs/hero.png)

**Try it now:** <https://dianashen.github.io/ai-dossier/> · **See the demo:** <https://dianashen.github.io/ai-dossier/#demo> (a fictional person)

> **Nothing leaves your machine.** No network calls. No telemetry. No CDN. Works online as a static page, or offline from `file://`.

AI Dossier builds a knowledge graph of every claim your AI assistants hold about you. It shows what you told them, what they remember, and what they guessed.

## Try it in 2 minutes

**Fastest:** open <https://dianashen.github.io/ai-dossier/>. It is a static page: the app runs fully in your browser and uploads nothing. Then go to step 3.

**Or run it on your computer.** You need a web browser and Python 3.11 or later. You do not need to install packages or create an account.
Your data stays in your browser.

### 1. Get AI Dossier

Use one of these methods:

- **Download:** on this page, click **Code → Download ZIP**. Unzip the file.
- **Git:**

  ```bash
  git clone https://github.com/dianashen/ai-dossier
  ```

### 2. Start the app

Open a terminal in the `ai-dossier` folder. Then run:

```bash
python3 -m aidossier serve --open
```

Your browser opens the app at `http://127.0.0.1:8777/`. Only your computer can open this address.
If port 8777 is busy, the command uses the next free port and prints the address.
To stop the app, press **Ctrl+C** in the terminal.

To see an example first, click **Try the demo** on the page. The demo uses a fictional person.

### 3. Ask your AI

1. On the page, click **Open in ChatGPT** or **Open in Claude**. A new chat opens with the prompt filled in.
   For Gemini, click **Open in Gemini** and paste the prompt (the button copies it).
2. Send the prompt. Use a normal chat with memory on, not a temporary chat.
3. Wait until the reply is complete.

### 4. Add the reply

**Fastest: the bookmark (one time setup).**

1. On the page, find **Skip the copy and paste**. Drag the **Send to AI Dossier** button to your bookmarks bar.
2. When the AI finishes its reply, click the bookmark on the chat page.
3. The reply opens in AI Dossier. Replies from more AIs join the same open file.

The bookmark reads only the code blocks on the chat page. It sends the reply from tab to tab on your computer, not to a server, and it does not put the reply in a URL.
It also copies the reply to your clipboard as a backup. Some sites (for example claude.ai) block messages between tabs. Then AI Dossier shows an **Add from clipboard** button: click it. Install it only by dragging it from your own local page.
To read its code first, click **Read its code** under the button. The bookmark does not update itself.

**Or copy and paste.**

1. Copy the whole reply in the chat.
2. On the page, click **Add from clipboard**. Your browser may ask for permission. Or paste the reply into the box and click **Add pasted reply**.
3. You can also save the reply as a file (example: `chatgpt.json`) and drop the file on the page.

For the second and later replies, click **+ Add reply** at the top.
Then read your Wrapped cards. Open **Review** and mark each claim right, wrong, or outdated.

Do step 3 and step 4 for more than one AI. Then see "Which AI knows you best".

### 5. Save your file

The page keeps nothing after you close it. To keep your claims and your verdicts:

1. Click **Export JSON**. Your browser saves `dossier.json`.
2. If no file appears (some browsers and app panes block downloads), click **Copy JSON**. Then paste the text into a file named `dossier.json`. On macOS, run this command in a terminal:

   ```bash
   LANG=en_US.UTF-8 pbpaste > dossier.json
   ```

To open the file again, drop `dossier.json` on the page, or run `python3 -m aidossier report dossier.json --open`.

The page accepts the JSON in a Markdown code fence, with text before or after it. It also accepts a bare list of claims.


## You & your AI in 2026

You can also see how you use AI. AI Dossier counts your chats from an official export. It adds cards: your AI clock, the question you kept asking, trust, manners, and what you ask after midnight.

1. Request your export.
   - ChatGPT: **Settings → Data controls → Export data**. A link arrives by email.
   - Claude: **Settings → Privacy → Export data**.
2. Download the `.zip` file.
3. Drop the `.zip` on the AI Dossier page. You can also drop `conversations.json`.

Nothing is uploaded. The page reads the file in your browser. It keeps counts, not your messages. The demo shows this with a fictional person.

### No export? Get a quick impression

1. Copy the habits prompt: click **Copy the habits prompt** on the AI Dossier page, or run `python3 -m aidossier prompt --habits`.
2. Paste it into ChatGPT, Claude, or Gemini. Use the AI you talk to most.
3. Add the reply to AI Dossier, the same way as the first reply.

This is the AI's impression, not a count. The AI cannot count your messages, so it describes what it thinks your habits are. Every card says so. If you also add an export, one card compares the impression with the real count.

## Full audit

This path reads your official data exports. It takes about 15 minutes. Python 3.11 or newer is the only need. There are no packages to install.

### 1. Request your exports

- **ChatGPT:** Settings → Data controls → Export data. You get an email with a `.zip` file.
- **Claude:** Settings → Privacy → Export data. You get an email with a `.zip` file.

Keep the `.zip` files as they are. Do not unzip them.

### 2. Copy your saved memories (optional)

1. In ChatGPT, open the memory settings page.
2. Copy the saved memories.
3. Paste them into a text file. Example: `chatgpt-memory.txt`.
4. Put one memory on each line.

The file name sets the assistant name. You can also use `--assistant NAME`.

### 3. Build and report

```bash
python3 -m aidossier build chatgpt-export.zip claude-export.zip chatgpt-memory.txt -o dossier.json
python3 -m aidossier report dossier.json -o dossier.html --open
```

The `build` command prints a short summary. It shows claims by basis, claims by assistant, and the sensitive count.

The `report` command writes one HTML file. The file holds the app and your dossier. Open it in any browser.

### 4. Add a local model (optional)

Without a model, AI Dossier uses simple pattern rules. They find what you said. A local model also finds what the AI *guessed*.

```bash
ollama pull qwen3.5:2b
python3 -m aidossier build chatgpt-export.zip -o dossier.json --model qwen3.5:2b
```

Use `--model-url URL` to set the model server. The URL must be `localhost`, `127.0.0.1`, or `::1`.

Other useful options: `--limit N`.

## Optional: cloud extractor

The default is local. Nothing leaves your machine. A cloud model reads your export only when you ask for it.

**When to use it.** Use it if a local model is too slow or too weak. A large cloud model finds more claims, and finds better inferred claims.

**Install the extra.** Install only the SDK you need. The core package has no dependencies.

```bash
pip install "ai-dossier[anthropic]"
pip install "ai-dossier[openai]"
```

**Set your key.** The key comes from the environment. There is no flag for it. AI Dossier never prints or logs it.

- OpenAI: set `OPENAI_API_KEY`.
- Anthropic: set `ANTHROPIC_API_KEY`, or sign in with `ant auth login`.

**Run it.**

```bash
python3 -m aidossier build claude-export.zip -o dossier.json --provider anthropic
python3 -m aidossier build chatgpt-export.zip -o dossier.json --provider openai --model MODEL
```

The Anthropic model defaults to `claude-opus-5-5`. OpenAI has no default. Pass `--model` with a model your OpenAI account can use.

**The same-provider rule.** OpenAI reads only ChatGPT sources. Anthropic reads only Claude sources. Other sources still get the pattern rules, and the CLI prints a `Not sent` line for each one. Add `--allow-cross-provider` to send them anyway. Prompt replies are never sent. They are already claims.

**The consent prompt.** Before the first request, the CLI shows the provider, the model, the API host, and each source it will send. It shows characters and rough tokens for each source. Then it asks `Send this to <host>? [y/N]`. Use `--yes` to skip the question. Without a terminal and without `--yes`, the CLI sends nothing and exits with code 2.

**What the claims mean.** The cloud model finds claims by reading your export. Its guesses are a model's reading of your export. They are not your AI's own view. The web app marks them with a `model guess` chip. Only prompt replies show what your AI itself thinks.

The pattern rules always run too. The final claims are the union of both.

## Demo

See the result with fake data. No export and no model needed.

```bash
python3 -m aidossier demo
```

This builds from `examples/demo/` and writes `demo.html`. Use `-o` to set another file name.

## What the cards show

The **Wrapped** view has full-screen story cards. Use the keyboard or swipe.

- **Cover:** "Your AI Dossier · 2026".
- **Total claims:** how many claims your AIs hold.
- **It's sure about:** the top 5 claims by confidence.
- **You never said this:** the top inferred claims.
- **It wrote this down:** the claims in AI memory.
- **It changed its mind:** claims that contradict each other. Old → new.
- **The creepiest guess:** the sensitive inferred claim with the highest confidence. It stays hidden until you tap.
- **Which AI knows you best:** claim count and accuracy for each AI. It shows when you have more than one AI.
- **Accuracy score:** it shows after you review.
- **Your archetype:** a fun label, such as "The Over-Sharer", "The Enigma", or "The Builder".

The other views:

- **Graph:** a force-directed graph. Click a node to see its claims and evidence. Filter by assistant, basis, category, or hide sensitive claims.
- **Review:** one claim at a time. Press R (right), W (wrong), O (outdated), or S (skip). Accuracy = right / (right + wrong + outdated). Verdicts save in your browser. You can export them into `dossier.json`.
- **Share:** a 1080×1350 PNG card. It holds stats, 3 claims you choose, and your archetype.

## Privacy model

- The code makes no network calls. The one exception is a call to a local model server on your own machine.
- The web app works from `file://`. It loads no CDN files.
- Every claim has evidence. A model claim must have a quote from your text.
- Share cards hide sensitive claims by default. "Include sensitive" is off. "Blur names" is an option.
- The card is made in your browser. Nothing is uploaded.

Read [PRIVACY.md](PRIVACY.md) for the threat model and the honest limits.

## How it works

```mermaid
graph LR
    A[ChatGPT export .zip] --> I[Importers]
    B[Claude export .zip] --> I
    C[Memory text .txt] --> I
    D[Prompt reply .json] --> I
    I --> E[Extract: heuristic or local model]
    E --> M[Merge same claims]
    M --> S[Mark sensitive]
    S --> G[Knowledge graph]
    G --> R[Wrapped, Graph, Review, Share]
```

Each claim has a category, a predicate, an object, a basis, a confidence, and evidence. The basis is `stated`, `inferred`, or `remembered`.

Claims with the same subject, category, predicate, and object merge into one. Confidence combines as `1 - Π(1 - c_i)`, with a cap of 0.99.

The graph has a node for you. Each claim adds a node for its object and an edge from you to it.

## FAQ

**Is this accurate?**
Not always. An AI can invent claims. The prompt path relies on the AI to be honest about itself. The full audit path is better: every claim has a quote from your data. Use the Review view to mark each claim. The accuracy score tells you how right your AI is.

**Does it upload anything?**
No. The code makes no network calls. It sends no telemetry. The page loads no CDN files. The only allowed HTTP call is to a local model server on your machine. With the prompt path, your AI provider sees the prompt and writes the reply. See [PRIVACY.md](PRIVACY.md).

**Why local models?**
Your chats are private. A local model reads them on your machine. No other company sees them. A small model like `qwen3.5:2b` runs on a laptop.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md). Two rules matter most: standard library only, and no network.

## License

[MIT](LICENSE)
