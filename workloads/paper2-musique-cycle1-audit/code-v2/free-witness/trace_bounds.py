"""Exact offline diagnostics for a frozen affine trace and a common reference.
Only int or Fraction coefficients. Closed domain, strict near band for m>0.
No selection, provider, IO, experiment, sampling or reference construction.
"""
from fractions import Fraction as F
from itertools import combinations
from math import lcm
from typing import NamedTuple


class Band(NamedTuple):
    lo: F
    hi: F
    left: bool
    right: bool

    def has(self, t):
        return (t > self.lo or self.left and t == self.lo) and (
            t < self.hi or self.right and t == self.hi)


def _exact(x):
    if type(x) not in (int, F):
        raise ValueError("pass exact integers or fractions, including decimal strings via Fraction")
    return F(x)


def _parameters(domain, eta, margin):
    lo, hi = map(_exact, domain)
    eta, margin = map(_exact, (eta, margin))
    if not 0 < lo <= hi or min(eta, margin) < 0:
        raise ValueError("positive closed interval and nonnegative radius and margin required")
    return Band(lo, hi, True, True), eta, margin


def _line(x):
    a, b = x
    return _exact(a), _exact(b)


def _list(entries):
    if not entries:
        raise ValueError("empty trace")
    for s in entries:
        if (type(s) is not tuple or not s or any(type(i) is not int or i < 0 for i in s)
                or s != tuple(sorted(set(s)))):
            raise ValueError("use sorted distinct integer source indices per set")
    return {s: _line(line) for s, line in entries.items()}


def _clip(band, a, b, strict):
    """Intersect the current band with a*t+b < 0, or <= 0."""
    if not a:
        return band if b < 0 or (not strict and b == 0) else None
    x = -b/a
    lo, hi, left, right = band
    if a > 0:
        if x < hi:
            hi, right = x, not strict
        elif x == hi:
            right = right and not strict
    else:
        if x > lo:
            lo, left = x, not strict
        elif x == lo:
            left = left and not strict
    if lo < hi or lo == hi and left and right:
        return Band(lo, hi, left, right)
    return None


def near_list(entries, domain, eta, margin):
    """General fixed list, including non-additive set coefficients. No labels consumed."""
    start, eta, margin = _parameters(domain, eta, margin)
    entries = _list(entries)
    sets = {s: set(s) for s in entries}
    out = {}
    for s, (a, b) in entries.items():
        band = start
        for t, (c, d) in entries.items():
            band = _clip(band, c-a, d-b-eta*len(sets[s] ^ sets[t])-margin, margin > 0)
            if band is None:
                break
        if band is not None:
            out[s] = band
    return out



def near_additive(items, r, domain, eta, margin):
    """Exact grid of all possible item crossings, then convex search for each candidate.
    Returns bands only for sets needing a label. Complete size-r subsets only.
    """
    start, eta, margin = _parameters(domain, eta, margin)
    if type(r) is not int or not 1 <= r <= len(items):
        raise ValueError("invalid r")
    coeff = [_line(x) for x in items]
    scale = lcm(eta.denominator, margin.denominator,
                *(v.denominator for row in coeff for v in row))
    coeff = [(int(a*scale), int(b*scale)) for a, b in coeff]
    bump = int(2*eta*scale)
    threshold = int(margin*scale)
    knots = {start.lo, start.hi}
    for (a, b), (c, d) in combinations(coeff, 2):
        if a == c:
            continue
        for e in (-bump, 0, bump):
            x = F(d-b+e, a-c)
            if start.lo < x < start.hi:
                knots.add(x)
    knots = sorted(knots)
    table = [([a*t.numerator+b*t.denominator for a, b in coeff], t.denominator)
             for t in knots]

    def interval(ids):
        vals = {}

        def f(k):
            if k not in vals:
                raw, den = table[k]
                scores = raw.copy()
                target = 0
                for j in ids:
                    scores[j] += den*bump
                    target += scores[j]
                actual = sum(sorted(scores, reverse=True)[:r])-target
                vals[k] = F(actual-den*threshold, den)
            return vals[k]

        def inside(k):
            return f(k) < 0 if threshold else f(k) <= 0

        def root(i, j):
            return knots[i]-f(i)*(knots[j]-knots[i])/(f(j)-f(i))

        last = len(knots)-1
        lo, hi = 0, last
        while lo < hi:
            k = (lo+hi)//2
            if f(k) <= f(k+1):
                hi = k
            else:
                lo = k+1
        pivot = lo
        if not inside(pivot):
            return None
        lo, hi = 0, pivot
        while lo < hi:
            k = (lo+hi)//2
            if inside(k):
                hi = k
            else:
                lo = k+1
        left = lo
        lo, hi = pivot, last
        while lo < hi:
            k = (lo+hi+1)//2
            if inside(k):
                lo = k
            else:
                hi = k-1
        right = hi
        return Band(root(left-1, left) if left else knots[0],
                    root(right, right+1) if right < last else knots[last],
                    not left or not threshold, right == last or not threshold)

    out = {}
    for ids in combinations(range(len(items)), r):
        band = interval(ids)
        if band is not None:
            out[ids] = band
    return out



