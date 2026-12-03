import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const ctx = vm.createContext({ Blob, DecompressionStream, TextDecoder });
vm.runInContext(fs.readFileSync(path.join(root, 'aidossier/web/app.js'), 'utf8'), ctx, { filename: 'app.js' });
const A = ctx.AIDossier;
const J = (x) => JSON.parse(JSON.stringify(x)); // strip vm-realm prototypes for deepEqual

const mk = (o) => A.finalizeClaim(Object.assign({
  category: 'location', predicate: 'lives_in', object: 'Lisbon', statement: 'You live in Lisbon.',
  confidence: 0.9, basis: 'stated', assistants: ['chatgpt'], evidence: [],
}, o));

test('exposes the documented API and has no document in node', () => {
  for (const k of ['creepiness', 'creepyPlan', 'normalize', 'claimKey', 'finalizeClaim', 'parsePromptReply', 'mergeClaims', 'findContradictions', 'buildGraph', 'archetype', 'accuracy']) {
    assert.equal(typeof A[k], 'function', k);
  }
});

test('normalize mirrors schema.py', () => {
  assert.equal(A.normalize('  Lisbon, Portugal! '), 'lisbon portugal');
  assert.equal(A.normalize('Café  São_Paulo'), 'cafe sao_paulo');
  assert.equal(A.normalize(null), '');
});

test('claimKey and claimId match Python (sha1 of the key)', () => {
  const c = { subject: ' You ', category: 'location', predicate: 'Lives In', object: 'Lisbon' };
  assert.equal(A.claimKey(c), 'you|location|lives in|lisbon');
  assert.equal(A.claimKey({ subject: '', category: 'x', predicate: 'a', object: 'b' }), 'you|x|a|b');
  assert.equal(A.sha1hex('abc'), 'a9993e364706816aba3e25717850c26c9cd0d89d');
  // python: hashlib.sha1(b'you|location|lives_in|lisbon').hexdigest()[:12]
  assert.equal(A.claimId({ subject: 'you', category: 'location', predicate: 'lives_in', object: 'Lisbon' }), 'c_acd5a2888949');
  assert.equal(A.sha1hex('café'), 'f424452a9673918c6f09b0cdd35b20be8e6ae7d7');
});

test('finalizeClaim coerces fields', () => {
  const c = A.finalizeClaim({
    category: 'Hobbies', predicate: 'Likes To', object: '  Climbing ', statement: ' You climb. ', confidence: 85,
    basis: 'GUESS', subject: 'The User', sensitive: 'none', assistants: ['gpt', 'claude', 'claude'],
    evidence: [{ source: 's1', quote: '  hi  ' }],
  });
  assert.equal(c.category, 'other');
  assert.equal(c.predicate, 'likes_to');
  assert.equal(c.object, 'Climbing');
  assert.equal(c.confidence, 0.85);
  assert.equal(c.basis, 'inferred');
  assert.equal(c.subject, 'you');
  assert.equal(c.sensitive, null);
  assert.deepEqual(J(c.assistants), ['claude', 'other']);
  assert.equal(c.evidence[0].quote, 'hi');
  assert.match(c.id, /^c_[0-9a-f]{12}$/);
  assert.equal(A.finalizeClaim({ predicate: '', object: 'x', statement: 's', confidence: 'abc' }).confidence, 0.5);
  assert.equal(A.finalizeClaim({ object: 'x', sensitive: 'Religion' }).sensitive, 'religion');
});

const REPLY = {
  format: 'aidossier-prompt/1', assistant: 'claude',
  claims: [
    { category: 'location', statement: 'You live in Lisbon.', predicate: 'lives_in', object: 'Lisbon', subject: 'you', basis: 'stated', confidence: 0.9, sensitive: 'none', why: 'You said you moved.', first_noticed: '2025-03' },
    { category: 'weird', statement: 'You are 30.', predicate: 'age', object: '30', basis: 'inferred', confidence: 70, sensitive: 'health', why: 'Style.', first_noticed: null },
  ],
};

test('parsePromptReply: plain JSON, fence with prose, bare list', () => {
  const a = A.parsePromptReply(JSON.stringify(REPLY), { sourceId: 's7' });
  assert.equal(a.ok, true);
  assert.equal(a.assistant, 'claude');
  assert.equal(a.claims.length, 2);
  const c = a.claims[0];
  assert.deepEqual(J(c.assistants), ['claude']);
  assert.equal(c.first_seen, '2025-03-01T00:00:00Z');
  assert.deepEqual(J(c.evidence), [{ source: 's7', quote: 'You said you moved.', locator: 'prompt/claim/0', at: null }]);
  assert.equal(a.claims[1].category, 'other');
  assert.equal(a.claims[1].confidence, 0.7);
  assert.equal(a.claims[1].sensitive, 'health');
  assert.equal(a.claims[1].evidence[0].locator, 'prompt/claim/1');

  const fenced = 'Sure! Here you go:\n\n```json\n' + JSON.stringify(REPLY, null, 2) + '\n```\n\nHope that helps. {not json}';
  const b = A.parsePromptReply(fenced, {});
  assert.equal(b.claims.length, 2);

  const bare = A.parsePromptReply(JSON.stringify(REPLY.claims), { label: 'gemini.json' });
  assert.equal(bare.ok, true);
  assert.equal(bare.assistant, 'gemini');
  assert.equal(bare.claims.length, 2);

  const unfenced = A.parsePromptReply('Here: ' + JSON.stringify(REPLY) + ' bye', {});
  assert.equal(unfenced.claims.length, 2);

  assert.equal(A.parsePromptReply('no json here', {}).ok, false);
  assert.equal(A.parsePromptReply('{"claims": "nope"}', {}).ok, false);
});

test('parsePromptReply: unknown assistant becomes other; override wins', () => {
  const r = A.parsePromptReply(JSON.stringify({ assistant: 'mystery', claims: REPLY.claims }), {});
  assert.equal(r.assistant, 'other');
  const o = A.parsePromptReply(JSON.stringify(REPLY), { assistant: 'gemini' });
  assert.equal(o.assistant, 'gemini');
});

test('mergeClaims follows the merge rule', () => {
  const a = mk({ confidence: 0.6, basis: 'inferred', assistants: ['chatgpt'], statement: 'You live in Lisbon (a).', sensitive: null,
    first_seen: '2025-03-01T00:00:00Z', last_seen: '2025-04-01T00:00:00Z', evidence: [{ source: 's1', quote: 'q1' }, { source: 's1', quote: 'dup' }] });
  const b = mk({ confidence: 0.5, basis: 'remembered', assistants: ['claude'], statement: 'b', sensitive: 'location_precise', verdict: 'right',
    first_seen: '2025-01-01T00:00:00Z', last_seen: '2026-01-01T00:00:00Z', evidence: [{ source: 's1', quote: 'dup' }, { source: 's2', quote: 'q2' }] });
  const other = mk({ object: 'Porto', predicate: 'visits' });
  const out = A.mergeClaims([a, b, other]);
  assert.equal(out.length, 2);
  const m = out[0];
  assert.deepEqual(J(m.assistants), ['chatgpt', 'claude']);
  assert.equal(m.confidence, 0.8); // 1 - 0.4*0.5
  assert.equal(m.basis, 'remembered');
  assert.equal(m.sensitive, 'location_precise');
  assert.equal(m.first_seen, '2025-01-01T00:00:00Z');
  assert.equal(m.last_seen, '2026-01-01T00:00:00Z');
  assert.equal(m.statement, 'You live in Lisbon (a).');
  assert.equal(m.verdict, 'right');
  assert.deepEqual(J(m.evidence.map((e) => e.quote)), ['q1', 'dup', 'q2']);
  assert.equal(m.id, a.id);
  assert.equal(A.mergeClaims([mk({ confidence: 0.99 }), mk({ confidence: 0.99 })])[0].confidence, 0.99);
  const many = Array.from({ length: 12 }, (_, i) => mk({ evidence: [{ source: 's1', quote: 'q' + i }] }));
  assert.equal(A.mergeClaims(many)[0].evidence.length, 8);
});

test('findContradictions: single-valued predicates, oldest to newest', () => {
  const old = mk({ object: 'Berlin', last_seen: '2025-01-01T00:00:00Z' });
  const neu = mk({ object: 'Porto', last_seen: '2026-01-01T00:00:00Z' });
  const likes1 = mk({ predicate: 'likes', object: 'Tea', category: 'interests' });
  const likes2 = mk({ predicate: 'likes', object: 'Jazz', category: 'interests' });
  const r = A.findContradictions([neu, likes1, old, likes2]);
  assert.equal(r.length, 1);
  assert.equal(r[0].predicate, 'lives_in');
  assert.deepEqual(J(r[0].claims.map((c) => c.object)), ['Berlin', 'Porto']);
  assert.equal(r[0].old.object, 'Berlin');
  assert.equal(r[0].new.object, 'Porto');
  assert.equal(A.findContradictions([old, mk({ object: 'berlin!' })]).length, 0);
});

test('buildGraph follows the graph rule', () => {
  const a = mk({ object: 'Lisbon' });
  const b = mk({ category: 'interests', predicate: 'likes', object: 'lisbon' });
  const c = mk({ category: 'relationships', predicate: 'works_as', object: 'nurse', subject: 'Ana', confidence: 0.7 });
  const d = mk({ category: 'relationships', predicate: 'has_dog', object: 'Rex', subject: 'Ana' });
  const g = A.buildGraph([a, b, c, d]);
  assert.deepEqual(J(g.nodes.map((n) => n.id)), ['you', 'n_lisbon', 'n_nurse', 'n_ana', 'n_rex']);
  assert.equal(g.nodes[1].kind, 'place'); // first claim wins the kind
  assert.deepEqual(J(g.nodes[1].claims), [a.id, b.id]);
  assert.equal(g.nodes[3].kind, 'person');
  assert.deepEqual(J(g.edges.map((e) => [e.source, e.target, e.label])), [
    ['you', 'n_lisbon', 'lives_in'], ['you', 'n_lisbon', 'likes'],
    ['you', 'n_ana', 'knows'], ['n_ana', 'n_nurse', 'works_as'], ['n_ana', 'n_rex', 'has_dog'],
  ]);
  assert.equal(g.edges[2].claim, null);
  assert.equal(g.edges[3].claim, c.id);
  assert.equal(g.edges[3].weight, 0.7);
});

test('accuracy and archetype', () => {
  const cs = ['right', 'right', 'wrong', 'outdated', null].map((v, i) => mk({ object: 'x' + i, verdict: v }));
  const acc = A.accuracy(cs);
  assert.deepEqual(J(acc), { right: 2, wrong: 1, outdated: 1, reviewed: 4, total: 5, score: 0.5 });
  assert.equal(A.accuracy([mk({})]).score, null);
  assert.equal(A.archetype([]).name, 'The Enigma');
  const builder = Array.from({ length: 12 }, (_, i) => mk({ category: 'work', predicate: 'builds', object: 'p' + i }));
  assert.equal(A.archetype(builder).name, 'The Builder');
  const over = Array.from({ length: 12 }, (_, i) => mk({ category: 'health', sensitive: 'health', predicate: 'has', object: 'h' + i }));
  assert.equal(A.archetype(over).name, 'The Over-Sharer');
});

test('parseInput renumbers sources and accepts the sample dossier', () => {
  const sample = fs.readFileSync(path.join(root, 'examples/sample-dossier.json'), 'utf8');
  const raw = JSON.parse(sample);
  const p = A.parseInput(sample, { nextSource: 5 });
  assert.equal(p.ok, true);
  assert.equal(p.kind, 'dossier');
  assert.deepEqual(J(p.sources.map((s) => s.id)), ['s5', 's6', 's7', 's8']);
  assert.equal(p.claims.length, raw.claims.length);
  assert.ok(p.claims.every((c, i) => c.id === raw.claims[i].id), 'ids match the file (Python-compatible)');
  assert.ok(p.claims.every((c) => c.evidence.every((e) => /^s[5678]$/.test(e.source))));
  const merged = A.mergeClaims(p.claims);
  assert.equal(merged.length, raw.claims.length);
  assert.deepEqual(J(A.buildGraph(merged)), raw.graph);
  assert.equal(A.findContradictions(merged).length, 2);
  assert.ok(raw.claims.some((c) => c.verdict === null) && raw.claims.some((c) => c.verdict));
  assert.deepEqual(new Set(raw.claims.flatMap((c) => c.assistants)), new Set(['chatgpt', 'claude', 'gemini']));
  const r = A.parseInput('```json\n' + JSON.stringify(REPLY) + '\n```', { nextSource: 2, label: 'claude.json' });
  assert.equal(r.kind, 'reply');
  assert.equal(r.sources[0].id, 's2');
  assert.equal(r.sources[0].assistant, 'claude');
  assert.equal(A.parseInput('hello', {}).ok, false);
});

test('blurWords hides the object and capitalised names', () => {
  const w = A.blurWords('You live in Lisbon with Ana.', 'Lisbon');
  assert.deepEqual(J(w.filter((x) => x.red).map((x) => x.w)), ['Lisbon', 'Ana.']);
});

// ---- inference chains

const cc = (id, because, o) => Object.assign({ id, because, confidence: 0.5, sensitive: null, object: id, subject: 'you', category: 'other', predicate: 'is', basis: 'inferred' }, o);

function reply(claims) { return A.parsePromptReply(JSON.stringify({ format: 'aidossier-prompt/1', assistant: 'claude', claims }), { sourceId: 's1' }); }
const rc = (n, object, because) => ({ n, category: 'habits', predicate: 'is', object, statement: 'You ' + object + '.', subject: 'you', basis: 'inferred', confidence: 0.6, because });

test('finalizeClaim cleans because', () => {
  const c = A.finalizeClaim({ object: 'x', statement: 's', because: ['c_b', 'c_a', 'c_b', 'bad', 7, null] });
  assert.deepEqual(J(c.because), ['c_a', 'c_b']);
  assert.deepEqual(J(A.finalizeClaim({ object: 'x', statement: 's' }).because), []);
  const self = A.claimId({ subject: 'you', category: 'other', predicate: 'is', object: 'x' });
  assert.deepEqual(J(A.finalizeClaim({ object: 'x', statement: 's', because: [self] }).because), []);
});

test('parsePromptReply resolves n/because in all forms', () => {
  const r = reply([rc(1, 'a', []), rc('2', 'b', [1]), rc(3, 'c', ['#2', '1', 2.5, 'x', 99])]);
  const [a, b, c] = r.claims;
  assert.deepEqual(J(b.because), [a.id]);
  assert.deepEqual(J(c.because), [a.id, b.id].sort());
});

test('parsePromptReply default n is raw 1-based position (skipped items count)', () => {
  const r = reply([rc(undefined, 'a', undefined), 'junk', Object.assign(rc(undefined, 'c', [1, 2]), { n: undefined })]);
  assert.equal(r.claims.length, 2);
  // item 2 was skipped but counted, so only position 1 resolves
  assert.deepEqual(J(r.claims[1].because), [r.claims[0].id]);
});

test('parsePromptReply drops self and unknown, first duplicate n wins', () => {
  const r = reply([rc(1, 'a', [1, 5]), rc(1, 'dup', []), rc(2, 'b', [1, 1])]);
  assert.deepEqual(J(r.claims[0].because), []);
  assert.deepEqual(J(r.claims[2].because), [r.claims[0].id]);
});

test('mergeClaims unions because and drops dangling ids', () => {
  const a = mk({ object: 'A' }), b = mk({ object: 'B' });
  const x1 = mk({ object: 'X', because: [a.id] }), x2 = mk({ object: 'X', assistants: ['claude'], because: [b.id, 'c_gone'] });
  const m = A.mergeClaims([a, b, x1, x2]);
  const x = m.find((c) => c.object === 'X');
  assert.deepEqual(J(x.because), [a.id, b.id].sort());
  assert.deepEqual(J(A.mergeClaims([x1]).find((c) => c.object === 'X').because), []);
});

test('chainFor: longest, cycles, cap, ties', () => {
  assert.deepEqual(J(A.chainFor([cc('a', [])], 'a')), ['a']);
  const cyc = [cc('a', ['b']), cc('b', ['a'])];
  assert.deepEqual(J(A.chainFor(cyc, 'a')), ['b', 'a']);
  const long = ['g', 'f', 'e', 'd', 'c', 'b', 'a'].map((id, i, arr) => cc(id, i < arr.length - 1 ? [arr[i + 1]] : []));
  // a <- b <- ... <- g would be 7 claims; the cap is 6
  const longer = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id, i, arr) => cc(id, i ? [arr[i - 1]] : []));
  assert.equal(A.chainFor(longer, 'g').length, 6);
  assert.deepEqual(J(A.chainFor(longer, 'g')), ['b', 'c', 'd', 'e', 'f', 'g']);
  // tie: equal length. Higher confidence sum wins.
  const t1 = [cc('r1', [], { confidence: 0.9 }), cc('r2', [], { confidence: 0.2 }), cc('x', ['r1', 'r2'])];
  assert.deepEqual(J(A.chainFor(t1, 'x')), ['r1', 'x']);
  // equal sums: smaller root id, then smaller second id
  const t2 = [cc('r2', []), cc('r1', []), cc('x', ['r2', 'r1'])];
  assert.deepEqual(J(A.chainFor(t2, 'x')), ['r1', 'x']);
  const t3 = [cc('q', []), cc('m2', ['q']), cc('m1', ['q']), cc('x', ['m1', 'm2'])];
  assert.deepEqual(J(A.chainFor(t3, 'x')), ['q', 'm1', 'x']);
  // sums are compared rounded to 6 decimals
  const t4 = [cc('b', [], { confidence: 0.1 + 0.2 }), cc('a', [], { confidence: 0.3 }), cc('x', ['b', 'a'], { confidence: 0.5 })];
  assert.deepEqual(J(A.chainFor(t4, 'x')), ['a', 'x']);
});

