"""Opt-in cloud providers. The SDKs are optional extras, imported only when a provider is built.
The user's API key comes from the environment (the SDK reads it). It is never stored, logged, or printed."""
from __future__ import annotations

import json
from urllib.parse import urlparse

from .provider import ProviderError, ProviderTruncated, ProviderUnavailable

ANTHROPIC_DEFAULT_MODEL = 'claude-opus-5-5'
ANTHROPIC_BETAS = ['server-side-fallback-2026-07-01']
ANTHROPIC_MAX_TOKENS = 16000
ANTHROPIC_HOST = 'api.anthropic.com'
OPENAI_HOST = 'api.openai.com'
INSTALL = {'anthropic': 'pip install "ai-dossier[anthropic]"', 'openai': 'pip install "ai-dossier[openai]"'}
# Which export source each cloud provider may read without --allow-cross-provider.
OWN_ASSISTANT = {'openai': 'chatgpt', 'anthropic': 'claude'}


def _import(name: str):
    try:
        return __import__(name)
    except ImportError:
        raise ProviderUnavailable(
            f'The {name} package is not installed. Run: {INSTALL[name]}') from None


def _host(client, default: str) -> str:
    base = getattr(client, 'base_url', None)
    try:
        return urlparse(str(base)).hostname or default if base else default
    except ValueError:
        return default


def _classify(sdk, error: Exception, who: str) -> ProviderError:
    """Map an SDK exception to a provider error. Messages never include credentials."""
    fatal = tuple(getattr(sdk, n) for n in
                  ('AuthenticationError', 'PermissionDeniedError', 'NotFoundError', 'APIConnectionError')
                  if hasattr(sdk, n))
    if fatal and isinstance(error, fatal):
        kind = type(error).__name__
        hint = {'AuthenticationError': 'Check your API key.',
                'PermissionDeniedError': 'Your account may not be allowed to use this model.',
                'NotFoundError': 'Check the model name.',
                'APIConnectionError': 'Check your network.'}.get(kind, '')
        return ProviderUnavailable(f'{who} call failed ({kind}). {hint}'.strip())
    return ProviderError(f'{who} call failed ({type(error).__name__})')


def _parse(text: str) -> dict:
    try:
        data = json.loads(text)
    except ValueError as error:
        raise ProviderError(f'Model returned unusable output: {error}') from None
    if not isinstance(data, dict):
        raise ProviderError('Model returned unusable output: not an object')
    return data


class AnthropicProvider:
    def __init__(self, model: str = ANTHROPIC_DEFAULT_MODEL):
        self._sdk = _import('anthropic')
        self.model = model
        try:
            self._client = self._sdk.Anthropic()
        except Exception as error:  # no credentials found
            raise ProviderUnavailable(
                f'Cannot start the Anthropic client ({type(error).__name__}). '
                'Set ANTHROPIC_API_KEY or sign in with ant auth login.') from None
        self.host = _host(self._client, ANTHROPIC_HOST)

    @property
    def identity(self) -> str:
        return f'anthropic:{self.model}'

    def generate(self, system: str, user_text: str, schema: dict) -> dict:
        try:
            response = self._client.beta.messages.create(
                model=self.model, max_tokens=ANTHROPIC_MAX_TOKENS, betas=list(ANTHROPIC_BETAS),
                fallbacks='default',
                output_config={'effort': 'low', 'format': {'type': 'json_schema', 'schema': schema}},
                system=system, messages=[{'role': 'user', 'content': user_text}])
        except Exception as error:
            raise _classify(self._sdk, error, 'Anthropic') from None
        text = next((b.text for b in response.content if b.type == 'text'), '')
        if response.stop_reason == 'refusal':
            raise ProviderError('The model refused this request')
        if response.stop_reason == 'max_tokens':
            raise ProviderTruncated('Model output was cut off', text)
        if not text:
            raise ProviderError('Model returned no text')
        return _parse(text)


class OpenAIProvider:
    def __init__(self, model: str):
        self._sdk = _import('openai')
        self.model = model
        try:
            self._client = self._sdk.OpenAI()
        except Exception as error:  # no OPENAI_API_KEY
            raise ProviderUnavailable(
                f'Cannot start the OpenAI client ({type(error).__name__}). Set OPENAI_API_KEY.') from None
        self.host = _host(self._client, OPENAI_HOST)

    @property
    def identity(self) -> str:
        return f'openai:{self.model}'

    def generate(self, system: str, user_text: str, schema: dict) -> dict:
        try:
            response = self._client.chat.completions.create(
                model=self.model,
                messages=[{'role': 'system', 'content': system}, {'role': 'user', 'content': user_text}],
                response_format={'type': 'json_object'})
        except Exception as error:
            raise _classify(self._sdk, error, 'OpenAI') from None
        try:
            choice = response.choices[0]
            text = choice.message.content or ''
            reason = choice.finish_reason
        except (AttributeError, IndexError, TypeError):
            raise ProviderError('Model returned unusable output') from None
        if reason == 'length':
            raise ProviderTruncated('Model output was cut off', text)
        if reason not in ('stop', None):
            raise ProviderError('Model output was incomplete')
        return _parse(text)
