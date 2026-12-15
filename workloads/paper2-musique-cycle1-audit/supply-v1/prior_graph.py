"""Two-cut fixed-prior support. Signed obstructions at finitely many thresholds."""
from itertools import permutations,product,combinations,accumulate
from fractions import Fraction as F
from functools import lru_cache
from collections import Counter
from random import Random
from pathlib import Path
import sys
import os
from collect import audited
from public_sample import require
from information import probability,lcm_profile,mixture,jsonable
import signal_graph as sg


def law(*nums):
    p=tuple(F(x,sum(nums)) for x in nums)
    probability(p)
    require(p[-1]>0,"full support required")
    return p


def critical(p):
    return sorted({F(0),*(x for x in p if x<p[1])})


def residual(p,t):
    return tuple(max(F(0),v-t) for v in p)


def ratio(rho):
    return sum(rho[1:])/rho[0]


def complete(p,q):
    return bool(mixture(p,q))


def profile_test(p,t,u):
    probability(p)
    s=len(u)
    require(0<s<=len(p) and p[-1]>0 and 0<=t<p[s-1] and u[-1]>0 and
            all(a>b for a,b in zip(u,u[1:])),"not an interior floor or strict excess list")
    r=residual(p,t)
    require(sum(r)==sum(u) and all(a>=b for a,b in zip(accumulate(u),accumulate(r))),
            "infeasible excess")
    q=tuple(t+a for a in u)+tuple(min(t,a) for a in p[s:])
    require(list(q)==lcm_profile(p,{i:sum(q[:i]) for i in range(1,s+1)}),"lower hull mismatch")
    return q


def placement(p,t,theta):
    require(0<theta<1,"use strict weights")
    z=sum(residual(p,t))/(1+theta)
    u=z,theta*z
    return u,profile_test(p,t,u)


def verify(p,mask,bad):
    t,w,y=bad["t"],bad["theta"],bad["y"]
    placement(p,t,w)
    return (len(y)==len(p) and all(y[i]+w*y[j]>=0 for e,(i,j) in enumerate(sg.arcs(len(p))) if mask>>e&1)
            and sum(a*b for a,b in zip(y,residual(p,t),strict=True))<0)


@lru_cache(None)
def stars(p):
    if p[0]==p[1]:
        return {}
    out={}
    for j in range(1,len(p)):
        if ratio(residual(p,p[j]))>=1:
            continue
        t=F(0)
        while ratio(residual(p,t))>=1:
            t=(t+p[j])/2
        w=ratio(residual(p,t))
        y=[1/(1+w)]*len(p)
        y[0]-=1
        y[j]-=(1-w)/2
        out[sg.arc_mask(len(p),[(0,j)])]=dict(rule="star",t=t,theta=w,y=tuple(y))
    return out


@lru_cache(None)
def obstructions(p):
    found=[]
    for t in critical(p):
        rho=residual(p,t)
        cap=min(F(1),ratio(rho))
        for allow,_,pattern in sg.patterns(len(p)):
            sign,rank=pattern
            polynomial=tuple(sign*(-cap)**d*sum(x for x,j in zip(rho,rank) if j==d)
                             for d in range(1+max(rank)))
            v=sg.negative(polynomial)
            if v is not None:
                w=v*cap
                found.append((allow,dict(rule="threshold",t=t,theta=w,y=sg.vector(pattern,w))))
    return found


def violation(p,mask):
    for required,bad in stars(p).items():
        if not required&mask:
            return bad
    return next((bad for ok,bad in obstructions(p) if mask&ok==mask),None)


def feasible(p,mask,t,theta):
    """Independent fixed-parameter check via signed inequalities, avoiding polynomial signs."""
    r=residual(p,t)
    return all(sum(a*b for a,b in zip(r,sg.vector(s,theta)))>=0
               for allowed,_,s in sg.patterns(len(p)) if mask&allowed==mask)


def bases(rho,theta):
    m=len(rho)
    names=sg.arcs(m)
    active={i for i,r in enumerate(rho) if r}
    candidates=[(i,j) for i,j in names if {i,j}<=active]
    ans=[]
    for n in range(1,len(active)+1):
        for group in combinations(candidates,n):
            if {v for edge in group for v in edge}!=active:
                continue
            matrix=[[F(i==a)+theta*(i==b) for a,b in group]+[rho[i]] for i in sorted(active)]
            if sg.solves(matrix):
                ans.append(sg.arc_mask(m,group))
    return ans


def conic(cols,target):
    """Exact phase I, Bland's rule. Check the returned vector or Farkas alternative."""
    m,n=len(target),len(cols)
    require(all(x>=0 for x in target) and all(len(v)==m for v in cols),"wrong cone")
    rows=[[F(v[i]) for v in cols]+[F(i==j) for j in range(m)]+[F(target[i])] for i in range(m)]
    basis=list(range(n,n+m))
    while True:
        active=[i for i in range(m) if basis[i]>=n]
        require(all(r[-1]>=0 for r in rows),"negative basic value")
        if not any(rows[i][-1] for i in active):
            result=[F(0)]*n
            for col,row in zip(basis,rows):
                if col<n:
                    result[col]=row[-1]
            require(all(sum(x*v[i] for x,v in zip(result,cols) if x)==a
                        for i,a in enumerate(target)),"wrong primal")
            return True
        j=next((j for j in range(n+m) if j not in basis and
                sum(rows[i][j] for i in active)>int(j>=n)),None)
        if j is None:
            y=[-sum(rows[i][j] for i in active) for j in range(n,n+m)]
            dot=lambda v:sum(x*a for x,a in zip(y,v))
            require(dot(target)<0 and all(dot(v)>=0 for v in cols),"wrong dual")
            return False
        _,_,out=min((r[-1]/r[j],basis[i],i) for i,r in enumerate(rows) if r[j]>0)
        pivot=[x/rows[out][j] for x in rows[out]]
        for i,row in enumerate(rows):
            if i!=out and row[j]:
                rows[i]=[x-row[j]*z for x,z in zip(row,pivot)]
        rows[out]=pivot
        basis[out]=j