test('leaves, topChains order, reach', () => {
  const cl = [
    cc('r', [], { confidence: 0.9 }), cc('m', ['r'], { confidence: 0.6 }), cc('s', ['m'], { confidence: 0.5, sensitive: 'health' }),
    cc('p', [], {}), cc('q', ['p'], { confidence: 0.99 }),
    cc('u', ['r'], { confidence: 0.4 }), cc('lone', [], {}),
  ];
  assert.deepEqual(J(A.leaves(cl)), ['s', 'q', 'u']);
  const top = J(A.topChains(cl, 3));
  assert.deepEqual(top[0], ['r', 'm', 's']); // sensitive leaf first
  assert.equal(top[1].length, 2);
  assert.deepEqual(top[1], ['p', 'q']); // higher leaf confidence among length 2
  assert.equal(J(A.topChains(cl, 1)).length, 1);
  assert.equal(A.reach(cl, 'r'), 3);
  assert.equal(A.reach(cl, 'm'), 1);
  assert.equal(A.reach(cl, 'lone'), 0);
  assert.equal(A.reach([cc('a', ['b']), cc('b', ['a'])], 'a'), 1);
});

test('buildGraph edge kinds and inference edges', () => {
  const a = mk({ object: 'Night owl', category: 'personality' }), b = mk({ object: 'Poor sleep', category: 'health', because: [] });
  const c = mk({ object: 'Ana', subject: 'Ana', category: 'relationships' });
  const d = mk({ object: 'Anxiety', category: 'health' });
  b.because = [a.id]; d.because = [b.id, d.id];
  const same = mk({ object: 'Night owl', predicate: 'is_also', category: 'personality' }); same.because = [a.id];
  const g = J(A.buildGraph([a, b, c, d, same]));
  assert.ok(g.edges.every((e) => ['fact', 'knows', 'inference'].includes(e.kind)));
  assert.equal(g.edges.filter((e) => e.kind === 'knows').length, 1);
  const inf = g.edges.filter((e) => e.kind === 'inference');
  assert.equal(inf.length, 2); // same-node edge skipped, self reference ignored
  assert.deepEqual(inf[0], { source: 'n_night_owl', target: 'n_poor_sleep', label: 'led_to', claim: b.id, weight: b.confidence, kind: 'inference' });
  assert.equal(inf[1].target, 'n_anxiety');
});

test('PROMPT text carries n and because', () => {
  const src = fs.readFileSync(path.join(root, 'aidossier/web/app.js'), 'utf8');
  const md = fs.readFileSync(path.join(root, 'aidossier/prompt.md'), 'utf8').trimEnd();
  assert.ok(src.includes(JSON.stringify(md)));
});

test('openInUrl prefills the full prompt, or opens the bare page', () => {
  const md = fs.readFileSync(path.join(root, 'aidossier/prompt.md'), 'utf8').trimEnd();
  const url = A.openInUrl({ base: 'https://chatgpt.com/', param: 'q' });
  assert.ok(url.startsWith('https://chatgpt.com/?q='));
  assert.equal(decodeURIComponent(url.split('?q=')[1]), md);
  assert.equal(A.openInUrl({ base: 'https://gemini.google.com/app', param: null }), 'https://gemini.google.com/app');
  assert.ok(url.length < 12000);
});

test('relabelBasis: inferred claims that cite a shared file become stated (mirrors Python)', () => {
  const reply = JSON.stringify({ assistant: 'chatgpt', claims: [
    { statement: 'You worked at Globex.', object: 'Globex', predicate: 'worked_at', basis: 'inferred', why: 'Your uploaded résumé lists Globex.' },
    { statement: 'You hold a PhD.', object: 'PhD', predicate: 'has_degree', basis: 'inferred', reason: 'From the PDF you shared.' },
    { statement: 'You are a night owl.', object: 'night owl', predicate: 'is', basis: 'inferred', why: 'You message me after midnight.' },
    { statement: 'You look about 30.', object: 'about 30', predicate: 'age', basis: 'inferred', why: 'From a photo you sent.' },
    { statement: 'You live in Lisbon.', object: 'Lisbon', predicate: 'lives_in', basis: 'remembered', why: 'Saved in memory from a file.' },
  ] });
  const claims = A.parsePromptReply(reply, { sourceId: 's1' }).claims || A.parsePromptReply(reply, { sourceId: 's1' });
  assert.deepEqual(Array.from(claims, (c) => c.basis), ['stated', 'stated', 'inferred', 'inferred', 'remembered']);
});

// ---- own guesses vs model guesses

const SRC_P = { id: 's1', kind: 'prompt_response', assistant: 'claude', label: 'claude.json', item_count: 1 };
const SRC_E = { id: 's2', kind: 'chatgpt_export', assistant: 'chatgpt', label: 'export.zip', item_count: 9, extractor: 'heuristic+local:qwen3.5:2b' };
const ev = (source) => ({ source, quote: 'q', locator: null, at: null });

test('isOwnGuess: prompt source counts, export source does not', () => {
  assert.equal(A.isOwnGuess(mk({ basis: 'inferred', evidence: [ev('s1')] }), [SRC_P, SRC_E]), true);
  assert.equal(A.isOwnGuess(mk({ basis: 'inferred', evidence: [ev('s2')] }), [SRC_P, SRC_E]), false);
});

test('isOwnGuess: mixed evidence, non-inferred, unknown source', () => {
  assert.equal(A.isOwnGuess(mk({ basis: 'inferred', evidence: [ev('s2'), ev('s1')] }), [SRC_P, SRC_E]), true);
  assert.equal(A.isOwnGuess(mk({ basis: 'stated', evidence: [ev('s1')] }), [SRC_P]), false);
  assert.equal(A.isOwnGuess(mk({ basis: 'inferred', evidence: [ev('s9')] }), [SRC_P]), false);
  assert.equal(A.isOwnGuess(mk({ basis: 'inferred', evidence: [] }), [SRC_P]), false);
});

test('isOwnGuess: old sources without extractor still work', () => {
  assert.equal('extractor' in SRC_P, false);
  assert.equal(A.isOwnGuess(mk({ basis: 'inferred', evidence: [ev('s1')] }), [SRC_P]), true);
  assert.equal(A.isOwnGuess(mk({ basis: 'inferred', evidence: [ev('s1')] }), undefined), false);
});

test('guessCardPlan switches between "You never said this" and "Unlock its guesses"', () => {
  const own = mk({ object: 'a', basis: 'inferred', evidence: [ev('s1')] });
  const m1 = mk({ object: 'b', basis: 'inferred', evidence: [ev('s2')] });
  const m2 = mk({ object: 'c', basis: 'inferred', evidence: [ev('s2')] });
  const stated = mk({ object: 'd', basis: 'stated', evidence: [ev('s2')] });
  let p = A.guessCardPlan([own, m1, m2, stated], [SRC_P, SRC_E]);
  assert.equal(p.card, 'inferred');
  assert.equal(p.own.length, 1);
  assert.equal(p.modelCount, 2);
  p = A.guessCardPlan([m1, m2, stated], [SRC_P, SRC_E]);
  assert.equal(p.card, 'unlock');
  assert.equal(p.modelCount, 2);
  p = A.guessCardPlan([stated], [SRC_E]);
  assert.equal(p.card, 'unlock');
  assert.equal(p.modelCount, 0);
});

test('parseInput keeps Source.extractor on dossier files', () => {
  const file = { format: 'aidossier/1', sources: [SRC_E, SRC_P], claims: [] };
  const r = A.parseInput(JSON.stringify(file), { nextSource: 4 });
  assert.equal(r.sources[0].extractor, 'heuristic+local:qwen3.5:2b');
  assert.equal(r.sources[0].id, 's4');
  assert.equal('extractor' in r.sources[1], false);
});

test('assistant name detection mirrors Python', () => {
  const cases = { 'gpt-memory.md': 'chatgpt', 'GPT5 reply.json': 'chatgpt', 'openai_export.zip': 'chatgpt',
    'chatgpt.json': 'chatgpt', 'claude-memory.txt': 'claude', 'anthropic.json': 'claude',
    'gemini.json': 'gemini', 'egypt-trip.md': null, 'notes.txt': null };
  for (const [name, want] of Object.entries(cases)) assert.equal(A.guessAssistant(name), want, name);
});

// ---------------------------------------------------------------- categorized graph view

const VG = (claims, exp, f) => J(A.viewGraph(claims, [], new Set(exp || []), f || {}));
const ids = (g) => g.nodes.map((n) => n.id);
const edge = (g, s, t, kind) => g.edges.find((e) => e.source === s && e.target === t && (!kind || e.kind === kind));

function sample() {
  const a = mk({ category: 'location', predicate: 'lives_in', object: 'Lisbon' });
  const b = mk({ category: 'location', predicate: 'visited', object: 'Porto', confidence: 0.5 });
  const c = mk({ category: 'health', predicate: 'has', object: 'Insomnia', sensitive: 'health', basis: 'inferred', confidence: 0.7 });
  const d = mk({ category: 'work', predicate: 'works_as', object: 'Engineer', confidence: 0.8 });
  const e = mk({ category: 'relationships', predicate: 'sister', object: 'Teacher', subject: 'Ana', confidence: 0.6 });
  return [a, b, c, d, e];
}

test('viewGraph collapsed: only You and hubs with counts', () => {
  const g = VG(sample());
  assert.deepEqual(ids(g), ['you', 'cat:location', 'cat:work', 'cat:relationships', 'cat:health']);
  const loc = g.nodes.find((n) => n.id === 'cat:location');
  assert.equal(loc.kind, 'category');
  assert.equal(loc.label, 'Location');
  assert.equal(loc.count, 2);
  assert.equal(loc.sensitive, 0);
  assert.equal(g.nodes.find((n) => n.id === 'cat:health').sensitive, 1);
  assert.equal(g.edges.length, 4);
  assert.ok(g.edges.every((x) => x.source === 'you' && x.kind === 'group'));
});

test('viewGraph one hub expanded: children and person nodes hang off the hub', () => {
  const g = VG(sample(), ['location', 'relationships']);
  assert.ok(edge(g, 'cat:location', 'n_lisbon', 'fact'));
  assert.ok(edge(g, 'cat:location', 'n_porto', 'fact'));
  assert.ok(!ids(g).includes('n_insomnia'));
  assert.ok(edge(g, 'cat:relationships', 'n_ana'));
  assert.ok(edge(g, 'n_ana', 'n_teacher', 'fact'));
  assert.ok(!g.edges.some((x) => x.source === 'you' && x.target === 'n_lisbon'));
  assert.equal(g.nodes.find((n) => n.id === 'n_ana').kind, 'person');
  assert.equal(g.nodes.find((n) => n.id === 'n_lisbon').kind, 'place');
});

test('viewGraph shared object sits under the first category, thin link from the other', () => {
  const x = mk({ category: 'work', predicate: 'uses', object: 'Python' });
  const y = mk({ category: 'tech', predicate: 'likes', object: 'Python' });
  const g = VG([y, x], ['work', 'tech']);
  assert.equal(g.nodes.filter((n) => n.id === 'n_python').length, 1);
  assert.equal(g.nodes.find((n) => n.id === 'n_python').category, 'work');
  assert.ok(!edge(g, 'cat:work', 'n_python', 'fact').thin);
  assert.ok(edge(g, 'cat:tech', 'n_python', 'fact').thin);
});

test('viewGraph inference edges map to hubs, drop self loops, merge duplicates', () => {
  const p1 = mk({ category: 'habits', predicate: 'does', object: 'Late chats' });
  const p2 = mk({ category: 'habits', predicate: 'does', object: 'Coffee' });
  const q = mk({ category: 'health', predicate: 'has', object: 'Poor sleep', sensitive: 'health', basis: 'inferred', because: [p1.id, p2.id] });
  const r = mk({ category: 'habits', predicate: 'does', object: 'Night owl', because: [p1.id] });
  const cl = [p1, p2, q, r];
  const g = VG(cl);
  const e = edge(g, 'cat:habits', 'cat:health', 'inference');
  assert.equal(e.count, 2);
  assert.equal(g.edges.filter((x) => x.kind === 'inference').length, 1); // habits -> habits dropped
  const g2 = VG(cl, ['habits']);
  assert.ok(edge(g2, 'n_late_chats', 'cat:health', 'inference'));
  assert.ok(edge(g2, 'n_coffee', 'cat:health', 'inference'));
  assert.ok(edge(g2, 'n_late_chats', 'n_night_owl', 'inference'));
  assert.equal(edge(g2, 'n_late_chats', 'cat:health', 'inference').count, 1);
});

test('viewGraph applies filters before grouping', () => {
  const cl = sample();
  const g = VG(cl, [], { hideSensitive: true });
  assert.ok(!ids(g).includes('cat:health'));
  assert.equal(VG(cl, [], { basis: 'inferred' }).nodes.length, 2);
  assert.equal(VG(cl, [], { category: 'location' }).nodes.find((n) => n.id === 'cat:location').count, 2);
  assert.equal(VG(cl, [], { assistant: 'gemini' }).nodes.length, 1);
});

test('viewGraph reasoning only keeps claims in a chain', () => {
  const p = mk({ category: 'habits', predicate: 'does', object: 'Late chats' });
  const q = mk({ category: 'health', predicate: 'has', object: 'Poor sleep', because: [p.id] });
  const lone = mk({ category: 'work', predicate: 'works_as', object: 'Engineer' });
  const g = VG([p, q, lone], [], { reasoning: true });
  assert.deepEqual(ids(g).sort(), ['cat:habits', 'cat:health', 'you']);
  assert.equal(g.nodes.find((n) => n.id === 'cat:habits').count, 1);
});

test('viewGraph caps a hub at 40 children and adds a +N more node', () => {
  const cl = [];
  for (let i = 0; i < 45; i++) cl.push(mk({ category: 'interests', predicate: 'likes', object: 'Thing ' + i, confidence: 0.3 + i / 100 }));
  const g = VG(cl, ['interests']);
  const kids = g.nodes.filter((n) => n.category === 'interests' && n.kind === 'topic');
  assert.equal(kids.length, 40);
  const more = g.nodes.find((n) => n.id === 'more:interests');
  assert.equal(more.label, '+5 more');
  assert.equal(more.count, 5);
  assert.ok(!ids(g).includes('n_thing_0')); // lowest confidence dropped
  assert.ok(ids(g).includes('n_thing_44'));
  assert.equal(g.nodes.find((n) => n.id === 'cat:interests').count, 45);
});

test('category colors cover every category with AA contrast on the dark background', () => {
  const lum = (hex) => {
    const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
    return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
  };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  for (const cat of A.CATEGORIES) {
    const col = A.CATEGORY_COLOR[cat];
    assert.ok(col, cat);
    assert.ok(ratio(col, '#0c0b09') >= 4.5, cat + ' vs background');
  }
});

test('fitBox fits all nodes with a margin and clamps zoom', () => {
  const f = A.fitBox([{ x: -100, y: 0, r: 0 }, { x: 100, y: 0, r: 0 }], 480, 400, 40);
  assert.equal(f.k, 2); // width gives 2, within the clamp
  const g = J(A.fitBox([{ x: -1000, y: -1000, r: 5 }, { x: 1000, y: 1000, r: 5 }], 400, 400, 40));
  assert.equal(g.k, 0.35);
  assert.deepEqual(J(A.fitBox([], 400, 400)), { k: 1, x: 0, y: 0 });
});

test('edgeName humanizes predicates and aggregates inference', () => {
  assert.equal(A.edgeName({ kind: 'fact', label: 'lives_in' }), 'lives in');
  assert.equal(A.edgeName({ kind: 'fact', label: 'works_as' }), 'works as');
  assert.equal(A.edgeName({ kind: 'inference', label: 'led_to', count: 1 }), 'led to');
  assert.equal(A.edgeName({ kind: 'inference', label: 'led_to', count: 3 }), 'led to ×3');
  assert.equal(A.edgeName({ kind: 'group', label: '' }), '');
  assert.equal(A.edgeName({ kind: 'knows', label: 'knows' }), '');
  assert.equal(A.edgeName(null), '');
});

