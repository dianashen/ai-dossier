"""Build the knowledge graph from claims. Mirrors buildGraph in web/app.js. See docs/SPEC.md."""
from __future__ import annotations

from .schema import NODE_KIND, Claim, normalize


def _node_id(text: str) -> str:
    return 'n_' + normalize(text).replace(' ', '_')


def build_graph(claims: list[Claim]) -> dict:
    nodes: dict[str, dict] = {'you': {'id': 'you', 'label': 'You', 'kind': 'self', 'claims': []}}
    edges: list[dict] = []
    knows: set[str] = set()
    for c in claims:
        nid = _node_id(c.object)
        node = nodes.setdefault(nid, {'id': nid, 'label': c.object, 'kind': NODE_KIND.get(c.category, 'topic'),
                                      'claims': []})
        node['claims'].append(c.id)
        if c.subject != 'you':
            sid = _node_id(c.subject)
            nodes.setdefault(sid, {'id': sid, 'label': c.subject, 'kind': 'person', 'claims': []})
            if sid not in knows:
                knows.add(sid)
                edges.append({'source': 'you', 'target': sid, 'label': 'knows', 'claim': None, 'weight': 1.0,
                              'kind': 'knows'})
            edges.append({'source': sid, 'target': nid, 'label': c.predicate, 'claim': c.id, 'weight': c.confidence,
                          'kind': 'fact'})
        else:
            edges.append({'source': 'you', 'target': nid, 'label': c.predicate, 'claim': c.id, 'weight': c.confidence,
                          'kind': 'fact'})
    by_id = {c.id: c for c in claims}
    for c in claims:
        for pid in c.because:
            p = by_id.get(pid)
            if p is None:
                continue
            src, dst = _node_id(p.object), _node_id(c.object)
            if src != dst:
                edges.append({'source': src, 'target': dst, 'label': 'led_to', 'claim': c.id,
                              'weight': c.confidence, 'kind': 'inference'})
    return {'nodes': list(nodes.values()), 'edges': edges}
