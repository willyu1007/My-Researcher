"""Two floors and unknown error dependence, one symmetry orbit suffices at a price."""
from math import log, exp, log1p, tanh, atanh, isfinite
from fractions import Fraction as F
import place_noise as n


def phi(d,e,f):
    lo,hi=d+e-1,1-abs(d-e)
    n.require(0<=d<=1 and 0<=e<=1 and lo-1e-14<=f<=hi+1e-14,"infeasible parity")
    def cell(value):
        return max(0.0,value/4) if type(value)==float else F(value,4)
    return [cell(1+d+e+f),cell(1+d-e-f),cell(1-d+e-f),cell(1-d-e+f)]


def exception(d,e):
    return d*3>1 and d>=e>0 and 3*d*(1-d-e)>e


def canonical(d,e):
    return max(d+e-1,-e)


def saddle(d,e,x,y):
    n.require(isfinite(x) and isfinite(y) and x>=1 and y>=1,"prices")
    f=canonical(d,e)
    if x>1 and exception(d,e):
        u,v=log(x)/4,log(y)/2
        r=(3*u+v)*d
        z=e*u
        if z<8:
            k=atanh(tanh(r)*tanh(z))/u
        else:
            # Difference of log cosh terms, using r>=3z.
            k=e+(log1p(exp(-2*(r+z)))-log1p(exp(-2*(r-z))))/(2*u)
        f=max(f,-k)
    p=phi(d,e,f)
    arms=[n.proposal(t,p,x,y) for t in n.ACTIONS if t[-1]!="D"]
    val=max(a["price"] for a in arms)
    opt=next(a for a in arms if abs(a["price"]-val)<2e-13)
    return dict(opt,f=f)


def ceiling(d,e):
    # Triples specify early type, report offset, and mixing probability.
    later="R" if d>=e else "C"
    L=d+e-1
    a,b=F(1,2)*(d+1),F(1,2)*(e+1)
    if max(3*a/2,2*a+b-1)<=1:
        return [("B"+later,0,1)]
    if L>=-e:
        return [("A"+later,0,1)]
    n.require(later=="R","orientation")
    return [("AR",0,F(1,2)),("AR",1,F(1,2))]


def ceiling_gains(r,p):
    return tuple(sum(w*n.convolution(p,n.profiles(t)[i])[offset] for t,offset,w in r)/2
                 for i in (0,1))
