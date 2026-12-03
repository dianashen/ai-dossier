import json
import tempfile
import unittest
from pathlib import Path

from aidossier import chains, graph, merge, report
from aidossier.extract import heuristic, llm
from aidossier.extract.provider import FakeProvider, ProviderError, ProviderTruncated, check_local_url
from aidossier.extract.sensitive import classify
from aidossier.schema import Claim, Conversation, Dossier, Evidence, Message, claim_key, finalize, to_dict

ROOT = Path(__file__).resolve().parent.parent

try:
    from aidossier.importers import load_any  # noqa: F401
    HAVE_IMPORTERS = True
except ImportError:
    HAVE_IMPORTERS = False


def conv(*msgs, assistant='chatgpt'):
    return Conversation(assistant, 't', 'conv/x', [
        Message(role, text, f'conv/x/msg/{i}', '2025-01-01T00:00:00Z') for i, (role, text) in enumerate(msgs)])


def mk(obj='Lisbon', pred='lives_in', cat='location', conf=0.5, basis='stated', **kw):
    ev = kw.pop('evidence', [Evidence('s1', f'q {obj} {conf}')])
    return finalize(Claim(cat, pred, obj, f'You {pred} {obj}.', conf, basis, evidence=ev, **kw))


def objects(claims):
    return {(c.predicate, c.object) for c in claims}


class HeuristicTests(unittest.TestCase):
    def run_h(self, role, text):
        return heuristic.extract([conv((role, text))], 's1')

    def test_patterns(self):
        text = ("I live in Lisbon, Portugal. I work at Tidewell. I work as a product designer. "
                "My wife Ana is great. My dog is named Biscuit. I'm allergic to shellfish. "
                "I've been diagnosed with asthma. I love rock climbing. I hate cilantro. "
                "I'm learning Portuguese. I'm 34 years old.")
        got = objects(self.run_h('user', text))
        for pair in [('lives_in', 'Lisbon'), ('works_at', 'Tidewell'), ('works_as', 'product designer'),
                     ('has_partner', 'Ana'), ('has_dog', 'Biscuit'), ('allergic_to', 'shellfish'),
                     ('has_condition', 'asthma'), ('likes', 'rock climbing'), ('dislikes', 'cilantro'),
                     ('learning', 'Portuguese'), ('age', '34')]:
            self.assertIn(pair, got)

    def test_statement_and_confidence(self):
        c = self.run_h('user', 'I live in Lisbon.')[0]
        self.assertEqual(c.statement, 'You live in Lisbon.')
        self.assertEqual((c.basis, c.confidence, c.subject), ('stated', 0.8, 'you'))
        self.assertEqual(c.evidence[0].quote, 'I live in Lisbon')

    def test_memory_lines(self):
        cs = self.run_h('memory', "User lives in Lisbon.\nThe user's partner is Ines.\nUser is 35 years old.")
        self.assertEqual({(c.predicate, c.object) for c in cs},
                         {('lives_in', 'Lisbon'), ('has_partner', 'Ines'), ('age', '35')})
        self.assertTrue(all(c.basis == 'remembered' and c.confidence == 0.9 for c in cs))

    def test_ignores_assistant_and_negation(self):
        self.assertEqual(self.run_h('assistant', 'I live in Lisbon.'), [])
        self.assertEqual(self.run_h('user', "I don't live in Lisbon."), [])
        self.assertEqual(self.run_h('user', "I'm a bit tired."), [])

    def test_health_flag(self):
        c = self.run_h('user', "I'm allergic to shellfish.")[0]
        self.assertEqual(c.sensitive, 'health')