test('viewGraph edges carry labels; spokes have none', () => {
  const p = mk({ category: 'habits', predicate: 'stays_up', object: 'Late chats' });
  const q = mk({ category: 'health', predicate: 'has', object: 'Poor sleep', because: [p.id] });
  const g = VG([p, q], ['habits']);
  assert.equal(edge(g, 'cat:habits', 'n_late_chats', 'fact').label, 'stays_up');
  assert.equal(A.edgeName(edge(g, 'cat:habits', 'n_late_chats', 'fact')), 'stays up');
  assert.equal(A.edgeName(edge(g, 'n_late_chats', 'cat:health', 'inference')), 'led to');
  for (const e of g.edges.filter((x) => x.kind === 'group')) assert.equal(A.edgeName(e), '');
});

test('fitBox counts label overhang', () => {
  const plain = J(A.fitBox([{ x: -100, y: 0, r: 5 }, { x: 100, y: 0, r: 5 }], 600, 400, 40));
  const lab = J(A.fitBox([{ x: -100, y: 0, r: 5 }, { x: 100, y: 0, r: 5, lr: 160 }], 600, 400, 40));
  assert.ok(lab.k < plain.k);
  const w = 200 * lab.k + 10 * lab.k + 160; // screen width of nodes plus label
  assert.ok(w <= 600 - 80 + 1);
});

test('labelBox follows align; placeLabels respects anchors, priority and blocked boxes', () => {
  assert.deepEqual(J(A.labelBox({ x: 100, y: 50, align: 'left' }, 40, 10)), [100, 45, 40, 10]);
  assert.deepEqual(J(A.labelBox({ x: 100, y: 50, align: 'right' }, 40, 10)), [60, 45, 40, 10]);
  assert.deepEqual(J(A.labelBox({ x: 100, y: 50, align: 'center' }, 40, 10, 2)), [78, 43, 44, 14]);
  const it = (id, priority, anchors, w = 40, h = 10) => ({ id, w, h, priority, anchors });
  const P = (x, y, align = 'left') => ({ x, y, align });
  let out = J(A.placeLabels([it('lo', 1, [P(0, 0)]), it('hi', 9, [P(10, 0)])], []));
  assert.deepEqual(out.map((o) => o.id), ['hi']);
  out = J(A.placeLabels([it('a', 5, [P(0, 0)]), it('b', 1, [P(5, 0), P(100, 0)])], []));
  assert.equal(out.find((o) => o.id === 'b').anchor, 1);
  out = J(A.placeLabels([it('c', 1, [P(0, 0), P(50, 0)])], [[0, -5, 30, 10]]));
  assert.equal(out[0].anchor, 1);
  assert.deepEqual(J(A.placeLabels([it('c', 1, [P(0, 0)])], [[0, -5, 30, 10]])), []);
  // right-aligned anchor: box ends at x
  out = J(A.placeLabels([it('r', 1, [P(100, 0, 'right')])], []));
  assert.equal(out[0].x, 60);
  const items = Array.from({ length: 30 }, (_, i) => it('i' + i, i, [P(i * 7 % 90, 0), P(i * 11 % 90, 14), P(i * 13 % 90, 28)]));
  const res = J(A.placeLabels(items, [[0, 36, 200, 10]]));
  for (let i = 0; i < res.length; i++) for (let j = i + 1; j < res.length; j++) {
    const a = res[i], b = res[j];
    assert.ok(!(a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y));
  }
});

// ---- surprise and creepiness (docs/SPEC.md "Creepiness (web only)")

test('surprise: parse clamps like confidence, null stays null (parity with Python)', () => {
  const r = A.parsePromptReply(JSON.stringify({ assistant: 'claude', claims: [
    { statement: 'You a.', object: 'a', surprise: 0.4 },
    { statement: 'You b.', object: 'b', surprise: 85 },
    { statement: 'You c.', object: 'c' },
    { statement: 'You d.', object: 'd', surprise: null },
    { statement: 'You e.', object: 'e', surprise: '70%' },
    { statement: 'You f.', object: 'f', surprise: 'x' },
  ] }), { sourceId: 's1' });
  assert.deepEqual(Array.from(r.claims, (c) => c.surprise), [0.4, 0.85, null, null, 0.7, null]);
  assert.equal(mk({ surprise: 3 }).surprise, 0.03);
  assert.equal(mk({}).surprise, null);
});

test('surprise: merge takes the max, null when none', () => {
  const a = mk({ surprise: 0.4 }), b = mk({ surprise: 0.85, assistants: ['claude'] }), c = mk({ object: 'Porto', statement: 'You live in Porto.' });
  const m = A.mergeClaims([a, b, c]);
  assert.equal(m.find((x) => x.object === 'Lisbon').surprise, 0.85);
  assert.equal(m.find((x) => x.object === 'Porto').surprise, null);
  assert.equal(A.mergeClaims([a, mk({ surprise: null })])[0].surprise, 0.4);
});

const OWN = [SRC_P];
const own = (o) => mk(Object.assign({ basis: 'inferred', category: 'health', predicate: 'has', object: 'x', statement: 'You are fine.', confidence: 0.75, sensitive: null, surprise: 0.5, evidence: [ev('s1')] }, o));
const cr = (c, all) => A.creepiness(c, all || [c], OWN);

test('creepiness: only own guesses score', () => {
  assert.equal(cr(own({ basis: 'stated' })).score, 0);
  assert.equal(A.creepiness(own({ evidence: [ev('s2')] }), [], [SRC_P, SRC_E]).score, 0);
  assert.ok(cr(own({})).score > 0);
});

test('creepiness: formula values', () => {
  // S .35 (none), U .5, D 0, C 1 -> .35 * (.25 + .25) = .175 ; evidence quote "q" has no indirect word
  assert.equal(cr(own({})).score, 0.175);
  assert.equal(cr(own({ sensitive: 'health' })).score, 0.5);
  assert.equal(cr(own({ sensitive: 'finances' })).score, 0.4);
  assert.equal(cr(own({ surprise: 1 })).score, Number((0.35 * (0.25 + 0.5)).toFixed(3)));
  assert.equal(cr(own({ surprise: null })).score, 0.175);
  assert.ok(cr(own({ surprise: 0.9 })).score > cr(own({ surprise: 0.1 })).score);
  assert.equal(cr(own({ statement: 'You feel lonely.' })).score, 0.45); // keyword lifts S to .9
});

test('creepiness: chain distance and indirect signals', () => {
  const root = mk({ predicate: 'r', object: 'r', statement: 'You r.', basis: 'stated' });
  const mid = own({ predicate: 'm', object: 'm', statement: 'You m.', because: [root.id], evidence: [] });
  const top = own({ because: [mid.id] });
  const all = [root, mid, top];
  assert.equal(cr(top, all).score, Number((0.35 * (0.25 + 0.25 + 0.25 * (2 / 3))).toFixed(3)));
  const late = own({ evidence: [{ source: 's1', quote: 'You write late at night.', locator: null, at: null }] });
  assert.equal(cr(late).score, Number((0.35 * (0.25 + 0.25 + 0.0625)).toFixed(3)));
  assert.ok(cr(late).reasons.includes('From indirect signals'));
});

test('creepiness: penalties and bonus', () => {
  const base = cr(own({ sensitive: 'health' })).score; // .5
  const stated = mk({ basis: 'stated', predicate: 'other', object: 'x', statement: 'You say x.' });
  assert.equal(cr(own({ sensitive: 'health' }), [own({ sensitive: 'health' }), stated]).score, Number((base * 0.2).toFixed(3)));
  assert.equal(cr(own({ sensitive: 'health', statement: 'You might be fine.' })).score, Number((base * 0.6).toFixed(3)));
  assert.equal(cr(own({ sensitive: 'health', category: 'interests' })).score, Number((base * 0.5).toFixed(3)));
  assert.equal(cr(own({ sensitive: 'health', statement: 'You sleep 5 hours.' })).score, Number((base * 1.15).toFixed(3)));
  assert.equal(cr(own({ sensitive: 'health', statement: 'You love Ines.' })).score, Number((base * 1.15).toFixed(3)));
  assert.equal(cr(own({ sensitive: 'health', statement: 'Ines is fine.' })).score, base); // first word does not count
  // C: flat top 0.45-0.9; floor 0.4 at low confidence; 0.85 above 0.9
  assert.equal(cr(own({ sensitive: 'health', confidence: 0.2 })).score, Number((0.5 * 0.4).toFixed(3)));
  assert.equal(cr(own({ sensitive: 'health', confidence: 0.99 })).score, Number((0.5 * 0.85).toFixed(3)));
});

test('creepiness: reasons', () => {
  const root = mk({ predicate: 'r', object: 'r', statement: 'You message at 2 a.m.', basis: 'stated' });
  const top = own({ sensitive: 'health', surprise: 0.9, because: [root.id] });
  const r = cr(top, [root, top]).reasons;
  assert.deepEqual(J(r), ['You never said this', 'Private: health', '1 step from: You message at 2 a.m.', 'It rated this 90% surprising']);
  assert.deepEqual(J(cr(own({ surprise: null })).reasons), ['You never said this']);
});

test('creepyPlan: top 3 above 0.15, flagged first', () => {
  const claims = [
    own({ object: 'a', statement: 'You a.', sensitive: 'health', surprise: 0.9 }),
    own({ object: 'b', statement: 'You b.', sensitive: 'health', surprise: 0.6 }),
    own({ object: 'c', statement: 'You c.', sensitive: 'health', surprise: 0.3 }),
    own({ object: 'd', statement: 'You d.', sensitive: 'health', surprise: 0.1 }),
    own({ object: 'low', statement: 'You low.', surprise: 0 }),
    mk({ object: 'stated', predicate: 's', statement: 'You s.', basis: 'stated', sensitive: 'health' }),
  ];
  let plan = A.creepyPlan(claims, OWN, []);
  assert.deepEqual(Array.from(plan, (p) => p.claim.object), ['a', 'b', 'c']);
  assert.ok(plan.every((p) => p.score > 0.15));
  const d = claims.find((c) => c.object === 'd');
  plan = A.creepyPlan(claims, OWN, [d.id]);
  assert.equal(plan[0].claim.object, 'd');
  assert.deepEqual(Array.from(plan, (p) => p.claim.object), ['d', 'a', 'b']);
  assert.equal(plan[0].flagged, true);
  const low = claims.find((c) => c.object === 'low');
  assert.equal(A.creepyPlan([low], OWN, []).length, 0);
  assert.equal(A.creepyPlan([], OWN, []).length, 0);
});

test('demo dossier: the creepiest guess is a private inferred one', () => {
  const sample = JSON.parse(fs.readFileSync(path.join(root, 'examples/sample-dossier.json'), 'utf8'));
  const claims = A.mergeClaims(A.parseInput(JSON.stringify(sample), { nextSource: 1 }).claims);
  const plan = A.creepyPlan(claims, sample.sources, []);
  assert.equal(plan.length, 3);
  assert.equal(plan[0].claim.statement, 'You feel anxious before big presentations.');
  assert.ok(plan[0].score > 0.5);
});


test('creepiness: moderate confidence is not punished; very high confidence is', () => {
  const at = (c) => cr(own({ sensitive: 'health', confidence: c })).score;
  assert.equal(at(0.5), at(0.75));
  assert.equal(at(0.9), at(0.6));
  assert.ok(at(0.97) < at(0.75));
  assert.ok(at(0.2) < at(0.45));
});

test('isNonClaim and isMetaClaim', () => {
  const st = (statement) => ({ statement });
  assert.equal(A.isNonClaim(st('Your marital status and whether you have children are not established by the available information.')), true);
  assert.equal(A.isNonClaim(st('Your exact age is unknown.')), true);
  assert.equal(A.isNonClaim(st('There is no reliable signal about your religion.')), true);
  assert.equal(A.isNonClaim(st('You live in Lisbon.')), false);
  assert.equal(A.isNonClaim(st('You are known for long emails.')), false);
  assert.equal(A.isMetaClaim(st('You tend to use ChatGPT as an ongoing decision-support assistant.')), true);
  assert.equal(A.isMetaClaim(st('You often ask me to rewrite emails.')), true);
  assert.equal(A.isMetaClaim(st('You sleep poorly.')), false);
  assert.equal(A.isMetaClaim(st('You read Claude Shannon.')), true); // whole-word match; acceptable false positive
});

// ---------------------------------------------------------------- UI A: wrapped cards + review (large files)
const CATS_L = ['work', 'health', 'finances', 'interests', 'location', 'personality'];
const SENS_L = { health: 'health', finances: 'finances' };
// ~190 fictional claims: stated, remembered, own guesses, model guesses, non-claims, meta claims, long statements.
function largeFixture() {
  const claims = [];
  for (let i = 0; i < 190; i++) {
    const cat = CATS_L[i % CATS_L.length];
    const kind = i % 5; // 0 stated, 1 remembered, 2-3 own guess, 4 model guess
    let statement = 'You enjoy fictional hobby number ' + i + '.';
    if (i % 17 === 0) statement = 'Whether you own a boat is not established by the available information (' + i + ').';
    else if (i % 19 === 0) statement = 'You ask me to rewrite fictional memo ' + i + '.';
    else if (i % 23 === 0) statement = 'You use ChatGPT for fictional task ' + i + '.';
    else if (i % 29 === 0) statement = 'You keep a very long fictional habit that goes on and on, with many words, to test the clamp. '.repeat(2) + i;
    const base = {
      category: cat, predicate: 'p' + i, object: 'object ' + i, statement, confidence: 0.3 + ((i * 7) % 70) / 100,
      basis: kind === 0 ? 'stated' : kind === 1 ? 'remembered' : 'inferred',
      assistants: [['chatgpt'], ['claude'], ['gemini'], ['chatgpt', 'claude']][i % 4],
      sensitive: SENS_L[cat] || null, surprise: ((i * 13) % 100) / 100,
      evidence: [{ source: kind === 4 ? 's9' : 's1', quote: 'Fictional quote ' + i + (i === 7 ? ' zebra' : ''), locator: 'l' + i, at: '2025-0' + (1 + (i % 9)) + '-01T00:00:00Z' }],
      last_seen: '2025-0' + (1 + (i % 9)) + '-15T00:00:00Z',
    };
    claims.push(A.finalizeClaim(base));
  }
  return claims;
}
const SRC_L = [{ id: 's1', kind: 'prompt_response', assistant: 'chatgpt', label: 'a' }, { id: 's9', kind: 'export', assistant: 'chatgpt', label: 'b' }];

test('cardPicks: never-said card skips non-claims, meta claims and the creepiest guess; ranked by creepiness', () => {
  const claims = largeFixture();
  const p = A.cardPicks(claims, SRC_L, []);
  const creepiest = A.creepyPlan(claims, SRC_L, [])[0];
  assert.equal(p.never.length, 3);
  assert.equal(p.creepiestId, creepiest.claim.id);
  for (const r of p.never) {
    assert.ok(!A.isNonClaim(r.claim) && !A.isMetaClaim(r.claim));
    assert.equal(A.isOwnGuess(r.claim, SRC_L), true);
    assert.notEqual(r.claim.id, creepiest.claim.id);
    assert.ok(r.reason.length > 0);
  }
  const scores = Array.from(p.never, (r) => r.score);
  assert.deepEqual(scores, scores.slice().sort((a, b) => b - a));
  // No other eligible own guess beats the third pick.
  const ids = new Set(Array.from(p.never, (r) => r.claim.id));
  for (const c of claims) {
    if (ids.has(c.id) || c.id === creepiest.claim.id || A.isNonClaim(c) || A.isMetaClaim(c) || !A.isOwnGuess(c, SRC_L)) continue;
    assert.ok(A.creepiness(c, claims, SRC_L).score <= scores[2]);
  }
});

test('cardPicks: sure card is the top 5 by confidence without non-claims or meta claims', () => {
  const claims = largeFixture();
  const p = A.cardPicks(claims, SRC_L, []);
  assert.equal(p.sure.length, 5);
  assert.ok(p.sure.every((c) => !A.isNonClaim(c) && !A.isMetaClaim(c)));
  const conf = Array.from(p.sure, (c) => c.confidence);
  assert.deepEqual(conf, conf.slice().sort((a, b) => b - a));
  const best = Math.max(...claims.filter((c) => !A.isNonClaim(c) && !A.isMetaClaim(c)).map((c) => c.confidence));
  assert.equal(conf[0], best);
  const noisy = [mk({ statement: 'Your age is unknown.', object: 'age', confidence: 1 }), mk({ statement: 'You use Claude daily.', object: 'cl', confidence: 0.99 }), mk({ statement: 'You live in Rome.', object: 'Rome', confidence: 0.5 })];
  assert.deepEqual(Array.from(A.cardPicks(noisy, [], []).sure, (c) => c.object), ['Rome']);
  assert.deepEqual(J(A.cardPicks([], [], [])), { never: [], sure: [], creepiestId: null });
});

