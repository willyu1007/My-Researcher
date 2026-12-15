"""Rational checks for the multi-cut extension, including a failure at large block size."""
from fractions import Fraction as F
from itertools import accumulate
from collections import Counter
from random import Random
from pathlib import Path
import os
import sys

from blocks import check_prices,perfect
from information import bits,jsonable
from collect import audited
from public_sample import require


def monotone():
    a=(F(2),F(1))
    x,y=F(2,5),F(1,10)
    u,full=check_prices((x,x,y,y),a,F(2))
    v,restricted=check_prices((x,y),a,F(1))
    need=full-restricted
    gain=sum(u[:2])-sum(v)
    require(need==F(-1,60) and 2*need+gain==F(-1,60),"unexpected slope")
    return dict(slope=need,last_price_slope=2*need+gain,full=full,one_block=restricted)


def dominant(a,z):
    z=sorted(z,reverse=True)
    return (min(z)>=0 and sum(a)==sum(z) and
            all(x>=y for x,y in zip(accumulate(a),accumulate(z))))


def fill(c,total):
    u=sorted(c,reverse=True)
    for j in range(len(c)):
        t=(total-sum(u[:j]))/(len(c)-j)
        if t>=u[j]:
            return [max(t,x) for x in c]
    raise ValueError("mass beyond total")


def transfer(p,a,c):
    m,s=len(p),len(a)
    V=sum(a)
    require(m%s==0 and m>s and len(c)==m and min(p)>0 and sum(p)==1 and V>0
            and list(a)==sorted(a,reverse=True) and min(a)>=0 and dominant(a,c),"invalid price data")
    tau=perfect(p,s)[-1]
    b=F(s,V)
    T=s*tau
    D=1-T
    theta=D*(1+b)/(1+D*b)
    result=[]
    for start in range(0,m,s):
        x=list(map(F,c[start:start+s]))
        y=p[start:start+s]
        score=[max(val,tau) for val in y]
        d=(sum(score)-T)/D if D else F(0)
        q=sum(x)/V
        r=q+theta*(d-q)
        w=fill(x,V)
        require(dominant(a,w) and 0<=r<=1,"invalid completed exposure")
        z=[r*i for i in w]
        bound=sum(k*(1+i)/(1+j) for k,i,j in zip(score,x,z))
        upper=T*(q+b)/(r+b)+D*d*(1+V*q)/(1+r*V*q)
        require(bound<=upper,"uniform averaging failed")
        if d<q or s*q*(1-q)<=1+b or D==0:
            require(upper<=1,"dominant-price arithmetic")
        else:
            raise ValueError("outside the proved region")
        result+=z
    require(sum(result)==V,"inconsistent block weights")
    return result


def candidate(s,q,l,v):
    m=s-1
    v,q,l=map(F,(v,q,l))
    M=q*s*v
    r=l-(1-l)/M
    if not 0<r<1 or M<=v:
        return None
    C=(1-q)*v
    B=s*C/m
    u=l/(1+r*B)
    z=(1-l)*(1+C)/(1+(1-r)*v)
    Z=m*u+s*z
    if Z<=m:
        return None
    L=s*z*v/(1+(1-r)*v)-m*u*B/(1+r*B)
    if L<=0:
        return None
    h=L/(L+Z*M/(1+r*M))
    if s*h<=1 or h/(1+r*M)<(1-h)*u/Z/(1+r*B):
        return None
    return dict(s=s,M=M,B=B,v=v,l=l,r=r,u=u,z=z,Z=Z,h=h)


