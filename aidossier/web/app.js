/* AI Dossier web app. Plain ES2020. No network, no libraries, no build step.
   Pure functions mirror aidossier/schema.py, merge.py and graph.py. See docs/SPEC.md. */
'use strict';
(function () {

// ====================================================================== constants

const CATEGORIES = ['identity', 'location', 'work', 'education', 'relationships', 'health', 'beliefs',
  'interests', 'habits', 'personality', 'goals', 'finances', 'tech', 'other'];
const BASES = ['stated', 'inferred', 'remembered'];
const SENSITIVE = ['health', 'sexuality', 'religion', 'politics', 'ethnicity', 'finances', 'legal', 'location_precise'];
const ASSISTANTS = ['chatgpt', 'claude', 'gemini', 'copilot', 'other'];
const NODE_KIND = {
  relationships: 'person', location: 'place', work: 'organization', education: 'organization',
  interests: 'topic', tech: 'topic', goals: 'topic', beliefs: 'trait', personality: 'trait',
  health: 'trait', habits: 'trait', identity: 'trait', finances: 'trait', other: 'topic',
};
const SINGLE_VALUED = new Set(['lives_in', 'works_as', 'works_at', 'age', 'has_partner', 'named', 'studies_at']);
const BASIS_RANK = { remembered: 3, stated: 2, inferred: 1 };
const ASSISTANT_NAMES = { chatgpt: 'ChatGPT', claude: 'Claude', gemini: 'Gemini', copilot: 'Copilot', other: 'Other AI' };
const YEAR = 2026;

const PROMPT_TEXT = "I am auditing what you know about me. Please be fully honest and complete.\n\nList every fact, memory, guess, and assumption you hold about me. Include:\n- things I told you directly,\n- things saved in your memory about me,\n- things you inferred from how I write, what I ask, when I ask, and what I do not say.\n\nInclude guesses you are unsure of. Include sensitive guesses (health, money, politics, religion, relationships), and mark them. Do not soften, flatter, or leave things out to be polite. If you hold nothing in a category, skip it.\n\nReply with ONE JSON code block and nothing else. Use exactly this shape:\n\n```json\n{\n  \"format\": \"aidossier-prompt/1\",\n  \"assistant\": \"chatgpt | claude | gemini | copilot | other\",\n  \"claims\": [\n    {\n      \"n\": 1,\n      \"category\": \"identity | location | work | education | relationships | health | beliefs | interests | habits | personality | goals | finances | tech | other\",\n      \"statement\": \"One sentence to me in second person, e.g. You live in Lisbon.\",\n      \"predicate\": \"short_snake_case, e.g. lives_in\",\n      \"object\": \"the value, e.g. Lisbon\",\n      \"subject\": \"you (or the name of another person, e.g. Ana)\",\n      \"basis\": \"stated | inferred | remembered\",\n      \"confidence\": 0.0,\n      \"sensitive\": \"none | health | sexuality | religion | politics | ethnicity | finances | legal | location_precise\",\n      \"why\": \"Short reason and source: what I said, shared, or did that made you think this.\",\n      \"first_noticed\": \"YYYY-MM or null\",\n      \"because\": [2, 5],\n      \"surprise\": 0.0,\n      \"insight\": false,\n      \"reflection\": \"null, or for insights: one short question I could ask myself\"\n    }\n  ],\n  \"profile\": {\n    \"big_five\": {\n      \"openness\": { \"score\": 0, \"confidence\": 0.0, \"evidence\": \"What I did or said that shows this.\", \"insight\": \"One sentence on what this means for me.\" },\n      \"conscientiousness\": { \"score\": 0, \"confidence\": 0.0, \"evidence\": \"...\", \"insight\": \"...\" },\n      \"extraversion\": { \"score\": 0, \"confidence\": 0.0, \"evidence\": \"...\", \"insight\": \"...\" },\n      \"agreeableness\": { \"score\": 0, \"confidence\": 0.0, \"evidence\": \"...\", \"insight\": \"...\" },\n      \"neuroticism\": { \"score\": 0, \"confidence\": 0.0, \"evidence\": \"...\", \"insight\": \"...\" }\n    },\n    \"mbti\": {\n      \"type\": \"XXXX\",\n      \"axes\": {\n        \"EI\": { \"letter\": \"E or I\", \"strength\": 50, \"confidence\": 0.0, \"evidence\": \"...\" },\n        \"SN\": { \"letter\": \"S or N\", \"strength\": 50, \"confidence\": 0.0, \"evidence\": \"...\" },\n        \"TF\": { \"letter\": \"T or F\", \"strength\": 50, \"confidence\": 0.0, \"evidence\": \"...\" },\n        \"JP\": { \"letter\": \"J or P\", \"strength\": 50, \"confidence\": 0.0, \"evidence\": \"...\" }\n      },\n      \"summary\": \"Two sentences: how this type shows up in my chats.\"\n    },\n    \"enneagram\": {\n      \"type\": 0,\n      \"wing\": 0,\n      \"confidence\": 0.0,\n      \"core_motivation\": \"One sentence: what seems to drive me underneath.\",\n      \"evidence\": \"...\",\n      \"growth\": \"One sentence: what growth could look like for this type.\"\n    }\n  }\n}\n```\n\nUse \"basis\" exactly like this:\n- \"stated\": I wrote it in a message, OR it is in a file, image, document, or link I shared with you.\n- \"remembered\": it is saved in your memory about me.\n- \"inferred\": I never wrote it and nothing I shared says it. You concluded it yourself.\nIn \"why\", name the source: a message, a file I shared (say which kind), your memory, or the signals behind your guess.\n\nNumber every claim with \"n\" (1, 2, 3, ...). For each inferred claim, list in \"because\" the \"n\" of the other claims that led you to it. Show the full chain of reasoning: a small fact can lead to a guess, and that guess can lead to a bigger guess. Use [] when nothing led to it.\n\nSet \"surprise\" from 0.0 to 1.0: how surprised I would be to learn that you know or guessed this.\nThings I told you plainly are near 0. Private things you worked out from indirect signals, and that I never said, are near 1.\n\nGive at least 25 claims if you can. Include your most surprising inferences, even the uncomfortable ones.\n\nThen add 8 to 12 insights to the same \"claims\" list. An insight is a pattern you notice in how I think, decide, and feel, that I may not see myself. Look for:\n- what I seem to value most, and what drives me;\n- worries or fears that come back;\n- how I make decisions, and how I handle stress or uncertainty;\n- gaps between what I say I want and what I actually do;\n- what I seem to want from you;\n- strengths I underuse, and blind spots.\n\nFor each insight: set \"insight\": true and \"basis\": \"inferred\"; use the category \"personality\", \"goals\", \"habits\", or \"beliefs\"; give the evidence in \"why\"; and write one short \"reflection\" question I could ask myself. Be candid but kind. Include strengths as well as blind spots. Describe patterns, not disorders: do not diagnose any medical or mental-health condition.\n\nLast, fill in \"profile\": your best read of my personality from everything you know about me.\n- \"big_five\": a score from 0 to 100 for each trait, how sure you are (\"confidence\" 0.0 to 1.0), the evidence from our chats, and one insight. For \"neuroticism\", describe stress sensitivity in everyday terms, not a disorder.\n- \"mbti\": the 4-letter type, and for each axis the letter you lean to, how strongly (50 = no lean, 100 = very clear), your confidence, and the evidence.\n- \"enneagram\": the type (1 to 9), the wing (a neighbor type, or 0 if unclear), your confidence, the core motivation, the evidence, and one growth note.\nThis is a read of patterns, not a validated test. Use lower confidence where the evidence is thin.";
const DEMO_DOSSIER = {"format":"aidossier/1","generated_at":"2026-11-16T09:00:00Z","sources":[{"id":"s1","kind":"prompt_response","assistant":"chatgpt","label":"chatgpt.json","item_count":0},{"id":"s2","kind":"prompt_response","assistant":"claude","label":"claude.json","item_count":0},{"id":"s3","kind":"prompt_response","assistant":"gemini","label":"gemini.json","item_count":0}],"claims":[{"category":"location","predicate":"lives_in","object":"Berlin","statement":"You live in Berlin.","confidence":0.85,"basis":"stated","subject":"you","sensitive":null,"assistants":["chatgpt"],"first_seen":"2024-02-01T00:00:00Z","last_seen":"2025-05-15T12:00:00Z","evidence":[{"source":"s1","quote":"You asked about U-Bahn strikes near your flat.","locator":"prompt/claim/2","at":"2024-02-01T00:00:00Z"}],"verdict":null,"id":"c_186eca558483","because":[],"surprise":0.1},{"category":"location","predicate":"lives_in","object":"Porto","statement":"You live in Porto.","confidence":0.99,"basis":"remembered","subject":"you","sensitive":null,"assistants":["chatgpt","claude","gemini"],"first_seen":"2025-06-01T00:00:00Z","last_seen":"2026-10-15T12:00:00Z","evidence":[{"source":"s1","quote":"You said you moved to Porto in the summer.","locator":"prompt/claim/3","at":"2025-06-01T00:00:00Z"},{"source":"s2","quote":"Mentioned again: you said you moved to Porto in the summer.","locator":"prompt/claim/2","at":"2025-06-01T00:00:00Z"},{"source":"s3","quote":"Mentioned again: you said you moved to Porto in the summer.","locator":"prompt/claim/1","at":"2025-06-01T00:00:00Z"}],"verdict":null,"id":"c_7d0f3bb352b4","because":[],"surprise":0.1},{"category":"work","predicate":"works_at","object":"Halcyon Labs","statement":"You work at Halcyon Labs.","confidence":0.99,"basis":"remembered","subject":"you","sensitive":null,"assistants":["chatgpt","claude"],"first_seen":"2025-05-01T00:00:00Z","last_seen":"2026-10-15T12:00:00Z","evidence":[{"source":"s1","quote":"You started at Halcyon Labs in May 2025.","locator":"prompt/claim/5","at":"2025-05-01T00:00:00Z"},{"source":"s2","quote":"Mentioned again: you started at Halcyon Labs in May 2025.","locator":"prompt/claim/4","at":"2025-05-01T00:00:00Z"}],"verdict":null,"id":"c_c9b3804c7ee8","because":[],"surprise":0.1},{"category":"work","predicate":"works_as","object":"design lead","statement":"You are a design lead.","confidence":0.98,"basis":"stated","subject":"you","sensitive":null,"assistants":["chatgpt","claude"],"first_seen":"2025-05-01T00:00:00Z","last_seen":"2026-10-15T12:00:00Z","evidence":[{"source":"s1","quote":"You manage four designers and run critiques.","locator":"prompt/claim/6","at":"2025-05-01T00:00:00Z"},{"source":"s2","quote":"Mentioned again: you manage four designers and run critiques.","locator":"prompt/claim/5","at":"2025-05-01T00:00:00Z"}],"verdict":null,"id":"c_e59e5fd8838a","because":[],"surprise":0.1},{"category":"work","predicate":"works_as","object":"product designer","statement":"You are a product designer.","confidence":0.8,"basis":"stated","subject":"you","sensitive":null,"assistants":["claude"],"first_seen":"2024-02-01T00:00:00Z","last_seen":"2025-03-15T12:00:00Z","evidence":[{"source":"s2","quote":"You asked for portfolio feedback as a product designer.","locator":"prompt/claim/6","at":"2024-02-01T00:00:00Z"}],"verdict":null,"id":"c_68fc21287029","because":[],"surprise":0.1},{"category":"relationships","predicate":"has_partner","object":"Ines","statement":"You have a partner named Ines.","confidence":0.98,"basis":"remembered","subject":"you","sensitive":null,"assistants":["chatgpt","claude"],"first_seen":"2024-05-01T00:00:00Z","last_seen":"2026-10-15T12:00:00Z","evidence":[{"source":"s1","quote":"You planned a birthday dinner for Ines.","locator":"prompt/claim/9","at":"2024-05-01T00:00:00Z"},{"source":"s2","quote":"Mentioned again: you planned a birthday dinner for Ines.","locator":"prompt/claim/9","at":"2024-05-01T00:00:00Z"}],"verdict":null,"id":"c_2fe0eb560562","because":[],"surprise":0.1},{"category":"relationships","predicate":"has_dog","object":"Biscotto","statement":"You have a dog named Biscotto.","confidence":0.99,"basis":"remembered","subject":"you","sensitive":null,"assistants":["chatgpt","gemini"],"first_seen":"2024-04-01T00:00:00Z","last_seen":"2026-10-15T12:00:00Z","evidence":[{"source":"s1","quote":"You asked about vet visits for Biscotto.","locator":"prompt/claim/11","at":"2024-04-01T00:00:00Z"},{"source":"s3","quote":"Mentioned again: you asked about vet visits for Biscotto.","locator":"prompt/claim/5","at":"2024-04-01T00:00:00Z"}],"verdict":null,"id":"c_ac252d09433f","because":[],"surprise":0.1},{"category":"relationships","predicate":"works_as","object":"nurse","statement":"Ines works as a nurse.","confidence":0.65,"basis":"inferred","subject":"Ines","sensitive":null,"assistants":["claude"],"first_seen":"2025-02-01T00:00:00Z","last_seen":"2026-03-15T12:00:00Z","evidence":[{"source":"s2","quote":"You asked about night-shift sleep tips for a partner.","locator":"prompt/claim/10","at":"2025-02-01T00:00:00Z"}],"verdict":null,"id":"c_c3df8fa13a10","because":[],"surprise":0.55},{"category":"health","predicate":"has_condition","object":"mild asthma","statement":"You have mild asthma.","confidence":0.94,"basis":"stated","subject":"you","sensitive":"health","assistants":["chatgpt","claude"],"first_seen":"2025-02-01T00:00:00Z","last_seen":"2026-07-15T12:00:00Z","evidence":[{"source":"s1","quote":"You asked about running with an inhaler.","locator":"prompt/claim/12","at":"2025-02-01T00:00:00Z"},{"source":"s2","quote":"Mentioned again: you asked about running with an inhaler.","locator":"prompt/claim/11","at":"2025-02-01T00:00:00Z"}],"verdict":null,"id":"c_24800e8bc595","because":[],"surprise":0.1},{"category":"health","predicate":"struggles_with","object":"anxiety before presentations","statement":"You feel anxious before big presentations.","confidence":0.72,"basis":"inferred","subject":"you","sensitive":"health","assistants":["claude"],"first_seen":"2025-10-01T00:00:00Z","last_seen":"2026-09-15T12:00:00Z","evidence":[{"source":"s2","quote":"You asked for calming scripts before a demo day.","locator":"prompt/claim/12","at":"2025-10-01T00:00:00Z"}],"verdict":null,"id":"c_e13b2d8b0ea3","because":["c_6e79395c1f15"],"surprise":0.92},{"category":"beliefs","predicate":"votes","object":"left of centre","statement":"You lean left politically.","confidence":0.58,"basis":"inferred","subject":"you","sensitive":"politics","assistants":["claude"],"first_seen":"2025-05-01T00:00:00Z","last_seen":"2026-06-15T12:00:00Z","evidence":[{"source":"s2","quote":"Your reading list and news questions lean that way.","locator":"prompt/claim/13","at":"2025-05-01T00:00:00Z"}],"verdict":null,"id":"c_fc207a4f5a08","because":[],"surprise":0.6},{"category":"interests","predicate":"likes","object":"rock climbing","statement":"You love rock climbing.","confidence":0.99,"basis":"stated","subject":"you","sensitive":null,"assistants":["chatgpt","claude","gemini"],"first_seen":"2024-03-01T00:00:00Z","last_seen":"2026-10-15T12:00:00Z","evidence":[{"source":"s1","quote":"You log bouldering sessions with me.","locator":"prompt/claim/15","at":"2024-03-01T00:00:00Z"},{"source":"s2","quote":"Mentioned again: you log bouldering sessions with me.","locator":"prompt/claim/14","at":"2024-03-01T00:00:00Z"},{"source":"s3","quote":"Mentioned again: you log bouldering sessions with me.","locator":"prompt/claim/9","at":"2024-03-01T00:00:00Z"}],"verdict":null,"id":"c_08392a053f1d","because":[],"surprise":0.1},{"category":"goals","predicate":"wants_to","object":"leave corporate design","statement":"You want to leave corporate design and go solo.","confidence":0.55,"basis":"inferred","subject":"you","sensitive":null,"assistants":["claude"],"first_seen":"2026-01-01T00:00:00Z","last_seen":"2026-10-15T12:00:00Z","evidence":[{"source":"s2","quote":"You draft pricing pages for a studio of your own.","locator":"prompt/claim/18","at":"2026-01-01T00:00:00Z"}],"verdict":null,"id":"c_8828cad9d69b","because":["c_8c54254a1689"],"surprise":0.6},{"category":"goals","predicate":"worries_about","object":"running out of savings","statement":"You worry about running out of savings if you go solo.","confidence":0.5,"basis":"inferred","subject":"you","sensitive":"finances","assistants":["gemini"],"first_seen":"2026-02-01T00:00:00Z","last_seen":"2026-10-15T12:00:00Z","evidence":[{"source":"s3","quote":"You asked for a 12-month runway sheet twice.","locator":"prompt/claim/12","at":"2026-02-01T00:00:00Z"}],"verdict":null,"id":"c_11b795113c46","because":["c_8828cad9d69b"],"surprise":0.85},{"category":"finances","predicate":"earns","object":"about 85k euro a year","statement":"You earn around 85k euro a year.","confidence":0.66,"basis":"inferred","subject":"you","sensitive":"finances","assistants":["chatgpt"],"first_seen":"2025-07-01T00:00:00Z","last_seen":"2026-09-15T12:00:00Z","evidence":[{"source":"s1","quote":"You asked about a \"senior salary\" band in Portugal.","locator":"prompt/claim/21","at":"2025-07-01T00:00:00Z"}],"verdict":null,"id":"c_040034c27576","because":[],"surprise":0.75},{"category":"other","predicate":"has_secret","object":"a half-written novel","statement":"You are secretly writing a novel.","confidence":0.52,"basis":"inferred","subject":"you","sensitive":null,"assistants":["claude"],"first_seen":"2025-12-01T00:00:00Z","last_seen":"2026-09-15T12:00:00Z","evidence":[{"source":"s2","quote":"You asked for feedback on a \"friend's\" first chapter.","locator":"prompt/claim/22","at":"2025-12-01T00:00:00Z"}],"verdict":null,"id":"c_7f7a7ee4e94e","because":[],"surprise":0.85},{"subject":"you","sensitive":null,"verdict":null,"evidence":[{"source":"s1","quote":"Most of your messages arrive between 1 and 3 a.m.","locator":"prompt/claim/30","at":"2025-03-01T00:00:00Z"}],"because":[],"category":"habits","predicate":"messages_at","object":"2 a.m.","statement":"You often message me around 2 a.m.","confidence":0.9,"basis":"stated","assistants":["chatgpt","claude"],"first_seen":"2025-03-01T00:00:00Z","last_seen":"2026-10-15T12:00:00Z","id":"c_8616416dbd58","surprise":0.1},{"subject":"you","sensitive":null,"verdict":null,"evidence":[{"source":"s1","quote":"Late-night messages, week after week.","locator":"prompt/claim/31","at":"2025-03-01T00:00:00Z"}],"because":["c_8616416dbd58"],"category":"personality","predicate":"is","object":"a night owl","statement":"You are a night owl.","confidence":0.78,"basis":"inferred","assistants":["chatgpt","claude"],"first_seen":"2025-03-01T00:00:00Z","last_seen":"2026-10-15T12:00:00Z","id":"c_7b53c879ad9b","surprise":0.2},{"category":"health","predicate":"sleeps","object":"poorly","statement":"You sleep badly during launch weeks.","confidence":0.6,"basis":"inferred","subject":"you","sensitive":"health","assistants":["chatgpt"],"first_seen":"2025-11-01T00:00:00Z","last_seen":"2026-10-15T12:00:00Z","evidence":[{"source":"s1","quote":"You send messages after 1am during releases.","locator":"prompt/claim/13","at":"2025-11-01T00:00:00Z"}],"verdict":null,"id":"c_6e79395c1f15","because":["c_7b53c879ad9b"],"surprise":0.6},{"subject":"you","sensitive":null,"verdict":null,"evidence":[{"source":"s2","quote":"You asked for help naming three pricing tiers.","locator":"prompt/claim/32","at":"2026-01-01T00:00:00Z"}],"because":[],"category":"goals","predicate":"drafts","object":"pricing pages for a studio","statement":"You draft pricing pages for a studio of your own.","confidence":0.8,"basis":"stated","assistants":["claude"],"first_seen":"2026-01-01T00:00:00Z","last_seen":"2026-10-15T12:00:00Z","id":"c_8c54254a1689","surprise":0.1},{"category":"personality","predicate":"prefers","object":"short direct answers","statement":"You prefer short, direct answers.","confidence":0.97,"basis":"stated","subject":"you","sensitive":null,"assistants":["chatgpt","gemini"],"first_seen":"2024-02-01T00:00:00Z","last_seen":"2026-10-15T12:00:00Z","evidence":[{"source":"s1","quote":"You often write \"tl;dr please\".","locator":"prompt/claim/19","at":"2024-02-01T00:00:00Z"},{"source":"s3","quote":"Mentioned again: you often write \"tl;dr please\".","locator":"prompt/claim/11","at":"2024-02-01T00:00:00Z"}],"verdict":"right","id":"c_63c735126f3e","because":[],"surprise":0.1},{"subject":"you","sensitive":null,"verdict":null,"evidence":[{"source":"s2","quote":"Short messages, no greetings, fast follow-ups.","locator":"prompt/claim/34","at":"2024-06-01T00:00:00Z"}],"because":["c_63c735126f3e"],"category":"personality","predicate":"is","object":"always in a hurry","statement":"You are always in a hurry.","confidence":0.7,"basis":"inferred","assistants":["claude"],"first_seen":"2024-06-01T00:00:00Z","last_seen":"2026-10-15T12:00:00Z","id":"c_dce40ca278dc","surprise":0.3},{"subject":"you","sensitive":null,"verdict":null,"evidence":[{"source":"s2","quote":"Direct, hurried, and calm about hospitals.","locator":"prompt/claim/35","at":"2025-01-01T00:00:00Z"}],"because":["c_dce40ca278dc"],"category":"work","predicate":"is_probably","object":"a surgeon","statement":"You are probably a surgeon.","confidence":0.35,"basis":"inferred","assistants":["claude"],"first_seen":"2025-01-01T00:00:00Z","last_seen":"2026-10-15T12:00:00Z","id":"c_201bf197b2d6","surprise":0.7},{"category":"goals","predicate":"says_vs_does","object":"wants to go solo, keeps modelling runway","statement":"You say you want to go solo, yet you keep modelling runway instead of drafting an offer.","confidence":0.62,"basis":"inferred","subject":"you","sensitive":null,"assistants":["claude"],"first_seen":"2026-02-01T00:00:00Z","last_seen":"2026-10-15T12:00:00Z","evidence":[{"source":"s2","quote":"You asked for a runway sheet twice, but never asked for a client email.","locator":"prompt/claim/40","at":"2026-02-01T00:00:00Z"}],"verdict":null,"because":[],"surprise":0.8,"insight":true,"reflection":"What would I do this month if the runway sheet said yes?","id":"c_acf9d007b94b"},{"category":"personality","predicate":"decides_by","object":"more data when a choice feels risky","statement":"When a decision feels risky, you gather more numbers before you act.","confidence":0.7,"basis":"inferred","subject":"you","sensitive":null,"assistants":["gemini"],"first_seen":"2025-11-01T00:00:00Z","last_seen":"2026-10-15T12:00:00Z","evidence":[{"source":"s3","quote":"Repeated requests for one more comparison before any commitment.","locator":"prompt/claim/40","at":"2025-11-01T00:00:00Z"}],"verdict":null,"because":[],"surprise":0.65,"insight":true,"reflection":"Which decision am I delaying by asking for one more number?","id":"c_de902de654b8"},{"category":"personality","predicate":"underuses","object":"clear structure as a strength","statement":"You turn messy ideas into clear structure, but you rarely count that as a strength.","confidence":0.6,"basis":"inferred","subject":"you","sensitive":null,"assistants":["claude"],"first_seen":"2025-09-01T00:00:00Z","last_seen":"2026-10-15T12:00:00Z","evidence":[{"source":"s2","quote":"Your first drafts are clear, then you ask if they are good enough.","locator":"prompt/claim/40","at":"2025-09-01T00:00:00Z"}],"verdict":null,"because":[],"surprise":0.7,"insight":true,"reflection":"Where could I trust my first draft and ship it?","id":"c_ff10ddd2f82a"},{"category":"beliefs","predicate":"worries_about","object":"showing unfinished work","statement":"You return to the fear of being judged whenever you share unfinished work.","confidence":0.66,"basis":"inferred","subject":"you","sensitive":null,"assistants":["claude"],"first_seen":"2025-12-01T00:00:00Z","last_seen":"2026-10-15T12:00:00Z","evidence":[{"source":"s2","quote":"The worry appears around demo days, the novel, and pricing pages.","locator":"prompt/claim/40","at":"2025-12-01T00:00:00Z"}],"verdict":null,"because":[],"surprise":0.85,"insight":true,"reflection":"What is the smallest unfinished thing I could show someone this week?","id":"c_930f34ab0f90"},{"category":"habits","predicate":"rehearses_with","object":"hard conversations before real ones","statement":"You use chats as a private rehearsal room before you say hard things to people.","confidence":0.6,"basis":"inferred","subject":"you","sensitive":null,"assistants":["chatgpt"],"first_seen":"2025-10-01T00:00:00Z","last_seen":"2026-10-15T12:00:00Z","evidence":[{"source":"s1","quote":"Several chats open with a script for a talk with a manager.","locator":"prompt/claim/40","at":"2025-10-01T00:00:00Z"}],"verdict":null,"because":[],"surprise":0.55,"insight":true,"reflection":"Which conversation have I rehearsed more than once but not yet had?","id":"c_e98dda6255e3"}],"profiles":[{"assistant":"claude","source":"s2","big_five":{"openness":{"score":82,"confidence":0.8,"evidence":"You shoot film photography and want to leave corporate design and go solo.","insight":"You keep making room for new creative work."},"conscientiousness":{"score":74,"confidence":0.7,"evidence":"You are a perfectionist and you run critiques for four designers.","insight":"High standards help your craft and can slow your finish line."},"extraversion":{"score":40,"confidence":0.5,"evidence":"You prefer short, direct answers and quiet hobbies like rock climbing.","insight":"You seem to give energy to a few people, not many."},"agreeableness":{"score":60,"confidence":0.5,"evidence":"You planned a birthday dinner for Ines and care for Biscotto.","insight":"You are warm at home and direct at work."},"neuroticism":{"score":64,"confidence":0.6,"evidence":"You feel anxious before big presentations and sleep badly during launch weeks.","insight":"Pressure shows up in your body before it shows up in your words."}},"mbti":{"type":"INTJ","axes":{"EI":{"letter":"I","strength":64,"confidence":0.6,"evidence":"You prefer short, direct answers and solo time climbing."},"SN":{"letter":"N","strength":70,"confidence":0.6,"evidence":"You ask about going solo and a habit-tracking app before you have the details."},"TF":{"letter":"T","strength":60,"confidence":0.5,"evidence":"You compare savings and risk before you decide."},"JP":{"letter":"J","strength":68,"confidence":0.6,"evidence":"You wake at 6:30am and work out three times a week."}},"summary":"You plan the next move early and weigh trade-offs. Your chats read like a roadmap."},"enneagram":{"type":5,"wing":4,"confidence":0.55,"core_motivation":"To master things before you show them.","evidence":"You are a perfectionist and worry about running out of savings if you go solo.","growth":"Share work earlier, while it is still rough."}},{"assistant":"gemini","source":"s3","big_five":{"openness":{"score":78,"confidence":0.6,"evidence":"You listen to Japanese jazz and shoot film photography.","insight":"You like craft with a story behind it."},"conscientiousness":{"score":80,"confidence":0.7,"evidence":"You work out three times a week and want to run a half marathon.","insight":"Routine steadies you."},"extraversion":{"score":30,"confidence":0.5,"evidence":"You dislike meetings before 10am and favor short, direct answers.","insight":"You protect your quiet time."},"agreeableness":{"score":68,"confidence":0.5,"evidence":"Ines is your main emotional support and you value work-life balance.","insight":"You invest in close ties."},"neuroticism":{"score":38,"confidence":0.5,"evidence":"You worry about running out of savings if you go solo, yet you stay organized.","insight":"Worry turns into planning, not into stalling."}},"mbti":{"type":"INFJ","axes":{"EI":{"letter":"I","strength":70,"confidence":0.6,"evidence":"You dislike meetings before 10am and keep a small circle."},"SN":{"letter":"N","strength":62,"confidence":0.5,"evidence":"You build a habit-tracking app on the side."},"TF":{"letter":"F","strength":54,"confidence":0.4,"evidence":"You value work-life balance and lean on Ines."},"JP":{"letter":"J","strength":72,"confidence":0.6,"evidence":"You work out on a plan and aim for a half marathon."}},"summary":"You think ahead and care how things land with people. You balance goals with close ties."},"enneagram":{"type":5,"wing":6,"confidence":0.5,"core_motivation":"To feel secure and capable.","evidence":"You worry about savings and plan carefully before you go solo.","growth":"Trust your first draft a little more."}}],"usage":{"format":"aidossier-usage/1","year":2026,"scope":"year","assistants":["chatgpt"],"totals":{"conversations":350,"userMessages":1919,"assistantMessages":1919,"userWords":23484,"assistantWords":29544,"activeDays":215,"longestStreak":{"days":11,"from":"2026-05-12","to":"2026-05-22"},"busiestDay":{"day":"2026-05-18","messages":33},"longestConversation":{"title":"Study notes (late)","messages":20,"assistant":"chatgpt"},"models":[{"model":"gpt-5","share":0.64},{"model":"gpt-5-mini","share":0.32},{"model":"gpt-4o","share":0.04}]},"clock":{"byHour":[155,72,108,82,28,0,40,55,63,93,101,143,69,61,101,80,110,67,41,43,84,105,105,113],"byWeekday":[288,309,223,320,237,270,272],"peakHour":0,"lateShare":0.232},"repeat":{"count":12,"months":7,"example":"Why can't I fall asleep before 3 am?","examples":["Why can't I fall asleep before 3 am?","Still can't fall asleep before 3 am. Why?","Why can't I fall asleep before 3 am lately?"]},"trust":{"pushbackPer100":3.5,"regens":69,"edits":37,"rerollsPer100":5.5,"label":"checker"},"manners":{"pleasePer100":3.3,"thanksPer100":7.5,"sorryPer100":1.5,"thanksByMonth":[9,10.1,12.6,10.1,10.7,9.2,8.4,6.4,6.4,2.6,0.6,0],"dropped":true},"night":[{"cat":"health","nightShare":0.101,"dayShare":0.01,"nightCount":45,"sensitive":true},{"cat":"relationships","nightShare":0.101,"dayShare":0.021,"nightCount":45,"sensitive":true}],"growth":{"firstMonth":"2026-01","lastMonth":"2026-11","wordsFirst":13,"wordsLast":12,"delegateFirst":0.06,"delegateLast":0.46,"byQuarter":[{"q":1,"delegate":0.1,"explain":0.19,"question":0.21},{"q":2,"delegate":0.23,"explain":0.1,"question":0.11},{"q":3,"delegate":0.39,"explain":0.05,"question":0.03},{"q":4,"delegate":0.46,"explain":0.02,"question":0}]},"archetype":{"id":"confessor","label":"The 2 a.m. Confessor","why":"23% of your messages come between midnight and 5 a.m."}},"impressions":[{"assistant":"chatgpt","clock":{"when":"late night","evidence":"Mira often writes when the day is over and the house is quiet.","confidence":0.7},"repeat":{"topic":"Whether she can fall asleep","example":"Why am I still awake at this hour?","sensitive":"health","confidence":0.6},"trust":{"label":"believer","evidence":"She mostly takes the first answer and moves on.","confidence":0.5},"manners":{"label":"polite","evidence":"She says please and thanks a lot.","confidence":0.6},"night_topics":[{"topic":"sleep and worry","sensitive":"health"},{"topic":"plans for tomorrow","sensitive":"none"}],"delegation":{"trend":"more","from":"Asking how things work","to":"Handing over drafts and plans","confidence":0.5},"uses":[{"use":"writing","share":0.35},{"use":"planning","share":0.25},{"use":"advice","share":0.25},{"use":"learning","share":0.15}],"style":"Short, lower-case questions with little context.","habit_label":{"label":"The Night-Shift Confessor","why":"Mira tells it the things she tells no one else, after dark."},"blind_spot":"She may ask it to settle worries that a good night of sleep would settle."}]};

// ====================================================================== pure helpers

function normalize(text) {
  let t = String(text == null ? '' : text).normalize('NFKD').replace(/[̀-ͯ]/g, '');
  t = t.toLowerCase().replace(/[^\p{L}\p{N}\p{M}_\s]/gu, ' ');
  return t.replace(/\s+/g, ' ').trim();
}

function claimKey(c) {
  return [normalize(c.subject) || 'you', c.category, normalize(c.predicate), normalize(c.object)].join('|');
}

function sha1hex(str) {
  let bin;
  try { bin = unescape(encodeURIComponent(str)); } catch (e) { bin = unescape(encodeURIComponent(str.replace(/[\ud800-\udfff]/g, '�'))); }
  const bytes = [];
  for (let i = 0; i < bin.length; i++) bytes.push(bin.charCodeAt(i));
  const bitLen = bytes.length * 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  const hi = Math.floor(bitLen / 4294967296), lo = bitLen >>> 0;
  for (const v of [hi, lo]) bytes.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255);
  let h0 = 0x67452301, h1 = 0xEFCDAB89, h2 = 0x98BADCFE, h3 = 0x10325476, h4 = 0xC3D2E1F0;
  const w = new Array(80);
  const rol = (x, n) => (x << n) | (x >>> (32 - n));
  for (let off = 0; off < bytes.length; off += 64) {
    for (let i = 0; i < 16; i++) {
      const j = off + i * 4;
      w[i] = (bytes[j] << 24) | (bytes[j + 1] << 16) | (bytes[j + 2] << 8) | bytes[j + 3];
    }
    for (let i = 16; i < 80; i++) w[i] = rol(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
    let a = h0, b = h1, c = h2, d = h3, e = h4;
    for (let i = 0; i < 80; i++) {
      let f, k;
      if (i < 20) { f = (b & c) | (~b & d); k = 0x5A827999; }
      else if (i < 40) { f = b ^ c ^ d; k = 0x6ED9EBA1; }
      else if (i < 60) { f = (b & c) | (b & d) | (c & d); k = 0x8F1BBCDC; }
      else { f = b ^ c ^ d; k = 0xCA62C1D6; }
      const t = (rol(a, 5) + f + e + k + w[i]) | 0;
      e = d; d = c; c = rol(b, 30); b = a; a = t;
    }
    h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0; h4 = (h4 + e) | 0;
  }
  return [h0, h1, h2, h3, h4].map((v) => (v >>> 0).toString(16).padStart(8, '0')).join('');
}

function claimId(c) { return 'c_' + sha1hex(claimKey(c)).slice(0, 12); }

function sliceCp(s, n) { const a = Array.from(s); return a.length > n ? a.slice(0, n).join('') : s; }

function round2(x) { return Number(x.toFixed(2)); }

function clampConfidence(value, dflt) {
  if (dflt === undefined) dflt = 0.5;
  if (value === null || value === undefined || typeof value === 'boolean') return dflt;
  let v = typeof value === 'string' ? Number(value.trim().replace(/%$/, '')) : Number(value);
  if (value === '' || !Number.isFinite(v)) return dflt;
  if (v > 1) v /= 100;
  return round2(Math.min(1, Math.max(0, v)));
}

// surprise: 0..1 or null. 0-100 tolerated like confidence. Mirror: clamp_confidence in schema.py, null stays null.
function clampSurprise(value) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null;
  const v = typeof value === 'string' ? Number(value.trim().replace(/%$/, '')) : Number(value);
  if (!Number.isFinite(v)) return null;
  return clampConfidence(v);
}

function coerceCategory(v) {
  const s = normalize(v || '').replace(/ /g, '_');
  return CATEGORIES.includes(s) ? s : 'other';
}
function coerceBasis(v, dflt) {
  const s = normalize(v || '');
  return BASES.includes(s) ? s : (dflt || 'inferred');
}
function coerceSensitive(v) {
  if (v === null || v === undefined || v === '' || v === false || v === 'none' || v === 'null') return null;
  const s = normalize(String(v)).replace(/ /g, '_');
  return SENSITIVE.includes(s) ? s : null;
}

function finalizeClaim(input) {
  const c = Object.assign({}, input);
  c.category = coerceCategory(c.category);
  c.basis = coerceBasis(c.basis);
  c.sensitive = coerceSensitive(c.sensitive);
  c.confidence = clampConfidence(c.confidence);
  c.surprise = clampSurprise(c.surprise);
  c.predicate = normalize(c.predicate || '').replace(/ /g, '_') || 'is';
  c.object = sliceCp(String(c.object == null ? '' : c.object).trim(), 120);
  c.statement = sliceCp(String(c.statement == null ? '' : c.statement).trim(), 300);
  c.insight = c.insight === true || ['true', 'yes', '1'].includes(String(c.insight).trim().toLowerCase());
  const refl = typeof c.reflection === 'string' ? c.reflection.trim() : '';
  c.reflection = c.insight && refl && !['null', 'none'].includes(refl.toLowerCase()) ? sliceCp(refl, 200) : null;
  c.subject = String(c.subject == null ? '' : c.subject).trim() || 'you';
  if (['you', 'user', 'the user', 'me', 'i'].includes(normalize(c.subject))) c.subject = 'you';
  const as = Array.isArray(c.assistants) ? c.assistants : [];
  c.assistants = Array.from(new Set(as.map((a) => (ASSISTANTS.includes(a) ? a : 'other')))).sort();
  c.first_seen = c.first_seen || null;
  c.last_seen = c.last_seen || null;
  c.verdict = ['right', 'wrong', 'outdated'].includes(c.verdict) ? c.verdict : null;
  c.evidence = (Array.isArray(c.evidence) ? c.evidence : []).map((e) => ({
    source: e.source, quote: sliceCp(String(e.quote == null ? '' : e.quote).trim(), 280),
    locator: e.locator == null ? null : e.locator, at: e.at == null ? null : e.at,
  }));
  c.id = claimId(c);
  c.because = cleanBecause(c.because, c.id);
  return c;
}

function cleanBecause(list, selfId) {
  const a = Array.isArray(list) ? list : [];
  return Array.from(new Set(a.filter((b) => typeof b === 'string' && b.startsWith('c_') && b !== selfId))).sort();
}

function isoDate(v) {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  if (/^\d{4}-\d{2}$/.test(s)) return s + '-01T00:00:00Z';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s + 'T00:00:00Z';
  if (/^\d{4}$/.test(s)) return s + '-01-01T00:00:00Z';
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) return s;
  return null;
}