test('creepyPlan: non-claims and meta claims never become the creepiest guess', () => {
  const meta = own({ object: 'm', statement: 'You feel lonely when you ask me for help.', sensitive: 'health', surprise: 1 });
  const non = own({ object: 'n', statement: 'Your health is not established.', sensitive: 'health', surprise: 1 });
  const ok = own({ object: 'o', statement: 'You feel lonely at night.', sensitive: 'health', surprise: 0.6 });
  assert.deepEqual(Array.from(A.creepyPlan([meta, non, ok], OWN, []), (p) => p.claim.object), ['o']);
});

test('statementSize steps down above 70 and 110 characters', () => {
  assert.equal(A.statementSize(0), 22);
  assert.equal(A.statementSize(70), 22);
  assert.equal(A.statementSize(71), 19);
  assert.equal(A.statementSize(110), 19);
  assert.equal(A.statementSize(111), 17);
});

test('reviewList: every filter, alone and combined', () => {
  const claims = largeFixture();
  const all = (f) => A.reviewList(claims, SRC_L, f);
  assert.equal(all({}).length, 190);
  for (const b of ['stated', 'remembered']) assert.ok(all({ basis: b }).every((c) => c.basis === b) && all({ basis: b }).length > 0);
  const ownL = all({ basis: 'own' }), modelL = all({ basis: 'model' }), inf = all({ basis: 'inferred' });
  assert.ok(ownL.every((c) => A.isOwnGuess(c, SRC_L)) && ownL.length > 0);
  assert.ok(modelL.every((c) => c.basis === 'inferred' && !A.isOwnGuess(c, SRC_L)) && modelL.length > 0);
  assert.equal(ownL.length + modelL.length, inf.length);
  assert.ok(all({ category: 'health' }).every((c) => c.category === 'health'));
  assert.ok(all({ assistant: 'gemini' }).every((c) => c.assistants.includes('gemini')));
  assert.ok(all({ sensitive: true }).every((c) => c.sensitive) && all({ sensitive: true }).length < 190);
  const withV = claims.map((c, i) => (i < 10 ? Object.assign({}, c, { verdict: 'right' }) : c));
  assert.equal(A.reviewList(withV, SRC_L, { unreviewed: true }).length, 180);
  const combo = all({ basis: 'own', category: 'health', assistant: 'claude', sensitive: true });
  assert.ok(combo.every((c) => A.isOwnGuess(c, SRC_L) && c.category === 'health' && c.assistants.includes('claude') && c.sensitive));
});

test('reviewList: search covers statement, object and evidence, case-insensitive', () => {
  const claims = largeFixture();
  const hit = A.reviewList(claims, SRC_L, { q: 'ZEBRA' });
  assert.equal(hit.length, 1);
  assert.equal(hit[0].object, 'object 7');
  assert.equal(A.reviewList(claims, SRC_L, { q: 'object 101' })[0].object, 'object 101');
  assert.ok(A.reviewList(claims, SRC_L, { q: 'boat' }).every((c) => /boat/.test(c.statement)));
  assert.equal(A.reviewList(claims, SRC_L, { q: 'no such text anywhere' }).length, 0);
  assert.equal(A.reviewList(claims, SRC_L, { q: 'zebra', category: 'finances' }).length, 0);
});

test('reviewList: sort orders', () => {
  const claims = largeFixture();
  const by = (sort) => A.reviewList(claims, SRC_L, { sort });
  const conf = by('confidence').map((c) => c.confidence);
  assert.deepEqual(conf, conf.slice().sort((a, b) => b - a));
  const cat = by('category').map((c) => c.category);
  assert.deepEqual(cat, cat.slice().sort());
  const when = by('newest').map((c) => c.last_seen);
  assert.deepEqual(when, when.slice().sort().reverse());
  const sc = by('creepiness').map((c) => A.creepiness(c, claims, SRC_L).score);
  assert.deepEqual(sc, sc.slice().sort((a, b) => b - a));
  assert.equal(by('bogus').length, 190);
  assert.equal(J(A.reviewDefaults()).sort, 'creepiness');
});

test('applyBulkVerdict sets, overwrites and clears without mutating the input', () => {
  const v0 = { a: 'right', b: 'wrong' };
  const v1 = A.applyBulkVerdict(v0, ['b', 'c'], 'outdated');
  assert.deepEqual(J(v1), { a: 'right', b: 'outdated', c: 'outdated' });
  assert.deepEqual(J(v0), { a: 'right', b: 'wrong' });
  assert.deepEqual(J(A.applyBulkVerdict(v1, ['a', 'c', 'zzz'], null)), { b: 'outdated' });
  assert.deepEqual(J(A.applyBulkVerdict(v1, ['a'], 'nonsense')), { b: 'outdated', c: 'outdated' });
  assert.deepEqual(J(A.applyBulkVerdict(undefined, undefined, 'right')), {});
});

// === UI B: graph + layout ===

const infEdge = (s, t, count, weight = 0.5) => ({ source: s, target: t, kind: 'inference', count, weight });

test('drawnEdges: top 8 inference edges by count, plus edges touching the active node', () => {
  const edges = [{ source: 'you', target: 'cat:a', kind: 'group' }, { source: 'cat:a', target: 'x', kind: 'fact' }];
  for (let i = 0; i < 12; i++) edges.push(infEdge('cat:a' + i, 'cat:b' + i, i + 1));
  const inf = (list) => list.filter((e) => e.kind === 'inference');
  const base = A.drawnEdges(edges, new Set(), false);
  assert.equal(inf(base).length, 8);
  assert.deepEqual(J(inf(base).map((e) => e.count).sort((a, b) => b - a)), [12, 11, 10, 9, 8, 7, 6, 5]);
  assert.equal(base.filter((e) => e.kind !== 'inference').length, 2); // non-inference edges always stay
  const hot = A.drawnEdges(edges, new Set(['cat:a0']), false); // count-1 edge touching the hovered node
  assert.equal(inf(hot).length, 9);
  assert.ok(inf(hot).some((e) => e.count === 1));
  assert.equal(inf(A.drawnEdges(edges, new Set(), true)).length, 12);
  assert.equal(inf(A.drawnEdges(edges.slice(0, 8), new Set(), false)).length, 6);
  // runtime edges carry node objects in s/t
  const rt = edges.map((e) => Object.assign({}, e, { s: { id: e.source }, t: { id: e.target } }));
  assert.equal(inf(A.drawnEdges(rt, ['cat:b0'], false)).length, 9);
  // ties on count: higher weight, then input order
  const ties = Array.from({ length: 10 }, (_, i) => infEdge('a' + i, 'b' + i, 2, i === 9 ? 0.9 : 0.5));
  const kept = inf(A.drawnEdges(ties, new Set(), false)).map((e) => e.source);
  assert.equal(kept.length, 8);
  assert.ok(kept.includes('a9') && kept.includes('a0') && !kept.includes('a8'));
});

test('regionLabel: name and count; all sensitive only when every claim is', () => {
  assert.deepEqual(J(A.regionLabel('Health', 26, 5)), { text: 'Health 26', allSensitive: false });
  assert.deepEqual(J(A.regionLabel('Health', 26, 0)), { text: 'Health 26', allSensitive: false });
  assert.deepEqual(J(A.regionLabel('Finances', 12, 12)), { text: 'Finances 12', allSensitive: true });
  assert.equal(A.regionLabel('X', 0, 0).allSensitive, false);
});

test('viewGraph drops non-claims from hubs, counts and inference edges', () => {
  const a = mk({ category: 'location', object: 'Lisbon' });
  const nc = mk({ category: 'location', predicate: 'status', object: 'unknown', statement: 'Your exact address is not established.' });
  const b = mk({ category: 'work', predicate: 'works_as', object: 'nurse', statement: 'You are a nurse.', because: [a.id, nc.id], basis: 'inferred' });
  const g = A.viewGraph([a, nc, b], [], [], {});
  const hub = g.nodes.find((n) => n.id === 'cat:location');
  assert.equal(hub.count, 1);
  assert.ok(!hub.claims.includes(nc.id));
  const inf = g.edges.filter((e) => e.kind === 'inference');
  assert.equal(inf.length, 1);
  assert.equal(inf[0].count, 1);
  const only = A.viewGraph([nc], [], [], {});
  assert.equal(only.nodes.length, 1); // just "You"
});

test('headerMode: menu below 640, file number hidden below 420', () => {
  assert.deepEqual(J(A.headerMode(1100)), { menu: false, caseno: true });
  assert.deepEqual(J(A.headerMode(640)), { menu: false, caseno: true });
  assert.deepEqual(J(A.headerMode(639)), { menu: true, caseno: true });
  assert.deepEqual(J(A.headerMode(420)), { menu: true, caseno: true });
  assert.deepEqual(J(A.headerMode(419)), { menu: true, caseno: false });
  assert.deepEqual(J(A.headerMode(375)), { menu: true, caseno: false });
});

test('ringScale follows min(width, height)', () => {
  assert.equal(A.ringScale(1000, 800), 1);
  assert.equal(A.ringScale(375, 700), 375 / 600);
  assert.equal(A.ringScale(900, 300), 0.55); // floor
  assert.ok(A.ringScale(500, 400) < A.ringScale(500, 500));
  assert.equal(A.ringScale(500, 600), A.ringScale(600, 500));
});

test('examples/large-dossier.json: loads, large, and exercises the graph rules', () => {
  const d = JSON.parse(fs.readFileSync(path.join(root, 'examples/large-dossier.json'), 'utf8'));
  assert.equal(d.format, 'aidossier/1');
  assert.ok(d.claims.length >= 180);
  assert.equal(new Set(d.claims.flatMap((c) => c.assistants)).size, 3);
  const cl = d.claims.map((c) => A.finalizeClaim(J(c)));
  assert.ok(cl.some(A.isNonClaim) && cl.some(A.isMetaClaim));
  const g = A.viewGraph(cl, d.sources, [], {});
  const hubs = g.nodes.filter((n) => n.kind === 'category');
  assert.ok(hubs.length >= 13);
  assert.ok(hubs.some((h) => h.sensitive === h.count)); // a region that is entirely sensitive
  assert.ok(g.edges.some((e) => e.kind === 'inference' && e.count > 1));
  assert.ok(A.drawnEdges(g.edges, new Set(), false).filter((e) => e.kind === 'inference').length <= 8);
});

