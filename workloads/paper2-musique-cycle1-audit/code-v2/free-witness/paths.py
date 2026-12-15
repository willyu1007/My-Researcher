"""All subsets, either order of quantifiers, and affine color schedules.
Synthetic mathematical examples only. No corpus or provider access.
"""
from itertools import combinations
from typing import NamedTuple


def classes(colors, r, positive=True):
    if type(r) is not int or not 1 <= r <= len(colors) or type(positive) is not bool:
        raise ValueError("invalid capacity or sign")
    allowed = set(range(r)) if r > 1 else {0, 1}
    if any(type(c) is not int or c not in allowed for c in colors):
        raise ValueError("unexpected color")
    yes, no = [], []
    for s in combinations(range(len(colors)), r):
        covered = colors[s[0]] == 1 if r == 1 else len({colors[i] for i in s}) == r
        (yes if covered == positive else no).append(frozenset(s))
    if not yes or not no:
        raise ValueError("use a nonvacuous comparison")
    return yes, no


def margins(colors, scores, r, eta, positive=True):
    """Return nominal, one-set-before-errors, and set-after-errors gaps.
    For each fixed opponent, favor its sources and disfavor every other source.
    """
    if len(scores) != len(colors) or eta < 0:
        raise ValueError("inconsistent scores or radius")
    yes, no = classes(colors, r, positive)
    val = {s: sum(scores[i] for i in s) for s in yes + no}
    table = [[val[u]-val[v]-eta*len(u ^ v) for v in no] for u in yes]
    return (max(val[u] for u in yes)-max(val[v] for v in no),
            max(map(min, table)), min(map(max, zip(*table))))


def period(r):
    if type(r) is not int or r <= 0:
        raise ValueError("positive integer budget required")
    if r == 1:
        return (1, 0)
    initial = tuple(range(r))
    state, word = initial, []
    while True:
        word.extend(state[:2])
        state = state[2:] + state[:2][::-1]
        if state == initial:
            return tuple(word)


def roles(n, r):
    if type(n) is not int or n <= 0:
        raise ValueError("positive integer path length required")
    word = period(r)
    return [word[i % len(word)] for i in range(2*n+r)]



class Line(NamedTuple):
    color: int
    slope: int
    intercept: int
    left: int
    right: int
    kind: str

    def at(self, i):
        """Relative integer score at x=i/2, in units of one eighth."""
        return self.slope*i//2+self.intercept-2*i*i


def passive(c, l, u):
    return Line(c, 8*(l+u), -8*l*u, l, u, 'passive')


def lines(pairs, r, block=None):
    if (type(r) is not int or r < 2 or not pairs or
            any(a == w or min(a, w) < 0 or max(a, w) >= r for a, w in pairs)):
        raise ValueError("nonempty schedule with distinct colors per gap")
    n = len(pairs)
    # Split runs at role changes and at optional fixed block boundaries.
    # Integer boundaries receive their own singletons.
    edges = [0] + [k for k in range(1, n) if pairs[k] != pairs[k-1] or (block and k % block == 0)] + [n]
    boundary = set(edges)
    result = []
    for k in range(n+1):
        left = pairs[k-1][0] if k else None
        right = pairs[k][0] if k < n else None
        active = sorted({left, right} - {None})
        for c in active:
            d = (0 if len(active) == 1 else (-2 if c == left else 2))
            b = (4 if d else 6)-8*k*k-d*k
            result.append(Line(c, 16*k+d, b, k, k, 'active'))
        if k in boundary:
            result.extend(passive(c, k, k) for c in range(r) if c not in active)
    for i, j in zip(edges, edges[1:]):
        if j-i < 2:
            continue
        a, w = pairs[i]
        for l in range(i+1, j, 2):
            result.append(passive(w, l, min(j-1, l+1)))
        result.extend(passive(c, i+1, j-1) for c in range(r) if c not in (a, w))
    return result



def schedule(n, r, block):
    if any(type(a) is not int or a < 1 for a in (n, r, block)) or r == 1:
        raise ValueError("invalid run parameters")
    w = period(r)
    both = []
    for a, b in zip(w[::2], w[1::2]):
        both.extend([(a, b), (b, a)])
    return [both[(i//block) % len(w)] for i in range(n)]


def assign(requests, colors, n):
    """Finite injection in index order for verification, not an energy optimizer."""
    buckets = {}
    for item in sorted(requests, key=lambda d: d.left+d.right, reverse=True):
        buckets.setdefault(item.color, []).append(item)
    result = []
    for i, c in enumerate(colors):
        if buckets.get(c):
            result.append(buckets[c].pop())
        else:
            k = (n*i)//len(colors)
            result.append(Line(c, 16*k, -8*k*k-8, k, k, 'unused'))
    if any(buckets.values()):
        raise ValueError("insufficient supply")
    return result


def pack_passive(pairs, r, cap):
    """Finite variant. Extend each passive block through as many sites as allowed."""
    if type(cap) is not int or cap < 1:
        raise ValueError("positive integer site cap required")
    result = [doc for doc in lines(pairs, r) if doc.kind == 'active']
    active = {(doc.color, doc.left) for doc in result}
    for color in range(r):
        i = 0
        while i <= len(pairs):
            if (color, i) in active:
                i += 1
                continue
            j = i
            missed = False
            while j < len(pairs) and j-i+1 < cap and (color, j+1) not in active:
                missed = missed or pairs[j][1] == color
                if missed and j > i:
                    break
                j += 1
            result.append(passive(color, i, j))
            i = j+1
    return result
