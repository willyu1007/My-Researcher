"""Ordered separation for fixed pools at one weight and a common step h."""
from collections import defaultdict, deque
from itertools import product


def place(requests, levels):
    """Build minimal integer heights, or return None for an infeasible collection."""
    if type(levels) is not int or levels < 2:
        raise ValueError("two or more levels required")
    incoming = defaultdict(set)
    lower = defaultdict(set)
    vertices = set()
    for U, V in requests:
        if not U or not V or set(U) & set(V):
            raise ValueError("each request needs a disjoint high and low set")
        for u, v in product(U, V):
            incoming[v].add(u)
            lower[u].add(v)
            vertices.update((u, v))
    remaining = {x: len(lower[x]) for x in vertices}
    queue = deque(x for x in vertices if remaining[x] == 0)
    height = dict.fromkeys(vertices, 0)
    visited = 0
    while queue:
        v = queue.popleft()
        visited += 1
        if height[v] >= levels:
            return None
        for u in incoming[v]:
            height[u] = max(height[u], height[v]+1)
            remaining[u] -= 1
            if remaining[u] == 0:
                queue.append(u)
    return height if visited == len(vertices) else None


def loss_fraction(requests, levels):
    """Worst loss weights for these requests. Exponential, for small fixtures."""
    from scipy.optimize import linprog
    rows = []
    m = len(requests)
    if not 1 <= m <= 16:
        raise ValueError("test enumeration expects 1 to 16 requests")
    for subset in product(range(2), repeat=m):
        sub = [r for r, bit in zip(requests, subset) if bit]
        if place(sub, levels) is not None:
            rows.append([*subset, -1])
    answer = linprog([0]*m+[1], A_ub=rows, b_ub=[0]*len(rows),
                     A_eq=[[1]*m+[0]], b_eq=[1], bounds=(0, 1), method="highs")
    if not answer.success:
        raise ArithmeticError(answer.message)
    return float(answer.fun)


def forest_potential(requests):
    """Assign integer heights differing by exactly one across all high/low pairs."""
    links = defaultdict(list)
    for j, (U, V) in enumerate(requests):
        if not U or not V or set(U) & set(V):
            raise ValueError("invalid high/low request")
        for block, step in ((U, 1), (V, 0)):
            for i in block:
                links["query", j].append((("source", i), step))
                links["source", i].append((("query", j), -step))
    height = {}
    for start in links:
        if start in height:
            continue
        height[start] = 0
        queue = [(start, None)]
        while queue:
            v, parent = queue.pop()
            for u, diff in links[v]:
                if u == parent:
                    continue
                if u in height:
                    raise ValueError("cyclic incidence")
                height[u] = height[v]+diff
                queue.append((u, v))
    return {i: z for (kind, i), z in height.items() if kind == "source"}
