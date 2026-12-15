"""Exact two-subject information under ordinal prefix gains and a common ranking."""
from fractions import Fraction as F
from itertools import combinations,accumulate
from functools import lru_cache

from information import bits
from public_sample import require


def gain(r,rows,i):
    return int(i//r in rows)*(1+int(i+2 in rows))


def actions(r):
    """All ordered-budget choices, retaining duplicates. Rows 0 and 1 are the two entities."""
    for late in combinations(range(2*r+2),r+2):
        second=set(late)
        for early in combinations(late,2):
            yield tuple((gain(r,early,i),gain(r,second,i)) for i in range(2*r))


def cumulative(r,columns):
    maxima=[[0]*(2*r) for _ in (0,1)]
    for col in columns:
        for j,row in enumerate(zip(*col)):
            maxima[j]=list(map(max,maxima[j],accumulate(sorted(row,reverse=True))))
    return maxima


def envelope(r):
    return [list(accumulate([2]+[1]*(r-1)+[0]+[1]*(r-1))),
            list(accumulate([2]*r+[1]*r))]


def price(r,x,y):
    return y*max(x*y*(x+r-1)+r,r*(x*y+x))


def payoff(r,kind,mass):
    a,b,c=mass
    require(min(a,b,c)>=0 and a+b+c==1,"not a law")
    if kind=="A":
        return a+b/2,1-c/2
    require(kind=="B","not a profile")
    return F(1,2),1-c/2


def exponential(r,x,y,kind):
    x,y=F(x),F(y)
    a=(x if kind=="A" else 1)*x*y
    b=(r-1)*x*y
    c=F(r) if kind=="A" else r*x
    return a/(a+b+c),b/(a+b+c),c/(a+b+c)


def upper(r,law):
    need=actual=F(0)
    terms=[]
    require(sum(t for t,_,_ in law)==1,"masses")
    for w,kind,q in law:
        require(w>=0,"negative")
        early,late=payoff(r,kind,q)
        need+=w*early
        actual+=w*late
        for v,n in zip(q,(1,r-1,r),strict=True):
            if v:
                terms.append((w*v,2*r*v/n))
    return need,actual,bits(terms)[1]


def lower(r,u,v,x,y):
    require((x is None or x>=1) and (y is None or y>=1),"price outside quadrant")
    if x is None:
        require(u==1,"early saturation")
        return bits([(F(1),F(2*r))])[0]
    if y is None:
        require(v==1,"late saturation")
        return bits([(2*u,x),(1,F(2*r)/(x*(x+r-1)))])[0]
    return max(0,bits([(2*u,x),(2*v,y),(1,2*r/price(r,x,y))])[0])


def early_only(r,u):
    l,h=F(r),2*F(r)
    def early(x):
        return payoff(r,"A",exponential(r,x,1,"A"))[0]
    while early(h)<u:
        h*=2
    for _ in range(66):
        x=(l+h)/2
        if early(x)<u:
            l=x
        else:
            h=x
    return h

def solution(r,u,v):
    if u==1:
        return "perfect",None,None,[(F(1),"A",(F(1),F(0),F(0)))]
    h=F(1,2)
    if u<=h and v<=F(3,4):
        return "free",F(1),F(1),[(F(1),"B",exponential(r,1,1,"B"))]
    if v>F(3,4) and u<=max(h,F(r+1,r)*(v-h)):
        t=2*v-1
        y=t/(1-t) if v<1 else None
        return "last",F(1),y,[(F(1),"B" if u<=h else "A",(t/r,t*(r-1)/r,1-t))]
    cut=F(3*r-1,4*r)
    if u>cut:
        x=early_only(r,u)
        offer=exponential(r,x,1,"A")
        if payoff(r,"A",offer)[1]>=v:
            return "early",x,F(1),[(F(1),"A",offer)]
    if v<=(r+u)/(r+1):
        line=v<=u+F(1,4)
        x=F(r) if line else F(r)/(2*(v-u))-r
        y=r/x
        require(1<x<=r,"not on mixing segment")
        a,b=(exponential(r,x,y,k) for k in "AB")
        mix=(u-h)/(payoff(r,"A",a)[0]-h)
        return ("line" if line else "joint_mix"),x,y,[(mix,"A",a),(1-mix,"B",b)]
    a,b,c=1-2*(v-u),4*v-2-2*u,2*(1-v)
    x=(r-1)*a/b
    y=None if not c else r*b*b/((r-1)**2*a*c)
    return "joint",x,y,[(F(1),"A",(a,b,c))]


@lru_cache(maxsize=4096,typed=True)
def frontier(r,u,v):
    require(type(r)==int and r>=2 and all(type(t) in (int,F) and 0<=t<=1 for t in (u,v)),"invalid target")
    u,v=F(u),F(v)
    kind,x,y,law=solution(r,u,v)
    l=lower(r,u,v,x,y)
    a,b,h=upper(r,law)
    require(a>=u and b>=v and 0<=l<=h<=l+F(1,10**14),"incorrect rate")
    return dict(kind=kind,x=x,y=y,margins=[a,b],law=law,lo=l,hi=h,bits=float(h) if kind!="free" else 0.)


def gap(r):
    l,h=F(1),F(2)
    for z in range(88):
        b=(l+h)/2
        if (3*b**4-4*b**3+b**2-2*b-2<0 if r==2 else b**r<r):
            l=b
        else:
            h=b
    if r==2:
        xl,xh=l*l,h*h
        lo=1+2*(l-1)/(xh*xh+xh+2)
        hi=1+2*(h-1)/(xl*xl+xl+2)
    else:
        xl=xh=F(r)
        lo=1+(r/h-1)/(2*r)
        hi=1+(r/l-1)/(2*r)
    low=bits([(1,lo)])[0]
    high=bits([(1,hi)])[1]
    require(0<high-low<F(1,10**19),"uncertified peak")
    return dict(lo=low,hi=high,x=float(xh),root=(l,h),bits=float(high))
