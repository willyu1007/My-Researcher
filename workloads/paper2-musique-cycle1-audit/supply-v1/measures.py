"""Predeclared screening statistics. No truth or subject-matter claims enter these functions."""
from collections import Counter
from fractions import Fraction
from math import comb


def ratio(a,b):
    return float(a/b) if b else None


def agreement(triples):
    cells = Counter()
    for a,b,wt in triples:
        cells[int(a),int(b)] += Fraction(wt)
    d, b, c, a = [cells[t] for t in ((0,0),(1,0),(0,1),(1,1))]
    n = a+b+c+d
    expected = (a+b)*(a+c)+(d+b)*(d+c)
    return dict(table=[[float(d),float(c)],[float(b),float(a)]],
                agreement=ratio(a+d,n), kappa=ratio(n*(a+d)-expected,n*n-expected),
                positive=ratio(2*a,2*a+b+c), negative=ratio(2*d,2*d+b+c))


def hypergeom(N,n,x,alpha=Fraction(1,80)):
    """Separate exact tails. No replacement, fixed hypothetical labels. Defaults to two strata."""
    if not 0 <= x <= n <= N or not 0<alpha<1:
        raise ValueError("invalid population, count or threshold")
    def lower(k):
        lo,hi=-1,N
        while hi-lo>1:
            m = (lo+hi)//2
            top = sum(comb(m,z)*comb(N-m,n-z) for z in range(k,min(n,m)+1))
            if top * alpha.denominator >= comb(N,n)*alpha.numerator:
                hi = m
            else:
                lo = m
        return hi
    return lower(x),N-lower(n-x)


def decision_pair(a,b,level):
    if level not in ("C","Q"):
        raise ValueError("unknown criterion")
    definite = {"qualified"} | ({"supported_only"} if level=="C" else set())
    tags = [(s or {}).get("tier") for s in (a,b)]
    return (all(x in definite for x in tags),
            any(x in definite or x in (None,"ambiguous","unresolved") for x in tags))


def verify_locations(case, record):
    def visit(node):
        if isinstance(node,list):
            if (len(node)==5 and isinstance(node[0],str) and node[1] in ("body","title")
                    and type(node[2]) is int):
                p,field,l,r,s=node
                raw=case["pool"][p][field]
                if not (type(r) is int and 0<=l<r<=len(raw) and raw[l:r]==s):
                    raise ValueError("locator mismatch")
                yield (p,field,l,r)
            else:
                for x in node:
                    yield from visit(x)
        elif isinstance(node,dict):
            for v in node.values():
                yield from visit(v)
    checked = [len(list(visit(s))) for s in record["steps"]]
    return sum(checked),sum(x>0 for x in checked)


def aggregate(draw,first,second):
    strata = draw["strata"]
    sample = {f"{i:05}":s for i,s in draw["ordered_draw"]}
    unit = {k:Fraction(m["N"],m["n"]) for k,m in strata.items() if m["N"]}
    if any(sum(x==k for x in sample.values())!=m["n"] for k,m in strata.items()):
        raise ValueError("wrong sample size")
    pairs = []
    cross = Counter()
    steps, xrows, coords, tier = (Counter(),Counter()), (Counter(),Counter()), Counter(), (Counter(),Counter())
    missing = 0
    votes = {"Q":[], "C":[], "S":[], "X":[]}
    for pair,label in sample.items():
        summary = Counter()
        for side in ("0","1"):
            k = pair+"."+side
            regs = first.get(k),second.get(k)
            summary["contexts"]+=1
            for target in ("C","Q"):
                lo, hi = decision_pair(*regs,target)
                summary[target+"_both"]+=int(lo)
                summary[target+"_possible"]+=int(hi)
            if not all(regs):
                missing+=1
                continue
            cross[regs[0]["tier"]+"|"+regs[1]["tier"]]+=1
            for z,r in enumerate(regs):
                tier[z][r["tier"]]+=1
            for target in ("C","Q"):
                votes[target].append((*(decision_pair(r,r,target)[0] for r in regs),unit[label]))
            shared_s, shared_x = [],[]
            for a,b in zip(regs[0]["steps"],regs[1]["steps"],strict=True):
                for z,r in enumerate((a,b)):
                    steps[z][r["s"]]+=1
                    xrows[z]["S_with_X"]+=int(bool(r["incompatible"]))
                    xrows[z]["rivals"]+=len(r["incompatible"])
                votes["S"].append((a["s"]=="S",b["s"]=="S",unit[label]))
                votes["X"].append((bool(a["incompatible"]),bool(b["incompatible"]),unit[label]))
                for field,out in (("accepted",shared_s),("incompatible",shared_x)):
                    both_occ = {tuple(l["pins"]["value"]) for l in a[field]} & {
                        tuple(l["pins"]["value"]) for l in b[field]}
                    out.append(bool(both_occ))
                    coords[field+"_both"]+=int(bool(a[field]) and bool(b[field]))
                    coords[field+"_common_value_at_same_offset"]+=int(bool(both_occ))
            summary["same_accepted_occurrence_C"]+=int(all(shared_s))
            summary["same_accepted_and_rival_occurrence_Q"]+=int(all(shared_s) and any(shared_x))
        pairs.append(dict(stratum=label,counts=summary))
    tables = {}
    alpha = Fraction(1,40*len(unit))
    for label, info in strata.items():
        part = [r["counts"] for r in pairs if r["stratum"]==label]
        counts = Counter()
        for name in ("C_both","Q_both","C_possible","Q_possible",
                     "same_accepted_occurrence_C","same_accepted_and_rival_occurrence_Q"):
            counts[name+"_any"] = sum(x[name]>0 for x in part)
            counts[name+"_both_sides"] = sum(x[name]==2 for x in part)
            counts[name+"_sides"] = sum(x[name] for x in part)
        N,n=info["N"],info["n"]
        low = hypergeom(N,n,counts["Q_both_any"],alpha)[0]
        high = hypergeom(N,n,counts["Q_possible_any"],alpha)[1]
        tables[label] = dict(**info, counts=dict(counts), Q_interval=[low,high])
    total = sum(m["N"] for m in strata.values())
    weighted = {name:float(sum(unit[k]*tables[k]["counts"][name] for k in unit)/total)
                for name in tables[next(iter(unit))]["counts"] if name.endswith("_any")}
    rates = {k:dict(raw=agreement((a,b,1) for a,b,w in v), adjusted=agreement(v))
             for k,v in votes.items()}
    return dict(pairs=len(sample),contexts=2*len(sample),absent_registration=missing,
                strata=tables,screen_rate=weighted,agreement=rates,cross=dict(cross),
                tiers=list(tier),steps=list(steps),rivals=list(xrows),occurrences=dict(coords),
                Q_bounds=[sum(v["Q_interval"][j] for v in tables.values()) for j in (0,1)])