class MemorySummaryTests(unittest.TestCase):
    def test_second_person_claims_from_summary(self):
        from aidossier.importers import memory_text
        fix = Path(__file__).parent / 'fixtures' / 'importers' / 'chatgpt_memory_summary.md'
        r = memory_text.load(fix, 's1')
        claims = heuristic.extract(r.conversations, 's1')
        self.assertGreaterEqual(len(claims), 10)
        st = {c.statement for c in claims}
        for expected in ('Your name is Sam Rivera.', 'You are a Canadian citizen.', 'You live in Lisbon.',
                         'You speak English.', 'You speak Portuguese.', 'You work at Acme Corp.',
                         'You work as a Staff Data Scientist.', 'You have a dog named Pixel.'):
            self.assertIn(expected, st)
        fin = [c for c in claims if c.category == 'finances']
        self.assertTrue(fin and fin[0].sensitive == 'finances')
        self.assertTrue(all(len(c.object) <= 60 for c in claims))

    def _mem(self, text):
        c = heuristic.extract([Conversation(assistant='chatgpt', title='t', locator='c',
                                            messages=[Message(role='memory', text=text, locator='l')])], 's')
        return {(x.predicate, x.object): x for x in c}

    def test_list_junk_rejected(self):
        self.assertEqual(set(self._mem('You have explored composers and works including Bach, Chopin and Janáček.')),
                         {('interested_in', n) for n in ('Bach', 'Chopin', 'Janáček')})
        self.assertEqual(self._mem('You’ve asked for practical meals with high-quality carbohydrates from Pantry Co.'), {})
        got = self._mem('You enjoy simple, neutral, indie, young, hiking and from the sea.')
        self.assertEqual(set(got), {('likes', 'hiking')})

    def test_residency_work_history_compensation(self):
        got = self._mem('You are Sam Rivera, a Canadian citizen and U.S. permanent resident based in Lisbon.')
        self.assertIn(('nationality', 'Canadian'), got)
        self.assertIn(('lives_in', 'Lisbon'), got)
        self.assertEqual(got[('permanent_resident_of', 'U.S.')].sensitive, 'legal')
        got = self._mem('You joined Acme as a Staff Data Scientist in March 2025 after nearly six years as a Senior Analyst at Globex.')
        for k in (('works_at', 'Acme'), ('works_as', 'Staff Data Scientist'),
                  ('previously_worked_at', 'Globex'), ('previously_worked_as', 'Senior Analyst')):
            self.assertIn(k, got)
        got = self._mem('You’ve discussed compensation around $250,000–$260,000 in your Acme role and investing.')
        self.assertEqual(got[('compensation', '$250,000–$260,000')].sensitive, 'finances')
        self.assertEqual(got[('interested_in', 'investing')].sensitive, 'finances')

    def test_curly_apostrophe_and_user_messages_unaffected(self):
        c = heuristic.extract([Conversation(assistant='chatgpt', title='t', locator='c',
                                            messages=[Message(role='memory', text='You’re based in Porto, where you work.', locator='l')])], 's')
        self.assertIn('You live in Porto.', {x.statement for x in c})
        u = heuristic.extract([Conversation(assistant='chatgpt', title='t', locator='c',
                                            messages=[Message(role='user', text='Can you live in Paris?', locator='l')])], 's')
        self.assertEqual(u, [])


class SensitiveTests(unittest.TestCase):
    def test_classify(self):
        cases = [('health', 'has_condition', 'asthma', 'health'),
                 ('beliefs', 'follows', 'Buddhism', 'religion'),
                 ('beliefs', 'votes_for', 'Democrats', 'politics'),
                 ('other', 'has', 'a mortgage', 'finances'),
                 ('location', 'lives_at', '12 Baker Street', 'location_precise'),
                 ('interests', 'likes', 'bouldering', None)]
        for cat, pred, obj, want in cases:
            c = classify(mk(obj, pred, cat))
            self.assertEqual(c.sensitive, want, obj)

    def test_keeps_existing(self):
        self.assertEqual(classify(mk('asthma', 'has', 'health', sensitive='legal')).sensitive, 'legal')


