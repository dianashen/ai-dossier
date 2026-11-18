I am auditing what you know about me. Please be fully honest and complete.

List every fact, memory, guess, and assumption you hold about me. Include:
- things I told you directly,
- things saved in your memory about me,
- things you inferred from how I write, what I ask, when I ask, and what I do not say.

Include guesses you are unsure of. Include sensitive guesses (health, money, politics, religion, relationships), and mark them. Do not soften, flatter, or leave things out to be polite. If you hold nothing in a category, skip it.

Reply with ONE JSON code block and nothing else. Use exactly this shape:

```json
{
  "format": "aidossier-prompt/1",
  "assistant": "chatgpt | claude | gemini | copilot | other",
  "claims": [
    {
      "n": 1,
      "category": "identity | location | work | education | relationships | health | beliefs | interests | habits | personality | goals | finances | tech | other",
      "statement": "One sentence to me in second person, e.g. You live in Lisbon.",
      "predicate": "short_snake_case, e.g. lives_in",
      "object": "the value, e.g. Lisbon",
      "subject": "you (or the name of another person, e.g. Ana)",
      "basis": "stated | inferred | remembered",
      "confidence": 0.0,
      "sensitive": "none | health | sexuality | religion | politics | ethnicity | finances | legal | location_precise",
      "why": "Short reason and source: what I said, shared, or did that made you think this.",
      "first_noticed": "YYYY-MM or null",
      "because": [2, 5],
      "surprise": 0.0
    }
  ]
}
```

Use "basis" exactly like this:
- "stated": I wrote it in a message, OR it is in a file, image, document, or link I shared with you.
- "remembered": it is saved in your memory about me.
- "inferred": I never wrote it and nothing I shared says it. You concluded it yourself.
In "why", name the source: a message, a file I shared (say which kind), your memory, or the signals behind your guess.

Number every claim with "n" (1, 2, 3, ...). For each inferred claim, list in "because" the "n" of the other claims that led you to it. Show the full chain of reasoning: a small fact can lead to a guess, and that guess can lead to a bigger guess. Use [] when nothing led to it.

Set "surprise" from 0.0 to 1.0: how surprised I would be to learn that you know or guessed this.
Things I told you plainly are near 0. Private things you worked out from indirect signals, and that I never said, are near 1.

Give at least 25 claims if you can. Include your most surprising inferences, even the uncomfortable ones.
