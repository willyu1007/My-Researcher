"""Exact constants, one allowed split and perturbed near-minimal score-bank checks."""
from fractions import Fraction as F
from math import sqrt
from pathlib import Path
import os
import sys
import numpy as np
import margin
from public_sample import require
from collect import audited

C=F(1,2**23)


def parameters(m,a,b):
    A=a+b
    L=margin.base(m,a,b)
    return L,C*(b*b/m+b**4/A**2)


def verify_constants(m,a,b):
    require(m>=3 and min(a,b)>0,"invalid shape")
    L,E=parameters(m,a,b)
    A=a+b
    t=b/F(2048)
    require(A/3<=L<=A and E<=t*t,"center shift")
    if E<=2*C*b*b/m:
        # (sqrt(5/2)+1/sqrt(m))^2 < 5
        require(F(5,2)+F(1,m)<5 and (5-F(5,2)-F(1,m))**2>F(10,m) and
                5*m*E<b*b/256,"aggregate bound")
    else:
        u=b*b/(2048*A)
        require(E<=u*u and 6*A*u+4*E<b*b/256,"individual bound")
    require(b>6*t+2*b/16,"reciprocity")
    if a<b/8:
        require(2*L*(a+4*t+b/16)<(7*b/8)**2,"partner split")
    return True


def decision(x,q,a,b):
    m,h,d=x.shape
    scores=(x@q).reshape(-1)
    order=np.argsort(-scores,kind="stable")
    require(np.linalg.norm(q)<=1+1e-11 and all(scores[order[k-1]]-scores[order[k]]>=v-1e-11
            for k,v in [(h,a),(2*h,b)]),"failed gap")
    return sorted(order[:h]//h),sorted(order[:2*h]//h)


def verify_bank(x,q,s,a,b):
    m,h,d=x.shape
    L,cap=parameters(m,a,b)
    E=float(np.sum(x*x,axis=-1).max()-L**2)
    require(len(s)==len(q)==m and -1e-11<=E<=float(cap)+1e-11,"wrong radius")
    centered=x-x.mean(axis=(0,1))
    diffs=np.linalg.norm(centered-L*q[:,None,:],axis=2)
    scaled=max(E,0)
    distance=min(sqrt(5*m*scaled),sqrt(6*(a+b)*sqrt(scaled)+4*scaled))
    violations=[0,float(diffs.max()-distance)]
    for i,(v,(top,partner)) in enumerate(zip(q,s,strict=True)):
        first,both=decision(x,v,a,b)
        require(first==[i]*h and both==sorted([i,partner]*h)
                and top==i and s[partner][1]==i,"pairing")
        row=centered@v
        slack=row[top].mean()-L
        violations.extend([-slack,L-slack/(m-1)-row[i].min(),
                           L-a-2*slack/(m-2)-row[partner].min()])
    return float(max(violations))


def split():
    a,b=F(1,2**26),F(1)
    L,E=parameters(4,a,b)
    require(a<E and L<=2,"split not on plateau")
    # Delta from the original pair center relative to the other groups, before tilt.
    # Its squared norm in document space is L*(L-a/2).
    pre2=(1+a/2)**2*L/(L-a/2)
    require((1-a/4)*pre2>=(1+a/2)**2 and 2*F(1,2**13)*F(1,2**14)==a,"split inequality")
    a=float(a)
    _,v,q,s=margin.even(4,a,1)
    x=np.zeros((4,2,5))
    x[:,:,:4]=v[:,None,:]
    x[:2,:,-1]=[sqrt(a),-sqrt(a)]
    ctr=(v[0]+v[1])/2
    w=np.r_[ctr*sqrt(1-a/4)/np.linalg.norm(ctr),sqrt(a)/2]
    return x,np.column_stack((q,np.zeros(4))),s,w


def experiment():
    scales=[F(10)**k for k in range(-10,11)]
    count=sum(verify_constants(m,F(1),b) for m in list(range(3,90))+[10**4,10**8] for b in scales)
    x,q,p,w=split()
    a=2**-26
    largest=verify_bank(x,q,p,a,1)
    first,both=decision(x,w,a,1)
    require(first==[0,1] and both==[0,0,1,1],"not split")
    rng=np.random.default_rng(51615812)
    checks=0
    for m in (4,6,8,16,32):
        for h in (1,2,3,9,20):
            for a in (1e-6,.01,.5,1,5):
                b=1.
                L,E=parameters(m,a,b)
                extra=float(E)/(20*(L+1))
                _,v,z,s=margin.even(m,a+extra,b+extra)
                d=rng.normal(size=(m,h,m))
                x=v[:,None,:]+(extra/6)*d/np.linalg.norm(d,axis=2,keepdims=True)
                largest=max(largest,verify_bank(x,z,s,a,b))
                checks+=1
    require(largest<1e-9,"bound exceeded")
    return dict(rational_constants=count,perturbed=checks,maximum_violation=largest,cut_constant=str(C),
                example=dict(m=4,h=2,a="1/67108864",b=1,first=list(map(int,first)),
                             second=list(map(int,both))))


if __name__=="__main__":
    stats=experiment()
    audited(Path(os.environ["P516_SUPPLY"])/"checks/plateau.json",stats,sys.argv[1:]==["capture"])
    print(stats)
