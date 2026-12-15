"""Posterior permutation certificates and certified joint-mean information bounds."""
from fractions import Fraction as F
from functools import lru_cache
from collections import Counter
from itertools import accumulate
from pathlib import Path
import sys
import os
from public_sample import require
from collect import read,audited

TARGETS=((F(1,2),F(3,4)),(F(3,4),F(9,10)),(F(9,10),F(19,20)),(F(1),F(1)))


def probability(p):
    require(p and list(p)==sorted(p,reverse=True) and p[-1]>=0 and sum(p)==1,"sorted law required")


def lcm_profile(p,requirements):
    """Least concave majorant by the upper hull. Coordinates and slopes are rational."""
    probability(p)
    n=len(p)
    a=list(accumulate(map(F,p),initial=F(0)))
    for k,b in requirements.items():
        require(1<=k<=n and 0<=b<=1,"invalid list requirement")
        a[k]=max(a[k],F(b))
    stack=[]
    for k,v in enumerate(a):
        while len(stack)>=2:
            i,j=stack[-2:]
            if (a[j]-a[i])*(k-j)>(v-a[j])*(j-i):
                break
            stack.pop()
        stack.append(k)
    q=[]
    for i,j in zip(stack,stack[1:]):
        q.extend([(a[j]-a[i])/(j-i)]*(j-i))
    probability(q)
    require(all(x>=y for x,y in zip(accumulate(q),a[1:],strict=True)),"hull lies below data")
    return q


def mixture(p,q):
    """A rational mixture. Permutations send original identity i to posterior rank per[i]."""
    probability(p)
    probability(q)
    n=len(p)
    require(len(q)==n and all(x<=y for x,y in zip(accumulate(p),accumulate(q))),"not majorized")
    def split(a,b):
        m=len(a)
        if a==b:
            return {tuple(range(m)):F(1)}
        if a[0]==a[-1]:
            return {tuple((i+j)%m for i in range(m)):F(1,m) for j in range(m)}
        k=next(i for i in range(m-1) if b[i]>=a[0]>=b[i+1] and b[i]>b[i+1])
        t=(a[0]-b[k+1])/(b[k]-b[k+1])
        rest=b[:k]+[b[k]+b[k+1]-a[0]]+b[k+2:]
        weights=Counter()
        for perm,w in split(a[1:],rest).items():
            for head,u in ((k,t),(k+1,1-t)):
                if u:
                    tail=tuple(i if i<head else i+1 for i in perm)
                    weights[(head,)+tail]+=u*w
        return weights
    answer=split(list(map(F,p)),list(map(F,q)))
    require(sum(answer.values())==1 and all(v>0 for v in answer.values()) and
            all(sorted(s)==list(range(n)) for s in answer) and
            all(sum(w*q[s[i]] for s,w in answer.items())==p[i] for i in range(n)),"bad mixture")
    return answer


_SCALE=10**36
_N=44


def small_log(x):
    # z <= 1/3. Floor each term on a 10^-36 grid. Remaining tail < 10^-36.
    require(1<=x<=2 and 9*_SCALE<4*3**(2*_N+1),"series certificate")
    z=(x-1)/(x+1)
    a,b=z.numerator,z.denominator
    c,d=a,b
    total=0
    for j in range(_N):
        total+=(2*c*_SCALE)//((2*j+1)*d)
        c*=a*a
        d*=b*b
    return F(total,_SCALE),F(total+_N+1,_SCALE)


@lru_cache(maxsize=8192)
def log_enclosure(x):
    x=F(x)
    require(x>0,"nonpositive argument")
    if x<1:
        lo,hi=log_enclosure(1/x)
        return -hi,-lo
    k=x.numerator.bit_length()-x.denominator.bit_length()
    if x<2**k:
        k-=1
    a,b=small_log(x/F(2**k))
    l,r=small_log(F(2))
    return a+k*l,b+k*r


def bits(terms):
    lo,hi=F(0),F(0)
    for wt,x in terms:
        if wt:
            l,r=log_enclosure(x)
            lo+=min(wt*l,wt*r)
            hi+=max(wt*l,wt*r)
    l,r=log_enclosure(F(2))
    # Only called for nonnegative information costs or a weak dual lower bound.
    return min(lo/r,lo/l),max(hi/r,hi/l)


def cost(p,q):
    return bits([(-v,v) for v in p if v]+[(v,v) for v in q if v])


def bracket(value,goal):
    require(value(F(1))<=goal<1,"no finite increasing solution")
    if value(F(1))==goal:
        return F(1)
    left,right=F(1),F(2)
    while value(right)<goal:
        left,right=right,2*right
    for _ in range(72):
        mid=(left+right)/2
        if value(mid)<goal:
            left=mid
        else:
            right=mid
    return right