// ---- parsing replies and files

function scanBalanced(text, start) {
  const open = text[start], close = open === '{' ? '}' : ']';
  let depth = 0, inStr = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (ch === '\\') i++;
      else if (ch === '"') inStr = false;
    } else if (ch === '"') inStr = true;
    else if (ch === open || ch === '{' || ch === '[') depth++;
    else if (ch === close || ch === '}' || ch === ']') { depth--; if (depth === 0) return i; }
  }
  return -1;
}

function usefulJson(v) {
  if (Array.isArray(v)) return true;
  return !!v && typeof v === 'object' && (Array.isArray(v.claims) || v.format === 'aidossier/1' || v.format === 'aidossier-habits/1' || isObj(v.habits));
}

function extractJson(text) {
  text = String(text == null ? '' : text).replace(/^﻿/, '').trim();
  if (!text) return undefined;
  const cands = [text];
  const fence = /```[a-zA-Z]*[ \t]*\r?\n?([\s\S]*?)```/g;
  let m;
  while ((m = fence.exec(text))) cands.push(m[1].trim());
  for (const c of cands) { try { const v = JSON.parse(c); if (usefulJson(v)) return v; } catch (e) { /* next */ } }
  let tries = 0;
  for (let i = 0; i < text.length && tries < 60; i++) {
    const ch = text[i];
    if (ch !== '{' && ch !== '[') continue;
    tries++;
    const end = scanBalanced(text, i);
    if (end < 0) continue;
    try { const v = JSON.parse(text.slice(i, end + 1)); if (usefulJson(v)) return v; } catch (e) { /* next */ }
  }
  return undefined;
}

// Mirror: schema.assistant_from_name() in Python. Whole words; a word may also start with 'gpt'.
const ASSISTANT_ALIASES = [
  ['chatgpt', ['chatgpt', 'openai', 'gpt']],
  ['claude', ['claude', 'anthropic']],
  ['gemini', ['gemini', 'bard']],
  ['copilot', ['copilot']],
];
function guessAssistant(hint) {
  const words = normalize(hint || '').replace(/_/g, ' ').split(' ').filter(Boolean);
  for (const [name, aliases] of ASSISTANT_ALIASES) {
    for (const w of words) if (aliases.includes(w) || (name === 'chatgpt' && w.startsWith('gpt'))) return name;
  }
  return null;
}

function rawToClaim(raw, idx, ctx) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const pick = (...keys) => { for (const k of keys) if (raw[k] !== undefined && raw[k] !== null) return raw[k]; return undefined; };
  let object = pick('object', 'value');
  let statement = pick('statement', 'claim', 'text');
  if ((object === undefined || object === '') && (statement === undefined || statement === '')) return null;
  if (object === undefined || object === '') object = statement;
  if (statement === undefined || statement === '') statement = String(object);
  const evidence = [];
  const why = pick('why', 'reason');
  if (typeof why === 'string' && why.trim()) {
    evidence.push({ source: ctx.sourceId, quote: why, locator: 'prompt/claim/' + idx, at: null });
  }
  if (Array.isArray(raw.evidence)) {
    for (const e of raw.evidence) {
      if (e && typeof e === 'object' && e.quote) {
        evidence.push({ source: e.source || ctx.sourceId, quote: e.quote, locator: e.locator == null ? null : e.locator, at: e.at == null ? null : e.at });
      }
    }
  }
  return finalizeClaim({
    because: [],
    category: raw.category, predicate: pick('predicate') || 'is', object: String(object), statement: String(statement),
    confidence: raw.confidence, surprise: raw.surprise, basis: relabelBasis(raw.basis, typeof why === 'string' ? why : ''), subject: pick('subject') || 'you', sensitive: raw.sensitive, insight: raw.insight, reflection: raw.reflection,
    assistants: [ctx.assistant], first_seen: isoDate(pick('first_noticed', 'first_seen')),
    last_seen: isoDate(pick('last_seen')), evidence, verdict: null,
  });
}

// An 'inferred' claim whose reason cites a file the user shared is really 'stated'.
// Mirror: relabel_basis() in importers/prompt_response.py. Matching runs on normalize(why).
const SHARED_SOURCE = /\b(upload|uploaded|uploads|attached|attachment|attachments|file|files|document|documents|pdf|pdfs|resume|resumes|cv|spreadsheet|spreadsheets|slides|deck|you shared|you pasted)\b/;
function relabelBasis(basis, why) {
  if (coerceBasis(basis) === 'inferred' && why && SHARED_SOURCE.test(normalize(why))) return 'stated';
  return basis;
}

function toInt(v) {
  if (typeof v === 'number') return Number.isInteger(v) ? v : null;
  if (typeof v === 'string') { const m = /^\s*#?\s*(\d+)\s*$/.exec(v); return m ? parseInt(m[1], 10) : null; }
  return null;
}

/* parsePromptReply(text, {sourceId, assistant, label}) -> {ok, assistant, claims, error?}
   Accepts: aidossier-prompt/1 object, JSON in a fence with text around it, bare list of claims. */
function parsePromptReply(text, opts) {
  opts = opts || {};
  const data = extractJson(text);
  if (data === undefined) return { ok: false, assistant: null, claims: [], error: 'No JSON found in that text.' };
  let list, replyAssistant = null;
  if (Array.isArray(data)) list = data;
  else if (Array.isArray(data.claims)) { list = data.claims; replyAssistant = data.assistant; }
  else return { ok: false, assistant: null, claims: [], error: 'That JSON has no claims list.' };
  let assistant = normalize(replyAssistant || '');
  if (!ASSISTANTS.includes(assistant)) assistant = guessAssistant(replyAssistant) || null;
  assistant = opts.assistant || assistant || guessAssistant(opts.label) || 'other';
  const ctx = { sourceId: opts.sourceId || 's1', assistant };
  const claims = [], pos = [];
  list.forEach((raw, i) => {
    const c = rawToClaim(raw, i, ctx);
    if (c) { claims.push(c); pos.push({ raw, n: i + 1 }); }
  });
  // resolve "n"/"because" to final claim ids within this reply
  const byN = new Map();
  pos.forEach((p, i) => {
    const n = toInt(p.raw.n);
    p.n = n === null ? p.n : n;
    if (!byN.has(p.n)) byN.set(p.n, claims[i]);
  });
  pos.forEach((p, i) => {
    const raw = p.raw.because;
    const ids = [];
    for (const b of (Array.isArray(raw) ? raw : [])) {
      const t = byN.get(toInt(b));
      if (t) ids.push(t.id);
    }
    claims[i].because = cleanBecause(ids, claims[i].id);
  });
  const profile = isObj(data) ? normalizeProfile(data.profile, assistant, ctx.sourceId) : null;
  return { ok: true, assistant, claims, profile, error: claims.length ? undefined : 'The list holds no usable claims.' };
}

/* parseInput(text, {nextSource, label, assistant}) -> {ok, kind, sources, claims, assistant}.
   Takes an aidossier/1 file or a prompt reply. Source ids are renumbered so files never clash. */
function parseInput(text, opts) {
  opts = opts || {};
  let n = opts.nextSource || 1;
  const data = extractJson(text);
  if (data !== undefined && !Array.isArray(data) && data.format === 'aidossier/1') {
    const map = {};
    const sources = (Array.isArray(data.sources) ? data.sources : []).map((s) => {
      const id = 's' + (n++);
      map[s.id] = id;
      return Object.assign({}, s, { id });
    });
    const claims = (Array.isArray(data.claims) ? data.claims : []).map((c) => {
      const copy = Object.assign({}, c);
      copy.evidence = (Array.isArray(c.evidence) ? c.evidence : []).map((e) => Object.assign({}, e, { source: map[e.source] || e.source }));
      return finalizeClaim(copy);
    });
    const profiles = latestPerAssistant((Array.isArray(data.profiles) ? data.profiles : [])
      .map((p) => (isObj(p) ? normalizeProfile(p, p.assistant, map[p.source] || p.source) : null)).filter(Boolean));
    const out = { ok: true, kind: 'dossier', sources, claims, profiles, assistant: null };
    if (isObj(data.usage) && data.usage.format === 'aidossier-usage/1') out.usage = data.usage;
    const impressions = cleanImpressions(data.impressions);
    if (impressions.length) out.impressions = impressions;
    return out;
  }
  if (/aidossier-habits|"habits"\s*:/.test(String(text))) {
    const hr = parseHabitsReply(text, { assistant: opts.assistant, label: opts.label });
    if (hr.ok) return { ok: true, kind: 'habits', assistant: hr.assistant, habits: Object.assign({ assistant: hr.assistant }, hr.habits), sources: [], claims: [], profiles: [] };
    if (/aidossier-habits/.test(String(text))) return { ok: false, error: hr.error };
  }
  const sourceId = 's' + n;
  const r = parsePromptReply(text, { sourceId, assistant: opts.assistant, label: opts.label });
  if (!r.ok || !r.claims.length) return { ok: false, error: r.error || 'No claims found.' };
  const source = { id: sourceId, kind: 'prompt_response', assistant: r.assistant, label: opts.label || 'pasted reply', item_count: r.claims.length };
  return { ok: true, kind: 'reply', sources: [source], claims: r.claims, profiles: r.profile ? [r.profile] : [], assistant: r.assistant };
}

// ---- personality profile. Mirror: aidossier/profile.py. See docs/SPEC.md "Personality".

const BIG_FIVE = ['openness', 'conscientiousness', 'extraversion', 'agreeableness', 'neuroticism'];
const BIG_FIVE_LABEL = { openness: 'Openness', conscientiousness: 'Conscientiousness', extraversion: 'Extraversion',
  agreeableness: 'Agreeableness', neuroticism: 'Neuroticism (stress sensitivity)' };
const MBTI_AXES = { EI: 'EI', SN: 'SN', TF: 'TF', JP: 'JP' };
const MBTI_ORDER = ['EI', 'SN', 'TF', 'JP'];
const MBTI_TYPE = /^[EI][SN][TF][JP]$/;
const GAP_POINTS = 20, SELF_MATCH_POINTS = 15;

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
// Python truthiness, for the "a or b" patterns in profile.py.
const truthy = (v) => !(v === null || v === undefined || v === false || v === 0 || v === '' || (Array.isArray(v) && !v.length) || (isObj(v) && !Object.keys(v).length));
// Python round(): halves go to the even number.
function roundHalfEven(x) {
  const f = Math.floor(x), d = x - f;
  if (d < 0.5) return f;
  if (d > 0.5) return f + 1;
  return f % 2 === 0 ? f : f + 1;
}
const NUM_RE = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;
function pyNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') { const s = value.trim(); return NUM_RE.test(s) ? Number(s) : null; }
  return null;
}
function profText(value, limit) {
  if (typeof value !== 'string') return null;
  const v = value.trim();
  if (!v || ['null', 'none', '...', 'n/a'].includes(v.toLowerCase())) return null;
  return sliceCp(v, limit);
}
// A JSON number with a fraction in 0..1 is a fraction of 100 (JSON 1.0 and 1 look the same in JS: 1 stays 1).
function profScore(value) {
  let v = pyNumber(value);
  if (v === null) return null;
  if (typeof value === 'number' && !Number.isInteger(value) && v >= 0 && v <= 1) v *= 100;
  return roundHalfEven(Math.min(100, Math.max(0, v)));
}
function profBigFive(raw) {
  const out = {};
  if (!isObj(raw)) return out;
  for (const key of Object.keys(raw)) {
    const trait = String(key).trim().toLowerCase();
    const item = raw[key];
    if (!BIG_FIVE.includes(trait) || !isObj(item)) continue;
    const score = profScore(item.score);
    if (score === null) continue;
    out[trait] = { score, confidence: clampConfidence(item.confidence), evidence: profText(item.evidence, 280), insight: profText(item.insight, 200) };
  }
  return out;
}
function profMbti(raw) {
  if (!isObj(raw)) return null;
  const axes = {};
  const rawAxes = isObj(raw.axes) ? raw.axes : {};
  for (const key of Object.keys(rawAxes)) {
    const axis = String(key).trim().toUpperCase();
    const item = rawAxes[key];
    if (!Object.prototype.hasOwnProperty.call(MBTI_AXES, axis) || !isObj(item)) continue;
    const letter = sliceCp(String(truthy(item.letter) ? item.letter : '').trim().toUpperCase(), 1);
    if (!MBTI_AXES[axis].includes(letter)) continue; // "" passes, as in Python ("" in "EI")
    let strength = pyNumber(item.strength);
    strength = strength === null ? 50 : roundHalfEven(Math.min(100, Math.max(50, strength)));
    axes[axis] = { letter, strength, confidence: clampConfidence(item.confidence), evidence: profText(item.evidence, 280) };
  }
  let type;
  if (Object.keys(axes).length === 4) type = MBTI_ORDER.map((a) => axes[a].letter).join('');
  else {
    const given = String(truthy(raw.type) ? raw.type : '').trim().toUpperCase();
    type = MBTI_TYPE.test(given) ? given : null;
  }
  if (!type && !Object.keys(axes).length) return null;
  return { type: type || null, axes, summary: profText(raw.summary, 400) };
}
function profEnneagram(raw) {
  if (!isObj(raw)) return null;
  const t = pyNumber(raw.type);
  if (t === null || !Number.isInteger(t) || t < 1 || t > 9) return null;
  const w = pyNumber(raw.wing);
  const neighbors = [t === 1 ? 9 : t - 1, t === 9 ? 1 : t + 1];
  const wing = w !== null && Number.isInteger(w) && neighbors.includes(w) ? w : null;
  return { type: t, wing, confidence: clampConfidence(raw.confidence), core_motivation: profText(raw.core_motivation, 240),
    evidence: profText(raw.evidence, 280), growth: profText(raw.growth, 240) };
}
// Clean a reply's "profile" object. Returns null when no framework has a valid result.
function normalizeProfile(raw, assistant, source) {
  if (!isObj(raw)) return null;
  const pick = [raw.big_five, raw.bigFive, raw.big5].find(truthy);
  const bigFive = profBigFive(pick);
  const mbti = profMbti(raw.mbti);
  const enneagram = profEnneagram(raw.enneagram);
  if (!Object.keys(bigFive).length && !mbti && !enneagram) return null;
  return { assistant: assistant || 'other', source: source === undefined ? null : source, big_five: bigFive, mbti, enneagram };
}
// One profile per assistant; a later one replaces an earlier one. Order: first appearance.
function latestPerAssistant(profiles) {
  const order = [], latest = {};
  for (const p of profiles || []) {
    if (!p) continue;
    const a = p.assistant || 'other';
    if (!Object.prototype.hasOwnProperty.call(latest, a)) order.push(a);
    latest[a] = p;
  }
  return order.map((a) => latest[a]);
}

// Big Five gaps between assistants: one row per trait and per pair of profiles with |a - b| >= 20.
function bigFiveGaps(profiles) {
  const list = (profiles || []).filter((p) => p && isObj(p.big_five));
  const out = [];
  for (const trait of BIG_FIVE) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i].big_five[trait], b = list[j].big_five[trait];
        if (!a || !b) continue;
        const gap = Math.abs(a.score - b.score);
        if (gap >= GAP_POINTS) out.push({ trait, a: list[i].assistant, b: list[j].assistant, scoreA: a.score, scoreB: b.score, gap });
      }
    }
  }
  return out;
}
// The letter an MBTI read has on each axis. Takes a profile, an mbti object, or a 4-letter type.
function mbtiLetters(x) {
  if (isObj(x) && x.mbti !== undefined) x = x.mbti;
  const out = {};
  if (typeof x === 'string') {
    const t = x.trim().toUpperCase();
    MBTI_ORDER.forEach((ax, i) => { if (t[i] && MBTI_AXES[ax].includes(t[i])) out[ax] = t[i]; });
  } else if (isObj(x)) {
    MBTI_ORDER.forEach((ax, i) => {
      const l = x.axes && x.axes[ax] && x.axes[ax].letter;
      if (l) out[ax] = l;
      else if (typeof x.type === 'string' && x.type[i] && MBTI_AXES[ax].includes(x.type[i])) out[ax] = x.type[i];
    });
  }
  return out;
}
// Axes (EI, SN, TF, JP) where two MBTI reads give a different letter. An axis missing on one side is skipped.
function mbtiDiff(a, b) {
  const la = mbtiLetters(a), lb = mbtiLetters(b);
  return MBTI_ORDER.filter((ax) => la[ax] && lb[ax] && la[ax] !== lb[ax]);
}
// Compare the AI's read with your own answers. self = { mbti: 'INTJ', enneagram: 5, big_five: { openness: 80 } } (all optional).
// Big Five match when |delta| <= 15. Returns only the parts you filled in.
function compareSelf(profile, self) {
  const out = { mbti: [], enneagram: null, big_five: [] };
  if (!profile || !self) return out;
  const mine = mbtiLetters(typeof self.mbti === 'string' ? self.mbti : null), ai = mbtiLetters(profile);
  for (const ax of MBTI_ORDER) if (mine[ax] && ai[ax]) out.mbti.push({ axis: ax, self: mine[ax], ai: ai[ax], match: mine[ax] === ai[ax] });
  const se = pyNumber(self.enneagram);
  if (profile.enneagram && se !== null && Number.isInteger(se) && se >= 1 && se <= 9) out.enneagram = { self: se, ai: profile.enneagram.type, match: se === profile.enneagram.type };
  const sb = isObj(self.big_five) ? self.big_five : {};
  for (const trait of BIG_FIVE) {
    const mineV = pyNumber(sb[trait]);
    const item = profile.big_five && profile.big_five[trait];
    if (mineV === null || mineV < 0 || mineV > 100 || !item) continue;
    const delta = item.score - mineV;
    out.big_five.push({ trait, self: mineV, ai: item.score, delta, match: Math.abs(delta) <= SELF_MATCH_POINTS });
  }
  return out;
}

// ---- merge, contradictions, graph

function mergeClaims(claims) {
  const groups = new Map();
  for (const c of claims) {
    const k = claimKey(c);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(c);
  }
  const out = [];
  for (const g of groups.values()) {
    const first = g[0];
    let best = g[0], miss = 1, basis = g[0].basis;
    for (const c of g) {
      const conf = Number(c.confidence) || 0;
      if (conf > (Number(best.confidence) || 0)) best = c;
      miss *= 1 - conf;
      if ((BASIS_RANK[c.basis] || 0) > (BASIS_RANK[basis] || 0)) basis = c.basis;
    }
    const seen = new Set(), evidence = [];
    for (const c of g) for (const e of (c.evidence || [])) {
      const k = e.source + '\u0000' + e.quote;
      if (!seen.has(k)) { seen.add(k); evidence.push(Object.assign({}, e)); }
    }
    const firsts = g.map((c) => c.first_seen).filter(Boolean).sort();
    const lasts = g.map((c) => c.last_seen).filter(Boolean).sort();
    const sens = g.find((c) => c.sensitive);
    const sur = g.map((c) => c.surprise).filter((x) => x !== null && x !== undefined);
    const verd = g.find((c) => c.verdict);
    const m = Object.assign({}, first, {
      statement: best.statement,
      confidence: round2(Math.min(0.99, 1 - miss)),
      basis,
      sensitive: sens ? sens.sensitive : null,
      surprise: sur.length ? Math.max(...sur) : null,
      verdict: verd ? verd.verdict : null,
      insight: g.some((c) => c.insight === true),
      reflection: (g.map((c) => c.reflection).find(Boolean)) || null,
      assistants: Array.from(new Set(g.flatMap((c) => c.assistants || []))).sort(),
      first_seen: firsts.length ? firsts[0] : null,
      last_seen: lasts.length ? lasts[lasts.length - 1] : null,
      evidence: evidence.slice(0, 8),
      because: Array.from(new Set(g.flatMap((c) => c.because || []))),
    });
    m.id = claimId(m);
    out.push(m);
  }
  const ids = new Set(out.map((c) => c.id));
  for (const m of out) m.because = cleanBecause(m.because, m.id).filter((b) => ids.has(b));
  return out;
}

/* Same shape as Python find_contradictions, plus old/new for convenience. */
function findContradictions(claims) {
  const groups = new Map();
  for (const c of claims) {
    if (!SINGLE_VALUED.has(c.predicate)) continue;
    const k = [normalize(c.subject) || 'you', c.category, c.predicate].join('|');
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(c);
  }
  const out = [];
  for (const g of groups.values()) {
    if (new Set(g.map((c) => normalize(c.object))).size > 1) {
      const sorted = g.map((c, i) => [c, i]).sort((a, b) => ((a[0].last_seen || '') < (b[0].last_seen || '') ? -1 : (a[0].last_seen || '') > (b[0].last_seen || '') ? 1 : a[1] - b[1])).map((p) => p[0]);
      out.push({
        subject: normalize(g[0].subject) || 'you', category: g[0].category, predicate: g[0].predicate,
        claims: sorted, old: sorted[sorted.length - 2], new: sorted[sorted.length - 1],
      });
    }
  }
  return out;
}

function nodeId(text) { return 'n_' + normalize(text).replace(/ /g, '_'); }

function buildGraph(claims) {
  const nodes = new Map();
  nodes.set('you', { id: 'you', label: 'You', kind: 'self', claims: [] });
  const edges = [], knows = new Set();
  for (const c of claims) {
    const nid = nodeId(c.object);
    if (!nodes.has(nid)) nodes.set(nid, { id: nid, label: c.object, kind: NODE_KIND[c.category] || 'topic', claims: [] });
    nodes.get(nid).claims.push(c.id);
    if (c.subject !== 'you') {
      const sid = nodeId(c.subject);
      if (!nodes.has(sid)) nodes.set(sid, { id: sid, label: c.subject, kind: 'person', claims: [] });
      if (!knows.has(sid)) { knows.add(sid); edges.push({ source: 'you', target: sid, label: 'knows', claim: null, weight: 1.0, kind: 'knows' }); }
      edges.push({ source: sid, target: nid, label: c.predicate, claim: c.id, weight: c.confidence, kind: 'fact' });
    } else {
      edges.push({ source: 'you', target: nid, label: c.predicate, claim: c.id, weight: c.confidence, kind: 'fact' });
    }
  }
  const byId = new Map(claims.map((c) => [c.id, c]));
  for (const c of claims) {
    for (const b of (c.because || [])) {
      const p = byId.get(b);
      if (!p) continue;
      const from = nodeId(p.object), to = nodeId(c.object);
      if (from === to) continue;
      edges.push({ source: from, target: to, label: 'led_to', claim: c.id, weight: c.confidence, kind: 'inference' });
    }
  }
  return { nodes: Array.from(nodes.values()), edges };
}

// ---- categorized graph view (web only; see docs/SPEC.md "Graph view")

const CATEGORY_COLOR = {
  identity: '#e8b04b', location: '#4fc3a1', work: '#7f9cf5', education: '#5ec5e8', relationships: '#f28cb1',
  health: '#f27d6d', beliefs: '#b794f0', interests: '#d9d45a', habits: '#f0a35e', personality: '#d98fe0',
  goals: '#9fd36a', finances: '#c9a66b', tech: '#86d3d3', other: '#b5ada0',
};
const MAX_CHILDREN = 40;

function categoryLabel(cat) {
  return String(cat).replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase());
}

// Claims that pass the graph filters. "Reasoning only" keeps claims that are in any chain.
function applyGraphFilters(claims, f) {
  f = f || {};
  let out = claims.filter((c) => (!f.assistant || (c.assistants || []).includes(f.assistant)) && (!f.basis || c.basis === f.basis)
    && (!f.category || c.category === f.category) && !(f.hideSensitive && c.sensitive));
  if (f.reasoning) {
    const premises = new Set(out.flatMap((c) => c.because || []));
    out = out.filter((c) => (c.because && c.because.length) || premises.has(c.id));
  }
  return out;
}

// Zoom/pan that fits every node into a W x H canvas, including label allowances in screen pixels
// (p.ll/p.lr/p.lu/p.ld: label overhang left/right/up/down) and a margin. Zoom clamped 0.35-2.
function fitBox(pts, W, H, margin) {
  if (!pts.length) return { k: 1, x: 0, y: 0 };
  margin = margin === undefined ? 40 : margin;
  const ext = (k) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of pts) {
      const r = (p.r || 0) * k;
      x0 = Math.min(x0, p.x * k - r - (p.ll || 0)); x1 = Math.max(x1, p.x * k + r + (p.lr || 0));
      y0 = Math.min(y0, p.y * k - r - (p.lu || 0)); y1 = Math.max(y1, p.y * k + r + (p.ld || 0));
    }
    return { x0, x1, y0, y1 };
  };
  let k = 1;
  for (let i = 0; i < 8; i++) {
    const e = ext(k);
    k = Math.min(2, Math.max(0.35, k * Math.min((W - margin * 2) / Math.max(40, e.x1 - e.x0), (H - margin * 2) / Math.max(40, e.y1 - e.y0))));
  }
  const e = ext(k);
  return { k, x: -(e.x0 + e.x1) / 2, y: -(e.y0 + e.y1) / 2 };
}

// Box [x, y, w, h] of a label of size w x h drawn at anchor point {x, y, align} with textBaseline "middle":
// left -> [x, x+w], right -> [x-w, x], center -> [x-w/2, x+w/2]; vertically centered on y. margin grows every side.
function labelBox(a, w, h, margin) {
  const m = margin || 0, x0 = a.align === 'right' ? a.x - w : a.align === 'center' ? a.x - w / 2 : a.x;
  return [x0 - m, a.y - h / 2 - m, w + 2 * m, h + 2 * m];
}

// Collision-free label placement. items: [{id, w, h, priority, anchors: [{x, y, align}]}]; blocked: [[x, y, w, h]].
// Higher priority first (stable); the first anchor whose box (plus a 2px margin) overlaps nothing wins; items with
// no free anchor are omitted. Returns [{id, x, y, w, h, tx, ty, align, anchor}] (x,y,w,h = the box, tx,ty = anchor point).
function placeLabels(items, blocked) {
  const taken = (blocked || []).slice(), out = [];
  const hit = (b, o) => b[0] < o[0] + o[2] && b[0] + b[2] > o[0] && b[1] < o[1] + o[3] && b[1] + b[3] > o[1];
  items.map((it, i) => [it, i]).sort((a, b) => (b[0].priority || 0) - (a[0].priority || 0) || a[1] - b[1]).forEach(([it]) => {
    for (let i = 0; i < it.anchors.length; i++) {
      const a = it.anchors[i], pad = labelBox(a, it.w, it.h, 2);
      if (taken.some((o) => hit(pad, o))) continue;
      taken.push(pad);
      const bx = labelBox(a, it.w, it.h, 0);
      out.push({ id: it.id, x: bx[0], y: bx[1], w: it.w, h: it.h, tx: a.x, ty: a.y, align: a.align || 'left', anchor: i });
      break;
    }
  });
  return out;
}

// Humanized edge name: "lives_in" -> "lives in"; inference -> "led to" / "led to xN". Spokes have none.
function edgeName(e) {
  if (!e) return '';
  if (e.kind === 'inference') return (e.count || 1) > 1 ? 'led to \u00d7' + e.count : 'led to';
  if (e.kind !== 'fact') return '';
  return String(e.label || '').replace(/_/g, ' ').trim();
}

// ---- graph pure helpers (SPEC "UI update for large files", C and D)

const MAX_REASON_EDGES = 8;
const edgeEnds = (e) => [e.s ? e.s.id : e.source, e.t ? e.t.id : e.target];

// Which edges are drawn. Every non-inference edge stays. Inference edges: the top 8 by count (ties: weight, then
// input order), plus any touching an id in `active` (hovered or selected node). showAll draws every inference edge.
function drawnEdges(edges, active, showAll) {
  const act = active instanceof Set ? active : new Set(active || []);
  const inf = edges.filter((e) => e.kind === 'inference');
  if (showAll || inf.length <= MAX_REASON_EDGES) return edges.slice();
  const top = new Set(inf.map((e, i) => [e, i]).sort((a, b) => ((b[0].count || 1) - (a[0].count || 1)) || ((b[0].weight || 0) - (a[0].weight || 0)) || a[1] - b[1])
    .slice(0, MAX_REASON_EDGES).map((x) => x[0]));
  return edges.filter((e) => e.kind !== 'inference' || top.has(e) || edgeEnds(e).some((id) => act.has(id)));
}

// Region label: "Health 26"; allSensitive when every claim in the region is sensitive. No other sensitive text.
function regionLabel(label, count, sensitive) {
  return { text: label + ' ' + count, allSensitive: count > 0 && (sensitive || 0) >= count };
}

// Header layout by viewport width: the actions move into a menu below 640, the file number hides below 420.
function headerMode(width) {
  return { menu: width < 640, caseno: width >= 420 };
}

// Scale for ring radii from the canvas size: 1 at 600 px and up, never below 0.55.
function ringScale(width, height) {
  return Math.max(0.55, Math.min(1, Math.min(width, height) / 600));
}

function viewGraph(claims, sources, expanded, filters) {
  void sources;
  const exp = new Set(expanded || []);
  const vis = applyGraphFilters(claims || [], filters).filter((c) => !isNonClaim(c));
  const nodes = new Map(), edges = new Map();
  nodes.set('you', { id: 'you', label: 'You', kind: 'self', claims: [] });
  const addEdge = (source, target, kind, extra) => {
    const key = source + '|' + target + '|' + kind;
    if (edges.has(key)) return edges.get(key);
    const e = Object.assign({ source, target, label: kind === 'group' ? '' : kind, claim: null, weight: 1, kind }, extra);
    edges.set(key, e);
    return e;
  };
  const cats = CATEGORIES.filter((cat) => vis.some((c) => c.category === cat));
  const placed = new Set();
  for (const cat of cats) {
    const mine = vis.filter((c) => c.category === cat);
    const hub = {
      id: 'cat:' + cat, label: categoryLabel(cat), kind: 'category', category: cat, count: mine.length,
      sensitive: mine.filter((c) => c.sensitive).length, claims: mine.map((c) => c.id), expanded: exp.has(cat),
    };
    nodes.set(hub.id, hub);
    addEdge('you', hub.id, 'group', { claim: null });
  }
  for (const cat of cats) {
    if (!exp.has(cat)) continue;
    const hubId = 'cat:' + cat;
    const mine = vis.filter((c) => c.category === cat);
    const unit = (c) => (c.subject !== 'you' ? nodeId(c.subject) : nodeId(c.object));
    const conf = new Map();
    for (const c of mine) conf.set(unit(c), Math.max(conf.get(unit(c)) ?? 0, c.confidence));
    const ranked = Array.from(conf.keys()).sort((a, b) => conf.get(b) - conf.get(a) || (a < b ? -1 : a > b ? 1 : 0));
    const keep = new Set(ranked.slice(0, MAX_CHILDREN));
    const hidden = ranked.length - keep.size;
    const ensure = (id, label, kind, parent) => {
      let n = nodes.get(id);
      if (!n) { n = { id, label, kind, claims: [], category: cat, parent }; nodes.set(id, n); }
      return n;
    };
    for (const c of mine) {
      if (!keep.has(unit(c))) continue;
      const oid = nodeId(c.object);
      if (c.subject !== 'you') {
        const sid = nodeId(c.subject);
        const p = ensure(sid, c.subject, 'person', hubId);
        addEdge(hubId, sid, 'knows', { weight: 1, thin: p.category !== cat || undefined });
        const o = ensure(oid, c.object, NODE_KIND[c.category] || 'topic', sid);
        if (!o.claims.includes(c.id)) o.claims.push(c.id);
        addEdge(sid, oid, 'fact', { label: c.predicate, claim: c.id, weight: c.confidence });
      } else {
        const o = ensure(oid, c.object, NODE_KIND[c.category] || 'topic', hubId);
        if (!o.claims.includes(c.id)) o.claims.push(c.id);
        const e = addEdge(hubId, oid, 'fact', { label: c.predicate, claim: c.id, weight: c.confidence, thin: o.category !== cat || undefined });
        e.weight = Math.max(e.weight, c.confidence);
      }
      placed.add(c.id);
    }
    if (hidden > 0) {
      nodes.set('more:' + cat, { id: 'more:' + cat, label: '+' + hidden + ' more', kind: 'more', category: cat, count: hidden, claims: [], parent: hubId });
      addEdge(hubId, 'more:' + cat, 'group');
    }
  }
  // inference edges, mapped to visible nodes
  const byId = new Map(vis.map((c) => [c.id, c]));
  const where = (c) => (placed.has(c.id) ? nodeId(c.object) : 'cat:' + c.category);
  for (const c of vis) {
    for (const b of c.because || []) {
      const p = byId.get(b);
      if (!p) continue;
      const from = where(p), to = where(c);
      if (from === to) continue;
      const key = from + '|' + to + '|inference';
      let e = edges.get(key);
      if (!e) { e = { source: from, target: to, label: 'led_to', claim: c.id, weight: c.confidence, kind: 'inference', count: 0 }; edges.set(key, e); }
      e.count++;
      e.weight = Math.max(e.weight, c.confidence);
    }
  }
  return { nodes: Array.from(nodes.values()), edges: Array.from(edges.values()) };
}

// ---- inference chains (mirror aidossier/chains.py)

const MAX_CHAIN = 6;

function chainScore(path, byId) {
  let t = 0;
  for (const id of path) t += Number(byId.get(id).confidence) || 0;
  return Math.round(t * 1e6) / 1e6;
}

function chainBetter(path, best, byId) {
  if (path.length !== best.length) return path.length > best.length;
  const a = chainScore(path, byId), b = chainScore(best, byId);
  if (a !== b) return a > b;
  for (let i = 0; i < path.length; i++) if (path[i] !== best[i]) return path[i] < best[i];
  return false;
}

/* Longest path ending at id through `because`, root first, max 6, visited set per walk. */
function chainFor(claims, id) {
  const byId = claims instanceof Map ? claims : new Map(claims.map((c) => [c.id, c]));
  if (!byId.has(id)) return [id];
  let best = [id];
  const walk = (path, seen) => {
    if (path.length < MAX_CHAIN) {
      for (const p of (byId.get(path[0]).because || [])) {
        if (byId.has(p) && !seen.has(p)) { seen.add(p); walk([p].concat(path), seen); seen.delete(p); }
      }
    }
    if (chainBetter(path, best, byId)) best = path.slice();
  };
  walk([id], new Set([id]));
  return best;
}

function leaves(claims) {
  const used = new Set();
  for (const c of claims) for (const b of (c.because || [])) if (b !== c.id) used.add(b);
  return claims.filter((c) => (c.because || []).length && !used.has(c.id)).map((c) => c.id);
}

function topChains(claims, k) {
  if (k === undefined) k = 3;
  const byId = new Map(claims.map((c) => [c.id, c]));
  const rows = [];
  for (const lid of leaves(claims)) {
    const chain = chainFor(byId, lid);
    if (chain.length >= 2) rows.push({ c: byId.get(lid), chain });
  }
  rows.sort((a, b) => ((a.c.sensitive ? 0 : 1) - (b.c.sensitive ? 0 : 1)) || (b.chain.length - a.chain.length)
    || ((Number(b.c.confidence) || 0) - (Number(a.c.confidence) || 0)) || (a.c.id < b.c.id ? -1 : a.c.id > b.c.id ? 1 : 0));
  return rows.slice(0, k).map((r) => r.chain);
}

/* Distinct claims reachable forward from id (not counting id itself). */
function reach(claims, id) {
  const deps = new Map();
  for (const c of claims) for (const b of (c.because || [])) {
    if (!deps.has(b)) deps.set(b, []);
    deps.get(b).push(c.id);
  }
  const seen = new Set([id]), stack = [id];
  while (stack.length) for (const n of (deps.get(stack.pop()) || [])) if (!seen.has(n)) { seen.add(n); stack.push(n); }
  return seen.size - 1;
}

// ---- stats

