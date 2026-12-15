"""Exact diagnostics for finite, frozen lists. No selector or natural data are used."""
from collections import defaultdict
from dataclasses import dataclass
from fractions import Fraction as F
from heapq import heappop, heappush


@dataclass(frozen=True)
class Query:
    """Lines (base, condition), source sets, one score vector per shared reference."""
    lines: tuple
    sets: tuple
    references: tuple
    eta: F


def possibilities(q, lower, upper, ties):
    lines = tuple((F(a), F(c)) for a, c in q.lines)
    eta = F(q.eta)
    refs = tuple(tuple(map(F, ref)) for ref in q.references)
    sets = tuple(frozenset(s) for s in q.sets)
    if (not lines or not refs or len(sets) != len(lines) or eta < 0
            or any(len(r) != len(lines) or any(v < 0 or v > 1 for v in r) for r in refs)):
        raise ValueError("need one set and one bounded score per action and reference")
    base = max(range(len(lines)), key=lambda i: lines[i][0])
    for i, (a, c) in enumerate(lines):
        left, right = lower, upper
        inc_left = inc_right = True
        for j, (u, v) in enumerate(lines):
            # The same box vertex favoring i maximizes all of these differences.
            m = a - u
            b = c - v + eta * len(sets[i] ^ sets[j])
            closed = ties == "worst" or j >= i
            if m == 0:
                if b < 0 or (b == 0 and not closed):
                    left, right = F(1), F(0)
                    break
            elif m > 0:
                root = -b / m
                if root > left:
                    left, inc_left = root, closed
                elif root == left:
                    inc_left &= closed
            else:
                root = -b / m
                if root < right:
                    right, inc_right = root, closed
                elif root == right:
                    inc_right &= closed
        if left < right or (left == right and inc_left and inc_right):
            yield i, min(r[i] - r[base] for r in refs), left, right, inc_left, inc_right


def common_curve(queries, lo, hi, *, ties="worst"):
    """Return (left,right,minimum macro gain) at points and on open cells.

    Errors and reference choices are separate across queries. Each query uses
    a single shared reference. Ablation ties always go to the earliest action.
    Use integer, string or Fraction inputs for exact decimal rational values.
    """
    lo, hi = F(lo), F(hi)
    n = len(queries)
    if n == 0 or not 0 < lo <= hi or ties not in ("first", "worst"):
        raise ValueError("need queries, positive interval and first or worst ties")
    # Four phases: remove open ends, add closed starts, measure the point,
    # remove closed ends, add open starts, measure the following open cell.
    events = defaultdict(lambda: [[], [], [], []])
    for k, q in enumerate(queries):
        for i, value, left, right, inc_left, inc_right in possibilities(q, lo, hi, ties):
            events[left][1 if inc_left else 3].append((k, i, value))
            events[right][2 if inc_right else 0].append((k, i, value))
    sites = sorted({lo, hi, *events})
    live = [set() for _ in queries]
    heaps = [[] for _ in queries]
    total, covered = F(0), 0

    def apply(phase, point):
        nonlocal total, covered
        for k, i, value in events[point][phase]:
            heap, active = heaps[k], live[k]
            if heap:
                total -= heap[0][0]
                covered -= 1
            if phase in (1, 3):
                active.add(i)
                heappush(heap, (value, i))
            else:
                active.remove(i)
            while heap and heap[0][1] not in active:
                heappop(heap)
            if heap:
                total += heap[0][0]
                covered += 1

    result = []
    for idx, point in enumerate(sites):
        for phase in range(4):
            apply(phase, point)
            if phase == 1 or (phase == 3 and idx + 1 < len(sites)):
                if covered != n:
                    raise ArithmeticError("winner missing from a fixed denominator")
                end = point if phase == 1 else sites[idx + 1]
                result.append((point, end, total / n))
    return result



def worst_centres(radii, length):
    """Minimum peak multiplicity and attaining centres on [0,length].

    Exponential subset algorithm for small exact checks. Each input pair
    supplies left/right clearance to failure. Endpoints can touch.
    """
    from functools import lru_cache

    radii = tuple((F(a), F(b)) for a, b in radii)
    length = F(length)
    n = len(radii)
    if not radii or length < 0 or any(min(pair) <= 0 for pair in radii):
        raise ValueError("expect positive left and right radii and nonnegative length")

    @lru_cache(None)
    def layer(mask):
        ix = [i for i in range(n) if mask >> i & 1]
        if len(ix) == 1:
            return tuple(ix)
        saved, first, last = max((radii[i][0] + radii[j][1], i, j)
                                 for i in ix for j in ix if i != j)
        if sum(sum(radii[i]) for i in ix) - saved > length:
            return ()
        return (first, *(i for i in ix if i not in (first, last)), last)

    @lru_cache(None)
    def solve(mask):
        if not mask:
            return ()
        if layer(mask):
            return (mask,)
        anchor = mask & -mask
        subset = (mask - 1) & mask
        best = None
        while subset:
            if subset & anchor and layer(subset):
                candidate = (subset, *solve(mask ^ subset))
                if best is None or len(candidate) < len(best):
                    best = candidate
                    if len(best) == 2:
                        break
            subset = (subset - 1) & mask
        return best

    groups = solve((1 << n) - 1)
    centres = [F(0) for _ in radii]
    for mask in groups:
        order = layer(mask)
        for i, j in zip(order, order[1:]):
            centres[j] = centres[i] + radii[i][1] + radii[j][0]
    return len(groups), tuple(centres)