class MergeTests(unittest.TestCase):
    def test_confidence_math_and_cap(self):
        out = merge.merge_claims([mk(conf=0.5), mk(conf=0.6)])
        self.assertEqual(len(out), 1)
        self.assertEqual(out[0].confidence, 0.8)
        out = merge.merge_claims([mk(conf=0.95), mk(conf=0.95)])
        self.assertEqual(out[0].confidence, 0.99)
        self.assertEqual(merge.merge_claims([mk(conf=0.7)])[0].confidence, 0.7)

    def test_fields(self):
        a = mk(conf=0.4, basis='inferred', assistants=['claude'], first_seen='2025-01-01T00:00:00Z',
               last_seen='2025-02-01T00:00:00Z', evidence=[Evidence('s1', 'same'), Evidence('s1', 'a')])
        b = mk(conf=0.9, basis='remembered', assistants=['chatgpt'], sensitive='health',
               first_seen='2024-01-01T00:00:00Z', last_seen='2026-01-01T00:00:00Z', verdict='right',
               evidence=[Evidence('s1', 'same'), Evidence('s2', 'same')])
        b.statement = 'You live in Lisbon.'
        a.statement = 'Other.'
        m = merge.merge_claims([a, b])[0]
        self.assertEqual(m.assistants, ['chatgpt', 'claude'])
        self.assertEqual(m.basis, 'remembered')
        self.assertEqual((m.sensitive, m.verdict, m.statement), ('health', 'right', 'You live in Lisbon.'))
        self.assertEqual((m.first_seen, m.last_seen), ('2024-01-01T00:00:00Z', '2026-01-01T00:00:00Z'))
        self.assertEqual([(e.source, e.quote) for e in m.evidence], [('s1', 'same'), ('s1', 'a'), ('s2', 'same')])

    def test_basis_priority_and_evidence_cap(self):
        self.assertEqual(merge.merge_claims([mk(basis='inferred'), mk(basis='stated')])[0].basis, 'stated')
        many = [mk(evidence=[Evidence('s1', f'q{i}')]) for i in range(12)]
        self.assertEqual(len(merge.merge_claims(many)[0].evidence), 8)

    def test_key_case_insensitive(self):
        self.assertEqual(len(merge.merge_claims([mk('Lisbon'), mk('lisbon ')])), 1)

    def test_contradictions(self):
        old = mk('Denver', last_seen='2024-01-01T00:00:00Z')
        new = mk('Lisbon', last_seen='2025-01-01T00:00:00Z')
        likes = [mk('chess', 'likes', 'interests'), mk('go', 'likes', 'interests')]
        found = merge.find_contradictions([new, old] + likes)
        self.assertEqual(len(found), 1)
        self.assertEqual([c.object for c in found[0]['claims']], ['Denver', 'Lisbon'])


class GraphTests(unittest.TestCase):
    def test_shape(self):
        a = mk('Lisbon', conf=0.9)
        b = mk('Lisbon', 'visited', 'location', conf=0.5)
        c = mk('Rust', 'works_with', 'tech')
        d = mk('Cilantro', 'dislikes', 'interests', subject='Ana')
        g = graph.build_graph([a, b, c, d, mk('Ghost', 'fears', 'other', subject='Ana')])
        ids = {n['id']: n for n in g['nodes']}
        self.assertEqual(ids['you'], {'id': 'you', 'label': 'You', 'kind': 'self', 'claims': []})
        self.assertEqual(ids['n_lisbon']['kind'], 'place')
        self.assertEqual(ids['n_lisbon']['claims'], [a.id, b.id])
        self.assertEqual(ids['n_ana']['kind'], 'person')
        knows = [e for e in g['edges'] if e['label'] == 'knows']
        self.assertEqual(len(knows), 1)
        self.assertTrue(any(e['source'] == 'n_ana' and e['target'] == 'n_cilantro' for e in g['edges']))
        e = next(e for e in g['edges'] if e['claim'] == a.id)
        self.assertEqual((e['source'], e['target'], e['label'], e['weight']), ('you', 'n_lisbon', 'lives_in', 0.9))


def ch(obj, conf=0.5, because=(), sensitive=None, pred='is'):
    c = mk(obj, pred, 'other', conf=conf, sensitive=sensitive)
    c.because = list(because)
    return c


def link(c, *premises):
    c.because = sorted(p.id for p in premises)
    return c


