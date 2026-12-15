"""Symmetric noisy four-choice calculations. All prices and costs here are in bits."""
from math import log2,fsum,isfinite

ACTIONS=("BR","BC","BD","AR","AC","AD")
LEAVES={"R":(0,1),"C":(0,2),"D":(0,3)}
IDX=range(4)


def require(ok,msg):
    if not ok:
        raise ValueError(msg)


def law(p):
    require(len(p)==4 and all(isfinite(t) and t>=0 for t in p) and abs(fsum(p)-1)<1e-12,"noise law")


def independent(a,b):
    return [a*b,a*(1-b),(1-a)*b,(1-a)*(1-b)]


def product(p):
    law(p)
    return independent(p[0]+p[1],p[0]+p[2])


def convolution(p,g):
    keep=sum if all(type(v)!=float for v in p) else fsum
    return [keep(p[i^j]*g[i] for i in IDX) for j in IDX]


def profiles(t):
    return ((2,1,0,0) if t[0]=="A" else (1,1,1,1),
            [1+int(i in LEAVES[t[1]]) for i in IDX])


def maximum(p):
    law(p)
    return tuple(max(max(convolution(p,profiles(t)[j])) for t in ACTIONS)/2 for j in (0,1))


def info(p):
    law(p)
    return max(0.,fsum(x*log2(4*x) for x in p if x))


def proposal(t,p,x,y):
    u,v=profiles(t)
    early,late=convolution(p,u),convolution(p,v)
    weights=[x**a*y**b for a,b in zip(early,late,strict=True)]
    z=fsum(weights)
    return dict(action=t,x=x,y=y,posterior=[w/z for w in weights],price=log2(z/4))


def best(p,x,y):
    law(p)
    require(x>=1 and y>=1,"negative price")
    trials=[proposal(t,p,x,y) for t in ACTIONS]
    value=max(v["price"] for v in trials)
    return next(v for v in trials if value-v["price"]<1e-13)


def performance(policy,p):
    law(p)
    a=policy["posterior"]
    u,v=profiles(policy["action"])
    intent=convolution(p,a)
    g=fsum(intent[i]*u[i] for i in IDX)/2
    h=fsum(intent[i]*v[i] for i in IDX)/2
    ip,ix=info(a),info(intent)
    require(ix<=min(info(p),ip)+1e-12,"data processing")
    return dict(early=g,late=h,observed=ip,intent=ix,
                net=2*g*log2(policy["x"])+2*h*log2(policy["y"])-ip)