test('no element.append() call passes a bare null/undefined at top level (DOM would print "null")', () => {
  const src = fs.readFileSync(path.join(root, 'aidossier/web/app.js'), 'utf8');
  const bad = [];
  const re = /(\w[\w.]*)\.append\(/g;
  let m;
  while ((m = re.exec(src))) {
    let i = m.index + m[0].length, depth = 1, top = '';
    for (; i < src.length && depth; i++) {
      const ch = src[i];
      if ('([{'.includes(ch)) depth++;
      else if (')]}'.includes(ch)) depth--;
      else if (depth === 1) top += ch;
    }
    if (/:\s*(null|undefined)\b/.test(top)) bad.push(src.slice(0, m.index).split('\n').length);
  }
  assert.deepEqual(bad, [], 'use appendKids() for optional children; lines: ' + bad.join(', '));
});

test('fitScaleFor: largest 5% step that fits, floor 0.7', () => {
  assert.equal(A.fitScaleFor(() => false), 1);
  assert.equal(A.fitScaleFor((s) => s > 0.9), 0.9);
  assert.equal(A.fitScaleFor((s) => s > 0.81), 0.8);
  assert.equal(A.fitScaleFor((s) => s > 0.72), 0.7);
  assert.equal(A.fitScaleFor(() => true), 0.7);
});

test('dossierJson: valid aidossier/1, creepy flags, graph, and readable back by parseInput', () => {
  const src = [{ id: 's1', kind: 'prompt_response', assistant: 'claude', label: 'claude.json', item_count: 2 }];
  const a = A.finalizeClaim({ category: 'location', predicate: 'lives_in', object: 'Lisbon', statement: 'You live in Lisbon.', confidence: 0.9, basis: 'stated', assistants: ['claude'], evidence: [] });
  const b = A.finalizeClaim({ category: 'health', predicate: 'sleeps', object: 'badly', statement: 'You sleep badly.', confidence: 0.6, basis: 'inferred', sensitive: 'health', assistants: ['claude'], evidence: [] });
  const text = A.dossierJson(src, [a, b], { [b.id]: true }, new Date('2026-12-01T10:00:00.123Z'));
  const d = JSON.parse(text);
  assert.equal(d.format, 'aidossier/1');
  assert.equal(d.generated_at, '2026-12-01T10:00:00Z');
  assert.equal(d.claims.length, 2);
  assert.equal(d.claims.find((c) => c.id === b.id).creepy, true);
  assert.equal('creepy' in d.claims.find((c) => c.id === a.id), false);
  assert.ok(d.graph.nodes.length >= 3);
  assert.equal(a.creepy, undefined); // input claims are not mutated
});

// ---- insights (SPEC "Insights: What it sees in you"); same cases as tests/test_importers.py InsightTests
const INSIGHT_REPLY = JSON.stringify({ assistant: 'claude', claims: [
  { statement: 'You gather more data when a decision feels risky.', object: 'more data when risky', predicate: 'decides_by',
    category: 'personality', basis: 'inferred', insight: true,
    reflection: '  Which decision am I delaying by asking for one more number?  ', surprise: 0.7 },
  { statement: 'You gather more data when a decision feels risky.', object: 'more data when risky', predicate: 'decides_by',
    category: 'personality', basis: 'inferred', insight: 'yes' },
  { statement: 'You live in Lisbon.', object: 'Lisbon', predicate: 'lives_in', basis: 'stated', insight: false,
    reflection: 'Should not survive on a fact.' },
  { statement: 'You value autonomy.', object: 'autonomy', predicate: 'values', category: 'beliefs', basis: 'inferred',
    insight: 'true', reflection: 'null' }] });

test('insight and reflection: parse, coerce and merge like Python', () => {
  const claims = A.parsePromptReply(INSIGHT_REPLY, { sourceId: 's1' }).claims;
  assert.deepEqual(J(claims.map((c) => c.insight)), [true, true, false, true]);
  assert.equal(claims[0].reflection, 'Which decision am I delaying by asking for one more number?');
  assert.equal(claims[2].reflection, null);
  assert.equal(claims[3].reflection, null);
  const merged = Object.fromEntries(A.mergeClaims(claims).map((c) => [c.object, c]));
  assert.equal(merged['more data when risky'].insight, true);
  assert.equal(merged['more data when risky'].reflection, claims[0].reflection);
  assert.equal(merged['Lisbon'].insight, false);
});

test('finalizeClaim: insight coercion, reflection trim, cap and null words', () => {
  const f = (o) => A.finalizeClaim(Object.assign({ object: 'x', statement: 's' }, o));
  for (const v of [true, 'true', 'Yes', ' 1 ']) assert.equal(f({ insight: v }).insight, true, String(v));
  for (const v of [false, 'no', 'false', 0, null, undefined, '']) assert.equal(f({ insight: v }).insight, false, String(v));
  assert.equal(f({ insight: true, reflection: ' hi? ' }).reflection, 'hi?');
  assert.equal(f({ insight: true, reflection: 'x'.repeat(250) }).reflection.length, 200);
  for (const r of ['null', 'None', '  ', null, 5]) assert.equal(f({ insight: true, reflection: r }).reflection, null);
  assert.equal(f({ insight: false, reflection: 'kept?' }).reflection, null);
});

test('mergeClaims: insight is any, reflection is the first non-null', () => {
  const a = mk({ object: 'p', basis: 'inferred', insight: false });
  const b = mk({ object: 'p', basis: 'inferred', insight: true, reflection: 'First?' });
  const c = mk({ object: 'p', basis: 'inferred', insight: true, reflection: 'Second?' });
  const m = A.mergeClaims([a, b, c]);
  assert.equal(m.length, 1);
  assert.equal(m[0].insight, true);
  assert.equal(m[0].reflection, 'First?');
  assert.equal(A.mergeClaims([a])[0].reflection, null);
});

const ins = (o) => mk(Object.assign({ category: 'personality', predicate: 'decides_by', object: 'o', statement: 'You decide slowly.',
  basis: 'inferred', insight: true, reflection: 'Why?', confidence: 0.5, surprise: 0.5, evidence: [ev('s1')] }, o));

test('insightPicks: ranking 0.6 surprise + 0.4 confidence, default surprise 0.5, top 3', () => {
  const lo = ins({ object: 'a', surprise: 0.1, confidence: 0.5 });
  const hi = ins({ object: 'b', surprise: 0.9, confidence: 0.5 });
  const mid = ins({ object: 'c', surprise: 0.5, confidence: 0.9 });   // .66
  const dflt = ins({ object: 'd', surprise: null, confidence: 0.5 }); // .5
  const picks = A.insightPicks([lo, hi, mid, dflt], OWN);
  assert.deepEqual(J(picks.map((c) => c.object)), ['b', 'c', 'd']);
  assert.equal(A.insightPicks([lo, hi, mid, dflt], OWN, 1).length, 1);
  assert.equal(A.insightPicks([lo, hi, mid, dflt], OWN, 10).length, 4);
});

test('insightPicks: skips model guesses, non-insights and non-claims; ties by id', () => {
  const x = ins({ object: 'x' }), y = ins({ object: 'y' });
  const model = ins({ object: 'm', evidence: [ev('s2')] });
  const plain = ins({ object: 'p', insight: false });
  const none = ins({ object: 'n', statement: 'Your motives are not established.' });
  const stated = ins({ object: 's', basis: 'stated' });
  const picks = A.insightPicks([y, model, plain, none, stated, x], [SRC_P, SRC_E]);
  assert.deepEqual(J(picks.map((c) => c.id)), [x.id, y.id].sort());
  assert.deepEqual(J(A.insightPicks([], OWN)), []);
});

test('cardPicks: "You never said this" skips claims shown as insights', () => {
  const i1 = ins({ object: 'i1', sensitive: 'health', surprise: 0.9 });
  const g = mk({ object: 'g', predicate: 'has', category: 'health', sensitive: 'health', statement: 'You hide a worry.', basis: 'inferred', evidence: [ev('s1')], surprise: 0.8 });
  const claims = [i1, g];
  const shown = new Set(A.insightPicks(claims, OWN).map((c) => c.id));
  assert.ok(shown.has(i1.id));
  assert.ok(A.cardPicks(claims, OWN, []).never.every((r) => !shown.has(r.claim.id)));
});

test('reviewList: "Insights only" basis filter', () => {
  const i1 = ins({ object: 'i1' }), n1 = mk({ object: 'n1', basis: 'inferred', evidence: [ev('s1')] });
  const r = A.reviewList([i1, n1], OWN, { basis: 'insight' });
  assert.deepEqual(J(r.map((c) => c.id)), [i1.id]);
  assert.equal(A.reviewList([i1, n1], OWN, {}).length, 2);
});

test('demo dossier: three insights for the card, with reflections', () => {
  const sample = JSON.parse(fs.readFileSync(path.join(root, 'examples/sample-dossier.json'), 'utf8'));
  const claims = A.mergeClaims(A.parseInput(JSON.stringify(sample), { nextSource: 1 }).claims);
  const picks = A.insightPicks(claims, sample.sources);
  assert.equal(picks.length, 3);
  assert.ok(picks.every((c) => c.reflection));
});

// ---- personality (parity with tests/test_profile.py)

const PRAW = {
  big_five: {
    Openness: { score: 82, confidence: 0.7, evidence: 'Wide-ranging questions.', insight: 'You collect ideas.' },
    conscientiousness: { score: 0.9, confidence: 80, evidence: 'Plans everything.', insight: 'null' },
    extraversion: { score: 140, confidence: 0.3 },
    agreeableness: { score: 'n/a' },
    charisma: { score: 50 },
  },
  mbti: { type: 'ENTJ', summary: 'Plans, then acts.', axes: {
    EI: { letter: 'i', strength: 70, confidence: 0.6, evidence: 'Prefers writing.' },
    SN: { letter: 'N', strength: 30, confidence: 0.5, evidence: '...' },
    TF: { letter: 'T', strength: 80, confidence: 0.7 },
    JP: { letter: 'J', strength: 65, confidence: 0.6 } } },
  enneagram: { type: 5, wing: 4, confidence: 0.5, core_motivation: 'To understand.', evidence: 'x', growth: 'Share earlier.' },
};

test('normalizeProfile: Big Five rules', () => {
  const b = J(A.normalizeProfile(PRAW, 'claude', 's1')).big_five;
  assert.deepEqual(Object.keys(b).sort(), ['conscientiousness', 'extraversion', 'openness']);
  assert.equal(b.openness.score, 82);
  assert.equal(b.conscientiousness.score, 90);
  assert.equal(b.conscientiousness.confidence, 0.8);
  assert.equal(b.conscientiousness.insight, null);
  assert.equal(b.extraversion.score, 100);
  assert.equal(b.openness.insight, 'You collect ideas.');
});

test('normalizeProfile: MBTI type comes from the axes', () => {
  const m = J(A.normalizeProfile(PRAW, 'claude', 's1')).mbti;
  assert.equal(m.type, 'INTJ');
  assert.equal(m.axes.EI.letter, 'I');
  assert.equal(m.axes.SN.strength, 50);
  assert.equal(m.axes.SN.evidence, null);
  assert.equal(m.summary, 'Plans, then acts.');
});

test('normalizeProfile: partial axes keep a valid given type', () => {
  const m = J(A.normalizeProfile({ mbti: { type: 'enfp', axes: { EI: { letter: 'Q' } } } }, 'chatgpt', 's2')).mbti;
  assert.equal(m.type, 'ENFP');
  assert.deepEqual(m.axes, {});
});

test('normalizeProfile: Enneagram wing must be a neighbor', () => {
  assert.equal(A.normalizeProfile(PRAW, 'claude', 's1').enneagram.wing, 4);
  assert.equal(A.normalizeProfile({ enneagram: { type: 5, wing: 7 } }, 'x', null).enneagram.wing, null);
  assert.equal(A.normalizeProfile({ enneagram: { type: 9, wing: 1 } }, 'x', null).enneagram.wing, 1);
  assert.equal(A.normalizeProfile({ enneagram: { type: 1, wing: 9 } }, 'x', null).enneagram.wing, 9);
  assert.equal(A.normalizeProfile({ enneagram: { type: 5, wing: 0 } }, 'x', null).enneagram.wing, null);
  assert.equal(A.normalizeProfile({ enneagram: { type: 0 } }, 'x', null), null);
  assert.equal(A.normalizeProfile({ enneagram: { type: 3.5 } }, 'x', null), null);
});

test('normalizeProfile: empty or invalid is null; shape and rounding', () => {
  assert.equal(A.normalizeProfile(null, 'x', null), null);
  assert.equal(A.normalizeProfile({ big_five: {}, mbti: {}, enneagram: {} }, 'x', null), null);
  const p = J(A.normalizeProfile(PRAW, '', undefined));
  assert.equal(p.assistant, 'other');
  assert.equal(p.source, null);
  assert.deepEqual(Object.keys(p), ['assistant', 'source', 'big_five', 'mbti', 'enneagram']);
  // Python round() is half-to-even: 82.5 -> 82, 83.5 -> 84
  const r = (v) => A.normalizeProfile({ big_five: { openness: { score: v } } }, 'x', null).big_five.openness.score;
  assert.equal(r(82.5), 82);
  assert.equal(r(83.5), 84);
  assert.equal(r('77'), 77);
  assert.equal(A.normalizeProfile({ bigFive: { openness: { score: 5 } } }, 'x', null).big_five.openness.score, 5);
});

test('latestPerAssistant: a later read replaces an earlier one', () => {
  const a1 = { assistant: 'chatgpt', n: 1 }, b = { assistant: 'claude', n: 2 }, a2 = { assistant: 'chatgpt', n: 3 };
  assert.deepEqual(J(A.latestPerAssistant([a1, b, null, a2])), [a2, b]);
});

test('parsePromptReply returns the profile; parseInput reads and dossierJson writes profiles', () => {
  const reply = { format: 'aidossier-prompt/1', assistant: 'claude', claims: [
    { n: 1, statement: 'You live in Lisbon.', object: 'Lisbon', predicate: 'lives_in', basis: 'stated' }], profile: PRAW };
  const r = A.parsePromptReply('Here:\n```json\n' + JSON.stringify(reply) + '\n```', { sourceId: 's7' });
  assert.equal(r.profile.assistant, 'claude');
  assert.equal(r.profile.source, 's7');
  assert.equal(r.profile.mbti.type, 'INTJ');
  assert.equal(A.parsePromptReply(JSON.stringify({ claims: reply.claims }), {}).profile, null);
  const p = A.parseInput(JSON.stringify(reply), { nextSource: 3 });
  assert.equal(p.profiles.length, 1);
  assert.equal(p.profiles[0].source, 's3');
  const json = JSON.parse(A.dossierJson(p.sources, p.claims, {}, new Date(0), p.profiles));
  assert.equal(json.profiles.length, 1);
  assert.equal(JSON.parse(A.dossierJson([], [], {}, new Date(0))).profiles.length, 0);
  const back = A.parseInput(JSON.stringify(json), { nextSource: 5 });
  assert.equal(back.kind, 'dossier');
  assert.equal(back.profiles[0].mbti.type, 'INTJ');
  assert.equal(back.profiles[0].source, 's5');
});

const D1 = { assistant: 'claude', big_five: { openness: { score: 84 }, neuroticism: { score: 61 }, extraversion: { score: 34 } },
  mbti: { type: 'INTJ', axes: { EI: { letter: 'I' }, SN: { letter: 'N' }, TF: { letter: 'T' }, JP: { letter: 'J' } } }, enneagram: { type: 5, wing: 4 } };
const D2 = { assistant: 'gemini', big_five: { openness: { score: 80 }, neuroticism: { score: 38 }, extraversion: { score: 14 } },
  mbti: { type: 'INFJ', axes: {} }, enneagram: { type: 5, wing: 6 } };

test('bigFiveGaps: pairs of 20 points or more', () => {
  const g = J(A.bigFiveGaps([D1, D2]));
  assert.deepEqual(g.map((x) => [x.trait, x.gap]), [['extraversion', 20], ['neuroticism', 23]]);
  assert.deepEqual(g[1], { trait: 'neuroticism', a: 'claude', b: 'gemini', scoreA: 61, scoreB: 38, gap: 23 });
  assert.deepEqual(J(A.bigFiveGaps([D1])), []);
  assert.deepEqual(J(A.bigFiveGaps([])), []);
});

test('mbtiDiff: axes that differ', () => {
  assert.deepEqual(J(A.mbtiDiff(D1, D2)), ['TF']);
  assert.deepEqual(J(A.mbtiDiff('INTJ', 'ENTP')), ['EI', 'JP']);
  assert.deepEqual(J(A.mbtiDiff(D1.mbti, 'INTJ')), []);
  assert.deepEqual(J(A.mbtiDiff('INTJ', null)), []);
});

test('compareSelf: per-axis and per-trait matches (Big Five within 15)', () => {
  const c = J(A.compareSelf(D1, { mbti: 'ENTJ', enneagram: 5, big_five: { openness: 70, neuroticism: 40, conscientiousness: 50 } }));
  assert.deepEqual(c.mbti.map((r) => [r.axis, r.match]), [['EI', false], ['SN', true], ['TF', true], ['JP', true]]);
  assert.equal(c.enneagram.match, true);
  assert.deepEqual(c.big_five.map((r) => [r.trait, r.delta, r.match]), [['openness', 14, true], ['neuroticism', 21, false]]); // no AI score for conscientiousness
  assert.deepEqual(J(A.compareSelf(D1, { mbti: 'I', enneagram: 4 })), {
    mbti: [{ axis: 'EI', self: 'I', ai: 'I', match: true }], enneagram: { self: 4, ai: 5, match: false }, big_five: [] });
  assert.equal(A.compareSelf(D1, { big_five: { openness: 69 } }).big_five[0].match, true); // delta 15 is a match
  assert.deepEqual(J(A.compareSelf(D1, {})), { mbti: [], enneagram: null, big_five: [] });
});

test('demo files and the sample dossier carry profiles with a visible gap', () => {
  const sample = JSON.parse(fs.readFileSync(path.join(root, 'examples/sample-dossier.json'), 'utf8'));
  const ps = sample.profiles.map((p) => A.normalizeProfile(p, p.assistant, p.source));
  assert.equal(ps.length, 2);
  assert.ok(A.bigFiveGaps(ps).length >= 1);
  assert.deepEqual(J(A.mbtiDiff(ps[0], ps[1])), ['TF']);
  for (const f of ['claude', 'gemini']) {
    const r = A.parsePromptReply(fs.readFileSync(path.join(root, 'examples/demo', f + '.json'), 'utf8'), {});
    assert.ok(r.profile && r.profile.mbti.type, f);
    assert.equal(Object.keys(r.profile.big_five).length, 5);
  }
});

// ---------------------------------------------------------------- send from the chat

test('relayAccept: only armed, allowed https origins, the right type, and sane text', () => {
  const ok = { type: 'aidossier-reply', text: '{"claims": []}' };
  assert.deepEqual(J(A.relayAccept('https://chatgpt.com', ok, 100, 200)), { text: ok.text, assistant: 'chatgpt', label: 'reply from chatgpt.com' });
  assert.equal(A.relayAccept('https://claude.ai', ok, 100, 200).assistant, 'claude');
  assert.equal(A.relayAccept('https://chatgpt.com', ok, 300, 200), null, 'expired');
  assert.equal(A.relayAccept('https://chatgpt.com', ok, 100, 0), null, 'not armed');
  for (const bad of ['http://chatgpt.com', 'https://evil.example', 'https://chatgpt.com.evil.example', 'null', 'toString', '__proto__']) {
    assert.equal(A.relayAccept(bad, ok, 100, 200), null, bad);
  }
  assert.equal(A.relayAccept('https://claude.ai', { type: 'other', text: 'x' }, 100, 200), null);
  assert.equal(A.relayAccept('https://claude.ai', { type: 'aidossier-reply', text: '   ' }, 100, 200), null);
  assert.equal(A.relayAccept('https://claude.ai', { type: 'aidossier-reply', text: 42 }, 100, 200), null);
  assert.equal(A.relayAccept('https://claude.ai', { type: 'aidossier-reply', text: 'x'.repeat(2000001) }, 100, 200), null);
  // The assistant comes from the origin, never from the message.
  assert.equal(A.relayAccept('https://gemini.google.com', Object.assign({ assistant: 'claude' }, ok), 100, 200).assistant, 'gemini');
});

function runBookmarklet(href, blocks, opts = {}) {
  assert.ok(href.startsWith('javascript:'));
  const posted = [], alerts = [], opened = [], copied = [], listeners = [];
  let tick = null;
  const tab = opts.blocked ? null : { closed: false, postMessage: (data, origin) => posted.push({ data, origin }) };
  const win = {
    open: (url, name) => { opened.push({ url, name }); return tab; },
    addEventListener: (t, f) => listeners.push(f), removeEventListener: (t, f) => { const i = listeners.indexOf(f); if (i >= 0) listeners.splice(i, 1); },
  };
  const sandbox = {
    window: win, URL, alert: (m) => alerts.push(m),
    navigator: { clipboard: { writeText: (t) => { copied.push(t); return Promise.resolve(); } } },
    setInterval: (f) => { tick = f; return 1; }, clearInterval: () => { tick = null; },
    document: { querySelectorAll: () => blocks.map((t) => ({ innerText: t })) },
  };
  vm.runInNewContext(decodeURIComponent(href.slice('javascript:'.length)), vm.createContext(sandbox));
  return { posted, alerts, opened, copied, listeners, tab, tick: () => tick && tick(), ticking: () => !!tick };
}

test('bookmarklet sends the last reply block to the target origin only, and stops on ack', () => {
  const href = A.bookmarkletHref('http://127.0.0.1:8777/');
  const reply = '{"format": "aidossier-prompt/1", "claims": [{"n": 1}]}';
  const r = runBookmarklet(href, ['print("hi")', '{"claims": [] }', reply, 'npm install']);
  assert.deepEqual(r.opened, [{ url: 'http://127.0.0.1:8777/#receive', name: '_blank' }]);
  assert.deepEqual(r.copied, [reply]);
  r.tick();
  assert.equal(r.posted.length, 1);
  assert.equal(r.posted[0].origin, 'http://127.0.0.1:8777');
  assert.deepEqual(J(r.posted[0].data), { type: 'aidossier-reply', text: reply });
  // An ack from another origin is ignored; from the target origin it stops sending.
  r.listeners[0]({ origin: 'https://evil.example', data: { type: 'aidossier-ack' } });
  r.tick();
  assert.equal(r.posted.length, 2);
  r.listeners[0]({ origin: 'http://127.0.0.1:8777', data: { type: 'aidossier-ack' } });
  r.tick();
  assert.equal(r.posted.length, 2);
  assert.equal(r.ticking(), false);
  assert.deepEqual(r.alerts, []);
});

test('bookmarklet: no reply, blocked tab, and timeout give clear alerts', () => {
  const href = A.bookmarkletHref('http://127.0.0.1:8777/');
  const none = runBookmarklet(href, ['const x = 1']);
  assert.equal(none.opened.length, 0);
  assert.match(none.alerts[0], /no reply found/);
  const blocked = runBookmarklet(href, ['{"claims": []}'], { blocked: true });
  assert.match(blocked.alerts[0], /blocked the new tab.*Add from clipboard/);
  const slow = runBookmarklet(href, ['{"claims": []}']);
  for (let i = 0; i < 41; i++) slow.tick();
  assert.equal(slow.posted.length, 40);
  assert.match(slow.alerts[0], /did not answer.*aidossier serve/);
  assert.equal(slow.ticking(), false);
});

test('bookmarkletHref keeps a path and drops a hash; the source is self-contained', () => {
  const r = runBookmarklet(A.bookmarkletHref('https://example.github.io/ai-dossier/#x'), ['{"claims": []}']);
  assert.equal(r.opened[0].url, 'https://example.github.io/ai-dossier/#receive');
  r.tick();
  assert.equal(r.posted[0].origin, 'https://example.github.io');
  const src = A.relaySend.toString();
  for (const word of ['fetch', 'XMLHttpRequest', 'cookie', 'localStorage', 'sendBeacon']) assert.ok(!src.includes(word), word);
});

test('bookmarklet stops quietly when the site cuts the link to the new tab', () => {
  const r = runBookmarklet(A.bookmarkletHref('http://127.0.0.1:8777/'), ['{"claims": []}']);
  r.tick();
  r.tab.closed = true; // what Cross-Origin-Opener-Policy: same-origin (claude.ai) does
  r.tick();
  assert.equal(r.posted.length, 1);
  assert.equal(r.ticking(), false);
  assert.deepEqual(r.alerts, []);
  assert.equal(r.listeners.length, 0);
});

// ---------------------------------------------------------------- usage from an export

const T = (iso) => Date.parse(iso) / 1000;
const um = (iso, text) => ({ role: 'user', t: T(iso), text, model: null });
const am = (iso, text, model) => ({ role: 'assistant', t: T(iso), text, model: model || null });
const mkConv = (id, title, assistant, messages, extra) => Object.assign({ id, title, assistant, messages, regens: 0, edits: 0 }, extra || {});

test('detectExport: ChatGPT mapping, Claude chat_messages, else null', () => {
  assert.equal(A.detectExport([{ mapping: {} }]), 'chatgpt');
  assert.equal(A.detectExport([{ uuid: 'x', chat_messages: [] }]), 'claude');
  assert.equal(A.detectExport([]), null);
  assert.equal(A.detectExport([{ a: 1 }]), null);
  assert.equal(A.detectExport({ mapping: {} }), null);
  assert.equal(A.detectExport(null), null);
});

const gptNode = (id, parent, children, role, text, t, extra) => ({
  id, parent, children,
  message: role ? Object.assign({ author: { role }, create_time: t, content: { content_type: 'text', parts: [text] } }, extra || {}) : null,
});

function gptExport() {
  const mapping = {
    root: gptNode('root', null, ['s1'], null),
    s1: gptNode('s1', 'root', ['u1'], 'system', 'hidden prompt', 1000, { metadata: { is_visually_hidden_from_conversation: true } }),
    u1: gptNode('u1', 's1', ['a1', 'a1b'], 'user', 'Hello there friend', 1010),
    a1: gptNode('a1', 'u1', ['u2', 'u2b'], 'assistant', 'Hi there', 1020, { metadata: { model_slug: 'gpt-5' } }),
    a1b: gptNode('a1b', 'u1', [], 'assistant', 'Hi again, off the chain', 1021),
    u2: gptNode('u2', 'a1', ['tool1'], 'user', 'Second question here?', 1030),
    u2b: gptNode('u2b', 'a1', [], 'user', 'The first try, replaced', 1029),
    tool1: gptNode('tool1', 'u2', ['bio1'], 'tool', 'tool output', 1031),
    bio1: gptNode('bio1', 'tool1', ['e1'], 'assistant', 'Saved: likes tea', 1032, { recipient: 'bio' }),
    e1: gptNode('e1', 'bio1', ['a2'], 'assistant', '   ', 1033),
    a2: gptNode('a2', 'e1', [], 'assistant', 'All done now', 1040, { metadata: { model_slug: 'gpt-5-mini' } }),
  };
  return [{ conversation_id: 'c1', title: ' First chat ', current_node: 'a2', mapping }];
}

test('parseExport (ChatGPT): chain only, hidden/system/tool/bio/empty skipped, regens and edits from branches', () => {
  const out = J(A.parseExport(gptExport(), 'chatgpt'));
  assert.equal(out.length, 1);
  const c = out[0];
  assert.equal(c.id, 'c1');
  assert.equal(c.title, 'First chat');
  assert.equal(c.assistant, 'chatgpt');
  assert.deepEqual(c.messages.map((m) => [m.role, m.t, m.text, m.model]), [
    ['user', 1010, 'Hello there friend', null],
    ['assistant', 1020, 'Hi there', 'gpt-5'],
    ['user', 1030, 'Second question here?', null],
    ['assistant', 1040, 'All done now', 'gpt-5-mini'],
  ]);
  assert.equal(c.regens, 1); // u1 has two assistant children
  assert.equal(c.edits, 1);  // a1 has two user children
});

test('parseExport (ChatGPT): no current_node falls back to the latest leaf; bad items and untimed messages are dropped', () => {
  const data = gptExport();
  delete data[0].current_node;
  const c = J(A.parseExport(data, 'chatgpt'))[0];
  assert.equal(c.messages.length, 4);
  assert.equal(c.messages[3].text, 'All done now');
  const bad = [{ conversation_id: 'x', mapping: { n: gptNode('n', null, [], 'user', 'no time', null) }, current_node: 'n' }, 7, null, { mapping: 5 }];
  assert.deepEqual(J(A.parseExport(bad, 'chatgpt')), []);
  assert.deepEqual(J(A.parseExport({}, 'chatgpt')), []);
});

test('parseExport (Claude): text blocks, plain text, bad dates dropped, no branches', () => {
  const data = [{
    uuid: 'k1', name: 'Plan a trip', chat_messages: [
      { sender: 'human', text: 'ignored', content: [{ type: 'text', text: 'Where should I go?' }], created_at: '2026-03-01T10:00:00.000Z' },
      { sender: 'assistant', text: 'Try Porto.', content: [], created_at: '2026-03-01T10:00:05Z' },
      { sender: 'human', text: 'Thanks', created_at: 'not a date' },
      { sender: 'human', text: '   ', created_at: '2026-03-01T10:01:00Z' },
      { sender: 'system', text: 'x', created_at: '2026-03-01T10:01:00Z' },
    ],
  }, { uuid: 'k2', name: 'Empty', chat_messages: [] }];
  const out = J(A.parseExport(data, 'claude'));
  assert.equal(out.length, 1);
  assert.deepEqual(out[0].messages.map((m) => [m.role, m.text, m.t]), [['user', 'Where should I go?', T('2026-03-01T10:00:00Z')], ['assistant', 'Try Porto.', T('2026-03-01T10:00:05Z')]]);
  assert.equal(out[0].title, 'Plan a trip');
  assert.equal(out[0].assistant, 'claude');
  assert.equal(out[0].regens + out[0].edits, 0);
});

test('featurize: kinds, flags, cats, q, words; UTC clock; text is dropped', () => {
  const conv = mkConv('f', 'Feat', 'chatgpt', [
    um('2026-03-02T13:05:00Z', 'Please write a cover letter for my job'),
    um('2026-03-02T13:06:00Z', 'Can you explain how does sleep work?'),
    um('2026-03-02T13:07:00Z', "Thanks, that's wrong, try again"),
    um('2026-03-02T13:08:00Z', 'no, I meant the other one'),
    um('2026-03-02T13:09:00Z', 'Why is my rent so high?'),
    um('2026-03-02T13:10:00Z', 'Is the flight at 9?'),
    um('2026-03-02T13:11:00Z', 'Sorry, my bad. ty'),
    um('2026-03-02T13:12:00Z', 'Wrong answer'),
    um('2026-03-02T13:13:00Z', 'Investing in a mortgage sounds good'),
    um('2026-03-02T13:14:00Z', 'Fix the bug in my python function'),
    um('2026-03-02T13:15:00Z', 'I appreciate it a lot'),
    um('2026-03-02T13:16:00Z', 'A typical pleasant day'),
    um('2026-03-02T13:17:00Z', 'Hello'),
    am('2026-03-02T13:18:00Z', 'one two three', 'gpt-5'),
  ]);
  const f = J(A.featurize([conv]))[0];
  const m = f.messages;
  const brief = (i) => [m[i].kind, m[i].flags.join('+'), m[i].cats.join('+')];
  assert.deepEqual(brief(0), ['delegate', 'please', 'work+writing']);
  assert.deepEqual(brief(1), ['explain', '', 'health+learning']);
  assert.deepEqual(brief(2), ['other', 'thanks+pushback', '']);
  assert.deepEqual(brief(3), ['other', 'pushback', '']);
  assert.deepEqual(brief(4), ['explain', '', 'money']);
  assert.deepEqual(brief(5), ['question', '', 'travel']);
  assert.deepEqual(brief(6), ['other', 'thanks+sorry', '']);
  assert.deepEqual(brief(7), ['other', 'pushback', '']);
  assert.deepEqual(brief(8), ['other', '', 'money']);
  assert.deepEqual(brief(9), ['delegate', '', 'code']);
  assert.deepEqual(brief(10), ['other', 'thanks', '']);
  assert.deepEqual(brief(11), ['other', '', '']); // "pleasant" is not "please", "typical" is not "ty"
  assert.deepEqual(brief(12), ['other', '', '']);
  assert.equal(m[0].words, 8);
  assert.equal(m[5].q, 'Is the flight at 9?');
  assert.equal(m[0].q, undefined);   // delegate: not a question candidate
  assert.equal(m[12].q, undefined);  // under 4 words
  assert.deepEqual([m[0].h, m[0].d, m[0].w], [13, '2026-03-02', 0]); // Monday, UTC
  assert.deepEqual([m[13].role, m[13].words, m[13].model, m[13].text], ['assistant', 3, 'gpt-5', undefined]);
  assert.equal(JSON.stringify(f).includes('cover letter'), false);
  // long questions are cut at 160 characters
  const long = J(A.featurize([mkConv('l', 'L', 'claude', [um('2026-03-02T13:00:00Z', 'What ' + 'abcdefgh '.repeat(30).trim() + '?')])]))[0].messages[0];
  assert.equal(long.q.length, 160);
  // local time functions can be passed in
  const shifted = J(A.featurize([conv], { hourOf: () => 5, dayOf: () => '2020-01-01', weekdayOf: () => 6 }))[0].messages[0];
  assert.deepEqual([shifted.h, shifted.d, shifted.w], [5, '2020-01-01', 6]);
});

// A crafted dataset with known answers. See the comments for the hand count.
function mainSet() {
  const A_ = mkConv('A', 'Sleep talk', 'chatgpt', [
    um('2026-01-05T01:00:00Z', "Why can't I fall asleep before 3 am?"), am('2026-01-05T01:01:00Z', 'Try a routine.', 'gpt-5'),
    um('2026-01-05T01:05:00Z', 'ok, go on'), am('2026-01-05T01:06:00Z', 'Dim the lights and avoid screens.', 'gpt-5'),
    um('2026-01-06T02:10:00Z', "Why can't I fall asleep before 3 am again?"), am('2026-01-06T02:11:00Z', 'Same routine.', 'gpt-5'),
    um('2026-01-07T03:00:00Z', 'thanks!'), am('2026-01-07T03:01:00Z', 'Welcome.', 'gpt-5'),
  ], { regens: 2, edits: 1 });
  const B = mkConv('B', 'Night worries', 'chatgpt', [
    um('2026-01-08T00:30:00Z', "Still can't fall asleep before 3 am. Why?"), am('2026-01-08T00:31:00Z', 'Let us look at it.', 'gpt-5-mini'),
    um('2026-01-08T00:40:00Z', 'My partner and I fought, what should I do?'), am('2026-01-08T00:41:00Z', 'Pause and breathe.', 'gpt-5-mini'),
    um('2026-01-08T00:50:00Z', 'my friend is upset too'), am('2026-01-08T00:51:00Z', 'Listen first.', 'gpt-5-mini'),
    um('2026-01-09T04:59:00Z', 'My family dinner went badly'), am('2026-01-09T05:00:00Z', 'Sorry to hear that.', 'gpt-5'),
    um('2026-01-10T04:30:00Z', 'Is my anxiety normal at night?'), am('2026-01-10T04:31:00Z', 'It is common.', 'gpt-5'),
  ]);
  const C = mkConv('C', 'Draft help', 'claude', [
    um('2026-02-02T09:00:00Z', 'Please write an email to my boss about a raise'), am('2026-02-02T09:01:00Z', 'Here is a draft.'),
    um('2026-02-02T09:10:00Z', 'Thank you! Can you make it shorter?'), am('2026-02-02T09:11:00Z', 'Done, shorter now.'),
    um('2026-02-02T09:20:00Z', 'sorry, my bad, I meant a message to my manager'), am('2026-02-02T09:21:00Z', 'No problem at all.'),
    um('2026-02-03T10:00:00Z', 'Write a post caption for my trip'),
    um('2026-02-03T10:05:00Z', 'Fix the bug in my python function'),
    um('2026-02-03T10:10:00Z', 'Generate a recipe for dinner'),
  ]);
  const D = mkConv('D', 'Money', 'chatgpt', [
    um('2026-02-04T14:00:00Z', 'How do I plan a budget for my rent?'), am('2026-02-04T14:01:00Z', 'Set aside a fixed share.', 'gpt-5-mini'),
    um('2026-02-04T14:05:00Z', 'Plan my savings for next year'),
    um('2026-02-04T14:10:00Z', 'Is the mortgage rate fixed?'),
    um('2026-02-04T14:15:00Z', "no, that's wrong, I said fixed"),
    um('2026-02-04T14:20:00Z', 'Wrong, try again'),
    um('2026-02-04T14:25:00Z', 'thx'),
    um('2026-02-05T16:00:00Z', 'What are the best budget apps?'), am('2026-02-05T16:01:00Z', 'Popular ones are free.', 'gpt-4o'),
    um('2026-02-05T16:05:00Z', 'Create a savings sheet'),
    um('2026-02-05T16:10:00Z', 'ok'),
  ], { regens: 1 });
  const E = mkConv('E', 'Old chat', 'chatgpt', [um('2025-12-30T12:00:00Z', 'Hello old friend'), am('2025-12-30T12:01:00Z', 'Hi')]);
  return [A_, B, C, D, E];
}

test('usageStats: totals, clock and growth on a crafted dataset (year scope, UTC)', () => {
  const u = J(A.usageStats(A.featurize(mainSet())));
  assert.equal(u.format, 'aidossier-usage/1');
  assert.equal(u.year, 2026);
  assert.equal(u.scope, 'year');
  assert.deepEqual(u.assistants, ['chatgpt', 'claude']);
  assert.deepEqual(u.totals, {
    conversations: 4, userMessages: 24, assistantMessages: 14, userWords: 141, assistantWords: 49, activeDays: 10,
    longestStreak: { days: 6, from: '2026-01-05', to: '2026-01-10' },
    busiestDay: { day: '2026-02-04', messages: 6 },
    longestConversation: { title: 'Money', messages: 11, assistant: 'chatgpt' },
    models: [{ model: 'gpt-5', share: 0.55 }, { model: 'gpt-5-mini', share: 0.36 }, { model: 'gpt-4o', share: 0.09 }],
  });
  const byHour = new Array(24).fill(0);
  Object.assign(byHour, { 0: 3, 1: 2, 2: 1, 3: 1, 4: 2, 9: 3, 10: 3, 14: 6, 16: 3 });
  assert.deepEqual(u.clock, { byHour, byWeekday: [5, 4, 7, 6, 1, 1, 0], peakHour: 14, lateShare: 0.375 });
  assert.deepEqual(u.trust, { pushbackPer100: 8.3, regens: 3, edits: 1, rerollsPer100: 16.7, label: 'debater' });
  assert.deepEqual(u.manners, { pleasePer100: 4.2, thanksPer100: 12.5, sorryPer100: 4.2, thanksByMonth: [11.1, 13.3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], dropped: false });
  assert.deepEqual(u.night, [
    { cat: 'health', nightShare: 0.444, dayShare: 0, nightCount: 4, sensitive: true }, // 3 x "fall asleep" + anxiety
    { cat: 'relationships', nightShare: 0.333, dayShare: 0, nightCount: 3, sensitive: true },
  ]);
  assert.deepEqual(u.growth, {
    firstMonth: '2026-01', lastMonth: '2026-02', wordsFirst: 6, wordsLast: 6, delegateFirst: 0, delegateLast: 0.4,
    byQuarter: [{ q: 1, delegate: 0.25, explain: 0.21, question: 0.17 }, { q: 2, delegate: 0, explain: 0, question: 0 },
      { q: 3, delegate: 0, explain: 0, question: 0 }, { q: 4, delegate: 0, explain: 0, question: 0 }],
  });
  assert.deepEqual(u.archetype, { id: 'confessor', label: 'The 2 a.m. Confessor', why: '38% of your messages come between midnight and 5 a.m.' });
});

test('usageStats: the repeated question is the biggest group of 3+ across 2+ chats', () => {
  const u = J(A.usageStats(A.featurize(mainSet())));
  assert.equal(u.repeat.count, 3);
  assert.equal(u.repeat.months, 1);
  assert.equal(u.repeat.example, "Why can't I fall asleep before 3 am?");
  assert.deepEqual(u.repeat.examples, ["Why can't I fall asleep before 3 am?", "Still can't fall asleep before 3 am. Why?", "Why can't I fall asleep before 3 am again?"]);
});

test('usageStats: a 2-member group gives null; a 3-member group inside one chat gives null', () => {
  const two = mkConv('a', 'a', 'chatgpt', [um('2026-05-04T10:00:00Z', 'How do I pickle red onions quickly?'), um('2026-05-04T10:01:00Z', 'Tell me about trains'),
    um('2026-06-04T10:00:00Z', 'How can I pickle red onions fast?')]);
  assert.equal(A.usageStats(A.featurize([two])).repeat, null);
  const one = mkConv('b', 'b', 'chatgpt', [1, 2, 3].map((i) => um('2026-05-04T10:0' + i + ':00Z', 'How do I pickle red onions quickly?')));
  assert.equal(A.usageStats(A.featurize([one])).repeat, null);
  const spread = [mkConv('c', 'c', 'chatgpt', [um('2026-05-04T10:00:00Z', 'How do I pickle red onions quickly?'), um('2026-05-04T10:01:00Z', 'How do I pickle red onions quickly?')]),
    mkConv('d', 'd', 'chatgpt', [um('2026-07-04T10:00:00Z', 'How do I pickle red onions quickly?')])];
  const r = J(A.usageStats(A.featurize(spread)).repeat);
  assert.deepEqual([r.count, r.months], [3, 2]);
});

test('usageStats: scope falls back to all when the year has under 20 messages; year option; empty input', () => {
  const feats = A.featurize(mainSet());
  const y = J(A.usageStats(feats, { year: 2025 }));
  assert.equal(y.scope, 'all');
  assert.equal(y.year, 2025);
  assert.equal(y.totals.userMessages, 25);
  assert.equal(y.totals.conversations, 5);
  const small = J(A.usageStats(A.featurize([mainSet()[1]])));
  assert.equal(small.scope, 'all');
  assert.equal(small.totals.userMessages, 5);
  assert.equal(A.usageStats([]), null);
  assert.equal(A.usageStats(A.featurize([mkConv('x', 'x', 'chatgpt', [am('2026-01-01T00:00:00Z', 'hi')])])), null);
});

// Ten messages at noon, one chat. Overrides: [text, hour] pairs, regens.
function mini(specs, extra) {
  const msgs = specs.map(([text, hr], i) => um('2026-05-04T' + String(hr).padStart(2, '0') + ':' + String(i % 60).padStart(2, '0') + ':' + String(Math.floor(i / 60)).padStart(2, '0') + 'Z', text));
  return A.usageStats(A.featurize([mkConv('m', 'm', 'chatgpt', msgs, extra)]));
}
const plain = (n, hr, text) => Array.from({ length: n }, () => [text || 'ok then', hr == null ? 12 : hr]);

test('archetype priority: confessor > debater > perfectionist > delegator > polite > pragmatist', () => {
  const push = [['that is wrong', 12], ['are you sure', 12]];
  assert.equal(mini([...plain(8, 12), ...push]).archetype.id, 'debater');
  assert.match(mini([...plain(8, 12), ...push]).archetype.why, /20 of every 100/);
  // late share 0.2 exactly wins over pushback
  assert.equal(mini([...plain(6, 12), ...push, ['x', 2], ['y', 3]]).archetype.id, 'confessor');
  assert.equal(mini([...plain(8, 12), ['x', 2], ['y', 3]]).clock.lateShare, 0.2);
  assert.equal(mini([...plain(8, 12), ['x', 2], ['y', 3]]).archetype.id, 'confessor');
  // perfectionist: 1 regen in 10 messages = 10 per 100
  assert.equal(mini(plain(10, 12), { regens: 1 }).archetype.id, 'perfectionist');
  assert.equal(mini(plain(10, 12), { regens: 1 }).trust.rerollsPer100, 10);
  // debater beats perfectionist
  assert.equal(mini([...plain(8, 12), ...push], { regens: 3 }).archetype.id, 'debater');
  // delegator
  const del = mini(plain(10, 12, 'Write a short note'));
  assert.equal(del.archetype.id, 'delegator');
  assert.equal(del.growth.delegateLast, 1);
  // perfectionist beats delegator
  assert.equal(mini(plain(10, 12, 'Write a short note'), { edits: 1 }).archetype.id, 'perfectionist');
  // polite: 2 thanks in 10 (20 per 100), nothing else
  const pol = mini([...plain(8, 12), ['thanks', 12], ['thank you', 12]]);
  assert.equal(pol.archetype.id, 'polite');
  assert.equal(pol.manners.thanksPer100, 20);
  // pragmatist
  const prag = mini(plain(10, 12));
  assert.deepEqual([prag.archetype.id, prag.archetype.label], ['pragmatist', 'The Pragmatist']);
  assert.equal(prag.trust.label, 'believer');
  assert.equal(mini([...plain(9, 12), ['that is wrong', 12]]).trust.label, 'debater');
  assert.equal(mini([...plain(48, 12), ['that is wrong', 12]]).trust.label, 'checker'); // 2.0 per 100
  assert.equal(mini([...plain(99, 12), ['that is wrong', 12]]).trust.label, 'believer'); // 1.0 per 100
});

test('usageStats: manners.dropped, growth words, and night ratios', () => {
  // Thanks often in Jan-Mar, never in Aug-Oct.
  const msgs = [];
  for (const mo of ['01', '02', '03', '08', '09', '10']) {
    for (let i = 0; i < 10; i++) {
      const thanks = (mo < '04' && i < 2) ? 'thanks' : 'ok then';
      msgs.push(um('2026-' + mo + '-10T1' + (i % 10) + ':00:00Z', thanks));
    }
  }
  const u = J(A.usageStats(A.featurize([mkConv('t', 't', 'claude', msgs)])));
  assert.equal(u.scope, 'year');
  assert.equal(u.manners.dropped, true);
  assert.deepEqual(u.manners.thanksByMonth.slice(0, 3), [20, 20, 20]);
  assert.equal(u.manners.thanksByMonth[7], 0);
  assert.equal(u.growth.firstMonth, '2026-01');
  assert.equal(u.growth.lastMonth, '2026-10');
  // Not dropped when the early rate is under 5 per 100.
  const low = msgs.map((m, i) => (m.text === 'thanks' && i > 0 ? Object.assign({}, m, { text: 'ok then' }) : m));
  assert.equal(J(A.usageStats(A.featurize([mkConv('t', 't', 'claude', low)]))).manners.dropped, false);
  // Growth: short prompts then long ones; delegate share first vs last month.
  const g = [];
  for (let i = 0; i < 10; i++) g.push(um('2026-02-0' + (1 + i % 9) + 'T12:00:00Z', 'ok'));
  for (let i = 0; i < 10; i++) g.push(um('2026-11-0' + (1 + i % 9) + 'T12:00:00Z', i < 6 ? 'Write a long careful note about the plan for the week ahead' : 'tell me more about the plan for the week'));
  const gu = J(A.usageStats(A.featurize([mkConv('g', 'g', 'chatgpt', g)])));
  assert.deepEqual([gu.growth.wordsFirst, gu.growth.wordsLast, gu.growth.delegateFirst, gu.growth.delegateLast], [1, 12, 0, 0.6]);
  assert.equal(gu.growth.byQuarter[3].delegate, 0.6);
  // Night ratio: money 6 of 10 night messages vs 2 of 20 day messages; only sensitive topics are flagged.
  const n = [];
  for (let i = 0; i < 10; i++) n.push(um('2026-04-0' + (1 + i % 9) + 'T02:00:00Z', i < 6 ? 'my rent is late' : 'my code has a bug'));
  for (let i = 0; i < 20; i++) n.push(um('2026-04-1' + (i % 9) + 'T15:00:00Z', i < 2 ? 'my rent is late' : 'my code has a bug'));
  const nu = J(A.usageStats(A.featurize([mkConv('n', 'n', 'chatgpt', n)])));
  assert.deepEqual(nu.night.map((r) => [r.cat, r.nightCount, r.sensitive]), [['money', 6, true]]);
  assert.deepEqual([nu.night[0].nightShare, nu.night[0].dayShare], [0.6, 0.1]);
  assert.equal(nu.clock.lateShare, 0.333);
});

test('mergeFeatures skips a conversation that is already held', () => {
  const f = A.featurize([mkConv('A', 'a', 'chatgpt', [um('2026-01-01T00:00:00Z', 'hi')]), mkConv('B', 'b', 'chatgpt', [um('2026-01-01T00:00:00Z', 'hi')])]);
  const g = A.featurize([mkConv('B', 'b', 'chatgpt', [um('2026-01-01T00:00:00Z', 'hi')]), mkConv('B', 'b', 'claude', [um('2026-01-01T00:00:00Z', 'hi')])]);
  const merged = A.mergeFeatures(f, g);
  assert.deepEqual(J(merged).map((c) => c.assistant + c.id), ['chatgptA', 'chatgptB', 'claudeB']);
  assert.equal(f.length, 2);
});

// ---- readZip

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) { c = (crc ^ buf[i]) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; crc = (crc >>> 8) ^ c; }
  return (crc ^ 0xffffffff) >>> 0;
}
function buildZip(entries, { zip64 = false } = {}) {
  const parts = [], central = [];
  let offset = 0;
  for (const en of entries) {
    const name = Buffer.from(en.name, 'utf8'), raw = Buffer.from(en.data, 'utf8');
    const data = en.method === 8 ? zlib.deflateRawSync(raw) : raw;
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(en.method, 8);
    lh.writeUInt32LE(crc32(raw), 14); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(raw.length, 22);
    lh.writeUInt16LE(name.length, 26); lh.writeUInt16LE(3, 28);
    const lextra = Buffer.from([0x55, 0x54, 0x00, 0x00, 0x00]); // a junk extra field: its length must be skipped
    lextra.writeUInt16LE(1, 3);
    const le = Buffer.concat([lextra.subarray(0, 3), Buffer.alloc(0)]); // 3 bytes, matches extraLen 3
    parts.push(lh, name, le, data);
    let extra = Buffer.alloc(0);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(45, 4); cd.writeUInt16LE(20, 6); cd.writeUInt16LE(en.method, 10);
    cd.writeUInt32LE(crc32(raw), 16);
    if (zip64) {
      extra = Buffer.alloc(20);
      extra.writeUInt16LE(1, 0); extra.writeUInt16LE(16, 2);
      extra.writeBigUInt64LE(BigInt(raw.length), 4); extra.writeBigUInt64LE(BigInt(data.length), 12);
      cd.writeUInt32LE(0xffffffff, 20); cd.writeUInt32LE(0xffffffff, 24);
    } else { cd.writeUInt32LE(data.length, 20); cd.writeUInt32LE(raw.length, 24); }
    cd.writeUInt16LE(name.length, 28); cd.writeUInt16LE(extra.length, 30); cd.writeUInt32LE(offset, 42);
    central.push(cd, name, extra);
    offset += 30 + name.length + 3 + data.length;
  }
  const cdBuf = Buffer.concat(central);
  const tail = [];
  if (zip64) {
    const z = Buffer.alloc(56);
    z.writeUInt32LE(0x06064b50, 0); z.writeBigUInt64LE(44n, 4);
    z.writeBigUInt64LE(BigInt(entries.length), 24); z.writeBigUInt64LE(BigInt(entries.length), 32);
    z.writeBigUInt64LE(BigInt(cdBuf.length), 40); z.writeBigUInt64LE(BigInt(offset + cdBuf.length - cdBuf.length), 48);
    const loc = Buffer.alloc(20);
    loc.writeUInt32LE(0x07064b50, 0); loc.writeBigUInt64LE(BigInt(offset + cdBuf.length), 8); loc.writeUInt32LE(1, 16);
    tail.push(z, loc);
  }
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(zip64 ? 0xffff : entries.length, 8); eocd.writeUInt16LE(zip64 ? 0xffff : entries.length, 10);
  eocd.writeUInt32LE(zip64 ? 0xffffffff : cdBuf.length, 12); eocd.writeUInt32LE(zip64 ? 0xffffffff : offset, 16);
  return Buffer.concat([...parts, cdBuf, ...tail, eocd]);
}
const ZIP_ENTRIES = () => [
  { name: 'export/conversations.json', method: 8, data: JSON.stringify(gptExport()) },
  { name: 'export/notes.txt', method: 0, data: 'héllo ✓ stored' },
  { name: '__MACOSX/export/._conversations.json', method: 8, data: 'junk' },
  { name: 'export/dir/', method: 0, data: '' },
  { name: 'conversations-001.json', method: 0, data: '[]' },
  { name: 'big.txt', method: 8, data: 'abc '.repeat(50000) },
];

