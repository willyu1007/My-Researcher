"""Geometry certificates for whole groups at multiple score cuts.

Vectors are rows. Redundant zero-sum coordinates are left in the exhibits.
The unit constraints apply to queries. Each document radius is bounded by R.
"""
from fractions import Fraction as F
from itertools import permutations
from math import sqrt
from pathlib import Path
import sys
import os
import numpy as np
from public_sample import require
from collect import audited


def base(m,a,b):
    return a+b-(a+2*b)/m


def universal_cost(m,gaps):
    require(0<len(gaps)<m and all(g>0 for g in gaps),"positive gaps below m")
    z=[sum(map(F,gaps[i:])) for i in range(m)]
    return F(m-1,m)*(sum(a*a for a in z)-sum(z)**2/m)


def witness(m,gaps,ranks):
    p=[sum(gaps[j:]) for j in range(len(gaps))]
    v=np.zeros((len(ranks),m))
    for j,rank in enumerate(ranks):
        v[j,list(rank)]=p
    v-=v.mean(axis=1,keepdims=True)
    sq=float(v[0]@v[0])
    x=(np.eye(m)-1/m)*sqrt(sq)
    q=v/sqrt(sq)
    return float(universal_cost(m,gaps)),x,q,ranks


def universal(m,gaps):
    return witness(m,gaps,list(permutations(range(m),len(gaps))))


def max_gap(m,gaps):
    # A cyclic set of priorities, for directly checking each requested gap.
    w=[tuple((i+j)%m for j in range(len(gaps))) for i in range(m)]
    return check(*witness(m,gaps,w)[1:],float(universal_cost(m,gaps)),*gaps)


def check(x,q,w,R2,*gaps):
    error=max(float(np.max(np.abs((x*x).sum(axis=1)-R2))),
              float(np.max(np.abs((q*q).sum(axis=1)-1))))
    scores=q@x.T
    for r,row in zip(w,scores,strict=True):
        tail=max(value for t,value in enumerate(row) if t not in r)
        levels=[row[i] for i in r]+[tail]
        error=max(error,max(abs(levels[j]-levels[j+1]-g) for j,g in enumerate(gaps)))
    return error


def even(m,a,b):
    require(m%2==0 and m>=2,"even block")
    I=np.eye(m)
    swap=I[np.arange(m)^1]
    root=sqrt(a)*(I-swap)/2+sqrt(a+2*b)*((I+swap)/2-1/m)
    value=base(m,a,b)
    return value**2,root*sqrt(value),root/sqrt(value),[(i,i^1) for i in range(m)]


def triangle(a,b):
    I=np.eye(3)
    q=(I-1/3)*sqrt(3/2)
    target=(a+b)*I+b*np.roll(I,1,axis=1)-(a+2*b)/3
    x=(2/3)*(target.T@q)
    return 4*(a*a+a*b+b*b)/9,x,q,[(0,1),(1,2),(2,0)]


def odd(m,a,b):
    require(m%2 and m>=3,"odd block")
    if m==3:
        return triangle(a,b)
    n=m-3
    A=a+b
    L=base(m,a,b)
    T=A+b
    t,u=T/3,T/n
    D=sqrt(L*(t+u))
    drift=b*b*L/(2*A-b)
    x0,y0=t*L/D,u*L/D
    z=drift/(2*D)
    X=np.zeros((m,m+1))
    Q=np.zeros_like(X)
    _,x1,q1,w=triangle(a,b)
    _,x2,q2,v=even(n,a,b)
    for s,x,q,e,mu in ((slice(0,3),x1,q1,t/D,x0-z),(slice(3,m),x2,q2,-u/D,-y0-z)):
        X[s,s]=x/sqrt(1-e*e)
        Q[s,s]=q*sqrt(1-e*e)
        X[s,-1]=mu
        Q[s,-1]=e
    return L**2+3*drift/m+z*z,X,Q,w+[(i+3,j+3) for i,j in v]