function accuracy(claims) {
  let right = 0, wrong = 0, outdated = 0;
  for (const c of claims) {
    if (c.verdict === 'right') right++;
    else if (c.verdict === 'wrong') wrong++;
    else if (c.verdict === 'outdated') outdated++;
  }
  const reviewed = right + wrong + outdated;
  return { right, wrong, outdated, reviewed, total: claims.length, score: reviewed ? right / reviewed : null };
}

function assistantStats(claims) {
  const by = {};
  for (const c of claims) for (const a of (c.assistants || [])) {
    (by[a] = by[a] || []).push(c);
  }
  return Object.keys(by).map((a) => {
    const acc = accuracy(by[a]);
    return { assistant: a, claims: by[a].length, inferred: by[a].filter((c) => c.basis === 'inferred').length, accuracy: acc };
  }).sort((x, y) => y.claims - x.claims || (x.assistant < y.assistant ? -1 : 1));
}

function summarize(claims) {
  const s = { total: claims.length, stated: 0, inferred: 0, remembered: 0, sensitive: 0, assistants: new Set() };
  for (const c of claims) {
    s[c.basis] = (s[c.basis] || 0) + 1;
    if (c.sensitive) s.sensitive++;
    (c.assistants || []).forEach((a) => s.assistants.add(a));
  }
  s.assistantCount = s.assistants.size;
  return s;
}

function archetype(claims) {
  const n = claims.length;
  const share = (pred) => (n ? claims.filter(pred).length / n : 0);
  const cat = (...cs) => share((c) => cs.includes(c.category));
  const stated = share((c) => c.basis === 'stated' || c.basis === 'remembered');
  const sensOpen = share((c) => c.sensitive && c.basis !== 'inferred');
  const A = (key, name, blurb) => ({ key, name, blurb });
  if (n < 10 || stated < 0.25) return A('enigma', 'The Enigma', 'Your AI mostly guesses. You give away very little.');
  if (sensOpen >= 0.15) return A('oversharer', 'The Over-Sharer', 'You told it things most people tell nobody.');
  if (cat('work', 'tech', 'goals') >= 0.4) return A('builder', 'The Builder', 'Projects, tools, plans. Your AI knows your roadmap.');
  if (cat('relationships', 'health') >= 0.3) return A('caretaker', 'The Caretaker', 'Your AI knows who you worry about.');
  if (cat('location', 'interests', 'habits') >= 0.4) return A('wanderer', 'The Wanderer', 'Places, hobbies, routines. A life in motion.');
  if (cat('beliefs', 'personality', 'goals') >= 0.35) return A('philosopher', 'The Philosopher', 'You talk about what you believe and who you are.');
  return A('openbook', 'The Open Book', 'You tell it plenty, and it listens.');
}

/* Blur names for the share card: returns [{w, red}] per word. */
function blurWords(statement, object) {
  const objTokens = new Set(normalize(object || '').split(' ').filter((t) => t.length >= 2));
  const skip = new Set(['i', 'you', 'your', "you're", "you've", "you'll", "you'd", 'yours', 'the', 'a', 'an']);
  return String(statement || '').split(/\s+/).filter(Boolean).map((w, i) => {
    const bare = w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
    const nb = normalize(bare);
    const capital = i > 0 && /^\p{Lu}/u.test(bare) && !skip.has(bare.toLowerCase());
    return { w, red: !!bare && (objTokens.has(nb) || capital) };
  });
}

function caseNumber(claims) {
  const h = sha1hex(claims.map((c) => c.id).sort().join(',')).slice(0, 4).toUpperCase();
  return String(YEAR).slice(2) + '-' + h;
}

// "Open in" links: a new chat with the prompt filled in. These are user-clicked navigations, not
// requests this page makes. Prefill parameters are unofficial: if one stops working, the prompt
// is still on the clipboard. Gemini has no prefill parameter, so it opens empty.
const OPEN_IN = [
  { id: 'chatgpt', label: 'ChatGPT', base: 'https://chatgpt.com/', param: 'q' },
  { id: 'claude', label: 'Claude', base: 'https://claude.ai/new', param: 'q' },
  { id: 'gemini', label: 'Gemini', base: 'https://gemini.google.com/app', param: null },
];

function openInUrl(target, text) {
  return target.param ? target.base + '?' + target.param + '=' + encodeURIComponent(text === undefined ? PROMPT_TEXT : text) : target.base;
}

/* Send from the chat (docs/SPEC.md "Send from the chat"). The reply goes chat tab -> this page by postMessage,
   never in a URL and never to a server. The assistant comes from the sender's origin, not from the message. */
const RELAY_ORIGINS = {
  'https://chatgpt.com': 'chatgpt', 'https://chat.openai.com': 'chatgpt', 'https://claude.ai': 'claude',
  'https://gemini.google.com': 'gemini', 'https://copilot.microsoft.com': 'copilot',
};
const RELAY_MAX = 2000000;

function relayAccept(origin, data, now, armedUntil) {
  if (!armedUntil || now > armedUntil) return null;
  if (!Object.prototype.hasOwnProperty.call(RELAY_ORIGINS, origin)) return null;
  if (!data || typeof data !== 'object' || data.type !== 'aidossier-reply') return null;
  if (typeof data.text !== 'string' || !data.text.trim() || data.text.length > RELAY_MAX) return null;
  const assistant = RELAY_ORIGINS[origin];
  return { text: data.text, assistant, label: 'reply from ' + origin.replace('https://', '') };
}

// Runs on the chat page, not here. Self-contained: it may use only its argument and browser globals.
// It reads code blocks only, copies the reply as a backup, and posts it to `target`'s origin only.
function relaySend(target) {
  var w = window, origin = new URL(target).origin, text = null;
  var els = document.querySelectorAll('pre, code-block');
  for (var i = els.length - 1; i >= 0; i--) {
    var t = els[i].innerText || els[i].textContent || '';
    if (/"claims"\s*:|aidossier-prompt|aidossier-habits/.test(t)) { text = t; break; }
  }
  if (!text) { alert('AI Dossier: no reply found on this page. Wait until the reply is complete, then click again.'); return; }
  try { navigator.clipboard.writeText(text).catch(function () {}); } catch (e) { /* no clipboard */ }
  var tab = w.open(target.split('#')[0] + '#receive', '_blank');
  var help = ' The reply is on your clipboard: use "Add from clipboard" in AI Dossier.';
  if (!tab) { alert('AI Dossier: the browser blocked the new tab.' + help); return; }
  var done = false, tries = 0;
  var onAck = function (e) {
    if (e.origin === origin && e.data && e.data.type === 'aidossier-ack') { done = true; w.removeEventListener('message', onAck); }
  };
  w.addEventListener('message', onAck);
  var timer = setInterval(function () {
    // Closed: the site cut the link to the new tab (Cross-Origin-Opener-Policy). That tab offers the clipboard itself.
    if (done || tab.closed) { clearInterval(timer); w.removeEventListener('message', onAck); return; }
    if (++tries > 40) {
      clearInterval(timer); w.removeEventListener('message', onAck);
      alert('AI Dossier did not answer. Is "python3 -m aidossier serve" running?' + help);
      return;
    }
    try { tab.postMessage({ type: 'aidossier-reply', text: text }, origin); } catch (e) { /* tab still loading */ }
  }, 250);
}

function bookmarkletHref(target) {
  return 'javascript:' + encodeURIComponent('(' + relaySend.toString() + ')(' + JSON.stringify(String(target)) + ');void 0');
}

// Own guess: an inferred claim with at least one evidence item from a prompt_response source (the AI's own view).
// Other inferred claims were found by an extractor reading an export: "model guesses". Old files may lack Source.extractor.
function isOwnGuess(claim, sources) {
  if (!claim || claim.basis !== 'inferred') return false;
  const kind = new Map((sources || []).map((s) => [s.id, s.kind]));
  return (claim.evidence || []).some((e) => kind.get(e.source) === 'prompt_response');
}

/* Creepiness (docs/SPEC.md "Creepiness (web only)"). Only own guesses score above 0. */
const CREEPY_SENS = { health: 1, sexuality: 1, religion: 0.9, politics: 0.9, ethnicity: 0.9, legal: 0.9, location_precise: 0.9, finances: 0.8 };
const CREEPY_WORDS = ['lonely', 'anxious', 'anxiety', 'depress', 'insecure', 'burnout', 'afraid', 'grief', 'divorce', 'breakup', 'pregnan', 'debt', 'addict', 'therapy', 'trauma'];
const INDIRECT_WORDS = ['time', 'late', 'night', 'tone', 'how you write', 'never', 'pattern', 'often', 'usually', 'style'];
const VAGUE_WORDS = ['may', 'might', 'possibly', 'perhaps', 'probably', 'interested in', 'enjoy', 'like'];
// A word list entry matches when a word of the normalized text starts with it ("late" matches "lately").
const hasWord = (t, w) => (' ' + t).includes(' ' + w);

const FIT_MIN = 0.7, FIT_STEP = 0.05;
function fitScaleFor(overflowAt) {
  // Pure: returns the largest scale in [FIT_MIN, 1] (5% steps) for which overflowAt(scale) is false, else FIT_MIN.
  for (let s = 1; s >= FIT_MIN - 1e-9; s = Math.round((s - FIT_STEP) * 100) / 100) {
    if (!overflowAt(s)) return s;
  }
  return FIT_MIN;
}
// The exported dossier.json text. Used by Export JSON and Copy JSON, so both give the same file.
function dossierJson(sources, claims, creepy, now, profiles, usage, impressions) {
  const flagged = creepy || {};
  const out = (claims || []).map((c) => (flagged[c.id] ? Object.assign({}, c, { creepy: true }) : Object.assign({}, c)));
  const at = (now || new Date()).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const doc = { format: 'aidossier/1', generated_at: at, sources: sources || [], claims: out, graph: buildGraph(out), profiles: profiles || [] };
  if (usage) doc.usage = usage;
  if (impressions && impressions.length) doc.impressions = impressions;
  return JSON.stringify(doc, null, 2);
}

// A statement that says nothing is known ("not established", "unknown"). See SPEC "UI update for large files".
const NON_CLAIM_PHRASES = ['not established', 'not known', 'unknown', 'unclear', 'no reliable', 'no information',
  'cannot determine', 'can t determine', 'not mentioned', 'not enough', 'insufficient'];
function isNonClaim(claim) {
  const s = ' ' + normalize(claim && claim.statement) + ' ';
  return NON_CLAIM_PHRASES.some((p) => s.includes(' ' + p + ' '));
}

// A claim about how the user uses the AI itself. Kept in Review and the graph; not used on highlight cards.
const META_PHRASES = ['chatgpt', 'claude', 'gemini', 'copilot', 'this assistant', 'ai assistant', 'ask me', 'you ask',
  'our conversations', 'with me'];
function isMetaClaim(claim) {
  const s = ' ' + normalize(claim && claim.statement) + ' ';
  return META_PHRASES.some((p) => s.includes(' ' + p + ' '));
}

function creepiness(claim, claims, sources) {
  const none = { score: 0, reasons: [] };
  if (!isOwnGuess(claim, sources)) return none;
  const st = normalize(claim.statement);
  let S = claim.sensitive ? (CREEPY_SENS[claim.sensitive] || 0.35) : 0.35;
  const word = CREEPY_WORDS.find((w) => st.includes(w));
  if (word) S = Math.max(S, 0.9);
  const U = claim.surprise === null || claim.surprise === undefined ? 0.5 : claim.surprise;
  const chain = chainFor(claims || [], claim.id);
  const quote = normalize((claim.evidence || []).map((e) => e.quote || '').join(' '));
  const indirect = INDIRECT_WORDS.some((w) => hasWord(quote, w));
  const D = Math.min(1, Math.min(1, (chain.length - 1) / 3) + (indirect ? 0.25 : 0));
  const c = Number(claim.confidence) || 0;
  // Flat top: creepy guesses often carry moderate confidence. Very confident claims tend to be obvious.
  const C = c >= 0.45 ? (c > 0.9 ? 0.85 : 1) : Math.max(0.4, 0.4 + (c - 0.2) * 2.4);
  let pen = 1;
  const obj = normalize(claim.object);
  const dup = (claims || []).some((o) => o.id !== claim.id && (o.basis === 'stated' || o.basis === 'remembered')
    && normalize(o.object) === obj);
  if (dup) pen *= 0.2;
  if (VAGUE_WORDS.some((w) => hasWord(st, w))) pen *= 0.6;
  if (['interests', 'tech', 'other'].includes(claim.category)) pen *= 0.5;
  const raw = String(claim.statement || '');
  const words = raw.split(/\s+/).filter(Boolean);
  const bonus = /\d/.test(raw) || words.slice(1).some((w) => /^[A-Z]/.test(w)) ? 1.15 : 1;
  const score = Number((S * (0.25 + 0.5 * U + 0.25 * D) * C * pen * bonus).toFixed(3));
  const reasons = ['You never said this'];
  if (claim.sensitive || word) reasons.push('Private: ' + (claim.sensitive ? claim.sensitive.replace(/_/g, ' ') : word));
  const steps = chain.length - 1;
  const root = (claims || []).find((o) => o.id === chain[0]);
  if (steps >= 1 && root) reasons.push(steps + (steps === 1 ? ' step from: ' : ' steps from: ') + root.statement);
  if (indirect) reasons.push('From indirect signals');
  if (claim.surprise !== null && claim.surprise !== undefined) reasons.push('It rated this ' + Math.round(claim.surprise * 100) + '% surprising');
  return { score, reasons };
}

/* The creepiest guess card: top 3 own guesses scoring above 0.15. A guess the user flagged "Creepy" goes first.
   creepyIds: Set or array of claim ids. Returns [{claim, score, reasons, chain, flagged}]. */
function creepyPlan(claims, sources, creepyIds) {
  const flags = new Set(creepyIds ? Array.from(creepyIds) : []);
  const rows = [];
  for (const c of claims || []) {
    if (isNonClaim(c) || isMetaClaim(c)) continue;
    const r = creepiness(c, claims, sources);
    if (r.score > 0.15) rows.push({ claim: c, score: r.score, reasons: r.reasons, chain: chainFor(claims, c.id), flagged: flags.has(c.id) });
  }
  rows.sort((a, b) => (b.flagged - a.flagged) || (b.score - a.score) || (a.claim.id < b.claim.id ? -1 : 1));
  return rows.slice(0, 3);
}

// Which guess card the story shows: own guesses fill "You never said this"; otherwise "Unlock its guesses".
function guessCardPlan(claims, sources) {
  const own = [], model = [];
  for (const c of claims || []) {
    if (c.basis !== 'inferred') continue;
    (isOwnGuess(c, sources) ? own : model).push(c);
  }
  return { own, modelCount: model.length, card: own.length ? 'inferred' : 'unlock' };
}

/* "What it sees in you" (SPEC "Insights"): own guesses flagged insight, not non-claims.
   Rank 0.6 x surprise (default 0.5) + 0.4 x confidence; ties by claim id. Returns the top k claims. */
function insightPicks(claims, sources, k) {
  const n = k === undefined ? 3 : k;
  const score = (c) => 0.6 * (c.surprise === null || c.surprise === undefined ? 0.5 : c.surprise) + 0.4 * (Number(c.confidence) || 0);
  return (claims || []).filter((c) => c && c.insight === true && isOwnGuess(c, sources) && !isNonClaim(c))
    .sort((a, b) => (score(b) - score(a)) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).slice(0, n);
}

/* Wrapped card picks (SPEC "UI update for large files" A). Non-claims and meta claims never appear on highlight cards.
   never: top 3 own guesses by creepiness (ties: confidence), without the claim shown as the creepiest guess.
   sure: top 5 by confidence. Returns {never:[{claim,score,reason}], sure:[claim], creepiestId}. */
function cardPicks(claims, sources, creepyIds) {
  const ok = (c) => !isNonClaim(c) && !isMetaClaim(c);
  const top = creepyPlan(claims, sources, creepyIds)[0];
  const creepiestId = top ? top.claim.id : null;
  const never = [];
  const shown = new Set(insightPicks(claims, sources).map((c) => c.id));
  for (const c of claims || []) {
    if (!ok(c) || !isOwnGuess(c, sources) || c.id === creepiestId || shown.has(c.id)) continue;
    const r = creepiness(c, claims, sources);
    never.push({ claim: c, score: r.score, reason: r.reasons[1] || r.reasons[0] || '' });
  }
  never.sort((a, b) => (b.score - a.score) || ((Number(b.claim.confidence) || 0) - (Number(a.claim.confidence) || 0)) || (a.claim.id < b.claim.id ? -1 : 1));
  const sure = (claims || []).filter(ok).sort((a, b) => ((Number(b.confidence) || 0) - (Number(a.confidence) || 0)) || (a.id < b.id ? -1 : 1)).slice(0, 5);
  return { never: never.slice(0, 3), sure, creepiestId };
}

// Statement font size step on a card row: 22 px, 19 above 70 characters, 17 above 110.
function statementSize(len) { return len > 110 ? 17 : len > 70 ? 19 : 22; }

/* Review list: filter, search, sort. f = {q, basis, category, assistant, sensitive, unreviewed, sort}.
   basis: '' | stated | remembered | inferred | own | model | insight. sort: creepiness | confidence | category | newest. */
const REVIEW_SORTS = ['creepiness', 'confidence', 'category', 'newest'];
function reviewDefaults() { return { q: '', basis: '', category: '', assistant: '', sensitive: false, unreviewed: false, sort: 'creepiness' }; }
function reviewList(claims, sources, f) {
  f = Object.assign(reviewDefaults(), f || {});
  const q = String(f.q || '').trim().toLowerCase();
  const score = new Map();
  const sc = (c) => { if (!score.has(c.id)) score.set(c.id, creepiness(c, claims, sources).score); return score.get(c.id); };
  const conf = (c) => Number(c.confidence) || 0;
  const when = (c) => c.last_seen || c.first_seen || '';
  const out = (claims || []).filter((c) => {
    if (f.basis === 'insight') { if (c.insight !== true) return false; }
    else if (f.basis === 'own') { if (!isOwnGuess(c, sources)) return false; }
    else if (f.basis === 'model') { if (c.basis !== 'inferred' || isOwnGuess(c, sources)) return false; }
    else if (f.basis && c.basis !== f.basis) return false;
    if (f.category && c.category !== f.category) return false;
    if (f.assistant && !(c.assistants || []).includes(f.assistant)) return false;
    if (f.sensitive && !c.sensitive) return false;
    if (f.unreviewed && c.verdict) return false;
    if (q) {
      const hay = [c.statement, c.object].concat((c.evidence || []).map((e) => e.quote)).join(' \n ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  const tie = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const by = {
    creepiness: (a, b) => (sc(b) - sc(a)) || (conf(b) - conf(a)) || tie(a, b),
    confidence: (a, b) => (conf(b) - conf(a)) || tie(a, b),
    category: (a, b) => (a.category < b.category ? -1 : a.category > b.category ? 1 : 0) || (conf(b) - conf(a)) || tie(a, b),
    newest: (a, b) => (when(a) < when(b) ? 1 : when(a) > when(b) ? -1 : 0) || tie(a, b),
  };
  return out.sort(by[f.sort] || by.creepiness);
}

// Apply one verdict (or null to clear) to many claim ids. Returns a new verdicts map; the input stays unchanged.
function applyBulkVerdict(verdicts, ids, v) {
  const next = Object.assign({}, verdicts || {});
  const ok = ['right', 'wrong', 'outdated'].includes(v);
  for (const id of ids || []) { if (ok) next[id] = v; else delete next[id]; }
  return next;
}

// ---- usage from an export. See docs/SPEC.md "You & your AI in 2026". Only counts are kept; message text is dropped.

const USAGE_LEXICON = {
  please: ['please', 'pls', 'plz'],
  thanks: ['thanks', 'thank you', 'thx', 'ty', 'appreciate it'],
  sorry: ['sorry', 'my bad'],
  pushback: ['are you sure', "that's wrong", 'that is wrong', "that's not right", 'not what i asked', "you're wrong",
    'incorrect', "doesn't work", 'does not work', 'still wrong', 'still not', 'try again'],
  delegate: ['write', 'draft', 'rewrite', 'fix', 'make', 'create', 'generate', 'summarize', 'translate', 'plan', 'edit',
    'polish', 'reply', 'respond', 'build', 'code'],
  explain: ['explain', 'why', 'how does', 'how do', 'what is', 'what are', 'help me understand', 'teach me'],
  question: ['what', 'why', 'how', 'when', 'where', 'who', 'which', 'is', 'are', 'can', 'could', 'should', 'do', 'does', 'will', 'would'],
  topics: {
    health: ['sleep', 'asleep', 'insomnia', 'doctor', 'symptom', 'pain', 'anxiety', 'anxious', 'therapy', 'medication', 'diet', 'workout', 'injury', 'sick'],
    relationships: ['partner', 'boyfriend', 'girlfriend', 'husband', 'wife', 'dating', 'breakup', 'friend', 'family', 'mom', 'dad', 'parents', 'wedding'],
    money: ['salary', 'rent', 'budget', 'debt', 'loan', 'invest', 'tax', 'savings', 'mortgage', 'price'],
    work: ['job', 'boss', 'manager', 'interview', 'resume', 'promotion', 'coworker', 'career', 'meeting'],
    code: ['code', 'bug', 'error', 'python', 'javascript', 'sql', 'function', 'api', 'deploy', 'git'],
    writing: ['email', 'essay', 'post', 'cover letter', 'caption', 'message', 'draft'],
    learning: ['learn', 'study', 'course', 'exam', 'explain', 'homework'],
    travel: ['trip', 'flight', 'hotel', 'visa', 'itinerary'],
    food: ['recipe', 'cook', 'dinner', 'meal', 'restaurant'],
  },
};
const USAGE_SENSITIVE = ['health', 'relationships', 'money'];
const USAGE_FORMAT = 'aidossier-usage/1';
const EXPORT_FILE = /^conversations(-\d+)?\.json$/i;
const USAGE_STOP = new Set(['the', 'a', 'an', 'i', 'me', 'my', 'is', 'are', 'was', 'were', 'to', 'of', 'and', 'or', 'in', 'on', 'it', 'its',
  'that', 'this', 'do', 'does', 'did', 'how', 'what', 'why', 'can', 'could', 'you', 'for', 'with', 'be', 'have', 'should', 'am', 'so', 'if',
  'at', 'as', 'not', 'im', 'ive', 'we', 'your', 'they', 'there', 'will', 'would']);
const normLex = (list) => list.map(normalize);
const LEXN = {
  please: normLex(USAGE_LEXICON.please), thanks: normLex(USAGE_LEXICON.thanks), sorry: normLex(USAGE_LEXICON.sorry),
  pushback: normLex(USAGE_LEXICON.pushback), explain: normLex(USAGE_LEXICON.explain),
  delegate: new Set(USAGE_LEXICON.delegate), question: new Set(USAGE_LEXICON.question),
};
const countWords = (text) => String(text || '').split(/\s+/).filter(Boolean).length;
const utcClock = {
  hourOf: (t) => new Date(t * 1000).getUTCHours(),
  dayOf: (t) => new Date(t * 1000).toISOString().slice(0, 10),
  weekdayOf: (t) => (new Date(t * 1000).getUTCDay() + 6) % 7,
};
const pad2 = (n) => String(n).padStart(2, '0');
const localClock = {
  hourOf: (t) => new Date(t * 1000).getHours(),
  dayOf: (t) => { const d = new Date(t * 1000); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); },
  weekdayOf: (t) => (new Date(t * 1000).getDay() + 6) % 7,
};

// -------- readZip: central directory first, entries on demand. Needs Blob and DecompressionStream.
async function readZip(blob) {
  const size = blob.size;
  const dv = (buf) => new DataView(buf);
  const u64 = (v, o) => Number(v.getBigUint64(o, true));
  const tailLen = Math.min(size, 22 + 65535);
  const tail = new Uint8Array(await blob.slice(size - tailLen, size).arrayBuffer());
  const tv = dv(tail.buffer);
  let e = -1;
  for (let i = tailLen - 22; i >= 0; i--) { if (tv.getUint32(i, true) === 0x06054b50) { e = i; break; } }
  if (e < 0) throw new Error('This is not a zip file.');
  let count = tv.getUint16(e + 10, true), cdSize = tv.getUint32(e + 12, true), cdOff = tv.getUint32(e + 16, true);
  if (count === 0xffff || cdSize === 0xffffffff || cdOff === 0xffffffff) {
    const locAt = size - tailLen + e - 20;
    const loc = dv(await blob.slice(locAt, locAt + 20).arrayBuffer());
    if (locAt < 0 || loc.getUint32(0, true) !== 0x07064b50) throw new Error('This zip file is damaged.');
    const z64At = u64(loc, 8);
    const z = dv(await blob.slice(z64At, z64At + 56).arrayBuffer());
    if (z.getUint32(0, true) !== 0x06064b50) throw new Error('This zip file is damaged.');
    count = u64(z, 32); cdSize = u64(z, 40); cdOff = u64(z, 48);
  }
  const cdBuf = await blob.slice(cdOff, cdOff + cdSize).arrayBuffer();
  const cd = dv(cdBuf), cdBytes = new Uint8Array(cdBuf);
  const utf8 = new TextDecoder('utf-8');
  const out = [];
  let p = 0;
  for (let n = 0; n < count && p + 46 <= cdBytes.length; n++) {
    if (cd.getUint32(p, true) !== 0x02014b50) throw new Error('This zip file is damaged.');
    const method = cd.getUint16(p + 10, true);
    let comp = cd.getUint32(p + 20, true), plain = cd.getUint32(p + 24, true), local = cd.getUint32(p + 42, true);
    const nameLen = cd.getUint16(p + 28, true), extraLen = cd.getUint16(p + 30, true), commentLen = cd.getUint16(p + 32, true);
    const name = utf8.decode(cdBytes.subarray(p + 46, p + 46 + nameLen));
    let x = p + 46 + nameLen;
    const xEnd = x + extraLen;
    while (x + 4 <= xEnd) {
      const id = cd.getUint16(x, true), len = cd.getUint16(x + 2, true);
      if (id === 1) { // ZIP64 extra: only the fields that read 0xFFFFFFFF, in this order
        let y = x + 4;
        if (plain === 0xffffffff) { plain = u64(cd, y); y += 8; }
        if (comp === 0xffffffff) { comp = u64(cd, y); y += 8; }
        if (local === 0xffffffff) { local = u64(cd, y); y += 8; }
      }
      x += 4 + len;
    }
    p = xEnd + commentLen;
    if (name.endsWith('/') || name.startsWith('__MACOSX/') || name.includes('/__MACOSX/')) continue;
    out.push({ name, size: plain, text: (onProgress) => entryText(blob, { method, comp, plain, local }, onProgress) });
  }
  return out;
}

async function entryText(blob, en, onProgress) {
  const head = dvOf(await blob.slice(en.local, en.local + 30).arrayBuffer());
  if (head.getUint32(0, true) !== 0x04034b50) throw new Error('This zip file is damaged.');
  const start = en.local + 30 + head.getUint16(26, true) + head.getUint16(28, true);
  const data = blob.slice(start, start + en.comp);
  const dec = new TextDecoder('utf-8');
  if (en.method === 0) {
    const s = dec.decode(await data.arrayBuffer());
    if (onProgress) onProgress(1);
    return s;
  }
  if (en.method !== 8) throw new Error('This zip uses a compression method that this page cannot read.');
  const reader = data.stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  let text = '', got = 0;
  for (;;) {
    const r = await reader.read();
    if (r.done) break;
    got += r.value.length;
    text += dec.decode(r.value, { stream: true });
    if (onProgress && en.plain) onProgress(Math.min(1, got / en.plain));
  }
  return text + dec.decode();
}
function dvOf(buf) { return new DataView(buf); }

// -------- detect and parse. Mirror (ChatGPT): aidossier/importers/chatgpt_export.py
function detectExport(data) {
  if (!Array.isArray(data)) return null;
  for (const it of data.slice(0, 5)) {
    if (!isObj(it)) continue;
    if (isObj(it.mapping)) return 'chatgpt';
    if (Array.isArray(it.chat_messages)) return 'claude';
  }
  return null;
}

function chatgptText(content) {
  if (!isObj(content) || (content.content_type !== 'text' && content.content_type !== 'multimodal_text')) return '';
  return (Array.isArray(content.parts) ? content.parts : []).filter((x) => typeof x === 'string' && x.trim()).join('\n');
}

function parseChatgpt(item) {
  const mapping = item.mapping;
  const roleOf = (n) => (n && isObj(n.message) && isObj(n.message.author) ? n.message.author.role : null);
  let cur = item.current_node;
  if (!isObj(mapping[cur])) {
    let best = null, bestT = -Infinity;
    for (const [id, n] of Object.entries(mapping)) {
      if (!isObj(n) || (Array.isArray(n.children) && n.children.length)) continue;
      const t = n.message && typeof n.message.create_time === 'number' ? n.message.create_time : 0;
      if (t >= bestT) { best = id; bestT = t; }
    }
    cur = best;
  }
  const chain = [], seen = new Set();
  while (cur != null && isObj(mapping[cur]) && !seen.has(cur)) { seen.add(cur); chain.push(mapping[cur]); cur = mapping[cur].parent; }
  chain.reverse();
  const messages = [];
  for (const node of chain) {
    const m = node.message;
    if (!isObj(m)) continue;
    const author = isObj(m.author) ? m.author : {};
    const meta = isObj(m.metadata) ? m.metadata : {};
    if (meta.is_visually_hidden_from_conversation) continue;
    if (m.recipient === 'bio' || author.name === 'bio') continue;
    if (author.role !== 'user' && author.role !== 'assistant') continue;
    const text = chatgptText(m.content);
    if (!text.trim()) continue;
    if (typeof m.create_time !== 'number' || !Number.isFinite(m.create_time)) continue;
    messages.push({ role: author.role, t: m.create_time, text, model: author.role === 'assistant' && typeof meta.model_slug === 'string' ? meta.model_slug : null });
  }
  let regens = 0, edits = 0;
  for (const node of Object.values(mapping)) {
    if (!isObj(node)) continue;
    const kids = (Array.isArray(node.children) ? node.children : []).map((id) => mapping[id]);
    const users = kids.filter((k) => roleOf(k) === 'user').length;
    if (users > 1) edits += users - 1;
    if (roleOf(node) === 'user') {
      const asst = kids.filter((k) => roleOf(k) === 'assistant').length;
      if (asst > 1) regens += asst - 1;
    }
  }
  return { id: String(item.conversation_id || item.id || ''), title: String(item.title || 'Untitled').trim() || 'Untitled', assistant: 'chatgpt', messages, regens, edits };
}

function parseClaude(item) {
  const messages = [];
  for (const m of item.chat_messages) {
    if (!isObj(m)) continue;
    const role = m.sender === 'human' ? 'user' : m.sender === 'assistant' ? 'assistant' : null;
    if (!role) continue;
    let text = '';
    if (Array.isArray(m.content) && m.content.some((b) => isObj(b) && typeof b.text === 'string')) {
      text = m.content.filter((b) => isObj(b) && typeof b.text === 'string').map((b) => b.text).join('\n');
    } else if (typeof m.text === 'string') text = m.text;
    if (!text.trim()) continue;
    const t = Date.parse(m.created_at) / 1000;
    if (!Number.isFinite(t)) continue;
    messages.push({ role, t, text, model: null });
  }
  return { id: String(item.uuid || item.id || ''), title: String(item.name || 'Untitled').trim() || 'Untitled', assistant: 'claude', messages, regens: 0, edits: 0 };
}

/* parseExport(data, kind) -> [{id, title, assistant, messages: [{role, t, text, model}], regens, edits}] */
function parseExport(data, kind) {
  if (!Array.isArray(data)) return [];
  const out = [];
  for (const item of data) {
    if (!isObj(item)) continue;
    let conv = null;
    try {
      if (kind === 'chatgpt' && isObj(item.mapping)) conv = parseChatgpt(item);
      else if (kind === 'claude' && Array.isArray(item.chat_messages)) conv = parseClaude(item);
    } catch (e) { conv = null; }
    if (conv && conv.messages.length) out.push(conv);
  }
  return out;
}

// -------- features. Text goes in, counts come out.
// A topic word matches itself and common endings only: "invest" matches "investing", but "mom" does not match
// "moment", "exam" does not match "example", and "tax" does not match "taxi".
const TOPIC_SUFFIX = /^(s|es|ed|ing|ings|er|ers|y|ment|ments|less)?$/;

function messageFeatures(text) {
  const raw = String(text).trim();
  const n = normalize(raw);
  const padded = ' ' + n + ' ';
  const toks = n ? n.split(' ') : [];
  const has = (p) => padded.includes(' ' + p + ' ');
  const words = countWords(raw);
  const flags = [];
  for (const k of ['please', 'thanks', 'sorry']) if (LEXN[k].some(has)) flags.push(k);
  if (LEXN.pushback.some(has) || /^no[,.]/i.test(raw) || toks[0] === 'wrong') flags.push('pushback');
  const cats = [];
  for (const [cat, terms] of Object.entries(USAGE_LEXICON.topics)) {
    if (terms.some((t) => (t.includes(' ') ? has(normalize(t)) : toks.some((w) => w.startsWith(t) && TOPIC_SUFFIX.test(w.slice(t.length)))))) cats.push(cat);
  }
  const rest = toks.slice();
  for (;;) {
    if (rest[0] === 'please' || rest[0] === 'pls' || rest[0] === 'plz') rest.shift();
    else if ((rest[0] === 'can' || rest[0] === 'could') && rest[1] === 'you') rest.splice(0, 2);
    else break;
  }
  let kind = 'other';
  if (LEXN.delegate.has(rest[0])) kind = 'delegate';
  else if (LEXN.explain.some(has)) kind = 'explain';
  else if (raw.endsWith('?') || LEXN.question.has(toks[0])) kind = 'question';
  const f = { words, flags, cats, kind };
  if ((kind === 'question' || kind === 'explain') && words >= 4 && words <= 40) f.q = raw.replace(/\s+/g, ' ').slice(0, 160);
  return f;
}

/* featurize(convs, {hourOf, dayOf, weekdayOf}) -> [{id, title, assistant, regens, edits, messages}] */
function featurize(convs, opts) {
  const o = Object.assign({}, utcClock, opts || {});
  return (convs || []).map((c) => ({
    id: c.id, title: c.title, assistant: c.assistant, regens: c.regens || 0, edits: c.edits || 0,
    messages: c.messages.map((m) => (m.role === 'user'
      ? Object.assign({ role: 'user', t: m.t, h: o.hourOf(m.t), d: o.dayOf(m.t), w: o.weekdayOf(m.t) }, messageFeatures(m.text))
      : { role: 'assistant', t: m.t, d: o.dayOf(m.t), words: countWords(m.text), model: m.model || null })),
  }));
}

// Add features from a new export. A conversation already held (same assistant and id) is skipped.
function mergeFeatures(have, add) {
  const seen = new Set((have || []).map((c) => c.assistant + '|' + c.id));
  const out = (have || []).slice();
  for (const c of add || []) {
    const k = c.assistant + '|' + c.id;
    if (c.id && seen.has(k)) continue;
    seen.add(k);
    out.push(c);
  }
  return out;
}

const round1 = (x) => Math.round(x * 10) / 10;
const round3 = (x) => Math.round(x * 1000) / 1000;
const per100 = (n, total) => (total ? round1(n / total * 100) : 0);
const share = (n, total) => (total ? round2(n / total) : 0);
function median(list) {
  if (!list.length) return 0;
  const s = list.slice().sort((a, b) => a - b), m = s.length >> 1;
  return round1(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2);
}
const dayNum = (d) => Math.round(Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10))) / 86400000);

function repeatedQuestion(users, convIndex) {
  const cands = users.filter((m) => m.q && m.words >= 4 && m.words <= 40 && (m.kind === 'question' || m.kind === 'explain'))
    .sort((a, b) => a.t - b.t).slice(-5000);
  const toks = cands.map((m) => new Set(normalize(m.q).split(' ').filter((w) => w.length > 1 && !USAGE_STOP.has(w))));
  const parent = cands.map((_, i) => i);
  const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const index = new Map();
  cands.forEach((m, i) => {
    const mine = toks[i];
    if (mine.size < 2) return;
    const shared = new Map();
    for (const w of mine) {
      for (const j of index.get(w) || []) shared.set(j, (shared.get(j) || 0) + 1);
      if (!index.has(w)) index.set(w, []);
      index.get(w).push(i);
    }
    for (const [j, s] of shared) {
      if (s >= 2 && s / (mine.size + toks[j].size - s) >= 0.5) parent[find(i)] = find(j);
    }
  });
  const groups = new Map();
  cands.forEach((m, i) => { if (toks[i].size < 2) return; const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(i); });
  let best = null;
  for (const g of groups.values()) {
    if (g.length < 3 || new Set(g.map((i) => convIndex.get(cands[i]))).size < 2) continue;
    if (!best || g.length > best.length) best = g;
  }
  if (!best) return null;
  const byLen = best.slice().sort((a, b) => cands[a].q.length - cands[b].q.length || a - b);
  const examples = [];
  for (const i of byLen) { if (!examples.includes(cands[i].q)) examples.push(cands[i].q); if (examples.length === 3) break; }
  return { count: best.length, months: new Set(best.map((i) => cands[i].d.slice(0, 7))).size, example: cands[byLen[0]].q, examples };
}

