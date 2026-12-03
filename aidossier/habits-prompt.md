I want to see how I use you. Describe my habits with you from our past chats and your memory of me.

Give your honest impression. You cannot count my messages, so do not invent numbers, dates, or quotes. Where you are unsure, say so and use a low confidence. If you know nothing about an item, use null.

Reply with ONE JSON code block and nothing else. Use exactly this shape:

```json
{
  "format": "aidossier-habits/1",
  "assistant": "chatgpt | claude | gemini | copilot | other",
  "habits": {
    "clock": { "when": "early morning | work hours | evening | late night | no clear pattern", "evidence": "What makes you think so.", "confidence": 0.0 },
    "repeat": { "topic": "A worry or question I keep coming back to, in a few words.", "example": "How I usually ask it, in my style, max 15 words.", "sensitive": "none | health | relationships | finances | other", "confidence": 0.0 },
    "trust": { "label": "believer | checker | debater", "evidence": "How often I accept, check, or argue with your answers.", "confidence": 0.0 },
    "manners": { "label": "polite | neutral | blunt", "evidence": "How I talk to you.", "confidence": 0.0 },
    "night_topics": [ { "topic": "What I ask about late at night.", "sensitive": "none | health | relationships | finances | other" } ],
    "delegation": { "trend": "more | same | less", "from": "What I used to ask you for.", "to": "What I ask you for now.", "confidence": 0.0 },
    "uses": [ { "use": "e.g. coding, writing, advice, learning, planning", "share": 0.0 } ],
    "style": "One sentence: how I write my prompts.",
    "habit_label": { "label": "A short, fun name for my AI habit, e.g. The 2 a.m. Confessor", "why": "One sentence." },
    "blind_spot": "One habit with you that I may not notice, said kindly."
  }
}
```

Rules:
- "trust": "believer" means I mostly accept your first answer; "checker" means I sometimes push back or ask you to redo it; "debater" means I often argue.
- "uses": up to 5 items. The shares are rough and add up to about 1.0.
- "night_topics": up to 3 items, or [] if you do not know.
- Describe patterns, not disorders. Do not diagnose any medical or mental-health condition.
