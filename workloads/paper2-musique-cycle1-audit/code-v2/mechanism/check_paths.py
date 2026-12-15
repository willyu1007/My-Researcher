"""Standalone text-free replay. Requires only Python 3.10+ and pathbook.json."""
import json
import sys
from collections import Counter
from fractions import Fraction as F
from itertools import combinations, pairwise
from math import comb
from pathlib import Path


def require(test):
    if not test:
        raise ValueError("inconsistent path certificate")


def verify_channel(rows,fixed,proof):
    positive={k for k in fixed if fixed[k]}
    negative=set(fixed)-positive
    keys=set().union(*rows)
    def agrees(bits):
        return (bits is not None and keys==set(bits)
                and all(bits[k] is v for k,v in fixed.items())
                and all(type(t) is bool for t in bits.values()))
    def has(bits,i,j,k):
        return (all(bits.get(x) is True for x in set(rows[i])|set(rows[k])) and
                all(bits.get(x) is False for x in rows[j]))
    triples=list(combinations(range(len(rows)),3))
    can=False
    for i,j,k in triples:
        outer=set(rows[i])|set(rows[k])
        if not outer.intersection(rows[j]) and not outer & negative and not positive.intersection(rows[j]):
            can=True
    require(can==proof["possible"])
    if can:
        sample=tuple(proof["triplet"])
        bits=proof["attain"]
        require(agrees(bits) and sample in triples and has(bits,*sample))
    if proof["unavoidable"]:
        seq=tuple(proof["fixed_triplet"])
        require(seq in triples and has(fixed,*seq))
    else:
        bits=proof["avoid"]
        require(agrees(bits) and not any(has(bits,*x) for x in triples))
    return True

def winners(lines,r,t):
    scores={k:a*t+b for k,(a,b) in lines.items()}
    cut=sorted(scores.values(),reverse=True)[r-1]
    must={k for k,v in scores.items() if v>cut}
    ties={k for k,v in scores.items() if v==cut}
    return {",".join(sorted(must.union(sub))) for sub in combinations(ties,r-len(must))}


def verify(data):
    totals=Counter()
    for c in data["contexts"]:
        lines={k:tuple(map(F,v)) for k,v in c["coefficients"].items()}
        for p in c["budgets"]:
            r=p["r"]
            require(p["context"]==c["context"] and r in (p["h"],p["h"]+2) and
                    p["inspected"]==len(lines)<=20 and comb(len(lines),r)==p["sets"])
            totals.update(paths=1,sets=p["sets"])
            cand=p["candidates"]
            b={s:tuple(map(F,v["band"])) for s,v in cand.items()}
            edge={z for row in b.values() for z in row}
            require(min(edge)==F(1,2) and max(edge)==2)
            full=edge|{F(d-y,x-a) for (a,d),(x,y) in combinations(lines.values(),2)
                       if a!=x and F(1,2)<F(d-y,x-a)<2}
            # Every pair of source scores has constant order in an open gap.
            for t in full|{(l+h)/2 for l,h in pairwise(sorted(full))}:
                require(winners(lines,r,t)=={s for s,(u,v) in b.items() if u<=t<=v})
            rows=[]
            for a,(l,h) in zip(p["atoms"],sorted([(e,e) for e in edge]+list(pairwise(sorted(edge)))),strict=True):
                row=a["active"]
                require(F(a["lo"])==l and F(a["hi"])==h and a["closed"]==(l==h))
                require(row==sorted(winners(lines,r,(l+h)/2)))
                require(a["keys"]==len({cand[s]["key"] for s in row}-{None}))
                for col,flag in (("grade","unknown"),("blind","blind_unknown")):
                    require(a[flag]==sum(cand[s][col] is None for s in row))
                rows.append(row)
            totals.update(atoms=len(rows),bands=len(b))
            observed={}
            for s,v in cand.items():
                if v["key"] is None:
                    continue
                require(set(v["pinned"])<=set(v["shown"])<=set(s.split(",")))
                require(v["slots"]<=2*p["h"] and v["requested"])
                exact=all(x==["accepted"] for x in v["marks"])
                require(v["grade"]==exact and observed.setdefault(v["key"],exact)==exact)
                totals["drafts"]+=1
            supports=[{cand[s]["key"] for s in row}-{None} for row in rows]
            for k in observed:
                runs=sum(k in row and (not i or k not in supports[i-1]) for i,row in enumerate(supports))
                totals[f"observed_keys_in_{runs}_runs"]+=1
            if p["decisions"]:
                totals["checked_paths"]+=1
                for mode,col in (("material","display"),("exact","grade"),("semantic","blind")):
                    fixed={s:v[col] for s,v in cand.items() if v[col] is not None}
                    proof=p["decisions"][mode]
                    verify_channel(rows,fixed,proof)
                    totals[mode+"_possible"]+=int(proof["possible"])
                    totals[mode+"_necessary"]+=int(proof["unavoidable"])
    return dict(totals)


if __name__=="__main__":
    print(json.dumps(verify(json.loads(Path(sys.argv[1]).read_bytes())),sort_keys=True,indent=2))