def verify_formula(m,a,b):
    """Rational identities for the two balanced blocks, no eigenvalue routines."""
    A=F(a)+F(b)
    T=A+b
    L=A-T/m
    if not m%2:
        return L*L
    d2=4*(A*A-A*b+b*b)/9
    if m==3:
        require(d2-L*L==F(b*b,3),"triangle gap")
        return d2
    n=m-3
    t,u=T/3,T/n
    F0=b*b*L/(2*A-b)
    D2=L*(t+u)
    p2,q2=t*t/D2,u*u/D2
    require(0<q2<1 and 0<p2<1,"query spacing")
    # Only products with D and squared distances occur.
    v=(t*L-F0/2)**2/D2+d2/(1-p2)
    z=(u*L+F0/2)**2/D2+(A-u)**2/(1-q2)
    require(v==z==L**2+3*F0/m+F0**2/(4*D2),"two expressions differ")
    return v


def height(x,a,b):
    E2=max((a+b/2)**2/x+b*b/4,(b+a/2)**2/x+a*a/4)
    return E2*(1 if x<=1 else (1+x)**2/(4*x))


def three(a,b):
    c=(1+2*min(a,b)/max(a,b))**2
    eta=max(3,(1+sqrt(1+8*c))/2)
    R2=height(eta,a,b)
    e=2*sqrt(eta*R2)/(eta+1)
    h=e*sqrt(eta)
    x=np.array([[sqrt(R2),0],[sqrt(R2)-h,e],[sqrt(R2)-h,-e]])
    q=np.asarray([[(a+b/2)/h,b/(2*e)],[(a+b/2)/h,-b/(2*e)],
                  [-(b+a/2)/h,a/(2*e)],[-(b+a/2)/h,-a/(2*e)]])
    # Queries are in the closed unit ball. A zero document coordinate makes all unit length.
    norm2=(q*q).sum(axis=1)
    require(max(norm2)<=1+1e-12,"query budget")
    x=np.column_stack((x,np.zeros(3)))
    q=np.column_stack((q,np.sqrt(np.maximum(0,1-norm2))))
    return R2,x,q,[(0,1),(0,2),(1,2),(2,1)],eta


def sweep(root,capture):
    checks=0
    worst=0
    ratios=[]
    for m in range(3,65):
        for exponent in range(-5,6):
            b=F(10)**exponent
            a=F(1)
            z=verify_formula(m,a,b)
            L=base(m,a,b)
            require(z>=L**2,"base lower")
            if m%2:
                ref=b*b/m+b**4/(a+b)**2
                require(z-L*L<=4*ref,"excess")
                ratios.append((z-L*L)/ref)
            a,b=[float(g/(a+b)) for g in (a,b)]
            R2,x,q,w=(odd if m%2 else even)(m,a,b)
            worst=max(worst,check(x,q,w,R2,a,b),max_gap(m,[a,b]))
            if m==3:
                y,z,t,r,k=three(a,b)
                worst=max(worst,check(z,t,r,y,a,b))
                require(y<=R2+1e-12 and
                        min(height(u/100,a,b) for u in range(1,651))>=y-1e-12,"wrong optimum")
            checks+=1
    values={}
    for m in range(3,11):
        U=universal_cost(m,[1,1])
        v=verify_formula(m,F(1),F(1))
        t=dict(all_square=str(U),uniform_lower=str(base(m,F(1),F(1))**2),uniform_upper=str(v))
        if m==3:
            t.update(exact_three=three(1,1)[0])
        values[str(m)]=t
    report=dict(shapes=checks,max_error=worst,excess_sample_range=[float(min(ratios)),float(max(ratios))],
                witness_squares=values)
    require(worst<1e-9,"numerical drift")
    audited(root/"checks/group-geometry.json",report,capture)
    return report


if __name__=="__main__":
    print(sweep(Path(os.environ["P516_SUPPLY"]),sys.argv[1:]==["capture"]))
