"""Cloud extractor tests. No network and no real SDK: fake `anthropic` and `openai` modules."""
import contextlib
import io
import json
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest import mock

from aidossier import cli
from aidossier.extract import cloud, llm
from aidossier.extract.provider import ProviderError, ProviderTruncated, ProviderUnavailable
from aidossier.extract.sensitive import classify
from aidossier.schema import Claim, finalize

ROOT = Path(__file__).resolve().parent.parent
QUOTE = 'I live in Lisbon and work as a nurse.'
GOOD = json.dumps({'claims': [{
    'category': 'location', 'predicate': 'lives_in', 'object': 'Lisbon', 'statement': 'You live in Lisbon.',
    'subject': 'you', 'basis': 'stated', 'confidence': 0.9, 'sensitive': None, 'quote': QUOTE,
    'n': None, 'because': []}]})


def make_sdk(kind, responder):
    """Return a fake SDK module. `responder(kwargs)` returns a response or raises."""
    mod = types.ModuleType(kind)
    for name in ('APIError', 'APIStatusError', 'AuthenticationError', 'PermissionDeniedError', 'NotFoundError',
                 'RateLimitError', 'APIConnectionError'):
        setattr(mod, name, type(name, (Exception,), {}))
    mod.APIStatusError.__bases__ = (mod.APIError,)
    for name in ('AuthenticationError', 'PermissionDeniedError', 'NotFoundError', 'RateLimitError'):
        getattr(mod, name).__bases__ = (mod.APIStatusError,)
    mod.APIConnectionError.__bases__ = (mod.APIError,)
    mod.calls = []

    def create(**kwargs):
        mod.calls.append(kwargs)
        return responder(kwargs)

    class Client:
        def __init__(self):
            self.base_url = 'https://' + ('api.anthropic.com' if kind == 'anthropic' else 'api.openai.com') + '/v1/'
            if kind == 'anthropic':
                self.beta = types.SimpleNamespace(messages=types.SimpleNamespace(create=create))
            else:
                self.chat = types.SimpleNamespace(completions=types.SimpleNamespace(create=create))

    setattr(mod, 'Anthropic' if kind == 'anthropic' else 'OpenAI', Client)
    return mod


def a_response(text=GOOD, stop='end_turn'):
    return types.SimpleNamespace(stop_reason=stop, content=[
        types.SimpleNamespace(type='thinking', text='x'), types.SimpleNamespace(type='text', text=text)])


def o_response(text=GOOD, finish='stop'):
    return types.SimpleNamespace(choices=[types.SimpleNamespace(
        finish_reason=finish, message=types.SimpleNamespace(content=text))])


@contextlib.contextmanager
def sdk(kind, responder):
    mod = make_sdk(kind, responder)
    with mock.patch.dict(sys.modules, {kind: mod}):
        yield mod


def walk_objects(node):
    if isinstance(node, dict):
        if node.get('type') == 'object' or 'properties' in node:
            yield node
        for v in node.values():
            yield from walk_objects(v)
    elif isinstance(node, list):
        for v in node:
            yield from walk_objects(v)


class SchemaTests(unittest.TestCase):
    def test_strict_everywhere(self):
        nodes = list(walk_objects(llm.SCHEMA))
        self.assertGreaterEqual(len(nodes), 2)
        for node in nodes:
            self.assertIs(node['additionalProperties'], False)
            self.assertEqual(sorted(node['required']), sorted(node['properties']))

    def test_null_fields_parse(self):
        from aidossier.schema import Conversation, Message
        conv = Conversation('claude', 't', 'conv/x', [Message('user', QUOTE, 'conv/x/msg/0')])
        found, dropped = llm._parse(json.loads(GOOD), conv.messages, conv, 's1')
        self.assertEqual((len(found), dropped), (1, 0))
        self.assertIsNone(found[0].sensitive)