def direct(p,q,allowed):
    """Full permutation LP, permitting unconstrained assignment of tail coordinates."""
    allowed=set(allowed)
    if not allowed:
        return False
    s=len(next(iter(allowed)))
    cols=[]
    for r in permutations(range(len(p))):
        if r[:s] in allowed:
            cols.append([q[r.index(j)] for j in range(len(p))])
    return conic(cols,p)


def two_sweep(p):
    m=len(p)
    graphs=range(1<<len(sg.arcs(m)))
    totals=Counter()
    cuts=sorted([*critical(p),p[1]])
    levels=sorted(cuts[:-1]+[(a+b)/2 for a,b in zip(cuts,cuts[1:])])
    bads={mask:violation(p,mask) for mask in graphs}
    failures=set()
    for mask,bad in bads.items():
        totals["graphs"]+=1
        if bad:
            totals[bad["rule"]]+=1
            require(verify(p,mask,bad),"invalid rational counterexample")
            failures.add((bad["t"],bad["theta"]))
        else:
            totals["certified"]+=1
    grid={(t,theta) for t in levels for theta in (F(1,5),F(1,2),F(4,5),ratio(residual(p,t)))
          if 0<theta<1 and theta<=ratio(residual(p,t))}
    for t,theta in sorted(grid|failures):
        u,q=placement(p,t,theta)
        require(complete(p,q),"unconstrained mixture")
        r=residual(p,t)
        primal=bases(r,theta)
        blocked=[a for a,_,s in sg.patterns(m) if
                 sum(x*y for x,y in zip(r,sg.vector(s,theta)))<0]
        for mask,bad in bads.items():
            actual=sg.possible(mask,primal)
            dual=not any(mask&z==mask for z in blocked)
            require(actual==dual and (actual or bad is not None),"feasible graph mismatch")
            if bad and (bad["t"],bad["theta"])==(t,theta):
                require(not actual,"counterexample is feasible")
            totals["primal_checks"]+=1
    totals["locations"]=len(grid|failures)
    return totals


def general_sweep():
    rng=Random(51615793)
    counts=Counter()
    cases=[(law(6,3,2,2),3),(law(4,3,2,1),2),(law(5,4,3,2,1),3),
           (law(6,2,1,1,1),3),(law(1,1,1,1),2),(law(3,3,3,1),3)]
    for p,s in cases:
        m=len(p)
        arcs=list(permutations(range(m),s))
        ts={F(0),p[s-1]/2,*(x for x in p if x<p[s-1])}
        for t in sorted(ts):
            rho=residual(p,t)
            denom=4*s*s
            # Mix a near-vertex profile and a strict decreasing perturbation into the leading excess.
            amount=min(rho[s-1],F(1,denom))/denom
            tail=[amount*j for j in range(s-1,0,-1)]
            u=[sum(rho)-sum(tail),*tail]
            candidates=[u]
            g=[rho[0]+sum(rho[s:]),*rho[1:s]]
            candidates.append([(x+y)/2 for x,y in zip(g,u)])
            for values in candidates:
                q=profile_test(p,t,values)
                require(complete(p,q),"strict target not feasible")
                counts["profiles"]+=1
                word=[*values,*([F(0)]*(m-s))]
                for j in range(18):
                    sample=rng.sample(arcs,1+j*(len(arcs)-1)//17)
                    primal=direct(p,q,sample)
                    design=[[word[r.index(i)] if i in r else F(0) for i in range(m)] for r in sample]
                    require(conic(design,rho)==primal,"placement and permutation differ")
                    counts["permutation_checks"]+=1
                    counts["allowed" if primal else "not_allowed"]+=1
    return counts


def run(root,capture):
    priors=[(1,1),(3,1),(1,1,1),(5,3,2),(7,2,1),(4,4,3),
            (1,1,1,1),(4,4,1,1),(4,3,2,1),(6,2,1,1),(3,2,2,2),(4,4,4,1)]
    report={}
    for v in priors:
        a=two_sweep(law(*v))
        print(v,dict(a),flush=True)
        report[".".join(map(str,v))]=a
    checks=Counter()
    mat=sg.arc_mask(4,[(0,1),(1,0),(2,3),(3,2)])
    for p in combinations(range(1,9),2):
        for z in [(p[1],p[1],p[0],p[0]),(p[1],p[1],p[1],p[0]),(p[1],p[0],p[0],p[0])]:
            law4=law(*z)
            require((violation(law4,mat) is None)==(z[0]==z[1] and z[2]==z[3]),"pair mismatch")
            checks["paired_tests"]+=1
    checks.update(general_sweep())
    print(dict(checks),flush=True)
    report["other"]=checks
    audited(root/"checks/prior-graphs.json",report,capture)


if __name__=="__main__":
    run(Path(os.environ["P516_SUPPLY"]),sys.argv[1:]==["capture"])