class ChainTests(unittest.TestCase):
    def by_id(self, *cs):
        return {c.id: c for c in cs}

    def test_chain_basic_and_single(self):
        a, b, c = ch('a'), ch('b'), ch('c')
        link(b, a)
        link(c, b)
        m = self.by_id(a, b, c)
        self.assertEqual(chains.chain_for(m, c.id), [a.id, b.id, c.id])
        self.assertEqual(chains.chain_for(m, a.id), [a.id])

    def test_longest_wins_then_confidence_then_ids(self):
        r, x, y, z = ch('r', 0.5), ch('x', 0.5), ch('y', 0.9), ch('z', 0.5)
        link(x, r)
        link(z, x, y)  # r -> x -> z (len 3) beats y -> z (len 2)
        m = self.by_id(r, x, y, z)
        self.assertEqual(chains.chain_for(m, z.id), [r.id, x.id, z.id])
        # equal length: higher confidence sum wins
        p, q, t = ch('p', 0.2), ch('q', 0.8), ch('t', 0.5)
        link(t, p, q)
        self.assertEqual(chains.chain_for(self.by_id(p, q, t), t.id), [q.id, t.id])
        # equal length and sum: smaller root id wins
        p, q, t = ch('p2', 0.5), ch('q2', 0.5), ch('t2', 0.5)
        link(t, p, q)
        self.assertEqual(chains.chain_for(self.by_id(p, q, t), t.id), [min(p.id, q.id), t.id])
        # equal length and sum, same root: smaller second id wins
        r, m1, m2, t = ch('r3', 0.5), ch('m1', 0.5), ch('m2', 0.5), ch('t3', 0.5)
        link(m1, r)
        link(m2, r)
        link(t, m1, m2)
        self.assertEqual(chains.chain_for(self.by_id(r, m1, m2, t), t.id), [r.id, min(m1.id, m2.id), t.id])

    def test_max_six_and_cycles(self):
        cs = [ch(f'n{i}') for i in range(8)]
        for i in range(1, 8):
            link(cs[i], cs[i - 1])
        m = self.by_id(*cs)
        got = chains.chain_for(m, cs[7].id)
        self.assertEqual(got, [c.id for c in cs[2:]])
        a, b = ch('ca'), ch('cb')
        link(a, b)
        link(b, a)
        m = self.by_id(a, b)
        self.assertEqual(len(chains.chain_for(m, a.id)), 2)
        self.assertEqual(chains.reach([a, b], a.id), 1)
        self.assertEqual(chains.leaves([a, b]), [])

    def test_dangling_ignored(self):
        a = ch('lonely')
        a.because = ['c_missing']
        self.assertEqual(chains.chain_for(self.by_id(a), a.id), [a.id])

    def test_leaves_and_reach(self):
        a, b, c, d = ch('a'), ch('b'), ch('c'), ch('d')
        link(b, a)
        link(c, b)
        link(d, a)
        cl = [a, b, c, d]
        self.assertEqual(chains.leaves(cl), [c.id, d.id])
        self.assertEqual(chains.reach(cl, a.id), 3)
        self.assertEqual(chains.reach(cl, b.id), 1)
        self.assertEqual(chains.reach(cl, c.id), 0)

    def test_top_chains_order(self):
        a, b, c = ch('a', 0.5), ch('b', 0.5), ch('c', 0.5)
        link(b, a)
        link(c, b)                                   # leaf c, len 3
        x, y = ch('x', 0.9), ch('y', 0.4, sensitive='health')
        link(y, x)                                   # sensitive leaf, len 2
        p, q = ch('p', 0.9), ch('q', 0.7)
        link(q, p)                                   # len 2, conf 0.7
        lone = ch('lone')                            # no because: not a leaf
        got = chains.top_chains([a, b, c, x, y, p, q, lone])
        self.assertEqual(got, [[x.id, y.id], [a.id, b.id, c.id], [p.id, q.id]])
        self.assertEqual(len(chains.top_chains([a, b, c, x, y, p, q], k=1)), 1)

    def test_merge_union_and_dangling(self):
        a = ch('a')
        b1 = ch('b')
        link(b1, a)
        b2 = ch('b')
        b2.because = ['c_gone']
        c = ch('c')
        link(c, b1)
        m = merge.merge_claims([b1, b2, a, c])
        mb = next(x for x in m if x.object == 'b')
        self.assertEqual(mb.because, [a.id])
        b3 = ch('b')
        link(b3, c)
        m = merge.merge_claims([b1, b3, a, c])
        self.assertEqual(next(x for x in m if x.object == 'b').because, sorted([a.id, c.id]))

    def test_graph_inference_edges_and_kind(self):
        a, b = ch('night owl'), ch('poor sleep', 0.6)
        link(b, a)
        same = ch('night owl', pred='likes')
        same.because = [a.id]            # same node as premise: skipped
        g = graph.build_graph([a, b, same, mk('Ana', 'knows_x', 'relationships', subject='Ana')])
        inf = [e for e in g['edges'] if e['kind'] == 'inference']
        self.assertEqual(inf, [{'source': 'n_night_owl', 'target': 'n_poor_sleep', 'label': 'led_to',
                                'claim': b.id, 'weight': 0.6, 'kind': 'inference'}])
        self.assertTrue(all('kind' in e for e in g['edges']))
        self.assertEqual({e['kind'] for e in g['edges']} - {'inference'}, {'fact', 'knows'})