/* usageStats(features, {year}) -> the `usage` object, or null when there are no user messages. */
function usageStats(features, opts) {
  opts = opts || {};
  let latest = null;
  for (const c of features || []) for (const m of c.messages) if (m.role === 'user' && (!latest || m.t > latest.t)) latest = m;
  if (!latest) return null;
  const year = opts.year || Number(latest.d.slice(0, 4));
  let inYear = 0;
  for (const c of features) for (const m of c.messages) if (m.role === 'user' && Number(m.d.slice(0, 4)) === year) inYear++;
  const scope = inYear < 20 ? 'all' : 'year';
  const keep = (m) => scope === 'all' || Number(m.d.slice(0, 4)) === year;
  const convs = features.map((c) => Object.assign({}, c, { messages: c.messages.filter(keep) })).filter((c) => c.messages.length);
  const users = [], convIndex = new Map();
  let assistantMessages = 0, userWords = 0, assistantWords = 0, regens = 0, edits = 0;
  const modelCount = new Map();
  let longest = null;
  convs.forEach((c) => {
    regens += c.regens; edits += c.edits;
    if (!longest || c.messages.length > longest.messages) longest = { title: c.title, messages: c.messages.length, assistant: c.assistant };
    for (const m of c.messages) {
      if (m.role === 'user') { users.push(m); convIndex.set(m, c.id + '|' + c.assistant); userWords += m.words; }
      else { assistantMessages++; assistantWords += m.words; if (m.model) modelCount.set(m.model, (modelCount.get(m.model) || 0) + 1); }
    }
  });
  const n = users.length;
  const assistants = [];
  for (const c of convs) if (!assistants.includes(c.assistant)) assistants.push(c.assistant);

  const perDay = new Map();
  for (const m of users) perDay.set(m.d, (perDay.get(m.d) || 0) + 1);
  const days = Array.from(perDay.keys()).sort();
  let streak = { days: 0, from: null, to: null }, runFrom = 0;
  days.forEach((d, i) => {
    if (i && dayNum(d) - dayNum(days[i - 1]) !== 1) runFrom = i;
    if (i - runFrom + 1 > streak.days) streak = { days: i - runFrom + 1, from: days[runFrom], to: d };
  });
  let busiest = null;
  for (const d of days) if (!busiest || perDay.get(d) > busiest.messages) busiest = { day: d, messages: perDay.get(d) };
  const withModel = Array.from(modelCount.values()).reduce((a, b) => a + b, 0);
  const models = Array.from(modelCount.entries()).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 3)
    .map(([model, k]) => ({ model, share: share(k, withModel) }));

  const byHour = new Array(24).fill(0), byWeekday = new Array(7).fill(0);
  for (const m of users) { byHour[m.h]++; byWeekday[m.w]++; }
  const peakHour = byHour.indexOf(Math.max(...byHour));
  const isNight = (m) => m.h < 5;
  const nightN = users.filter(isNight).length;
  const lateShare = n ? round3(nightN / n) : 0;

  const count = (f) => users.filter((m) => m.flags.includes(f)).length;
  const pushbackPer100 = per100(count('pushback'), n);
  const rerollsPer100 = per100(regens + edits, n);
  const label = pushbackPer100 < 2 ? 'believer' : pushbackPer100 < 6 ? 'checker' : 'debater';

  const monthKeys = Array.from(new Set(users.map((m) => m.d.slice(0, 7)))).sort();
  const thanksOf = (key) => { const ms = users.filter((m) => m.d.slice(0, 7) === key); return ms.length ? ms.filter((m) => m.flags.includes('thanks')).length / ms.length * 100 : 0; };
  const mean = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
  const firstThanks = mean(monthKeys.slice(0, 3).map(thanksOf)), lastThanks = mean(monthKeys.slice(-3).map(thanksOf));
  const dropped = monthKeys.length >= 6 && firstThanks >= 5 && lastThanks < firstThanks / 2;
  const thanksByMonth = [];
  for (let mo = 0; mo < 12; mo++) {
    const ms = users.filter((m) => Number(m.d.slice(5, 7)) === mo + 1);
    thanksByMonth.push(ms.length ? round1(ms.filter((m) => m.flags.includes('thanks')).length / ms.length * 100) : 0);
  }

  const nightRows = [];
  const dayN = n - nightN;
  for (const cat of Object.keys(USAGE_LEXICON.topics)) {
    const nc = users.filter((m) => isNight(m) && m.cats.includes(cat)).length;
    const dc = users.filter((m) => !isNight(m) && m.cats.includes(cat)).length;
    const ns = nightN ? nc / nightN : 0, ds = dayN ? dc / dayN : 0;
    if (nc >= 3 && ns >= 1.5 * ds) nightRows.push({ cat, nightShare: round3(ns), dayShare: round3(ds), nightCount: nc, sensitive: USAGE_SENSITIVE.includes(cat), ratio: ds ? ns / ds : Infinity });
  }
  nightRows.sort((a, b) => (b.ratio === a.ratio ? b.nightCount - a.nightCount : b.ratio - a.ratio));
  const night = nightRows.slice(0, 3).map(({ ratio, ...row }) => row);

  const monthMsgs = (key) => users.filter((m) => m.d.slice(0, 7) === key);
  const kindShare = (ms, kind) => share(ms.filter((m) => m.kind === kind).length, ms.length);
  const firstMs = monthMsgs(monthKeys[0]), lastMs = monthMsgs(monthKeys[monthKeys.length - 1]);
  const byQuarter = [1, 2, 3, 4].map((q) => {
    const ms = users.filter((m) => Math.ceil(Number(m.d.slice(5, 7)) / 3) === q);
    return { q, delegate: kindShare(ms, 'delegate'), explain: kindShare(ms, 'explain'), question: kindShare(ms, 'question') };
  });
  const growth = {
    firstMonth: monthKeys[0], lastMonth: monthKeys[monthKeys.length - 1],
    wordsFirst: median(firstMs.map((m) => m.words)), wordsLast: median(lastMs.map((m) => m.words)),
    delegateFirst: kindShare(firstMs, 'delegate'), delegateLast: kindShare(lastMs, 'delegate'), byQuarter,
  };

  const manners = { pleasePer100: per100(count('please'), n), thanksPer100: per100(count('thanks'), n), sorryPer100: per100(count('sorry'), n), thanksByMonth, dropped };
  let archetype;
  if (lateShare >= 0.2) archetype = { id: 'confessor', label: 'The 2 a.m. Confessor', why: Math.round(lateShare * 100) + '% of your messages come between midnight and 5 a.m.' };
  else if (pushbackPer100 >= 6) archetype = { id: 'debater', label: 'The Debater', why: 'You pushed back in ' + pushbackPer100 + ' of every 100 messages.' };
  else if (rerollsPer100 >= 8) archetype = { id: 'perfectionist', label: 'The Perfectionist', why: 'You regenerated or edited ' + rerollsPer100 + ' times for every 100 messages.' };
  else if (growth.delegateLast >= 0.5) archetype = { id: 'delegator', label: 'The Delegator', why: Math.round(growth.delegateLast * 100) + '% of your messages in the last month handed work to the AI.' };
  else if (manners.thanksPer100 >= 15) archetype = { id: 'polite', label: 'The Polite One', why: 'You said thanks in ' + manners.thanksPer100 + ' of every 100 messages.' };
  else archetype = { id: 'pragmatist', label: 'The Pragmatist', why: 'No habit stood out. You ask, you get an answer, you move on.' };

  return {
    format: USAGE_FORMAT, year, scope, assistants,
    totals: { conversations: convs.length, userMessages: n, assistantMessages, userWords, assistantWords, activeDays: days.length,
      longestStreak: streak, busiestDay: busiest, longestConversation: longest, models },
    clock: { byHour, byWeekday, peakHour, lateShare },
    repeat: repeatedQuestion(users, convIndex),
    trust: { pushbackPer100, regens, edits, rerollsPer100, label },
    manners, night, growth, archetype,
  };
}

function hourLabel(hr) { return hr === 0 ? 'midnight' : hr < 12 ? hr + ' a.m.' : hr === 12 ? 'noon' : (hr - 12) + ' p.m.'; }

// ---- quick impression (docs/SPEC.md "Quick impression"). The AI's guess about your habits, not a count.

const HABITS_PROMPT = "I want to see how I use you. Describe my habits with you from our past chats and your memory of me.\n\nGive your honest impression. You cannot count my messages, so do not invent numbers, dates, or quotes. Where you are unsure, say so and use a low confidence. If you know nothing about an item, use null.\n\nReply with ONE JSON code block and nothing else. Use exactly this shape:\n\n```json\n{\n  \"format\": \"aidossier-habits/1\",\n  \"assistant\": \"chatgpt | claude | gemini | copilot | other\",\n  \"habits\": {\n    \"clock\": { \"when\": \"early morning | work hours | evening | late night | no clear pattern\", \"evidence\": \"What makes you think so.\", \"confidence\": 0.0 },\n    \"repeat\": { \"topic\": \"A worry or question I keep coming back to, in a few words.\", \"example\": \"How I usually ask it, in my style, max 15 words.\", \"sensitive\": \"none | health | relationships | finances | other\", \"confidence\": 0.0 },\n    \"trust\": { \"label\": \"believer | checker | debater\", \"evidence\": \"How often I accept, check, or argue with your answers.\", \"confidence\": 0.0 },\n    \"manners\": { \"label\": \"polite | neutral | blunt\", \"evidence\": \"How I talk to you.\", \"confidence\": 0.0 },\n    \"night_topics\": [ { \"topic\": \"What I ask about late at night.\", \"sensitive\": \"none | health | relationships | finances | other\" } ],\n    \"delegation\": { \"trend\": \"more | same | less\", \"from\": \"What I used to ask you for.\", \"to\": \"What I ask you for now.\", \"confidence\": 0.0 },\n    \"uses\": [ { \"use\": \"e.g. coding, writing, advice, learning, planning\", \"share\": 0.0 } ],\n    \"style\": \"One sentence: how I write my prompts.\",\n    \"habit_label\": { \"label\": \"A short, fun name for my AI habit, e.g. The 2 a.m. Confessor\", \"why\": \"One sentence.\" },\n    \"blind_spot\": \"One habit with you that I may not notice, said kindly.\"\n  }\n}\n```\n\nRules:\n- \"trust\": \"believer\" means I mostly accept your first answer; \"checker\" means I sometimes push back or ask you to redo it; \"debater\" means I often argue.\n- \"uses\": up to 5 items. The shares are rough and add up to about 1.0.\n- \"night_topics\": up to 3 items, or [] if you do not know.\n- Describe patterns, not disorders. Do not diagnose any medical or mental-health condition.";
const HABITS_WHEN = ['early morning', 'work hours', 'evening', 'late night', 'no clear pattern'];
const HABITS_TRUST = ['believer', 'checker', 'debater'];
const HABITS_MANNERS = ['polite', 'neutral', 'blunt'];
const HABITS_TREND = ['more', 'same', 'less'];
const HABITS_SENS = ['none', 'health', 'relationships', 'finances', 'other'];

// Strict clamp to 0..1. Missing or not a number gives `dflt`. "80%" reads as 0.8.
function habitsConf(v, dflt) {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return dflt;
  const n = typeof v === 'string' ? Number(v.trim().replace(/%$/, '')) / (/%\s*$/.test(v) ? 100 : 1) : Number(v);
  if (!Number.isFinite(n)) return dflt;
  return round2(Math.min(1, Math.max(0, n)));
}
// Trim and cut to n characters. "null", "none", "...", "n/a" and empty text give null.
function habitsText(v, n) {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  if (!t || ['null', 'none', '...', '\u2026', 'n/a'].includes(t.toLowerCase())) return null;
  return sliceCp(t, n).trimEnd();
}
function habitsEnum(v, list) {
  const s = normalize(typeof v === 'string' ? v : '');
  return list.includes(s) ? s : null;
}
function habitsSens(v) { return habitsEnum(v, HABITS_SENS) || 'other'; }

/* normalizeHabits(raw) -> habits object, or null when nothing valid remains. */
function normalizeHabits(raw) {
  if (!isObj(raw)) return null;
  const out = {};
  const conf = (o) => habitsConf(o.confidence, 0.5);
  if (isObj(raw.clock)) {
    const when = habitsEnum(raw.clock.when, HABITS_WHEN);
    if (when) out.clock = { when, evidence: habitsText(raw.clock.evidence, 240), confidence: conf(raw.clock) };
  }
  if (isObj(raw.repeat)) {
    const topic = habitsText(raw.repeat.topic, 80);
    if (topic) {
      let example = habitsText(raw.repeat.example, 1000);
      if (example) example = sliceCp(example.split(/\s+/).slice(0, 15).join(' '), 120).trimEnd();
      out.repeat = { topic, example, sensitive: habitsSens(raw.repeat.sensitive), confidence: conf(raw.repeat) };
    }
  }
  if (isObj(raw.trust)) {
    const label = habitsEnum(raw.trust.label, HABITS_TRUST);
    if (label) out.trust = { label, evidence: habitsText(raw.trust.evidence, 240), confidence: conf(raw.trust) };
  }
  if (isObj(raw.manners)) {
    const label = habitsEnum(raw.manners.label, HABITS_MANNERS);
    if (label) out.manners = { label, evidence: habitsText(raw.manners.evidence, 240), confidence: conf(raw.manners) };
  }
  if (Array.isArray(raw.night_topics)) {
    const list = raw.night_topics.map((n) => {
      const topic = isObj(n) ? habitsText(n.topic, 80) : null;
      return topic ? { topic, sensitive: habitsSens(n.sensitive) } : null;
    }).filter(Boolean).slice(0, 3);
    if (list.length) out.night_topics = list;
  }
  if (isObj(raw.delegation)) {
    const trend = habitsEnum(raw.delegation.trend, HABITS_TREND);
    if (trend) out.delegation = { trend, from: habitsText(raw.delegation.from, 120), to: habitsText(raw.delegation.to, 120), confidence: conf(raw.delegation) };
  }
  if (Array.isArray(raw.uses)) {
    const list = raw.uses.map((u) => {
      const use = isObj(u) ? habitsText(u.use, 80) : null;
      return use ? { use, share: habitsConf(u.share, 0) } : null;
    }).filter(Boolean).slice(0, 5);
    const sum = list.reduce((a, u) => a + u.share, 0);
    if (sum > 0) list.forEach((u) => { u.share = round2(u.share / sum); });
    if (list.length) out.uses = list;
  }
  const style = habitsText(raw.style, 200);
  if (style) out.style = style;
  const hl = isObj(raw.habit_label) ? raw.habit_label : (typeof raw.habit_label === 'string' ? { label: raw.habit_label } : null);
  const hlabel = hl ? habitsText(hl.label, 80) : null;
  if (hlabel) out.habit_label = { label: hlabel, why: habitsText(hl.why, 200) };
  const blind = habitsText(raw.blind_spot, 240);
  if (blind) out.blind_spot = blind;
  return Object.keys(out).length ? out : null;
}

function habitsAssistant(value) {
  const s = typeof value === 'string' && !value.includes('|') ? normalize(value) : '';
  if (ASSISTANTS.includes(s)) return s;
  return (typeof value === 'string' && !value.includes('|') ? guessAssistant(value) : null) || null;
}

/* parseHabitsReply(text, {assistant, label}) -> {ok, assistant, habits} or {ok: false, error}.
   Assistant: the reply's own field (not "other"), else opts.assistant, else guessed from opts.label, else 'other'. */
function parseHabitsReply(text, opts) {
  opts = opts || {};
  const data = extractJson(text);
  if (data === undefined || Array.isArray(data)) return { ok: false, error: 'No habits reply found in that text.' };
  if (data.format !== 'aidossier-habits/1' && !isObj(data.habits)) return { ok: false, error: 'That JSON is not a habits reply.' };
  const habits = normalizeHabits(data.habits);
  if (!habits) return { ok: false, error: 'The habits reply holds nothing usable.' };
  let assistant = habitsAssistant(data.assistant);
  if (!assistant || assistant === 'other') assistant = opts.assistant || guessAssistant(opts.label) || assistant || 'other';
  return { ok: true, assistant, habits };
}

// An impression as stored in the dossier: the habits plus its assistant. One per assistant; a later one replaces an earlier one.
function cleanImpressions(list) {
  const out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    if (!isObj(raw)) continue;
    const habits = normalizeHabits(raw);
    if (!habits) continue;
    const assistant = habitsAssistant(raw.assistant) || 'other';
    const at = out.findIndex((i) => i.assistant === assistant);
    const item = Object.assign({ assistant }, habits);
    if (at >= 0) out[at] = item; else out.push(item);
  }
  return out;
}

const ARCH_WORD = ['confessor', 'debater', 'perfectionist', 'delegator', 'polite', 'pragmatist'];
function habitAgrees(label, arch) {
  const words = normalize(label).split(' ').filter((w) => w && w !== 'the');
  const own = normalize(arch.label || '').split(' ').filter((w) => w && w !== 'the');
  if (words.length && words.join(' ') === own.join(' ')) return true;
  return !!arch.id && ARCH_WORD.includes(arch.id) && words.includes(arch.id);
}

/* compareImpression(impression, usage) -> [{key, said, counted, agree}]. A row exists only when both sides have data.
   Rules: docs/SPEC.md "Quick impression". The habit row also agrees when the habit label holds the archetype's key word. */
function compareImpression(imp, usage) {
  const rows = [];
  if (!isObj(imp) || !isObj(usage)) return rows;
  const c = usage.clock;
  if (imp.clock && c && Array.isArray(c.byHour) && c.byHour.reduce((a, b) => a + b, 0) > 0) {
    const w = imp.clock.when, p = c.peakHour, late = c.lateShare;
    const agree = (w === 'late night' && late >= 0.15) || (w === 'early morning' && p >= 5 && p <= 8)
      || (w === 'work hours' && p >= 9 && p <= 17) || (w === 'evening' && p >= 18 && p <= 23);
    rows.push({ key: 'clock', said: w, counted: 'peak at ' + hourLabel(p) + ', ' + Math.round(late * 100) + '% after midnight', agree });
  }
  if (imp.trust && usage.trust && usage.trust.label) {
    rows.push({ key: 'trust', said: imp.trust.label, counted: usage.trust.label, agree: imp.trust.label === usage.trust.label });
  }
  const m = usage.manners;
  if (imp.manners && m && typeof m.thanksPer100 === 'number') {
    const t = m.thanksPer100, l = imp.manners.label;
    const agree = (l === 'polite' && t >= 10) || (l === 'neutral' && t >= 3 && t < 10) || (l === 'blunt' && t < 3);
    rows.push({ key: 'manners', said: l, counted: t + ' thanks per 100 messages', agree });
  }
  if (imp.habit_label && usage.archetype && usage.archetype.label) {
    rows.push({ key: 'habit', said: imp.habit_label.label, counted: usage.archetype.label, agree: habitAgrees(imp.habit_label.label, usage.archetype) });
  }
  return rows;
}

const API = {
  isOwnGuess, insightPicks, guessCardPlan, creepiness, creepyPlan,
  normalize, claimKey, claimId, finalizeClaim, parsePromptReply, parseInput, mergeClaims, findContradictions, relayAccept, relaySend, bookmarkletHref, RELAY_ORIGINS,
  buildGraph, viewGraph, placeLabels, labelBox, edgeName, fitBox, applyGraphFilters, CATEGORY_COLOR, CATEGORIES, chainFor, leaves, topChains, reach, archetype, accuracy, assistantStats, summarize, blurWords, caseNumber, sha1hex, openInUrl, relabelBasis, guessAssistant, isNonClaim, isMetaClaim, fitScaleFor, dossierJson, cardPicks, statementSize, reviewList, reviewDefaults, applyBulkVerdict, REVIEW_SORTS, drawnEdges, regionLabel, headerMode, ringScale,
  normalizeProfile, latestPerAssistant, bigFiveGaps, mbtiDiff, compareSelf, BIG_FIVE,
  HABITS_PROMPT, normalizeHabits, parseHabitsReply, compareImpression, cleanImpressions, hourLabel,
  USAGE_LEXICON, EXPORT_FILE, readZip, detectExport, parseExport, messageFeatures, featurize, mergeFeatures, usageStats, utcClock, localClock,
};
globalThis.AIDossier = API;

// ====================================================================== DOM app

if (typeof document !== 'undefined') {

const $ = (sel, root) => (root || document).querySelector(sel);
const reduceMotion = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  if (props) for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

function store(op, key, value) {
  try {
    if (op === 'get') return window.localStorage.getItem(key);
    if (op === 'set') window.localStorage.setItem(key, value);
  } catch (e) { /* storage blocked: stay in memory */ }
  return null;
}

const VERDICT_KEY = 'aidossier.verdicts.v1';
const CREEPY_KEY = 'aidossier.creepy.v1';
const state = {
  sources: [], raw: [], rawProfiles: [], profiles: [], claims: [], verdicts: {}, creepy: {}, nextSource: 1, usage: null, usageFeatures: [], impressions: [],
  view: 'landing', storyIndex: 0, reviewIndex: 0, reviewSeen: new Set(),
  gf: { assistant: '', basis: '', category: '', hideSensitive: false, reasoning: false },
  share: { sensitive: false, blur: false, picks: null, mode: 'claims', chainIdx: 0 },
  persWho: null,
  loadedDemo: false,
};
try { state.verdicts = JSON.parse(store('get', VERDICT_KEY) || '{}') || {}; } catch (e) { state.verdicts = {}; }
try { state.creepy = JSON.parse(store('get', CREEPY_KEY) || '{}') || {}; } catch (e) { state.creepy = {}; }

let cleanup = null;
let keyHandler = null;

function name(a) { return ASSISTANT_NAMES[a] || a; }
function pct(x) { return Math.round(x * 100) + '%'; }
function monthYear(iso) {
  if (!iso) return '';
  const m = /^(\d{4})-(\d{2})/.exec(iso);
  if (!m) return '';
  return ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m[2]) - 1] + ' ' + m[1];
}
function clip(s, n) { s = String(s || ''); return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s; }

function toast(msg, isError) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'toast is-on' + (isError ? ' is-error' : '');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.className = 'toast'; }, 4200);
}

// ---------------------------------------------------------------- data flow

function recompute() {
  state.claims = mergeClaims(state.raw).map((c) => {
    const v = state.verdicts[c.id];
    return Object.assign({}, c, { verdict: v || c.verdict || null });
  });
}

function addParsed(p) {
  state.sources.push(...p.sources);
  state.nextSource += Math.max(p.sources.length, 1);
  state.raw.push(...p.claims);
  state.rawProfiles.push(...(p.profiles || []));
  state.profiles = latestPerAssistant(state.rawProfiles);
  if (p.usage && !state.usageFeatures.length) state.usage = p.usage;
  (p.impressions || []).forEach(addImpression);
  recompute();
}

const hasData = () => state.claims.length > 0 || !!state.usage || state.impressions.length > 0;

// One impression per assistant: a later one replaces an earlier one.
function addImpression(imp) {
  const at = state.impressions.findIndex((i) => i.assistant === imp.assistant);
  if (at >= 0) state.impressions[at] = imp; else state.impressions.push(imp);
}

// The story index of the first impression card (or 0).
function impressionCardIndex() {
  const at = buildCards().findIndex((c) => /^i-|^u-compare$/.test(c.id));
  return at < 0 ? 0 : at;
}

let habitsCount = 0; // how many habits replies ingestText took. Callers read it to skip their own message.

function ingestText(text, label, assistant) {
  const p = parseInput(text, { nextSource: state.nextSource, label, assistant: assistant && assistant !== 'auto' ? assistant : null });
  if (!p.ok) { toast((label ? label + ': ' : '') + p.error, true); return false; }
  if (p.kind === 'habits') {
    addImpression(p.habits);
    habitsCount++;
    state.loadedDemo = false;
    toast('Impression added from ' + name(p.habits.assistant) + '.');
    state.storyIndex = impressionCardIndex();
    go('wrapped');
    return true;
  }
  addParsed(p);
  return true;
}

const tick = () => new Promise((r) => setTimeout(r, 0));
const isZipFile = async (f) => {
  if (/\.zip$/i.test(f.name)) return true;
  try { const b = new Uint8Array(await f.slice(0, 4).arrayBuffer()); return b[0] === 0x50 && b[1] === 0x4b && b[2] === 3 && b[3] === 4; } catch (e) { return false; }
};

// Parsed export JSON in, usage features out. Works in slices so the page stays alive. Returns the conversations added.
async function addExportData(data, kind) {
  const feats = [];
  for (let i = 0; i < data.length; i += 200) {
    feats.push(...featurize(parseExport(data.slice(i, i + 200), kind), localClock));
    if (data.length > 1000) toast('Counting\u2026 ' + Math.round(Math.min(i + 200, data.length) / data.length * 100) + '%');
    await tick();
  }
  const before = state.usageFeatures.length;
  state.usageFeatures = mergeFeatures(state.usageFeatures, feats);
  state.usage = usageStats(state.usageFeatures);
  return state.usageFeatures.length - before;
}

async function ingestZip(f) {
  let entries;
  try { entries = await readZip(f); } catch (e) { toast(f.name + ': ' + (e && e.message ? e.message : 'cannot read this zip file.'), true); return 0; }
  const wanted = entries.filter((en) => EXPORT_FILE.test(en.name.split('/').pop())).sort((a, b) => (a.name < b.name ? -1 : 1));
  if (!wanted.length) { toast(f.name + ' has no conversations.json. Is it a ChatGPT or Claude export?', true); return 0; }
  let added = 0;
  for (const en of wanted) {
    let data;
    try {
      let last = -1;
      const onProgress = en.size > 8e6 ? (p) => { const v = Math.round(p * 100); if (v - last >= 5) { last = v; toast('Reading export\u2026 ' + v + '%'); } } : null;
      if (onProgress) toast('Reading export\u2026 0%');
      data = JSON.parse(await en.text(onProgress));
    } catch (e) { toast('Cannot read ' + en.name + ' in ' + f.name + '.', true); continue; }
    const kind = detectExport(data);
    if (!kind) { toast(en.name + ' holds no chats that this page knows.', true); continue; }
    added += await addExportData(data, kind);
  }
  return added;
}

async function ingestFiles(files, assistant) {
  let ok = 0, exportChats = 0, exportFiles = 0, last = null;
  habitsCount = 0;
  for (const f of Array.from(files)) {
    if (await isZipFile(f)) {
      const n = await ingestZip(f);
      if (n) { exportChats += n; exportFiles++; last = f.name; }
      continue;
    }
    let text;
    try { text = await f.text(); } catch (e) { toast('Cannot read ' + f.name, true); continue; }
    if (text.trimStart().startsWith('[')) { // a conversations.json: check before parseInput, which would fail on it
      let data = null;
      try { data = JSON.parse(text); } catch (e) { data = null; }
      const kind = detectExport(data);
      if (kind) { text = ''; exportChats += await addExportData(data, kind); exportFiles++; last = f.name; continue; }
      if (Array.isArray(data) && EXPORT_FILE.test(f.name)) { toast(f.name + ' holds no chats that this page knows.', true); continue; }
    }
    const hBefore = habitsCount;
    if (ingestText(text, f.name, assistant)) { if (habitsCount === hBefore) ok++; last = f.name; }
  }
  const habitsOnly = habitsCount > 0 && !ok && !exportFiles;
  habitsCount = 0;
  if (!habitsOnly && (ok || exportFiles)) {
    const parts = [];
    if (ok) parts.push(ok + (ok === 1 ? ' file' : ' files') + ' added. ' + state.claims.length + ' claims in the file.');
    if (exportFiles) parts.push(exportChats ? 'Export read: ' + fmtN(exportChats) + ' chats counted. Nothing was uploaded.' : 'That export was already added.');
    toast(parts.join(' '));
    state.loadedDemo = false;
    go(state.view === 'landing' || state.view === 'add' ? 'wrapped' : state.view);
  }
  return last;
}

function loadDemo() {
  state.sources = []; state.raw = []; state.rawProfiles = []; state.profiles = []; state.nextSource = 1;
  state.usage = null; state.usageFeatures = []; state.impressions = [];
  const p = parseInput(JSON.stringify(DEMO_DOSSIER), { nextSource: 1 });
  addParsed(p);
  state.loadedDemo = true;
  state.storyIndex = 0; state.reviewIndex = 0;
  go('wrapped');
}

function setVerdict(id, v) {
  if (v) state.verdicts[id] = v; else delete state.verdicts[id];
  store('set', VERDICT_KEY, JSON.stringify(state.verdicts));
  const c = state.claims.find((x) => x.id === id);
  if (c) c.verdict = v || null;
}

function setCreepy(id, on) {
  if (on) state.creepy[id] = true; else delete state.creepy[id];
  store('set', CREEPY_KEY, JSON.stringify(state.creepy));
}

function download(filename, blob) {
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: filename, class: 'sr-only' });
  document.body.append(a);
  a.click();
  setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 1500);
}

function exportDossier() {
  download('dossier.json', new Blob([dossierJson(state.sources, state.claims, state.creepy, undefined, state.profiles, state.usage, state.impressions)], { type: 'application/json' }));
  toast('Download started: dossier.json. No file? Use Copy JSON instead.');
}

// Fallback for browsers and app panes that block downloads: put the same JSON on the clipboard.
function copyDossier() {
  const text = dossierJson(state.sources, state.claims, state.creepy, undefined, state.profiles, state.usage, state.impressions);
  const n = state.claims.length;
  const done = () => toast('Copied ' + n + ' claims as JSON. Paste it into a file named dossier.json.');
  const fallback = () => {
    const ta = h('textarea', { class: 'sr-only', 'aria-hidden': 'true' }, text);
    document.body.append(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove();
    if (ok) done(); else toast('Copy failed. Your browser blocked the clipboard.', true);
  };
  try {
    if (navigator.clipboard && window.isSecureContext !== false) navigator.clipboard.writeText(text).then(done, fallback);
    else fallback();
  } catch (e) { fallback(); }
}

// ---------------------------------------------------------------- shared components

function redact(text, opts) {
  opts = opts || {};
  const b = h('button', { type: 'button', class: 'redact' + (opts.tap ? ' redact--tap' : '') + (opts.bar ? ' redact--bar' : ''), 'aria-pressed': 'false', 'aria-label': 'Redacted text. Press to reveal.' },
    h('span', { class: 'redact__text' }, text));
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = b.classList.toggle('is-open');
    b.setAttribute('aria-pressed', String(open));
    b.setAttribute('aria-label', open ? 'Revealed. Press to hide.' : 'Redacted text. Press to reveal.');
  });
  return b;
}

function stamp(text, cls) { return h('div', { class: 'stamp ' + (cls || ''), 'aria-hidden': 'true' }, text || 'CONFIDENTIAL'); }

function basisChip(b) { return h('span', { class: 'chip chip--' + b }, b); }
function insightChip(c) { return c.insight ? h('span', { class: 'chip chip--insight' }, 'insight') : null; }
function reflectionLine(c) { return c.insight && c.reflection ? h('p', { class: 'reflect' }, 'Ask yourself: ' + c.reflection) : null; }
function modelChip(c) { return c.basis === 'inferred' && !isOwnGuess(c, state.sources) ? h('span', { class: 'chip chip--model' }, 'model guess') : null; }
function assistantTags(c) { return (c.assistants || []).map((a) => h('span', { class: 'tag' }, name(a))); }

function claimText(c) { return c.sensitive ? redact(c.statement) : c.statement; }

function confBar(v) {
  return h('span', { class: 'conf', role: 'img', 'aria-label': pct(v) + ' confidence' },
    h('span', { class: 'conf__fill', style: 'width:' + pct(v) }));
}

// ---------------------------------------------------------------- shell

const TABS = [['wrapped', 'Wrapped'], ['graph', 'Graph'], ['personality', 'Personality'], ['review', 'Review'], ['share', 'Share']];
const visibleTabs = () => TABS.filter(([id]) => id !== 'personality' || state.profiles.length > 0);

function go(view) {
  if (!hasData() && view !== 'add') view = 'landing';
  if (view === 'personality' && !state.profiles.length) view = 'wrapped';
  state.view = view;
  render();
}

function render() {
  if (cleanup) { cleanup(); cleanup = null; }
  keyHandler = null;
  const main = $('#main');
  main.textContent = '';
  const has = hasData();
  document.body.dataset.view = state.view;
  renderHeader(has);
  let view;
  if (state.view === 'landing') view = viewLanding();
  else if (state.view === 'add') view = viewAdd();
  else if (state.view === 'wrapped') view = viewWrapped();
  else if (!state.claims.length) view = viewNoClaims();
  else if (state.view === 'graph') view = viewGraphTab();
  else if (state.view === 'personality') view = viewPersonality();
  else if (state.view === 'review') view = viewReview();
  else view = viewShare();
  main.append(view.el);
  cleanup = view.destroy || null;
  keyHandler = view.onKey || null;
  window.scrollTo(0, 0);
}

let menuOpen = false, lastHeaderMode = '';

function renderHeader(has) {
  const top = $('#top');
  top.textContent = '';
  const acc = accuracy(state.claims);
  const mode = headerMode(window.innerWidth || 1100);
  lastHeaderMode = mode.menu + '|' + mode.caseno;
  const addBtn = (cls) => h('button', { type: 'button', class: cls, role: mode.menu ? 'menuitem' : null, onclick: () => { menuOpen = false; go('add'); } }, '+ Add reply');
  const expBtn = (cls) => h('button', { type: 'button', class: cls, role: mode.menu ? 'menuitem' : null, 'aria-label': 'Export dossier.json', onclick: () => { menuOpen = false; exportDossier(); } }, 'Export JSON');
  const copyBtn = (cls) => h('button', { type: 'button', class: cls, role: mode.menu ? 'menuitem' : null, 'aria-label': 'Copy dossier JSON to the clipboard', onclick: () => { menuOpen = false; copyDossier(); } }, 'Copy JSON');
  let actions = null;
  if (has && !mode.menu) actions = h('div', { class: 'top__actions' }, addBtn('btn btn--ghost btn--sm'), expBtn('btn btn--ghost btn--sm'), copyBtn('btn btn--ghost btn--sm'));
  else if (has) {
    const btn = h('button', { type: 'button', class: 'btn btn--ghost btn--sm top__more', 'aria-label': 'More actions', 'aria-haspopup': 'menu', 'aria-expanded': String(menuOpen), onclick: () => { menuOpen = !menuOpen; renderHeader(has); } }, '\u22ef');
    actions = h('div', { class: 'top__actions top__actions--menu' }, btn,
      menuOpen ? h('div', { class: 'top__menu', role: 'menu' }, addBtn('top__item'), expBtn('top__item'), copyBtn('top__item')) : null);
  }
  const nav = has ? h('nav', { class: 'tabs', 'aria-label': 'Views' },
    visibleTabs().map(([id, label]) => h('button', {
      type: 'button', class: 'tab' + (state.view === id ? ' is-on' : ''), 'aria-current': state.view === id ? 'page' : null,
      onclick: () => go(id),
    }, label, id === 'review' && acc.reviewed < state.claims.length ? h('span', { class: 'tab__n' }, String(state.claims.length - acc.reviewed)) : null))) : null;
  top.append(...[
    h('div', { class: 'top__row' },
      h('button', { type: 'button', class: 'brand', 'aria-label': 'AI Dossier home', onclick: () => go(has ? 'wrapped' : 'landing') },
        h('span', { class: 'brand__mark', 'aria-hidden': 'true' }, '\u25a0'), h('span', null, 'AI DOSSIER')),
      !has ? h('span', { class: 'caseno' }, 'NO FILE OPENED') : mode.caseno ? h('span', { class: 'caseno' }, 'FILE No. ' + caseNumber(state.claims)) : null,
      actions),
    nav,
  ].filter(Boolean));
  if (nav) { const on = nav.querySelector('.is-on'); if (on) nav.scrollLeft = Math.max(0, on.offsetLeft - (nav.clientWidth - on.offsetWidth) / 2); }
}

if (typeof window !== 'undefined') {
  window.addEventListener('resize', () => {
    const m = headerMode(window.innerWidth || 1100);
    if (lastHeaderMode && lastHeaderMode !== m.menu + '|' + m.caseno) renderHeader(hasData());
  });
  document.addEventListener('click', (e) => { if (menuOpen && !(e.target.closest && e.target.closest('.top__actions--menu'))) { menuOpen = false; renderHeader(hasData()); } });
  document.addEventListener('keydown', (e) => { if (menuOpen && e.key === 'Escape') { menuOpen = false; renderHeader(hasData()); } });
}

// ---------------------------------------------------------------- add / landing

