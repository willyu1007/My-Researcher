"""Certified information at two nested cuts on finite gain arrays.

All gains use integer half-steps. Only propose() uses floating optimization.
Certificates are joint mass tables and rational exponential dual variables.
No article or solution text is required for their verification.
"""
from fractions import Fraction as F
from itertools import accumulate, combinations, product
from math import exp

from information import bits
from public_sample import require


def rational(x):
    require(type(x) in (F,int,str),"use exact integers or ratios")
    return F(x)


def compress(a):
    a=list(a)
    require(a and len(a[0])>0 and all(len(y)==len(a[0]) and
            all(len(g)==2 and all(type(x) is int for x in g) and 0<=g[0]<=g[1]<=2 for g in y)
            for y in a),"invalid gain table")
    cols=sorted(set(tuple(tuple(v) for v in y) for y in a))
    return tuple(x for x in cols if not any(y!=x and all(ax<=ay and bx<=by
                 for (ax,bx),(ay,by) in zip(x,y)) for y in cols))


def slates(offers,documents):
    docs=tuple(documents)
    require(len(docs)==len(set(docs))>=4 and all(len(z)==2 and all(bundle and bundle<=set(docs)
            for choices in z for bundle in choices) for z in offers),"invalid routes")
    def value(steps,selection):
        return next((j for j,opts in enumerate(steps)
                     if not any(bundle<=selection for bundle in opts)),2)
    def columns():
        for large in combinations(docs,4):
            for small in combinations(large,2):
                yield [(value(row,set(small)),value(row,set(large))) for row in offers]
    return compress(columns())


def upper_floors(a,p):
    """Best top-j sum, separately per cut. No nestedness or identities assumed in the bound."""
    def at(k):
        cum=[list(accumulate(sorted([v[k] for v in y],reverse=True))) for y in a]
        cap=[0]+list(map(max,zip(*cum)))
        return sum(w*(t-s) for w,s,t in zip(sorted(map(F,p),reverse=True),cap,cap[1:]))/2
    return (at(0),at(1))


def check(a,p,u):
    require(a==compress(a),"use the canonical gain table")
    p,u=tuple(map(rational,p)),tuple(map(rational,u))
    require(len(u)==2 and min(u)>=0 and max(u)<=1 and len(p)==len(a[0])
            and min(p)>0 and sum(p)==1,"invalid input")
    return p,u


def dot(g,t):
    return g[0]*t[0]+g[1]*t[1]


def room(a,p,u,t):
    row=[max(dot(t,y[i]) for y in a) for i in range(len(p))]
    return sum(x*r for x,r in zip(row,p))-2*dot(t,u),row


def faces(a,p,u):
    """All normal directions where the support of the attainable gain polygon could change."""
    directions={(1,0),(0,1)}
    for row in zip(*a):
        for (x,y),(s,t) in combinations(sorted(set(row)),2):
            if x<s and t<y:
                directions.add((y-t,s-x))
    active=[]
    for t in sorted(directions):
        dist,_=room(a,p,u,t)
        if dist<0:
            return t,[]
        if not dist:
            active.append(t)
    return None,active


def restrict(a,p,u,active):
    rows=[[True]*len(a) for _ in p]
    for price in active:
        t=tuple(map(rational,price))
        require(len(t)==2 and min(t)>=0 and sum(t)>0,"invalid support price")
        gap,peak=room(a,p,u,t)
        require(gap==0,"not a supporting face")
        for i,x in enumerate(peak):
            for j,y in enumerate(a):
                if dot(t,y[i])!=x:
                    rows[i][j]=False
    require(all(any(r) for r in rows),"empty face")
    return rows


def blend(points,target):
    """A 2D upper convex hull meets the northeast quadrant iff a chord does."""
    a=list(points)
    for z in a:
        if all(x>=y for x,y in zip(z,target)):
            return [(z,F(1))]
    for v,w in combinations(a,2):
        low,high=F(0),F(1)
        for x,y,t in zip(v,w,target):
            if x>y:
                low=max(low,(t-y)/(x-y))
            elif x<y:
                high=min(high,(y-t)/(y-x))
            elif x<t:
                break
        else:
            if low<=high:
                return [(v,low),(w,1-low)]
    return None


