"""Independent experiments on invented scores, with exact integer arithmetic."""
from itertools import combinations, product
from collections import Counter
from math import comb, ceil
import json

from paths import assign, lines, margins, roles, schedule, period


def direct_sets(c, r, positive):
    target = {1} if r == 1 else set(range(r))
    yes, no = [], []
    for ids in combinations(range(len(c)), r):
        (yes if ({c[i] for i in ids} == target) == positive else no).append(ids)
    return yes, no


def corner_margins(c, s, r, eta, positive):
    """No symmetric-difference penalties or minimax simplification used."""
    yes, no = direct_sets(c, r, positive)
    def at(z):
        rival = max(sum(z[j] for j in v) for v in no)
        return [sum(z[j] for j in u) - rival for u in yes]
    raw = max(at(s))
    vertices = [at([a+b for a, b in zip(s, offset)])
                for offset in product((-eta, eta) if eta else (0,), repeat=len(c))]
    return raw, max(map(min, zip(*vertices))), min(map(max, vertices))



def small():
    totals = Counter()
    first = {}
    for r, c in [(1, [1, 0, 1]), (2, [0, 0, 0, 1]), (2, [0, 1, 0, 1]),
                  (3, [0, 1, 2, 2, 1])]:
        for s in product((-3, 0, 3), repeat=len(c)):
            for eta, good in product((0, 1, 2), (False, True)):
                observed = corner_margins(c, s, r, eta, good)
                fast = margins(c, s, r, eta, good)
                if observed != fast:
                    raise ArithmeticError((c, s, eta, good, observed, fast))
                totals["tests"] += 1
                totals["vertices"] += 2**len(c) if eta else 1
                totals["subsets_at_vertices"] += (2**len(c) if eta else 1)*comb(len(c), r)
                if observed[1] > observed[2] or observed[2] > observed[0]:
                    raise ArithmeticError("invalid order")
                if observed[1] != observed[2]:
                    if r == 1 or not eta:
                        raise ArithmeticError("unexpected gap")
                    totals["strict_differences"] += 1
                if observed[1] < 0 < observed[2]:
                    totals["opposite_signs"] += 1
                    first.setdefault(str(good), (c, s, r, eta, observed))
    return dict(totals=totals, examples=first)


def local():
    """All color schedules of selected lengths, with every competing subset."""
    records = []
    for r, last in ((2, 5), (3, 3), (4, 2)):
        totals = Counter()
        least = [10**9, 10**9]
        for n in range(1, last+1):
            for s in product([(i, j) for i in range(r) for j in range(r) if i != j],
                             repeat=n):
                d = lines(s, r)
                colors = [x.color for x in d]
                yes, no = direct_sets(colors, r, True)
                totals["schedules"] += 1
                for i in range(2*n+1):
                    values = [a.at(i) for a in d]
                    a = max(sum(values[k] for k in g) for g in yes)
                    b = max(sum(values[k] for k in g) for g in no)
                    gap = (a-b)*(-1)**i
                    if gap < (2, 1)[i%2]:
                        raise ArithmeticError((s, i, gap))
                    least[i%2] = min(least[i%2], gap)
                    totals["sites"] += 1
                    totals["sets_scored"] += len(yes)+len(no)
        records.append(dict(r=r, lengths=[1, last], min_success_failure=least, counts=totals))
    return records


def order_gap(docs, r, n):
    """Unrestricted best rainbow minus best nonrainbow by a separate ranking.
    A nonrainbow misses at least one color. Evaluate all omissions.
    """
    import numpy as np
    colors = np.array([d.color for d in docs])
    slopes = np.array([d.slope//2 for d in docs], dtype=np.int64)
    offsets = np.array([d.intercept for d in docs], dtype=np.int64)
    result = [10**15, 10**15]
    for start in range(0, 2*n+1, 64):
        y = np.arange(start, min(start+64, 2*n+1))
        scores = y[:, None]*slopes[None, :]+offsets
        good = sum(scores[:, colors == c].max(axis=1) for c in range(r))
        bad = np.full(len(y), -10**15, dtype=np.int64)
        for c in range(r):
            others = scores[:, colors != c]
            if others.shape[1] >= r:
                best = np.partition(others, -r, axis=1)[:, -r:].sum(axis=1)
                bad = np.maximum(bad, best)
        for i, gap in zip(y, (good-bad)*(1-2*(y%2))):
            result[i%2] = min(result[i%2], int(gap))
    return result


def resources():
    from random import Random
    rng = Random(516203)
    records = []
    for r in range(2, 9):
        p = period(r)
        b = ceil(16*len(p)/min(Counter(p).values()))
        n = b*len(p)
        s = schedule(n, r, b)
        d = lines(s, r, block=b)
        colors = roles(n, r)
        rng.shuffle(colors)
        full = assign(d, colors, n)
        used, supply = Counter(x.color for x in d), Counter(colors)
        gap = order_gap(full, r, n)
        if gap[0] < 2 or gap[1] < 1:
            raise ArithmeticError((r, n, gap))
        # No stronger asymptotic count is imposed on short instances.
        records.append(dict(r=r, block=b, n=n, word=p, available=len(full),
                            requests=len(d), unused=len(full)-len(d),
                            supply=[supply[i] for i in range(r)],
                            used=[used[i] for i in range(r)], min_success_failure=gap))
    return records


def run():
    return dict(units="8 times relative quadratic score in schedule checks",
                fixed_vs_response=small(), schedules=local(), supply=resources())


if __name__ == '__main__':
    print(json.dumps(run(), indent=2, allow_nan=False))
