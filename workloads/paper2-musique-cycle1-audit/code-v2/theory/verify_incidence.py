"""Check orientation, simultaneous placement and the finite cover dual by enumeration."""
import json
from itertools import combinations, product
import numpy as np
from scipy.optimize import linprog
from incidence import place, loss_fraction, forest_potential


def direct(requests, k):
    vertices = sorted(set().union(*(set(U) | set(V) for U, V in requests)))
    masks = set()
    for labels in product(range(k), repeat=len(vertices)):
        x = dict(zip(vertices, labels))
        ok = tuple(int(min(x[i] for i in U) > max(x[j] for j in V)) for U, V in requests)
        masks.add(ok)
    covered = np.array(sorted(masks), float)
    want = -np.ones(len(requests))
    # Fractional cover of the requests by actual labelings, without graph constraints.
    sol = linprog(np.ones(len(covered)), A_ub=-covered.T, b_ub=want)
    if not sol.success:
        raise ArithmeticError(sol.message)
    return 1/sol.fun, tuple([1]*len(requests)) in masks, k**len(vertices)


def check():
    examples = [
        ("chain", [(0, 1), (1, 2), (2, 3), (3, 4)], 4),
        ("star", [(0, j) for j in range(1, 5)], 2),
        ("mixed", [(0, 1, 2), (2, 3), (3, 4, 5)], 3),
        ("repeated", [(0, 1, 2), (0, 1, 2)], None),
        ("cycle", [(0, 1), (1, 2), (2, 0)], None)]
    rows = []
    count = trials = 0
    worst = 0.
    for name, pools, length in examples:
        possibilities = [[(U, tuple(set(p)-set(U))) for j in range(1, len(p))
                          for U in combinations(p, j)] for p in pools]
        for k in range(2, 5):
            low = 1.
            for requests in product(*possibilities):
                fraction, all_possible, cost = direct(requests, k)
                trials += cost
                count += 1
                worst = max(worst, abs(loss_fraction(requests, k)-fraction))
                if (place(requests, k) is not None) != all_possible:
                    raise ArithmeticError("height equivalence")
                if length is not None:
                    z = forest_potential(requests)
                    for U, V in requests:
                        wins = sum(min((z[i]+s) % k for i in U) > max((z[j]+s) % k for j in V)
                                   for s in range(k))
                        if wins != k-1:
                            raise ArithmeticError("incorrect cyclic shift")
                low = min(low, fraction)
            if length is not None:
                worst = max(worst, abs(low-(1-1/k if length >= k else 1.)))
            elif low > 1-1e-8:
                raise ArithmeticError("cycle obstruction missed")
            rows.append(dict(pools=name, levels=k, worst=low))
    if worst > 1e-7:
        raise ArithmeticError(worst)
    return dict(request_collections=count, assignments=trials, max_error=worst, examples=rows)


if __name__ == "__main__":
    print(json.dumps(check(), allow_nan=False, indent=2))
