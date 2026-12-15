"""Numerical advice witnesses, using an independent action enumeration."""
import os,sys
from math import log2,fsum
from itertools import product
from pathlib import Path
from public_sample import sha,require
from collect import audited,read
import side_code as s
from chord_audit import X,Y,upper
from place_audit import verify


def check(z,p0,p1,x,y):
    p,r=([v/sum(h) for v in h] for h in (p0,p1))
    t=z["t"]
    v0,v1=upper(p,x,y),upper(r,x,y)
    w=upper([(1-t)*b+t*c for b,c in zip(p,r,strict=True)],x,y)
    cert=(1-t)*v0+t*v1-w
    def value(q,law):
        v=verify(q,law)
        return 2*(log2(x)*v["early"]+log2(y)*v["late"])-v["observed"]
    require(len({q["action"] for a,q in z["laws"]})==len(z["laws"]),"type")
    require(all(a>0 for a,q in z["laws"]) and abs(sum(a for a,q in z["laws"])-1)<1e-14,"weights")
    errors=[abs(z["value"]-cert)]
    for prior,ideal in [(p,v0),(r,v1)]:
        actual=ideal-fsum(a*value(q,prior) for a,q in z["laws"])
        errors.append(abs(cert-actual))
    require(max(errors)<5e-10,"regret bracketing")
    return max(errors)


def tables(o):
    u,v,w,z=o["counts"]
    h=s.histogram(u+v+w+z,u+v,u+w)
    m=len(h)
    mat=[[0.]*m for _ in h]
    eps=0.
    log=[]
    for i,a in enumerate(h):
        for j in range(i,m):
            row=[]
            for x,y in product(X,Y):
                sol=s.interval(a,h[j],x,y)
                eps=max(eps,check(sol,a,h[j],x,y))
                row.append(dict(x=x,y=y,**sol))
            mat[i][j]=max(0,max(v["value"] for v in row))
            log.append(dict(left=a[0],right=h[j][0],grid=row))
    require(abs(mat[0][-1]-o["summary"]["endpoint"]["peak"])<5e-10,"zero bits")
    for i in range(m-1):
        for j in range(i+1,m):
            require(mat[i][j]+5e-10>=max(mat[i+1][j],mat[i][j-1]),"monotonicity")
    # All cut sets, including the 131072 cut sets of the longer vector.
    brute=[float("inf")]*(m+1)
    for mask in range(1<<(m-1)):
        start=k=0
        score=0.
        for t in range(m):
            if t==m-1 or mask&(1<<t):
                score=max(score,mat[start][t])
                start=t+1
                k+=1
        brute[k]=min(score,brute[k])
    buckets=[]
    for k in range(1,m+1):
        val,codes=s.partition(mat,k)
        require(abs(val-brute[k])<1e-12 and len(s.pack(mat,val+5e-11))<=k,"longest prefix")
        if val>5e-10:
            require(len(s.pack(mat,val-5e-10))>k,"minimal")
        buckets.append(dict(messages=k,loss=val,intervals=[(h[i][0],h[j][0]) for i,j in codes]))
    return dict(h=h,checks=len(log)*len(X)*len(Y),eps=eps,partitions=buckets,log=log)


if __name__=="__main__":
    mode,=sys.argv[1:]
    require(mode in ("record","check"),"mode")
    root=Path(os.environ["P516_SUPPLY"])/"checks"
    path=root/"chord.json"
    report=dict(panels={k:tables(v) for k,v in read(path)["panels"].items()},
                inputs=sha(path.read_bytes()),code={f:sha(Path(f).read_bytes())
                for f in ("side_code.py","side_audit.py","chord_audit.py","place_noise.py",
                          "place_audit.py","dependence_audit.py")})
    audited(root/"count-code.json",report,mode=="record")
    for k,row in report["panels"].items():
        print(k,row["checks"],row["eps"])
        print([round(row["partitions"][min(len(row["h"]),1<<b)-1]["loss"],8)
               for b in range((len(row["h"])-1).bit_length()+1)])
