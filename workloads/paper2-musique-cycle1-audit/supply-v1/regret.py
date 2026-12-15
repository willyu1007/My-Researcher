"""Worst information regret of a perfect matching at two prefix cuts."""
from fractions import Fraction as F
from math import log,log2,exp
from random import Random
from collections import Counter
from itertools import product,combinations_with_replacement
from pathlib import Path
import sys
import os

from prior_graph import law
from information import bits,jsonable,probability
from public_sample import require
from collect import audited


def matchings(indices):
    ids=tuple(indices)
    if not ids:
        yield ()
        return
    for i in range(1,len(ids)):
        for tail in matchings(ids[1:i]+ids[i+1:]):
            yield ((ids[0],ids[i]),*tail)


def loss(p,m):
    """Entropy gap in bits with certified endpoints."""
    s=max(F(1,2),max(p))
    t=[s]+[1-s]*(len(p)-1)
    terms=[(p[k],p[k]/((p[i]+p[j])*t[k])) for i,j in m for k in (i,j)]
    a,b=bits(terms)
    return max(F(0),a),b


def price_full(p,total,r):
    """KKT for maximizing sum p_i log(1+c_i), c in the full pair permutahedron."""
    probability(p)
    n=len(p)
    require(F(1,2)<=r<=1 and total>=0,"bad price")
    total,r=F(total),F(r)
    if total==0:
        return [F(0)]*n
    cap=r*total
    for k in range(3):
        if cap*k>total:
            continue
        for d in range(k,n+1):
            if d==k:
                if k*cap!=total or k==0 or p[k-1]<(1+cap)*p[k]:
                    continue
                price=p[k]
            else:
                price=sum(p[k:d])/(d-k+total-k*cap)
            c=[min(cap,max(F(0),x/price-1)) for x in p]
            if sum(c)==total:
                require(all(((a/(1+z)<=price or z==cap) and (a/(1+z)>=price or not z))
                          for z,a in zip(c,p)),"invalid price")
                return c
    raise ValueError("no price")


def matched(p,m,c,r):
    """Construct an admissible orientation split without optimizing the matched objective."""
    s=max(p[0],F(1,2))
    z=[F(0)]*len(p)
    mates=[i+j for i,j in m if min(i,j)==0]
    require(len(mates)==1,"no mate for largest weight")
    partner=mates[0]
    saved=F(0)
    for i,j in m:
        if min(i,j)==0:
            continue
        C=c[i]+c[j]
        v=max(F(0),(1-s)*(2+C)-1)
        z[i]=z[j]=v
        saved+=C-2*v
    C=c[0]+c[partner]+saved
    z[0]=min(r*C,max(C/2,c[0]))
    z[partner]=C-z[0]
    branch=("covered" if z[0]>=c[0] else "clamped")
    return z,branch


def verify_witness(p,m,c,r,out):
    require(sorted(i for z in m for i in z)==list(range(len(p))),"invalid matching")
    require(min(out)>=0 and sum(out)==sum(c) and
            all(max(out[i],out[j])<=r*(out[i]+out[j]) for i,j in m),"outside paired increments")
    s=max(p[0],F(1,2))
    t=[s]+[1-s]*(len(p)-1)
    require(all(sum(t[k]*(1+c[k])/(1+out[k]) for k in (i,j))<=1 for i,j in m),
            "within-pair Jensen inequality failed")
    return True


def proof(p,m,c,r):
    require(min(c)>=0 and c[0]==max(c)<=r*sum(c),"illegal full increments")
    z,branch=matched(p,m,c,r)
    verify_witness(p,m,c,r,z)
    return branch


def penalty(a,b,h):
    require(a>=b>0 and h>=1,"active posterior required")
    price=log(a/b)/max(h,2)
    return -log(1-a-b+a*exp(-price)+b*exp(price))


