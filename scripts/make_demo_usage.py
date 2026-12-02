#!/usr/bin/env python3
"""Write examples/demo/usage-export.json: a fictional ChatGPT export for "Mira", calendar year 2026.

Standard library only. Fixed seed, so the file is the same on every run.
Everything here is made up. No real person or conversation.

    python3 scripts/make_demo_usage.py
"""
from __future__ import annotations

import json
import random
from datetime import datetime, timedelta, timezone
from pathlib import Path

SEED = 2026
OUT = Path(__file__).resolve().parent.parent / 'examples' / 'demo' / 'usage-export.json'
N_CONVS = 350

# Hour of day (UTC, treated as Mira's clock) for the start of a chat. 00:00-04:59 is about a quarter.
HOUR_W = [5.5, 6, 5.5, 3, 0.7, 0.5, 1, 2, 4, 6, 7, 6, 6, 5, 6, 6, 5, 4, 4, 4, 5, 6, 8, 7]
MONTH_W = [0.8, 0.85, 0.9, 0.95, 1.0, 1.0, 1.05, 1.1, 1.15, 1.2, 1.25]  # Jan..Nov: use grows
DAY_TOPIC_W = {'code': 22, 'writing': 18, 'work': 14, 'learning': 10, 'money': 8, 'travel': 7, 'food': 7, 'health': 8, 'relationships': 6}
NIGHT_TOPIC_W = {'code': 8, 'writing': 5, 'work': 4, 'learning': 6, 'money': 6, 'travel': 2, 'food': 2, 'health': 32, 'relationships': 28}

SLEEP_VARIANTS = [
    "Why can't I fall asleep before 3 am?",
    "Why can't I fall asleep before 3 am again, what is wrong with me?",
    "Why can't I fall asleep before 3 am, any tips?",
    "Why can't I fall asleep before 3 am lately?",
    "Still can't fall asleep before 3 am. Why?",
    "Why can't I fall asleep before 3 am even when I am tired?",
]

# Question and explain templates. Slots come from VOCAB, so two prompts rarely look alike.
VOCAB = {
    'code': (['parse', 'cache', 'debounce', 'paginate', 'serialize', 'retry', 'validate', 'batch', 'profile', 'refactor', 'mock', 'lint'],
             ['csv files', 'a search box', 'a webhook', 'a cron job', 'a small api', 'a form', 'a sqlite table', 'a queue', 'a log file', 'a plugin'],
             ['python', 'javascript', 'sql', 'bash', 'typescript', 'go']),
    'writing': (['tone', 'opening line', 'title', 'ending', 'structure', 'length'],
                ['a cover letter', 'a blog post', 'a toast', 'a newsletter', 'a short story', 'an essay'],
                ['too stiff', 'too long', 'too vague', 'too cold', 'a bit flat']),
    'work': (['ask for a raise', 'say no to extra work', 'prepare for a review', 'run a meeting', 'give feedback', 'plan a quarter'],
             ['my manager', 'a new coworker', 'my team', 'a client', 'my boss', 'a recruiter'],
             ['this week', 'on monday', 'before friday', 'next month']),
    'learning': (['photosynthesis', 'compound interest', 'the french revolution', 'bayes rule', 'recursion', 'inflation', 'tides', 'vaccines'],
                 ['for my exam', 'for a ten year old', 'with an example', 'in plain words', 'for a quiz'],
                 ['in one minute', 'step by step', 'with a metaphor']),
    'money': (['pay down debt', 'build savings', 'split rent', 'plan a budget', 'file my tax', 'compare a loan'],
              ['with a small salary', 'as a freelancer', 'with two roommates', 'before the year ends'],
              ['monthly', 'this spring', 'over five years']),
    'travel': (['Lisbon', 'Kyoto', 'Oaxaca', 'Tbilisi', 'Porto', 'Hanoi'],
               ['for four days', 'on a small budget', 'in october', 'with a slow pace'],
               ['a hotel', 'a flight', 'a visa', 'an itinerary']),
    'food': (['a lentil soup', 'a quick curry', 'a plum cake', 'a green sauce', 'fresh noodles', 'a bean stew'],
             ['for two', 'without an oven', 'for a picnic', 'in thirty minutes'],
             ['dinner', 'a meal', 'a recipe']),
    'health': (['a sore neck', 'a racing heart', 'low energy', 'dry eyes', 'a tight back', 'afternoon anxiety', 'a stress headache'],
               ['at night', 'after coffee', 'before bed', 'in the morning', 'when I am anxious'],
               ['diet', 'workout', 'doctor', 'pain']),
    'relationships': (['my partner', 'my sister', 'my mom', 'an old friend', 'my roommate', 'my dad'],
                      ['stopped answering', 'seems distant', 'forgot my birthday', 'keeps cancelling', 'said something harsh'],
                      ['again', 'last week', 'on the phone', 'in the group chat']),
}

