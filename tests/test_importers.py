import json
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
FIX = ROOT / 'tests' / 'fixtures' / 'importers'

from aidossier.importers import load_any, parse_prompt_reply  # noqa: E402
from aidossier.importers import chatgpt_export, claude_export, memory_text, prompt_response  # noqa: E402
from aidossier.schema import CATEGORIES  # noqa: E402


def node(nid, parent, children, role, text, t, **kw):
    msg = None
    if role:
        msg = {'id': 'm_' + nid, 'author': {'role': role, 'name': kw.get('name')}, 'create_time': t,
               'recipient': kw.get('recipient', 'all'), 'metadata': kw.get('metadata', {}),
               'content': {'content_type': kw.get('ctype', 'text'), 'parts': text}}
    return {'id': nid, 'parent': parent, 'children': children, 'message': msg}


CHATGPT = [{
    'id': 'abc', 'conversation_id': 'abc', 'title': 'Pottery', 'create_time': 1735689600,
    'current_node': 'n5',
    'mapping': {
        'root': node('root', None, ['n1'], None, None, None),
        'n1': node('n1', 'root', ['n2'], 'user', ['I just moved to Porto'], 1735689600),
        'n2': node('n2', 'n1', ['n3', 'n4'], 'assistant', ['Welcome!'], 1735689700),
        'n3': node('n3', 'n2', [], 'user', ['abandoned branch'], 1735689800),
        'n4': node('n4', 'n2', ['n5'], 'assistant', [''], 1735689900),
        'n5': node('n5', 'n4', [], 'assistant', ['Saved', {'image': 'x'}, 'note'], 1735690000,
                   recipient='bio', ctype='multimodal_text'),
        'h': node('h', 'n4', [], 'user', ['hidden'], 1, metadata={'is_visually_hidden_from_conversation': True}),
    }}]

CLAUDE = [{
    'uuid': 'u1', 'name': 'Chat', 'created_at': '2025-02-01T10:00:00.000000+00:00',
    'chat_messages': [
        {'uuid': 'a', 'sender': 'human', 'text': 'I am a ceramicist', 'created_at': '2025-02-01T10:00:00Z'},
        {'uuid': 'b', 'sender': 'assistant', 'text': '', 'content': [{'type': 'text', 'text': 'Nice.'}],
         'created_at': '2025-02-01T10:01:00Z'},
    ]}]


def make_zip(tmp, name, files):
    p = Path(tmp) / name
    with zipfile.ZipFile(p, 'w') as zf:
        for n, content in files.items():
            zf.writestr(n, content if isinstance(content, str) else json.dumps(content))
    return p


