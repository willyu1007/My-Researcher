"""Full labeled input-output checks of the minimax certificate, no new observations."""
from collections import Counter
from fractions import Fraction as F
from itertools import product
from math import log2, fsum
from pathlib import Path
import os,sys

import numpy as np
import place_noise as n
import price_robust as r
import place_audit as a
from public_sample import sha,require
from collect import read,audited

PRE=np.array(a.CANDIDATES,dtype=float)
ALL=np.stack([PRE[:,:,np.arange(4)^j] for j in range(4)])
X=(1,1+2**-12,3/2,2,4,8,16,64,128,2048)
Y=(1,1+2**-8,2,4,16,512)


def upper(p,x,y):
    v=np.tensordot(np.array(p,dtype=float),ALL,axes=1)
    rank=np.exp2(v[:,0,:]*log2(x)+v[:,1,:]*log2(y)).sum(axis=1)
    return log2(max(rank)/4)


def verify(d,e,x,y,summary):
    z=r.saddle(d,e,x,y)
    lo,hi=d+e-1,1-abs(d-e)
    require(lo-1e-13<=z["f"]<=hi+1e-13,"parity")
    bound=upper(r.phi(d,e,z["f"]),x,y)
    # Reconstruct explicit joint probabilities for the two endpoints apart.
    left,right=[a.verify(z,r.phi(d,e,f)) for f in (lo,hi)]
    u=min(left["early"],right["early"])
    v=min(left["late"],right["late"])
    require(abs(left["observed"]-right["observed"])<1e-12 and
            abs(left["late"]-right["late"])<1e-12,"not a universal late gain")
    net=2*u*log2(x)+2*v*log2(y)-left["observed"]
    err=max(abs(net-bound),abs(bound-z["price"]))
    require(err<5e-11,("not a saddle",d,e,x,y,z,bound,net))
    summary["gap"]=max(summary["gap"],err)
    summary["checks"]+=1
    summary["varying"]+=int(abs(z["f"]-r.canonical(d,e))>1e-10)
    summary["actions"][z["action"]]+=1
    return z


def tops(d,e):
    a0,b0=(1+d)/2,(1+e)/2
    w=r.ceiling(d,e)
    z=[r.ceiling_gains(w,r.phi(d,e,f)) for f in (d+e-1,1-abs(d-e))]
    expectation=tuple(map(min,zip(*z)))
    bound=(max(1,F(3,2)*a0,2*a0+b0-1)/2,(1+max(a0,b0))/2)
    require(expectation==bound,"guaranteed ceiling")
    # Exact check of the converse using all 90 actions at a single worst ceiling law.
    p=r.phi(d,e,r.canonical(d,e))
    m=tuple(max(sum(x*y[j][k] for k,x in enumerate(p)) for y in a.CANDIDATES)/2 for j in range(2))
    require(m==expectation,("ceiling upper",d,e,m,bound))


def sign_check(x,y,expected):
    # Lattice parity at the disjoint-error endpoint, before changing price.
    law=(42,38,20,0)
    def bounds(t):
        u,v=a.profiles(a.policy_action(t,0))
        z=[]
        for i in range(4):
            j=sum(w*u[q^i] for q,w in enumerate(law))
            k=sum(w*v[q^i] for q,w in enumerate(law))
            z.append(a.root100(x**j*y**k))
        return z
    z=bounds("AR")
    diff=sum(z)-sum(bounds("BR"))-4
    derivative=z[0]+z[3]-z[1]-z[2]
    require(diff>0 and derivative*expected>2,"exact price signs")
    return dict(x=str(x),y=str(y),scale=a.BASE,weights=z,margin=diff,parity=derivative)


def review():
    s=dict(gap=0,checks=0,varying=0,laws=0,exception=0,actions=Counter())
    for i,j in product(range(25),repeat=2):
        d,e=F(i,24),F(j,24)
        tops(d,e)
        s["laws"]+=1
        s["exception"]+=int(r.exception(d,e))
        for x,y in product(X,Y):
            verify(float(d),float(e),x,y,s)
    s["witness"]=[]
    for x,y,sign in [(F(101,100),F(10),-1),(F(128),F(1),1)]:
        w=sign_check(x,y,sign)
        z=r.saddle(.6,.24,float(x),float(y))
        w.update(solution=z["f"],price=z["price"])
        s["witness"].append(w)
    return s


def application(table):
    p=[F(i,sum(table)) for i in table]
    d,e=2*(p[0]+p[1])-1,2*(p[0]+p[2])-1
    f=1-2*(p[1]+p[2])
    low,high=d+e-1,1-abs(d-e)
    require(r.phi(d,e,f)==p,"empirical law")
    zs=[r.phi(d,e,z) for z in (low,high)]
    out=dict(errors=table,signs=list(map(float,(d,e,f))),limits=list(map(float,(low,high))),
             known=list(map(float,n.maximum(p))),robust=[float(v) for v in map(min,zip(*(r.ceiling_gains(r.ceiling(d,e),z) for z in zs)))],
             strongest=[float(v) for v in map(max,zip(*(n.maximum(z) for z in zs)))])
    grid=[]
    for x,y in product((1,2,4,8,16,64),(1,2,4,16)):
        w=r.saddle(float(d),float(e),x,y)
        ideal=n.best(p,x,y)
        product_fit=n.best(n.product(list(map(float,p))),x,y)
        robust=w["price"]
        require(abs(upper(r.phi(float(d),float(e),w["f"]),x,y)-robust)<1e-11,"application")
        obs={}
        for label,policy in (("robust",w),("true",ideal),("independent",product_fit)):
            left,right=[n.performance(policy,list(map(float,z))) for z in zs]
            cost=left["observed"]
            val=2*min(left["early"],right["early"])*log2(x)+2*min(left["late"],right["late"])*log2(y)-cost
            realized=n.performance(policy,list(map(float,p)))["net"]
            require(-1e-11<robust-val and -1e-11<ideal["price"]-realized,"negative gap")
            if label=="robust":
                require(abs(robust-val)<1e-11,"binding")
            obs[label]=dict(action=policy["action"],guarantee=val,realized=realized,
                            cost=cost,guarantee_loss=max(0,robust-val),actual_loss=max(0,ideal["price"]-realized))
        grid.append(dict(x=x,y=y,opt=robust,policies=obs))
    out["grid"]=grid
    out["gaps"]={}
    for k in ("robust","true","independent"):
        for t in ("guarantee_loss","actual_loss"):
            v=[z["policies"][k][t] for z in grid]
            out["gaps"][k+"/"+t]=dict(mean=fsum(v)/24,peak=max(v),n=sum(a>1e-10 for a in v))
    return out


if __name__=="__main__":
    mode,=sys.argv[1:]
    require(mode in ("record","check"),"mode")
    root=Path(os.environ["P516_SUPPLY"])
    path=root/"checks/place-results.json"
    counts=read(path)["language"]
    report=dict(grid=review(),panels={k:application(counts[k]["order"]["table"])
                for k in ("train","cal","test","confirmed")},inputs=sha(path.read_bytes()),
                code={f:sha(Path(f).read_bytes()) for f in
                      ("dependence_audit.py","place_noise.py","place_audit.py","price_robust.py")})
    audited(root/"checks/dependence.json",report,mode=="record")
    g=report["grid"]
    print({k:v for k,v in g.items() if k!="witness"})