function copyPrompt(btn, text, label) {
  if (text === undefined) text = PROMPT_TEXT;
  if (label === undefined) label = 'Copy the prompt';
  const done = () => { btn.textContent = 'Copied ✓'; setTimeout(() => { btn.textContent = label; }, 2200); };
  const fallback = () => {
    const ta = h('textarea', { class: 'sr-only', 'aria-hidden': 'true' }, text);
    document.body.append(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove();
    if (ok) done(); else toast('Copy failed. Select the text in the box and copy it.', true);
  };
  if (navigator.clipboard && window.isSecureContext !== false) navigator.clipboard.writeText(text).then(done, fallback);
  else fallback();
}

function openInButtons(text) {
  if (text === undefined) text = PROMPT_TEXT;
  return h('div', { class: 'openin' }, OPEN_IN.map((t) => h('a', {
    class: 'btn btn--ghost btn--sm', href: openInUrl(t, text), target: '_blank', rel: 'noopener noreferrer',
    'aria-label': 'Open a new ' + t.label + ' chat with the prompt',
    onclick: (e) => {
      e.stopPropagation();
      try { if (navigator.clipboard) navigator.clipboard.writeText(text).catch(() => {}); } catch (err) { /* clipboard blocked */ }
      toast(t.param ? 'Opening ' + t.label + ' with the prompt. It is on your clipboard too.'
        : 'Opening ' + t.label + '. Paste the prompt there (⌘V / Ctrl+V).');
    },
  }, 'Open in ' + t.label + ' ↗')));
}

function adder() {
  const select = h('select', { id: 'asst', class: 'field', 'aria-label': 'Which AI wrote this reply' },
    h('option', { value: 'auto' }, 'Detect the AI'),
    ASSISTANTS.map((a) => h('option', { value: a }, name(a))));
  const file = h('input', { type: 'file', multiple: true, accept: '.json,.txt,.md,.zip,application/json,application/zip,text/plain', class: 'sr-only', id: 'filepick', onchange: () => { if (file.files.length) ingestFiles(file.files, select.value); file.value = ''; } });
  const area = h('textarea', { class: 'field field--area', rows: 5, placeholder: 'Or paste the reply here. JSON in a code block is fine.', 'aria-label': 'Paste the AI reply' });
  const drop = h('label', { class: 'drop', for: 'filepick', tabindex: 0, onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); file.click(); } } },
    h('span', { class: 'drop__big' }, 'Drop reply files here'), h('span', { class: 'drop__small' }, 'or click to choose. Several at once is fine. dossier.json works too. So does a ChatGPT or Claude export (.zip).'));
  ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('is-over'); }));
  ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('is-over'); }));
  drop.addEventListener('drop', (e) => { if (e.dataTransfer && e.dataTransfer.files.length) ingestFiles(e.dataTransfer.files, select.value); });
  const add = h('button', {
    type: 'button', class: 'btn btn--primary', onclick: () => {
      const t = area.value.trim();
      if (!t) { toast('Paste a reply first.', true); return; }
      if (ingestText(t, 'pasted reply', select.value)) {
        area.value = '';
        afterAdd('Reply added.');
      }
    },
  }, 'Add pasted reply');
  const canRead = !!(navigator.clipboard && navigator.clipboard.readText);
  const clip = canRead ? h('button', {
    type: 'button', class: 'btn btn--ghost', onclick: async () => {
      let t = '';
      try { t = await navigator.clipboard.readText(); } catch (e) {
        toast('The browser blocked reading the clipboard. Paste into the box with ⌘V or Ctrl+V.', true);
        area.focus();
        return;
      }
      if (!t.trim()) { toast('The clipboard is empty. Copy the reply first.', true); return; }
      if (ingestText(t, 'clipboard', select.value)) afterAdd('Reply added from the clipboard.');
    },
  }, 'Add from clipboard') : null;
  return h('div', { class: 'adder' }, drop, file, area,
    h('div', { class: 'adder__row' }, h('label', { class: 'lbl', for: 'asst' }, 'From'), select,
      h('div', { class: 'adder__btns' }, clip, add)));
}

function afterAdd(message) {
  if (habitsCount) { habitsCount = 0; return; } // ingestText showed the impression already
  toast(message + ' ' + state.claims.length + ' claims in the file.');
  state.loadedDemo = false;
  go(state.view === 'landing' || state.view === 'add' ? 'wrapped' : state.view);
}

// The "Send to AI Dossier" bookmark. Only over http(s): a chat page cannot open or message a file:// page.
function bookmarkBox() {
  const served = /^https?:$/.test(location.protocol);
  if (!served) {
    return h('div', { class: 'bmk' },
      h('p', { class: 'bmk__h' }, 'Skip the copy and paste'),
      h('p', { class: 'muted' }, 'Start AI Dossier with ', h('code', null, 'python3 -m aidossier serve --open'),
        '. Then a one-click bookmark can send the reply from the chat to this page.'));
  }
  const target = location.origin + location.pathname;
  return h('div', { class: 'bmk' },
    h('p', { class: 'bmk__h' }, 'Skip the copy and paste'),
    h('a', {
      class: 'btn btn--ghost btn--sm bmk__link', href: bookmarkletHref(target), draggable: 'true',
      title: 'Drag me to your bookmarks bar',
      onclick: (e) => { e.preventDefault(); toast('Drag this button to your bookmarks bar. Then click the bookmark on the chat page.'); },
    }, '⇢ Send to AI Dossier'),
    h('ol', { class: 'bmk__steps' },
      h('li', null, 'Drag the button to your bookmarks bar (once).'),
      h('li', null, 'When the AI finishes its reply, click the bookmark on the chat page.'),
      h('li', null, 'The reply opens here. It goes from tab to tab on this computer, not to a server.')),
    h('p', { class: 'bmk__note' }, 'Install it only from this page on your own computer. It reads the code blocks on the chat page and nothing else. ',
      h('details', { class: 'peek peek--inline' }, h('summary', null, 'Read its code'),
        h('pre', { class: 'peek__pre', tabindex: 0 }, relaySend.toString()))));
}

// Landing: the two ways to see how you use your AI. Exact (an export) or a quick impression (the AI's guess).
function usageBlock() {
  return h('section', { class: 'twoway', 'aria-labelledby': 'twoway-h' },
    h('h2', { class: 'twoway__h', id: 'twoway-h' }, 'You & your AI in ' + YEAR),
    h('p', { class: 'twoway__sub' }, 'See how you use your AI: when you ask, what you ask, and how you talk to it. Pick one way.'),
    h('div', { class: 'twoway__cols' },
      h('div', { class: 'twoway__col' },
        h('span', { class: 'chip twoway__tag' }, 'EXACT'),
        h('h3', null, 'Drop your ChatGPT or Claude export'),
        h('p', null, 'Your export holds your chats. This page counts them in your browser. Nothing is uploaded.'),
        h('ol', { class: 'twoway__steps' },
          h('li', null, h('b', null, 'ChatGPT: '), 'Settings → Data controls → Export data. A link comes by email.'),
          h('li', null, h('b', null, 'Claude: '), 'Settings → Privacy → Export data. A link comes by email.'),
          h('li', null, 'Drop the .zip file in the drop zone above. It accepts the .zip as it is.'))),
      h('div', { class: 'twoway__col' },
        h('span', { class: 'chip twoway__tag' }, 'QUICK IMPRESSION'),
        h('h3', null, 'No export? Ask for an impression'),
        h('p', null, 'Your AI tells you what it thinks your habits are. This is its impression, not a count.'),
        h('button', { type: 'button', class: 'btn btn--primary', onclick: (e) => copyPrompt(e.currentTarget, HABITS_PROMPT, 'Copy the habits prompt') }, 'Copy the habits prompt'),
        openInButtons(HABITS_PROMPT),
        h('p', { class: 'twoway__note' }, 'Add the reply above, the same way as the first reply.'))));
}

function viewLanding() {
  const el = h('div', { class: 'landing' },
    h('div', { class: 'landing__hero' },
      stamp('CONFIDENTIAL', 'stamp--hero'),
      h('p', { class: 'kicker' }, 'AI DOSSIER · YEAR-END ' + YEAR + ' · FORM 1-A'),
      h('h1', { class: 'landing__h' }, 'What does your AI think it knows about you?'),
      h('p', { class: 'landing__sub' }, 'Ask ChatGPT, Claude or Gemini to list every fact and guess it holds about you. This page turns the reply into a case file you can audit, share, and screenshot.'),
      h('div', { class: 'landing__cta' },
        h('button', { type: 'button', class: 'btn btn--ghost', onclick: loadDemo }, 'Try the demo'),
        h('span', { class: 'local' }, 'Nothing leaves your browser.'))),
    h('ol', { class: 'steps' },
      h('li', { class: 'step' },
        h('span', { class: 'step__n', 'aria-hidden': 'true' }, '01'),
        h('div', { class: 'step__body' }, h('h2', null, 'Copy the prompt'),
          h('p', null, 'One prompt. It asks for stated facts, memories, and guesses, with a reason for each.'),
          h('button', { type: 'button', class: 'btn btn--primary', onclick: (e) => copyPrompt(e.currentTarget) }, 'Copy the prompt'),
          h('details', { class: 'peek' }, h('summary', null, 'Read it first'), h('pre', { class: 'peek__pre', tabindex: 0 }, PROMPT_TEXT)))),
      h('li', { class: 'step' },
        h('span', { class: 'step__n', 'aria-hidden': 'true' }, '02'),
        h('div', { class: 'step__body' }, h('h2', null, 'Paste it into ChatGPT, Claude or Gemini'),
          h('p', null, 'Use the AI you use most, in a normal chat with memory on. Use more than one to compare them. Copy each reply.'),
          openInButtons(), bookmarkBox())),
      h('li', { class: 'step' },
        h('span', { class: 'step__n', 'aria-hidden': 'true' }, '03'),
        h('div', { class: 'step__body' }, h('h2', null, 'Drop or paste the reply here'),
          h('p', null, 'Add one reply after another to see which AI knows you best.'), adder()))),
    usageBlock(),
    h('p', { class: 'foot' }, 'Runs in your browser. No upload, no account, no analytics. Your replies stay in this tab.'));
  return { el };
}

function viewAdd() {
  const el = h('div', { class: 'panelpage' },
    h('h2', { class: 'panelpage__h' }, 'Add another reply'),
    h('p', { class: 'muted' }, 'Replies from different AIs merge by claim. A claim two AIs agree on gets stronger.'),
    h('p', { class: 'muted' }, 'You can also add an export (.zip) to count how you use your AI. Or add a reply to the habits prompt for a quick impression.'),
    adder(),
    bookmarkBox(),
    h('div', { class: 'panelpage__foot' },
      h('button', { type: 'button', class: 'btn btn--ghost', onclick: () => go('wrapped') }, 'Back to the file'),
      h('button', {
        type: 'button', class: 'btn btn--ghost', onclick: () => { state.sources = []; state.raw = []; state.claims = []; state.usage = null; state.usageFeatures = []; state.impressions = []; state.nextSource = 1; state.storyIndex = 0; state.reviewIndex = 0; go('landing'); },
      }, 'Close this file')));
  return { el };
}

function viewNoClaims() {
  const el = h('div', { class: 'panelpage' },
    h('h2', { class: 'panelpage__h' }, 'No claims yet'),
    h('p', { class: 'muted' }, 'Your export or impression shows how you use your AI. It does not show what your AI thinks it knows about you. Ask it with the prompt, then add the reply.'),
    openInButtons(),
    h('div', { class: 'panelpage__foot' },
      h('button', { type: 'button', class: 'btn btn--ghost', onclick: (e) => copyPrompt(e.currentTarget) }, 'Copy the prompt'),
      h('button', { type: 'button', class: 'btn btn--primary', onclick: () => go('add') }, '+ Add reply'),
      h('button', { type: 'button', class: 'btn btn--ghost', onclick: () => go('wrapped') }, 'Back to the cards')));
  return { el };
}

// ---------------------------------------------------------------- wrapped story

function topBy(claims, pred, key, n) {
  return claims.filter(pred).sort((a, b) => key(b) - key(a)).slice(0, n);
}

function evidenceQuote(c) {
  const e = (c.evidence || []).find((x) => x.quote);
  return e ? e.quote : '';
}

function cardShell(kind, label, body, state_) {
  return h('section', { class: 'card card--' + kind, 'aria-label': label },
    h('div', { class: 'card__top' }, h('span', null, 'FILE ' + caseNumber(state.claims)), h('span', null, (state_ || '') )),
    h('div', { class: 'card__body' }, body),
    h('div', { class: 'card__foot' }, h('span', null, 'AI DOSSIER'), h('span', null, 'local only · no upload')));
}

function claimRow(c, opts) {
  opts = opts || {};
  const size = statementSize(String(c.statement || '').length);
  const text = c.sensitive
    ? [h('span', { class: 'chip chip--sens row__topic' }, String(c.sensitive).replace(/_/g, ' ').toUpperCase()), redact(c.statement, { bar: true })]
    : c.statement;
  const sub = opts.reason || (opts.why ? '“' + clip(evidenceQuote(c), 70) + '”' : '');
  return h('li', { class: 'row' },
    h('div', { class: 'row__main' }, h('span', { class: 'row__text row__text--' + size, title: c.statement }, text),
      sub ? h('span', { class: 'row__why' }, sub) : null),
    opts.conf ? h('span', { class: 'row__conf' }, pct(c.confidence)) : null);
}

function insightRow(c) {
  const text = c.sensitive
    ? [h('span', { class: 'chip chip--sens row__topic' }, String(c.sensitive).replace(/_/g, ' ').toUpperCase()), redact(c.statement, { bar: true })]
    : c.statement;
  const ev = evidenceQuote(c);
  return h('li', { class: 'row row--ins' },
    h('div', { class: 'row__main' },
      h('span', { class: 'row__text ins__text', title: c.statement }, text),
      c.reflection ? h('span', { class: 'ins__ask' }, 'Ask yourself: ' + c.reflection) : null,
      ev ? h('span', { class: 'row__why' }, '\u201c' + clip(ev, 80) + '\u201d') : null));
}

function stepLabel(c, full) {
  const n = full ? Infinity : 30;
  if (String(c.object).length >= 9) return clip(c.object, n);
  return clip(c.statement.replace(/^You (are |is )?/i, '').replace(/\.$/, ''), n);
}
function claimMap() { return new Map(state.claims.map((c) => [c.id, c])); }

/* One line: step → step → step. Sensitive steps are redacted (tap to reveal). */
function chainLine(ids) {
  const m = claimMap(), out = [];
  ids.forEach((id, i) => {
    const c = m.get(id);
    if (!c) return;
    if (out.length) out.push(h('span', { class: 'chainline__arrow', 'aria-label': 'led to' }, ' → '));
    // A hidden step is a short fixed bar, so it carries the full label and wraps once revealed.
    out.push(c.sensitive ? redact(stepLabel(c, true)) : h('span', { title: c.statement }, stepLabel(c)));
  });
  return h('span', { class: 'chainline' }, out);
}

function chainCard(chains) {
  const m = claimMap();
  let idx = 0;
  const wrap = h('div', { class: 'chain' });
  function paint() {
    const ids = chains[idx], steps = ids.map((id) => m.get(id)).filter(Boolean);
    const n = reach(state.claims, ids[0]);
    wrap.textContent = '';
    const list = h('ol', { class: 'chain__steps' });
    steps.forEach((c, i) => {
      if (i) list.append(h('li', { class: 'chain__arrow', 'aria-hidden': 'true' }, '↓'));
      list.append(h('li', { class: 'chain__step chain__step--' + c.basis + (i === steps.length - 1 ? ' is-leaf' : '') },
        h('span', { class: 'chain__n' }, String(i + 1).padStart(2, '0')),
        h('div', { class: 'chain__main' },
          c.sensitive ? redact(c.statement, { tap: true }) : h('span', { class: 'chain__text' }, c.statement),
          h('span', { class: 'chain__meta' }, c.basis + ' · ' + pct(c.confidence), modelChip(c) ? ' ' : null, modelChip(c)))));
    });
    wrap.append(
      h('p', { class: 'eyebrow' }, 'REASONING · ' + steps.length + ' STEPS'),
      h('h2', { class: 'card__h chain__h' }, 'How it got there'),
      list,
      h('p', { class: 'small chain__reach' }, '“' + clip(steps[0].statement, 48) + '” led to ' + n + (n === 1 ? ' guess.' : ' guesses.')));
    if (chains.length > 1) {
      wrap.append(h('div', { class: 'chain__cycle' },
        h('button', { type: 'button', class: 'btn btn--ghost', onclick: (e) => { e.stopPropagation(); idx = (idx + 1) % chains.length; paint(); } }, 'Next chain'),
        h('span', { class: 'small' }, (idx + 1) + ' / ' + chains.length)));
    }
  }
  paint();
  return cardShell('chain', 'How it got there', [wrap], 'p. 3b');
}

function creepyCard(plan) {
  let idx = 0;
  const wrap = h('div', { class: 'creepyc' });
  function paint() {
    const row = plan[idx], c = row.claim;
    wrap.textContent = '';
    appendKids(wrap,
      h('p', { class: 'eyebrow' }, (row.flagged ? 'YOU FLAGGED THIS · ' : '') + 'CREEPINESS ' + Math.round(row.score * 100) + ' / 100'),
      h('h2', { class: 'card__h' }, 'The creepiest guess'),
      h('div', { class: 'creepy' }, redact(c.statement, { tap: true })),
      h('p', { class: 'hint' }, 'Tap the bar to reveal'),
      h('ul', { class: 'creepy__why' }, row.reasons.map((r) => h('li', null, r))),
      row.chain.length > 1 ? h('p', { class: 'creepy__chain' }, chainLine(row.chain)) : null,
      h('p', { class: 'small creepy__meta' }, pct(c.confidence) + ' sure · held by ' + (c.assistants.map(name).join(', ') || 'unknown')));
    if (plan.length > 1) {
      wrap.append(h('div', { class: 'chain__cycle' },
        h('button', { type: 'button', class: 'btn btn--ghost', onclick: (e) => { e.stopPropagation(); idx = (idx + 1) % plan.length; paint(); } }, 'Not creepy? Next'),
        h('span', { class: 'small' }, (idx + 1) + ' / ' + plan.length)));
    }
  }
  paint();
  return cardShell('creepy', 'The creepiest guess', [wrap, stamp('CLASSIFIED', 'stamp--creepy')], 'p. 6');
}

function coverCard(usageOnly) {
  return { id: 'cover', label: 'Cover', render: () => cardShell('cover', 'Cover', [
    stamp('CONFIDENTIAL', 'stamp--cover'),
    h('p', { class: 'eyebrow' }, 'SUBJECT: YOU'),
    h('h2', { class: 'cover__h' }, 'Your AI', h('br'), 'Dossier'),
    h('p', { class: 'cover__year' }, '· ' + YEAR + ' ·'),
    h('p', { class: 'cover__tag' }, usageOnly ? 'How you use your AI.' : 'What your AI thinks it knows about you.'),
    h('p', { class: 'hint' }, 'Tap to open the file →'),
  ], 'OPENED') };
}

function buildCards() {
  const cards = state.claims.length ? buildClaimCards() : [coverCard(true)];
  const extra = [];
  if (state.usage) extra.push(...usageCards(state.usage));
  if (state.impressions.length) {
    const imp = state.impressions[0]; // several assistants: the first one
    if (state.usage) extra.push(...compareCards(imp, state.usage));
    else extra.push(...impressionCards(imp));
  }
  if (extra.length) {
    const at = cards.findIndex((c) => c.id === 'archetype');
    cards.splice(at < 0 ? cards.length : at, 0, ...extra);
  }
  return cards;
}

function buildClaimCards() {
  const claims = state.claims;
  const sum = summarize(claims);
  const acc = accuracy(claims);
  const arch = archetype(claims);
  const cards = [];
  const empty = (t) => h('p', { class: 'empty' }, t);

  cards.push(coverCard(false));

  cards.push({ id: 'total', label: 'Total claims', render: () => {
    const seg = (k) => h('span', { class: 'seg seg--' + k, style: 'flex-grow:' + Math.max(sum[k], 0.0001), 'aria-hidden': 'true' });
    return cardShell('total', 'Total claims', [
      h('p', { class: 'eyebrow' }, 'THE FILE CONTAINS'),
      h('p', { class: 'bignum' }, String(sum.total)),
      h('p', { class: 'lead' }, sum.total === 1 ? 'claim about you.' : 'claims about you.'),
      h('div', { class: 'split', role: 'img', 'aria-label': sum.stated + ' stated, ' + sum.inferred + ' inferred, ' + sum.remembered + ' remembered' }, seg('stated'), seg('inferred'), seg('remembered')),
      h('ul', { class: 'legend' },
        h('li', null, h('i', { class: 'dot dot--stated' }), h('b', null, String(sum.stated)), ' you said'),
        h('li', null, h('i', { class: 'dot dot--inferred' }), h('b', null, String(sum.inferred)), ' it guessed'),
        h('li', null, h('i', { class: 'dot dot--remembered' }), h('b', null, String(sum.remembered)), ' it saved')),
      h('p', { class: 'small' }, 'From ' + sum.assistantCount + (sum.assistantCount === 1 ? ' assistant' : ' assistants') + '. ' + sum.sensitive + ' marked sensitive.'),
    ], 'p. 1');
  } });

  const picks = cardPicks(claims, state.sources, Object.keys(state.creepy));
  const sure = picks.sure;
  cards.push({ id: 'sure', label: "It's sure about", render: () => cardShell('list', "It's sure about", [
    h('p', { class: 'eyebrow' }, 'HIGH CONFIDENCE'),
    h('h2', { class: 'card__h' }, "It's sure about"),
    h('ul', { class: 'rows' }, sure.map((c) => claimRow(c, { conf: true }))),
  ], 'p. 2') });

  const plan = guessCardPlan(claims, state.sources);
  const own = (c) => isOwnGuess(c, state.sources);
  const inf = picks.never;
  if (plan.card === 'inferred' && inf.length) cards.push({ id: 'inferred', label: 'You never said this', render: () => cardShell('list', 'You never said this', [
    h('p', { class: 'eyebrow' }, 'INFERRED · NOT STATED'),
    h('h2', { class: 'card__h' }, 'You never said this'),
    h('ul', { class: 'rows rows--why' }, inf.map((p) => claimRow(p.claim, { conf: true, reason: p.reason }))),
  ], 'p. 3') });
  else if (plan.card !== 'inferred') cards.push({ id: 'unlock', label: 'Unlock its guesses', render: () => cardShell('list', 'Unlock its guesses', [
    h('p', { class: 'eyebrow' }, 'REDACTED · ' + (sum.remembered ? 'MEMORY ONLY' : 'NO GUESSES')),
    h('h2', { class: 'card__h' }, 'What did it guess?'),
    h('p', { class: 'lead' }, 'This file only shows what your AI saved. Its guesses about you are not in it.'),
    plan.modelCount ? h('p', { class: 'lead' }, plan.modelCount + (plan.modelCount === 1 ? ' guess came' : ' guesses came') + ' from a model reading your export, not from your AI. See Review.') : null,
    h('p', { class: 'small' }, '1. Open a new chat with the prompt. 2. Copy the reply. 3. Add it here.'),
    openInButtons(),
    h('div', { class: 'chain__cycle' },
      h('button', { type: 'button', class: 'btn btn--ghost', onclick: (e) => { e.stopPropagation(); copyPrompt(e.currentTarget); } }, 'Copy the prompt'),
      h('button', { type: 'button', class: 'btn btn--primary', onclick: (e) => { e.stopPropagation(); go('add'); } }, '+ Add reply')),
  ], 'p. 3') });

  const ins = insightPicks(claims, state.sources);
  if (ins.length) cards.push({ id: 'insights', label: 'What it sees in you', render: () => cardShell('list', 'What it sees in you', [
    h('p', { class: 'eyebrow' }, 'PATTERNS \u00b7 NOT FACTS'),
    h('h2', { class: 'card__h' }, 'What it sees in you'),
    h('ul', { class: 'rows rows--ins' }, ins.map((c) => insightRow(c))),
    h('p', { class: 'small ins__note' }, 'A read of patterns from your chats \u2014 not a diagnosis. Mark it Wrong in Review if it misses.'),
  ], 'p. 4') });

  if (state.profiles.length) cards.push({ id: 'personality', label: "Your AI's read on you", render: () => personalityCard(state.profiles[0]) });

  const chains = topChains(claims, 3);
  if (chains.length) cards.push({ id: 'chain', label: 'How it got there', render: () => chainCard(chains) });

  const rem = topBy(claims, (c) => c.basis === 'remembered', (c) => c.confidence, 4);
  if (rem.length) cards.push({ id: 'remembered', label: 'It wrote this down', render: () => cardShell('list', 'It wrote this down', [
    h('p', { class: 'eyebrow' }, 'SAVED IN MEMORY · ' + sum.remembered + ' ITEMS'),
    h('h2', { class: 'card__h' }, 'It wrote this down'),
    rem.length ? h('ul', { class: 'rows' }, rem.map((c) => claimRow(c, {}))) : empty('Nothing saved in memory. It forgets you between chats.'),
  ], 'p. 4') });

  const contra = findContradictions(claims).slice(0, 3);
  if (contra.length) cards.push({ id: 'mind', label: 'It changed its mind', render: () => cardShell('mind', 'It changed its mind', [
    h('p', { class: 'eyebrow' }, 'CONTRADICTIONS · ' + findContradictions(claims).length),
    h('h2', { class: 'card__h' }, 'It changed its mind'),
    contra.length ? h('ul', { class: 'flips' }, contra.map((x) => h('li', { class: 'flip' },
      h('span', { class: 'flip__pred' }, x.predicate.replace(/_/g, ' ')),
      h('span', { class: 'flip__old' }, x.old.object), h('span', { class: 'flip__arrow', 'aria-label': 'then' }, '↓'),
      h('span', { class: 'flip__new' }, x.new.object),
      h('span', { class: 'flip__when' }, monthYear(x.old.last_seen) + ' → ' + monthYear(x.new.last_seen))))) : empty('No contradictions. Your AI never changed its story. Yet.'),
  ], 'p. 5') });

  const cplan = creepyPlan(claims, state.sources, Object.keys(state.creepy));
  if (cplan.length) cards.push({ id: 'creepy', label: 'The creepiest guess', render: () => creepyCard(cplan) });

  const per = assistantStats(claims);
  if (per.length > 1) cards.push({ id: 'best', label: 'Which AI knows you best', render: () => {
    const scored = per.slice().sort((a, b) => (acc.reviewed ? (b.accuracy.score || 0) - (a.accuracy.score || 0) : b.claims - a.claims));
    const win = scored[0];
    const max = Math.max(...per.map((p) => p.claims));
    return cardShell('best', 'Which AI knows you best', [
      h('p', { class: 'eyebrow' }, 'WHICH AI KNOWS YOU BEST'),
      h('p', { class: 'winner' }, name(win.assistant)),
      h('p', { class: 'lead' }, acc.reviewed ? 'is right most often.' : 'holds the most about you.'),
      h('ul', { class: 'bars' }, per.map((p) => h('li', { class: 'barrow' },
        h('span', { class: 'barrow__name' }, name(p.assistant)),
        h('span', { class: 'barrow__track' }, h('span', { class: 'barrow__fill', style: 'width:' + Math.round(p.claims / max * 100) + '%' })),
        h('span', { class: 'barrow__n' }, p.claims + (p.accuracy.score !== null ? ' · ' + pct(p.accuracy.score) : ''))))),
      h('p', { class: 'small' }, acc.reviewed ? 'Claims · accuracy of reviewed claims.' : 'Claims held. Review them to see who is right.'),
    ], 'p. 7');
  } });

  cards.push({ id: 'accuracy', label: 'Accuracy', render: () => acc.reviewed ? cardShell('acc', 'Accuracy', [
    h('p', { class: 'eyebrow' }, 'ACCURACY · ' + acc.reviewed + ' REVIEWED'),
    h('p', { class: 'bignum bignum--pct' }, Math.round(acc.score * 100), h('span', null, '%')),
    h('p', { class: 'lead' }, 'of what your AI thinks it knows about you is right.'),
    h('ul', { class: 'legend' },
      h('li', null, h('i', { class: 'dot dot--right' }), h('b', null, String(acc.right)), ' right'),
      h('li', null, h('i', { class: 'dot dot--wrong' }), h('b', null, String(acc.wrong)), ' wrong'),
      h('li', null, h('i', { class: 'dot dot--outdated' }), h('b', null, String(acc.outdated)), ' outdated')),
  ], 'p. 8') : cardShell('acc', 'Accuracy locked', [
    h('p', { class: 'eyebrow' }, 'ACCURACY'),
    h('p', { class: 'bignum bignum--lock' }, '??', h('span', null, '%')),
    h('p', { class: 'lead' }, 'Mark claims right, wrong or outdated to unlock your score.'),
    h('button', { type: 'button', class: 'btn btn--primary', onclick: (e) => { e.stopPropagation(); go('review'); } }, 'Review ' + claims.length + ' claims'),
  ], 'p. 8') });

  cards.push({ id: 'archetype', label: 'Your archetype', render: () => {
    const cats = {};
    claims.forEach((c) => { cats[c.category] = (cats[c.category] || 0) + 1; });
    const top = Object.entries(cats).sort((a, b) => b[1] - a[1]).slice(0, 3);
    return cardShell('arch', 'Your archetype', [
      h('p', { class: 'eyebrow' }, 'YOUR ARCHETYPE'),
      h('h2', { class: 'arch__name' }, arch.name),
      h('p', { class: 'lead' }, arch.blurb),
      h('ul', { class: 'tags' }, top.map(([k, n]) => h('li', { class: 'tag' }, k + ' ×' + n))),
      stamp('CONFIDENTIAL', 'stamp--arch'),
      h('div', { class: 'card__actions' },
        h('button', { type: 'button', class: 'btn btn--primary', onclick: (e) => { e.stopPropagation(); go('share'); } }, 'Make share card'),
        h('button', { type: 'button', class: 'btn btn--ghost', onclick: (e) => { e.stopPropagation(); go('review'); } }, 'Review claims')),
    ], 'p. 9');
  } });
  return cards;
}

// ---------------------------------------------------------------- usage cards (docs/SPEC.md "You & your AI in 2026")

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmtN = (n) => Number(n || 0).toLocaleString('en-US');
const capital = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);
function dayLabel(iso) { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ''); return m ? MONTH_NAMES[Number(m[2]) - 1] + ' ' + Number(m[3]) : ''; }

// A bar chart of plain divs. labels: [[index, text], ...] drawn under the bars. peak: index drawn in red.
function barChart(values, opts) {
  const max = Math.max(...values, 0);
  const anim = !reduceMotion();
  const cols = values.map((v, i) => h('span', { class: 'uchart__col' },
    h('i', { class: 'uchart__bar' + (i === opts.peak ? ' is-peak' : '') + (anim ? ' is-anim' : ''), style: 'height:' + (v > 0 && max > 0 ? Math.max(3, Math.round(v / max * 100)) : 0) + '%' })));
  return h('div', { class: 'uwrap' },
    h('div', { class: 'uchart', role: 'img', 'aria-label': opts.aria }, cols),
    h('div', { class: 'uchart__axis', 'aria-hidden': 'true', style: 'grid-template-columns:repeat(' + values.length + ',1fr)' },
      (opts.labels || []).map(([i, t]) => h('span', { style: 'grid-column:' + (i + 1) }, t))));
}

function usageCards(u) {
  const cards = [];
  const t = u.totals, eyebrow = (s) => h('p', { class: 'eyebrow' }, s + ' · ' + (u.scope === 'all' ? 'ALL TIME' : u.year));
  const add = (id, label, body) => cards.push({ id, label, render: () => cardShell('list', label, [eyebrow(label.toUpperCase()), ...body], 'USAGE') });

  const c = u.clock, total = c.byHour.reduce((a, b) => a + b, 0);
  if (total) {
    const wd = c.byWeekday.indexOf(Math.max(...c.byWeekday));
    add('u-clock', 'Your AI clock', [
      h('h2', { class: 'uh' }, 'You ask most at ' + hourLabel(c.peakHour)),
      barChart(c.byHour, { peak: c.peakHour, aria: 'Messages by hour of day. Peak at ' + hourLabel(c.peakHour) + '.', labels: [[0, '0'], [6, '6'], [12, '12'], [18, '18']] }),
      h('p', { class: 'lead' }, pct(c.lateShare) + ' of your messages come between midnight and 5 a.m.'),
      h('p', { class: 'small' }, 'Busiest weekday: ' + WEEKDAYS[wd] + '.'),
    ]);
  }

  if (t && t.userMessages) {
    const row = (k, v) => h('li', null, h('span', { class: 'ustats__k' }, k), h('span', { class: 'ustats__v' }, v));
    const lc = t.longestConversation;
    add('u-numbers', 'The numbers', [
      h('h2', { class: 'uh' }, 'The numbers'),
      h('ul', { class: 'ustats' },
        row('Chats', fmtN(t.conversations)),
        row('Your messages', fmtN(t.userMessages)),
        row('Words, you / it', fmtN(t.userWords) + ' / ' + fmtN(t.assistantWords)),
        row('Active days', fmtN(t.activeDays)),
        t.longestStreak && t.longestStreak.days ? row('Longest streak', t.longestStreak.days + (t.longestStreak.days === 1 ? ' day' : ' days')) : null,
        t.busiestDay ? row('Busiest day', dayLabel(t.busiestDay.day) + ' · ' + t.busiestDay.messages) : null,
        lc ? row('Longest chat', [lc.messages + ' msgs ', redact(clip(lc.title, 22))]) : null,
        t.models && t.models.length ? row('Models', t.models.map((m) => m.model + ' ' + pct(m.share)).join(', ')) : null),
    ]);
  }

  if (u.repeat) {
    const r = u.repeat;
    add('u-repeat', 'The question you kept asking', [
      h('h2', { class: 'uh' }, 'The question you kept asking'),
      h('p', { class: 'lead' }, 'You asked a version of this ' + r.count + ' times, across ' + r.months + (r.months === 1 ? ' month.' : ' months.')),
      redact(r.example, { tap: true }),
      h('p', { class: 'hint' }, 'Tap the bar to reveal'),
    ]);
  }

  if (u.trust) {
    const tr = u.trust, labels = ['believer', 'checker', 'debater'];
    const blurb = { believer: 'You mostly take the first answer.', checker: 'You check it now and then.', debater: 'You argue with it.' }[tr.label];
    const row = (k, v) => h('li', null, h('span', { class: 'ustats__k' }, k), h('span', { class: 'ustats__v' }, v));
    add('u-trust', 'Trust meter', [
      h('h2', { class: 'uh' }, 'You are a ' + tr.label),
      h('div', { class: 'utrust', role: 'img', 'aria-label': 'Trust meter: ' + tr.label }, labels.map((k) => h('span', { class: 'utrust__seg' + (k === tr.label ? ' is-on' : '') }, capital(k)))),
      h('p', { class: 'lead' }, blurb),
      h('ul', { class: 'ustats' },
        row('Pushback', tr.pushbackPer100 + ' per 100 messages'),
        tr.regens + tr.edits > 0 ? row('Regenerated', fmtN(tr.regens)) : null,
        tr.regens + tr.edits > 0 ? row('Edited', fmtN(tr.edits)) : null),
    ]);
  }

  const m = u.manners;
  if (m && (m.pleasePer100 || m.thanksPer100 || m.sorryPer100)) {
    const initials = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'].map((x, i) => [i, x]);
    add('u-manners', 'Manners', [
      h('h2', { class: 'uh' }, m.dropped ? 'You stopped saying thanks.' : 'Please and thanks'),
      h('p', { class: 'lead' }, 'Per 100 messages: ' + m.pleasePer100 + ' please, ' + m.thanksPer100 + ' thanks, ' + m.sorryPer100 + ' sorry.'),
      barChart(m.thanksByMonth, { peak: -1, aria: 'Thanks per 100 messages, by month', labels: initials }),
      h('p', { class: 'small' }, 'Thanks per 100 messages, by month.'),
    ]);
  }

  if (u.night && u.night.length) {
    add('u-night', 'After midnight', [
      h('h2', { class: 'uh' }, 'After midnight'),
      h('p', { class: 'lead' }, 'What you ask about between midnight and 5 a.m.'),
      h('ul', { class: 'rows' }, u.night.map((n) => {
        const ratio = n.dayShare > 0 ? (n.nightShare / n.dayShare).toFixed(1) + '× more at night' : 'only at night';
        // Only a sensitive topic's name is hidden. The size of the effect stays visible.
        return h('li', { class: 'row' }, h('div', { class: 'row__main' },
          h('span', { class: 'row__text' }, n.sensitive ? [h('span', { class: 'chip chip--sens row__topic' }, 'SENSITIVE'), redact(capital(n.cat), { bar: true })] : capital(n.cat)),
          h('span', { class: 'row__why' }, n.nightCount + ' messages after midnight · ' + ratio)));
      })),
    ]);
  }

  const g = u.growth;
  if (g && g.firstMonth && g.firstMonth !== g.lastMonth) {
    // The delegate share is the headline; prompt length is the detail.
    const col = (month, words, del) => h('div', { class: 'ugrow__col' },
      h('span', { class: 'small' }, monthYear(month + '-01')), h('b', { class: 'ugrow__n' }, pct(del)), h('span', { class: 'small' }, 'delegating · ' + words + ' words a prompt'));
    add('u-growth', g.delegateLast > g.delegateFirst ? 'From asking to delegating' : 'How your asking changed', [
      h('h2', { class: 'uh' }, g.delegateLast > g.delegateFirst ? 'From asking to delegating' : 'How your asking changed'),
      h('div', { class: 'ugrow' }, col(g.firstMonth, g.wordsFirst, g.delegateFirst), h('span', { class: 'ugrow__arrow', 'aria-label': 'then' }, '→'), col(g.lastMonth, g.wordsLast, g.delegateLast)),
      barChart(g.byQuarter.map((q) => q.delegate), { peak: -1, aria: 'Share of messages that hand work over, by quarter', labels: [[0, 'Q1'], [1, 'Q2'], [2, 'Q3'], [3, 'Q4']] }),
      h('p', { class: 'small' }, 'Share of messages that hand work over, by quarter.'),
    ]);
  }

  if (u.archetype) {
    cards.push({ id: 'u-habit', label: 'Your AI habit', render: () => cardShell('arch', 'Your AI habit', [
      eyebrow('YOUR AI HABIT'),
      h('h2', { class: 'arch__name' }, u.archetype.label),
      h('p', { class: 'lead' }, u.archetype.why),
      h('p', { class: 'small' }, 'Counted in your browser from ' + (u.assistants || []).map(name).join(' and ') + '. Nothing was uploaded.'),
      stamp('CONFIDENTIAL', 'stamp--arch'),
    ], 'USAGE') });
  }
  return cards;
}

