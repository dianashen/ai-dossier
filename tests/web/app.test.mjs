import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const ctx = vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(root, 'aidossier/web/app.js'), 'utf8'), ctx, { filename: 'app.js' });
const A = ctx.AIDossier;
const J = (x) => JSON.parse(JSON.stringify(x)); // strip vm-realm prototypes for deepEqual

const mk = (o) => A.finalizeClaim(Object.assign({
  category: 'location', predicate: 'lives_in', object: 'Lisbon', statement: 'You live in Lisbon.',
  confidence: 0.9, basis: 'stated', assistants: ['chatgpt'], evidence: [],
}, o));

test('exposes the documented API and has no document in node', () => {
  for (const k of ['normalize', 'claimKey', 'finalizeClaim', 'parsePromptReply', 'mergeClaims', 'findContradictions', 'buildGraph', 'archetype', 'accuracy']) {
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
  assert.deepEqual(J(p.sources.map((s) => s.id)), ['s5', 's6', 's7']);
  assert.equal(p.claims.length, raw.claims.length);
  assert.ok(p.claims.every((c, i) => c.id === raw.claims[i].id), 'ids match the file (Python-compatible)');
  assert.ok(p.claims.every((c) => c.evidence.every((e) => /^s[567]$/.test(e.source))));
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
