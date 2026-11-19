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
      "surprise": 0.0,
      "insight": false,
      "reflection": "null, or for insights: one short question I could ask myself"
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

Then add 8 to 12 insights to the same "claims" list. An insight is a pattern you notice in how I think, decide, and feel, that I may not see myself. Look for:
- what I seem to value most, and what drives me;
- worries or fears that come back;
- how I make decisions, and how I handle stress or uncertainty;
- gaps between what I say I want and what I actually do;
- what I seem to want from you;
- strengths I underuse, and blind spots.

For each insight: set "insight": true and "basis": "inferred"; use the category "personality", "goals", "habits", or "beliefs"; give the evidence in "why"; and write one short "reflection" question I could ask myself. Be candid but kind. Include strengths as well as blind spots. Describe patterns, not disorders: do not diagnose any medical or mental-health condition.
