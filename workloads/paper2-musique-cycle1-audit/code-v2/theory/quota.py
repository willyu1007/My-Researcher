"""Full additive top-r lists. All optimization variables live on sources."""
import numpy as np


def robust_gap(scores, m, r, d, eta):
    """First m items are witnesses. Good sets contain at least d of them."""
    a = np.asarray(scores, dtype=float)
    if (a.ndim != 1 or not np.isfinite(a).all() or not 1 <= d <= min(m, r)
            or len(a)-m < r-d+1 or not 0 <= eta < np.inf):
        raise ValueError("both decision classes must be feasible")
    high = np.r_[0., np.cumsum(np.sort(a[:m])[::-1]-eta)]
    low = np.r_[0., np.cumsum(np.sort(a[m:])[::-1]+eta)]
    k = np.arange(max(0, r-len(a)+m), min(r, m)+1)
    values = high[k]+low[r-k]
    return float(max(values[k >= d])-max(values[k < d]))


def quota_path(n, r, d, rho, eta=.3, gamma=.75, delta=.25, A=1., C=6.):
    """A staggered window of each color for every admissible start, ghost endpoints allowed."""
    from math import sqrt, expm1
    from frontier import optimal_axis, _integral, _axis_norm, _log_remainder
    if (not all(type(v) is int for v in (n, r, d)) or n < 1 or not 1 <= d <= r
            or min(delta, eta) < 0 or gamma <= 0 or not np.isfinite([gamma, delta, eta]).all()):
        raise ValueError("invalid sizes or margin")
    p, s = optimal_axis(A, C, rho), r-d+1
    integral, N = _integral(A, C, p), _axis_norm(p, rho)
    h = integral / n

    def site(j):
        return A + (1+p*A)*np.expm1(p*h*j)/p

    def drop(length):
        # P minus the chord just outside its interval. Affine translations cancel.
        b = p*h*(length-1)
        def gap(x):
            if not b:
                return _log_remainder(x) / p**2
            return (b*_log_remainder(x)-x*_log_remainder(b))/(expm1(b)*p**2)
        return min(gap(-p*h/2), gap(b+p*h/2))

    beta = (gamma+delta)/(drop(d)+drop(s))
    offset = gamma-beta*drop(s)

    def chords(starts, length):
        b = p*h*(length-1)
        slopes = -beta * (b/expm1(b) if b else 1.) / (p*(1+p*A)*np.exp(p*h*starts))
        return np.column_stack((slopes, -beta*h*starts/p - slopes*site(starts)))

    valid = chords(np.arange(1-d, n+1), d)
    valid[:, 1] += offset+2*eta
    invalid = chords(np.arange(1-s, n)+.5, s)
    shift = chords(np.array([0, n]), 1).mean(axis=0)
    items = np.vstack((valid, invalid))-shift
    scale = sqrt((1-rho)*(1+rho))
    heads = np.array([[1., 0.], [rho, scale]])
    vectors = np.column_stack((items[:, 0], (items[:, 1]-rho*items[:, 0])/scale))
    radius = np.linalg.norm(vectors, axis=1).max()
    lower = max(0., 4*(gamma+delta)*n*n/integral-2*p*eta*(r-d))/(2*r*N)
    return dict(items=items, heads=heads, vectors=vectors, radius=float(radius), lower=lower,
                z=site(np.arange(n+1)), y=site(np.arange(n)+.5), m=len(valid),
                limit=2*(gamma+delta)/(r*N*integral), beta=beta, alpha=offset,
                drops=(drop(d), drop(s)), axis=p)


def few_items(n, r, eta=.3, gamma=.75, delta=.25):
    """Exact item minimum for the one-hit readout. No norm limit in this problem."""
    if (type(n) is not int or type(r) is not int or min(n, r) <= 0 or gamma <= 0
            or min(eta, delta) < 0):
        raise ValueError("invalid sizes or margin")
    jump = 4*r*(gamma+delta)
    # Shift all integer sites one unit right to keep the deployed interval positive.
    breaks = np.arange(0, n+r+1, r)+.5

    def phi(t):
        return jump*np.maximum(t[:, None]-breaks, 0.).sum(axis=1)

    start = np.arange(1., n+2., r)
    slopes = jump*(1+np.arange(len(start)))
    valid = np.column_stack((slopes, phi(start)+2*eta-slopes*start))
    left = np.arange(2.-r, n+1.)
    slopes = (phi(left+r)-phi(left))/r
    rivals = np.column_stack((slopes, phi(left)-gamma-slopes*left))
    return dict(m=len(valid), items=np.vstack((valid, rivals)), z=np.arange(1., n+2.),
                y=np.arange(n)+1.5)