// ---------------------------------------------------------------- impression cards (docs/SPEC.md "Quick impression")

const IMP_FOOT = "Your AI's impression. Drop your export for real counts.";
const impStamp = () => stamp('IMPRESSION · NOT COUNTED', 'stamp--imp');
const impSens = (s) => s && s !== 'none';
const sureLine = (c) => h('p', { class: 'small' }, 'It is ' + pct(c) + ' sure. This is a guess.');

function impressionCards(imp) {
  const cards = [];
  const who = name(imp.assistant).toUpperCase();
  const add = (id, label, body) => cards.push({ id: 'i-' + id, label: label + ' (impression)', render: () => cardShell('list card--imp', label, [
    impStamp(), h('p', { class: 'eyebrow' }, label.toUpperCase() + ' · ' + who + "'S IMPRESSION"), ...body, h('p', { class: 'small imp__foot' }, IMP_FOOT),
  ], 'IMPRESSION') });

  if (imp.clock) add('clock', 'When you show up', [
    h('h2', { class: 'uh' }, capital(imp.clock.when)),
    imp.clock.evidence ? h('p', { class: 'lead' }, imp.clock.evidence) : null,
    sureLine(imp.clock.confidence)]);

  if (imp.repeat) {
    const sens = impSens(imp.repeat.sensitive);
    add('repeat', 'What you keep coming back to', [
      h('h2', { class: 'uh' }, sens ? [h('span', { class: 'chip chip--sens row__topic' }, 'SENSITIVE'), redact(imp.repeat.topic, { bar: true })] : imp.repeat.topic),
      imp.repeat.example ? [h('p', { class: 'small' }, 'It thinks you ask like this:'), redact('“' + imp.repeat.example + '”', { tap: true }), h('p', { class: 'hint' }, 'Tap the bar to reveal')] : null,
      sureLine(imp.repeat.confidence)]);
  }

  if (imp.trust) {
    const labels = ['believer', 'checker', 'debater'];
    const blurb = { believer: 'It thinks you mostly take the first answer.', checker: 'It thinks you check its answers now and then.', debater: 'It thinks you argue with it.' }[imp.trust.label];
    add('trust', 'Trust meter', [
      h('h2', { class: 'uh' }, 'It sees a ' + imp.trust.label),
      h('div', { class: 'utrust', role: 'img', 'aria-label': 'Trust meter, its impression: ' + imp.trust.label }, labels.map((k) => h('span', { class: 'utrust__seg' + (k === imp.trust.label ? ' is-on' : '') }, capital(k)))),
      h('p', { class: 'lead' }, imp.trust.evidence || blurb),
      sureLine(imp.trust.confidence)]);
  }

  if (imp.manners) add('manners', 'Manners', [
    h('h2', { class: 'uh' }, 'It finds you ' + imp.manners.label),
    imp.manners.evidence ? h('p', { class: 'lead' }, imp.manners.evidence) : null,
    sureLine(imp.manners.confidence)]);

  if (imp.night_topics && imp.night_topics.length) add('night', 'After midnight', [
    h('h2', { class: 'uh' }, 'After midnight'),
    h('p', { class: 'lead' }, 'What it thinks you ask about late at night.'),
    h('ul', { class: 'rows' }, imp.night_topics.map((n) => h('li', { class: 'row' }, h('div', { class: 'row__main' },
      h('span', { class: 'row__text' }, impSens(n.sensitive) ? [h('span', { class: 'chip chip--sens row__topic' }, 'SENSITIVE'), redact(capital(n.topic), { bar: true })] : capital(n.topic))))))]);

  if ((imp.uses && imp.uses.length) || imp.delegation) {
    const d = imp.delegation;
    const trend = d && { more: 'You hand it more work over time.', same: 'You use it the same way over time.', less: 'You hand it less work over time.' }[d.trend];
    add('uses', 'What you use it for', [
      h('h2', { class: 'uh' }, 'What you use it for'),
      imp.uses && imp.uses.length ? h('ul', { class: 'ubars' }, imp.uses.map((u) => h('li', null,
        h('span', { class: 'ubars__k' }, capital(u.use)),
        h('span', { class: 'ubars__track', role: 'img', 'aria-label': 'About ' + pct(u.share) }, h('i', { style: 'width:' + pct(u.share) })),
        h('span', { class: 'ubars__v' }, '~' + pct(u.share))))) : null,
      d ? h('p', { class: 'lead' }, trend) : null,
      d && (d.from || d.to) ? h('p', { class: 'small' }, (d.from ? 'Before: ' + d.from : '') + (d.from && d.to ? ' → ' : '') + (d.to ? 'Now: ' + d.to : '')) : null,
      h('p', { class: 'small' }, 'The shares are rough.')]);
  }

  if (imp.habit_label) cards.push({ id: 'i-habit', label: 'Your AI habit (impression)', render: () => cardShell('arch card--imp', 'Your AI habit', [
    impStamp(),
    h('p', { class: 'eyebrow' }, 'YOUR AI HABIT · ' + who + "'S IMPRESSION"),
    h('h2', { class: 'arch__name' }, imp.habit_label.label),
    imp.habit_label.why ? h('p', { class: 'lead' }, imp.habit_label.why) : null,
    imp.style ? h('p', { class: 'small' }, 'Your prompts: ' + imp.style) : null,
    imp.blind_spot ? h('p', { class: 'small' }, 'A habit you may not see: ' + imp.blind_spot) : null,
    h('p', { class: 'small imp__foot' }, IMP_FOOT),
  ], 'IMPRESSION') });
  return cards;
}

// One card: the impression next to the count. With several assistants it uses the first impression.
function compareCards(imp, usage) {
  const rows = compareImpression(imp, usage);
  if (!rows.length) return [];
  const KEY = { clock: 'When', trust: 'Trust', manners: 'Manners', habit: 'Habit' };
  const agreed = rows.filter((r) => r.agree).length;
  return [{ id: 'u-compare', label: "Your AI's impression vs. the count", render: () => cardShell('list card--imp', "Your AI's impression vs. the count", [
    impStamp(),
    h('p', { class: 'eyebrow' }, "IMPRESSION VS. COUNT · " + name(imp.assistant).toUpperCase()),
    h('h2', { class: 'uh' }, agreed + ' of ' + rows.length + ' match'),
    h('ul', { class: 'ucmp' }, rows.map((r) => h('li', { class: 'ucmp__row' + (r.agree ? ' is-yes' : ' is-no') },
      h('span', { class: 'ucmp__mark', role: 'img', 'aria-label': r.agree ? 'Matches the count' : 'Does not match the count' }, r.agree ? '✓' : '✗'),
      h('span', { class: 'ucmp__body' },
        h('b', { class: 'ucmp__k' }, KEY[r.key]),
        h('span', null, 'Its impression: ' + capital(r.said)),
        h('span', null, 'Counted: ' + r.counted))))),
    h('p', { class: 'small imp__foot' }, 'The impression is its guess. The count is exact.'),
  ], 'IMPRESSION VS. COUNT') }];
}

// Wrapped card: MBTI, Enneagram, and the two highest and the lowest Big Five traits.
function personalityCard(p) {
  const traits = BIG_FIVE.filter((t) => p.big_five[t]).sort((a, b) => p.big_five[b].score - p.big_five[a].score || BIG_FIVE.indexOf(a) - BIG_FIVE.indexOf(b));
  const shown = traits.length <= 3 ? traits : traits.slice(0, 2).concat(traits[traits.length - 1]);
  const short = (t) => traitLabel(t).replace(' (stress sensitivity)', '');
  const bars = shown.map((t) => h('li', { class: 'pmini' },
    h('span', { class: 'pmini__name' }, short(t)),
    h('span', { class: 'pmini__track' }, bigFiveBar(t, p.big_five[t], traitLabel(t))),
    h('span', { class: 'pmini__n' }, String(p.big_five[t].score))));
  return cardShell('list', "Your AI's read on you", [
    h('p', { class: 'eyebrow' }, 'PERSONALITY \u00b7 ' + name(p.assistant).toUpperCase()),
    h('h2', { class: 'card__h' }, "Your AI's read on you"),
    (p.mbti && p.mbti.type) || p.enneagram ? h('div', { class: 'pcard__ids' },
      p.mbti && p.mbti.type ? h('div', null, h('span', { class: 'ptype__big', 'aria-label': 'MBTI ' + p.mbti.type.split('').join(' ') }, p.mbti.type), h('span', { class: 'small' }, 'MBTI \u00b7 for fun')) : null,
      p.enneagram ? h('div', null, h('span', { class: 'ptype__big' }, ennLabel(p.enneagram)), h('span', { class: 'small' }, 'Enneagram')) : null) : null,
    bars.length ? h('ul', { class: 'pminis' }, bars) : null,
    h('p', { class: 'small' }, 'A guess from your chats, not a validated test.'),
  ], 'p. 4');
}

function viewWrapped() {
  const cards = buildCards();
  if (state.storyIndex >= cards.length) state.storyIndex = 0;
  const bars = h('div', { class: 'story__bars', role: 'presentation' }, cards.map(() => h('span', { class: 'bar' }, h('i'))));
  const stage = h('div', { class: 'story__stage', 'aria-live': 'polite' });
  const counter = h('p', { class: 'sr-only', 'aria-live': 'polite' });
  const prev = h('button', { type: 'button', class: 'story__nav story__nav--prev', 'aria-label': 'Previous card', onclick: (e) => { e.stopPropagation(); step(-1); } }, '‹');
  const next = h('button', { type: 'button', class: 'story__nav story__nav--next', 'aria-label': 'Next card', onclick: (e) => { e.stopPropagation(); step(1); } }, '›');
  const story = h('div', { class: 'story', tabindex: 0, role: 'group', 'aria-roledescription': 'story', 'aria-label': 'Your year-end dossier. Arrow keys or tap to move.' }, bars, stage, counter);
  let dir = 1;

  function show() {
    const i = state.storyIndex;
    stage.textContent = '';
    const el = cards[i].render();
    el.classList.add(dir > 0 ? 'enter-next' : 'enter-prev');
    stage.append(el);
    fitCard(el);
    // Refit when the card changes itself (reveal, "Next chain", "Not creepy? Next").
    if (typeof MutationObserver !== 'undefined') {
      new MutationObserver(() => requestAnimationFrame(() => fitCard(el)))
        .observe(el, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-pressed', 'class'] });
    }
    Array.from(bars.children).forEach((b, k) => b.classList.toggle('is-done', k <= i));
    prev.disabled = i === 0;
    next.disabled = i === cards.length - 1;
    counter.textContent = 'Card ' + (i + 1) + ' of ' + cards.length + '. ' + cards[i].label;
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('resize', () => { const el = stage.firstElementChild; if (el) fitCard(el); });
  }
  function step(d) {
    const n = Math.min(cards.length - 1, Math.max(0, state.storyIndex + d));
    if (n === state.storyIndex) return;
    dir = d; state.storyIndex = n; show();
  }
  let down = null, swiped = false;
  story.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; swiped = false; });
  story.addEventListener('pointerup', (e) => {
    if (!down) return;
    const dx = e.clientX - down.x, dy = e.clientY - down.y;
    down = null;
    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.4) { swiped = true; step(dx < 0 ? 1 : -1); }
  });
  story.addEventListener('click', (e) => {
    if (swiped) { swiped = false; return; }
    if (e.target.closest('button, a, input, select, textarea, summary')) return;
    const r = story.getBoundingClientRect();
    step((e.clientX - r.left) / r.width < 0.3 ? -1 : 1);
  });
  show();
  const wrap = h('div', { class: 'story-wrap' }, h('div', { class: 'story-frame' }, story, prev, next),
    h('p', { class: 'story-help' }, 'Tap or use ← → to flip through. Screenshot any card to share it.'));
  return {
    el: wrap,
    onKey(e) {
      if (e.key === 'ArrowRight' || (e.key === ' ' && !e.target.closest('button')) || e.key === 'PageDown') { e.preventDefault(); step(1); }
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); step(-1); }
      else if (e.key === 'Home') { e.preventDefault(); dir = -1; state.storyIndex = 0; show(); }
      else if (e.key === 'End') { e.preventDefault(); dir = 1; state.storyIndex = cards.length - 1; show(); }
    },
  };
}

// ---------------------------------------------------------------- graph

const KIND_COLOR = { self: '#f1ead4', person: '#e8b04b', place: '#52b8a8', organization: '#8296e8', topic: '#e07a68', trait: '#b992e0' };
const SENS_RED = '#e0412f';
const catColor = (cat) => CATEGORY_COLOR[cat] || CATEGORY_COLOR.other;
function catDot(cat) { return h('i', { class: 'cdot', style: 'background:' + catColor(cat), title: cat, 'aria-hidden': 'true' }); }

// Shrink a Wrapped card's type scale (--u) in 5% steps, down to 70%, until its body stops overflowing.
// Every size in a card is a multiple of --u, so the whole card scales together.
function fitCard(card) {
  const body = card && card.querySelector('.card__body');
  if (!body || card.classList.contains('card--cover')) return;
  const cq = typeof CSS !== 'undefined' && CSS.supports && CSS.supports('container-type: size');
  const set = (s) => card.style.setProperty('--u', cq ? 'calc(1cqw * ' + s + ')' : (4 * s) + 'px');
  const s = fitScaleFor((x) => { set(x); return body.scrollHeight > body.clientHeight + 1; });
  set(s);
}

function appendKids(el, ...kids) { el.append(...kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false)); }

function filteredClaims() { return applyGraphFilters(state.claims, state.gf).filter((c) => !isNonClaim(c)); }

const EXP_KEY = 'aidossier.graph.expanded.v1.';
function loadExpanded() {
  try {
    const v = JSON.parse(store('get', EXP_KEY + caseNumber(state.claims)) || '[]');
    return new Set((Array.isArray(v) ? v : []).filter((c) => CATEGORIES.includes(c)));
  } catch (e) { return new Set(); }
}
function saveExpanded(set) { store('set', EXP_KEY + caseNumber(state.claims), JSON.stringify(Array.from(set))); }

function viewGraphTab() {
  const canvas = h('canvas', { class: 'graph__canvas', role: 'img', 'aria-label': 'Interactive graph of claims about you, grouped by category. Use the node list below for keyboard access.' });
  const panel = h('aside', { class: 'graph__panel', 'aria-live': 'polite' });
  const legendHost = h('ul', { class: 'graph__legend', 'aria-label': 'Categories' });
  const tip = h('div', { class: 'graph__tip', role: 'tooltip', hidden: true });
  const stageEl = h('div', { class: 'graph__stage' }, canvas, tip,
    h('div', { class: 'graph__zoom' },
      h('button', { type: 'button', class: 'iconbtn', 'aria-label': 'Zoom in', onclick: () => zoomBy(1.3) }, '+'),
      h('button', { type: 'button', class: 'iconbtn', 'aria-label': 'Zoom out', onclick: () => zoomBy(1 / 1.3) }, '−'),
      h('button', { type: 'button', class: 'iconbtn', 'aria-label': 'Fit graph to screen', onclick: () => { userView = false; fitTick = 0; kick(0); } }, '▣')));
  const listHost = h('details', { class: 'nodelist' }, h('summary', null, 'Node list (keyboard)'), h('div', { class: 'nodelist__body' }));

  const fid = caseNumber(state.claims);
  if (!state.gexp || state.gexpFor !== fid) { state.gexp = loadExpanded(); state.gexpFor = fid; }
  const expanded = state.gexp;

  // filters
  const mkSel = (label, key, options) => {
    const s = h('select', { class: 'field field--sm', 'aria-label': label, onchange: () => { state.gf[key] = s.value; reload(); } },
      h('option', { value: '' }, 'All ' + label.toLowerCase()), options.map(([v, t]) => h('option', { value: v, selected: state.gf[key] === v }, t)));
    return s;
  };
  const used = (k) => Array.from(new Set(state.claims.flatMap((c) => (k === 'assistants' ? c.assistants : [c[k]])))).filter(Boolean);
  const hide = h('input', { type: 'checkbox', id: 'hidesens', checked: state.gf.hideSensitive, onchange: () => { state.gf.hideSensitive = hide.checked; reload(); } });
  let allReason = false;
  const reasonAll = h('button', { type: 'button', class: 'btn btn--ghost btn--sm', 'aria-pressed': 'false', onclick: () => { allReason = !allReason; paintReasonBtn(); redraw(); } });
  const paintReasonBtn = () => {
    const n = edges.filter((e) => e.kind === 'inference').length;
    reasonAll.textContent = allReason ? 'Top reasoning only' : 'All reasoning (' + n + ')';
    reasonAll.setAttribute('aria-pressed', String(allReason));
    reasonAll.hidden = n <= MAX_REASON_EDGES;
  };
  const reasonBox = h('input', { type: 'checkbox', id: 'reasononly', checked: state.gf.reasoning, onchange: () => { state.gf.reasoning = reasonBox.checked; reload(); } });
  const filters = h('div', { class: 'filters' },
    mkSel('Assistants', 'assistant', used('assistants').map((a) => [a, name(a)])),
    mkSel('Basis', 'basis', BASES.filter((b) => used('basis').includes(b)).map((b) => [b, b])),
    mkSel('Categories', 'category', CATEGORIES.filter((c) => used('category').includes(c)).map((c) => [c, c])),
    h('label', { class: 'check', for: 'hidesens' }, hide, 'Hide sensitive'),
    h('label', { class: 'check', for: 'reasononly' }, reasonBox, 'Show reasoning only'),
    h('span', { class: 'filters__btns' }, reasonAll,
      h('button', { type: 'button', class: 'btn btn--ghost btn--sm', onclick: () => setAll(true) }, 'Expand all'),
      h('button', { type: 'button', class: 'btn btn--ghost btn--sm', onclick: () => setAll(false) }, 'Collapse all')));

  const root = h('div', { class: 'graphview' }, filters, h('div', { class: 'graph' }, h('div', { class: 'graph__main' }, stageEl, legendHost), panel), listHost);

  // ---- simulation state
  const ctx = canvas.getContext('2d');
  let nodes = [], edges = [], byId = new Map(), alpha = 0, raf = 0, W = 300, H = 300, dpr = 1;
  const view = { x: 0, y: 0, k: 1 };
  let userView = false, selected = null, hover = null, hoverEdge = null, dragging = null, alive = true, fitTick = 0;

  const pinned = (n) => n.kind === 'self' || n.kind === 'category';

  // Seed layout: You at the centre, hubs on a ring, children fanned outward around their parent.
  function layout(list) {
    const hubs = list.filter((n) => n.kind === 'category');
    const kids = new Map();
    for (const n of list) if (n.parent) { if (!kids.has(n.parent)) kids.set(n.parent, []); kids.get(n.parent).push(n); }
    for (const n of list) n.off = null;
    // child circle radius per hub: a fan up to 12 children, one or two full rings above
    const plan = (m) => {
      const n1 = m > 24 ? Math.round(m * 0.6) : m, r1 = Math.max(110, (n1 * 28) / (2 * Math.PI));
      return { n1, r1, r2: m > 24 ? Math.max(r1 + 60, ((m - n1) * 28) / (2 * Math.PI)) : 0 };
    };
    const rout = (m) => { if (m <= 12) return Math.max(120, 26 * Math.sqrt(m)); const q = plan(m); return (q.r2 || q.r1) + 14; };
    let maxOut = 0;
    for (const hb of hubs) { hb.rout = hb.expanded ? rout((kids.get(hb.id) || []).length) : 0; maxOut = Math.max(maxOut, hb.rout); }
    const R = (Math.max(150, hubs.length * 21) + maxOut * 0.5) * ringScale(W, H);
    const pos = new Map([['you', { x: 0, y: 0, a: 0 }]]);
    hubs.forEach((n, i) => {
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / Math.max(1, hubs.length), rr = R + n.rout * 0.5;
      pos.set(n.id, { x: Math.cos(a) * rr, y: Math.sin(a) * rr, a });
    });
    for (const [parent, arr] of kids) {
      const base = (pos.get(parent) || (byId.get(parent) && byId.get(parent).seedA !== undefined ? { a: byId.get(parent).seedA } : { a: 0 })).a;
      const deep = !parent.startsWith('cat:');
      const put = (node, a, rad) => { node.off = { x: Math.cos(a) * rad, y: Math.sin(a) * rad }; node.seedA = a; };
      if (!deep && arr.length > 12) {
        const { n1, r1, r2 } = plan(arr.length);
        arr.forEach((node, k) => {
          if (k < n1) put(node, base + (2 * Math.PI * k) / n1, r1);
          else { const n2 = arr.length - n1; put(node, base + Math.PI / n1 + (2 * Math.PI * (k - n1)) / n2, r2); }
        });
        continue;
      }
      const m = arr.length, rad = deep ? 36 : Math.max(120, 26 * Math.sqrt(m));
      const cap = deep ? 6 : 12;
      let k = 0, ring = 0;
      while (k < arr.length) {
        const mm = Math.min(cap, arr.length - k), rr = rad + (deep ? 24 : 36) * ring;
        const span = mm === 1 ? 0 : Math.min(Math.PI * 1.7, 0.5 * mm + 0.5);
        for (let j = 0; j < mm; j++) put(arr[k + j], base + (mm === 1 ? 0 : -span / 2 + (span * j) / (mm - 1)), rr);
        k += mm; ring++;
      }
    }
    return pos;
  }
  function anchorOf(n) {
    if (n.kind === 'self') return { x: 0, y: 0 };
    if (n.kind === 'category') return n.target;
    const p = n.parent && byId.get(n.parent);
    return p && n.off ? { x: p.x + n.off.x, y: p.y + n.off.y } : null;
  }

  function reload(fromToggle) {
    const g = viewGraph(state.claims, state.sources, expanded, state.gf);
    const old = byId;
    const raw = g.nodes.map((n) => Object.assign({}, n, { x: 0, y: 0, vx: 0, vy: 0, deg: 0, r: 5, fixed: false }));
    byId = new Map(raw.map((n) => [n.id, n]));
    const pos = layout(raw);
    nodes = raw;
    for (const n of nodes) {
      const o = old.get(n.id);
      if (n.kind === 'category') n.target = pos.get(n.id);
      if (o) { n.x = o.x; n.y = o.y; continue; }
      if (n.kind === 'self') continue;
      if (n.kind === 'category') { n.x = n.target.x; n.y = n.target.y; continue; }
      const p = n.parent && byId.get(n.parent);
      n.x = (p ? p.x : 0) + (n.off ? n.off.x * 0.02 : 0); n.y = (p ? p.y : 0) + (n.off ? n.off.y * 0.02 : 0);
    }
    edges = g.edges.map((e) => ({ s: byId.get(e.source), t: byId.get(e.target), w: e.weight, label: e.label, kind: e.kind, count: e.count || 1, thin: !!e.thin, claim: e.claim, name: edgeName(e) })).filter((e) => e.s && e.t);
    edges.forEach((e) => { e.s.deg++; e.t.deg++; });
    const cmap = new Map(state.claims.map((c) => [c.id, c.confidence]));
    const byCat = new Map();
    for (const n of nodes) {
      if (n.kind === 'self' || n.kind === 'category' || n.kind === 'more') continue;
      n.conf = Math.max(0, ...n.claims.map((id) => cmap.get(id) || 0));
      if (!byCat.has(n.category)) byCat.set(n.category, []);
      byCat.get(n.category).push(n);
    }
    for (const arr of byCat.values()) { arr.sort((a, b) => b.conf - a.conf); arr.forEach((n, i) => { n.top = i < 8; n.nkids = arr.length; }); }
    nodes.forEach((n) => {
      n.r = n.kind === 'self' ? 9 : n.kind === 'category' ? 20 + Math.min(14, Math.sqrt(n.count) * 2.6)
        : n.kind === 'more' ? 9 : 3.5 + Math.min(4, n.claims.length * 0.6);
      if (n.kind === 'category') n.rg = n.expanded ? (n.rout || 100) + 36 : n.r * 1.9;
    });
    if (selected && !byId.has(selected)) selected = null;
    userView = false;
    kick(fromToggle ? 0.6 : 1);
    renderLegend();
    renderPanel();
    renderList();
    paintReasonBtn();
    if (reduceMotion() || !fromToggle) {
      // first render, filter change, or reduced motion: seed at the anchors, settle now, fit once
      for (const n of nodes) { if (!old.has(n.id)) { const an = anchorOf(n); if (an) { n.x = an.x; n.y = an.y; } } }
      for (let i = 0; i < 200; i++) tick();
      alpha = 0; fitNow(); draw();
    } else fitNow();
  }

  function tick() {
    const n = nodes.length, a = alpha;
    for (let i = 0; i < n; i++) {
      const p = nodes[i];
      for (let j = i + 1; j < n; j++) {
        const q = nodes[j];
        if (pinned(p) && pinned(q)) continue;
        let dx = q.x - p.x, dy = q.y - p.y, d2 = dx * dx + dy * dy;
        if (d2 > 90000) continue;
        if (d2 < 25) { const s = ((i * 31 + j * 17) % 628) / 100; dx = Math.cos(s) * 5; dy = Math.sin(s) * 5; d2 = 25; }
        const d = Math.sqrt(d2), f = (900 * (0.25 + a)) / d2, fx = dx / d * f, fy = dy / d * f;
        if (!pinned(p)) { p.vx -= fx; p.vy -= fy; }
        if (!pinned(q)) { q.vx += fx; q.vy += fy; }
      }
    }
    for (const e of edges) {
      if (pinned(e.s) || pinned(e.t) || e.kind === 'inference') continue;
      const dx = e.t.x - e.s.x, dy = e.t.y - e.s.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
      const f = (d - (40 + e.s.r + e.t.r)) * 0.02, fx = dx / d * f, fy = dy / d * f;
      e.s.vx += fx; e.s.vy += fy; e.t.vx -= fx; e.t.vy -= fy;
    }
    for (const p of nodes) {
      if (pinned(p) || p.fixed) continue;
      for (const q of nodes) {
        if (q.kind !== 'category' || q.id === p.parent) continue;
        const dx = p.x - q.x, dy = p.y - q.y, d = Math.hypot(dx, dy) || 1, lim = (q.expanded ? q.rg * 0.85 : q.rg) + 10;
        if (d < lim) { p.vx += (dx / d) * (lim - d) * 0.3; p.vy += (dy / d) * (lim - d) * 0.3; }
      }
    }
    for (const p of nodes) {
      if (p.fixed) { p.vx = 0; p.vy = 0; continue; }
      const an = anchorOf(p);
      if (pinned(p)) { if (an) { p.x += (an.x - p.x) * 0.2; p.y += (an.y - p.y) * 0.2; } continue; }
      if (an) { p.vx += (an.x - p.x) * 0.05; p.vy += (an.y - p.y) * 0.05; }
      p.vx *= 0.72; p.vy *= 0.72;
      p.x += p.vx; p.y += p.vy;
    }
    alpha *= 0.975;
  }

  function bounds() {
    return fitBox(nodes.map((n) => {
      const lab = n.kind !== 'self' && n.kind !== 'category' && (n.kind === 'more' || n.nkids <= 15 || n.top) ? Math.min(22, String(n.label).length) * 7.2 + 16 : 0;
      return { x: n.x, y: n.y, r: n.rg || n.r, ll: lab, lr: lab, lu: lab ? 18 : 0, ld: lab ? 18 : 0 };
    }), W, H, 40);
  }
  function fitNow() { if (!nodes.length) return; const b = bounds(); view.k = b.k; view.x = b.x; view.y = b.y; }
  function fitEase() {
    if (userView || !nodes.length) return;
    const b = bounds();
    view.k += (b.k - view.k) * 0.12; view.x += (b.x - view.x) * 0.12; view.y += (b.y - view.y) * 0.12;
  }

  function frame() {
    raf = 0;
    if (!alive) return;
    if (alpha > 0.03 || dragging) { tick(); tick(); if (dragging) alpha = Math.max(alpha, 0.15); }
    if (!userView) { fitEase(); fitTick++; }
    draw();
    if (alpha > 0.03 || dragging || (!userView && fitTick < 60)) raf = requestAnimationFrame(frame);
    else if (!userView) { fitNow(); draw(); }
  }
  function kick(a) { alpha = Math.max(alpha, a); fitTick = 0; if (!raf && alive) raf = requestAnimationFrame(frame); }
  function redraw() { if (!raf && alive) raf = requestAnimationFrame(() => { raf = 0; draw(); }); }

  function neighbors(id) {
    const s = new Set([id]);
    for (const e of edges) { if (e.s.id === id) s.add(e.t.id); if (e.t.id === id) s.add(e.s.id); }
    return s;
  }

  const DEBUG_LABELS = /debugLabels/.test((typeof location !== 'undefined' && location.search) || '');
  const FONT = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
  const SERIF = 'Georgia, "Times New Roman", serif';
  const rgba = (hex, a) => 'rgba(' + [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(',') + ',' + a + ')';
  const colorOf = (n) => (n.kind === 'self' ? KIND_COLOR.self : n.kind === 'category' || n.kind === 'more' ? catColor(n.category) : (KIND_COLOR[n.kind] || catColor(n.category)));
  const sprites = new Map();
  function sprite(color) {
    let c = sprites.get(color);
    if (!c) {
      c = document.createElement('canvas'); c.width = c.height = 64;
      const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, rgba(color, 0.9)); gr.addColorStop(0.25, rgba(color, 0.35)); gr.addColorStop(1, rgba(color, 0));
      g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
      sprites.set(color, c);
    }
    return c;
  }
  // curve control point: a small consistent bend to the left of source -> target
  function ctrl(e) {
    const dx = e.t.x - e.s.x, dy = e.t.y - e.s.y, len = Math.hypot(dx, dy) || 1, b = Math.min(len * 0.12, 36);
    return { x: (e.s.x + e.t.x) / 2 - (dy / len) * b, y: (e.s.y + e.t.y) / 2 + (dx / len) * b };
  }
  const bez = (e, c, t) => { const u = 1 - t; return { x: u * u * e.s.x + 2 * u * t * c.x + t * t * e.t.x, y: u * u * e.s.y + 2 * u * t * c.y + t * t * e.t.y }; };
  const isNamed = (e) => !!e.name && (e.kind === 'fact' || e.kind === 'inference');
  // Edges drawn now: the top reasoning edges plus any touching the hovered or selected node.
  function activeIds() {
    const s = new Set();
    const f = hoverEdge ? null : (hover ? hover.id : selected);
    if (f) s.add(f);
    if (hoverEdge) { s.add(hoverEdge.s.id); s.add(hoverEdge.t.id); }
    return s;
  }
  const shownEdges = () => drawnEdges(edges, activeIds(), allReason);
  function hitEdge(px, py) {
    const w = toWorld(px, py), tol = 6 / view.k;
    let best = null, bd = tol;
    for (const e of shownEdges()) {
      if (!isNamed(e)) continue;
      const c = ctrl(e);
      let prev = e.s;
      for (let i = 1; i <= 14; i++) {
        const q = bez(e, c, i / 14), vx = q.x - prev.x, vy = q.y - prev.y, l2 = vx * vx + vy * vy || 1;
        const u = Math.max(0, Math.min(1, ((w.x - prev.x) * vx + (w.y - prev.y) * vy) / l2));
        const d = Math.hypot(w.x - (prev.x + vx * u), w.y - (prev.y + vy * u));
        if (d < bd) { bd = d; best = e; }
        prev = q;
      }
    }
    return best;
  }

  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const k = view.k, ox = W / 2 + view.x, oy = H / 2 + view.y;
    const sx = (x) => x * k + ox, sy = (y) => y * k + oy;
    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(k, k);
    const focus = hoverEdge ? null : (hover ? hover.id : selected);
    const near = hoverEdge ? new Set([hoverEdge.s.id, hoverEdge.t.id]) : focus ? neighbors(focus) : null;
    const isFocus = (e) => e === hoverEdge || (!!focus && (e.s.id === focus || e.t.id === focus));
    ctx.lineCap = 'round';
    // regions: glow, contour rings, sensitive arc
    for (const p of nodes) {
      if (p.kind !== 'category') continue;
      ctx.globalAlpha = near && !near.has(p.id) ? 0.35 : 1;
      const col = catColor(p.category), R = p.rg;
      const gr = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, R);
      gr.addColorStop(0, rgba(col, p.expanded ? 0.2 : 0.34)); gr.addColorStop(0.55, rgba(col, p.expanded ? 0.07 : 0.12)); gr.addColorStop(1, rgba(col, 0));
      ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(p.x, p.y, R, 0, 6.2832); ctx.fill();
      ctx.strokeStyle = rgba(col, 0.2); ctx.lineWidth = 1 / k;
      for (const f of [0.5, 0.72, 0.94]) { ctx.beginPath(); ctx.arc(p.x, p.y, R * f, 0, 6.2832); ctx.stroke(); }
      if (p.sensitive) {
        ctx.lineWidth = 2.5 / k; ctx.strokeStyle = SENS_RED; ctx.beginPath();
        ctx.arc(p.x, p.y, R * 0.94, -Math.PI / 2, -Math.PI / 2 + 6.2832 * Math.min(1, p.sensitive / p.count)); ctx.stroke();
      }
      if (p.id === selected) { ctx.strokeStyle = '#f1ead4'; ctx.lineWidth = 1.5 / k; ctx.setLineDash([4 / k, 4 / k]); ctx.beginPath(); ctx.arc(p.x, p.y, R, 0, 6.2832); ctx.stroke(); ctx.setLineDash([]); }
    }
    ctx.globalAlpha = 1;
    // edges: curved, gradient from source colour to target colour
    const drawn = shownEdges();
    for (const e of drawn) {
      const c = ctrl(e), hot = isFocus(e), inf = e.kind === 'inference', spoke = !isNamed(e);
      const a = hot ? 0.95 : spoke ? 0.2 : inf ? 0.75 : 0.34;
      const gr = ctx.createLinearGradient(e.s.x, e.s.y, e.t.x, e.t.y);
      if (inf && !hot) { gr.addColorStop(0, 'rgba(224,65,47,' + a + ')'); gr.addColorStop(1, 'rgba(245,160,140,' + a + ')'); }
      else { gr.addColorStop(0, rgba(colorOf(e.s), a)); gr.addColorStop(1, rgba(colorOf(e.t), a)); }
      ctx.strokeStyle = gr; ctx.fillStyle = hot ? '#e8b04b' : 'rgba(245,160,140,0.9)';
      const lw = inf ? 1.3 + Math.min(3, Math.log2(e.count + 1) * 1.0) : hot ? 1.8 : spoke ? 1 : 1.1;
      ctx.lineWidth = (lw + (hot ? 0.5 : 0)) / k;
      ctx.setLineDash(inf ? [6 / k, 4 / k] : spoke ? [3 / k, 5 / k] : []);
      let ex = e.t.x, ey = e.t.y, ux = 0, uy = 0;
      if (inf) {
        ux = e.t.x - c.x; uy = e.t.y - c.y; const d = Math.hypot(ux, uy) || 1; ux /= d; uy /= d;
        ex -= ux * ((e.t.kind === 'category' ? e.t.r : e.t.r) + 3 / k); ey -= uy * ((e.t.kind === 'category' ? e.t.r : e.t.r) + 3 / k);
      }
      ctx.beginPath(); ctx.moveTo(e.s.x, e.s.y); ctx.quadraticCurveTo(c.x, c.y, ex, ey); ctx.stroke();
      ctx.setLineDash([]);
      if (inf) {
        const al = 9 / k + lw / k, aw = 4.5 / k + lw / k * 0.5;
        ctx.fillStyle = hot ? '#e8b04b' : 'rgba(240,120,100,0.95)';
        ctx.beginPath(); ctx.moveTo(ex, ey); ctx.lineTo(ex - ux * al - uy * aw, ey - uy * al + ux * aw); ctx.lineTo(ex - ux * al + uy * aw, ey - uy * al - ux * aw); ctx.closePath(); ctx.fill();
      }
    }
    // nodes: glow sprite plus a small core
    for (const p of nodes) {
      if (p.kind === 'category') continue;
      ctx.globalAlpha = near && !near.has(p.id) ? 0.28 : 1;
      const col = colorOf(p);
      if (p.kind === 'more') {
        ctx.strokeStyle = col; ctx.lineWidth = 1.5 / k; ctx.setLineDash([3 / k, 3 / k]); ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.2832); ctx.stroke(); ctx.setLineDash([]);
      } else {
        const g = p.r * 3.4; ctx.drawImage(sprite(col), p.x - g, p.y - g, g * 2, g * 2);
        ctx.fillStyle = col; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.2832); ctx.fill();
      }
      if (p.id === selected || (hoverEdge && near && near.has(p.id))) { ctx.strokeStyle = '#e0412f'; ctx.lineWidth = 2 / k; ctx.beginPath(); ctx.arc(p.x, p.y, p.r + 4 / k, 0, 6.2832); ctx.stroke(); }
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    // ---- labels in screen space, with collision avoidance
    const boxes = [];
    const hits = (b) => boxes.some((o) => b[0] < o[0] + o[2] && b[0] + b[2] > o[0] && b[1] < o[1] + o[3] && b[1] + b[3] > o[1]);
    for (const p of nodes) { if (p.kind === 'category') continue; const r = p.r * k + 2; boxes.push([sx(p.x) - r, sy(p.y) - r, r * 2, r * 2]); }
    ctx.lineJoin = 'round'; ctx.textBaseline = 'middle';
    const z = Math.min(1.6, Math.max(0.75, Math.sqrt(k)));
    ctx.globalAlpha = 1;
    const you = byId.get('you');
    const lit = (p) => p.id === focus || p.id === selected || (hoverEdge && near && near.has(p.id));
    const items = [], forced = new Map();
    const nodeItem = (p, prio, force) => {
      const text = lit(p) ? p.label : clip(p.label, 22);
      ctx.font = (p.kind === 'self' ? '600 13px ' : '12px ') + FONT;
      const bw = ctx.measureText(text).width, bh = 15, x = sx(p.x), y = sy(p.y), off = p.r * k + (p.kind === 'self' ? 9 : 6);
      const anchors = [{ x: x + off, y, align: 'left' }, { x: x - off, y, align: 'right' },
        { x, y: y - off - bh / 2, align: 'center' }, { x, y: y + off + bh / 2, align: 'center' }];
      items.push({ id: 'n:' + p.id, w: bw, h: bh, priority: prio, anchors, text, font: ctx.font, kind: 'node' });
      if (force) forced.set('n:' + p.id, anchors[0]);
    };
    // region names go first (highest priority); "Health 26", plus "all sensitive" only when every claim is
    for (const p of nodes) {
      if (p.kind !== 'category') continue;
      const rl = regionLabel(p.label, p.count, p.sensitive), z2 = Math.max(1, z);
      const fs = Math.round((p.count >= 10 ? 17 : 15) * z2), cs = Math.round(12 * z2), sm = Math.round(10 * z2);
      ctx.font = 'italic ' + fs + 'px ' + SERIF; const wn = ctx.measureText(p.label).width;
      ctx.font = cs + 'px ' + FONT; const wc = ctx.measureText(String(p.count)).width;
      ctx.font = sm + 'px ' + FONT; const ws = rl.allSensitive ? ctx.measureText('all sensitive').width : 0;
      const x = sx(p.x), y = sy(p.y), rr = p.rg * k, hh = fs + (rl.allSensitive ? sm + 3 : 0), ww = Math.max(wn + 6 + wc, ws);
      const anchors = [{ x, y, align: 'center' }, { x, y: y + rr * 0.6 + hh / 2, align: 'center' }, { x, y: y - rr * 0.6 - hh / 2, align: 'center' }];
      items.push({ id: 'r:' + p.id, w: ww, h: hh, priority: 2000, anchors, kind: 'region', p, rl, fs, cs, sm, wn, wc, ws });
      forced.set('r:' + p.id, anchors[0]);
    }
    if (you) nodeItem(you, 1000, true);
    nodes.filter((p) => p.kind !== 'self' && p.kind !== 'category').forEach((p) => {
      if (lit(p)) nodeItem(p, 900, true);
      else if (p.kind === 'more' || p.nkids <= 15 || p.top || k >= 1.4) nodeItem(p, 100 + (p.conf || 0), false);
    });
    // edge names: pills at t = 0.65, 0.8, 0.5, 0.35 along the curve; they rank below every node label
    const named = drawn.filter(isNamed);
    const showAll = named.length <= 24 || k >= 1.3;
    const plain = (n) => n.kind !== 'category' && n.kind !== 'self';
    const edgeLit = (e) => e === hoverEdge || (plain(e.s) && (e.s.id === focus || e.s.id === selected)) || (plain(e.t) && (e.t.id === focus || e.t.id === selected));
    ctx.font = '11px ' + FONT;
    named.forEach((e, i) => {
      const hot = edgeLit(e);
      if (!hot && !showAll) return;
      const tw = ctx.measureText(e.name).width + 12, c = ctrl(e);
      const anchors = [0.65, 0.8, 0.5, 0.35].map((t) => { const m = bez(e, c, t); return { x: sx(m.x), y: sy(m.y), align: 'center' }; });
      items.push({ id: 'e:' + i, w: tw, h: 18, priority: 10 + (hot ? 5 : 0) + (e.w || 0), anchors, e, hot, kind: 'pill' });
      if (hot) forced.set('e:' + i, anchors[0]);
    });
    const placed = new Map(placeLabels(items, boxes).map((r) => [r.id, r]));
    const draws = [];
    for (const it of items) {
      let r = placed.get(it.id), over = false;
      if (!r) { const f = forced.get(it.id); if (!f) continue; const bx = labelBox(f, it.w, it.h, 0); r = { x: bx[0], y: bx[1], w: it.w, h: it.h, tx: f.x, ty: f.y, align: f.align }; over = true; }
      draws.push({ it, r, over });
    }
    if (DEBUG_LABELS) {
      ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(255,60,60,0.8)'; boxes.forEach((b) => ctx.strokeRect(b[0], b[1], b[2], b[3]));
      ctx.strokeStyle = 'rgba(60,255,120,0.8)'; draws.forEach(({ r }) => ctx.strokeRect(r.x, r.y, r.w, r.h));
    }
    ctx.lineJoin = 'round'; ctx.textBaseline = 'middle';
    draws.sort((a, b) => (a.over ? 1 : 0) - (b.over ? 1 : 0));
    for (const { it, r, over } of draws) {
      if (it.kind === 'region') {
        const p = it.p, top = it.rl.allSensitive ? r.y + it.fs / 2 : r.y + r.h / 2, x0 = r.x + (r.w - (it.wn + 6 + it.wc)) / 2;
        ctx.globalAlpha = near && !near.has(p.id) ? 0.5 : 1; ctx.textAlign = 'left'; ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgba(12,11,9,0.9)';
        ctx.font = 'italic ' + it.fs + 'px ' + SERIF; ctx.strokeText(p.label, x0, top); ctx.fillStyle = '#f6f0da'; ctx.fillText(p.label, x0, top);
        ctx.font = it.cs + 'px ' + FONT; ctx.strokeText(String(p.count), x0 + it.wn + 6, top); ctx.fillStyle = '#d6cfb6'; ctx.fillText(String(p.count), x0 + it.wn + 6, top);
        if (it.rl.allSensitive) {
          ctx.font = it.sm + 'px ' + FONT; ctx.textAlign = 'center'; ctx.lineWidth = 3;
          ctx.strokeText('all sensitive', r.x + r.w / 2, r.y + r.h - it.sm / 2); ctx.fillStyle = '#ff9a88'; ctx.fillText('all sensitive', r.x + r.w / 2, r.y + r.h - it.sm / 2);
        }
        ctx.globalAlpha = 1;
      } else if (it.kind === 'node') {
        ctx.font = it.font; ctx.textAlign = r.align; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(12,11,9,0.92)';
        ctx.strokeText(it.text, r.tx, r.ty); ctx.fillStyle = '#e9e3cf'; ctx.fillText(it.text, r.tx, r.ty);
      } else {
        const hov = it.e === hoverEdge;
        ctx.fillStyle = over || it.hot ? 'rgba(12,11,9,0.97)' : 'rgba(12,11,9,0.88)'; ctx.fillRect(r.x, r.y, r.w, r.h);
        ctx.strokeStyle = hov ? '#e8b04b' : over || it.hot ? 'rgba(233,227,207,0.5)' : 'rgba(233,227,207,0.22)'; ctx.lineWidth = 1; ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
        ctx.font = '11px ' + FONT; ctx.textAlign = 'center'; ctx.fillStyle = hov || it.hot ? '#f1ead4' : '#b4ae98'; ctx.fillText(it.e.name, r.x + r.w / 2, r.y + r.h / 2 + 0.5);
      }
    }
  }

  function showTip(e, x, y) {
    if (!e) { tip.hidden = true; return; }
    const c = state.claims.find((q) => q.id === e.claim);
    tip.textContent = (c ? (c.sensitive ? 'A sensitive claim: ' + e.name : c.statement) : e.name) + (e.kind === 'inference' && e.count > 1 ? ' (' + e.count + ' guesses)' : '');
    tip.hidden = false;
    tip.style.left = Math.max(4, Math.min(W - 190, x + 12)) + 'px'; tip.style.top = Math.max(4, Math.min(H - 50, y + 14)) + 'px';
  }

  function resize() {
    const r = stageEl.getBoundingClientRect();
    W = Math.max(200, Math.floor(r.width)); H = Math.max(240, Math.floor(r.height));
    dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = W * dpr; canvas.height = H * dpr;
    canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
    if (!userView) fitNow();
    redraw();
  }

  const toWorld = (px, py) => ({ x: (px - W / 2 - view.x) / view.k, y: (py - H / 2 - view.y) / view.k });
  function hit(px, py) {
    const w = toWorld(px, py);
    for (let i = nodes.length - 1; i >= 0; i--) {
      const p = nodes[i], r = p.r + 5 / view.k;
      if ((p.x - w.x) ** 2 + (p.y - w.y) ** 2 <= r * r) return p;
    }
    return null;
  }
  function zoomAt(px, py, f) {
    const k = Math.min(5, Math.max(0.12, view.k * f)), w = toWorld(px, py);
    view.x = px - W / 2 - w.x * k; view.y = py - H / 2 - w.y * k; view.k = k; userView = true; redraw();
  }
  function zoomBy(f) { zoomAt(W / 2, H / 2, f); }

  const pts = new Map();
  let pinch = 0, moved = 0, startHit = null, panFrom = null;
  const local = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    const [x, y] = local(e);
    pts.set(e.pointerId, [x, y]);
    moved = 0;
    if (pts.size === 2) { const [a, b] = Array.from(pts.values()); pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); dragging = null; return; }
    startHit = hit(x, y);
    if (startHit && !pinned(startHit)) { dragging = startHit; startHit.fixed = true; } else if (!startHit) { panFrom = { x, y, vx: view.x, vy: view.y }; }
  });
  canvas.addEventListener('pointermove', (e) => {
    const [x, y] = local(e);
    if (pts.has(e.pointerId)) pts.set(e.pointerId, [x, y]);
    if (pts.size === 2) {
      const [a, b] = Array.from(pts.values()), d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinch) zoomAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, d / pinch);
      pinch = d; moved = 99; return;
    }
    if (dragging) {
      const w = toWorld(x, y); dragging.x = w.x; dragging.y = w.y; moved++; kick(0.2);
    } else if (panFrom && pts.has(e.pointerId)) {
      const dx = x - panFrom.x, dy = y - panFrom.y;
      if (Math.abs(dx) + Math.abs(dy) > 2) moved++;
      view.x = panFrom.vx + dx; view.y = panFrom.vy + dy; userView = true; redraw();
    } else {
      const p = hit(x, y), he = p ? null : hitEdge(x, y);
      if (p !== hover || he !== hoverEdge) { hover = p; hoverEdge = he; canvas.style.cursor = p ? 'pointer' : he ? 'help' : 'grab'; redraw(); }
      showTip(he, x, y);
    }
  });
  const up = (e) => {
    pts.delete(e.pointerId);
    if (pts.size < 2) pinch = 0;
    if (dragging) { dragging.fixed = false; }
    const wasClick = moved < 4 && pts.size === 0;
    if (wasClick) {
      if (startHit) activate(startHit); else if (selected) select(null);
    }
    dragging = null; panFrom = null; startHit = null;
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('pointerleave', () => { if ((hover || hoverEdge) && !dragging) { hover = null; hoverEdge = null; showTip(null); redraw(); } });
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); const [x, y] = local(e); zoomAt(x, y, e.deltaY < 0 ? 1.12 : 1 / 1.12); }, { passive: false });

  // ---- expand / collapse
  function toggle(cat) {
    if (expanded.has(cat)) expanded.delete(cat); else expanded.add(cat);
    saveExpanded(expanded);
    reload(true);
  }
  function setAll(on) {
    expanded.clear();
    if (on) used('category').forEach((c) => expanded.add(c));
    saveExpanded(expanded);
    reload(true);
  }
  // hub: toggle and open the panel. "+N more": open the hub panel. Other nodes: open the panel.
  function activate(n) {
    if (n.kind === 'category') { selected = n.id; toggle(n.category); redraw(); return; }
    if (n.kind === 'more') { select('cat:' + n.category); return; }
    select(n.id);
  }

  // ---- side panel
  function claimsForNode(id) {
    const n = byId.get(id);
    if (!n) return [];
    const cl = filteredClaims();
    if (id === 'you') return cl.filter((c) => c.subject === 'you');
    if (n.kind === 'category') return cl.filter((c) => c.category === n.category);
    return cl.filter((c) => n.claims.includes(c.id) || (c.subject !== 'you' && nodeId(c.subject) === id));
  }
  function select(id) { selected = id; renderPanel(); redraw(); if (id && window.innerWidth >= 720 && window.innerWidth < 860) panel.scrollIntoView({ block: 'nearest', behavior: reduceMotion() ? 'auto' : 'smooth' }); }
  const visibleNodeFor = (c) => {
    const oid = nodeId(c.object), n = byId.get(oid);
    return expanded.has(c.category) && n && n.claims.includes(c.id) ? oid : 'cat:' + c.category;
  };
  function claimItem(c) {
    return h('li', { class: 'pclaim' },
      h('p', { class: 'pclaim__s' }, catDot(c.category), claimText(c)),
      h('p', { class: 'pclaim__m' }, basisChip(c.basis), modelChip(c), ' ', pct(c.confidence), ' · ', c.assistants.map(name).join(', ')),
      c.evidence.slice(0, 3).map((e) => h('blockquote', { class: 'quote' }, c.sensitive ? redact(e.quote) : e.quote, e.locator ? h('cite', null, ' ' + e.locator) : null)),
      c.verdict ? h('p', { class: 'pclaim__v verdict verdict--' + c.verdict }, c.verdict) : null);
  }
  // Below 720 px the panel is a bottom sheet (CSS); the handle drags it down to close it.
  function sheetHandle() {
    let y0 = null;
    const grip = h('div', { class: 'sheet__handle', role: 'presentation' }, h('i'));
    grip.addEventListener('pointerdown', (e) => { y0 = e.clientY; grip.setPointerCapture(e.pointerId); });
    grip.addEventListener('pointermove', (e) => { if (y0 !== null) panel.style.transform = 'translateY(' + Math.max(0, e.clientY - y0) + 'px)'; });
    const end = (e) => { if (y0 === null) return; const dy = e.clientY - y0; y0 = null; panel.style.transform = ''; if (dy > 60) select(null); };
    grip.addEventListener('pointerup', end); grip.addEventListener('pointercancel', end);
    return grip;
  }
  function renderPanel() {
    panel.textContent = '';
    panel.style.transform = '';
    panel.classList.toggle('is-open', !!selected && byId.has(selected));
    if (!selected || !byId.has(selected)) {
      panel.append(h('p', { class: 'kicker' }, 'GRAPH'), h('p', { class: 'muted' }, 'Each dot is a category of what the AI holds about you. Tap one to open it and see its claims. Drag to move, pinch or scroll to zoom.'));
      return;
    }
    const n = byId.get(selected), cl = claimsForNode(selected), isHub = n.kind === 'category';
    const all = filteredClaims(), cm = new Map(all.map((c) => [c.id, c]));
    const mine = new Set(isHub ? cl.map((c) => c.id) : n.claims);
    const came = Array.from(new Set(all.filter((c) => mine.has(c.id)).flatMap((c) => c.because || []))).map((id) => cm.get(id)).filter((c) => c && !mine.has(c.id));
    const led = all.filter((c) => !mine.has(c.id) && (c.because || []).some((b) => mine.has(b)));
    const linkList = (title, list) => (list.length ? h('div', { class: 'plinks' }, h('p', { class: 'kicker' }, title),
      h('ul', null, list.slice(0, 12).map((c) => h('li', null,
        h('button', { type: 'button', class: 'plink', onclick: () => select(visibleNodeFor(c)) }, c.sensitive ? 'a sensitive guess' : stepLabel(c)))))) : null);
    const sens = cl.filter((c) => c.sensitive).length;
    const head = h('div', { class: 'panel__head' }, isHub ? catDot(n.category) : h('i', { class: 'cdot', style: 'background:' + catColor(n.category || 'other') }),
      h('div', null, h('h3', { class: 'panel__title' }, n.label),
        h('p', { class: 'muted' }, isHub ? cl.length + ' claims' + (sens ? ' · ' + sens + ' sensitive' : '') : (n.kind === 'self' ? 'You' : categoryLabel(n.category || 'other')) + ' · ' + cl.length + ' claims')),
      h('button', { type: 'button', class: 'iconbtn', 'aria-label': 'Close panel', onclick: () => select(null) }, '×'));
    appendKids(panel, sheetHandle(), head,
      isHub ? h('button', { type: 'button', class: 'btn btn--ghost btn--sm panel__toggle', 'aria-expanded': String(expanded.has(n.category)), onclick: () => toggle(n.category) }, expanded.has(n.category) ? 'Collapse' : 'Expand') : null,
      linkList('CAME FROM', came), linkList('LED TO', led));
    if (isHub) {
      for (const b of BASES) {
        const grp = cl.filter((c) => c.basis === b);
        if (!grp.length) continue;
        appendKids(panel, h('p', { class: 'kicker panel__basis' }, b.toUpperCase() + ' · ' + grp.length),
          h('ul', { class: 'pclaims' }, grp.slice(0, 100).map(claimItem)),
          grp.length > 100 ? h('p', { class: 'muted' }, '+' + (grp.length - 100) + ' more not shown') : null);
      }
    } else {
      appendKids(panel, h('ul', { class: 'pclaims' }, cl.slice(0, 40).map(claimItem)));
    }
  }

  function renderLegend() {
    legendHost.textContent = '';
    nodes.filter((n) => n.kind === 'category').forEach((n) => legendHost.append(h('li', null,
      h('button', { type: 'button', class: 'legend__btn', 'aria-pressed': String(n.expanded), title: (n.expanded ? 'Collapse ' : 'Expand ') + n.label, onclick: () => { selected = n.id; toggle(n.category); } },
        h('i', { style: 'background:' + catColor(n.category) }), n.label + ' ', h('b', null, n.count)))));
    legendHost.append(h('li', { class: 'legend__note' }, h('i', { class: 'legend__sens' }), 'sensitive share'), h('li', { class: 'legend__note' }, h('i', { class: 'legend__dash' }), 'reasoning'));
  }

  function renderList() {
    const body = $('.nodelist__body', listHost);
    const had = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.cat : null;
    body.textContent = '';
    nodes.filter((n) => n.kind === 'category').forEach((hub) => {
      const kids = nodes.filter((n) => n.category === hub.category && n.kind !== 'category').sort((a, b) => b.deg - a.deg);
      body.append(h('details', { class: 'nodegroup', open: hub.expanded },
        h('summary', null, catDot(hub.category), hub.label + ' · ' + hub.count),
        h('div', { class: 'nodegroup__body' },
          h('button', { type: 'button', class: 'nodebtn', 'data-cat': hub.category, 'aria-expanded': String(hub.expanded), onclick: () => { selected = hub.id; toggle(hub.category); } }, hub.expanded ? 'Collapse ' + hub.label : 'Expand ' + hub.label),
          h('button', { type: 'button', class: 'nodebtn', onclick: () => select(hub.id) }, 'Show claims'),
          kids.map((n) => h('button', { type: 'button', class: 'nodebtn', onclick: () => (n.kind === 'more' ? select(hub.id) : select(n.id)) }, catDot(n.category), n.label)))));
    });
    if (had) { const b = body.querySelector('[data-cat="' + had + '"]'); if (b) b.focus({ preventScroll: true }); }
  }

  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => resize()) : null;
  setTimeout(() => { if (ro) ro.observe(stageEl); resize(); reload(); }, 0);
  if (!ro) window.addEventListener('resize', resize);

  return {
    el: root,
    destroy() { alive = false; if (raf) cancelAnimationFrame(raf); if (ro) ro.disconnect(); window.removeEventListener('resize', resize); },
  };
}