class AnthropicTests(unittest.TestCase):
    def test_exact_call_and_parse(self):
        with sdk('anthropic', lambda kw: a_response()) as mod:
            p = cloud.AnthropicProvider('claude-opus-5-5')
            data = p.generate('SYS', 'USER', llm.SCHEMA)
        self.assertEqual(data['claims'][0]['object'], 'Lisbon')
        self.assertEqual(mod.calls, [dict(
            model='claude-opus-5-5', max_tokens=16000, betas=['server-side-fallback-2026-07-01'],
            fallbacks='default',
            output_config={'effort': 'low', 'format': {'type': 'json_schema', 'schema': llm.SCHEMA}},
            system='SYS', messages=[{'role': 'user', 'content': 'USER'}])])
        self.assertNotIn('thinking', mod.calls[0])
        self.assertNotIn('temperature', mod.calls[0])
        self.assertEqual(p.identity, 'anthropic:claude-opus-5-5')
        self.assertEqual(p.host, 'api.anthropic.com')

    def test_refusal_and_truncation(self):
        with sdk('anthropic', lambda kw: a_response('', 'refusal')):
            with self.assertRaises(ProviderError) as cm:
                cloud.AnthropicProvider().generate('s', 'u', {})
            self.assertNotIsInstance(cm.exception, (ProviderTruncated, ProviderUnavailable))
        with sdk('anthropic', lambda kw: a_response(GOOD[:-20], 'max_tokens')):
            with self.assertRaises(ProviderTruncated) as cm:
                cloud.AnthropicProvider().generate('s', 'u', {})
            self.assertEqual(cm.exception.text, GOOD[:-20])

    def test_error_mapping(self):
        for name, expect in (('AuthenticationError', ProviderUnavailable), ('PermissionDeniedError', ProviderUnavailable),
                             ('NotFoundError', ProviderUnavailable), ('APIConnectionError', ProviderUnavailable),
                             ('RateLimitError', ProviderError), ('APIStatusError', ProviderError)):
            holder = {}

            def respond(kw, holder=holder, name=name):
                raise getattr(holder['mod'], name)('secret-key-sk-123')
            with sdk('anthropic', respond) as mod:
                holder['mod'] = mod
                with self.assertRaises(ProviderError) as cm:
                    cloud.AnthropicProvider().generate('s', 'u', {})
            self.assertIs(type(cm.exception), expect, name)
            self.assertNotIn('sk-123', str(cm.exception))

    def test_missing_sdk(self):
        with mock.patch.dict(sys.modules, {'anthropic': None}):
            with self.assertRaises(ProviderUnavailable) as cm:
                cloud.AnthropicProvider()
        self.assertIn('pip install "ai-dossier[anthropic]"', str(cm.exception))
        with mock.patch.dict(sys.modules, {'openai': None}):
            with self.assertRaises(ProviderUnavailable) as cm:
                cloud.OpenAIProvider('m')
        self.assertIn('pip install "ai-dossier[openai]"', str(cm.exception))

    def test_auth_error_stops_run(self):
        holder = {}

        def respond(kw):
            raise holder['mod'].AuthenticationError('no')
        with sdk('anthropic', respond) as mod:
            holder['mod'] = mod
            p = cloud.AnthropicProvider()
            from aidossier.schema import Conversation, Message
            convs = [Conversation('claude', 't', f'conv/{i}', [Message('user', QUOTE, f'conv/{i}/0')])
                     for i in range(3)]
            with self.assertRaises(ProviderUnavailable):
                llm.extract(convs, 's1', p)
            self.assertEqual(len(mod.calls), 1)

    def test_truncated_salvage(self):
        from aidossier.schema import Conversation, Message
        conv = Conversation('claude', 't', 'conv/x', [Message('user', QUOTE, 'conv/x/0')])
        cut = GOOD[:GOOD.rindex(']')] + ',{"category":"loc'
        with sdk('anthropic', lambda kw: a_response(cut, 'max_tokens')):
            claims, stats = llm.extract([conv], 's1', cloud.AnthropicProvider())
        self.assertEqual((len(claims), stats['truncated']), (1, 1))


class OpenAITests(unittest.TestCase):
    def test_call_and_length(self):
        with sdk('openai', lambda kw: o_response()) as mod:
            p = cloud.OpenAIProvider('gpt-x')
            self.assertEqual(p.generate('SYS', 'USER', llm.SCHEMA)['claims'][0]['object'], 'Lisbon')
        self.assertEqual(mod.calls, [dict(
            model='gpt-x', messages=[{'role': 'system', 'content': 'SYS'}, {'role': 'user', 'content': 'USER'}],
            response_format={'type': 'json_object'})])
        self.assertEqual(p.host, 'api.openai.com')
        with sdk('openai', lambda kw: o_response('{"claims":[', 'length')):
            with self.assertRaises(ProviderTruncated) as cm:
                cloud.OpenAIProvider('gpt-x').generate('s', 'u', {})
            self.assertEqual(cm.exception.text, '{"claims":[')

    def test_error_mapping(self):
        holder = {}
        for name, expect in (('AuthenticationError', ProviderUnavailable), ('APIConnectionError', ProviderUnavailable),
                             ('RateLimitError', ProviderError)):
            def respond(kw, name=name):
                raise getattr(holder['mod'], name)('x')
            with sdk('openai', respond) as mod:
                holder['mod'] = mod
                with self.assertRaises(ProviderError) as cm:
                    cloud.OpenAIProvider('m').generate('s', 'u', {})
            self.assertIs(type(cm.exception), expect)


class CliTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        d = Path(self.tmp.name)
        (d / 'chatgpt-memory.txt').write_text(QUOTE + '\n', encoding='utf-8')
        (d / 'claude-memory.txt').write_text(QUOTE + '\n', encoding='utf-8')
        self.reply = ROOT / 'examples' / 'demo' / 'claude.json'
        self.gpt, self.claude = d / 'chatgpt-memory.txt', d / 'claude-memory.txt'
        self.out = d / 'out.json'

    def run_cli(self, *argv, tty=False, answer='y'):
        out, err = io.StringIO(), io.StringIO()
        with mock.patch('sys.stdin.isatty', return_value=tty), mock.patch('builtins.input', return_value=answer), \
                contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = cli.main(['build', *map(str, argv), '-o', str(self.out)])
        return code, out.getvalue(), err.getvalue()

    def sources(self):
        return {s['label']: s for s in json.loads(self.out.read_text())['sources']}

    def test_same_provider_rule_and_yes(self):
        with sdk('anthropic', lambda kw: a_response()) as mod:
            code, _, err = self.run_cli(self.claude, self.gpt, self.reply, '--provider', 'anthropic', '--yes')
        self.assertEqual(code, 0, err)
        self.assertEqual(len(mod.calls), 1)
        self.assertIn(QUOTE, mod.calls[0]['messages'][0]['content'])
        self.assertIn('Not sent: chatgpt-memory.txt (chatgpt) — same-provider rule. '
                      'Add --allow-cross-provider to send it anyway.', err)
        self.assertNotIn('claude.json', err.split('Will send:')[1].split('Not sent')[0])
        self.assertIn('api.anthropic.com', err)
        ex = {k: v['extractor'] for k, v in self.sources().items()}
        self.assertEqual(ex['claude-memory.txt'], 'heuristic+anthropic:claude-opus-5-5')
        self.assertEqual(ex['chatgpt-memory.txt'], 'heuristic')
        self.assertIsNone(ex['claude.json'])

    def test_openai_needs_model_and_skips_claude(self):
        code, _, err = self.run_cli(self.claude, '--provider', 'openai', '--yes')
        self.assertEqual(code, 2)
        self.assertIn('Pass --model with a model your OpenAI account can use', err)
        with sdk('openai', lambda kw: o_response()) as mod:
            code, _, err = self.run_cli(self.claude, self.gpt, '--provider', 'openai', '--model', 'gpt-x', '--yes')
        self.assertEqual(code, 0, err)
        self.assertEqual(len(mod.calls), 1)
        self.assertIn('Not sent: claude-memory.txt (claude)', err)
        self.assertEqual(self.sources()['chatgpt-memory.txt']['extractor'], 'heuristic+openai:gpt-x')

    def test_allow_cross_provider(self):
        with sdk('openai', lambda kw: o_response()) as mod:
            code, _, err = self.run_cli(self.claude, self.gpt, '--provider', 'openai', '--model', 'm',
                                        '--allow-cross-provider', '--yes')
        self.assertEqual((code, len(mod.calls)), (0, 2))
        self.assertNotIn('Not sent', err)

    def test_no_tty_without_yes_sends_nothing(self):
        with sdk('anthropic', lambda kw: a_response()) as mod:
            code, _, err = self.run_cli(self.claude, '--provider', 'anthropic', tty=False)
        self.assertEqual((code, len(mod.calls)), (2, 0))
        self.assertFalse(self.out.exists())

    def test_prompt_answers(self):
        with sdk('anthropic', lambda kw: a_response()) as mod:
            code, _, err = self.run_cli(self.claude, '--provider', 'anthropic', tty=True, answer='n')
            self.assertEqual(len(mod.calls), 0)
            self.assertNotEqual(code, 0)
            code, _, err = self.run_cli(self.claude, '--provider', 'anthropic', tty=True, answer='y')
            self.assertEqual((code, len(mod.calls)), (0, 1))

    def test_missing_sdk_exits_2(self):
        with mock.patch.dict(sys.modules, {'anthropic': None}):
            code, _, err = self.run_cli(self.claude, '--provider', 'anthropic', '--yes')
        self.assertEqual(code, 2)
        self.assertIn('pip install "ai-dossier[anthropic]"', err)

    def test_auth_error_exits_2(self):
        holder = {}

        def respond(kw):
            raise holder['mod'].AuthenticationError('no')
        with sdk('anthropic', respond) as mod:
            holder['mod'] = mod
            code, _, err = self.run_cli(self.claude, '--provider', 'anthropic', '--yes')
        self.assertEqual(code, 2)

    def test_union_keeps_heuristic_claims(self):
        model_only = json.dumps({'claims': [{
            'category': 'interests', 'predicate': 'likes', 'object': 'hiking', 'statement': 'You like hiking.',
            'subject': 'you', 'basis': 'inferred', 'confidence': 0.5, 'sensitive': None,
            'quote': 'I live in Lisbon', 'n': None, 'because': []}]})
        with sdk('anthropic', lambda kw: a_response(model_only)):
            code, _, err = self.run_cli(self.claude, '--provider', 'anthropic', '--yes')
        self.assertEqual(code, 0, err)
        objs = {(c['predicate'], c['object']) for c in json.loads(self.out.read_text())['claims']}
        self.assertIn(('likes', 'hiking'), objs)
        self.assertTrue(any(o == 'Lisbon' for _, o in objs), objs)  # heuristic claim kept

    def test_local_model_union_and_extractor(self):
        from aidossier.extract.provider import FakeProvider
        d = cli.build_dossier([self.claude, self.reply], provider=FakeProvider({'claims': []}), warn=lambda m: None)
        by = {s.label: s.extractor for s in d.sources}
        self.assertEqual(by['claude-memory.txt'], 'heuristic+local:fake-model')
        self.assertTrue(any(c.object == 'Lisbon' for c in d.claims))
        d = cli.build_dossier([self.claude])
        self.assertEqual(d.sources[0].extractor, 'heuristic')

    def test_cloud_chunk_size(self):
        big = Path(self.tmp.name) / 'claude-big.txt'
        big.write_text('\n'.join(f'I enjoy topic number {i} very much indeed.' for i in range(600)), encoding='utf-8')
        with sdk('anthropic', lambda kw: a_response('{"claims":[]}')) as mod:
            code, _, err = self.run_cli(big, '--provider', 'anthropic', '--yes')
        self.assertEqual(code, 0, err)
        self.assertTrue(all(len(c['messages'][0]['content']) <= 12_000 for c in mod.calls))
        self.assertGreaterEqual(len(mod.calls), 1)