def cover_loss(scores, groups, r):
    """Fixed-score regret of covering every disjoint group. Small groups only."""
    from itertools import combinations
    from collections import defaultdict
    a = np.asarray(scores, dtype=float)
    flat = [i for group in groups for i in group]
    if (not 1 <= len(groups) <= r <= len(a) or any(not g for g in groups)
            or len(set(flat)) != len(flat) or not set(flat) <= set(range(len(a)))
            or not np.isfinite(a).all()):
        raise ValueError("expected disjoint nonempty groups, feasible capacity and finite values")
    best = [max(group, key=lambda j: a[j]) for group in groups]
    rest = sorted(set(range(len(a)))-set(best), key=lambda j: -a[j])
    top = sum(sorted(a, reverse=True)[:r])
    loss = top - sum(a[best+rest[:r-len(groups)]])
    bins = defaultdict(float)
    levels = np.unique(a)
    for lo, hi in zip(levels, levels[1:]):
        J = tuple(j for j, index in enumerate(best) if a[index] <= lo)
        deficit = max(0, min(r, int((a >= hi).sum())) + len(J) - r)
        if deficit:
            bins[J] += (hi-lo)*deficit
    quotas = {}
    for d in range(1, len(groups)+1):
        for J in combinations(range(len(groups)), d):
            union = set().union(*(groups[j] for j in J))
            need = sorted(union, key=lambda j: -a[j])[:d]
            rest = sorted(set(range(len(a)))-set(need), key=lambda j: -a[j])
            quotas[J] = float(top - sum(a[need+rest[:r-d]]))
    return dict(loss=float(loss), quotas=quotas, bins=dict(bins))


def nested(n, r, rho, eta=.3, gamma=.75, delta=.25, A=1., C=6.):
    """One-hit minimum size and leading minimum source radius simultaneously."""
    from math import sqrt, expm1
    from frontier import optimal_axis, _integral, _axis_norm
    if (type(n) is not int or type(r) is not int or min(n, r) < 1
            or gamma <= 0 or min(eta, delta) < 0):
        raise ValueError("invalid sizes or margins")
    p = optimal_axis(A, C, rho)
    integral, N = _integral(A, C, p), _axis_norm(p, rho)
    tau, h = gamma+delta, integral/n
    beta = 4*tau/(r*h*h)

    def site(j):
        return A + (1+p*A)*np.expm1(p*h*j)/p

    def tangent(t):
        slope = -beta/(p*(1+p*t))
        return np.array([slope, -beta*np.log1p(p*t)/p**2-t*slope])

    active = (tangent(A)-tangent(C))/2
    valid, rivals = [], []
    for j in range((n+r-1)//r+1):
        x = j*r-.5
        z = site(x)
        w = (1+p*A)*np.exp(p*h*x)
        windows = []
        jump = 0.
        for a in range(r):
            u = p*h*(a+.5)
            left = -w*expm1(-u)/p
            right = w*expm1(u)/p
            first = w*np.exp(-u)*expm1(p*h/2)/p
            last = -w*np.exp(u)*expm1(-p*h/2)/p
            jump = max(jump, tau*(left+right)/min(right*first, left*last))
            windows.append((a, left, right))
        change = jump*np.array([1., -z])
        previous = active-change if j == 0 else active
        if j:
            active = previous+change
        if j*r <= n:
            valid.append(active+np.array([0., 2*eta]))
        for a, left, right in windows:
            if j*r+a >= 1 and j*r-a <= n:
                # Use the closer endpoint representation to avoid numerical cancellation.
                if right >= left:
                    chord = active-jump*left/(left+right)*np.array([1., -(z+right)])
                else:
                    chord = previous+jump*right/(left+right)*np.array([1., -(z-left)])
                rivals.append(chord-np.array([0., gamma]))
    items = np.vstack((valid, rivals))
    scale = sqrt((1-rho)*(1+rho))
    heads = np.array([[1., 0.], [rho, scale]])
    vectors = np.column_stack((items[:, 0], (items[:, 1]-rho*items[:, 0])/scale))
    radius = np.linalg.norm(vectors, axis=1).max()
    lower = max(0., 4*tau*n*n/integral-2*p*eta*(r-1))/(2*r*N)
    return dict(items=items, heads=heads, vectors=vectors, radius=float(radius), lower=lower,
                z=site(np.arange(n+1)), y=site(np.arange(n)+.5), m=len(valid),
                limit=2*tau/(r*N*integral), axis=p)
