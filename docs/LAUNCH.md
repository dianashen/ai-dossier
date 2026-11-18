# Launch plan: December 2026

Goal: be the page people open when they ask "what does my AI think it knows about me?" during year-end recap season.

## Positioning

- Year-end "Wrapped" style recaps are a familiar format in December. People like to see themselves summarized and to share the result.
- AI Dossier borrows the format, not the brand. It is an independent open-source project. Do not claim any company endorses it, partners with it, or made it. Do not use any company logo, name in the product title, or lookalike design.
- The twist: the data is not about what you played. It is about what an AI wrote down about you. That is more personal and more surprising.
- The line: "Your AI has a file on you. Read it."
- Safe framing: local, open source, no upload, you choose what to share.

## Timeline

| Date | Step |
| --- | --- |
| Mon 7 Dec | Soft launch. Post the repo to a few friends and two small Discords. Collect bugs. Record the hero GIF. |
| Tue 8 – Thu 10 Dec | Fix bugs. Fix wording on any card that confuses people. Check the GitHub Pages link. |
| Tue 15 Dec | Show HN, 8:00 am US Eastern. Stay on the thread for 6 hours. |
| Wed 16 Dec | Reddit posts (see list). Spread them across the day. |
| Thu 17 Dec | Product Hunt launch, 12:01 am Pacific. |
| Fri 18 – Sun 20 Dec | X, Bluesky, Threads, TikTok push. Start the comparison challenge. |
| Mon 21 – Wed 23 Dec | Reply to every share. Boost the best cards. Send the press note. |
| Thu 24 Dec – Sun 27 Dec | Quiet days. Fix issues. Merge importer pull requests. |
| Mon 28 Dec – Thu 31 Dec | Second wave: "Your 2026 AI Dossier" posts. Share totals from the day. |

## Show HN title options

1. Show HN: AI Dossier – see what ChatGPT and Claude think they know about you
2. Show HN: I made my AI list every guess it holds about me (local, no upload)
3. Show HN: AI Dossier – a knowledge graph of your AI's memories, built offline
4. Show HN: Audit your AI's memory of you in 2 minutes, nothing leaves your machine

First comment: explain the two paths, the no-network rule, the standard-library-only rule, and the honest limit (the prompt reply comes from the AI provider). Ask for importer ideas.

## Product Hunt

- Name: AI Dossier
- Tagline: What your AI thinks it knows about you
- First comment: the story, the two paths, the privacy model.
- Gallery: hero GIF, Wrapped cards, graph, review, share card.
- Ask the maker network for honest feedback. Do not ask for upvotes by name.

## Reddit

Read each rule set first. Post only where self-promotion is allowed. Use a story, not an ad.

- r/ChatGPT
- r/ClaudeAI
- r/LocalLLaMA (lead with the local model and no-network angle)
- r/selfhosted
- r/privacy (lead with the threat model)
- r/opensource
- r/SideProject
- r/Python (lead with the standard-library-only angle)

## Social hooks by platform

- **X:** short text, a card image, a link in the reply.
- **Bluesky:** same as X. Add a thread on the privacy model.
- **Threads:** a question hook: "What would your AI get wrong about you?"
- **TikTok:** screen record of the Wrapped cards. Show the reveal of "The creepiest guess" with a tap. Voice-over reads the claim and reacts.

## 10 ready-to-post hooks

1. My AI has been guessing things about me for two years. Here is the file.
2. I asked ChatGPT to list everything it thinks it knows about me. I was not ready.
3. "You never said this." My AI wrote it down anyway.
4. Your AI has a file on you. This tool opens it. Nothing leaves your machine.
5. I marked 40 claims my AI holds about me. Accuracy score: tap to see.
6. Which AI knows you best: ChatGPT, Claude, or Gemini? I tested it.
7. "It changed its mind." My AI kept two different answers about where I live.
8. The creepiest guess my AI made about me is behind a redaction bar. Tap to reveal.
9. My archetype is "The Over-Sharer". What is yours?
10. Open source. No upload. No account. Two minutes. See what your AI thinks it knows.

## The share-card loop

1. User finishes the Review view and gets an accuracy score.
2. User opens Share and picks 3 claims.
3. The card hides sensitive claims by default.
4. User downloads the 1080×1350 PNG and posts it.
5. Friends see the card, the archetype, and the repo name on it.
6. Friends try the 2-minute prompt path.
7. They post their own card.

Make step 6 easy: the repo link and the page link go in every post caption we suggest. Keep the path to the first card under 2 minutes.

## Comparison challenge: #WhichAIKnowsMe

- Run the same prompt in ChatGPT, Claude, and Gemini.
- Drop all replies on the page together.
- Post the "Which AI knows you best" card.
- Hashtag: **#WhichAIKnowsMe**
- Prompt for the post: "Which AI knows you best? Mine was ___ with ___ claims and ___% accuracy."
- Seed it with 5 creators who like AI tools. Do not pay for or script their results.

## Press angle

- Story: AI memory is now a default feature. Most people never look at what is stored.
- Hook: a free local tool that lets you read it, check it, and delete the guesses.
- Angles: AI memory and privacy, "inferred" claims that you never made, and local-first software.
- Send a short note with: the hero GIF, three demo cards from fake data, the PRIVACY.md link, and a founder quote.
- Offer a fake demo dossier so no reporter needs to use real data.
- Do not imply any AI company approves of the project.

## Metrics to watch

- GitHub stars per day and per source.
- Page visits to the GitHub Pages site (use the host's own stats; the app has no telemetry).
- Issues opened, split by bug and importer request.
- Pull requests for new importers.
- Count of posts with #WhichAIKnowsMe.
- Show HN rank and hours on the front page.
- Share of issues about confusing wording on cards.

The app has no analytics. Do not add any. Use public signals only.

## Risks and mitigations

| Risk | Mitigation already in the product |
| --- | --- |
| Privacy backlash ("this uploads my chats") | No network calls, no telemetry, no CDN. Works from `file://`. Say it in the first line. Link PRIVACY.md. |
| People share sensitive cards | Sensitive claims are excluded from share cards by default. "Include sensitive" is off. "Blur names" is available. |
| Creepy claim shown by accident | "The creepiest guess" stays hidden behind a tap. |
| Inaccurate AI replies cause bad screenshots | The Review view lets users mark wrong claims. The FAQ says AI replies can be wrong. |
| Users paste real data in issues | The bug template warns: never paste your real dossier or export. |
| Fake clone sites steal data | Tell users to use only the official repo link, or run it from disk. Publish the SHA of releases. |
| A company objects to the name or look | No company names or logos in the product. State "not affiliated" in posts. |
| Launch traffic spike | The site is static on GitHub Pages. No server to fail. |