def mean(a,table):
    return tuple(sum(a[j][i][k]*w for i,r in enumerate(table) for j,w in enumerate(r))/2
                 for k in (0,1))


def independent(a,p,u):
    points={tuple(sum(x*g[k] for x,g in zip(p,y))/2 for k in (0,1)):j for j,y in enumerate(a)}
    take=blend(points,u)
    if take is not None:
        w=[F(0)]*len(a)
        for z,x in take:
            w[points[z]]=x
        return [[v*x for v in w] for x in p]


def pure(a,p,u,allowed=None,initial=None):
    """Complete any sub-probability joint table using at most two deterministic maps."""
    m,n=len(p),len(a)
    initial=initial if initial is not None else [[F(0)]*n for _ in p]
    coins=tuple(F(x)-sum(r) for x,r in zip(p,initial))
    if min(coins)<0:
        return None
    fixed=mean(a,initial)
    goal=tuple(x-y for x,y in zip(u,fixed))
    choices=[]
    for i in range(m):
        row={y[i]:j for j,y in enumerate(a) if allowed is None or allowed[i][j]}
        best=[j for (x,y),j in row.items() if not any(x<=s and y<=t and (x,y)!=(s,t) for s,t in row)]
        choices.append(best)
    points={tuple(sum(coins[i]*a[j][i][k] for i,j in enumerate(v))/2 for k in (0,1)):v
            for v in product(*choices)}
    take=blend(points,goal)
    if take is not None:
        out=[list(row) for row in initial]
        for z,w in take:
            for i,j in enumerate(points[z]):
                out[i][j]+=w*coins[i]
        return out


def confirm(a,p,u,result):
    p,u=check(a,p,u)
    status=result["status"]
    if status=="impossible":
        t=tuple(map(rational,result["separator"]))
        require(len(t)==2 and min(t)>=0 and room(a,p,u,t)[0]<0,"not strictly separated")
        return None
    require(status in ("zero","positive","unresolved"),"unknown certificate")
    mask=restrict(a,p,u,result["faces"])
    joint=[list(map(rational,r)) for r in result["joint"]]
    require(len(joint)==len(p) and all(len(r)==len(a) and min(r)>=0 and sum(r)==p[i] and
           all(ok or not w for w,ok in zip(r,mask[i])) for i,r in enumerate(joint)),"wrong channel")
    require(all(x>=t for x,t in zip(mean(a,joint),u)),"failed target")
    marg=list(map(sum,zip(*joint)))
    if status=="zero":
        require(all(w==p[i]*marg[j] for i,r in enumerate(joint) for j,w in enumerate(r)),
                "requires information")
        return F(0),F(0)
    x,y=exp_prices=tuple(map(rational,result["exp"]))
    z=list(map(rational,result["scale"]))
    require(min(x,y)>=1 and len(z)==len(p) and min(z)>0,"invalid price")
    for j,col in enumerate(a):
        mass=sum(p[i]*z[i]*x**g*y**h for i,(g,h) in enumerate(col) if mask[i][j])
        require(mass<=1,"not an information lower bound")
    # Nonnegative divergence from each subnormalized price-tilted posterior.
    terms=[(w,v) for w,v in zip(p,z)]+[(2*t,s) for t,s in zip(u,exp_prices)]
    lo=max(F(0),bits(terms)[0])
    hi=bits([(w,w/(p[i]*marg[j])) for i,r in enumerate(joint)
             for j,w in enumerate(r) if w])[1]
    require(lo<=hi and (status=="unresolved" or lo>0 and hi-lo<=F(1,10**6)),"uncertified gap")
    return lo,hi


