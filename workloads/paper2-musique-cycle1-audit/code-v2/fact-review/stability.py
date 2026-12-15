"""Cost to make a strict return possible, with immutable structural failures."""
from itertools import combinations


def least_changes(rows, known, forced):
    present = set().union(*rows)
    if (not set(known)<=present or not all(rows) or any(type(v) is not bool for v in known.values())
            or any(known.get(x) is not False for x in forced)):
        raise ValueError("incoherent candidate constraints")
    high = {k for k,v in known.items() if v}
    low = set(known)-high
    best = None
    for a,b,c in combinations(range(len(rows)),3):
        need = set(rows[a]).union(rows[c])
        avoid = set(rows[b])
        if not need.isdisjoint(avoid | forced):
            continue
        edits = sorted(need & low | avoid & high)
        if best is None or len(edits)<best["cost"]:
            best = dict(cost=len(edits),triple=[a,b,c],change=edits)
    return best


def analyze(rows, observed):
    from fact_cases import HERE  # installs the pinned sibling module search path
    from decisions import certify
    forced = {k for k,item in observed.items() if item["forced"]}
    fixed = dict(unconstrained={},mechanical={x:False for x in forced})
    for label in ("exact","semantic","guarded"):
        fixed[label] = {x:v[label] for x,v in observed.items() if v[label] is not None}
    fixed["free_disputes"] = {x:t for x,t in fixed["guarded"].items()
                               if x in forced or not observed[x]["disputed"]}
    result = {name:certify(rows,facts) for name,facts in fixed.items()}
    best = least_changes(rows,fixed["guarded"],forced)
    if (best is not None) != result["mechanical"]["possible"] or (
            best is not None and best["cost"]==0) != result["guarded"]["possible"]:
        raise ValueError("path and sensitivity disagree")
    return dict(result,distance=best)
