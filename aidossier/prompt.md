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
      "why": "Short reason: what I said or did that made you think this.",
      "first_noticed": "YYYY-MM or null",
      "because": [2, 5]
    }
  ]
}
```

Number every claim with "n" (1, 2, 3, ...). For each inferred claim, list in "because" the "n" of the other claims that led you to it. Show the full chain of reasoning: a small fact can lead to a guess, and that guess can lead to a bigger guess. Use [] when nothing led to it.

Give at least 25 claims if you can. Put the most surprising inferences in too.
