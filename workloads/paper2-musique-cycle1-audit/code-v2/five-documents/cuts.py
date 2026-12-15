"""Finite lower certificates. All checks use unbounded integers and rational comparisons."""
from fractions import Fraction as F
from itertools import permutations

PERMS = tuple(permutations(range(5)))
STRINGS = tuple("".join(map(str,p)) for p in PERMS)
ACTIVE = ("20431","32014","23014","04213","02341","04231")
INACTIVE = ("40213","32104","20341","02431","31204")
CUTOFF = F(5934,25)  # 237.36


def require(ok, why):
    if not ok:
        raise ValueError(why)


def parse(order):
    require(isinstance(order,str) and sorted(order)==list("01234"), "invalid order")
    return tuple(map(int,order))


def step(order, y):
    p = parse(order)
    w = [0]*5
    for i, a in enumerate(y):
        w[p[i]] -= a
        w[p[i+1]] += a
    return w


def order_ray(order, y):
    require(len(y)==4 and all(type(a) is int and a>=0 for a in y), "invalid tail")
    return step(order,y), (2*sum(y))**2 + sum((3+2*i)*a for i,a in enumerate(y))**2


def point_ray(w):
    require(len(w)==5 and all(type(a) is int for a in w), "invalid PSD ray")
    return w, 0


def bound(rows):
    numerator = sum(b for w,b in rows)
    terms = sum(abs(sum(w[i]*w[j] for w,b in rows)) for i in range(5) for j in range(5))
    require(terms>0, "empty bound")
    return F(numerator,terms)


def color(order):
    return tuple(sorted(order[1::2]))


def checked_row(rows):
    parts, orders = [], set()
    for name, ray in rows:
        if name==".":
            parts.append(point_ray(ray))
        else:
            parts.append(order_ray(name,ray))
            orders.add(name)
    require(len({color(o) for o in orders})==len(orders), "two orders for one query")
    b = bound(parts)
    require(b>CUTOFF, "insufficient bound")
    return tuple(sorted(orders)), b


def read_proofs():
    import json
    from pathlib import Path
    return [checked_row(json.loads(row)) for row in
            Path(__file__).with_name("obstructions.jsonl").read_text().splitlines()]
