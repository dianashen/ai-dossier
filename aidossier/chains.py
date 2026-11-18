"""Inference chains. Mirrors chainFor / topChains in web/app.js. See docs/SPEC.md "Inference chains"."""
from __future__ import annotations

from .schema import Claim

MAX_CHAIN = 6


def _score(path: list[str], by_id: dict[str, Claim]) -> float:
    return round(sum(by_id[p].confidence for p in path), 6)


def chain_for(claims_by_id: dict[str, Claim], id: str) -> list[str]:
    """Longest path ending at `id`, walking back through `because`, max 6 claims. Root first.
    Tie break: higher confidence sum, then smaller root id, then smaller second id, and so on."""
    if id not in claims_by_id:
        return [id]
    best: list[str] = [id]
    best_key = (1, _score([id], claims_by_id))

    def better(path: list[str]) -> bool:
        key = (len(path), _score(path, claims_by_id))
        if key[0] != best_key[0]:
            return key[0] > best_key[0]
        if key[1] != best_key[1]:
            return key[1] > best_key[1]
        return path < best

    def walk(path: list[str], seen: set[str]) -> None:
        # path[0] is the current root candidate, path[-1] is the target
        nonlocal best, best_key
        if len(path) < MAX_CHAIN:
            for p in claims_by_id[path[0]].because:
                if p in claims_by_id and p not in seen:
                    seen.add(p)
                    walk([p] + path, seen)
                    seen.discard(p)
        # every path is a candidate; `better` decides
        if better(path):
            best, best_key = list(path), (len(path), _score(path, claims_by_id))

    walk([id], {id})
    return best


def leaves(claims: list[Claim]) -> list[str]:
    """Claims with a non-empty `because` that no other claim lists in its `because`."""
    used = {b for c in claims for b in c.because if b != c.id}
    return [c.id for c in claims if c.because and c.id not in used]


def top_chains(claims: list[Claim], k: int = 3) -> list[list[str]]:
    by_id = {c.id: c for c in claims}
    rows = []
    for lid in leaves(claims):
        chain = chain_for(by_id, lid)
        if len(chain) >= 2:
            c = by_id[lid]
            rows.append((0 if c.sensitive else 1, -len(chain), -c.confidence, lid, chain))
    rows.sort(key=lambda r: r[:4])
    return [r[4] for r in rows[:k]]


def reach(claims: list[Claim], id: str) -> int:
    """Number of distinct claims reachable forward from `id` (claims that list it, then their dependents)."""
    dependents: dict[str, list[str]] = {}
    for c in claims:
        for b in c.because:
            dependents.setdefault(b, []).append(c.id)
    seen = {id}
    stack = [id]
    while stack:
        for nxt in dependents.get(stack.pop(), []):
            if nxt not in seen:
                seen.add(nxt)
                stack.append(nxt)
    return len(seen) - 1
