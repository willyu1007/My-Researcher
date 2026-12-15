"""Block-constrained rankings. Test the price interpolation and the sharp endpoint."""
from fractions import Fraction as F
from itertools import accumulate
from math import log,fsum
from random import Random
from collections import Counter
import os
from pathlib import Path
import sys
from public_sample import require
from collect import audited


def pooling(p,b):
    stack=[]
    for x,y in zip(p,b,strict=True):
        n=1
        while stack and stack[-1][0]*y<=x*stack[-1][1]:
            i,j,h=stack.pop()
            x+=i
            y+=j
            n+=h
        stack.append((x,y,n))
    return tuple(v for x,y,n in stack for v in [x/y]*n)


def prices(p,a,t):
    require(len(p)>=len(a) and min(p)>0 and list(p)==sorted(p,reverse=True) and
            list(a)==sorted(a,reverse=True) and min(a)>=0 and max(a)>0 and t>=0,"bad rank market")
    w=tuple(a)+(0,)*(len(p)-len(a))
    y=pooling(p,tuple(1+t*b for b in w))
    return y,sum(x*v for x,v in zip(y,w))


def check_prices(p,a,t):
    y,f=prices(p,a,t)
    c=[x/z-1 for x,z in zip(p,y)]
    cap=list(accumulate([t*x for x in a]+[0]*(len(p)-len(a))))
    require(min(c)>=0 and c==sorted(c,reverse=True) and sum(c)==cap[-1] and
            all(x<=v for x,v in zip(accumulate(c),cap)),"invalid primal")
    require(list(y)==sorted(y,reverse=True) and sum(y)+f*t==sum(p) and
            sum(x*z for x,z in zip(c,y))==f*t,"invalid marginal")
    return y,f


def demand(p,a,k):
    from scipy.optimize import brentq
    p,a=tuple(map(float,p)),tuple(map(float,a))
    if sum(x*y for x,y in zip(p,a))<=k:
        return 0.
    return brentq(lambda z:prices(p,a,z)[1]-k,0.,sum(p)/k*(1+1e-13),xtol=1e-13)


def divide(blocks,a,t):
    from scipy.optimize import brentq
    blocks=[tuple(map(float,p)) for p in blocks]
    a=tuple(map(float,a))
    lo=max(prices(p,a,t)[1] for p in blocks)
    hi=max(prices(p,a,0.)[1] for p in blocks)
    def f(k):
        return sum(demand(p,a,k) for p in blocks)-t
    k=brentq(f,lo*.999999999,hi*1.000000001,xtol=1e-17)
    return k,[demand(p,a,k) for p in blocks]


def perfect(p,s):
    p=sorted(p,reverse=True)
    total=sum(p)
    for j in range(s):
        level=F(total)/(s-j)
        if level>=p[j]:
            return tuple(p[:j])+tuple([level]*(s-j))
        total-=p[j]
    raise ValueError("missing support")


def H(v):
    return -fsum(x*log(x) for x in v if x)


def shapes(p,a):
    p=sorted(p,reverse=True)
    total=sum(p)
    y=pooling(p,tuple(a)+(0,)*(len(p)-len(a)))
    return fsum(x*log(total/z) for x,z in zip(p,y))


def shapegap(p,a):
    return H(perfect(p,len(a)))-shapes(p,a)


def perfect_pair(p,s,r):
    return H(perfect(p,s))-H(perfect(p,r))


def envelope(blocks,a):
    p=[x for row in blocks for x in row]
    need=sum(p)
    require(need>0,"empty")
    q=[x/need for x in p]
    return need*(H(perfect(q,len(a)))+H([sum(row)/need for row in blocks])-H(q))


def value(p,a,t):
    y,_=prices(p,a,t)
    return fsum(v*log(v/w) for v,w in zip(p,y))


def sweep():
    rng=Random(51615919)
    ans=Counter()
    worst={}
    def order(x):
        return tuple(sorted(x,reverse=True))
    def keep(name,diff,data):
        if name not in worst or diff<worst[name][0]:
            worst[name]=(diff,data)
        if diff < -1e-9:
            ans[name+"_failure"]+=1
    for s in (2,3,4,5,6,8):
        for j in range(160):
            raw=lambda: rng.choice([1,2,3,7,10,100,1000,10000,100000])
            a=order([1]*s if not j%7 else [5]+[0]*(s-1) if j%7==1 else [raw() for _ in range(s)])
            v=tuple(F(x,sum(a)) for x in a)
            p=[raw() for _ in range(s*(2+j%3))]
            if j%4==0:
                p[0]=sum(p)*3
            if j%4==1:
                p.sort(reverse=True)
            u=tuple(F(x,sum(p)) for x in p)
            b=[order(u[i:i+s]) for i in range(0,len(u),s)]
            full,bf,af=order(tuple(map(float,u))),[tuple(map(float,r)) for r in b],tuple(map(float,v))
            limit=envelope(b,s*[1])
            g=shapegap(order(u),v)
            groups=sum(sum(z)*shapegap([x/sum(z) for x in z],v) for z in b)
            keep("limit_concavity",g-groups,(p,a))
            ans["distributions"]+=1
            for k in [-3,-1,0,1,2,4,6,8]:
                t=F(10)**k
                y,rate=check_prices(order(u),v,t)
                ans["price_checks"]+=1
                for row in b:
                    check_prices(row,v,t)
                    ans["price_checks"]+=1
                tax=float(rate)
                w=[demand(r,af,tax) for r in bf]
                gap=(float(t)-sum(w))/float(t)
                keep("inverse",gap,(p,a,k,w,tax))
                ans["inverse"]+=1
                if j<24 or gap < -1e-9:
                    lam,amounts=divide(bf,af,float(t))
                    delta=value(full,af,float(t))-sum(value(z,af,q) for z,q in zip(bf,amounts))
                    require(abs(sum(amounts)/float(t)-1)<1e-7,"different total")
                    keep("loss",limit-delta,(p,a,k,amounts,lam,delta))
                    ans["gap_prices"]+=1
        print(s,ans,flush=True)
    return dict(counts=ans,worst=worst)


if __name__=="__main__":
    result=sweep()
    print(result["worst"])
    audited(Path(os.environ["P516_SUPPLY"])/"checks/block-probes.json",result,sys.argv[1:]==["capture"])
