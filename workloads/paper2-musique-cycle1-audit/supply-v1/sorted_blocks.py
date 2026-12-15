"""When the designer sees the prior. Rational transfer and a separate tangent check."""
from fractions import Fraction as F
from collections import Counter
from random import Random
from pathlib import Path
import sys,os
from block_break import dominant,example,verify
from information import bits,jsonable
from blocks import perfect
from public_sample import require
from collect import audited


def raised(y,V):
    remaining=V
    for j,x in enumerate(sorted(y,reverse=True)):
        b=remaining/(len(y)-j)
        if b>=x:
            return [max(b,z) for z in y]
        remaining-=x
    raise ValueError("excess placement")


def inputs(p,a,c):
    n,s=len(p),len(a)
    require(n>s>0 and n%s==0 and len(c)==n and min(p)>0 and sum(p)==1
            and a==sorted(a,reverse=True) and min(a)>=0 and dominant(a,c),"invalid mixture")


def build(p,a,c):
    p,a,c=[list(map(F,x)) for x in (p,a,c)]
    inputs(p,a,c)
    s,n=len(a),len(c)
    tau=perfect(p,s)[-1]
    high=[i for i in range(n) if p[i]>tau]
    V=sum(a)
    pi=[sum(p[i:i+s]) for i in range(0,n,s)]
    require(all(pi[i//s]==max(pi) for i in high),"a high prior outside maximal blocks")
    q=[]; r=[]; w=[]; receivers=[]
    for j,l in enumerate(pi):
        y=c[s*j:s*(j+1)]
        M=max(y)
        w.append(raised(y,V))
        q.append(sum(y)/V if V else l)
        cap=max(l-(1-l)/M,0) if M and any(i//s==j for i in high) else 0
        if cap>q[-1]:
            receivers.append(j)
        r.append(max(q[-1],cap))
    move=sum(r)-1
    for j,l in enumerate(pi):
        claim=min(move,max(q[j]-l,0))
        r[j]-=claim
        move-=claim
    require(move==0 and sum(r)==1,"unfunded")
    return dict(q=q,r=r,w=w,receivers=receivers,high=high)


def certify(p,a,c,info):
    """Check the final allocation directly, without reconstructing the transfer."""
    p,a,c=[list(map(F,x)) for x in (p,a,c)]
    inputs(p,a,c)
    s,n=len(a),len(c)
    r,w=info["r"],info["w"]
    require(sum(r)==1 and min(r)>=0 and len(r)==len(w)==n//s,"allocation drift")
    tau=perfect(p,s)[-1]
    z0=[min(F(1),x/tau) for x in p]
    z=[]
    for j,(y,l) in enumerate(zip(w,r,strict=True)):
        require(len(y)==s and dominant(a,y),"invalid within-block choice")
        pi=sum(p[j*s:(j+1)*s])
        z.extend(pi*(1+x)/(1+l*b) for x,b in zip(c[j*s:(j+1)*s],y,strict=True))
    gap=1-sum(x*h/t for x,h,t in zip(p,z,z0,strict=True))
    require(sum(z0)==s and sum(z)<=s and all(h<=1 for h,x in zip(z,p) if x>tau)
            and gap>=0,"false tangent comparison")
    return gap


def branch(s):
    row=example(s)
    h,a,b=verify(row["parameters"])["prior"]
    p=[h]+[a]*(s-1)+[b]*s
    # Reorder the same columns of both the prior and the feasible full allocation.
    c=[F(7)]+[F(0)]*(s-1)+[F(3*(s-1),s)]*s
    shape=[7]+[3]*(s-1)
    old=sum(p[:s])
    require(b>a and old<F(1,2),"bad witness")
    pairs=sorted(zip(p,c,strict=True),reverse=True)
    p,c=map(list,zip(*pairs))
    r=build(p,shape,c)
    new=sum(p[:s])
    slack=certify(p,shape,c,r)
    improvement=bits([(old,1/old),(1-old,1/(1-old)),(new,new),(1-new,1-new)])
    require(improvement[0]>0,"grouping failed")
    return dict(rescued=True,size=s,arbitrary_excess=row["gain_excess_bits"],
                first_mass_before=float(old),first_mass_after=float(new),
                reduction_in_perfect_list_bits=float(improvement[0]),slack=float(slack))


def evaluate():
    rng=Random(51616011)
    stats=Counter()
    for s in (*range(1,43),50,64,100,128):
        for j in range(32):
            k=2+j%4
            n=k*s
            p=[rng.randint(1,100) for _ in range(n)]
            if j%5==1:
                p=[rng.randint(1,100) for _ in range(s)]*k
            elif j%5==2:
                p=[10*n]+[1]*(n-1)
            elif j%5==3:
                p=[1]*n
            else:
                p=sorted(p,reverse=True)
            p=[F(i,sum(p)) for i in p]
            a=sorted([F(rng.randint(0,25),rng.randint(1,7)) for _ in range(s)],reverse=True)
            if j%11==0:
                a=[F(17)]*s
            if j==13:
                a=[F(0)]*s
            c=[F(0)]*n
            count=rng.randint(1,5)
            for _ in range(count):
                draw=rng.sample(range(n),s)
                for i,x in zip(draw,a,strict=True):
                    c[i]+=x/count
            r=build(p,a,c)
            gap=certify(p,a,c,r)
            stats["total"]+=1
            stats["transfer"]+=bool(r["receivers"])
            stats["multiple_high_blocks"]+=len({i//s for i in r["high"]})>1
            stats["above38"]+=s>=39
            stats["exact_tangent"]+=gap==0
    return dict(tests=stats,witness=[branch(s) for s in (39,40,50,100,1000)])


if __name__=="__main__":
    path=Path(os.environ["P516_SUPPLY"])/"checks/design-blocks.json"
    report=evaluate()
    audited(path,jsonable(report),sys.argv[1:]==["capture"])
    print(report)