def _adverse(lines, good, start, eta, margin):
    """Some error permits a bad set above every good set by at least m."""
    out = []
    for s, (a, b) in lines.items():
        if good[s]:
            continue
        region = start
        for u, (c, d) in lines.items():
            if not good[u]:
                continue
            region = _clip(region, c-a, d-b+margin-eta*len(set(s) ^ set(u)), False)
            if region is None:
                break
        if region is not None:
            out.append(region)
    return out


def _states(relevant, labels, lines, domain, eta, margin, with_adverse):
    start, eta, margin = _parameters(domain, eta, margin)
    if any(x is not None and type(x) is not bool for x in labels.values()):
        raise ValueError("labels must be True, False, or None")
    grades = {s: labels.get(s) for s in relevant}
    missing = {s for s in grades if grades[s] is None}
    ranges = []
    if with_adverse:
        for flag in (True, False):
            complete = {s: (flag if s in missing else y) for s, y in grades.items()}
            ranges.append(_adverse(lines, complete, start, eta, margin))
    # Sweep point atoms and intervening open atoms separately. Track counts
    # rather than every active ID to avoid a quadratic scan of tied intervals.
    from collections import defaultdict
    events = defaultdict(list)
    events[start.lo]
    events[start.hi]

    def add(band, k):
        events[band.lo].append((k, int(band.left), 1))
        events[band.hi].append((k, -int(not band.right), -1))
    for s, band in relevant.items():
        add(band, {True: 0, False: 1, None: 2}[grades[s]])
    for j, adverse in enumerate(ranges, 3):
        for band in adverse:
            add(band, j)

    def record(band, counts):
        g, b, u, lo, hi = counts
        if min(counts) < 0 or not g+b+u:
            raise ArithmeticError("invalid active set")
        return dict(band=band, supported=g, opposed=b, unknown=u,
                    all_good=(not (b+u), not b), all_bad=(not (g+u), not g),
                    some_bad=(bool(lo), bool(hi)) if with_adverse else None)

    out = []
    before = [0]*5
    prev = None
    for x in sorted(events):
        if prev is not None:
            out.append(record(Band(prev, x, False, False), before))
        point = before.copy()
        for k, at, diff in events[x]:
            point[k] += at
            before[k] += diff
        out.append(record(Band(x, x, True, True), point))
        prev = x
    if any(before):
        raise ArithmeticError("unclosed sweep")
    return out


def trace(entries, labels, domain, eta, margin, *, with_adverse=True):
    """General frozen list. Positive m uses >=m. At m=0 require strict wins.
    Each flag is (certain, possible) under all independent unknown completions.
    A bad tie counts for some_bad when m=0.
    """
    entries = _list(entries)
    if not set(labels) <= entries.keys():
        raise ValueError("foreign label")
    relevant = near_list(entries, domain, eta, margin)
    return _states(relevant, labels, {s: entries[s] for s in relevant},
                   domain, eta, margin, with_adverse)


def trace_additive(items, r, labels, domain, eta, margin, *, with_adverse=False):
    """Use with_adverse only if pairwise work on the retained sets is affordable."""
    relevant = near_additive(items, r, domain, eta, margin)
    if not set(labels) <= relevant.keys():
        raise ValueError("provide only requested references")
    lines = {}
    if with_adverse:
        lines = {s: tuple(map(sum, zip(*(_line(items[j]) for j in s)))) for s in relevant}
    return _states(relevant, labels, lines, domain, eta, margin, with_adverse)


def locate(rows, t):
    t = _exact(t)
    out = [item for item in rows if item["band"].has(t)]
    if len(out) != 1:
        raise ValueError("outside domain or malformed partition")
    return out[0]