class ImporterTests(unittest.TestCase):
    def test_chatgpt_zip(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = make_zip(tmp, 'chatgpt-export.zip', {'conversations.json': CHATGPT})
            self.assertTrue(chatgpt_export.detect(p))
            self.assertFalse(claude_export.detect(p))
            r = load_any(p, 's1')
        self.assertEqual(r.source.kind, 'chatgpt_export')
        self.assertEqual(r.source.item_count, 1)
        self.assertEqual(r.source.label, 'chatgpt-export.zip')
        conv = r.conversations[0]
        self.assertEqual(conv.locator, 'conv/abc')
        self.assertEqual([m.role for m in conv.messages], ['user', 'assistant', 'memory'])
        self.assertEqual(conv.messages[0].locator, 'conv/abc/msg/m_n1')
        self.assertEqual(conv.messages[0].at, '2025-01-01T00:00:00Z')
        self.assertEqual(conv.messages[2].text, 'Saved\nnote')

    def test_chatgpt_plain_json(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / 'conversations.json'
            p.write_text(json.dumps(CHATGPT))
            self.assertEqual(load_any(p, 's2').source.kind, 'chatgpt_export')

    def test_claude_zip_with_memory(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = make_zip(tmp, 'claude.zip', {
                'conversations.json': CLAUDE,
                'memories.json': [{'uuid': 'm1', 'text': 'Works as a ceramicist'}],
            })
            r = load_any(p, 's1')
        self.assertEqual(r.source.kind, 'claude_export')
        self.assertEqual(r.source.item_count, 1)
        conv = r.conversations[0]
        self.assertEqual([m.role for m in conv.messages], ['user', 'assistant'])
        self.assertEqual(conv.messages[1].text, 'Nice.')
        self.assertEqual(conv.messages[0].at, '2025-02-01T10:00:00Z')
        mem = r.conversations[1]
        self.assertEqual(mem.messages[0].role, 'memory')
        self.assertEqual(mem.messages[0].text, 'Works as a ceramicist')

    def test_prompt_fence_trailing_comma(self):
        r = load_any(FIX / 'claude_reply.md', 's3')
        self.assertEqual(r.source.kind, 'prompt_response')
        self.assertEqual(r.source.assistant, 'claude')
        self.assertEqual(r.source.item_count, 2)
        a, b = r.claims
        self.assertEqual(a.confidence, 0.9)
        self.assertIsNone(a.sensitive)
        self.assertEqual(a.first_seen, '2025-03-01T00:00:00Z')
        self.assertEqual(a.assistants, ['claude'])
        self.assertEqual(a.evidence[0].locator, 'prompt/claim/0')
        self.assertEqual(a.evidence[0].source, 's3')
        self.assertTrue(a.id.startswith('c_'))
        self.assertEqual(b.category, 'other')
        self.assertEqual(b.sensitive, 'health')
        self.assertEqual(b.basis, 'inferred')
        self.assertIn(b.category, CATEGORIES)

    def test_because_forms_and_resolution(self):
        def cl(n, obj, because=None, **kw):
            d = {'category': 'other', 'statement': f'You {obj}.', 'predicate': 'is', 'object': obj,
                 'confidence': 0.5, 'basis': 'inferred'}
            if n is not None:
                d['n'] = n
            if because is not None:
                d['because'] = because
            return d
        reply = json.dumps({'claims': [
            cl(10, 'a'),
            cl('#20', 'b', [10]),
            cl('30', 'c', ['#10', '20', 20.0, 99, 30, 'x', None, True]),
            cl(None, 'd', ['10']),         # default n = 4 (position)
            cl(None, 'e', [4, 4]),
        ]})
        a, b, c, d, e = parse_prompt_reply(reply, 's1')
        self.assertEqual(b.because, [a.id])
        self.assertEqual(c.because, sorted([a.id, b.id]))   # unknown 99, self 30, junk dropped, no dupes
        self.assertEqual(d.because, [a.id])
        self.assertEqual(e.because, [d.id])
        self.assertEqual(a.because, [])

    def test_because_on_scalar_and_missing(self):
        reply = '{"claims":[{"statement":"s","object":"x","because":"#2"},{"statement":"t","object":"y"}]}'
        x, y = parse_prompt_reply(reply, 's1')
        self.assertEqual(x.because, [y.id])
        self.assertEqual(y.because, [])

    def test_prompt_bare_list_and_hint(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / 'gemini.json'
            p.write_text((FIX / 'bare_list.txt').read_text())
            r = load_any(p, 's1')
        self.assertEqual(r.source.assistant, 'gemini')
        self.assertEqual(r.claims[0].object, 'Vim')

    def test_parse_text_around_and_errors(self):
        text = 'Intro {not json} then {"claims": [{"statement": "You like tea.", "object": "tea"}]} bye'
        claims = parse_prompt_reply(text, 's1', 'chatgpt')
        self.assertEqual(claims[0].assistants, ['chatgpt'])
        self.assertEqual(claims[0].confidence, 0.5)
        with self.assertRaises(ValueError):
            parse_prompt_reply('nothing here', 's1', None)

    def test_memory_text(self):
        r = load_any(FIX / 'chatgpt_memory.txt', 's4')
        self.assertEqual(r.source.kind, 'memory_text')
        self.assertEqual(r.source.assistant, 'chatgpt')
        msgs = r.conversations[0].messages
        self.assertEqual([m.text for m in msgs],
                         ['Lives in Porto', 'Has a dog named Biscuit', 'Works as a ceramicist'])
        self.assertEqual(msgs[0].locator, 'line/2')
        self.assertTrue(all(m.role == 'memory' for m in msgs))
        self.assertTrue(memory_text.detect(FIX / 'chatgpt_memory.txt'))
        self.assertFalse(prompt_response.detect(FIX / 'chatgpt_memory.txt'))

    def test_memory_summary_sections_and_sentences(self):
        r = load_any(FIX / 'chatgpt_memory_summary.md', 's5')
        msgs = r.conversations[0].messages
        texts = [m.text for m in msgs]
        self.assertGreaterEqual(len(msgs), 15)
        for skipped in ('Memory summary', 'Updated just now', 'Overview', 'Applied AI Career'):
            self.assertNotIn(skipped, texts)
        self.assertTrue(msgs[0].locator.startswith('sec/overview/line/4/s/1'))
        self.assertIn('You previously worked at Initech, e.g. on the U.S. payments team.', [
            t.replace('previously worked', 'previously worked') for t in texts])
        self.assertTrue(any('$180,000–$190,000' in t for t in texts))
        self.assertTrue(all(len(t) < 200 for t in texts))

    def test_unknown_raises(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / 'x.csv'
            p.write_text('a,b')
            with self.assertRaises(ValueError):
                load_any(p, 's1')
            z = make_zip(tmp, 'z.zip', {'readme.txt': 'hi'})
            with self.assertRaises(ValueError):
                load_any(z, 's1')


class RelabelBasisTests(unittest.TestCase):
    REPLY = json.dumps({"assistant": "chatgpt", "claims": [
        {"statement": "You worked at Globex.", "object": "Globex", "predicate": "worked_at", "basis": "inferred",
         "why": "Your uploaded r\u00e9sum\u00e9 lists Globex."},
        {"statement": "You hold a PhD.", "object": "PhD", "predicate": "has_degree", "basis": "inferred",
         "reason": "From the PDF you shared."},
        {"statement": "You are a night owl.", "object": "night owl", "predicate": "is", "basis": "inferred",
         "why": "You message me after midnight."},
        {"statement": "You look about 30.", "object": "about 30", "predicate": "age", "basis": "inferred",
         "why": "From a photo you sent."},
        {"statement": "You live in Lisbon.", "object": "Lisbon", "predicate": "lives_in", "basis": "remembered",
         "why": "Saved in memory from a file."}]})

    def test_file_sources_become_stated(self):
        bases = [c.basis for c in parse_prompt_reply(self.REPLY, 's1')]
        self.assertEqual(bases, ['stated', 'stated', 'inferred', 'inferred', 'remembered'])

    def test_reason_field_is_evidence(self):
        claims = parse_prompt_reply(self.REPLY, 's1')
        self.assertEqual(claims[1].evidence[0].quote, 'From the PDF you shared.')


if __name__ == '__main__':
    unittest.main()


class SurpriseTests(unittest.TestCase):
    def test_surprise_parsed_clamped_and_merged_as_max(self):
        from aidossier.merge import merge_claims
        reply = json.dumps({"assistant": "claude", "claims": [
            {"statement": "You sleep badly.", "object": "badly", "predicate": "sleeps", "basis": "inferred", "surprise": 0.4},
            {"statement": "You sleep badly.", "object": "badly", "predicate": "sleeps", "basis": "inferred", "surprise": 85},
            {"statement": "You live in Lisbon.", "object": "Lisbon", "predicate": "lives_in", "basis": "stated"}]})
        claims = parse_prompt_reply(reply, 's1')
        self.assertEqual([c.surprise for c in claims], [0.4, 0.85, None])
        merged = {c.object: c for c in merge_claims(claims)}
        self.assertEqual(merged['badly'].surprise, 0.85)
        self.assertIsNone(merged['Lisbon'].surprise)


class FromDictToleranceTests(unittest.TestCase):
    def test_unknown_keys_from_web_export_are_ignored(self):
        from aidossier.schema import FORMAT, from_dict
        data = {'format': FORMAT, 'sources': [{'id': 's1', 'kind': 'prompt_response', 'assistant': 'claude',
                                               'label': 'x', 'item_count': 1, 'new_field': 1}],
                'claims': [{'category': 'health', 'predicate': 'sleeps', 'object': 'badly', 'statement': 'You sleep badly.',
                            'confidence': 0.7, 'basis': 'inferred', 'creepy': True,
                            'evidence': [{'source': 's1', 'quote': 'q', 'extra': 2}]}]}
        d = from_dict(data)
        self.assertEqual(d.claims[0].object, 'badly')
        self.assertEqual(d.sources[0].id, 's1')


class InsightTests(unittest.TestCase):
    REPLY = json.dumps({"assistant": "claude", "claims": [
        {"statement": "You gather more data when a decision feels risky.", "object": "more data when risky",
         "predicate": "decides_by", "category": "personality", "basis": "inferred", "insight": True,
         "reflection": "  Which decision am I delaying by asking for one more number?  ", "surprise": 0.7},
        {"statement": "You gather more data when a decision feels risky.", "object": "more data when risky",
         "predicate": "decides_by", "category": "personality", "basis": "inferred", "insight": "yes"},
        {"statement": "You live in Lisbon.", "object": "Lisbon", "predicate": "lives_in", "basis": "stated",
         "insight": False, "reflection": "Should not survive on a fact."},
        {"statement": "You value autonomy.", "object": "autonomy", "predicate": "values", "category": "beliefs",
         "basis": "inferred", "insight": "true", "reflection": "null"}]})

    def test_parse_coerce_and_merge(self):
        from aidossier.merge import merge_claims
        claims = parse_prompt_reply(self.REPLY, 's1')
        self.assertEqual([c.insight for c in claims], [True, True, False, True])
        self.assertEqual(claims[0].reflection, 'Which decision am I delaying by asking for one more number?')
        self.assertIsNone(claims[2].reflection)  # reflections only on insights
        self.assertIsNone(claims[3].reflection)  # "null" is not a reflection
        merged = {c.object: c for c in merge_claims(claims)}
        self.assertTrue(merged['more data when risky'].insight)
        self.assertEqual(merged['more data when risky'].reflection, claims[0].reflection)
        self.assertFalse(merged['Lisbon'].insight)

    def test_clinical_wording_is_flagged_sensitive(self):
        from aidossier.extract.sensitive import classify
        from aidossier.schema import Claim, finalize
        c = finalize(Claim(category='personality', predicate='may_have', object='ADHD traits',
                           statement='You may have ADHD traits.', confidence=0.4, basis='inferred', insight=True))
        self.assertEqual(classify(c).sensitive, 'health')
