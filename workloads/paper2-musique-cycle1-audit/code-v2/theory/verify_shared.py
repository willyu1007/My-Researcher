"""Direct, independent checks for the common-source penalty. No natural query outputs."""
from fractions import Fraction
from itertools import combinations, product
from math import comb, fsum
import json
import numpy as np
from scipy.special import beta, betaincinv

from shared_errors import factor


def brute(n, r, s, k):
    """Build every ordered block pair, evaluate all shared k-level assignments."""
    targets = [(a, b) for a in combinations(range(n), r)
               for b in combinations(sorted(set(range(n))-set(a)), s)]
    # Direct score of the one bad evidence set relative to every possible
    # replacement. The nominal bias is one. A tie allows the bad set.
    assignments = np.array(list(product(range(k), repeat=n)), dtype=int)
    winners = np.zeros(len(assignments), dtype=int)
    for a, b in targets:
        winners += assignments[:, a].min(axis=1) >= assignments[:, b].max(axis=1) + 1
    return Fraction(int(winners.max()), len(targets))


def quadratic(n, r, s, k):
    """Plain DP, all ordered breakpoints, no hull elimination."""
    dp = [0]
    for _ in range(k):
        dp = [max(dp[t] + (comb(a, r)-comb(t, r))*comb(n-a, s)
                  for t in range(min(a+1, len(dp)))) for a in range(n+1)]
    return Fraction(dp[n], comb(n, r)*comb(n-r, s))


def lower_limit(r, s, k):
    """Attained lower bound at equal masses of the square-root density."""
    x = betaincinv((r+1)/2, (s+1)/2, np.linspace(0, 1, k+1))
    return fsum((b**r-a**r)*(1-b)**s for a, b in zip(x, x[1:]))



def run():
    from shared_errors import limiting, dense_bounds
    small = cases = dp = 0
    for n in range(2, 8):
        for r in range(1, n):
            for s in range(1, n-r+1):
                for k in range(2, min(n, 4)+1):
                    score, bins = factor(n, r, s, k)
                    if score != brute(n, r, s, k) or sum(bins) != n:
                        raise ArithmeticError(("direct", n, r, s, k, score))
                    small += 1
                    cases += k**n

    for n in (5, 8, 12, 16, 21, 34):
        for r in range(1, min(n, 7)):
            for s in range(1, min(8, n-r+1)):
                for k in sorted({1, 2, 3, n//2, n-r-s+1, n-r-s+2, n}):
                    rate, bins = factor(n, r, s, k)
                    prev = 0
                    count = 0
                    for t in bins:
                        count += (comb(prev+t, r)-comb(prev, r))*comb(n-prev-t, s)
                        prev += t
                    if (rate != quadratic(n, r, s, k)
                            or rate != Fraction(count, comb(n, r)*comb(n-r, s))
                            or (rate == Fraction(1, comb(r+s, r))) != (k >= n-r-s+2)):
                        raise ArithmeticError(("count", n, r, s, k, rate))
                    dp += 1

    profiles = []
    max_stationary_error = 0.
    for r, s in [(1, 1), (2, 1), (2, 2), (2, 4), (3, 3), (2, 18), (4, 16)]:
        z = 1 / comb(r+s, r)
        constant = float(r*s/2 * beta((r+1)/2, (s+1)/2)**2)
        for k in [2, 3, 4, 8, 16, 64, 256]:
            p, levels = limiting(r, s, k)
            rev, _ = limiting(s, r, k)
            simple = lower_limit(r, s, k)
            if min(p-simple, p-z+constant/k, z-p) < -1e-10 or abs(rev-p) > 1e-10:
                raise ArithmeticError(("limits", r, s, k, simple, p, rev))
            for a, b, c in zip(levels, levels[1:], levels[2:]):
                error = abs(r*b**(r-1)*((1-b)**s-(1-c)**s)-s*(1-b)**(s-1)*(b**r-a**r))
                max_stationary_error = max(max_stationary_error, error)
            profiles.append({"sizes": [r, s], "levels": k, "limit": p, "k_loss": k*(z-p),
                             "asymptotic_coefficient": constant})
    if max_stationary_error > 1e-10:
        raise ArithmeticError(max_stationary_error)
    dense = []
    for r, s in [(1, 1), (2, 2), (2, 4), (3, 3)]:
        for ratio in [.25, .5, .75]:
            lo, hi = dense_bounds(r, s, ratio, 4096)
            vals = []
            for n in [60, 240, 960]:
                v = n*(1 / comb(r+s, r) - float(factor(n, r, s, round(n*ratio))[0]))
                vals.append(v)
            dense.append({"sizes": [r, s], "ratio": ratio, "n60_240_960": vals,
                          "limit_bracket": [lo, hi]})
    return {"exact_small_cases": small, "shared_assignments": cases,
            "count_checks": dp, "exact_discrepancies": 0, "density_checks": len(profiles),
            "maximum_stationarity_residual": max_stationary_error, "continuous": profiles,
            "joint_limit_examples": dense, "quadrature_bins": 4096}


if __name__ == "__main__":
    print(json.dumps(run(), indent=2, allow_nan=False))
