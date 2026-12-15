"""Synthetic, all-opponent checks for score-only reference reduction."""
from collections import Counter
from fractions import Fraction as F
from itertools import combinations, product
import json
from math import comb
import random

from trace_bounds import near_list, near_additive, trace, trace_additive, locate, trace_bounded


def validate(entries, known, domain, eta, m):
    """Direct comparisons of all sets at every corner and every critical t.
    Collect knots from pairs on each full vertex, independent of the pruner.
    """
    rows = trace(entries, known, domain, eta, m)
    bands = near_list(entries, domain, eta, m)
    bounded = trace_bounded(entries, {s: y for s, y in known.items() if s in bands},
                            domain, eta, m, max_pairs=3*len(entries)**2, with_adverse=True)
    info = bounded["cost"]
    if (bounded["status"] != "complete" or info["bands"] != bands or
            bounded["rows"] != rows or not info["nominal_count"] <= len(bands)
            <= info["possible_count"]):
        raise ArithmeticError(("budgeted trace differs", info))
    lo, hi = map(F, domain)
    xs = {lo, hi}
    for row in rows:
        xs.update(row["band"][:2])
    verts = []
    sources = sorted(set().union(*entries))
    for signs in product((-eta, eta) if eta else (0,), repeat=len(sources)):
        perturb = dict(zip(sources, signs))
        values = {s: (F(a), F(b)+sum(perturb[j] for j in s))
                  for s, (a, b) in entries.items()}
        verts.append(values)
        for (a, b), (c, d) in combinations(values.values(), 2):
            if a == c:
                continue
            for gap in {m, -m, 0}:
                x = (d-b+gap)/(a-c)
                if lo < x < hi:
                    xs.add(x)
    knots = sorted(xs)
    xs.update((a+b)/2 for a, b in zip(knots, knots[1:]))
    unknown = [s for s in entries if known.get(s) is None]
    if len(unknown) > 8:
        raise ValueError("bounded synthetic unknown enumeration only")
    variants = [dict(known) | dict(zip(unknown, bits))
                for bits in product((True, False), repeat=len(unknown))]
    for t in sorted(xs):
        vals = [{s: a*t+b for s, (a, b) in v.items()} for v in verts]
        targets = set()
        for vv in vals:
            best = max(vv.values())
            targets.update(s for s, x in vv.items() if x == best or best-x < m)
        observed = {s for s, band in bands.items() if band.has(t)}
        if observed != targets:
            raise ArithmeticError(("near", entries, t, observed, targets))
        outcomes = []
        for k in variants:
            gaps = []
            for vv in vals:
                good = [x for s, x in vv.items() if k[s]]
                bad = [x for s, x in vv.items() if not k[s]]
                if not good or not bad:
                    gaps.append((1 if good else -1)*(1+m))
                else:
                    gaps.append(max(good)-max(bad))
            outcomes.append((min(gaps) >= m if m else min(gaps) > 0,
                             max(gaps) <= -m if m else max(gaps) < 0,
                             min(gaps) <= -m))
        got = locate(rows, t)
        for key, flags in zip(("all_good", "all_bad", "some_bad"), zip(*outcomes)):
            if got[key] != (all(flags), any(flags)):
                raise ArithmeticError((t, key, flags, got))
    return dict(retained=len(bands), original=len(entries), atoms=len(xs),
                corner_points=len(xs)*len(verts),
                joint_checks=len(xs)*len(verts)*len(variants))



def fit(items, r, m, seed):
    from hashlib import sha256
    domain, eta = (1, 20), F(1, 4)
    selected = near_additive(items, r, domain, eta, m)
    # This digest binds the reference requests before the invented labels are made.
    digest = sha256(json.dumps([[s, list(map(str, k))] for s, k in selected.items()],
                               separators=(",", ":")).encode()).hexdigest()
    rng = random.Random(seed)
    colors = [rng.randrange(r) for _ in items]
    labels = {s: len({colors[j] for j in s}) == r for s in selected}
    # Full response only. Skipping the optional quadratic adverse pass is explicit.
    rows = trace_additive(items, r, labels, domain, eta, m)
    counts = Counter()
    for row in rows:
        name = ("yes" if row["all_good"][0] else "no" if row["all_bad"][0] else "mixed")
        counts[name] += 1
    return dict(slots=r, margin=str(m), available=comb(len(items), r),
                request_count=len(selected), request_digest=digest,
                atoms=len(rows), status_counts=counts, adverse_pass=False)


def checks():
    rng = random.Random(157600)
    counts = Counter()
    for j in range(54):
        r = 1 + j%3
        size = r + (2 if j%2 else 1)
        radius = [F(0), F(1, 4), F(2, 3)][(j//3)%3]
        margin = [F(0), F(1, 2), F(1)][(j//9)%3]
        items = [(rng.randrange(-4, 5), rng.randrange(-4, 5)) for _ in range(size)]
        entries = {s: tuple(map(sum, zip(*(items[i] for i in s))))
                   for s in combinations(range(size), r)}
        labels = {s: rng.choice((True, False)) for s in list(entries)[2:]}
        domain = (F(1, 2), 4)
        if near_list(entries, domain, radius, margin) != near_additive(
                items, r, domain, radius, margin):
            raise ArithmeticError("different pruning")
        counts.update(validate(entries, labels, domain, radius, margin))
        # Independent nonadditive and sometimes truncated list.
        other = {s: (a+rng.randrange(-2, 3), b+rng.randrange(-4, 5))
                 for s, (a, b) in entries.items()}
        if len(other) > 3 and j%4:
            other.pop(next(iter(other)))
        labels = {s: v for s, v in labels.items() if s in other}
        counts.update(validate(other, labels, domain, radius, margin))
    pool = dict(
        parabola=[(2*j, -j*j) for j in range(1, 21)],
        flat=[(0, 0)]*20,
        integer_random=[(rng.randrange(-20, 21), rng.randrange(-60, 61)) for _ in range(20)])
    large = {k: [fit(row, r, F(1, 2), 6802) for r in (2, 3, 4, 5, 6)]
             for k, row in pool.items()}
    return dict(synthetic_only=True, comparisons=108, totals=counts,
                large_inputs=pool, domain=[1, 20], eta="1/4", profiles=large)


if __name__ == '__main__':
    print(json.dumps(checks(), indent=2, allow_nan=False))