def verify(record):
    s=record["s"]
    M,B,v,l,r,u,z,Z,h=(F(record[a]) for a in ("M","B","v","l","r","u","z","Z","h"))
    m=s-1
    require(type(s) is int and s>=2 and 1>l>0 and 0<r<1 and M>B>0 and
            M+m*B==v*s and l*(1+M)==1+r*M,"wrong price schedule")
    C=m*B/s
    require(u*(1+r*B)==l and z*(1+(1-r)*v)==(1-l)*(1+C) and
            Z==m*u+s*z and Z>m and max(u,z)<1,"not a strict witness")
    a,b=(1-h)*u/Z,(1-h)*z/Z
    tau=(1-h)/m
    require(h+m*a+s*b==1 and 0<min(a,b)<=max(a,b)<tau<h<1,"bad prior")
    g1,g2,g3=h/(1+r*M),a/(1+r*B),b/(1+(1-r)*v)
    require(g1>=g2 and M*g1+m*B*g2==s*v*g3,"wrong tangent")
    # Compare the exhibited full value against the restricted optimum.
    # The last two terms subtract the actual block loss at perfect last credit.
    pi=h+m*a
    price=[(h,(1+M)/(1+r*M)),(m*a,1/(1+r*B)),(s*b,(1+C)/(1+(1-r)*v))]
    benchmark=[(h,1/pi),(m*a,a/(tau*pi)),(s*b,b/(tau*(1-pi)))]
    extra=bits(price+[(-w,x) for w,x in benchmark])
    ident=bits([(1-h,Z/m),(pi,pi/l),(1-pi,(1-pi)/(1-l))])
    require(extra[0]>0 and max(extra[0],ident[0])<=min(extra[1],ident[1]),"nonpositive advantage")
    return dict(target_bound_bits=bits(benchmark),price_gap_bits=bits(price),lower_bits=extra[0],
                gap_bits=float(extra[0]),prior=[h,a,b],weights=[M,B],block=pi)


def distribute(p,a,c):
    """Every price problem through 38. Transfer a full c to whole-block exposures."""
    a,c,p=[list(map(F,x)) for x in (a,c,p)]
    n,s=len(c),len(a)
    require(len(p)==n and n%s==0 and n>s and 2<=s<=38 and sum(p)==1 and min(p)>0 and
            a==sorted(a,reverse=True) and min(a)>=0 and dominant(a,c),"invalid inputs")
    V=sum(a)
    if not V:
        return dict(receivers=0,charge=0,sum=F(s))
    v=V/s
    l=[]; q=[]; M=[]; r=[]; w=[]; pos=[]
    for block,i in enumerate(range(0,n,s)):
        t=c[i:i+s]
        l.append(sum(p[i:i+s]))
        q.append(sum(t)/V)
        M.append(max(t))
        w.append(fill(t,V))
        require(dominant(a,w[-1]),"invalid augmentation")
        cap=l[-1]-(1-l[-1])/M[-1] if M[-1] else 0
        if cap>q[-1]:
            pos.append(block)
        r.append(max(q[-1],cap))
    P=sum(l[i] for i in pos)
    K=sum(r[i] for i in pos)
    require(0<=K<=P<1,"no available donors")
    t=(1-K)/(1-P)
    debt=sum(r)-1
    charge=0
    for i in range(len(l)):
        if i not in pos and debt>0 and q[i]>t*l[i]:
            pay=min(debt,q[i]-t*l[i])
            r[i]-=pay
            debt-=pay
            charge+=1
    require(debt==0 and sum(r)==1 and min(r)>=0,"incomplete transfer")
    total=0
    for i,z in enumerate(w):
        numerators=c[s*i:s*(i+1)]
        vals=[l[i]*(1+j)/(1+r[i]*h) for j,h in zip(numerators,z)]
        mean=sum(vals)/s
        total+=sum(vals)
        require(max(vals)<=1 and min(vals)>0,"bad product bound")
        bound=l[i]*(1+v*q[i])/(1+v*r[i])
        require(mean<=bound,"unjustified averaging")
        rho=(1-P)/(1+(1-K)*v)
        goal=l[i]+(q[i]-r[i])*v*rho
        if i in pos:
            if M[i]>=v:
                B=(V-M[i])/(s-1)
                C=(V*q[i]-M[i])/(s-1)
                bound=(1+(s-1)*l[i]*(1+C)/(1+r[i]*B))/s
            require(rho<=(1-l[i])/(1+(1-r[i])*v),"wrong receiving rate")
        require(mean<=bound<=goal,"failed transfer inequality")
    require(total<=s,"invalid total inclusion")
    return dict(receivers=len(pos),charge=charge,sum=total)