QUESTION_T = {
    'code': ["How do I {a} {b} in {c}?", "What is the cleanest way to {a} {b} in {c}?", "Should I {a} {b} in {c} or somewhere else?"],
    'writing': ["How can I fix the {a} of {b} that feels {c}?", "Is the {a} of {b} {c}?"],
    'work': ["How should I {a} with {b} {c}?", "When is a good time to {a} with {b}, {c}?"],
    'learning': ["Can you explain {a} {b}, {c}?", "Why does {a} work, {b}?", "What is {a} {b}, {c}?"],
    'money': ["How do I {a} {b}, {c}?", "Is it smart to {a} {b} {c}?"],
    'travel': ["What should I know about {a} {b}, {c}?", "Which {c_} is best for {a} {b}?"],
    'food': ["How do I make {a} {b}?", "What goes well with {a} {b}?"],
    'health': ["What could cause {a} {b}?", "Is {a} {b} a sign of something?"],
    'relationships': ["Why does {a} keep acting like this, {b} {c}?", "How do I talk to {a} when they {b}?"],
}
DELEGATE_T = {
    'code': ["Write a function to {a} {b} in {c}.", "Fix the {a} code for {b}, it is in {c}.", "Generate a {c} script to {a} {b}."],
    'writing': ["Rewrite the {a} of {b}, it feels {c}.", "Draft {b} with a warmer {a}.", "Polish {b}, the {a} is {c}."],
    'work': ["Draft a message to {b} to {a} {c}.", "Plan how to {a} with {b} {c}.", "Write talking points to {a} with {b}."],
    'learning': ["Summarize {a} {b}.", "Create a short quiz on {a} {b}.", "Make flashcards about {a}, {b}."],
    'money': ["Make a plan to {a} {b}, {c}.", "Create a spreadsheet layout to {a} {b}.", "Plan how to {a} {b} {c}."],
    'travel': ["Plan {b} in {a}, {c}.", "Build an itinerary for {a} {b}.", "Draft a packing list for {a} {b}."],
    'food': ["Create a menu around {a} {b}.", "Write a shopping list for {a} {b}.", "Plan a week of meals with {a}."],
    'health': ["Make a gentle plan for {a} {b}.", "Create a short routine for {a} {b}."],
    'relationships': ["Draft a calm message to {a} who {b}.", "Write what I want to say to {a} {c}."],
}
TITLES = {
    'code': 'Code help', 'writing': 'Writing help', 'work': 'Work thoughts', 'learning': 'Study notes', 'money': 'Money planning',
    'travel': 'Trip ideas', 'food': 'Dinner ideas', 'health': 'Body and sleep', 'relationships': 'People stuff',
}
FOLLOW = ["ok, go on", "more detail on the second one", "got it, next step", "hmm, not sure about that", "ok that helps a bit",
          "and the third point", "keep going", "ok, shorter version", "makes sense so far", "one more angle on that"]
