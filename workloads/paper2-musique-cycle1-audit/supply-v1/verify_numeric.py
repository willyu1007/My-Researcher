"""Portable independent verification of rate-certificates.json. Standard library only.

Reconstruct target vectors and common-prior capacity saturation. Verify the
support-function, primal and exponential dual inequalities exactly using
Fractions. Recompute the resulting costs at 65 decimal places of working
precision, separately from the rational log enclosures in the producer.
"""
from collections import Counter
from decimal import Decimal as D, localcontext
from fractions import Fraction as Q
from itertools import permutations
import json
from pathlib import Path
import sys


def need(value):
    if not value:
        raise ValueError("invalid numeric witness")


def ratio(value):
    need(type(value) in (str,int))
    return Q(value)


def dec(r):
    return D(r.numerator)/D(r.denominator)


def log2(r):
    return dec(r).ln()/D(2).ln()


def entropy(distribution):
    return -sum(dec(c)*log2(c) for c in distribution if c)


def check_job(actions,p,target,certificate):
    m,n=len(p),len(actions)
    def exposed(direction):
        a,b=map(ratio,direction)
        need(min(a,b)>=0 and a+b>0)
        rows=[[a*x+b*y for x,y in row] for row in zip(*actions)]
        diff=sum(max(row)*z for z,row in zip(p,rows))-(a*target[0]+b*target[1])
        return rows,diff
    z=certificate["status"]
    if z=="impossible":
        need(exposed(certificate["separator"])[1]<0)
        return D(0)
    mass=[list(map(ratio,row)) for row in certificate["joint"]]
    need(len(mass)==m and [sum(row) for row in mass]==list(p))
    need(all(len(row)==n and min(row)>=0 for row in mass))
    m2=list(map(sum,zip(*mass)))
    need(sum(m2)==1)
    for j in range(2):
        achieved=sum(w*actions[b][i][j] for i,row in enumerate(mass) for b,w in enumerate(row))
        need(achieved>=target[j])
    if z=="zero":
        need(all(w==p[i]*m2[j] for i,row in enumerate(mass) for j,w in enumerate(row)))
        return D(0)
    need(z=="positive")
    excluded=set()
    for vertex in certificate["faces"]:
        prices,diff=exposed(vertex)
        need(diff==0)
        for i,r in enumerate(prices):
            for j,t in enumerate(r):
                if t<max(r):
                    excluded.add((i,j))
                    need(mass[i][j]==0)
    v,w=map(ratio,certificate["exp"])
    norms=list(map(ratio,certificate["scale"]))
    need(len(norms)==m and min(norms)>0 and min(v,w)>=1)
    for j,action in enumerate(actions):
        need(sum(p[i]*norms[i]*v**a*w**b for i,(a,b) in enumerate(action)
                 if (i,j) not in excluded)<=1)
    upper=entropy(p)+entropy(m2)-entropy(c for row in mass for c in row)
    lower=dec(target[0])*log2(v)+dec(target[1])*log2(w)
    lower+=sum(dec(x)*log2(y) for x,y in zip(p,norms))
    need(lower>0 and -D("1e-58")<=upper-lower<=D("1e-6"))
    return upper-lower


def validate(packet):
    counts=Counter()
    worst=D(0)
    with localcontext() as ctx:
        ctx.prec=65
        for block in packet["problems"]:
            columns=block["columns"]
            m=len(columns[0])
            need(m in (2,3) and all(len(c)==m and all(type(x) is type(y) is int
                 and 0<=x<=y<=2 for x,y in c) for c in columns))
            jobs={"u"+str(i+1):([Q(1,m)]*m,goal) for i,goal in enumerate(
                    ((1,Q(3,2)),(Q(3,2),Q(9,5)),(Q(9,5),Q(19,10)),(2,2)))}
            best=[[max(sum(sorted((r[k] for r in act))[-j:]) for act in columns)
                   for j in range(1,m+1)] for k in range(2)]
            sat=True
            for num,order in enumerate(permutations(range(m)),1):
                sat &= any(all(sum(act[i][k] for i in order[:j+1])==v
                           for k,cap in enumerate(best) for j,v in enumerate(cap)) for act in columns)
                denom=sum(range(1,m+1))
                law=[Q(m-rank,denom) for rank in order]
                jobs["p"+str(num)]=(law,[Q(sum(cap),denom) for cap in best])
            need(sat is block["lawful"] and set(block["solutions"])==set(jobs))
            for key,(p,goal) in jobs.items():
                cert=block["solutions"][key]
                worst=max(worst,check_job(columns,p,goal,cert))
                counts.update(["jobs",cert["status"]])
        counts["max_gap_bits"]=str(+worst)
    return dict(counts)


if __name__=="__main__":
    path=Path(sys.argv[1] if len(sys.argv)>1 else "rate-certificates.json")
    print(json.dumps(validate(json.loads(path.read_text())),indent=2))