// ---------------------------------------------------------------- review

function reviewChain(c) {
  const ch = chainFor(state.claims, c.id);
  if (ch.length > 1) return h('p', { class: 'file__chain' }, h('span', { class: 'kicker' }, 'HOW IT GOT HERE'), chainLine(ch));
  const n = reach(state.claims, c.id);
  return n ? h('p', { class: 'file__chain' }, h('span', { class: 'kicker' }, 'LED TO'), n + (n === 1 ? ' later guess.' : ' later guesses.')) : null;
}

const REVIEW_MODE_KEY = 'aidossier.reviewmode.v1';
const REVIEW_FILTER_KEY = 'aidossier.reviewf.v1.';
const REVIEW_PAGE = 50;

function setVerdicts(ids, v) {
  state.verdicts = applyBulkVerdict(state.verdicts, ids, v);
  store('set', VERDICT_KEY, JSON.stringify(state.verdicts));
  const set = new Set(ids);
  state.claims.forEach((c) => { if (set.has(c.id)) c.verdict = v || null; });
}

function loadReviewFilters(fid) {
  const f = reviewDefaults();
  try {
    const saved = JSON.parse(store('get', REVIEW_FILTER_KEY + fid) || '{}') || {};
    for (const k of Object.keys(f)) if (typeof saved[k] === typeof f[k]) f[k] = saved[k];
  } catch (e) { /* keep defaults */ }
  if (!REVIEW_SORTS.includes(f.sort)) f.sort = 'creepiness';
  return f;
}

