"""Integer-checked disjoint question bounds. The optimizer never certifies its own answer."""
import heapq
import math
import os
from pathlib import Path
from time import monotonic

import frames


def index(rows):
    keys, result = {}, []
    for row in rows:
        values = tuple(sorted({keys.setdefault(x, len(keys)) for x in row}))
        if not values:
            raise ValueError("uncoverable empty row")
        result.append(values)
    return result


def masks(rows):
    m = [0] * (1 + max(max(row) for row in rows))
    for i, row in enumerate(rows):
        bit = 1 << i
        for key in row:
            m[key] |= bit
    return m


def packing(rows):
    """Minimum current degree, using integers as sparse-iteration and intersection helpers."""
    columns = masks(rows)
    conflicts = []
    for row in rows:
        hit = 0
        for key in row:
            hit |= columns[key]
        conflicts.append(hit)
    del columns
    active = (1 << len(rows)) - 1
    selected = []
    # Chunks of initial degree order limit rescans on highly repetitive passages.
    order = sorted(range(len(rows)), key=lambda i: (conflicts[i].bit_count(), i))
    for start in range(0, len(order), 128):
        remaining = order[start:start+128]
        while True:
            remaining = [i for i in remaining if (active >> i) & 1]
            if not remaining:
                break
            i = min(remaining, key=lambda t: ((active & conflicts[t]).bit_count(), t))
            selected.append(i)
            active &= ~conflicts[i]
    return sorted(selected)


def greedy_cover(rows):
    hits = masks(rows)
    queue = [(-hit.bit_count(), j) for j, hit in enumerate(hits)]
    heapq.heapify(queue)
    remaining = (1 << len(rows)) - 1
    weights = {}
    while remaining:
        neg, j = heapq.heappop(queue)
        live = (hits[j] & remaining).bit_count()
        if -neg != live:
            if live:
                heapq.heappush(queue, (-live,j))
            continue
        remaining &= ~hits[j]
        weights[j] = 1
    return weights, 1


def rounded_cover(rows, values, denom=10**8):
    weights = {j: int(round(x * denom)) for j,x in values.items() if x > 0}
    for row in rows:
        delta = denom - sum(weights.get(k, 0) for k in row)
        if delta > 0:
            j = max(row, key=lambda k: weights.get(k,0))
            weights[j] = weights.get(j, 0) + delta
    return {j:v for j,v in weights.items() if v}, denom


def fractional_cover(rows, seconds=300, keep=0):
    """Shortlist columns by frequency to reduce runtime. A restricted dual still upper-bounds."""
    from scipy.optimize import linprog
    from scipy.sparse import csr_matrix
    from collections import Counter
    import numpy as np
    freq = Counter(k for row in rows for k in row)
    chosen = {}
    indices, offsets = [], [0]
    for row in rows:
        high = sorted(row, key=lambda x: (-freq[x], x))
        candidates = [k for k in high if freq[k] > 1] or high[:1]
        for k in candidates[:keep or None]:
            indices.append(chosen.setdefault(k, len(chosen)))
        offsets.append(len(indices))
    matrix = csr_matrix((-np.ones(len(indices)), np.array(indices), np.array(offsets)),
                        shape=(len(rows), len(chosen)))
    result = linprog(np.ones(len(chosen)), A_ub=matrix, b_ub=-np.ones(len(rows)),
                     method="highs-ipm", options={"time_limit":seconds})
    if result.x is None:
        return None
    return rounded_cover(rows, {k:float(result.x[c]) for k,c in chosen.items()})


def check(rows, selected, weights, denominator):
    used = set()
    for i in selected:
        if type(i) is not int or not 0 <= i < len(rows) or used.intersection(rows[i]):
            raise ValueError("invalid or overlapping selection")
        used.update(rows[i])
    if type(denominator) is not int or denominator < 1:
        raise ValueError("invalid denominator")
    if any(type(k) is not int or k < 0 or type(v) is not int or v <= 0
           for k,v in weights.items()):
        raise ValueError("cover weights must be positive integers")
    minimum = min(sum(weights.get(k,0) for k in row) for row in rows)
    if minimum < denominator:
        raise ValueError("uncovered identity")
    return dict(floor=len(selected), ceiling=sum(weights.values())//denominator,
                coverage_min=minimum, total=sum(weights.values()), denominator=denominator)


def run(root, mode, pairs, seconds, keep):
    rows = index(frames.tokens(pair, mode) for pair in pairs)
    t0 = monotonic()
    selected = packing(rows)
    pre = greedy_cover(rows)
    result = check(rows, selected, *pre)
    print(mode, "initial", result, int(monotonic()-t0), flush=True)
    exact = fractional_cover(rows, seconds=seconds, keep=keep)
    if exact is not None and check(rows, selected, *exact)["ceiling"] < result["ceiling"]:
        chosen = exact
    else:
        chosen = pre
    stats = check(rows, selected, *chosen)
    print(mode, "verified", stats, int(monotonic()-t0), flush=True)
    record = dict(id=frames.PIN, policy=mode, incidence=frames.key(rows), selected=selected,
                  weights=chosen[0], stats=stats, shortlist=keep, lp_found=exact is not None)
    frames.save(root / "checks" / f"packing-{mode}-{keep}.json", record)


if __name__ == "__main__":
    import argparse
    p = argparse.ArgumentParser()
    p.add_argument("--modes", nargs="+", choices=("both","steps","text"), default=["steps","both","text"])
    p.add_argument("--seconds", type=int, default=360)
    p.add_argument("--keep", type=int, default=0)
    args = p.parse_args()
    root = Path(os.environ["P516_SUPPLY"])
    pairs = frames.all_pairs(root)
    for mode in args.modes:
        run(root, mode, pairs, args.seconds, args.keep)
