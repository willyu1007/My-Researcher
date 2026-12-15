"""A constructive example and exact finite-list diagnostics, with t=1/lambda.
Lines are [base, nominal condition]. No benchmark or reader is imported.
"""
from math import floor,ceil
import numpy as np


def effective_constant(tau,M,E):
    if tau<=0 or E<0 or M<1 or int(M)!=M:
        raise ValueError("positive tau and M, nonnegative E required")
    ds={1,max(1,floor(E/tau)),max(1,ceil(E/tau))}
    return max([4*tau/M]+[4*tau/d-2*E/d**2 for d in ds])


def profile(p):
    # Exact for the integer or dyadic arrays used for equality checks.
    p=np.asarray(p)
    m=len(np.unique((p-p[:1,:]).T,axis=0))
    e=max(np.ptp(p-p[:,[i]],axis=0).max()*.5 for i in range(p.shape[1]))
    return m,float(e)


def construct(n,M,E,gamma=1,delta=0,L=1,A=1):
    if n<1 or min(gamma,A,L)<=0 or delta<0:
        raise ValueError("check n, interval and margins")
    k=effective_constant(gamma+delta,M,E)
    h=L/n
    z=A+np.arange(n+1)*h
    y=z[1:]-h/2
    a=k/h**2
    c=2*(gamma+delta)/h
    s=a*(y-A)
    bad=np.column_stack((s,.5*a*(y-A)**2-s*y))
    good=bad.repeat(2,axis=0)
    signed=np.tile([-c,c],n)
    good[:,0]+=signed
    good[:,1]+=E-delta-signed*y.repeat(2)
    anchors=np.arange(n)%M
    p=min(n,M)+3*n
    items=np.zeros((3*n,p),dtype=np.int16)
    # First 2n actions are good, last n are bad. Each contains one anchor and one private item.
    items[np.arange(3*n),np.r_[anchors.repeat(2),anchors]]=1
    items[:,min(n,M):]=np.eye(3*n,dtype=np.int16)
    overlap=items[:2*n]@items[2*n:].T
    return {"good":good,"bad":bad,"good_points":z,"bad_points":y,"incidence":items,"eta":E/2,
            "penalty":(4-2*overlap)*(E/2),"K":k}


def hvalue(m,t):
    x=np.asarray(t).reshape(-1,1,1)
    g,b=m["good"],m["bad"]
    return ((g[:,None,0]-b[None,:,0])*x+(g[:,None,1]-b[None,:,1])-m["penalty"]).max(axis=1).min(axis=1)
