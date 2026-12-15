"""Symmetrizing arbitrary four-by-four report laws and a sharp true-intent slice."""
from math import fsum,log2


def uniform(joint):
    # Group average of the joint distribution, not a conditional matrix.
    return [[fsum(joint[i^k][j^k] for k in range(4))/4 for j in range(4)] for i in range(4)]


def clock(rho,t):
    return rho+t-2*rho*t


def entropy(v):
    return -fsum(p*log2(p) for p in (v,1-v) if p>0)


def vertex(rho):
    if not 0<rho<=.5:raise ValueError("date error")
    return [min(1,4*rho),max(4*rho-1,0),0.,0.]


def slice_cost(rho,u):
    if not (0<rho<=.5 and 0<=u<=1-rho/2):raise ValueError("domain")
    t=.5 if u<=.75 else max(0.,(2*(1-u)-rho)/(1-2*rho))
    r=4*rho
    q=r if r<=1 else r-1
    spread=min(r,2-r)
    hy=1.5+.5*entropy(.5+(1-2*t)*spread/2)
    given=(3*entropy(t)+entropy(clock(q,t)))/4
    return dict(t=t,robust=hy-given,standard=2-entropy(clock(rho,t)),report=2-entropy(t))