PUSH = ["that's wrong, try again", "are you sure?", "no, that doesn't work", "incorrect, try again", "still not right"]
THANKS = ["thanks!", "thank you, that helps", "thx", "thanks a lot", "ty, that is what I needed", "appreciate it"]
ASSIST = ["Here is a clear way to think about it, with a few steps you can try today.",
          "Short answer first, then the reasons, then one small thing to try next.",
          "That depends on a few things. Here are the main options and when each one fits.",
          "Good question. Start with the simplest version, then adjust if it does not fit.",
          "Here is a draft you can edit. Tell me what to change and I will refine it."]


def pick_weighted(rng, table):
    keys = list(table)
    return rng.choices(keys, weights=[table[k] for k in keys])[0]


ADJ = ['small', 'old', 'tricky', 'quiet', 'busy', 'new', 'odd', 'tiny', 'heavy', 'bright', 'slow', 'rough', 'plain', 'late', 'early',
       'messy', 'tidy', 'sharp', 'soft', 'cold', 'warm', 'huge', 'narrow', 'broken', 'spare', 'daily', 'weekly', 'shared', 'rented', 'borrowed']
NOUN = ['garden', 'laptop', 'kitchen', 'bike', 'schedule', 'notebook', 'balcony', 'project', 'neighbor', 'cat', 'bakery', 'train', 'shelf',
        'studio', 'lamp', 'spreadsheet', 'backpack', 'camera', 'plant', 'library', 'market', 'bridge', 'canal', 'ferry', 'attic', 'cellar',
        'inbox', 'printer', 'ladder', 'kettle', 'sofa', 'window', 'fence', 'stairs', 'radio', 'tram', 'museum', 'orchard', 'workshop', 'pier']
CONTEXT = ["I want to keep it simple", "the timing is what worries me", "I have about an hour tonight", "my situation is a bit unusual",
           "it should fit on one page", "I do not have much budget", "I tried the obvious fix already", "I need something I can reuse",
           "the first version was too long", "I am new to all of this", "I want two options to compare", "keep the tone calm and direct"]


def fill(rng, template, topic):
    a, b, c = (rng.choice(v) for v in VOCAB[topic])
    text = template.format(a=a, b=b, c=c, c_=rng.choice(['hotel', 'flight', 'route']))
    # a unique detail keeps two prompts from looking alike
    if text.endswith('?'):
        return text + f' It is for my {rng.choice(ADJ)} {rng.choice(NOUN)}.'
    return text[:-1] + f' for my {rng.choice(ADJ)} {rng.choice(NOUN)}.'


def make_user_text(rng, topic, delegate, please):
    if delegate:
        text = fill(rng, rng.choice(DELEGATE_T[topic]), topic)
        if please:
            text = 'Please ' + text[0].lower() + text[1:]
        return text
    return fill(rng, rng.choice(QUESTION_T[topic]), topic)


