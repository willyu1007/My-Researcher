"""Exact theory checks for the prefix score of distinct mandatory documents.

Generic oracle via the entire subset lattice and rank feasibility. The structural
predicates and two-condition test use only the lists of mandatory sources.
"""
from itertools import chain,permutations,accumulate
from collections import Counter
from random import Random
from pathlib import Path
import os
import sys
import frames
from public_sample import require
from collect import audited


def canonical_words(m,h):
    """All cross-chain equality patterns up to renaming, not permuting conditions."""
    require(m>0 and h>0,"shape")
    def visit(seen,letters):
        t=len(letters)
        if t==m*h:
            yield tuple(letters[u:u+h] for u in range(0,t,h))
            return
        for i in range(seen+1):
            if i not in letters[t-t%h:]:
                yield from visit(max(i+1,seen),letters+(i,))
    yield from visit(0,())


def shape(matrix):
    require(matrix and matrix[0] and all(len(z)==len(matrix[0])==len(set(z)) for z in matrix),
            "unequal or non-injective chain")
    return len(matrix),len(matrix[0]),len(set(chain.from_iterable(matrix)))


def score(words,subset):
    def run(row):
        return next((i for i,x in enumerate(row) if x not in subset),len(row))
    return tuple(map(run,words))


def lattice(matrix):
    m,h,n=shape(matrix)
    require(n<=17,"oracle too large")
    index=list(dict.fromkeys(chain.from_iterable(matrix)))
    layers=[[] for _ in range(n+1)]
    lim=[[0]*m for _ in range(n+1)]
    for mask in range(1<<n):
        k=mask.bit_count()
        s={x for i,x in enumerate(index) if mask>>i&1}
        credits=score(matrix,s)
        layers[k].append((mask,credits))
        for j,t in enumerate(accumulate(sorted(credits,reverse=True))):
            lim[k][j]=max(t,lim[k][j])
    return layers,lim


def audit_order(layers,lim,order,cuts):
    """Reachable sets after passing all previous budgets. Return a failing cut."""
    good={0}
    for k,options in enumerate(layers[1:],1):
        next_good=set()
        for state,x in options:
            if k in cuts and list(accumulate(x[i] for i in order))!=lim[k]:
                continue
            remaining=state
            while remaining:
                b=remaining&-remaining
                if state^b in good:
                    next_good.add(state)
                    break
                remaining-=b
        if not next_good:
            return k
        good=next_good
    return None


def satisfies(layers,lim,cuts):
    return all(audit_order(layers,lim,order,cuts) is None for order in permutations(range(len(lim[0]))))


def unrestricted(matrix,cuts=None):
    layers,lim=lattice(matrix)
    return satisfies(layers,lim,frozenset(cuts or range(len(layers))))


def robust_form(matrix):
    m,h,n=shape(matrix)
    require(m>=3,"three or more conditions required")
    lead=0
    while lead<h and len({r[lead] for r in matrix})==1:
        lead+=1
    if lead==h:
        return True
    common_end=len({r[-1] for r in matrix})==1
    return n==lead+int(common_end)+m*(h-lead-int(common_end))


def two_case(matrix):
    m,h,n=shape(matrix)
    require(m==2,"two conditions only")
    a,b=matrix
    peak=[0]*(n+1)
    for i in range(h+1):
        left=set(a[:i])
        for j in range(h+1):
            k=len(left.union(b[:j]))
            peak[k]=max(peak[k],i+j)
    best=list(accumulate(peak,max))
    for first,second in (matrix,matrix[::-1]):
        order=list(first)+[x for x in second if x not in first]
        for k in range(n+1):
            if sum(score(matrix,set(order[:k])))!=best[k]:
                return False
    return True


def blocks(m,h,k):
    require(m>=1 and h>=1 and 0<=k<=m*h,"cost")
    return list(range(k))


def cap_vector(m,h,k):
    return [min(max(0,k-i*h),h) for i in range(m)]


def check_lo(m,h,k):
    return list(accumulate(cap_vector(m,h,k)))


def small(m,h):
    stats=Counter()
    examples={}
    for row in canonical_words(m,h):
        layers,lim=lattice(row)
        oracle=satisfies(layers,lim,range(len(layers)))
        prop=robust_form(row) if m>=3 else two_case(row)
        require(oracle==prop,repr(row))
        selected={min(len(layers)-1,k) for k in (h,h+2)}
        tested=satisfies(layers,lim,selected)
        require(not oracle or tested,"subset violation")
        stats["total"]+=1
        stats["universal"]+=int(oracle)
        stats["two_budgets"]+=int(tested)
        if tested and not oracle:
            examples.setdefault("only_pair",row)
        if m==2 and oracle and row[0][0]==row[1][-1] and row[1][0]==row[0][-1] and row[0][0]!=row[1][0]:
            examples.setdefault("reverse",row)
    return dict(stats=stats,examples=examples)


def sweep(root,capture):
    observed={}
    for m,h in ((2,1),(2,2),(2,3),(2,4),(3,1),(3,2),(3,3)):
        observed[f"{m}/{h}"]=small(m,h)
        print(m,h,observed[f"{m}/{h}"]["stats"],flush=True)
    gen=Random(51615601)
    random=Counter()
    for i in range(300):
        m,h=(4,3) if i%2 else (3,4)
        n=gen.randint(h,h+5)
        row=[gen.sample(range(n),h) for _ in range(m)]
        if i%5==0:
            row=[[0]+[h*j+p for p in range(1,h-1)]+[-1] for j in range(m)]
        a=robust_form(row)
        require(unrestricted(row)==a,"random mismatch")
        random["yes" if a else "no"]+=1
    for m in range(3,12):
        for h in range(2,8):
            row=[list(range(i*h,(i+1)*h)) for i in range(m)]
            for k in range(m*h+1):
                require(tuple(cap_vector(m,h,k))==score(row,set(blocks(m,h,k))),"block failure")
    report=dict(exhaustive=observed,random=random)
    audited(root/"checks/chain-tables.json",report,capture)
    return report


if __name__=="__main__":
    sweep(Path(os.environ["P516_SUPPLY"]),sys.argv[1:]==["capture"])