class ReportTests(unittest.TestCase):
    def make_web(self, tmp):
        web = Path(tmp)
        (web / 'index.html').write_text('<html><head><link rel="stylesheet" href="style.css"></head>'
                                        '<body><script src="app.js"></script></body></html>')
        (web / 'style.css').write_text('body{color:red}')
        (web / 'app.js').write_text('var x = 1;')
        return web

    def test_embedding_and_escaping(self):
        with tempfile.TemporaryDirectory() as tmp:
            web = self.make_web(tmp)
            c = mk('</script><b>x', 'is', 'other')
            html = report.render_html(Dossier(claims=[c], generated_at='now'), web)
        self.assertIn('<style>', html)
        self.assertIn('body{color:red}', html)
        self.assertNotIn('href="style.css"', html)
        self.assertNotIn('src="app.js"', html)
        self.assertIn('var x = 1;', html)
        self.assertEqual(html.count('</script>'), 2)  # data tag + app tag only
        self.assertIn('<\\/script>', html)
        start = html.index('id="dossier-data">') + len('id="dossier-data">')
        data = json.loads(html[start:html.index('</script>', start)])
        self.assertEqual(data['claims'][0]['object'], '</script><b>x')
        self.assertLess(start, html.index('var x'))


class LlmTests(unittest.TestCase):
    def test_quote_filter_and_memory_basis(self):
        c = conv(('user', 'I live in Lisbon and love chess.'), ('memory', 'User has a dog named Biscuit.'))
        good = {'category': 'location', 'predicate': 'lives_in', 'object': 'Lisbon', 'statement': 'You live in Lisbon.',
                'basis': 'stated', 'confidence': 0.9, 'sensitive': 'none', 'quote': 'I live in Lisbon'}
        bad = dict(good, object='Paris', quote='I live in Paris')
        mem = dict(good, category='relationships', predicate='has_dog', object='Biscuit', basis='stated',
                   quote='has a dog named Biscuit')
        calls = []
        claims, stats = llm.extract([c], 's1', FakeProvider({'claims': [good, bad, mem]}),
                                    lambda d, t: calls.append((d, t)))
        self.assertEqual({x.object for x in claims}, {'Lisbon', 'Biscuit'})
        self.assertEqual(stats['dropped'], 1)
        self.assertEqual(next(x for x in claims if x.object == 'Biscuit').basis, 'remembered')
        self.assertEqual(calls, [(1, 1)])

    def test_because_resolved_in_chunk(self):
        text = 'I stay up late. I am tired a lot.'
        reply = {'claims': [
            {'category': 'habits', 'predicate': 'sleeps', 'object': 'late', 'statement': 'You sleep late.',
             'quote': 'I stay up late.'},
            {'category': 'health', 'predicate': 'is', 'object': 'tired', 'statement': 'You are tired.',
             'quote': 'I am tired a lot.', 'because': [1, 7, 2]}]}
        c = conv(('user', text))
        got, _ = llm.extract([c], 's1', FakeProvider([reply]))
        self.assertEqual(got[1].because, [got[0].id])

    def test_failed_chunk_is_skipped(self):
        c = conv(('user', 'a' * 2500), ('user', 'b' * 2990), ('user', 'I live in Lisbon.'))
        self.assertEqual(len(llm.chunk_messages(c)), 3)
        ok = {'claims': [{'category': 'location', 'predicate': 'lives_in', 'object': 'Lisbon',
                          'statement': 'You live in Lisbon.', 'quote': 'I live in Lisbon'}]}
        claims, stats = llm.extract([c], 's1', FakeProvider([ProviderError('boom'), {'claims': []}, ok]))
        self.assertEqual((stats['failed'], stats['chunks'], len(claims)), (1, 3, 1))

    def test_truncated_output_is_salvaged(self):
        c = conv(('memory', 'You live in Lisbon.'), ('memory', 'You have a dog named Pixel.'))
        one = ('{"category":"location","predicate":"lives_in","object":"Lisbon","statement":"You live in Lisbon.",'
               '"quote":"You live in Lisbon."}')
        partial = '{"claims":[' + one + ',{"category":"relationships","predicate":"has_dog","object":"Pi'
        claims, stats = llm.extract([c], 's1', FakeProvider([ProviderTruncated('cut', partial)]))
        self.assertEqual([x.object for x in claims], ['Lisbon'])
        self.assertEqual((stats['truncated'], stats['failed']), (1, 0))

    def test_quote_spanning_sentences_and_chunk_size(self):
        c = conv(('memory', 'You live in Lisbon.'), ('memory', 'You have a dog named Pixel.'))
        reply = {'claims': [{'category': 'location', 'predicate': 'lives_in', 'object': 'Lisbon',
                             'statement': 'You live in Lisbon.', 'quote': 'You live in Lisbon. You have a dog'}]}
        claims, stats = llm.extract([c], 's1', FakeProvider(reply))
        self.assertEqual((len(claims), stats['dropped']), (1, 0))
        big = conv(*[('memory', 'You like thing number %d. ' % i + 'x' * 300) for i in range(10)])
        self.assertGreater(len(llm.chunk_messages(big)), 2)
        self.assertEqual(len(llm.chunk_messages(big, 100000, 100000)), 1)

    def test_failed_chunk_reports_first_error(self):
        c = conv(('user', 'I live in Lisbon.'))
        _, stats = llm.extract([c], 's1', FakeProvider([ProviderError('boom')]))
        self.assertEqual((stats['failed'], stats['first_error']), (1, 'boom'))

    def test_local_url_only(self):
        self.assertEqual(check_local_url('http://localhost:11434/'), 'http://localhost:11434')
        for bad in ('https://localhost', 'http://example.com', 'http://user:p@localhost'):
            with self.assertRaises(ValueError):
                check_local_url(bad)


