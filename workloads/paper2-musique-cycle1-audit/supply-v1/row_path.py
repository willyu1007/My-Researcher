"""Ordered year pairs. Exact certificates for a path of overlapping two-step requests."""
from fractions import Fraction as F
from itertools import combinations
from math import log,fsum
from functools import lru_cache

from public_sample import require


def dimensions(m,t):
    require(1<=t<=m and type(m)==type(t)==int,"invalid lengths")
    return divmod(m,t)


def window(m,t):
    q,r=dimensions(m,t)
    out=[F(0)]*(m-t+1)
    for j in range(q):
        out[j*t]+=F(q-j,q*(q+1))
        out[j*t+r]+=F(j+1,q*(q+1))
    require(sum(out)==1,"bad law of starts")
    return out


def cover(m,t):
    q,r=dimensions(m,t)
    return [q+int(i%t<r) for i in range(m)]


def admissible(m,t):
    q,r=dimensions(m,t)
    return r<=q or t-r<=q+1


def maximize(weights,k):
    """Exact max induced weight by k selected vertices, with a witness."""
    table={(0,0):(0,())}
    for idx in range(len(weights)+1):
        out={}
        for (n,last),(w,chosen) in table.items():
            zero=n,0
            out[zero]=max(out.get(zero,(-1,())),(w,chosen))
            if n<k:
                score=w+(weights[idx-1] if last else 0)
                one=n+1,1
                out[one]=max(out.get(one,(-1,())),(score,chosen+(idx,)))
        table=out
    return max(v for (n,_),v in table.items() if n==k)


def exhaust(m,t):
    p=cover(m,t)
    def mass(u):
        chosen=set(u)
        return sum(v for i,v in enumerate(p) if i in chosen and i+1 in chosen)
    return F(max(mass(u) for u in combinations(range(m+1),t+1)),m)


def proof(m,t):
    q,r=dimensions(m,t)
    w=window(m,t)
    cnt=cover(m,t)
    z=[sum(w[max(0,i-t+1):i+1]) for i in range(m)]
    require(z==[F(1,n) for n in cnt],"uneven exposure")
    high,sel=maximize(cnt,t+1)
    require(high>=m and (high==m)==admissible(m,t),"phase boundary failure")
    if high>m:
        a=min(r,t-2)
        b=t-1-a
        edges=list(range(a))+list(range(m-b,m))
        require(sum(cnt[i] for i in edges)>m and len({p for i in edges for p in (i,i+1)})<=t+1,
                "no improving action")
    return dict(ok=high==m,max=F(high,m),exhibit=sel)


def early(m):
    q,r=dimensions(m,3)
    return (F(1,2),F(3*(2*q+1),4*m),F(3*(q+1),2*m))[r]


def edges(nodes):
    return [i for i in sorted(nodes) if i+1 in nodes]


def step(nodes,i):
    return int(i in nodes)*(1+int(i+1 in nodes))


def verify_uniform(m):
    totals=cover(m,3)
    value=F(0)
    for j,weight in enumerate(window(m,3)):
        chosen=range(j,j+4)
        candidates=[sum(step(h,i)*totals[i] for i in edges(chosen)) for h in combinations(chosen,2)]
        value+=weight*F(max(candidates),2*m)
    return value


def tilt(m,x):
    x=F(x)
    require(m>=3 and x>=1,"outside model")
    d=min((x-1)/(2*x),1/(x*x+x+1))
    return [F(1)]*(m-2)+[1-d,1+x*d]


@lru_cache(None)
def shapes(m):
    all_terms=set()
    for u in combinations(range(m+1),4):
        active=edges(u)
        for h in combinations(u,2):
            all_terms.add(tuple((i,step(h,i)) for i in active))
    return tuple(sorted(all_terms))


def check_dual(m,x,z):
    s=x*x+x+1
    require(len(z)==m and min(z)>0,"invalid dual")
    for support in shapes(m):
        require(sum(z[i]*x**v for i,v in support)<=s,"violated log price")
    return True


def gain(m,x):
    x=F(x)
    S=x*x+x+1
    u=(x*x+x/2)/S
    return F(m+2,m)*u-(4*x+1)/(2*m*(x+1))+int(m==4)*(1+u)/(m*(x*x*S+1))


def exact_tilt(m,x):
    x=F(x)
    require(x>1 and ((m==5 and x*x>=3) or (m>=3 and m!=5 and x*x>=x+1)),
            "not in sufficient range")
    z=tilt(m,x)
    if m==4:
        z[0]+=1/(x*x*(x*x+x+1))
    return z


def tilted_rate(m,x):
    x=F(x)
    S=x*x+x+1
    return 2*float(gain(m,x))*log(x)+log(m/S)+fsum(map(log,exact_tilt(m,x)))/m


def tight_price(m,x):
    """Closed-form primal mixture. The verifier below does not use the recurrence."""
    x=F(x)
    z=exact_tilt(m,x)
    S=x*x+x+1
    k=m-4
    recipe=[]
    def put(pos,orientation,scaled):
        if scaled:
            recipe.append(dict(start=pos-1,first=orientation,mass=scaled/m))
    def f(i):
        return (1+(x+1)/x**(i+1) if i%3==1 else 1-1/x**(3*((i+2)//3)))
    U=S*S/(x*(x+1))
    V=S*S/(x+1)**2
    if k<=0:
        earlier=S/(x*x*z[0]) if m==4 else F(0)
        put(1,0,earlier)
        R=S-x*earlier
        U-=earlier
    else:
        for i in range(1,k):
            put(i,0,f(i))
        b=x**3*f(k+1)/(x**3-1)
        put(k,0,f(k)-b/x**2)
        put(k,1,b)
        R=x*x*f(k+2)
    c=(x*V-U)/(x**3-1)
    rest=V-x*x*c
    a=(R-c-rest/x)/(x*x-1/x)
    put(k+2,0,a)
    put(k+2,1,(rest-a)/x)
    put(k+2,2,c)
    # Explicitly form posterior weights on each occupied action.
    for d in recipe:
        j,t=d["start"],d["first"]
        d["posterior"]=[w*z[j+v]/S for v,w in enumerate(((x*x,x,1),(1,x*x,x),(1,1,x*x))[t])]
    cost=fsum(float(d["mass"]*v)*log(v*m) for d in recipe for v in d["posterior"])
    return dict(items=recipe,cost=cost,tilt=z)


def certify_price(m,x,plan):
    x=F(x)
    total=F(0)
    margin=[F(0)]*m
    level=F(0)
    seen=set()
    z=exact_tilt(m,x)
    require(z==plan["tilt"],"invalid dual weights")
    for item in plan["items"]:
        j,t,wt=item["start"],item["first"],item["mass"]
        require(wt>0 and 0<=j<=m-3 and t in (0,1,2) and (j,t) not in seen,"invalid mixture")
        seen.add((j,t))
        total+=wt
        rows=set(range(j,j+4))
        first={j+t,j+t+1}
        post=item["posterior"]
        require(min(post)>0 and sum(post)==1,"not an action posterior")
        for i,p in zip(edges(rows),post,strict=True):
            margin[i]+=wt*p
            v=step(first,i)
            level+=wt*v*p/2
            require(p*(x*x+x+1)==z[i]*x**v,"not a tight response")
    require(total==1 and set(margin)=={F(1,m)},"wrong marginal")
    return level