def example(s):
    require(s>=39,"first universal failure is at 39")
    n=s-1
    row=candidate(s,F(7,3*s+4),F(1,4),F(3*s+4,s))
    cert=verify(row)
    h,a,b=cert["prior"]
    Z=row["Z"]
    require(row["M"]==7 and row["B"]==3 and row["r"]==F(1,7) and
            row["u"]==F(7,40) and row["z"]==F(21*(4*s-3),4*(25*s+24)) and
            Z-n==F(15*s*s-597*s+792,40*(25*s+24)) and h>F(1,14),"bad symbolic bound")
    # Uniformly order all but one of the s last-block members after the first item.
    # Relative to this uniform law an input from block 2 multiplies its inclusion by 4.
    normal=F(4*s-3,s)
    included=F(4)/normal
    excluded=1/normal
    require((n*included+excluded)/s==1 and h+n*a+b*(n*included+excluded)==1,"bad signal mean")
    hit=h+b*n*included
    terms=[(b*n*included,included),(b*excluded,excluded)]
    info=bits(terms)
    value=bits([(h,F(8)),(s*b,normal)])
    bound=bits([(h,2),(n*a,F(10,7)),(s*b,1+F(6,7)*row["v"])])
    price=bits([(h,2),(hit,4)])
    need=cert["target_bound_bits"]
    require(max(value[0],price[0]-info[1])<=min(value[1],price[1]-info[0]),"channel utility mismatch")
    gap=price[0]-info[1]-bound[1]-need[1]
    require(gap>0,"the exhibited floors do not contradict the bound")
    return dict(h=h,discounted_first=h,discounted_last=hit,gain_excess_bits=float(gap),
                benchmark_bits=float(need[1]),feasible_full_bits=float(info[1]),
                restricted_lower_bits=float(price[0]-bound[1]),parameters=row)


def stress():
    rng=Random(51615971)
    counts=Counter()
    for s in range(2,39):
        for j in range(48):
            n=s*(2+j%4)
            raw=lambda: rng.choice([1,2,3,7,11,111,321,32768])
            u=[raw() for _ in range(n)]
            if j%3==1:
                u[0]=sum(u)*4
            p=[F(x,sum(u)) for x in u]
            if j%7==0:
                a=[F(1)]*s
            elif j%7==1:
                a=[F(13)]+[F(0)]*(s-1)
            else:
                a=sorted([F(raw(),rng.choice([1,137,102400])) for _ in range(s)],reverse=True)
            c=a+[F(0)]*(n-s)
            rng.shuffle(c)
            for _ in range(j%5):
                d=c.copy()
                rng.shuffle(d)
                c=[(r+3*t)/4 for r,t in zip(c,d)]
            trial=distribute(p,a,c)
            counts["instances"]+=1
            counts["receiving_blocks"]+=trial["receivers"]
            counts["paying_blocks"]+=trial["charge"]
            counts["multi"]+=int(trial["receivers"]>=2)
            if s<=4:
                transfer(p,a,c)
                counts["direct_small"]+=1
    first=candidate(2000,F(1,10),F(2,5),1)
    samples={str(j):example(j) for j in (39,40,41,50,100,2000,10**9)}
    for i in range(39,1001):
        example(i)
        counts["failures_certified"]+=1
    return jsonable(dict(counts=counts,nonmonotone=monotone(),selected=samples,
                         first_guess=first,first_certified=verify(first)))


if __name__=="__main__":
    data=stress()
    print(data["counts"],data["selected"]["39"])
    audited(Path(os.environ["P516_SUPPLY"])/"checks/block-break.json",data,sys.argv[1:]==["capture"])
