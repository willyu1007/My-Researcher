"""Exact positive and negative channel certificates and a contraction check."""
from fractions import Fraction as F
from itertools import product
from math import fsum,log2
from collections import Counter
from pathlib import Path
import os,sys

from public_sample import sha,require
from collect import audited
import place_noise as n

GOAL=tuple(F(i,8) for i in (4,2,1,1))


def target(a,b,s=F(1,2),t=F(1,4)):
    d,e=2*a-1,2*b-1
    return d>0 and e>0 and s*e+(1-d)*t<=d*e and (1+d)*t<=e*(d+s)


def dot(q,r):
    return sum(a*b for a,b in zip(q,r,strict=True))


def certify(a,b,goal=GOAL):
    p=n.independent(a,b)
    idx=range(4)
    m=[[p[i^j] for j in idx] for i in idx]
    rows=[m[i]+[F(i==j) for j in idx] for i in idx]
    rank=0
    for k in idx:
        j=next((z for z in range(rank,4) if rows[z][k]),None)
        if j is None:
            continue
        rows[rank],rows[j]=rows[j],rows[rank]
        rows[rank]=[v/rows[rank][k] for v in rows[rank]]
        for h in idx:
            if h!=rank:
                rows[h]=[w-rows[h][k]*v for w,v in zip(rows[h],rows[rank],strict=True)]
        rank+=1
    q=[dot(r[4:],goal) for r in rows]
    def separate(r):
        require(dot(r,goal)<0 and all(dot(r,c)>=0 for c in zip(*m)),"invalid separator")
        return dict(feasible=False,rank=rank,weights=r)
    if rank<4:
        for i in range(rank,4):
            if q[i]:
                return separate([t if q[i]<0 else -t for t in rows[i][4:]])
        raise ValueError("unexpected consistent singular goal")
    if min(q)<0:
        return separate(rows[q.index(min(q))][4:])
    require(sum(q)==1 and [dot(r,q) for r in m]==list(goal),"primal")
    return dict(feasible=True,rank=rank,weights=q)


def cost(t):
    return max(0,fsum(q*log2(2*q) for q in (t,1-t) if q>0))


def late(a,b,v):
    g=2*max(a,b)-1
    if v<=F(3,4):
        return dict(report=0.,intent=0.)
    if 4*v-3>g:
        return None
    return dict(report=cost((1+(4*v-3)/g)/2),intent=cost(2*v-1))


def check():
    counts=Counter()
    constants=Counter()
    probes=[(F(2),F(1)),(F(2),F(3,2)),(F(4),F(1)),(F(7,5),F(2)),(F(13),F(11))]
    tight=[]
    for i,j in product(range(24,49),repeat=2):
        a,b=F(i,48),F(j,48)
        ok=a*(1+b)>1
        counts["positive"]+=int(ok)
        for x,y in probes:
            u,v=x*x*y,x*y
            goal=[q/(u+v+2) for q in (u,v,1,1)]
            s,t=(u+v-2)/(u+v+2),(u-v)/(u+v+2)
            cert=certify(a,b,goal)
            require(cert["feasible"]==target(a,b,s,t),"wrong threshold")
            counts["primal" if cert["feasible"] else "dual"]+=1
            if (x,y)==probes[0]:
                counts["onset"]+=1
                counts["clean"]+=int(cert["feasible"])
                if cert["feasible"]:
                    require(ok,"inconsistent feasibility")
                    if min(cert["weights"])==0:
                        tight.append([str(a),str(b)])
        p=[float(q) for q in n.independent(a,b)]
        rho=float(2*max(a,b)-1)**2
        for l in range(9):
            for m in range(9-l):
                for r in range(9-l-m):
                    q=[l/8,m/8,r/8,1-(l+m+r)/8]
                    lower=n.info(n.convolution(p,q))
                    upper=n.info(q)*rho
                    constants["checks"]+=1
                    require(lower<=upper+2e-13,"contraction")
        for w in range(48,65):
            z=late(a,b,F(w,64))
            constants["feasible" if z else "infeasible"]+=1
            if z:
                require(z["intent"]<=rho*z["report"]+2e-13,"late inflation")
    anchors={}
    for a,b in ((F(4,5),F(17,20)),(F(5,6),F(5,6)),(F(4,5),F(1)),(F(1),F(2,3))):
        result=certify(a,b)
        result["weights"]=list(map(str,result["weights"]))
        g=2*max(a,b)-1
        seq=[late(a,b,F(3,4)+g*F(1,4*2**k)) for k in range(11)]
        anchors[f"{a},{b}"]=dict(certificate=result,inflation=[s["report"]/s["intent"] for s in seq],
                                  limit=float(1/(g*g)))
    return dict(grid=counts,tight=tight,contraction=constants,examples=anchors,
                code={p.name:sha(p.read_bytes()) for p in [Path(__file__),Path(n.__file__)]})


if __name__=="__main__":
    require(sys.argv[1:] in (["record"],["check"]),"stage")
    r=check()
    audited(Path(os.environ["P516_SUPPLY"])/"checks/intent.json",r,sys.argv[1]=="record")
    print(r["grid"],r["contraction"])
