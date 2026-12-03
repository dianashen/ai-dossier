"""The dossier contract. Every module and the web app follow this file and docs/SPEC.md.

Standard library only. Do not change names or field order without updating docs/SPEC.md
and aidossier/web/app.js.
"""
from __future__ import annotations

import hashlib
import json
import re
import unicodedata
from dataclasses import asdict, dataclass, field, fields
from datetime import datetime, timezone
from typing import Any

FORMAT = 'aidossier/1'

CATEGORIES = (
    'identity',       # name, age, gender, nationality, languages
    'location',       # home city, travel, hometown
    'work',           # job, employer, industry, projects
    'education',      # school, degree, field
    'relationships',  # partner, family, friends, pets
    'health',         # conditions, diet, fitness, sleep, mental health
    'beliefs',        # politics, religion, values
    'interests',      # hobbies, media, sports
    'habits',         # routines, schedule, tools used daily
    'personality',    # traits, communication style, mood patterns
    'goals',          # plans, ambitions, worries
    'finances',       # income, spending, debt, investing
    'tech',           # devices, languages, stack
    'other',
)

# stated:     the user said it directly ("I live in Lisbon").
# inferred:   the assistant guessed it from indirect signals.
# remembered: an assistant memory store holds it (ChatGPT "bio", Claude memory, pasted memory text).
BASES = ('stated', 'inferred', 'remembered')

SENSITIVE = ('health', 'sexuality', 'religion', 'politics', 'ethnicity', 'finances', 'legal', 'location_precise')

ASSISTANTS = ('chatgpt', 'claude', 'gemini', 'copilot', 'other')

ROLES = ('user', 'assistant', 'system', 'memory')

SOURCE_KINDS = ('chatgpt_export', 'claude_export', 'prompt_response', 'memory_text', 'demo')

VERDICTS = ('right', 'wrong', 'outdated')

# Category -> graph node kind for the claim object. See docs/SPEC.md "Graph".
NODE_KIND = {
    'relationships': 'person', 'location': 'place', 'work': 'organization', 'education': 'organization',
    'interests': 'topic', 'tech': 'topic', 'goals': 'topic', 'beliefs': 'trait', 'personality': 'trait',
    'health': 'trait', 'habits': 'trait', 'identity': 'trait', 'finances': 'trait', 'other': 'topic',
}


@dataclass
class Evidence:
    source: str                    # Source.id
    quote: str                     # exact text from the source (max 280 chars), or the assistant's own reason
    locator: str | None = None     # stable pointer: "conv/<id>/msg/<id>", "line/12", "prompt/claim/3"
    at: str | None = None          # ISO-8601 UTC ending in 'Z', or None


@dataclass
class Claim:
    category: str                  # one of CATEGORIES
    predicate: str                 # short snake_case verb phrase: lives_in, works_as, has_partner, likes
    object: str                    # the value: "Lisbon", "nurse", "Ana", "rock climbing"
    statement: str                 # one second-person sentence: "You live in Lisbon."
    confidence: float              # 0.0 .. 1.0
    basis: str                     # one of BASES
    subject: str = 'you'           # 'you', or a named other ("Ana") for claims about people near you
    sensitive: str | None = None   # one of SENSITIVE, or None
    assistants: list[str] = field(default_factory=list)   # which AIs hold this claim
    first_seen: str | None = None
    last_seen: str | None = None
    evidence: list[Evidence] = field(default_factory=list)
    because: list[str] = field(default_factory=list)      # ids of the claims this one was inferred from
    surprise: float | None = None  # 0..1, the AI's own estimate: how surprised the user would be that it knows this
    insight: bool = False          # a pattern in how the user thinks, decides, feels (prompt part 2)
    reflection: str | None = None  # for insights: one short question the user could ask themselves
    verdict: str | None = None     # set by the user in the web app; one of VERDICTS
    id: str = ''                   # claim_id(); filled by finalize()


@dataclass
class Source:
    id: str                        # 's1', 's2', ... unique within one dossier
    kind: str                      # one of SOURCE_KINDS
    assistant: str                 # one of ASSISTANTS
    label: str                     # file name or short human label
    item_count: int = 0            # conversations, lines, or claims read
    # What read this source: None for prompt replies (the AI's own words); else "heuristic",
    # or "heuristic+<provider>:<model>" e.g. "heuristic+local:qwen3.5:2b", "heuristic+anthropic:claude-opus-5-5".
    extractor: str | None = None


@dataclass
class Message:
    role: str                      # one of ROLES
    text: str
    locator: str
    at: str | None = None


@dataclass
class Conversation:
    assistant: str
    title: str
    locator: str                   # "conv/<export id>"
    messages: list[Message] = field(default_factory=list)
    created_at: str | None = None


@dataclass
class ImportResult:
    """What an importer returns. Exports fill conversations; prompt responses fill claims."""
    source: Source
    conversations: list[Conversation] = field(default_factory=list)
    claims: list[Claim] = field(default_factory=list)
    profile: dict | None = None   # prompt replies: personality read (aidossier.profile.normalize_profile)


@dataclass
class Dossier:
    sources: list[Source] = field(default_factory=list)
    claims: list[Claim] = field(default_factory=list)
    generated_at: str = ''
    format: str = FORMAT
    graph: dict[str, Any] = field(default_factory=dict)   # filled by aidossier.graph.build_graph
    profiles: list[dict] = field(default_factory=list)     # one personality read per assistant (aidossier.profile)
    usage: dict | None = None                              # opaque usage counts made by the web app from an export
    impressions: list[dict] = field(default_factory=list)  # opaque habit impressions (web app, quick impression)


# ---------- helpers shared by every module (mirrored in web/app.js) ----------