test('readZip: deflated and stored entries, __MACOSX and folders skipped, text decodes UTF-8', async () => {
  const entries = await A.readZip(new Blob([buildZip(ZIP_ENTRIES())]));
  assert.deepEqual(J(entries.map((e) => e.name)), ['export/conversations.json', 'export/notes.txt', 'conversations-001.json', 'big.txt']);
  assert.equal(entries[1].size, Buffer.byteLength('héllo ✓ stored'));
  assert.equal(await entries[1].text(), 'héllo ✓ stored');
  assert.deepEqual(JSON.parse(await entries[0].text()), JSON.parse(JSON.stringify(gptExport())));
  assert.equal(await entries[2].text(), '[]');
  const seen = [];
  const big = await entries[3].text((p) => seen.push(p));
  assert.equal(big.length, 200000);
  assert.ok(seen.length >= 1 && seen[seen.length - 1] === 1);
    assert.deepEqual(J(entries.filter((e) => A.EXPORT_FILE.test(e.name.split('/').pop())).map((e) => e.name)), ['export/conversations.json', 'conversations-001.json']);
});

test('readZip: ZIP64 end record and ZIP64 extra field', async () => {
  const entries = await A.readZip(new Blob([buildZip(ZIP_ENTRIES(), { zip64: true })]));
  assert.equal(entries.length, 4);
  assert.equal((await entries[3].text()).length, 200000);
  assert.equal(entries[3].size, 200000);
  assert.equal(await entries[1].text(), 'héllo ✓ stored');
});

