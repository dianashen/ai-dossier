"""Local model providers. Only localhost HTTP endpoints are allowed. Standard library only."""
from __future__ import annotations

import json
import urllib.error
import urllib.request
from urllib.parse import urlparse

DEFAULT_MODEL = 'qwen3.5:2b'
DEFAULT_URL = 'http://127.0.0.1:11434'
LOCAL_HOSTS = {'localhost', '127.0.0.1', '::1'}


class ProviderError(Exception):
    """The model call failed or returned unusable output. The chunk is skipped."""


class ProviderTruncated(ProviderError):
    """The model ran out of output tokens. `text` holds the partial output so complete claims can be kept."""

    def __init__(self, message: str, text: str = ''):
        super().__init__(message)
        self.text = text


class ProviderUnavailable(ProviderError):
    """The model server cannot be reached."""


def check_local_url(base_url: str) -> str:
    url = urlparse(base_url)
    try:
        url.port  # noqa: B018  (raises ValueError on a bad port)
    except ValueError as error:
        raise ValueError(f'Bad model server URL: {error}') from None
    if (url.scheme != 'http' or url.hostname not in LOCAL_HOSTS or url.username or url.password
            or url.query or url.fragment):
        raise ValueError('Only local HTTP model servers are allowed (localhost, 127.0.0.1, ::1)')
    return base_url.rstrip('/')


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def _opener() -> urllib.request.OpenerDirector:
    # Ignore system proxies. Never follow a redirect away from the local server.
    return urllib.request.build_opener(urllib.request.ProxyHandler({}), _NoRedirect())


class LocalHTTPProvider:
    """Ollama (/api/chat) or OpenAI-compatible (/v1/chat/completions: llama.cpp, LM Studio)."""

    def __init__(self, model: str = DEFAULT_MODEL, base_url: str = DEFAULT_URL, api: str = 'ollama',
                 timeout: float = 300, num_ctx: int = 8192, temperature: float = 0,
                 num_predict: int = 2500):
        self.base_url = check_local_url(base_url)
        if api not in {'ollama', 'openai'}:
            raise ValueError('api must be "ollama" or "openai"')
        self.model = model
        self.api = api
        self.timeout = timeout
        self.num_ctx = num_ctx
        self.temperature = temperature
        self.num_predict = num_predict

    @property
    def identity(self) -> str:
        return f'local:{self.model}'

    def _root(self) -> str:
        return self.base_url[:-3] if self.base_url.endswith('/v1') else self.base_url

    def _request(self, path: str, body: dict | None = None, timeout: float | None = None) -> dict:
        data = json.dumps(body).encode() if body is not None else None
        request = urllib.request.Request(self._root() + path, data=data,
                                         headers={'Content-Type': 'application/json'})
        try:
            with _opener().open(request, timeout=timeout or self.timeout) as response:
                return json.load(response)
        except urllib.error.HTTPError as error:
            raise ProviderError(f'Model server returned HTTP {error.code}') from None
        except urllib.error.URLError as error:
            if isinstance(error.reason, TimeoutError):
                raise ProviderError('Model call timed out') from None
            raise ProviderUnavailable(f'Cannot reach model server at {self.base_url}: {error.reason}') from None
        except TimeoutError:
            raise ProviderError('Model call timed out') from None
        except (OSError, ValueError) as error:
            raise ProviderUnavailable(f'Model server error: {error}') from None

    def ping(self) -> tuple[bool, str]:
        """Return (ok, message). Check that the server answers and the model is installed."""
        try:
            if self.api == 'ollama':
                names = [m.get('name', '') for m in self._request('/api/tags', timeout=10).get('models', [])]
                if not {self.model, self.model + ':latest'} & set(names):
                    return False, f'Model {self.model} is not installed. Run: ollama pull {self.model}'
            else:
                self._request('/v1/models', timeout=10)
        except ProviderError as error:
            hint = f' Start Ollama and run: ollama pull {self.model}' if self.api == 'ollama' else ''
            return False, f'{error}.{hint}'
        return True, 'ok'

    def generate(self, system: str, user: str, schema: dict) -> dict:
        """Send one chat turn. Return the parsed JSON object. Raise ProviderError on any failure."""
        messages = [{'role': 'system', 'content': system}, {'role': 'user', 'content': user}]
        if self.api == 'ollama':
            path = '/api/chat'
            body = {'model': self.model, 'messages': messages, 'format': schema, 'stream': False,
                    'think': False, 'keep_alive': '10m',
                    'options': {'temperature': self.temperature, 'num_ctx': self.num_ctx,
                                'num_predict': self.num_predict}}
        else:
            path = '/v1/chat/completions'
            body = {'model': self.model, 'messages': messages, 'temperature': self.temperature,
                    'max_tokens': self.num_predict,
                    'response_format': {'type': 'json_object'}}
        result = self._request(path, body)
        try:
            if self.api == 'ollama':
                content = result['message']['content']
                if result.get('done_reason') == 'length':
                    raise ProviderTruncated('Model output was cut off', content or '')
            else:
                choice = result['choices'][0]
                content = choice['message']['content']
                if choice.get('finish_reason') == 'length':
                    raise ProviderTruncated('Model output was cut off', content or '')
                if choice.get('finish_reason') not in ('stop', None):
                    raise ProviderError('Model output was incomplete')
            data = json.loads(content)
        except ProviderTruncated:
            raise
        except (KeyError, IndexError, TypeError, ValueError) as error:
            raise ProviderError(f'Model returned unusable output: {error}') from None
        if not isinstance(data, dict):
            raise ProviderError('Model returned unusable output: not an object')
        return data


class FakeProvider:
    """Test provider. `responses` is a dict, a list (used in order, last repeats), or callable(user) -> dict.
    A list item that is an Exception is raised."""

    def __init__(self, responses, model: str = 'fake-model'):
        self.responses = responses
        self.model = model
        self.calls: list[str] = []

    @property
    def identity(self) -> str:
        return f'local:{self.model}'

    def ping(self) -> tuple[bool, str]:
        return True, 'ok'

    def generate(self, system: str, user: str, schema: dict) -> dict:
        self.calls.append(user)
        r = self.responses
        if callable(r):
            r = r(user)
        elif isinstance(r, list):
            r = r[min(len(self.calls) - 1, len(r) - 1)]
        if isinstance(r, Exception):
            raise r
        return json.loads(json.dumps(r))
