"""Exact directed feasibility for two active posterior tiers, using rational arithmetic."""
from fractions import Fraction as F
from functools import lru_cache
from itertools import permutations,product,combinations
from collections import Counter
from pathlib import Path
import sys
import os

from public_sample import require
from collect import audited


def evaluate(p,x):
    n=F(0)
    for a in reversed(p):
        n=n*x+a
    return n


def trim(p):
    values=list(p)
    while values and not values[-1]:
        values.pop()
    return tuple(values)


def divmodq(p,q):
    r=trim(p)
    den=trim(q)
    div=[F(0)]*max(0,len(r)-len(den)+1)
    while len(r)>=len(den):
        k=len(r)-len(den)
        t=F(r[-1],den[-1])
        div[k]=t
        r=trim(r[:k]+tuple(x-t*y for x,y in zip(r[k:],den,strict=True)))
    return trim(div),r


def sturm(p):
    seq=[p,tuple(i*p[i] for i in range(1,len(p)))]
    while seq[-1]:
        _,r=divmodq(seq[-2],seq[-1])
        seq.append(tuple(-x for x in r))
    return seq[:-1]


def variations(seq,x):
    signs=[u>0 for v in seq if (u:=evaluate(v,x))]
    return sum(x!=y for x,y in zip(signs,signs[1:]))


@lru_cache(None)
def negative(p):
    """Rational t in (0,1) with p(t)<0 or an exact no certificate by Sturm."""
    p=trim(p)
    if not p:
        return None
    while not p[0]:
        p=p[1:]
    while sum(p)==0:
        p,r=divmodq(p,(1,-1))
        require(not r,"bad endpoint")
    if p[0]<0 or sum(p)<0:
        t=F(1,2)
        while True:
            for x in (t,1-t):
                if evaluate(p,x)<0:
                    return x
            t=t/2
    seq=sturm(p)
    intervals=[(F(0),F(1))]
    while intervals:
        a,b=intervals.pop()
        if variations(seq,a)-variations(seq,b)<2:
            continue
        j=2
        while not evaluate(p,a+(b-a)/j):
            j+=1
        x=a+(b-a)/j
        if evaluate(p,x)<0:
            return x
        intervals.extend(((a,x),(x,b)))
    return None


@lru_cache(None)
def arcs(m):
    return tuple(permutations(range(m),2))


def arc_mask(m,edges):
    return sum(1<<arcs(m).index(e) for e in set(edges))


def vector(basis,t):
    sign,rank=basis
    return tuple(sign*(-t)**i if i>=0 else F(0) for i in rank)


@lru_cache(None)
def patterns(m):
    """Connected tight supports have consecutive powers of -t, up to global sign."""
    records=[]
    for levels in range(1,m+1):
        for rank in product(range(-1,levels),repeat=m):
            if any(j not in rank for j in range(levels)):
                continue
            for sign in (1,-1):
                basis=sign,rank
                p=tuple(sign*(-1)**j*rank.count(j) for j in range(levels))
                y=vector(basis,F(1,2))
                access=sum(1<<i for i,(u,v) in enumerate(arcs(m)) if 2*y[u]+y[v]>=0)
                records.append((access,p,basis))
    return records


def impossible(m,mask,t):
    require(isinstance(t,F) and 0<t<1,"exact interior point required")
    return any(mask&allow==mask and evaluate(p,t)<0 for allow,p,v in patterns(m))


def obstruct(m,mask):
    for allow,p,v in patterns(m):
        if mask&allow!=mask:
            continue
        t=negative(p)
        if t is not None:
            y=vector(v,t)
            require(sum(y)<0 and all(y[u]+t*y[w]>=0 for j,(u,w) in enumerate(arcs(m)) if mask>>j&1),
                    "invalid obstruction")
            return dict(parameter=str(t),integer_polynomial=p,signed_levels=v,
                        y=list(map(str,y)))
    return None


def solves(mat):
    # Check existence of a strictly positive solution on these independent columns.
    n=len(mat[0])-1
    for j in range(n):
        pivot=next((i for i in range(j,len(mat)) if mat[i][j]),None)
        if pivot is None:
            return False
        mat[pivot],mat[j]=mat[j],mat[pivot]
        mat[j]=[z/mat[j][j] for z in mat[j]]
        for i in range(len(mat)):
            if i!=j and mat[i][j]:
                mat[i]=[z-mat[i][j]*v for z,v in zip(mat[i],mat[j],strict=True)]
    return all(row[-1]>0 for row in mat[:n]) and not any(row[-1] for row in mat[n:])


def primal_bases(m,t):
    """Independent check of membership of ones in the nonnegative column cone."""
    out=[]
    for l in range(1,m+1):
        for edges in combinations(arcs(m),l):
            if len({p for e in edges for p in e})!=m:
                continue
            mat=[[F(i==u)+t*(i==v) for u,v in edges]+[F(1)] for i in range(m)]
            if solves(mat):
                out.append(arc_mask(m,edges))
    return out


def possible(mask,bases):
    return any(mask&b==b for b in bases)


def sweep(root,capture):
    out={}
    for m in (2,3,4):
        cuts=[F(1,10),F(1,3),F(1,2),F(3,4),F(9,10)]
        dual=patterns(m)
        primal={t:primal_bases(m,t) for t in cuts}
        blocked=[(a,negative(p)) for a,p,v in dual if negative(p) is not None]
        proof=Counter()
        for mask in range(1<<len(arcs(m))):
            certificate=obstruct(m,mask)
            proof["total"]+=1
            proof["all_theta"]+=int(not certificate)
            for t in cuts:
                actual=possible(mask,primal[t])
                cached_unavailable=any(mask&a==mask and bad==t for a,bad in blocked)
                require((not actual or not cached_unavailable) and actual!=impossible(m,mask,t)
                        and (certificate or actual),"inconsistent exact signs")
                proof["points"]+=1
                proof["feasible_at_"+str(t)]+=int(actual)
        out[str(m)]=proof
        print(m,proof,flush=True)
    graph=arc_mask(6,[(0,3),(1,3),(2,3),(3,0),(4,1),(5,2)])
    out["interior"]=obstruct(6,graph)
    require(bool(out["interior"]),"expected failure")
    audited(root/"checks/uniform-graphs.json",out,capture)
    return out


if __name__=="__main__":
    sweep(Path(os.environ["P516_SUPPLY"]),sys.argv[1:]==["capture"])