def aggregate(sizes,x,y):
    """Uniform conditional priors, two expected floors. The upper endpoint is always feasible."""
    require(sizes and all(m>=2 and w>0 for m,w in sizes.items()) and 0<=x<=1 and 0<=y<=1,
            "invalid size or target")
    x,y=F(x),F(y)
    weights={m:F(w,sum(sizes.values())) for m,w in sizes.items()}
    base=sum(w/m for m,w in weights.items())
    u,v=F(1),F(1)
    def second(u,v):
        t=(1+u)*v
        return sum(w*t/(t+m-2) for m,w in weights.items())
    if x==1 or y==1:
        r=max(F(1,2),x)
        profiles={m:[r,1-r]+[F(0)]*(m-2) for m in sizes}
        terms=[(w,F(m)) for m,w in weights.items()]+[(t,t) for t in (r,1-r) if t]
        dual=bits(terms)[0]
        kind="support"
        u=v=None
    else:
        if x<=base and y<=2*base:
            kind="free"
        elif 2*x<=y:
            kind="second"
            v=bracket(lambda z:second(1,z),y)
        elif x<y and second(x/(y-x),1)<=y:
            kind="joint"
            u=x/(y-x)
            v=bracket(lambda z:second(u,z),y)
        else:
            kind="first"
            u=bracket(lambda z:z/(z+1)*second(z,1),x)
        require(min(u,v)>=1,"negative shadow price")
        profiles={}
        terms=[(x,u),(y,v)]
        for m,w in weights.items():
            normal=(1+u)*v+m-2
            profiles[m]=[u*v/normal,v/normal]+[1/normal]*(m-2)
            terms.append((w,F(m)/normal))
        dual=bits(terms)[0]
    terms=[]
    for m,w in weights.items():
        q=profiles[m]
        probability(q)
        mixture([F(1,m)]*m,q)
        terms+=[(w*z,m*z) for z in q if z]
    primal=bits(terms)[1]
    achieved=[sum(w*sum(profiles[m][:k]) for m,w in weights.items()) for k in (1,2)]
    require(achieved[0]>=x and achieved[1]>=y,"infeasible upper")
    require(F(0)<=primal-dual<F(1,10**10),"failed squeeze")
    return dict(prices_exp=[u,v],active=kind,interval=[max(F(0),dual),primal],
                achieved=achieved,profiles=profiles)


def jsonable(x):
    if isinstance(x,F):
        return str(x)
    if isinstance(x,(tuple,list)):
        return [jsonable(z) for z in x]
    if isinstance(x,dict):
        return {str(k):jsonable(z) for k,z in x.items()}
    return x


def exact(p,x,y):
    q=lcm_profile(p,{1:x,2:y})
    mix=mixture(p,q)
    interval=cost(p,q)
    require(0<=interval[1]-interval[0]<F(1,10**10),"uncertain individual cost")
    return dict(p=p,q=q,targets=[x,y],mean=[q[0],sum(q[:2])],
                permutations=[dict(rank=k,weight=v) for k,v in sorted(mix.items())],
                interval=interval,bits=float(interval[-1]))


def compare(sizes):
    n=sum(sizes.values())
    weights={m:F(v,n) for m,v in sizes.items()}
    base=sum(w/m for m,w in weights.items())
    rows=[]
    for x,y in TARGETS:
        individual={m:exact([F(1,m)]*m,x,y) for m in sizes}
        expected=[sum(weights[m]*r["interval"][j] for m,r in individual.items()) for j in (0,1)]
        joint=aggregate(sizes,x,y)
        l,r=joint["interval"]
        require(expected[1]>=l,"joint exceeds individual")
        avg=expected[1]
        uniform=sum(weights[m]*sum(v["q"][:1]) for m,v in individual.items())
        rows.append(dict(targets=[x,y],individual=individual,average_interval=expected,joint=joint,
                         average_bits=float(avg),joint_bits=float(r),interval_width=float(r-l),
                         gap_bits=float(avg-r),first_expected_individual=float(uniform)))
    p=[F(t,100) for t in (47,21,18,9,5)]
    extra=[exact(p,x,y) for x,y in (*TARGETS,(F(48,100),F(74,100)))]
    return jsonable(dict(sizes=sizes,players=n,prior="uniform within player",
           no_signal=[float(base),float(2*base)],rows=rows,nonuniform=extra))


def check(root,capture=False):
    z=read(root/"checks/sports-inventory.json")["sizes"]
    sizes={int(k):v for k,v in z["size_counts"].items()}
    require(sum(sizes.values())==z["usable"]==7273 and sum(k*v for k,v in sizes.items())==
            z["contexts"]==37827,"fixed counts changed")
    results=compare(sizes)
    audited(root/"checks/information.json",results,capture)
    print(results["no_signal"])
    for r in results["rows"]:
        print(r["targets"],r["joint"]["active"],r["average_bits"],r["joint_bits"],
              r["gap_bits"],r["interval_width"])
    for r in results["nonuniform"]:
        print(r["targets"],r["q"],r["bits"],len(r["permutations"]))


if __name__=="__main__":
    check(Path(os.environ["P516_SUPPLY"]),sys.argv[1:]==["capture"])