class LegalLexiconTests(unittest.TestCase):
    def test_legal_flags(self):
        for text in ('You are a permanent resident.', 'You hold a green card.', 'You applied for asylum.',
                     'You were deported once.', 'You have a lawsuit.', 'You wait for naturalization.'):
            c = classify(finalize(Claim('other', 'is', 'x', text, 0.5, 'stated')))
            self.assertEqual(c.sensitive, 'legal', text)


if __name__ == '__main__':
    unittest.main()


class ConsentRequiredTests(unittest.TestCase):
    def test_cloud_without_confirm_sends_nothing(self):
        import tempfile, json as _json
        from aidossier import cli
        calls = []

        class Fake:
            identity = 'anthropic:test'
            model = 'test'
            def generate(self, *a, **k):
                calls.append(a)
                return {'claims': []}

        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / 'claude-memory.txt'
            p.write_text('User lives in Lisbon.\n', encoding='utf-8')
            with self.assertRaises(cli.ConsentDeclined):
                cli.build_dossier([p], provider=Fake())
        self.assertEqual(calls, [])


class AssistantNameTests(unittest.TestCase):
    CASES = {'gpt-memory.md': 'chatgpt', 'GPT5 reply.json': 'chatgpt', 'openai_export.zip': 'chatgpt',
             'chatgpt.json': 'chatgpt', 'claude-memory.txt': 'claude', 'anthropic.json': 'claude',
             'gemini.json': 'gemini', 'egypt-trip.md': None, 'notes.txt': None}

    def test_names(self):
        from aidossier.schema import assistant_from_name
        for name, want in self.CASES.items():
            self.assertEqual(assistant_from_name(name), want, name)

    def test_memory_file_named_gpt_is_chatgpt(self):
        import tempfile
        from aidossier.importers import load_any
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / 'gpt-memory.md'
            p.write_text('User lives in Lisbon.\n', encoding='utf-8')
            self.assertEqual(load_any(p, 's1').source.assistant, 'chatgpt')


class AllChunksFailTests(unittest.TestCase):
    def test_all_failed_raises_and_names_first_error(self):
        import tempfile
        from aidossier import cli
        from aidossier.extract.provider import ProviderError

        class Broken:
            identity = 'anthropic:test'
            model = 'test'
            def generate(self, *a, **k):
                raise ProviderError('HTTP 400: bad field')

        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / 'claude-memory.txt'
            p.write_text('User lives in Lisbon.\nUser has a dog named Pixel.\n', encoding='utf-8')
            with self.assertRaises(ProviderError) as ctx:
                cli.build_dossier([p], provider=Broken(), confirm=lambda plan: True)
        self.assertIn('HTTP 400: bad field', str(ctx.exception))