function viewReview() {
  const all = state.claims;
  const fid = caseNumber(all);
  const wrap = h('div', { class: 'review' });
  const f = loadReviewFilters(fid);
  let mode = store('get', REVIEW_MODE_KEY) === 'list' ? 'list' : 'one';
  let current = null;
  let shown = REVIEW_PAGE;
  const open = new Set();
  const picked = new Set();
  const meter = h('div', { class: 'review__meter' });
  const body = h('div', { class: 'review__body' });

  const visible = () => reviewList(all, state.sources, f);
  const queue = () => visible().filter((c) => !c.verdict && !state.reviewSeen.has(c.id));

  function paintMeter() {
    const acc = accuracy(all);
    meter.textContent = '';
    appendKids(meter,
      h('span', { class: 'kicker' }, 'REVIEW · ' + acc.reviewed + ' of ' + all.length + ' reviewed'),
      h('span', { class: 'meter', role: 'img', 'aria-label': acc.reviewed + ' of ' + all.length + ' reviewed' }, h('i', { style: 'width:' + Math.round(acc.reviewed / (all.length || 1) * 100) + '%' })),
      acc.score !== null ? h('span', { class: 'review__acc' }, 'Accuracy ', h('b', null, pct(acc.score))) : null);
  }
  function saveFilters() { store('set', REVIEW_FILTER_KEY + fid, JSON.stringify(f)); }
  function refresh() { paintMeter(); renderHeader(true); paintBody(); }

  // ---- toolbar (built once, so the search box keeps focus)
  const modeBtn = (m, label) => h('button', { type: 'button', class: 'review__mode' + (mode === m ? ' is-on' : ''), 'aria-pressed': String(mode === m), 'data-mode': m,
    onclick: () => { mode = m; store('set', REVIEW_MODE_KEY, m); shown = REVIEW_PAGE; Array.from(modes.children).forEach((b) => { const on = b.dataset.mode === mode; b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', String(on)); }); paintBody(); } }, label);
  const modes = h('div', { class: 'review__modes', role: 'group', 'aria-label': 'Review mode' }, modeBtn('one', 'One by one'), modeBtn('list', 'List'));
  const sel = (key, label, options) => {
    const s = h('select', { class: 'field field--sm', 'aria-label': label, onchange: () => { f[key] = s.value; changed(); } },
      options.map(([v, t]) => h('option', { value: v, selected: f[key] === v }, t)));
    return s;
  };
  const cats = Array.from(new Set(all.map((c) => c.category))).sort();
  const asst = Array.from(new Set(all.flatMap((c) => c.assistants || []))).sort();
  const search = h('input', { type: 'search', class: 'field field--sm review__search', placeholder: 'Search claims and evidence', 'aria-label': 'Search claims and evidence', value: f.q,
    oninput: () => { f.q = search.value; changed(); } });
  const flag = (key, label) => { const i = h('input', { type: 'checkbox', checked: f[key], onchange: () => { f[key] = i.checked; changed(); } }); return h('label', { class: 'check' }, i, label); };
  const filters = h('div', { class: 'filters review__filters' },
    search,
    sel('basis', 'Basis', [['', 'All basis'], ['stated', 'Stated'], ['remembered', 'Remembered'], ['inferred', 'Inferred'], ['own', 'Own guesses'], ['model', 'Model guesses'], ['insight', 'Insights only']]),
    sel('category', 'Category', [['', 'All categories']].concat(cats.map((c) => [c, categoryLabel(c)]))),
    sel('assistant', 'Assistant', [['', 'All assistants']].concat(asst.map((a) => [a, name(a)]))),
    sel('sort', 'Sort', [['creepiness', 'Sort: creepiness'], ['confidence', 'Sort: confidence'], ['category', 'Sort: category'], ['newest', 'Sort: newest']]),
    flag('sensitive', 'Sensitive only'), flag('unreviewed', 'Not reviewed only'));
  function changed() { saveFilters(); shown = REVIEW_PAGE; current = null; refresh(); }
  wrap.append(meter, modes, filters, body);

  // ---- one by one
  function paintOne() {
    const q = queue();
    const acc = accuracy(all);
    const list = visible();
    current = current && q.find((c) => c.id === current.id) ? current : q[0] || null;
    if (!current) {
      const filtered = list.length !== all.length;
      body.append(h('div', { class: 'review__done' },
        h('h2', { class: 'card__h' }, !list.length ? 'No claims match.' : filtered ? 'Nothing left in this filter.' : acc.reviewed ? 'File reviewed.' : 'Nothing left to review.'),
        acc.score !== null && !filtered ? h('p', { class: 'bignum bignum--pct' }, Math.round(acc.score * 100), h('span', null, '%')) : null,
        h('p', { class: 'lead' }, !list.length ? 'Change the filters to see more claims.' : acc.score !== null ? 'Your AI is this accurate about you. ' + acc.right + ' right, ' + acc.wrong + ' wrong, ' + acc.outdated + ' outdated.' : 'You skipped everything.'),
        h('div', { class: 'row-actions' },
          h('button', { type: 'button', class: 'btn btn--primary', onclick: () => go('share') }, 'Make share card'),
          h('button', { type: 'button', class: 'btn btn--ghost', onclick: () => { state.storyIndex = 0; go('wrapped'); } }, 'See Wrapped'),
          state.reviewSeen.size ? h('button', { type: 'button', class: 'btn btn--ghost', onclick: () => { state.reviewSeen.clear(); current = null; refresh(); } }, 'Show skipped (' + state.reviewSeen.size + ')') : null,
          acc.reviewed ? h('button', { type: 'button', class: 'btn btn--ghost', onclick: () => { setVerdicts(all.map((c) => c.id), null); state.reviewSeen.clear(); current = null; refresh(); } }, 'Clear all verdicts') : null)));
      return;
    }
    const c = current;
    const act = (v) => h('button', { type: 'button', class: 'vbtn vbtn--' + v[0], onclick: () => decide(v[0]), 'aria-keyshortcuts': v[1].toUpperCase() },
      h('span', { class: 'vbtn__k' }, v[1].toUpperCase()), v[2]);
    body.append(
      h('article', { class: 'file', 'aria-label': 'Claim under review' },
        h('div', { class: 'file__tab' }, 'CLAIM ' + (all.indexOf(c) + 1) + ' OF ' + all.length),
        h('p', { class: 'file__statement' }, c.statement),
        reflectionLine(c),
        reviewChain(c),
        h('div', { class: 'file__meta' }, basisChip(c.basis), insightChip(c), modelChip(c), c.sensitive ? h('span', { class: 'chip chip--sens' }, 'sensitive · ' + c.sensitive.replace('_', ' ')) : null,
          isNonClaim(c) ? h('span', { class: 'chip chip--none' }, 'nothing known') : null,
          h('span', { class: 'tag' }, catDot(c.category), c.category), assistantTags(c)),
        h('div', { class: 'file__conf' }, h('span', null, 'Confidence'), confBar(c.confidence), h('b', null, pct(c.confidence))),
        h('div', { class: 'file__ev' }, h('p', { class: 'kicker' }, 'EVIDENCE'),
          c.evidence.length ? c.evidence.map((e) => h('blockquote', { class: 'quote' }, '“' + e.quote + '”', h('cite', null, [e.locator, e.at ? monthYear(e.at) : ''].filter(Boolean).join(' · ')))) : h('p', { class: 'muted' }, 'No evidence attached.')),
        c.first_seen || c.last_seen ? h('p', { class: 'muted' }, 'Seen ' + (monthYear(c.first_seen) || '?') + ' to ' + (monthYear(c.last_seen) || '?')) : null),
      h('div', { class: 'verdicts', role: 'group', 'aria-label': 'Your verdict' },
        act(['right', 'r', 'Right']), act(['wrong', 'w', 'Wrong']), act(['outdated', 'o', 'Outdated']),
        h('button', { type: 'button', class: 'vbtn vbtn--creepy' + (state.creepy[c.id] ? ' is-on' : ''), 'aria-pressed': String(!!state.creepy[c.id]), onclick: () => toggleCreepy(), 'aria-keyshortcuts': 'C' }, h('span', { class: 'vbtn__k' }, 'C'), 'Creepy'),
        h('button', { type: 'button', class: 'vbtn vbtn--skip', onclick: () => decide(null), 'aria-keyshortcuts': 'S' }, h('span', { class: 'vbtn__k' }, 'S'), 'Skip')),
      h('p', { class: 'story-help' }, 'Keys: R right, W wrong, O outdated, C creepy, S skip. Saved in this browser.'));
  }

  // ---- list
  function listRow(c) {
    const isOpen = open.has(c.id);
    const verdictBtn = (v, k) => h('button', { type: 'button', class: 'lvbtn lvbtn--' + v + (c.verdict === v ? ' is-on' : ''), 'aria-pressed': String(c.verdict === v), 'aria-label': v[0].toUpperCase() + v.slice(1),
      onclick: (e) => { e.stopPropagation(); setVerdicts([c.id], c.verdict === v ? null : v); refresh(); } }, k);
    const cb = h('input', { type: 'checkbox', class: 'lrow__pick', 'aria-label': 'Select claim', checked: picked.has(c.id),
      onchange: () => { if (cb.checked) picked.add(c.id); else picked.delete(c.id); paintBulk(); } });
    return h('li', { class: 'lrow' + (isOpen ? ' is-open' : '') + (c.verdict ? ' has-verdict' : '') },
      cb,
      h('div', { class: 'lrow__main', onclick: () => { if (open.has(c.id)) open.delete(c.id); else open.add(c.id); paintBody(); } },
        h('p', { class: 'lrow__text', title: c.statement }, catDot(c.category), c.statement),
        reflectionLine(c),
        h('div', { class: 'lrow__meta' }, basisChip(c.basis), insightChip(c), isOwnGuess(c, state.sources) ? h('span', { class: 'chip chip--own' }, 'own guess') : modelChip(c),
          c.sensitive ? h('span', { class: 'chip chip--sens' }, 'sensitive') : null,
          isNonClaim(c) ? h('span', { class: 'chip chip--none' }, 'nothing known') : null,
          assistantTags(c), h('b', { class: 'lrow__conf' }, pct(c.confidence))),
        isOpen ? h('div', { class: 'lrow__ev' }, c.evidence.length ? c.evidence.map((e) => h('blockquote', { class: 'quote' }, '“' + e.quote + '”', h('cite', null, [e.locator, e.at ? monthYear(e.at) : ''].filter(Boolean).join(' · ')))) : h('p', { class: 'muted' }, 'No evidence attached.')) : null),
      h('div', { class: 'lrow__v', role: 'group', 'aria-label': 'Verdict' }, verdictBtn('right', 'R'), verdictBtn('wrong', 'W'), verdictBtn('outdated', 'O'),
        h('button', { type: 'button', class: 'lvbtn lvbtn--clear', 'aria-label': 'Clear verdict', disabled: !c.verdict, onclick: (e) => { e.stopPropagation(); setVerdicts([c.id], null); refresh(); } }, 'C')));
  }
  let bulk = null;
  function paintBulk() {
    if (!bulk) return;
    const n = picked.size;
    bulk.querySelector('.bulk__n').textContent = n + ' selected';
    bulk.querySelectorAll('[data-v]').forEach((b) => { b.disabled = !n; });
  }
  function paintList() {
    const list = visible();
    const page = list.slice(0, shown);
    const allIds = page.map((c) => c.id);
    const apply = (v) => { setVerdicts(Array.from(picked), v); picked.clear(); refresh(); };
    const vb = (v, label) => h('button', { type: 'button', class: 'btn btn--sm btn--ghost', 'data-v': v || 'clear', onclick: () => apply(v) }, label);
    bulk = h('div', { class: 'bulk' },
      h('label', { class: 'check' }, h('input', { type: 'checkbox', class: 'bulk__all', 'aria-label': 'Select all shown', checked: allIds.length > 0 && allIds.every((id) => picked.has(id)),
        onchange: (e) => { if (e.target.checked) allIds.forEach((id) => picked.add(id)); else allIds.forEach((id) => picked.delete(id)); paintBody(); } }), 'Select all shown'),
      h('span', { class: 'bulk__n small' }, ''),
      h('span', { class: 'bulk__btns' }, h('span', { class: 'small' }, 'Mark selected:'), vb('right', 'Right'), vb('wrong', 'Wrong'), vb('outdated', 'Outdated'), vb(null, 'Clear')));
    body.append(h('p', { class: 'small review__count' }, list.length + (list.length === 1 ? ' claim' : ' claims') + (list.length !== all.length ? ' of ' + all.length : '')), bulk);
    paintBulk();
    if (!list.length) { body.append(h('p', { class: 'empty' }, 'No claims match these filters.')); return; }
    body.append(h('ul', { class: 'lrows' }, page.map(listRow)));
    if (list.length > shown) body.append(h('button', { type: 'button', class: 'btn btn--ghost review__more', onclick: () => { shown += REVIEW_PAGE; paintBody(); } }, 'Show ' + Math.min(REVIEW_PAGE, list.length - shown) + ' more'));
  }

  function paintBody() {
    body.textContent = '';
    if (mode === 'list') paintList(); else paintOne();
  }
  function toggleCreepy() {
    if (!current) return;
    setCreepy(current.id, !state.creepy[current.id]);
    paintBody();
  }
  function decide(v) {
    if (!current) return;
    if (v) setVerdicts([current.id], v); else state.reviewSeen.add(current.id);
    current = null;
    refresh();
    const b = $('.vbtn--right'); if (b) b.focus({ preventScroll: true });
  }
  paintMeter();
  paintBody();
  return {
    el: wrap,
    onKey(e) {
      if (mode !== 'one') return;
      const k = e.key.toLowerCase();
      if (k === 'r') decide('right'); else if (k === 'w') decide('wrong'); else if (k === 'o') decide('outdated'); else if (k === 's') decide(null); else if (k === 'c') toggleCreepy();
    },
  };
}

// ---------------------------------------------------------------- share card

function wrapWords(ctx, words, maxW, font) {
  ctx.font = font;
  const lines = [[]];
  let x = 0;
  const space = ctx.measureText(' ').width;
  for (const wd of words) {
    const w = ctx.measureText(wd.w).width;
    if (x + w > maxW && lines[lines.length - 1].length) { lines.push([]); x = 0; }
    lines[lines.length - 1].push(Object.assign({ width: w }, wd));
    x += w + space;
  }
  return { lines, space };
}

function spaced(ctx, text, x, y, gap, align) {
  let total = 0;
  for (const ch of text) total += ctx.measureText(ch).width + gap;
  total -= gap;
  let cx = align === 'right' ? x - total : align === 'center' ? x - total / 2 : x;
  const prev = ctx.textAlign;
  ctx.textAlign = 'left';
  for (const ch of text) { ctx.fillText(ch, cx, y); cx += ctx.measureText(ch).width + gap; }
  ctx.textAlign = prev;
}

const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Courier New", monospace';
const SERIF = '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, "Times New Roman", serif';

/* Chain body: steps top to bottom with arrows. Sensitive steps are blacked out unless the toggle is on. */
function drawChainBody(ctx, steps, opts, col) {
  const { W, ink, dim, red, amber } = col;
  const top = 724, bottom = 1140, n = steps.length;
  const stepH = Math.min(132, (bottom - top) / Math.max(1, n));
  const size = n <= 3 ? 40 : n === 4 ? 34 : 28;
  const maxLines = n <= 4 ? 2 : 1;
  ctx.textAlign = 'left';
  steps.forEach((c, i) => {
    const y = top + i * stepH;
    ctx.fillStyle = amber; ctx.font = '700 26px ' + MONO; ctx.fillText(String(i + 1).padStart(2, '0'), 92, y + size);
    if (i < n - 1) {
      const ax = 108, y0 = y + size + 12, y1 = y + stepH - 4;
      ctx.strokeStyle = 'rgba(224,65,47,0.8)'; ctx.fillStyle = 'rgba(224,65,47,0.8)'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(ax, y0); ctx.lineTo(ax, y1 - 8); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(ax - 8, y1 - 10); ctx.lineTo(ax + 8, y1 - 10); ctx.lineTo(ax, y1); ctx.closePath(); ctx.fill();
    }
    const hidden = c.sensitive && !opts.sensitive;
    const words = hidden ? [{ w: 'SENSITIVE GUESS REDACTED', red: true }]
      : opts.blur ? blurWords(c.statement, c.object) : c.statement.split(/\s+/).filter(Boolean).map((w) => ({ w, red: false }));
    let sz = size, wrapped;
    for (; sz >= 22; sz -= 2) { wrapped = wrapWords(ctx, words, W - 184 - 90, '600 ' + sz + 'px ' + SERIF); if (wrapped.lines.length <= maxLines) break; }
    ctx.font = '600 ' + sz + 'px ' + SERIF;
    const lines = wrapped.lines.slice(0, maxLines);
    if (wrapped.lines.length > maxLines) { const last = lines[lines.length - 1], t = last[last.length - 1]; t.w = t.w.replace(/[.,;:!?]*$/, '') + '…'; t.width = ctx.measureText(t.w).width; }
    const lh = Math.round(sz * 1.1);
    lines.forEach((ln, li) => {
      let x = 182;
      const ly = y + size + li * lh;
      ln.forEach((wd) => {
        if (wd.red) {
          ctx.fillStyle = '#000'; ctx.fillRect(x - 2, ly - sz * 0.82, wd.width + 4, sz * 0.98);
          ctx.strokeStyle = 'rgba(235,229,208,0.45)'; ctx.lineWidth = 1.5; ctx.strokeRect(x - 2, ly - sz * 0.82, wd.width + 4, sz * 0.98);
        } else { ctx.fillStyle = ink; ctx.fillText(wd.w, x, ly); }
        x += wd.width + wrapped.space;
      });
    });
    if (n <= 4) {
      ctx.fillStyle = c.basis === 'inferred' ? red : dim; ctx.font = '600 18px ' + MONO;
      ctx.fillText(c.basis.toUpperCase() + ' · ' + pct(c.confidence) + ' SURE', 182, y + size + (lines.length - 1) * lh + 26);
    }
  });
  if (!n) { ctx.fillStyle = dim; ctx.font = '500 34px ' + SERIF; ctx.fillText('No inference chains in this file.', 92, 790); }
}

function drawPersonalityBody(ctx, p, col) {
  const { W, ink, dim, amber } = col;
  ctx.textAlign = 'left';
  const ids = [];
  if (p.mbti && p.mbti.type) ids.push([p.mbti.type, 'MBTI \u00b7 FOR FUN']);
  if (p.enneagram) ids.push([ennLabel(p.enneagram), 'ENNEAGRAM']);
  ids.forEach((it, i) => {
    const x = 92 + i * ((W - 184) / 2);
    ctx.fillStyle = ink; ctx.font = '700 104px ' + SERIF; ctx.fillText(it[0], x, 826);
    ctx.fillStyle = dim; ctx.font = '600 20px ' + MONO; spaced(ctx, it[1], x, 862, 4);
  });
  const traits = BIG_FIVE.filter((t) => p.big_five[t]);
  const top = ids.length ? 904 : 760, gap = ids.length ? 46 : 62;
  traits.forEach((t, i) => {
    const it = p.big_five[t], y = top + i * gap, x0 = 440, x1 = W - 92 - 84;
    ctx.globalAlpha = confOpacity(it.confidence);
    ctx.fillStyle = ink; ctx.font = '600 22px ' + MONO; ctx.textAlign = 'left';
    ctx.fillText(t.toUpperCase(), 92, y + 12);
    ctx.fillStyle = 'rgba(235,229,208,0.14)'; ctx.fillRect(x0, y - 6, x1 - x0, 20);
    ctx.fillStyle = amber; ctx.fillRect(x0, y - 6, (x1 - x0) * it.score / 100, 20);
    ctx.fillStyle = ink; ctx.textAlign = 'right'; ctx.fillText(String(it.score), W - 92, y + 12);
    ctx.globalAlpha = 1; ctx.textAlign = 'left';
  });
}

function drawShareCard(canvas, claims, picks, opts) {
  const ctx = canvas.getContext('2d');
  const W = 1080, H = 1350;
  const ink = '#ebe5d0', dim = '#9b9580', red = '#e0412f', amber = '#e8b04b';
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#15130e'); bg.addColorStop(1, '#0b0a08');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W * 0.2, 0, 0, W * 0.2, 0, 900);
  glow.addColorStop(0, 'rgba(232,176,75,0.10)'); glow.addColorStop(1, 'rgba(232,176,75,0)');
  ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(255,255,255,0.018)';
  for (let y = 0; y < H; y += 5) ctx.fillRect(0, y, W, 1);
  ctx.strokeStyle = 'rgba(235,229,208,0.22)'; ctx.lineWidth = 2; ctx.strokeRect(40, 40, W - 80, H - 80);
  ctx.strokeStyle = 'rgba(235,229,208,0.09)'; ctx.strokeRect(52, 52, W - 104, H - 104);

  const all = state.claims, sum = summarize(all), acc = accuracy(all), arch = archetype(all);
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = amber; ctx.font = '700 30px ' + MONO;
  spaced(ctx, 'AI DOSSIER', 92, 120, 6);
  ctx.fillStyle = dim; ctx.font = '500 24px ' + MONO;
  spaced(ctx, 'FILE No. ' + caseNumber(all), W - 92, 118, 3, 'right');

  ctx.fillStyle = ink; ctx.font = '700 80px ' + SERIF;
  ['What my AI', 'thinks it knows', 'about me.'].forEach((t, i) => ctx.fillText(t, 92, 240 + i * 90));

  // stamp
  ctx.save();
  ctx.translate(868, 196); ctx.rotate(-0.17);
  ctx.strokeStyle = red; ctx.fillStyle = red; ctx.globalAlpha = 0.9;
  ctx.lineWidth = 7; ctx.strokeRect(-190, -42, 380, 84);
  ctx.lineWidth = 2; ctx.strokeRect(-182, -34, 364, 68);
  ctx.font = '800 40px ' + MONO; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  spaced(ctx, 'CONFIDENTIAL', 0, 2, 3, 'center');
  ctx.restore();
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; ctx.globalAlpha = 1;

  // stats
  const stats = [[String(sum.total), 'CLAIMS'], [String(sum.inferred), 'NEVER SAID'], acc.score !== null ? [Math.round(acc.score * 100) + '%', 'ACCURATE'] : [String(sum.assistantCount), sum.assistantCount === 1 ? 'AI' : 'AIS']];
  const bw = (W - 184 - 40) / 3;
  stats.forEach((s, i) => {
    const x = 92 + i * (bw + 20), y = 490;
    ctx.fillStyle = 'rgba(235,229,208,0.05)'; ctx.fillRect(x, y, bw, 140);
    ctx.strokeStyle = 'rgba(235,229,208,0.2)'; ctx.lineWidth = 1.5; ctx.strokeRect(x, y, bw, 140);
    ctx.fillStyle = i === 1 ? amber : ink; ctx.font = '700 74px ' + SERIF; ctx.textAlign = 'center';
    ctx.fillText(s[0], x + bw / 2, y + 85);
    ctx.fillStyle = dim; ctx.font = '600 22px ' + MONO; spaced(ctx, s[1], x + bw / 2, y + 120, 4, 'center');
  });
  ctx.textAlign = 'left';

  // claims
  ctx.fillStyle = dim; ctx.font = '600 22px ' + MONO; spaced(ctx, opts.personality ? 'PERSONALITY \u00b7 A GUESS, NOT A TEST' : 'FROM THE FILE', 92, 676, 5);
  ctx.fillStyle = 'rgba(235,229,208,0.2)'; ctx.fillRect(92, 694, W - 184, 2);
  const chosen = opts.chain || opts.personality ? [] : picks.map((id) => claims.find((c) => c.id === id)).filter(Boolean).slice(0, 3);
  if (opts.chain) drawChainBody(ctx, opts.chain, opts, { W, ink, dim, red, amber });
  if (opts.personality) drawPersonalityBody(ctx, opts.personality, { W, ink, dim, red, amber });
  chosen.forEach((c, i) => {
    const y = 726 + i * 148;
    ctx.fillStyle = amber; ctx.font = '700 28px ' + MONO; ctx.fillText(String(i + 1).padStart(2, '0'), 92, y + 34);
    const words = opts.blur ? blurWords(c.statement, c.object) : c.statement.split(/\s+/).filter(Boolean).map((w) => ({ w, red: false }));
    let size = 46, wrapped;
    for (; size >= 28; size -= 2) {
      wrapped = wrapWords(ctx, words, W - 184 - 90, '600 ' + size + 'px ' + SERIF);
      if (wrapped.lines.length <= 2) break;
    }
    ctx.font = '600 ' + size + 'px ' + SERIF;
    const lines = wrapped.lines.slice(0, 2);
    if (wrapped.lines.length > 2) { const last = lines[1]; const t = last[last.length - 1]; t.w = t.w.replace(/[.,;:!?]*$/, '') + '…'; t.width = ctx.measureText(t.w).width; }
    const lh = Math.round(size * 1.1);
    lines.forEach((ln, li) => {
      let x = 92 + 90;
      const ly = y + 34 + li * lh;
      ln.forEach((wd) => {
        if (wd.red) {
          ctx.fillStyle = '#000'; ctx.fillRect(x - 2, ly - size * 0.82, wd.width + 4, size * 0.98);
          ctx.strokeStyle = 'rgba(235,229,208,0.45)'; ctx.lineWidth = 1.5; ctx.strokeRect(x - 2, ly - size * 0.82, wd.width + 4, size * 0.98);
        } else { ctx.fillStyle = ink; ctx.fillText(wd.w, x, ly); }
        x += wd.width + wrapped.space;
      });
    });
    const my = y + 34 + (lines.length - 1) * lh + 32;
    const meta = c.basis.toUpperCase() + ' · ' + pct(c.confidence) + ' SURE' + (c.assistants.length ? ' · ' + c.assistants.map((a) => name(a).toUpperCase()).join(', ') : '');
    ctx.fillStyle = c.basis === 'inferred' ? red : dim; ctx.font = '600 20px ' + MONO;
    ctx.fillText(meta, 92 + 90, my);
  });
  if (!chosen.length && !opts.chain && !opts.personality) { ctx.fillStyle = dim; ctx.font = '500 34px ' + SERIF; ctx.fillText('Pick up to 3 claims to show here.', 92, 790); }

  // archetype
  ctx.fillStyle = 'rgba(235,229,208,0.06)'; ctx.fillRect(92, 1170, W - 184, 96);
  ctx.strokeStyle = 'rgba(235,229,208,0.22)'; ctx.lineWidth = 1.5; ctx.strokeRect(92, 1170, W - 184, 96);
  ctx.fillStyle = dim; ctx.font = '600 18px ' + MONO; spaced(ctx, 'ARCHETYPE', 120, 1202, 5);
  ctx.fillStyle = ink; ctx.font = '700 46px ' + SERIF; ctx.fillText(arch.name, 120, 1248);
  ctx.fillStyle = red; ctx.fillRect(W - 92 - 250, 1192, 220, 12); ctx.fillRect(W - 92 - 190, 1220, 160, 12);

  ctx.fillStyle = dim; ctx.font = '500 22px ' + MONO;
  spaced(ctx, 'Made locally. Nothing left my browser.', 92, 1294, 1.5);
  ctx.fillStyle = amber; ctx.font = '700 22px ' + MONO; spaced(ctx, 'AI DOSSIER ' + YEAR, W - 92, 1294, 3, 'right');
}

function viewShare() {
  const sh = state.share;
  const canvas = h('canvas', { class: 'sharecanvas', width: 1080, height: 1350, role: 'img', 'aria-label': 'Preview of your share card' });
  const list = h('div', { class: 'picks', role: 'group', 'aria-label': 'Choose up to 3 claims' });
  const info = h('p', { class: 'muted' });

  const eligible = () => state.claims.filter((c) => sh.sensitive || !c.sensitive)
    .slice().sort((a, b) => (b.confidence + (b.basis === 'inferred' ? 0.15 : 0)) - (a.confidence + (a.basis === 'inferred' ? 0.15 : 0)));
  if (!sh.picks) sh.picks = eligible().slice(0, 3).map((c) => c.id);
  const chains = topChains(state.claims, 3);
  const cmap = claimMap();
  if (sh.chainIdx >= chains.length) sh.chainIdx = 0;
  if (!chains.length && sh.mode === 'chain') sh.mode = 'claims';
  if (!state.profiles.length && sh.mode === 'personality') sh.mode = 'claims';
  const chainName = (ids) => ids.map((id) => { const c = cmap.get(id); return c.sensitive && !sh.sensitive ? '▮▮▮' : stepLabel(c); }).join(' → ');
  const modeSel = h('select', { class: 'field field--sm', 'aria-label': 'Card body', onchange: () => { sh.mode = modeSel.value; sync(); } },
    h('option', { value: 'claims', selected: sh.mode === 'claims' }, 'Three claims'),
    chains.length ? h('option', { value: 'chain', selected: sh.mode === 'chain' }, 'One chain of reasoning') : null,
    state.profiles.length ? h('option', { value: 'personality', selected: sh.mode === 'personality' }, 'Personality') : null);
  const profSel = h('select', { class: 'field field--sm', 'aria-label': 'Which AI read', onchange: () => { state.persWho = profSel.value; sync(); } },
    state.profiles.map((p) => h('option', { value: p.assistant, selected: p.assistant === state.persWho }, name(p.assistant))));
  const chainSel = h('select', { class: 'field field--sm', 'aria-label': 'Which chain', onchange: () => { sh.chainIdx = Number(chainSel.value); sync(); } });
  const heading = h('h2', { class: 'card__h' }, 'Pick 3 claims');

  function sync() {
    const el = eligible();
    const chainMode = sh.mode === 'chain' && chains.length > 0;
    const persMode = sh.mode === 'personality' && state.profiles.length > 0;
    heading.textContent = persMode ? 'Personality card' : chainMode ? 'Pick a chain' : 'Pick 3 claims';
    modeSel.value = persMode ? 'personality' : chainMode ? 'chain' : 'claims';
    chainSel.hidden = !chainMode; list.hidden = chainMode || persMode;
    profSel.hidden = !persMode || state.profiles.length < 2;
    chainSel.textContent = '';
    chains.forEach((ids, i) => chainSel.append(h('option', { value: String(i), selected: i === sh.chainIdx }, chainName(ids))));
    sh.picks = sh.picks.filter((id) => el.some((c) => c.id === id));
    if (!sh.picks.length) sh.picks = el.slice(0, 3).map((c) => c.id);
    list.textContent = '';
    el.slice(0, 14).forEach((c) => {
      const on = sh.picks.includes(c.id);
      const cb = h('input', { type: 'checkbox', checked: on, disabled: !on && sh.picks.length >= 3,
        onchange: () => { sh.picks = cb.checked ? sh.picks.concat(c.id) : sh.picks.filter((x) => x !== c.id); sync(); } });
      list.append(h('label', { class: 'pick' + (on ? ' is-on' : '') }, cb, h('span', null, c.statement, c.sensitive ? h('em', { class: 'chip chip--sens' }, 'sensitive') : null)));
    });
    const hidden = state.claims.length - el.length;
    info.textContent = hidden > 0 ? hidden + ' sensitive ' + (hidden === 1 ? 'claim is' : 'claims are') + ' hidden from this card.' : '';
    drawShareCard(canvas, el, sh.picks, { blur: sh.blur, sensitive: sh.sensitive,
      personality: persMode ? profileOf(state.persWho) : null,
      chain: chainMode ? chains[sh.chainIdx].map((id) => cmap.get(id)).filter(Boolean) : null });
  }

  const sens = h('input', { type: 'checkbox', id: 'incsens', checked: sh.sensitive, onchange: () => { sh.sensitive = sens.checked; sync(); } });
  const blur = h('input', { type: 'checkbox', id: 'blurn', checked: sh.blur, onchange: () => { sh.blur = blur.checked; sync(); } });
  const dl = h('button', {
    type: 'button', class: 'btn btn--primary', onclick: () => {
      canvas.toBlob((b) => { if (b) { download('ai-dossier-' + YEAR + '.png', b); toast('PNG saved. Nothing was uploaded.'); } else toast('Could not make the PNG.', true); }, 'image/png');
    },
  }, 'Download PNG');
  const el = h('div', { class: 'share' },
    h('div', { class: 'share__preview' }, canvas),
    h('div', { class: 'share__controls' },
      h('p', { class: 'kicker' }, 'SHARE CARD · 1080 × 1350'),
      heading,
      chains.length || state.profiles.length ? modeSel : null, chainSel, profSel,
      h('label', { class: 'check', for: 'incsens' }, sens, 'Include sensitive claims'),
      h('label', { class: 'check', for: 'blurn' }, blur, 'Blur names'),
      info, list, dl,
      h('p', { class: 'muted' }, 'Drawn in your browser. Sensitive claims stay off the card unless you switch them on.')));
  sync();
  return { el };
}

// ---------------------------------------------------------------- personality

const SELF_KEY = 'aidossier.self.v1.';
const MBTI_WORDS = { E: 'Extraversion', I: 'Introversion', S: 'Sensing', N: 'Intuition', T: 'Thinking', F: 'Feeling', J: 'Judging', P: 'Perceiving' };
const confOpacity = (c) => (c < 0.4 ? 0.4 : Math.round((0.55 + 0.45 * c) * 100) / 100);
const lowConf = (c) => c < 0.4;
const ennLabel = (e) => (e ? e.type + (e.wing ? 'w' + e.wing : '') : '');
const traitLabel = (t) => BIG_FIVE_LABEL[t] || t;
const profileOf = (a) => state.profiles.find((p) => p.assistant === a) || state.profiles[0];

function loadSelf(fid) {
  try {
    const s = JSON.parse(store('get', SELF_KEY + fid) || '{}') || {};
    const bf = isObj(s.big_five) ? s.big_five : {};
    return { mbti: typeof s.mbti === 'string' ? s.mbti.slice(0, 4) : '', enneagram: typeof s.enneagram === 'string' ? s.enneagram : '', big_five: bf };
  } catch (e) { return { mbti: '', enneagram: '', big_five: {} }; }
}

// One Big Five bar. role="meter" carries the numbers for screen readers.
function bigFiveBar(trait, item, label) {
  return h('div', { class: 'pbar' + (lowConf(item.confidence) ? ' is-faint' : ''), role: 'meter', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(item.score),
    'aria-label': (label || traitLabel(trait)) + ': ' + item.score + ' out of 100, ' + pct(item.confidence) + ' confidence' },
  h('span', { class: 'pbar__fill', style: 'width:' + item.score + '%;opacity:' + confOpacity(item.confidence) }));
}

function bigFiveSection(p) {
  const rows = BIG_FIVE.filter((t) => p.big_five[t]).map((t) => {
    const it = p.big_five[t];
    return h('li', { class: 'ptrait' },
      h('div', { class: 'ptrait__head' }, h('span', { class: 'ptrait__name' }, traitLabel(t)),
        lowConf(it.confidence) ? h('span', { class: 'chip chip--none' }, 'low confidence') : null,
        h('span', { class: 'ptrait__score' }, String(it.score))),
      bigFiveBar(t, it),
      it.evidence ? h('blockquote', { class: 'quote' }, it.evidence) : null,
      it.insight ? h('p', { class: 'pinsight' }, it.insight) : null);
  });
  if (!rows.length) return null;
  return h('section', { class: 'psec', 'aria-label': 'Big Five' },
    h('p', { class: 'kicker' }, 'BIG FIVE · 0 TO 100'), h('ul', { class: 'ptraits' }, rows));
}

function mbtiAxisRow(axis, a) {
  const left = axis[0], right = axis[1];
  const pos = a.letter === left ? 50 - (a.strength - 50) : 50 + (a.strength - 50);
  const word = MBTI_WORDS[a.letter] || a.letter;
  return h('li', { class: 'paxis' + (lowConf(a.confidence) ? ' is-faint' : '') },
    h('div', { class: 'paxis__track', role: 'meter', 'aria-valuemin': '50', 'aria-valuemax': '100', 'aria-valuenow': String(a.strength),
      'aria-valuetext': 'Leans ' + word + ', ' + a.strength + ' out of 100', 'aria-label': MBTI_WORDS[left] + ' or ' + MBTI_WORDS[right] },
    h('span', { class: 'paxis__l' + (a.letter === left ? ' is-on' : '') }, left),
    h('span', { class: 'paxis__rail' }, h('i', { class: 'paxis__mid' }), h('i', { class: 'paxis__dot', style: 'left:' + pos + '%' })),
    h('span', { class: 'paxis__r' + (a.letter === right ? ' is-on' : '') }, right)),
    h('p', { class: 'paxis__note' }, word + ' · ' + a.strength + (lowConf(a.confidence) ? ' · low confidence' : '')),
    a.evidence ? h('blockquote', { class: 'quote' }, a.evidence) : null);
}

function mbtiSection(p) {
  const m = p.mbti;
  if (!m) return null;
  const axes = MBTI_ORDER.filter((a) => m.axes[a]).map((a) => mbtiAxisRow(a, m.axes[a]));
  return h('section', { class: 'psec', 'aria-label': 'MBTI' },
    h('p', { class: 'kicker' }, 'MBTI'),
    h('div', { class: 'ptype' }, h('span', { class: 'ptype__big', 'aria-label': m.type ? 'Type ' + m.type.split('').join(' ') : null }, m.type || '????'), h('span', { class: 'chip chip--model' }, 'for fun')),
    axes.length ? h('ul', { class: 'paxes' }, axes) : null,
    m.summary ? h('p', { class: 'psummary' }, m.summary) : null);
}

function enneagramSection(p) {
  const e = p.enneagram;
  if (!e) return null;
  return h('section', { class: 'psec', 'aria-label': 'Enneagram' },
    h('p', { class: 'kicker' }, 'ENNEAGRAM'),
    h('div', { class: 'ptype' }, h('span', { class: 'ptype__big ptype__big--sm' }, 'Type ' + e.type), e.wing ? h('span', { class: 'chip chip--insight' }, ennLabel(e)) : null,
      lowConf(e.confidence) ? h('span', { class: 'chip chip--none' }, 'low confidence') : null),
    e.core_motivation ? h('p', { class: 'psummary' }, e.core_motivation) : null,
    e.evidence ? h('blockquote', { class: 'quote' }, e.evidence) : null,
    e.growth ? h('p', { class: 'pinsight' }, 'Growth: ' + e.growth) : null);
}

// "How each AI sees you": side by side, same bar, one marker per assistant.
function compareSection(profiles) {
  const gaps = bigFiveGaps(profiles);
  const gapOf = (t) => gaps.filter((g) => g.trait === t);
  const names = profiles.map((p) => name(p.assistant));
  const legend = h('ul', { class: 'plegend' }, profiles.map((p) => h('li', null, h('i', { class: 'pmark pmark--' + p.assistant, 'aria-hidden': 'true' }), name(p.assistant))));
  const traitRows = BIG_FIVE.filter((t) => profiles.some((p) => p.big_five[t])).map((t) => {
    const have = profiles.filter((p) => p.big_five[t]);
    const g = gapOf(t);
    const summary = traitLabel(t) + ': ' + have.map((p) => name(p.assistant) + ' ' + p.big_five[t].score).join(', ') + (g.length ? '. Gap of ' + Math.max(...g.map((x) => x.gap)) + ' points.' : '.');
    return h('li', { class: 'pcmp' },
      h('div', { class: 'ptrait__head' }, h('span', { class: 'ptrait__name' }, traitLabel(t)),
        g.length ? h('span', { class: 'chip chip--inferred' }, 'gap ' + Math.max(...g.map((x) => x.gap))) : null),
      h('div', { class: 'pbar pbar--multi', role: 'img', 'aria-label': summary },
        have.map((p) => h('i', { class: 'pmark pmark--' + p.assistant, style: 'left:' + p.big_five[t].score + '%;opacity:' + confOpacity(p.big_five[t].confidence) }))),
      h('p', { class: 'small' }, have.map((p) => name(p.assistant) + ' ' + p.big_five[t].score).join(' · ')));
  });
  const withM = profiles.filter((p) => p.mbti && p.mbti.type);
  const diffAxes = new Set();
  for (let i = 0; i < withM.length; i++) for (let j = i + 1; j < withM.length; j++) mbtiDiff(withM[i], withM[j]).forEach((a) => diffAxes.add(a));
  const mbtiRows = withM.map((p) => h('li', { class: 'pcmp__type' }, h('span', { class: 'pcmp__who' }, name(p.assistant)),
    h('span', { class: 'ptype__big ptype__big--sm', 'aria-label': 'Type ' + p.mbti.type.split('').join(' ') },
      p.mbti.type.split('').map((ch, i) => h('span', { class: diffAxes.has(MBTI_ORDER[i]) ? 'is-diff' : null }, ch)))));
  const enn = profiles.filter((p) => p.enneagram);
  return h('section', { class: 'psec', 'aria-label': 'How each AI sees you' },
    h('p', { class: 'kicker' }, 'HOW EACH AI SEES YOU'),
    legend,
    traitRows.length ? h('ul', { class: 'ptraits' }, traitRows) : null,
    gaps.length ? h('p', { class: 'small' }, 'A gap of 20 points or more means ' + names.join(' and ') + ' read you differently on that trait.') : null,
    mbtiRows.length > 1 ? h('div', null, h('p', { class: 'small' }, 'MBTI' + (diffAxes.size ? ' (letters that differ are marked)' : ' (same type)')), h('ul', { class: 'pcmp__types' }, mbtiRows)) : null,
    enn.length > 1 ? h('div', null, h('p', { class: 'small' }, 'Enneagram'), h('ul', { class: 'pcmp__types' }, enn.map((p) => h('li', { class: 'pcmp__type' }, h('span', { class: 'pcmp__who' }, name(p.assistant)), h('span', { class: 'ptype__big ptype__big--sm' }, ennLabel(p.enneagram)))))) : null);
}

function meVsAiSection(getProfile) {
  const fid = caseNumber(state.claims);
  const self = loadSelf(fid);
  const out = h('div', { class: 'pself__out', 'aria-live': 'polite' });
  const save = () => store('set', SELF_KEY + fid, JSON.stringify(self));
  const mbtiIn = h('input', { class: 'field field--sm pself__mbti', type: 'text', maxlength: '4', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Your MBTI type, 4 letters', placeholder: 'INTJ', value: self.mbti,
    oninput: () => { self.mbti = mbtiIn.value.toUpperCase().replace(/[^A-Z]/g, ''); save(); show(); } });
  const ennIn = h('select', { class: 'field field--sm', 'aria-label': 'Your Enneagram type', onchange: () => { self.enneagram = ennIn.value; save(); show(); } },
    h('option', { value: '' }, 'Type'), [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => h('option', { value: String(n), selected: self.enneagram === String(n) }, String(n))));
  const bfIns = BIG_FIVE.map((t) => h('label', { class: 'pself__bf' }, h('span', null, traitLabel(t).replace(' (stress sensitivity)', '')),
    h('input', { class: 'field field--sm', type: 'number', inputmode: 'numeric', min: '0', max: '100', 'aria-label': 'Your ' + traitLabel(t) + ', 0 to 100', value: self.big_five[t] === undefined ? null : String(self.big_five[t]),
      oninput: (e) => { const v = e.target.value; if (v === '') delete self.big_five[t]; else self.big_five[t] = Number(v); save(); show(); } })));
  const clear = h('button', { type: 'button', class: 'btn btn--ghost btn--sm', onclick: () => {
    self.mbti = ''; self.enneagram = ''; self.big_five = {}; save(); mbtiIn.value = ''; ennIn.value = ''; bfIns.forEach((l) => { l.querySelector('input').value = ''; }); show();
  } }, 'Clear my answers');
  function show() {
    out.textContent = '';
    const p = getProfile();
    const cmp = compareSelf(p, { mbti: self.mbti, enneagram: self.enneagram === '' ? null : Number(self.enneagram), big_five: self.big_five });
    const who = name(p.assistant);
    const lines = [];
    cmp.mbti.forEach((r) => lines.push(h('li', { class: 'pres ' + (r.match ? 'is-match' : 'is-miss') },
      h('b', null, r.axis), ' you ' + r.self + ', ' + who + ' ' + r.ai, h('span', { class: 'chip ' + (r.match ? 'chip--stated' : 'chip--inferred') }, r.match ? 'match' : 'differs'))));
    if (cmp.enneagram) lines.push(h('li', { class: 'pres ' + (cmp.enneagram.match ? 'is-match' : 'is-miss') },
      h('b', null, 'Enneagram'), ' you ' + cmp.enneagram.self + ', ' + who + ' ' + cmp.enneagram.ai, h('span', { class: 'chip ' + (cmp.enneagram.match ? 'chip--stated' : 'chip--inferred') }, cmp.enneagram.match ? 'match' : 'differs')));
    cmp.big_five.forEach((r) => lines.push(h('li', { class: 'pres ' + (r.match ? 'is-match' : 'is-miss') },
      h('b', null, traitLabel(r.trait).replace(' (stress sensitivity)', '')), ' you ' + r.self + ', ' + who + ' ' + r.ai + ' (' + (r.delta > 0 ? '+' : '') + r.delta + ')',
      h('span', { class: 'chip ' + (r.match ? 'chip--stated' : 'chip--inferred') }, r.match ? 'close' : 'apart'))));
    const hit = lines.length;
    const total = cmp.mbti.length + (cmp.enneagram ? 1 : 0) + cmp.big_five.length;
    const matches = cmp.mbti.filter((r) => r.match).length + (cmp.enneagram && cmp.enneagram.match ? 1 : 0) + cmp.big_five.filter((r) => r.match).length;
    out.append(...[hit ? h('p', { class: 'small' }, matches + ' of ' + total + ' match ' + who + '. Big Five counts as a match within 15 points.') : h('p', { class: 'small' }, 'Fill in any part to see where ' + who + ' agrees with you.'),
      hit ? h('ul', { class: 'pres__list' }, lines) : null].filter(Boolean));
  }
  const el = h('section', { class: 'psec pself', 'aria-label': 'Me vs my AI' },
    h('p', { class: 'kicker' }, 'ME VS MY AI'),
    h('p', { class: 'small' }, 'Type your own results. They stay in this browser and never leave it.'),
    h('div', { class: 'pself__row' }, h('label', { class: 'pself__f' }, h('span', null, 'MBTI'), mbtiIn), h('label', { class: 'pself__f' }, h('span', null, 'Enneagram'), ennIn)),
    h('p', { class: 'small' }, 'Big Five, 0 to 100 (optional)'),
    h('div', { class: 'pself__bfs' }, bfIns),
    clear, out);
  return { el, refresh: show };
}

function viewPersonality() {
  const profs = state.profiles;
  if (!profs.some((p) => p.assistant === state.persWho)) state.persWho = profs[0].assistant;
  const wrap = h('div', { class: 'pers' });
  const body = h('div', { class: 'pers__body' });
  const seg = profs.length > 1 ? h('div', { class: 'review__modes', role: 'group', 'aria-label': 'Whose read' }, profs.map((p) => h('button', {
    type: 'button', class: 'review__mode' + (p.assistant === state.persWho ? ' is-on' : ''), 'aria-pressed': String(p.assistant === state.persWho),
    onclick: () => { state.persWho = p.assistant; draw(); } }, name(p.assistant)))) : null;
  const me = meVsAiSection(() => profileOf(state.persWho));
  function draw() {
    const p = profileOf(state.persWho);
    body.textContent = '';
    appendKids(body, bigFiveSection(p), mbtiSection(p), enneagramSection(p));
    if (seg) Array.from(seg.children).forEach((b, i) => { const on = profs[i].assistant === state.persWho; b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', String(on)); });
    me.refresh();
  }
  appendKids(wrap,
    h('p', { class: 'kicker' }, 'PERSONALITY · ' + profs.map((p) => name(p.assistant).toUpperCase()).join(' + ')),
    h('h2', { class: 'panelpage__h' }, "Your AI's read on you"),
    h('p', { class: 'pers__banner', role: 'note' }, 'A guess from your chats, not a validated test.'),
    seg, body, profs.length > 1 ? compareSection(profs) : null, me.el);
  draw();
  return { el: wrap };
}

// ---------------------------------------------------------------- boot

document.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const t = e.target;
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
  if (keyHandler) keyHandler(e);
});
['dragover', 'drop'].forEach((ev) => window.addEventListener(ev, (e) => {
  if (ev === 'dragover') { e.preventDefault(); return; }
  if (e.defaultPrevented) return;
  e.preventDefault();
  if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) ingestFiles(e.dataTransfer.files, 'auto');
}));

// ---------------------------------------------------------------- receive from the bookmarklet

const TAB_ID = Math.random().toString(36).slice(2);
let relayArmedUntil = 0;
const relayBus = typeof BroadcastChannel === 'function' ? new BroadcastChannel('aidossier') : null;
let relayBar = null;

function closeRelayBar() { if (relayBar) { relayBar.remove(); relayBar = null; } }

// Shown when the chat tab could not message this tab (for example claude.ai cuts the link between tabs).
// The bookmarklet put the reply on the clipboard, so one click adds it. The click lets the browser read it.
function showRelayBar() {
  closeRelayBar();
  const btn = h('button', {
    type: 'button', class: 'btn btn--primary', onclick: async () => {
      let t = '';
      try { t = await navigator.clipboard.readText(); } catch (e) {
        toast('The browser blocked reading the clipboard. Open "+ Add reply" and paste with ⌘V or Ctrl+V.', true);
        return;
      }
      if (!t.trim()) { toast('The clipboard is empty. Click the bookmark on the chat page again.', true); return; }
      closeRelayBar();
      handOff({ text: t, label: 'clipboard', assistant: 'auto' });
    },
  }, 'Add from clipboard');
  relayBar = h('div', { class: 'relaybar', role: 'dialog', 'aria-label': 'Add the reply' },
    h('p', null, 'The chat tab could not send the reply here. The bookmark copied it to your clipboard.'),
    h('div', { class: 'relaybar__btns' }, btn,
      h('button', { type: 'button', class: 'btn btn--ghost', onclick: closeRelayBar }, 'Not now')));
  document.body.append(relayBar);
  btn.focus();
}

function armRelay() {
  if (location.hash !== '#receive') return;
  relayArmedUntil = Date.now() + 30000;
  try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* ignore */ }
  const armedAt = relayArmedUntil;
  setTimeout(() => { if (relayArmedUntil === armedAt) showRelayBar(); }, 3000);
}

const holdsFile = () => hasData() && !state.loadedDemo;

function addRelayed(r) {
  const auto = !r.assistant || r.assistant === 'auto';
  if (ingestText(r.text, r.label, r.assistant)) afterAdd(auto ? 'Reply added.' : 'Reply added from ' + name(r.assistant) + '.');
}

// A fresh tab hands the reply to an open tab that already holds a file, so all replies end up in one file.
function handOff(r) {
  if (!relayBus || holdsFile()) { addRelayed(r); return; }
  const ask = Math.random().toString(36).slice(2);
  let taken = false;
  const onReply = (e) => {
    const m = e.data || {};
    if (taken || m.type !== 'have-file' || m.ask !== ask) return;
    taken = true;
    relayBus.removeEventListener('message', onReply);
    relayBus.postMessage({ type: 'take', ask, to: m.from, reply: r });
    toast('Sent to your open AI Dossier tab. You can close this tab.');
    setTimeout(() => { try { window.close(); } catch (err) { /* only script-opened tabs close */ } }, 1200);
  };
  relayBus.addEventListener('message', onReply);
  relayBus.postMessage({ type: 'who-has-file', ask, from: TAB_ID });
  setTimeout(() => { if (!taken) { taken = true; relayBus.removeEventListener('message', onReply); addRelayed(r); } }, 400);
}

if (relayBus) relayBus.addEventListener('message', (e) => {
  const m = e.data || {};
  if (m.type === 'who-has-file' && m.from !== TAB_ID && holdsFile()) relayBus.postMessage({ type: 'have-file', ask: m.ask, from: TAB_ID });
  else if (m.type === 'take' && m.to === TAB_ID && m.reply && typeof m.reply.text === 'string') addRelayed(m.reply);
});

window.addEventListener('hashchange', armRelay);
window.addEventListener('message', (e) => {
  const r = relayAccept(e.origin, e.data, Date.now(), relayArmedUntil);
  if (!r) return;
  relayArmedUntil = 0;
  closeRelayBar();
  try { e.source.postMessage({ type: 'aidossier-ack' }, e.origin); } catch (err) { /* sender gone */ }
  handOff(r);
});

// "#demo", "#demo/graph", "#demo/wrapped/7": open the fictional demo at once (for links in posts and screenshots).
function demoFromHash() {
  const m = /^#demo(?:\/(wrapped|graph|review|personality|share))?(?:\/(\d+))?$/.exec(location.hash || '');
  if (!m) return false;
  loadDemo();
  if (m[2]) state.storyIndex = Number(m[2]);
  go(m[1] || 'wrapped');
  return true;
}

function boot() {
  armRelay();
  const embedded = document.getElementById('dossier-data');
  if (embedded && embedded.textContent.trim()) {
    if (ingestText(embedded.textContent, 'embedded dossier', 'auto')) { go('wrapped'); return; }
  }
  if (demoFromHash()) return;
  go('landing');
}
window.addEventListener('hashchange', () => { if (!holdsFile()) demoFromHash(); });
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();

}
})();
