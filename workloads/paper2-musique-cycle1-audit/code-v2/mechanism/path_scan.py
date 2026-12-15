"""Nominal score paths. Standard library only. No references, annotations or pair identifiers."""
from collections import defaultdict
from fractions import Fraction as Q
from itertools import combinations
import re
import unicodedata

STOP = frozenset("""
a an the what which who whose where when how why whom did do does is be was were
are been being of to by for as in from and or at that with this it on has have had
""".split())


def features(*fields):
    singles, pairs = set(), set()
    for field in fields:
        clean = re.sub(r"#\d+", " ", unicodedata.normalize("NFC", field).casefold())
        words = [t for t in re.findall(r"[^\W_]+", clean) if t not in STOP]
        singles.update(words)
        pairs.update(zip(words, words[1:]))
    return singles, pairs


def lines(case):
    if set(case) != {"id", "question", "steps", "pool"} or not 1 <= len(case["pool"]) <= 20:
        raise ValueError("expect only answer-free data in an admissible pool")
    docs = {}
    for key, doc in sorted(case["pool"].items()):
        if set(doc) != {"title", "body"}:
            raise ValueError("unexpected passage field")
        docs[key] = features(doc["title"], doc["body"])
    q = (features(case["question"])[0], features(case["question"], *case["steps"])[1])
    weights = [{t:1+sum(t not in doc[d] for doc in docs.values()) for t in terms}
               for d, terms in enumerate(q)]
    return {k:tuple(Q(sum(w[x] for x in (doc[i] & q[i])), sum(w.values()) or 1)
                    for i, w in enumerate(weights)) for k, doc in docs.items()}


DOMAIN = (Q(1, 2), Q(2))


def enumerate_sets(scores, r):
    """All sets, including losers. One exchange is sufficient for additive fixed size."""
    keys = tuple(sorted(scores))
    if type(r) is not int or not 1 <= r <= len(keys):
        raise ValueError("invalid size")
    if any(type(x) not in (int, Q) for line in scores.values() for x in line):
        raise ValueError("exact coefficients only")
    rule = {}
    for i, (a, b) in scores.items():
        rule[i] = {}
        for j, (c, d) in scores.items():
            if a == c:
                rule[i][j] = DOMAIN if b >= d else None
            elif a > c:
                rule[i][j] = (Q(d-b, a-c), DOMAIN[1])
            else:
                rule[i][j] = (DOMAIN[0], Q(d-b, a-c))

    def band(ids):
        lo, hi = DOMAIN
        for i in ids:
            for j, side in rule[i].items():
                if j in ids or side == DOMAIN:
                    continue
                if side is None:
                    return None
                lo, hi = max(lo, side[0]), min(hi, side[1])
                if lo > hi:
                    return None
        return lo, hi

    for ids in combinations(keys, r):
        yield ids, sum(scores[i][0] for i in ids), sum(scores[i][1] for i in ids), band(ids)


def atoms(bands):
    """Singletons alternate with open gaps. All input bands are closed."""
    start, end = defaultdict(set), defaultdict(set)
    for key, (lo, hi) in bands.items():
        if not DOMAIN[0] <= lo <= hi <= DOMAIN[1]:
            raise ValueError("band outside domain")
        start[lo].add(key)
        end[hi].add(key)
    live, trace = set(), []
    prev = DOMAIN[0]
    for t in sorted(set(DOMAIN) | start.keys() | end.keys()):
        if t != prev:
            trace.append((prev, t, sorted(live)))
        live.update(start[t])
        trace.append((t, t, sorted(live)))
        live.difference_update(end[t])
        prev = t
    if not all(row for _, _, row in trace):
        raise ValueError("uncovered atom")
    return trace


def select(trace):
    singles = list(dict.fromkeys(row[0] for _, _, row in trace if len(row) == 1))
    if len(singles) > 4:
        return [singles[i*(len(singles)-1)//3] for i in range(4)]
    active = defaultdict(set)
    for i, (_, _, row) in enumerate(trace):
        for key in row:
            active[key].add(i)
    covered = set().union(*(active[x] for x in singles))
    left = active.keys() - set(singles)
    while len(singles) < 4 and left:
        k = min(left, key=lambda x:(-len(active[x]-covered), -len(active[x]), x))
        singles.append(k)
        covered.update(active[k])
        left.remove(k)
    return singles