def propose(a,p,u,mask):
    """Seek prices and an approximate joint measure. The exact verifier alone certifies them."""
    import numpy as np
    from scipy.optimize import minimize,linprog,least_squares
    m,n=len(p),len(a)
    prob=np.array(p,float)
    gains=np.array(a,float).transpose(1,0,2)
    valid=np.array(mask,bool)
    grad=np.r_[prob,2*np.array(u,float)]
    def tilted(s):
        shift=s[:m,None]+gains@s[m:]
        return prob[:,None]*np.exp(np.where(valid,shift,-np.inf))
    def matrix(b):
        return np.c_[b.T,(b[:,:,None]*gains).sum(axis=0)]
    bound=[(-50.,50.)]*m+[(0.,50.)]*2
    sol=minimize(lambda s:-s@grad,np.zeros(m+2),jac=lambda s:-grad,method="SLSQP",bounds=bound,
                 constraints=dict(type="ineq",fun=lambda s:1-tilted(s).sum(axis=0),
                                  jac=lambda s:-matrix(tilted(s))),
                 options=dict(ftol=1e-13,maxiter=600))
    t=sol.x
    b=tilted(t)
    A=matrix(b)
    # Fit multipliers on tight constraints. Nonnegative utility slacks are permitted.
    C=np.column_stack((A.T,-np.eye(m+2)[:,m:]))
    delta=np.abs(1-b.sum(axis=0))
    B=np.column_stack((C,np.eye(m+2),-np.eye(m+2)))
    lp=linprog(np.r_[delta,t[m:],np.full(2*m+4,10.)],A_eq=B,b_eq=grad,
               bounds=(0,None),method="highs",options=dict(primal_feasibility_tolerance=1e-9,
                                                           dual_feasibility_tolerance=1e-9))
    require(lp.x is not None,"multiplier fit missing")
    w=lp.x[:n]
    support=np.flatnonzero(w>1e-8)
    free=np.r_[np.arange(m),m+np.flatnonzero(t[m:]>1e-7)]
    def unpack(s):
        z,r=np.zeros(m+2),np.zeros(n)
        z[free]=s[:len(free)]
        r[support]=s[len(free):]
        return z,r
    def residual(s):
        z,r=unpack(s)
        v=tilted(z)
        return np.r_[(r@matrix(v)-grad)[free],v.sum(axis=0)[support]-1]
    if len(support):
        z=least_squares(residual,np.r_[t[free],w[support]],ftol=1e-14,gtol=1e-14,xtol=1e-14,
                        max_nfev=250)
        if max(abs(z.fun))<1e-9:
            s,v=unpack(z.x)
            if min(v)>=-1e-11 and min(s[m:])>=-1e-11 and max(tilted(s).sum(axis=0))<1.00000001:
                t,w=s,v
    return t,tilted(t)*w,dict(price_exit=int(sol.status),weight_exit=int(lp.status))


def certify(a,p,u):
    p,u=check(a,p,u)
    sep,active=faces(a,p,u)
    if sep is not None:
        require(pure(a,p,u) is None,"contradictory separator")
        return dict(status="impossible",separator=sep)
    common=independent(a,p,u)
    if common is not None:
        result=dict(status="zero",joint=common,faces=active)
        confirm(a,p,u,result)
        return result
    valid=restrict(a,p,u,active)
    t,joint,flags=propose(a,p,u,valid)
    x,y=[max(F(1),F(exp(float(z)))) for z in t[-2:]]
    scale=[F(exp(float(z))) for z in t[:-2]]
    norm=max(sum(p[i]*scale[i]*x**g*y**h for i,(g,h) in enumerate(col) if valid[i][j])
             for j,col in enumerate(a))
    for k in (14,12,10,9,8,7,6,5,4,3,2,1,0):
        quantum=F(1,10**k)
        base=[[max(F(0),F(float(w))-quantum) for w in r] for r in joint]
        z=pure(a,p,u,valid,base)
        if z is not None:
            break
    require(z is not None,"no rational realization")
    result=dict(status="unresolved",joint=z,exp=(x,y),scale=[s/norm for s in scale],
                faces=active,flags=flags,repair_power=k)
    lo,hi=confirm(a,p,u,result)
    if lo>0 and hi-lo<=F(1,10**6):
        result["status"]="positive"
    return result
