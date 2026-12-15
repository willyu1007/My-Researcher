"""Independent labeled actions, channels and exact sign brackets for the noise example."""
from itertools import combinations,product
from math import log2,fsum
from collections import Counter,defaultdict
from functools import lru_cache
from fractions import Fraction as F
from pathlib import Path
import os,sys

import place_noise as n
from public_sample import sha,require
from collect import audited


def profiles(d):
    a,b=d
    return tuple(tuple((1+int(z+2 in s)) if z//2 in s else 0 for z in range(4)) for s in (a,b))


def actions():
    for later in combinations(range(6),4):
        for first in combinations(later,2):
            yield (first,later)


CANDIDATES=tuple(profiles(d) for d in actions())


def all_rewards(p):
    for h in CANDIDATES:
        yield tuple(tuple(sum(p[e]*v[obs^e] for e in range(4)) for v in h) for obs in range(4))


def caps(p):
    rows=list(all_rewards(p))
    a=max(v[0][0] for v in rows)
    b=max(v[0][1] for v in rows)
    count=max(v.count((a,b)) for v in rows)
    require(count>0,"incompatible maxima")
    return F(a,2*sum(p)),F(b,2*sum(p)),count


def policy_action(name,i):
    first=(i//2,i+2) if name[0]=="A" else (0,1)
    other=i^{"R":1,"C":2,"D":3}[name[1]]
    later=(0,1,i+2,other+2)
    return tuple(sorted(first)),tuple(sorted(later))


def information(joint):
    marginal=Counter()
    for (signal,d),w in joint.items():
        marginal[d]+=w
    return fsum(w*log2(4*w/marginal[d]) for (signal,d),w in joint.items() if w>0)


def verify(opt,p):
    y_joint,x_joint=Counter(),Counter()
    for x,y,i in product(range(4),repeat=3):
        d=policy_action(opt["action"],i)
        mass=p[x^y]*opt["posterior"][y^i]/4
        y_joint[y,d]+=mass
        x_joint[x,d]+=mass
    rewards=[fsum(w*profiles(d)[k][x]/2 for (x,d),w in x_joint.items()) for k in (0,1)]
    return dict(early=rewards[0],late=rewards[1],observed=information(y_joint),intent=information(x_joint))


EXAMPLE=(68,12,17,3)
BASE=10**28


def root100(z):
    # Exact integer bracketing, using an integer 100th root on a scaled argument.
    t=z.numerator*BASE**100//z.denominator
    l,h=0,1<<((t.bit_length()+99)//100)
    while l+1<h:
        mid=(l+h)//2
        if mid**100<=t:
            l=mid
        else:
            h=mid
    require(l**100<=t<h**100,"root interval")
    return l


@lru_cache(maxsize=4096)
def exact(t,x):
    u,v=profiles(policy_action(t,0))
    total=0
    for j in range(4):
        a=sum(w*u[k^j] for k,w in enumerate(EXAMPLE))
        b=sum(w*v[k^j] for k,w in enumerate(EXAMPLE))
        total+=root100(F(x)**a * (2**b))
    return total


def signed(t,s,x):
    if t==s:
        return 0
    d=exact(t,x)-exact(s,x)
    require(abs(d)>4,"undecided")
    return 1 if d>0 else -1


def isolate(t,s,l,h):
    left,right=signed(t,s,l),signed(t,s,h)
    require(left!=right,"signs")
    l,h=F(l),F(h)
    for _ in range(48):
        z=(l+h)/2
        if signed(t,s,z)==left:
            l=z
        else:
            h=z
    return dict(comparison=[t,s],lo=str(l),hi=str(h),signs=[left,right],approximation=float((l+h)/2))


def witness():
    results=[isolate("AR","AC",1,2),isolate("AR","BC",4,8),
             isolate("AC","BC",4,8),isolate("AR","AC",8,128)]
    require(all(F(a["hi"])<F(b["lo"]) for a,b in zip(results,results[1:])),"crossing order")
    proof=[]
    for x,who in [(2,"BC"),(8,"AR"),(128,"AC")]:
        require(all(signed(who,t,x)>0 for t in n.ACTIONS if t!=who),"bad policy")
        proof.append(dict(x=x,chosen=who,lower_times_base={t:exact(t,x) for t in n.ACTIONS}))
    return dict(roots=results,proof=proof,scale=BASE,width=4)


def distributions():
    for a in range(13):
        for b in range(13-a):
            for c in range(13-a-b):
                yield "all",(a,b,c,12-a-b-c)
    for a,b in product(range(12,25),repeat=2):
        yield "independent",(a*b,a*(24-b),(24-a)*b,(24-a)*(24-b))


def suite():
    count=Counter()
    errors=0.
    for kind,nums in distributions():
        count[kind]+=1
        d=sum(nums)
        truth=caps(nums)
        count["simultaneous_"+str(truth[2])]+=1
        require(truth[:2]==n.maximum([F(q,d) for q in nums]),"endpoint")
        rewards=list(all_rewards(nums))
        p=[t/d for t in nums]
        a,b=sum(nums[:2])/d,(nums[0]+nums[2])/d
        for t in n.ACTIONS:
            alt=profiles(policy_action(t,0))
            require(all(tuple(c)==tuple(v) for c,v in zip(n.profiles(t),alt,strict=True)),"base gains")
            pay=rewards[CANDIDATES.index(alt)]
            require(all(abs(c/d-k)<1e-12 for m,g in enumerate(n.profiles(t))
                       for c,k in zip((v[m] for v in pay),n.convolution(p,g),strict=True)),"convolution")
        for x,y in product((1,1.05,1.5,2,3,4,8,16,64,128),(1,1.5,2,4,16,64)):
            count["prices"]+=1
            value=max(log2(fsum(x**(i/d)*y**(j/d) for i,j in row)/4) for row in rewards)
            opt=n.best(p,x,y)
            cmp=n.performance(opt,p)
            real=verify(opt,p)
            error=max(abs(cmp[k]-v) for k,v in real.items())
            errors=max(errors,error,abs(value-cmp["net"]),abs(opt["price"]-value))
            win=[t for t in n.ACTIONS if abs(n.proposal(t,p,x,y)["price"]-value)<1e-11]
            count["tied"]+=int(len(win)>1)
            count["both_positive"]+=int(x>1 and y>1)
            if kind=="independent":
                require(any(q[-1]!="D" for q in win),"diagonal")
                if a>=b:
                    require(any(q[-1]=="R" for q in win),"row")
                if a*(1+b)<=1+1e-14:
                    require(any(q[0]=="B" for q in win),"early")
    require(errors<=1e-10,"channel disagreement")
    return dict(count=count,max_error=errors,actions=len(CANDIDATES),example=witness(),
                code={p.name:sha(p.read_bytes()) for p in (Path(__file__),Path(n.__file__))})


if __name__=="__main__":
    require(sys.argv[1:] in (["record"],["check"]),"stage")
    r=suite()
    audited(Path(os.environ["P516_SUPPLY"])/"checks/place-noise.json",r,sys.argv[1]=="record")
    print(r["count"],r["max_error"])