def value(p,total,r,m=None):
    """Independent numerical dual over output probabilities, including a first-order enclosure."""
    import numpy as np
    from scipy.optimize import minimize
    if m is None:
        edges=[(i,j) for i in range(len(p)) for j in range(len(p)) if i!=j]
    else:
        edges=[z for v in m for z in (v,v[::-1])]
    a=np.ones((len(p),len(edges)))
    for k,(i,j) in enumerate(edges):
        a[i,k]+=float(total*r)
        a[j,k]+=float(total*(1-r))
    weights=np.asarray(p,dtype=float)
    # Constrain sum lambda = 1. Concavity supplies an independent upper diagnostic.
    result=minimize(lambda z:-weights@np.log(a@z),np.ones(len(edges))/len(edges),
                   method="SLSQP",bounds=[(0,1)]*len(edges),
                   jac=lambda z:-a.T@(weights/(a@z)),
                   constraints=dict(type="eq",fun=lambda z:sum(z)-1,jac=lambda z:np.ones_like(z)),
                   options=dict(maxiter=500,ftol=1e-13))
    z=np.maximum(result.x,0)
    z/=sum(z)
    opt=weights@np.log2(a@z)
    grad=a.T@(weights/(a@z))
    return float(opt),float((max(grad)-1)/log(2)),bool(result.success)


def experiment():
    stats=Counter()
    cases=[law(*v) for v in ((4,4,1,1),(47,22,17,14),(67,20,8,5),(91,3,3,3),
                              (99,1,1,1),(10,5,4,3,2,1),(30,20,16,15,12,7))]
    rng=Random(51615811)
    for n in (4,6,8,10):
        for _ in range(20):
            v=[rng.randint(1,100) for _ in range(n-1)]
            v.append(rng.choice([1,sum(v)-1,sum(v),sum(v)+1,sum(v)*5]))
            cases.append(law(*sorted(v,reverse=True)))
    witness=[]
    peak=0
    for i,p in enumerate(cases):
        n=len(p)
        pr=[tuple((j,j+1) for j in range(0,n,2))]
        if n<=6:
            pr=list(matchings(range(n)))
        else:
            for _ in range(15):
                a=rng.sample(range(n),n)
                pr.append(tuple(zip(a[::2],a[1::2])))
        base=loss(p,pr[0])
        for m in pr:
            lo,hi=loss(p,m)
            require(base[0]<=hi and hi-lo<F(1,10**18),"pairing order")
            stats["matching_costs"]+=1
        for total,r in product(map(F,("0","1/10000","1/5","1/2","3","17","128","100000")),
                               map(F,("1/2","5/9","3/4","99/100","1"))):
            c=price_full(p,total,r)
            for m in pr:
                branch=proof(p,m,c,r)
                stats[branch]+=1
                if p[0]>F(1,2) and branch=="clamped":
                    stats["clamped_dominant"]+=1
            if i<7 and total in (F(1,5),F(3),F(17),F(128)) and r in (F(1,2),F(5,9),F(3,4)):
                theoretical=sum(float(x)*log2(1+y) for x,y in zip(p,c))
                estimate,err,ok=value(p,total,r)
                require(abs(estimate-theoretical)<2e-7 and err<2e-5,"full objective differs")
                peak=max(peak,err)
                stats["direct_full"]+=1
                stats["solver_flags"]+=int(not ok)
                for m in (pr[0],pr[-1]):
                    val,gap,ok=value(p,total,r,m)
                    z,branch=matched(p,m,c,r)
                    bound=sum(float(x)*log2(1+y) for x,y in zip(p,z))
                    require(bound-2e-7<=val<=estimate+2e-7 and gap<2e-5 and
                            estimate-val<=float(loss(p,m)[1])+2e-7,"bounded cost differs")
                    stats["direct_match"]+=1
                    stats["solver_flags"]+=int(not ok)
                    peak=max(peak,gap)
        if i<7:
            witness.append(dict(law=list(map(str,p)),adjacent=float(base[1]),
                               cross=float(loss(p,pr[-1])[1])))
    # Quantitative continuity toward a paired prior at fixed m.
    continuity=[]
    for d in (1,10,100,1000,10000,100000):
        p=law(4*d+1,4*d-1,d,d)
        a,b=loss(p,[(0,1),(2,3)])
        continuity.append(dict(law=list(map(str,p)),limit=float(b)))
    return dict(priors=len(cases),checks=stats,peak_FOC=peak,examples=witness,continuity=continuity)


if __name__=="__main__":
    record=experiment()
    audited(Path(os.environ["P516_SUPPLY"])/"checks/matching-loss.json",record,sys.argv[1:]==["capture"])
    print(record)
