"""Compare an adversarial randomization lower witness with actual endpoint regret."""
from itertools import product
from math import fsum,log2
import os,sys
from pathlib import Path
from collect import audited,read
from public_sample import sha,require
import chord as c
import price_robust as r
import place_noise as n
import place_audit as a
from dependence_audit import upper

X=(1,2,4,8,16,64)
Y=(1,2,4,16)


def verify(d,e,x,y,compare=False):
    z=c.design(d,e,x,y)
    lo,hi=c.ends(d,e,x,y)
    p0,p1,pf=(r.phi(d,e,f) for f in (lo,hi,z["f"]))
    v0,v1,vf=(upper(p,x,y) for p in (p0,p1,pf))
    lb=(1-z["mix"])*v0+z["mix"]*v1-vf
    require(len(set(q["action"] for _,q in z["rules"]))==len(z["rules"]),"duplicate")
    require(abs(sum(w for w,q in z["rules"])-1)<1e-14 and
            all(w>0 for w,q in z["rules"]),"mix")
    def losses(rules):
        def net(q,p):
            k=a.verify(q,p)
            return 2*k["early"]*log2(x)+2*k["late"]*log2(y)-k["observed"]
        return [v-fsum(w*net(q,p) for w,q in rules) for p,v in ((p0,v0),(p1,v1))]
    achieved=losses(z["rules"])
    gap=max(abs(lb-v) for v in achieved+[z["loss"]])
    require(gap<5e-10,("value",d,e,x,y,gap))
    require(c.free(d,e,x,y)==(lb<1e-10),("zero",d,e,x,y,lb))
    if not compare:
        return gap,lb,len(z["rules"])==2
    assumed=n.best(n.independent((1+d)/2,(1+e)/2),x,y)
    robust=r.saddle(d,e,x,y)
    return dict(x=x,y=y,lower=lb,endpoint=achieved,certificate=z,
                product=losses([(1,assumed)]),robust=losses([(1,robust)]))


def survey():
    mx=0.
    peak=0.
    n_mix=n_free=total=0
    for i,j,x,y in product(range(13),range(13),X,Y):
        gap,loss,two=verify(i/12,j/12,x,y)
        mx=max(mx,gap)
        peak=max(peak,loss)
        n_mix+=two
        n_free+=loss<1e-10
        total+=1
    return dict(total=total,two=n_mix,zero=n_free,peak=peak,discrepancy=mx)


def table(counts):
    n=sum(counts)
    d,e=[2*(counts[0]+counts[i])/n-1 for i in (1,2)]
    grid=[verify(d,e,x,y,True) for x,y in product(X,Y)]
    summary={}
    for kind in ("endpoint","product","robust"):
        v=[max(g[kind]) for g in grid]
        summary[kind]=dict(mean=fsum(v)/len(v),peak=max(v),n=sum(t>1e-10 for t in v))
    return dict(summary=summary,grid=grid,d=d,e=e,counts=counts)


if __name__=="__main__":
    mode,=sys.argv[1:]
    require(mode in ("record","check"),"mode")
    root=Path(os.environ["P516_SUPPLY"])/"checks"
    path=root/"place-results.json"
    texts=read(path)["language"]
    report=dict(survey=survey(),panels={k:table(texts[k]["order"]["table"]) for k in ("cal","test")},
                inputs=sha(path.read_bytes()),code={f:sha(Path(f).read_bytes()) for f in
                 ("chord.py","chord_audit.py","dependence_audit.py","price_robust.py",
                  "place_audit.py","place_noise.py")})
    audited(root/"chord.json",report,mode=="record")
    print(report["survey"])
    for k,row in report["panels"].items(): print(k,row["summary"])
