"""Cross-check winners using a passage-level arrangement, without subset inequalities."""
from fractions import Fraction as F
from itertools import combinations, pairwise


def crosscheck(scores, r, bands):
    events = {F(1, 2), F(2)}
    for (a, b), (c, d) in combinations(scores.values(), 2):
        if a != c:
            t = F(d-b, a-c)
            if F(1, 2) < t < 2:
                events.add(t)
    # Include submitted boundaries to expose arbitrary extra/missing pieces.
    if any(not F(1, 2) <= u <= v <= 2 for u, v in bands.values()):
        raise ValueError("bad boundaries")
    events.update(t for pair in bands.values() for t in pair)
    probes = sorted(events) + [(F(l)+h)/2 for l, h in pairwise(sorted(events))]
    for t in probes:
        values = {k:a*t + b for k,(a,b) in scores.items()}
        cut = sorted(values.values(), reverse=True)[r-1]
        keep = [k for k,v in values.items() if v > cut]
        equal = [k for k,v in values.items() if v == cut]
        winners = {tuple(sorted(keep + list(extra)))
                   for extra in combinations(equal, r-len(keep))}
        if winners != {ids for ids,(u,v) in bands.items() if u <= t <= v}:
            raise ValueError("different set of winners")
    return len(probes)