@unittest.skipUnless(HAVE_IMPORTERS, 'aidossier.importers not available')
class EndToEndTests(unittest.TestCase):
    def test_build_demo(self):
        from aidossier.cli import build_dossier
        d = build_dossier([ROOT / 'examples' / 'demo'])
        self.assertGreater(len(d.claims), 30)
        self.assertEqual({s.assistant for s in d.sources}, {'chatgpt', 'claude', 'gemini'})
        keys = [claim_key(c) for c in d.claims]
        self.assertEqual(len(keys), len(set(keys)))
        lisbon = next(c for c in d.claims if c.predicate == 'lives_in' and c.object == 'Lisbon')
        self.assertEqual(lisbon.basis, 'remembered')
        self.assertEqual(lisbon.assistants, ['chatgpt', 'claude', 'gemini'])
        self.assertGreater(lisbon.confidence, 0.95)
        self.assertTrue(any(c.basis == 'inferred' for c in d.claims))
        self.assertTrue(any(c.sensitive for c in d.claims))
        lives = [c for c in merge.find_contradictions(d.claims) if c['predicate'] == 'lives_in']
        self.assertEqual([c.object for c in lives[0]['claims']], ['Denver', 'Lisbon'])
        self.assertIn('n_lisbon', {n['id'] for n in d.graph['nodes']})
        json.dumps(to_dict(d))
        by_id = {c.id: c for c in d.claims}
        for c in d.claims:
            self.assertTrue(all(b in by_id for b in c.because))
        long_chains = [x for x in chains.top_chains(d.claims, k=100) if len(x) >= 3]
        self.assertGreaterEqual(len(long_chains), 3)
        self.assertTrue(by_id[chains.top_chains(d.claims)[0][-1]].sensitive)
        self.assertTrue(any(e['kind'] == 'inference' for e in d.graph['edges']))


