"""Loss from withholding an error pairing. All net rewards are measured in bits."""
from math import fsum,isfinite,log2
import place_noise as n
from price_robust import phi


def ends(d,e,x,y):
    n.require(0<=d<=1 and 0<=e<=1 and isfinite(x) and isfinite(y)
              and x>=1 and y>=1,"domain")
    return d+e-1,1-abs(d-e)


def free(d,e,x,y):
    lo,hi=ends(d,e,x,y)
    if lo>=hi-1e-15:
        return True
    # A fixed, stronger-marginal B policy can be optimal at both ends.
    z=log2(x)+1.5*log2(y)
    u=max(d,e)*log2(y)/2
    b=z+log2((2**u+2**(-u))/2)
    return all(n.best(phi(d,e,f),x,y)["price"]<=b+2e-13 for f in (lo,hi))


def design(d,e,x,y):
    lo,hi=ends(d,e,x,y)
    def solve(t):
        p=phi(d,e,(1-t)*lo+t*hi)
        return max((n.proposal(k,p,x,y) for k in n.ACTIONS),key=lambda v:v["price"])
    q0,q1=solve(0.),solve(1.)
    v0,v1=q0["price"],q1["price"]
    if hi-lo<1e-15:
        return dict(loss=0.,f=lo,mix=0.,rules=[(1.,q0)])
    if free(d,e,x,y):
        typ="BR" if d>=e else "BC"
        q=n.proposal(typ,phi(d,e,lo),x,y)
        return dict(loss=0.,f=lo,mix=0.,rules=[(1.,q)])
    # Differentiate the value of a Gibbs orbit using its log weights.
    def delta(q):
        amount=(log2(x)/4 if q["action"][0]=="A" else 0.)
        if q["action"][1]=="D":
            amount+=log2(y)/2
        a,b,c,h=q["posterior"]
        return amount*(a+h-b-c)*(hi-lo)-(v1-v0)
    left,right=0.,1.
    for _ in range(58):
        m=(left+right)/2
        q=solve(m)
        err=delta(q)
        if abs(err)<5e-14:
            left=right=m
            q0=q1=q
            break
        if err<0:
            left,q0=m,q
        else:
            right,q1=m,q
    t=(left+right)/2
    f=(1-t)*lo+t*hi
    a,b=delta(q0),delta(q1)
    n.require(a<=1e-12 and b>=-1e-12,"chord")
    if min(abs(a),abs(b))<5e-13 or q0["action"]==q1["action"]:
        rules=[(1.,min((q0,q1),key=lambda q:abs(delta(q))))]
    else:
        rules=[(b/(b-a),q0),(-a/(b-a),q1)]
    loss=fsum([(1-t)*v0,t*v1,-solve(t)["price"]])
    return dict(loss=loss,f=f,mix=t,rules=rules)