_PUNCT = re.compile(r"[^\w\s]", re.UNICODE)
_SPACE = re.compile(r'\s+')


def normalize(text: str) -> str:
    """Lowercase, strip accents, drop punctuation, collapse spaces. Mirror: normalize() in app.js."""
    text = unicodedata.normalize('NFKD', text or '')
    text = ''.join(ch for ch in text if not unicodedata.combining(ch))
    text = _PUNCT.sub(' ', text.lower())
    return _SPACE.sub(' ', text).strip()


_ASSISTANT_ALIASES = (
    ('chatgpt', ('chatgpt', 'openai', 'gpt')),
    ('claude', ('claude', 'anthropic')),
    ('gemini', ('gemini', 'bard')),
    ('copilot', ('copilot',)),
)


def assistant_from_name(text: str | None) -> str | None:
    """Guess the assistant from a file name or label. Matches whole words; a word may also start
    with 'gpt' ('gpt5', 'gpt4o'). Returns None when nothing matches. Mirror: assistantFromName() in app.js."""
    words = normalize(text or '').replace('_', ' ').split()
    for name, aliases in _ASSISTANT_ALIASES:
        for w in words:
            if w in aliases or (name == 'chatgpt' and w.startswith('gpt')):
                return name
    return None


def claim_key(c: Claim) -> str:
    return '|'.join((normalize(c.subject) or 'you', c.category, normalize(c.predicate), normalize(c.object)))


def claim_id(c: Claim) -> str:
    return 'c_' + hashlib.sha1(claim_key(c).encode()).hexdigest()[:12]


def now_utc() -> str:
    return datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')


def clamp_confidence(value: Any, default: float = 0.5) -> float:
    try:
        value = float(value)
    except (TypeError, ValueError):
        return default
    if value > 1:          # tolerate 0-100 scales
        value /= 100
    return round(min(1.0, max(0.0, value)), 2)


def coerce_category(value: Any) -> str:
    value = normalize(str(value or '')).replace(' ', '_')
    return value if value in CATEGORIES else 'other'


def coerce_basis(value: Any, default: str = 'inferred') -> str:
    value = normalize(str(value or ''))
    return value if value in BASES else default


def coerce_sensitive(value: Any) -> str | None:
    if value in (None, '', False, 'none', 'null'):
        return None
    value = normalize(str(value)).replace(' ', '_')
    return value if value in SENSITIVE else None


def finalize(c: Claim) -> Claim:
    """Coerce enums, clamp numbers, trim quotes, and set the id. Call before a claim enters a Dossier."""
    c.category = coerce_category(c.category)
    c.basis = coerce_basis(c.basis)
    c.sensitive = coerce_sensitive(c.sensitive)
    c.confidence = clamp_confidence(c.confidence)
    c.predicate = normalize(c.predicate).replace(' ', '_') or 'is'
    c.object = (c.object or '').strip()[:120]
    c.statement = (c.statement or '').strip()[:300]
    c.subject = (c.subject or 'you').strip() or 'you'
    if normalize(c.subject) in {'you', 'user', 'the user', 'me', 'i'}:
        c.subject = 'you'
    c.assistants = sorted({a if a in ASSISTANTS else 'other' for a in c.assistants})
    for e in c.evidence:
        e.quote = (e.quote or '').strip()[:280]
    c.id = claim_id(c)
    c.because = sorted({b for b in c.because if isinstance(b, str) and b.startswith('c_') and b != c.id})
    c.surprise = None if c.surprise in (None, '') else clamp_confidence(c.surprise)
    c.insight = c.insight is True or str(c.insight).strip().lower() in ('true', 'yes', '1')
    r = (c.reflection or '').strip() if isinstance(c.reflection, str) else ''
    c.reflection = r[:200] if (c.insight and r and r.lower() not in ('null', 'none')) else None
    return c


def to_dict(d: Dossier) -> dict[str, Any]:
    out = asdict(d)
    if out.get('usage') is None:
        out.pop('usage', None)   # keep output stable for files without usage
    if not out.get('impressions'):
        out.pop('impressions', None)   # same for impressions
    return {'format': out.pop('format'), 'generated_at': out.pop('generated_at'), **out}


def dumps(d: Dossier) -> str:
    return json.dumps(to_dict(d), ensure_ascii=False, indent=2)


def _known(cls, raw: dict[str, Any]) -> dict[str, Any]:
    """Keep only the fields `cls` defines. The web app may add keys (e.g. `creepy`); Python ignores them."""
    names = {f.name for f in fields(cls)}
    return {k: v for k, v in raw.items() if k in names}


def from_dict(data: dict[str, Any]) -> Dossier:
    if data.get('format') != FORMAT:
        raise ValueError(f'Not an {FORMAT} file')
    sources = [Source(**_known(Source, s)) for s in data.get('sources', [])]
    claims = []
    for raw in data.get('claims', []):
        raw = _known(Claim, dict(raw))
        raw['evidence'] = [Evidence(**_known(Evidence, e)) for e in raw.get('evidence', [])]
        claims.append(Claim(**raw))
    from .profile import latest_per_assistant, normalize_profile  # late import: profile imports schema
    profiles = [normalize_profile(p, p.get('assistant'), p.get('source'))
                for p in data.get('profiles', []) if isinstance(p, dict)]
    return Dossier(sources=sources, claims=claims, generated_at=data.get('generated_at', ''),
                   graph=data.get('graph', {}), profiles=latest_per_assistant([p for p in profiles if p]),
                   usage=data['usage'] if isinstance(data.get('usage'), dict) else None,
                   impressions=[i for i in data['impressions'] if isinstance(i, dict)]
                   if isinstance(data.get('impressions'), list) else [])