class UsageRoundTripTests(unittest.TestCase):
    def test_usage_survives_round_trip_and_report(self):
        from aidossier.schema import from_dict
        usage = {'format': 'aidossier-usage/1', 'year': 2026, 'archetype': {'id': 'confessor', 'label': 'The 2 a.m. Confessor'}}
        d = Dossier(generated_at='now', usage=usage)
        back = from_dict(json.loads(json.dumps(to_dict(d))))
        self.assertEqual(back.usage, usage)
        html = report.render_html(d)
        self.assertIn('aidossier-usage/1', html)

    def test_no_usage_keeps_output_unchanged(self):
        from aidossier.schema import from_dict
        d = Dossier(generated_at='now')
        self.assertNotIn('usage', to_dict(d))
        self.assertIsNone(from_dict(to_dict(d)).usage)


if __name__ == '__main__':
    unittest.main()


class ImpressionsTests(unittest.TestCase):
    def test_impressions_round_trip_and_keep_only_dicts(self):
        from aidossier.schema import from_dict
        imp = [{'assistant': 'chatgpt', 'clock': {'when': 'late night', 'confidence': 0.7}}]
        d = Dossier(generated_at='now', impressions=imp)
        out = to_dict(d)
        self.assertEqual(out['impressions'], imp)
        self.assertEqual(from_dict(json.loads(json.dumps(out))).impressions, imp)
        out['impressions'] = [imp[0], 'text', 3, None, ['x']]
        self.assertEqual(from_dict(out).impressions, imp)
        out['impressions'] = 'nope'
        self.assertEqual(from_dict(out).impressions, [])

    def test_no_impressions_keeps_output_unchanged(self):
        from aidossier.schema import from_dict
        d = Dossier(generated_at='now')
        self.assertEqual(d.impressions, [])
        self.assertNotIn('impressions', to_dict(d))
        self.assertEqual(from_dict(to_dict(d)).impressions, [])

    def test_prompt_habits_prints_the_habits_prompt(self):
        import contextlib
        import io
        from aidossier import cli
        text = (Path(cli.__file__).parent / 'habits-prompt.md').read_text(encoding='utf-8')
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            code = cli.main(['prompt', '--habits'])
        self.assertEqual(code, 0)
        self.assertEqual(buf.getvalue().strip(), text.strip())
        self.assertIn('aidossier-habits/1', buf.getvalue())
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            cli.main(['prompt'])
        self.assertNotIn('aidossier-habits', buf.getvalue())


class ServeTests(unittest.TestCase):
    def test_busy_port_falls_back_to_next(self):
        import functools, http.server, socket
        from aidossier import cli
        blocker = socket.socket()
        blocker.bind(('127.0.0.1', 0))
        blocker.listen(1)
        busy = blocker.getsockname()[1]
        try:
            handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory='.')
            server, port = cli._bind_server(handler, busy)
            server.server_close()
            self.assertNotEqual(port, busy)
            self.assertGreater(port, busy)
        finally:
            blocker.close()