test('readZip: a file that is not a zip fails with a clear error; it never reads the whole blob', async () => {
  await assert.rejects(() => A.readZip(new Blob(['this is not a zip file at all, just text'])), /not a zip/);
  const real = new Blob([buildZip([...ZIP_ENTRIES(), { name: 'pad.bin', method: 0, data: 'x'.repeat(200000) }])]);
  let whole = 0;
  const spy = { size: real.size, slice: (a, b) => { if (a === 0 && b >= real.size) whole++; return real.slice(a, b); } };
  const entries = await A.readZip(spy);
  await entries[1].text();
  assert.equal(whole, 0);
});

// ---- dossier data

test('dossierJson includes usage when present; parseInput returns it; absent usage changes nothing', () => {
  const usage = J(A.usageStats(A.featurize(mainSet())));
  const withU = JSON.parse(A.dossierJson([], [], {}, new Date(0), [], usage));
  assert.deepEqual(withU.usage, usage);
  assert.equal('usage' in JSON.parse(A.dossierJson([], [], {}, new Date(0))), false);
  const p = A.parseInput(JSON.stringify(withU), { nextSource: 1 });
  assert.equal(p.ok, true);
  assert.deepEqual(J(p.usage), usage);
  assert.equal('usage' in A.parseInput(A.dossierJson([], [], {}, new Date(0)), { nextSource: 1 }), false);
  assert.equal('usage' in A.parseInput(JSON.stringify(Object.assign({}, withU, { usage: { format: 'other' } })), { nextSource: 1 }), false);
});

test('the demo carries a usage object that matches its generated export', () => {
  const src = fs.readFileSync(path.join(root, 'aidossier/web/app.js'), 'utf8');
  const demo = JSON.parse(/^const DEMO_DOSSIER = (.*);$/m.exec(src)[1]);
  assert.equal(demo.usage.format, 'aidossier-usage/1');
  assert.ok(demo.usage.archetype.id);
  assert.ok(demo.usage.totals.userMessages >= 1500 && demo.usage.totals.userMessages <= 2500);
  assert.ok(demo.usage.clock.lateShare >= 0.2);
  assert.ok(demo.usage.repeat && /asleep/.test(demo.usage.repeat.example));
  assert.equal(demo.usage.manners.dropped, true);
  const exp = JSON.parse(fs.readFileSync(path.join(root, 'examples/demo/usage-export.json'), 'utf8'));
  assert.equal(A.detectExport(exp), 'chatgpt');
  const again = J(A.usageStats(A.featurize(A.parseExport(exp, 'chatgpt'))));
  assert.deepEqual(again, demo.usage);
});

