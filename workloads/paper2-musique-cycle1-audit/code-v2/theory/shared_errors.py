"""Finite separating probabilities for a single shared source-error vector.

The DP counts ordered pairs (selected block, remaining block). Prefixes
are processed high to low. Python integers preserve ties and endpoint cases.
"""
from collections import deque
from fractions import Fraction
from math import comb


def _insert(hull, m, b, j):
    # Maximize m*x+b for nondecreasing x, inserting nondecreasing slopes.
    if hull and hull[-1][0] == m:
        if hull[-1][1] >= b:
            return
        hull.pop()
    while len(hull) > 1:
        u, v, _ = hull[-2]
        w, z, _ = hull[-1]
        if (v-z)*(m-w) < (z-b)*(w-u):
            break
        hull.pop()
    hull.append((m, b, j))


def factor(n, r, s, k):
    """Return the exact guarantee and an optimal list of high-to-low bucket sizes."""
    if any(type(v) != int or v < 1 for v in (n, r, s, k)) or n < r+s:
        raise ValueError("positive integral source, block and level counts required")
    k = min(k, n)
    choose = [comb(i, r) for i in range(n+1)]
    rest = [comb(n-i, s) for i in range(n+1)]
    values = [0]
    trace = []
    for j in range(k):
        hull = deque()
        row, parent = [], []
        for a in range(n+1):
            if a < len(values):
                _insert(hull, choose[a], values[a], a)
            x = -rest[a]
            while len(hull) > 1 and (hull[1][0]-hull[0][0])*x >= hull[0][1]-hull[1][1]:
                hull.popleft()
            m, b, predecessor = hull[0]
            row.append(b+(m-choose[a])*x)
            parent.append(predecessor)
        trace.append(parent)
        values = row
    bins = []
    x = n
    for prev in reversed(trace):
        bins.append(x-prev[x])
        x = prev[x]
    return Fraction(values[n], comb(n, r)*comb(n-r, s)), tuple(reversed(bins))



def limiting(r, s, k):
    """Unique continuous optimum via monotone shooting for moderate sizes.

    Returns a floating estimate and partition endpoints, not an interval proof.
    For k=1 no strict separation is possible. K=2 is the binary cut limit.
    """
    from math import expm1, log1p, fsum

    if any(type(v) != int or v < 1 for v in (r, s, k)):
        raise ValueError("positive block sizes and levels required")
    if k == 1:
        return 0., (0., 1.)

    def shoot(x):
        cuts = [0., x]
        v = 1.
        for i in range(1, k):
            if not 0 < x < 1:
                return None
            g = (s/r) * x/(1-x) * v
            if g >= 1:
                return None
            if i < k-1:
                step = (1-x)*(-expm1(log1p(-g)/s))
                v = -expm1(-r*log1p(step/x))
                x += step
                cuts.append(x)
        return (*cuts, 1.)

    lo, hi = 0., 1.
    solution = None
    for _ in range(100):
        x = (lo+hi)/2
        if x <= lo or x >= hi:
            break
        trial = shoot(x)
        if trial is None:
            hi = x
        else:
            lo, solution = x, trial
    if solution is None or any(a >= b for a, b in zip(solution, solution[1:])):
        raise ArithmeticError("resolution exhausted")
    result = fsum((b**r-a**r)*(1-b)**s for a, b in zip(solution, solution[1:]))
    return result, solution



def dense_bounds(r, s, ratio, cells=1024):
    """Darboux brackets for the large-pool correction at k/n -> ratio.

    Each scalar dual uses extrema of the polynomial on each subinterval.
    Outputs are floating point evaluations of analytic brackets, not
    interval arithmetic. Use moderate r,s and a fixed positive ratio.
    """
    import numpy as np
    if not 0 < ratio <= 1 or min(r, s, cells) < 1:
        raise ValueError("positive dimensions and a ratio at most one required")
    if ratio == 1:
        return 0., 0.
    grid = np.linspace(0., 1., cells+1)

    def weight(x):
        return r*s * x**(r-1) * (1-x)**(s-1)

    edges = weight(grid)
    low = np.minimum(edges[:-1], edges[1:])
    peak = (r-1)/(r+s-2) if r+s > 2 else .5
    high = weight(np.clip(peak, grid[:-1], grid[1:]))

    def dual(grid_weights):
        g = grid_weights[grid_weights > 0]
        a = 0.
        b = max(1., float(np.max(grid_weights)))*(1+2/ratio)/ratio
        best = 0.
        for _ in range(90):
            z = .5*(a+b)
            # The adjacent-size switch occurs at z=g*d*(d+1)/2.
            d = np.maximum(1., np.ceil(np.sqrt(.25 + 2*z/g)-.5))
            val = np.sum(g*(d-1)/2+z/d)/cells-z*ratio
            best = max(best, float(val))
            if (1/d).sum()/cells > ratio:
                a = z
            else:
                b = z
        return best

    return dual(low), dual(high)
