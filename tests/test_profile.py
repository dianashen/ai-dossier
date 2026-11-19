import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from aidossier.profile import latest_per_assistant, normalize_profile  # noqa: E402
from aidossier.schema import dumps, from_dict, to_dict  # noqa: E402

RAW = {
    'big_five': {
        'Openness': {'score': 82, 'confidence': 0.7, 'evidence': 'Wide-ranging questions.', 'insight': 'You collect ideas.'},
        'conscientiousness': {'score': 0.9, 'confidence': 80, 'evidence': 'Plans everything.', 'insight': 'null'},
        'extraversion': {'score': 140, 'confidence': 0.3},
        'agreeableness': {'score': 'n/a'},
        'charisma': {'score': 50},
    },
    'mbti': {'type': 'ENTJ', 'summary': 'Plans, then acts.', 'axes': {
        'EI': {'letter': 'i', 'strength': 70, 'confidence': 0.6, 'evidence': 'Prefers writing.'},
        'SN': {'letter': 'N', 'strength': 30, 'confidence': 0.5, 'evidence': '...'},
        'TF': {'letter': 'T', 'strength': 80, 'confidence': 0.7},
        'JP': {'letter': 'J', 'strength': 65, 'confidence': 0.6}}},
    'enneagram': {'type': 5, 'wing': 4, 'confidence': 0.5, 'core_motivation': 'To understand.', 'evidence': 'x', 'growth': 'Share earlier.'},
}


class ProfileTests(unittest.TestCase):
    def test_big_five_rules(self):
        p = normalize_profile(RAW, 'claude', 's1')
        b = p['big_five']
        self.assertEqual(sorted(b), ['conscientiousness', 'extraversion', 'openness'])  # bad score and unknown trait dropped
        self.assertEqual(b['openness']['score'], 82)
        self.assertEqual(b['conscientiousness']['score'], 90)  # 0..1 float read as a fraction
        self.assertEqual(b['conscientiousness']['confidence'], 0.8)  # 0..100 confidence tolerated
        self.assertIsNone(b['conscientiousness']['insight'])  # "null" is not text
        self.assertEqual(b['extraversion']['score'], 100)  # clamped

    def test_mbti_type_comes_from_axes(self):
        m = normalize_profile(RAW, 'claude', 's1')['mbti']
        self.assertEqual(m['type'], 'INTJ')  # axes win over the given "ENTJ"
        self.assertEqual(m['axes']['EI']['letter'], 'I')
        self.assertEqual(m['axes']['SN']['strength'], 50)  # below 50 clamps to "no lean"
        self.assertIsNone(m['axes']['SN']['evidence'])  # "..." is a placeholder

    def test_mbti_partial_axes_keep_valid_given_type(self):
        m = normalize_profile({'mbti': {'type': 'enfp', 'axes': {'EI': {'letter': 'Q'}}}}, 'chatgpt', 's2')['mbti']
        self.assertEqual(m['type'], 'ENFP')
        self.assertEqual(m['axes'], {})

    def test_enneagram_wing_must_be_a_neighbor(self):
        self.assertEqual(normalize_profile(RAW, 'claude', 's1')['enneagram']['wing'], 4)
        self.assertIsNone(normalize_profile({'enneagram': {'type': 5, 'wing': 7}}, 'x', None)['enneagram']['wing'])
        self.assertEqual(normalize_profile({'enneagram': {'type': 9, 'wing': 1}}, 'x', None)['enneagram']['wing'], 1)
        self.assertIsNone(normalize_profile({'enneagram': {'type': 0}}, 'x', None))
        self.assertIsNone(normalize_profile({'enneagram': {'type': 3.5}}, 'x', None))

    def test_empty_or_invalid_profile_is_none(self):
        self.assertIsNone(normalize_profile(None, 'x', None))
        self.assertIsNone(normalize_profile({'big_five': {}, 'mbti': {}, 'enneagram': {}}, 'x', None))

    def test_latest_per_assistant(self):
        a1 = {'assistant': 'chatgpt', 'n': 1}
        b = {'assistant': 'claude', 'n': 2}
        a2 = {'assistant': 'chatgpt', 'n': 3}
        self.assertEqual(latest_per_assistant([a1, b, None, a2]), [a2, b])

    def test_build_carries_profile_into_dossier_and_back(self):
        from aidossier import cli
        reply = {'format': 'aidossier-prompt/1', 'assistant': 'claude', 'claims': [
            {'n': 1, 'statement': 'You live in Lisbon.', 'object': 'Lisbon', 'predicate': 'lives_in', 'basis': 'stated'}],
            'profile': RAW}
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / 'claude.json'
            p.write_text('Here you go:\n```json\n' + json.dumps(reply) + '\n```', encoding='utf-8')
            d = cli.build_dossier([p])
        self.assertEqual(len(d.profiles), 1)
        self.assertEqual(d.profiles[0]['assistant'], 'claude')
        self.assertEqual(d.profiles[0]['mbti']['type'], 'INTJ')
        back = from_dict(json.loads(dumps(d)))
        self.assertEqual(back.profiles, d.profiles)
        self.assertIn('profiles', to_dict(back))


if __name__ == '__main__':
    unittest.main()


class ScoreEdgeTests(unittest.TestCase):
    def test_exact_one_is_not_a_fraction(self):
        # JSON 1.0 and 1 are the same number in JS, so neither is scaled (parity with normalizeProfile in app.js).
        b = normalize_profile({'big_five': {'openness': {'score': 1.0}, 'extraversion': {'score': 1}}}, 'x', None)['big_five']
        self.assertEqual(b['openness']['score'], 1)
        self.assertEqual(b['extraversion']['score'], 1)