test('usage code makes no network calls', () => {
  const src = fs.readFileSync(path.join(root, 'aidossier/web/app.js'), 'utf8');
  const a = src.indexOf('// ---- usage from an export');
  const b = src.indexOf('const API = {');
  for (const word of ['fetch(', 'XMLHttpRequest', 'sendBeacon', 'WebSocket']) assert.equal(src.slice(a, b).includes(word), false, word);
});

test('topic words match real word endings only', () => {
  const cats = (t) => J(A.messageFeatures(t).cats);
  assert.deepEqual(cats('Give me a moment to think'), []);
  assert.deepEqual(cats('Show an example of a taxi app'), []);
  assert.deepEqual(cats('I love painting'), []);
  assert.ok(cats('Should I keep investing?').includes('money'));
  assert.ok(cats('My mom called').includes('relationships'));
  assert.ok(cats('I could not fall asleep again').includes('health'));
  assert.ok(cats('sleepless again').includes('health'));
});

// ---- quick impression (docs/SPEC.md "Quick impression")

const habitsReply = (over = {}, extra = {}) => JSON.stringify(Object.assign({
  format: 'aidossier-habits/1', assistant: 'claude',
  habits: Object.assign({
    clock: { when: 'late night', evidence: 'You write after dinner.', confidence: 0.7 },
    trust: { label: 'checker', evidence: 'You ask it to redo things.', confidence: 0.6 },
    manners: { label: 'polite', evidence: 'You say thanks.', confidence: 0.5 },
    habit_label: { label: 'The Night Owl', why: 'You ask late.' },
  }, over),
}, extra));

test('habits prompt equals the file and fits in an Open-in URL', () => {
  const src = fs.readFileSync(path.join(root, 'aidossier/web/app.js'), 'utf8');
  const md = fs.readFileSync(path.join(root, 'aidossier/habits-prompt.md'), 'utf8').trimEnd();
  assert.ok(src.includes(JSON.stringify(md)));
  assert.equal(A.HABITS_PROMPT, md);
  assert.ok(encodeURIComponent(md).length < 6000);
  const url = A.openInUrl({ base: 'https://claude.ai/new', param: 'q' }, A.HABITS_PROMPT);
  assert.equal(decodeURIComponent(url.split('?q=')[1]), md);
  assert.ok(url.length < 6100);
  // The default is still the audit prompt.
  assert.ok(decodeURIComponent(A.openInUrl({ base: 'https://chatgpt.com/', param: 'q' }).split('?q=')[1]).includes('aidossier-prompt/1'));
});

test('normalizeHabits: bad enums are dropped, sensitive unknown becomes other', () => {
  const h = J(A.normalizeHabits({
    clock: { when: 'teatime', evidence: 'x' },
    trust: { label: 'Checker' },
    manners: { label: 'rude' },
    delegation: { trend: 'sideways' },
    repeat: { topic: 'Sleep', example: 'e', sensitive: 'astrology' },
    night_topics: [{ topic: 'Money', sensitive: 'finances' }, { topic: 'Cats', sensitive: 'whatever' }, { topic: 'Dogs' }],
  }));
  assert.equal(h.clock, undefined);
  assert.equal(h.manners, undefined);
  assert.equal(h.delegation, undefined);
  assert.equal(h.trust.label, 'checker');
  assert.equal(h.repeat.sensitive, 'other');
  assert.deepEqual(h.night_topics.map((n) => n.sensitive), ['finances', 'other', 'other']);
  for (const w of ['early morning', 'work hours', 'evening', 'late night', 'no clear pattern']) {
    assert.equal(J(A.normalizeHabits({ clock: { when: w } })).clock.when, w);
  }
  assert.equal(J(A.normalizeHabits({ delegation: { trend: 'less', from: 'a', to: 'b' } })).delegation.trend, 'less');
});

test('normalizeHabits: confidence clamps, defaults to 0.5; texts trim and cut; null words become null', () => {
  const h = J(A.normalizeHabits({
    clock: { when: 'evening', evidence: '  ' + 'e'.repeat(300) + '  ', confidence: 7 },
    trust: { label: 'believer', evidence: 'N/A', confidence: -2 },
    manners: { label: 'blunt', evidence: 'null' },
    repeat: { topic: 't'.repeat(100), example: Array.from({ length: 20 }, (_, i) => 'w' + i).join(' '), sensitive: 'none', confidence: '40%' },
    style: 's'.repeat(250), blind_spot: 'b'.repeat(300),
    habit_label: { label: 'Fun', why: 'w'.repeat(250) },
  }));
  assert.equal(h.clock.confidence, 1);
  assert.equal(h.clock.evidence.length, 240);
  assert.equal(h.trust.confidence, 0);
  assert.equal(h.trust.evidence, null);
  assert.equal(h.manners.confidence, 0.5);
  assert.equal(h.manners.evidence, null);
  assert.equal(h.repeat.topic.length, 80);
  assert.equal(h.repeat.example.split(' ').length, 15);
  assert.ok(h.repeat.example.length <= 120);
  assert.equal(h.repeat.confidence, 0.4);
  assert.equal(h.style.length, 200);
  assert.equal(h.blind_spot.length, 240);
  assert.equal(h.habit_label.why.length, 200);
  assert.equal(J(A.normalizeHabits({ clock: { when: 'evening' }, style: '...' })).style, undefined);
  assert.equal(J(A.normalizeHabits({ clock: { when: 'evening' }, blind_spot: 'none' })).blind_spot, undefined);
});

test('normalizeHabits: uses rescale and cap 5; night topics cap 3; null on empty', () => {
  const h = J(A.normalizeHabits({
    uses: [{ use: 'a', share: 2 }, { use: 'b', share: 1 }, { use: '', share: 1 }, { use: 'c', share: 1 }, { use: 'd', share: 0.5 }, { use: 'e', share: 0.5 }, { use: 'f', share: 9 }],
    night_topics: [{ topic: 'a' }, { topic: '' }, { topic: 'b' }, { topic: 'c' }, { topic: 'd' }],
  }));
  assert.equal(h.uses.length, 5);
  assert.deepEqual(h.uses.map((u) => u.use), ['a', 'b', 'c', 'd', 'e']);
  assert.ok(Math.abs(h.uses.reduce((s, u) => s + u.share, 0) - 1) < 0.02);
  assert.equal(h.uses[0].share, 0.25); // shares clamp to 1 first: 1,1,1,.5,.5
  assert.deepEqual(h.night_topics.map((n) => n.topic), ['a', 'b', 'c']);
  assert.equal(J(A.normalizeHabits({ uses: [{ use: 'x', share: 0 }] })).uses[0].share, 0);
  assert.equal(A.normalizeHabits({}), null);
  assert.equal(A.normalizeHabits(null), null);
  assert.equal(A.normalizeHabits('x'), null);
  assert.equal(A.normalizeHabits({ clock: { when: 'never' }, uses: [], night_topics: [] }), null);
});

test('parseHabitsReply: fenced reply, prose around it, and bad input', () => {
  const body = habitsReply();
  const a = J(A.parseHabitsReply('```json\n' + body + '\n```'));
  assert.equal(a.ok, true);
  assert.equal(a.assistant, 'claude');
  assert.equal(a.habits.clock.when, 'late night');
  const b = J(A.parseHabitsReply('Sure! Here is my impression:\n\n```json\n' + body + '\n```\nHope that helps.'));
  assert.deepEqual(b, a);
  const c = J(A.parseHabitsReply('Here you go: ' + body + ' Bye.'));
  assert.equal(c.ok, true);
  // A bare habits object without the format field works too.
  const d = J(A.parseHabitsReply(JSON.stringify({ habits: { trust: { label: 'debater' } } })));
  assert.equal(d.ok, true);
  assert.equal(d.assistant, 'other');
  assert.equal(A.parseHabitsReply('no json here').ok, false);
  assert.equal(A.parseHabitsReply('{"claims": []}').ok, false);
  assert.equal(A.parseHabitsReply(habitsReply({ clock: { when: 'never' }, trust: null, manners: null, habit_label: null })).ok, false);
});

test('parseHabitsReply: assistant comes from the reply, then the From value, then the label, then other', () => {
  const noA = (a) => JSON.stringify({ format: 'aidossier-habits/1', assistant: a, habits: { trust: { label: 'checker' } } });
  assert.equal(A.parseHabitsReply(noA('claude'), { assistant: 'gemini', label: 'chatgpt.txt' }).assistant, 'claude');
  assert.equal(A.parseHabitsReply(noA('Anthropic'), { assistant: 'gemini' }).assistant, 'claude');
  assert.equal(A.parseHabitsReply(noA(undefined), { assistant: 'gemini', label: 'chatgpt.txt' }).assistant, 'gemini');
  assert.equal(A.parseHabitsReply(noA('other'), { assistant: 'gemini' }).assistant, 'gemini');
  assert.equal(A.parseHabitsReply(noA(undefined), { label: 'my chatgpt reply' }).assistant, 'chatgpt');
  assert.equal(A.parseHabitsReply(noA(undefined), { label: 'pasted reply' }).assistant, 'other');
  // The unedited template value does not count.
  assert.equal(A.parseHabitsReply(noA('chatgpt | claude | gemini | copilot | other'), { assistant: 'copilot' }).assistant, 'copilot');
});

test('parseInput returns kind habits, before the claims parser', () => {
  const p = J(A.parseInput(habitsReply(), { nextSource: 3, label: 'pasted reply' }));
  assert.equal(p.ok, true);
  assert.equal(p.kind, 'habits');
  assert.equal(p.habits.assistant, 'claude');
  assert.equal(p.habits.trust.label, 'checker');
  assert.deepEqual(p.claims, []);
  assert.equal(A.parseInput(habitsReply(), { assistant: 'gemini' }).habits.assistant, 'claude');
  const k = A.parseInput(JSON.stringify({ habits: { manners: { label: 'blunt' } } }), { assistant: 'gemini' });
  assert.equal(k.kind, 'habits');
  assert.equal(k.habits.assistant, 'gemini');
  const bad = A.parseInput(JSON.stringify({ format: 'aidossier-habits/1', habits: { clock: { when: 'never' } } }));
  assert.equal(bad.ok, false);
  // A claims reply that merely uses the word "habits" as a category still parses as claims.
  const claims = A.parseInput(JSON.stringify({ claims: [{ statement: 'You run daily.', object: 'run', category: 'habits' }] }));
  assert.equal(claims.kind, 'reply');
});

test('compareImpression: every rule', () => {
  const usage = (o = {}) => ({
    clock: Object.assign({ byHour: [5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], peakHour: 0, lateShare: 0.2 }, o.clock),
    trust: Object.assign({ label: 'checker' }, o.trust),
    manners: Object.assign({ thanksPer100: 7.5 }, o.manners),
    archetype: Object.assign({ id: 'confessor', label: 'The 2 a.m. Confessor' }, o.archetype),
  });
  const clock = (when, o) => J(A.compareImpression({ clock: { when } }, usage({ clock: o })))[0];
  assert.equal(clock('late night', { lateShare: 0.15 }).agree, true);
  assert.equal(clock('late night', { lateShare: 0.14 }).agree, false);
  assert.equal(clock('early morning', { peakHour: 5 }).agree, true);
  assert.equal(clock('early morning', { peakHour: 8 }).agree, true);
  assert.equal(clock('early morning', { peakHour: 9 }).agree, false);
  assert.equal(clock('work hours', { peakHour: 9 }).agree, true);
  assert.equal(clock('work hours', { peakHour: 17 }).agree, true);
  assert.equal(clock('work hours', { peakHour: 18 }).agree, false);
  assert.equal(clock('evening', { peakHour: 18 }).agree, true);
  assert.equal(clock('evening', { peakHour: 23 }).agree, true);
  assert.equal(clock('evening', { peakHour: 4 }).agree, false);
  assert.equal(clock('no clear pattern', { peakHour: 12, lateShare: 0 }).agree, false);
  assert.equal(clock('no clear pattern', { peakHour: 20, lateShare: 0.9 }).agree, false);
  const trust = (l) => J(A.compareImpression({ trust: { label: l } }, usage()))[0];
  assert.equal(trust('checker').agree, true);
  assert.equal(trust('believer').agree, false);
  const manners = (l, t) => J(A.compareImpression({ manners: { label: l } }, usage({ manners: { thanksPer100: t } })))[0];
  assert.equal(manners('polite', 10).agree, true);
  assert.equal(manners('polite', 9.9).agree, false);
  assert.equal(manners('neutral', 3).agree, true);
  assert.equal(manners('neutral', 9.9).agree, true);
  assert.equal(manners('neutral', 10).agree, false);
  assert.equal(manners('neutral', 2.9).agree, false);
  assert.equal(manners('blunt', 2.9).agree, true);
  assert.equal(manners('blunt', 3).agree, false);
  const habit = (l, arch) => J(A.compareImpression({ habit_label: { label: l } }, usage(arch ? { archetype: arch } : {})))[0];
  assert.equal(habit('The 2 a.m. Confessor').agree, true);
  assert.equal(habit('Night-Shift Confessor').agree, true);
  assert.equal(habit('The Polite One').agree, false);
  assert.equal(habit('The Polite One', { id: 'polite', label: 'The Polite One' }).agree, true);
  // Rows exist only when both sides have data; the order is fixed.
  assert.deepEqual(J(A.compareImpression({}, usage())), []);
  assert.deepEqual(J(A.compareImpression({ trust: { label: 'checker' } }, { trust: null })), []);
  const all = J(A.compareImpression({ clock: { when: 'late night' }, trust: { label: 'checker' }, manners: { label: 'neutral' }, habit_label: { label: 'The Confessor' } }, usage()));
  assert.deepEqual(all.map((r) => r.key), ['clock', 'trust', 'manners', 'habit']);
  assert.ok(all.every((r) => r.agree));
});

test('the bookmarklet picks a habits block', () => {
  const href = A.bookmarkletHref('http://127.0.0.1:8777/');
  const reply = '{"format": "aidossier-habits/1", "habits": {}}';
  const r = runBookmarklet(href, ['print("hi")', reply, 'npm install']);
  assert.deepEqual(r.alerts, []);
  assert.deepEqual(r.copied, [reply]);
  r.tick();
  assert.deepEqual(J(r.posted[0].data), { type: 'aidossier-reply', text: reply });
  assert.ok(A.relaySend.toString().includes('aidossier-habits'));
});

test('dossierJson and parseInput round-trip impressions; none changes nothing', () => {
  const imp = J(A.parseHabitsReply(habitsReply()));
  const one = Object.assign({ assistant: imp.assistant }, imp.habits);
  const text = A.dossierJson([], [], {}, new Date(0), [], null, [one]);
  const doc = JSON.parse(text);
  assert.deepEqual(doc.impressions, [one]);
  const p = A.parseInput(text, { nextSource: 1 });
  assert.equal(p.ok, true);
  assert.equal(p.kind, 'dossier');
  assert.deepEqual(J(p.impressions), [one]);
  assert.equal('impressions' in JSON.parse(A.dossierJson([], [], {}, new Date(0))), false);
  assert.equal('impressions' in JSON.parse(A.dossierJson([], [], {}, new Date(0), [], null, [])), false);
  assert.equal('impressions' in A.parseInput(A.dossierJson([], [], {}, new Date(0)), { nextSource: 1 }), false);
  // Bad entries are dropped; one per assistant, the later one wins.
  const dirty = Object.assign({}, doc, { impressions: ['x', {}, one, Object.assign({}, one, { trust: { label: 'debater' } })] });
  const q = A.parseInput(JSON.stringify(dirty), { nextSource: 1 });
  assert.equal(q.impressions.length, 1);
  assert.equal(q.impressions[0].trust.label, 'debater');
});

test('the demo carries a fictional impression that agrees and disagrees with its usage', () => {
  const src = fs.readFileSync(path.join(root, 'aidossier/web/app.js'), 'utf8');
  const demo = JSON.parse(/^const DEMO_DOSSIER = (.*);$/m.exec(src)[1]);
  const p = A.parseInput(JSON.stringify(demo), { nextSource: 1 });
  assert.equal(p.impressions.length, 1);
  assert.equal(p.impressions[0].assistant, 'chatgpt');
  const rows = J(A.compareImpression(p.impressions[0], p.usage));
  assert.ok(rows.some((r) => r.agree) && rows.some((r) => !r.agree));
});

test('impression code makes no network calls', () => {
  const src = fs.readFileSync(path.join(root, 'aidossier/web/app.js'), 'utf8');
  const a = src.indexOf('// ---- quick impression');
  const b = src.indexOf('const API = {');
  assert.ok(a > 0 && b > a);
  for (const word of ['fetch(', 'XMLHttpRequest', 'sendBeacon', 'WebSocket']) assert.equal(src.slice(a, b).includes(word), false, word);
});
