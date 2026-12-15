"""Small exact cross-checks. Prints counts after every comparison succeeds."""
from fractions import Fraction as F
from itertools import combinations, combinations_with_replacement, product
from random import Random
import json
from common_weight import Query, common_curve, worst_centres


def check_packings(max_n=4, max_length=5):
    num = total = 0
    for n in range(1, max_n + 1):
        for radii in combinations_with_replacement(((1, 1), (1, 2), (2, 1), (2, 2)), n):
            for length in range(max_length + 1):
                # Integer centres and radii give integer endpoints. Half-integer
                # probes catch every positive-length overlap on the real line.
                def depth(positions):
                    spans = [(2*(x-l), 2*(x+r)) for x, (l, r) in zip(positions, radii)]
                    return max(sum(start < t < end for start, end in spans)
                               for t in range(-3, 2*length+4, 2))

                brute = min(map(depth, product(range(length+1), repeat=n)))
                total += (length+1)**n
                bound, centres = worst_centres(radii, length)
                if not (brute == bound == depth(centres)
                        and min(centres) >= 0 and max(centres) <= length):
                    raise AssertionError((radii, length, brute, bound, centres))
                # Realize the asymmetric tents by three singleton actions.
                qs = []
                for (l, r), s in zip(radii, centres):
                    left, right, centre = F(2, l), F(2, r), 1+s
                    qs.append(Query(((0, 0), (-left, left*centre-3), (right, -right*centre-3)),
                                    ({0}, {1}, {2}), ((1, 0, 0),), F(1, 2)))
                peak = n * max(v for _, _, v in common_curve(qs, 1, 1+length))
                if peak != brute:
                    raise AssertionError((radii, length, centres, peak, brute))
                num += 1
    return {"instances": num, "centre_layouts": total, "disagreements": 0}


def check_curve(trials=128, seed=516):
    rng = Random(seed)
    items = range(3)
    sets = [frozenset(s) for k in (1, 2) for s in combinations(items, k)]
    checks = endpoint_only = 0
    for _ in range(trials):
        queries = []
        scenarios = []
        endpoints = {F(1), F(4)}
        for size in (3, 4, 5):
            q = Query(tuple((rng.randint(-2, 2), rng.randint(-3, 3)) for _ in range(size)),
                      tuple(rng.sample(sets, size)),
                      tuple(tuple(F(rng.randrange(3), 2) for _ in range(size)) for _ in range(2)),
                      F(rng.randrange(3), 2))
            queries.append(q)
            base = max(range(size), key=lambda i: q.lines[i][0])
            # Directly build all perturbed lines and their crossings. Neither
            # symmetric differences nor the interval test enter this oracle.
            vertices = []
            for e in product((-q.eta, q.eta), repeat=3):
                lines = [(a, c + sum(e[k] for k in s)) for (a, c), s in zip(q.lines, q.sets)]
                vertices.append(lines)
                for (a, c), (b, d) in combinations(lines, 2):
                    if a != b and 1 <= (t := (d-c)/(a-b)) <= 4:
                        endpoints.add(t)
            scenarios.append((q, base, vertices))

        for policy in ("first", "worst"):
            curve = common_curve(queries, 1, 4, ties=policy)
            knots = sorted(endpoints | {a for a, _, _ in curve})
            probes = knots + [(a+b)/2 for a, b in zip(knots, knots[1:])]
            for t in probes:
                value, = [v for a, b, v in curve if a == t == b or a < t < b]
                total = 0
                for q, base, vertices in scenarios:
                    possible = set()
                    for lines in vertices:
                        scores = [a*t+c for a, c in lines]
                        high = max(scores)
                        winners = [i for i, v in enumerate(scores) if v == high]
                        possible.update(winners[:1] if policy == "first" else winners)
                    total += min(r[i]-r[base] for r in q.references for i in possible)
                if value != total / len(queries):
                    raise AssertionError((t, policy, value, total))
                checks += 1
            endpoint_only += sum(v != curve[i-1][-1] and v != curve[i+1][-1]
                                 for i, (a, b, v) in enumerate(curve) if a == b and 0 < i < len(curve)-1)
    return {"instances": trials, "seed": seed, "queries_per_instance": 3, "reference_states": 2,
            "point_or_cell_checks": checks, "isolated_point_changes": endpoint_only, "disagreements": 0}


if __name__ == "__main__":
    print(json.dumps({"sweep": check_curve(), "packing": check_packings()}, indent=2))