def reference_cores(entries, domain, eta, margin):
    """Both quantifier orders, for small lists only.

    Each minimal clause is a set of candidate IDs. A fixed desired witness exists
    iff at least one clause has only desired labels. The intersection of clauses
    needs only desired labels for a response to each possible error. No labels
    are read here. Sets are independent reference variables.
    """
    start, eta, margin = _parameters(domain, eta, margin)
    entries = _list(entries)
    keys = list(entries)
    source = {s: set(s) for s in keys}
    xs = {start.lo, start.hi}
    bands = []
    for s, (a, b) in entries.items():
        row = []
        for u, (c, d) in entries.items():
            pen = eta*len(source[s] ^ source[u])+margin
            band = _clip(start, a-c, b-d-pen, margin > 0)
            row.append(band)
            if band:
                xs.update((band.lo, band.hi))
        bands.append(row)

    def unpack(mask):
        return frozenset(s for i, s in enumerate(keys) if (mask >> i) & 1)

    points = sorted(xs)
    fixed, response, result = set(), set(), []
    def record(band, t):
        masks = {sum(1 << i for i, q in enumerate(row) if q and q.has(t))
                 for row in bands}
        minimal = []
        for mask in sorted(masks, key=lambda val: (val.bit_count(), val)):
            if not any(mask & old == old for old in minimal):
                minimal.append(mask)
        clauses = tuple(map(unpack, minimal))
        core = frozenset.intersection(*clauses)
        response.update(core)
        fixed.update(*clauses)
        result.append(dict(band=band, minimal=clauses, core=core))

    for j, x in enumerate(points):
        if j:
            prev = points[j-1]
            record(Band(prev, x, False, False), (prev+x)/2)
        record(Band(x, x, True, True), x)
    return dict(response=frozenset(response), fixed=frozenset(fixed), segments=result)

def screen_cost(entries, domain, eta, margin, *, max_pairs):
    """Budgeted exact response bands for arbitrary affine set scores.

    The explicit cap is on pairwise half-line tests after the nominal envelope.
    A capped answer gives bounds on the *count*, with no reference requests.
    """
    from bisect import bisect_left
    if type(max_pairs) is not int or max_pairs < 0:
        raise ValueError("a nonnegative pair-comparison cap is required")
    start, eta, margin = _parameters(domain, eta, margin)
    entries = _list(entries)
    best = {}
    max_size = max(map(len, entries))
    for a, c in entries.values():
        best[a] = max(best.get(a, c), c)
    hull, knots = [], []
    for a, c in sorted(best.items()):
        while hull:
            prev, const = hull[-1]
            crossing = (const-c)/(a-prev)
            if not knots or crossing > knots[-1]:
                break
            knots.pop()
            hull.pop()
        if hull:
            knots.append(crossing)
        hull.append((a, c))
    slopes = [a for a, c in hull]
    left, right = (max(a*t+c for a, c in hull) for t in (start.lo, start.hi))

    def minimum(a, c):
        j = bisect_left(slopes, a)
        if not j or knots[j-1] <= start.lo:
            return left-(a*start.lo+c)
        if knots[j-1] >= start.hi:
            return right-(a*start.hi+c)
        slope, base = hull[j-1]
        return (slope-a)*knots[j-1]+base-c

    def close(d):
        return d < margin if margin else d <= 0

    nominal = 0
    possible, rivals, complete = [], [], {}
    for s, (a, c) in entries.items():
        dist = minimum(a, c)
        nominal += int(close(dist))
        lower = dist-eta*(len(s)+max_size)
        if lower <= 0:
            rivals.append(s)
        if close(lower):
            possible.append(s)
            if close(left-a*start.lo-c) and close(right-a*start.hi-c):
                complete[s] = start
    bound = (len(possible)-len(complete))*len(rivals)
    result = dict(original=len(entries), nominal_count=nominal, possible_count=len(possible),
                  winner_candidates=len(rivals), pair_bound=bound, bands=None)
    if bound > max_pairs:
        return result
    source = {s: set(s) for s in possible}
    for s in possible:
        if s in complete:
            continue
        a, c = entries[s]
        band = start
        for u in rivals:
            p, q = entries[u]
            band = _clip(band, p-a, q-c-eta*len(source[u] ^ source[s])-margin,
                         margin > 0)
            if band is None:
                break
        if band is not None:
            complete[s] = band
    result["bands"] = {s: complete[s] for s in possible if s in complete}
    return result

def trace_bounded(entries, labels, domain, eta, margin, *, max_pairs, with_adverse=False):
    """Recompute the score-only budget, then read only the requested labels."""
    cost = screen_cost(entries, domain, eta, margin, max_pairs=max_pairs)
    result = dict(status="screen_capped", cost=cost, rows=None, adverse_bound=None)
    relevant = cost["bands"]
    if relevant is None:
        return result
    if not set(labels) <= relevant.keys():
        raise ValueError("only requested references allowed")
    result["status"] = "complete"
    active = with_adverse
    if with_adverse:
        n = len(relevant)
        counts = [sum(v is flag for v in labels.values()) for flag in (True, False)]
        extra = sum(z*(n-z) for z in counts)
        result["adverse_bound"] = extra
        if cost["pair_bound"]+extra > max_pairs:
            result["status"] = "adverse_capped"
            active = False
    lines = {s: _line(entries[s]) for s in relevant} if active else {}
    result["rows"] = _states(relevant, labels, lines, domain, eta, margin, active)
    return result
