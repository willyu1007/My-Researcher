"""Minimum finite-alphabet advice, sent before a price is chosen."""
from math import fsum
from functools import lru_cache
import place_noise as n


def histogram(total,first,second):
    n.require(type(total)==type(first)==type(second)==int and total>0 and
              0<=first<=total and 0<=second<=total,"counts")
    return [(i,first-i,second-i,total-first-second+i)
            for i in range(max(0,first+second-total),1+min(first,second))]


def partition(loss,messages):
    # State is a suffix plus the remaining number of codewords.
    m=len(loss)
    @lru_cache(None)
    def solve(i,c):
        if c==1:
            return loss[i][-1],[(i,m-1)]
        choices=[]
        for j in range(i,m-c+1):
            v,r=solve(j+1,c-1)
            choices.append((max(v,loss[i][j]),[(i,j)]+r))
        return min(choices)
    return solve(0,min(messages,m))


def pack(loss,threshold):
    out=[]
    i=0
    while i<len(loss):
        j=i
        while j+1<len(loss) and loss[i][j+1]<=threshold:
            j+=1
        out.append((i,j))
        i=j+1
    return out


def interval(left,right,x,y):
    # Works on arbitrary pairs of laws under a uniform prior.
    p,r=([v/sum(counts) for v in counts] for counts in (left,right))
    n.law(p)
    n.law(r)
    def policy(z):
        return max((n.proposal(a,z,x,y) for a in n.ACTIONS),key=lambda v:v["price"])
    q0,q1=policy(p),policy(r)
    v0,v1=q0["price"],q1["price"]
    def contrast(q):
        return (v0-n.performance(q,p)["net"])-(v1-n.performance(q,r)["net"])
    if abs(contrast(q0))<1e-13:
        return dict(value=0.,laws=[(1.,q0)],t=0.)
    a,b=0.,1.
    for _ in range(55):
        t=(a+b)*.5
        z=policy([(1-t)*l+t*h for l,h in zip(p,r,strict=True)])
        delta=contrast(z)
        if abs(delta)<1e-13:
            q0=q1=z
            break
        if delta<0:
            a,q0=t,z
        else:
            b,q1=t,z
    low,high=contrast(q0),contrast(q1)
    if min(abs(low),abs(high))<5e-13 or q0["action"]==q1["action"]:
        laws=[(1.,q0 if abs(low)<=abs(high) else q1)]
    else:
        n.require(low<0<high,"support")
        laws=[(high/(high-low),q0),(-low/(high-low),q1)]
    val=fsum([(1-t)*v0,t*v1,-z["price"]])
    return dict(value=val,laws=laws,t=t)