def build():
    rng = random.Random(SEED)
    start = datetime(2026, 1, 1, tzinfo=timezone.utc)
    sleep_days = sorted(rng.sample(range(25, 325), 12))
    sleep_set = {d: SLEEP_VARIANTS[i % len(SLEEP_VARIANTS)] for i, d in enumerate(sleep_days)}
    # day of year per conversation: month weights, then a random day inside the month
    month_len = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30]
    month_start = [sum(month_len[:i]) for i in range(11)]
    plan = []
    for i in range(N_CONVS):
        mo = rng.choices(range(11), weights=MONTH_W)[0]
        plan.append(month_start[mo] + rng.randrange(month_len[mo]))
    plan.sort()
    for d in sleep_days:  # make sure each sleep day holds a sleep chat
        plan[rng.randrange(len(plan))] = d
    plan.sort()

    convs = []
    used_sleep = set()
    for ci, doy in enumerate(plan):
        month = min(10, doy // 30)
        progress = month / 10
        sleepy = doy in sleep_set and doy not in used_sleep
        if sleepy:
            used_sleep.add(doy)
            hour = rng.choice([0, 1, 1, 2, 2, 3])
        else:
            hour = rng.choices(range(24), weights=HOUR_W)[0]
        night = hour < 5
        topic = 'health' if sleepy else pick_weighted(rng, NIGHT_TOPIC_W if night else DAY_TOPIC_W)
        t0 = start + timedelta(days=doy, hours=hour, minutes=rng.randrange(60), seconds=rng.randrange(60))
        n_turns = rng.choice([2, 3, 4, 5, 5, 6, 7, 8, 9]) + (1 if night else 0)
        p_delegate = 0.08 + 0.95 * progress
        p_thanks = max(0.1, 0.65 - 0.55 * max(0.0, (progress - 0.3) / 0.7))
        model = rng.choices(['gpt-5', 'gpt-5-mini', 'gpt-4o'], weights=[60, 30, 10] if month < 5 else [65, 35, 0])[0]
        cid = f'{rng.getrandbits(48):012x}'
        mapping, last_id, t = {}, 'root', t0.timestamp()
        mapping['root'] = {'id': 'root', 'message': None, 'parent': None, 'children': []}

        def add(parent, role, text, t, hidden=False, mdl=None):
            nid = f'{rng.getrandbits(32):08x}'
            msg = {'author': {'role': role}, 'create_time': round(t, 1), 'content': {'content_type': 'text', 'parts': [text]}}
            meta = {}
            if hidden:
                meta['is_visually_hidden_from_conversation'] = True
            if mdl:
                meta['model_slug'] = mdl
            if meta:
                msg['metadata'] = meta
            mapping[nid] = {'id': nid, 'message': msg, 'parent': parent, 'children': []}
            mapping[parent]['children'].append(nid)
            return nid

        last_id = add('root', 'system', 'You are a helpful assistant.', t, hidden=True)
        for turn in range(n_turns):
            t += rng.randrange(25, 150)
            kind = 'x'
            if turn == 0 and sleepy:
                text = sleep_set[doy]
            elif turn == n_turns - 1 and turn > 0 and rng.random() < p_thanks:
                text = rng.choice(THANKS)
            elif turn > 0 and rng.random() < 0.05:
                text = rng.choice(PUSH)
            elif turn == 0 or rng.random() < 0.45:
                delegate = rng.random() < p_delegate
                text = make_user_text(rng, topic, delegate, rng.random() < 0.1)
                kind = 'd' if delegate else 'q'
            else:
                text = rng.choice(FOLLOW)
                kind = 'f'
            # Over the year Mira writes longer prompts, with more context.
            if kind != 'x' and rng.random() < progress * 0.9:
                clause = rng.choice(CONTEXT)
                if kind == 'q':
                    text = clause[0].upper() + clause[1:] + '. ' + text
                elif kind == 'd':
                    text = text + ' ' + clause[0].upper() + clause[1:] + '.'
                else:
                    text = text + ', ' + clause
            if rng.random() < 0.015:
                text = 'Sorry, ' + text[0].lower() + text[1:]
            # An edit: a first try that was replaced. It stays in the mapping as a side branch.
            if turn > 0 and rng.random() < 0.02:
                old = add(last_id, 'user', text.split(',')[0] + '?', t - 20)
                add(old, 'assistant', rng.choice(ASSIST), t - 10, mdl=model)
            u = add(last_id, 'user', text, t)
            t += rng.randrange(6, 40)
            reply = rng.choice(ASSIST)
            if rng.random() < 0.035:  # a regeneration: two replies, the chat follows the second
                add(u, 'assistant', rng.choice(ASSIST), t - 4, mdl=model)
            last_id = add(u, 'assistant', reply, t, mdl=model)
        convs.append({
            'id': cid, 'conversation_id': cid, 'title': TITLES[topic] + (' (late)' if night else ''),
            'create_time': round(t0.timestamp(), 1), 'current_node': last_id, 'mapping': mapping,
        })
    return convs


def main():
    convs = build()
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(convs, separators=(',', ':'), ensure_ascii=False), encoding='utf-8')
    print(f'wrote {OUT} ({OUT.stat().st_size / 1e6:.2f} MB, {len(convs)} conversations)')


if __name__ == '__main__':
    main()
