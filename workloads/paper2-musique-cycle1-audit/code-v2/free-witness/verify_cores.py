"""Exhaust all labelings on small paths. Oracle uses raw vertex scores only."""
from fractions import Fraction as F
from itertools import combinations, product
from collections import Counter
import json
import random

from trace_bounds import reference_cores, near_list, locate


def validate_cores(entries, domain, eta, m):
    if len(entries) > 7:
        raise ValueError("bounded exhaustive labeling check only")
    keys = list(entries)
    ids = sorted(set().union(*entries))
    lo, hi = map(F, domain)
    answer = reference_cores(entries, domain, eta, m)
    if answer["response"] != set(near_list(entries, domain, eta, m)):
        raise ArithmeticError("different request sets")
    vertices = []
    cuts = {lo, hi}
    for signs in product((-eta, eta) if eta else (0,), repeat=len(ids)):
        error = dict(zip(ids, signs))
        shifted = [(F(a), F(b)+sum(error[j] for j in key)) for key, (a, b) in entries.items()]
        vertices.append(shifted)
        for (a, b), (c, d) in combinations(shifted, 2):
            if a != c:
                for delta in (m, -m, 0):
                    t = (d-b+delta)/(a-c)
                    if lo < t < hi:
                        cuts.add(t)
    for row in answer["segments"]:
        cuts.update(row["band"][:2])
    knots = sorted(cuts)
    cuts.update((a+b)/2 for a, b in zip(knots, knots[1:]))
    readings = []
    for flags in product((False, True), repeat=len(keys)):
        yes = [i for i, ok in enumerate(flags) if ok]
        no = [i for i, ok in enumerate(flags) if not ok]
        readings.append((frozenset(keys[i] for i in yes), yes, no))
    required = {"response": set(), "fixed": set()}
    for t in sorted(cuts):
        values = [[a*t+b for a, b in row] for row in vertices]
        row = locate(answer["segments"], t)
        truth = {}
        for good, yes, no in readings:
            # Maintain the intersection and check existence separately over all corners.
            common = set(yes)
            possible = True
            for v in values:
                if not no:
                    break
                worst = max(v[i] for i in no)
                valid = {i for i in yes if v[i]-worst >= m} if m else {
                    i for i in yes if v[i] > worst}
                if not valid:
                    possible = False
                common.intersection_update(valid)
            actual = dict(fixed=bool(common), response=possible)
            if (actual["fixed"] != any(c <= good for c in row["minimal"]) or
                    actual["response"] != (row["core"] <= good)):
                raise ArithmeticError((t, good, actual, row))
            truth[good] = actual
        for label, outcomes in truth.items():
            for key in label:
                for kind in required:
                    if outcomes[kind] != truth[label-{key}][kind]:
                        required[kind].add(key)
    for kind, labels in required.items():
        if labels != answer[kind]:
            raise ArithmeticError(("non-minimal labels", kind, labels, answer[kind]))
    return dict(fixed_needed=len(required["fixed"]), response_needed=len(required["response"]),
                candidates=len(keys), atoms=len(cuts), relabelings=len(readings),
                atom_labels=len(cuts)*len(readings), corner_grids=len(cuts)*len(vertices))


def checks():
    rng = random.Random(701531)
    pairs = list(combinations(range(4), 2))
    pair_scores = {s: (0, 3*int(3 in s)) for s in pairs}
    profiles = [
        pair_scores,
        {s: (0, -b) for s, (a, b) in pair_scores.items()},
        {(0,): (-1, 2), (1,): (1, -2), (2,): (0, 0), (3,): (0, -1)},
        {(1,): (1, 2), (0, 1): (0, 1), (0, 2): (-1, 3), (0, 1, 2): (0, 2)},
        {s: (rng.randrange(-3, 4), rng.randrange(-3, 4)) for s in pairs},
        {s: (rng.randrange(-3, 4), rng.randrange(-3, 4)) for s in pairs[:-1]}]
    totals = Counter()
    for model, eta, m in product(profiles, (0, F(1, 3), 1), (0, F(1, 2), 1)):
        record = validate_cores(model, (1, 4), eta, m)
        totals.update(record)
        totals["cases"] += 1
        totals["extra_fixed_cases"] += int(record["fixed_needed"] > record["response_needed"])
    return dict(synthetic_only=True, totals=totals,
                example=validate_cores(pair_scores, (1, 1), 1, 1))


if __name__ == "__main__":
    print(json.dumps(checks(), indent=2, allow_nan=False))
