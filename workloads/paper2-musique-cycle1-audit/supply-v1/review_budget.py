"""Blinded cluster audit. Exact design variance and finite population tail bands."""
from fractions import Fraction as F
from math import sqrt
from random import Random

from measures import hypergeom
from public_sample import require

SEEDS={"uniform":51616121,"high":51616122,"low":51616123}
TARGETS={"prefix":(0,1),"whole":(1,)}
DESIGNS=("uniform","risk")


def partitions(data,method):
    require(method in DESIGNS and data,"no survey or unknown design")
    if method=="uniform":
        return {"uniform":sorted(data)}
    out={"high":[],"low":[]}
    for k in sorted(data):
        r=data[k]
        high=(None in r["binding"] or r["choice"]["W&"]!=r["choice"]["H&"])
        out["high" if high else "low"].append(k)
    return {k:v for k,v in out.items() if v}


def allocate(sizes,level):
    require(1<=level<=4 and sizes and min(sizes.values())>=1,"invalid budget")
    total=sum(sizes.values())
    n=min(total,max(len(sizes),(level*total+3)//4))
    if len(sizes)==1:
        return {next(iter(sizes)):n}
    require(set(sizes)=={"high","low"},"unknown groups")
    x,y=sizes["high"],sizes["low"]
    share=F(n*2*x,2*x+y)
    count=min(n-1,x,max(1,n-y,int(share+F(1,2))))
    return dict(high=count,low=n-count)


def masks(data,method,level):
    g=partitions(data,method)
    sizes=allocate({k:len(v) for k,v in g.items()},level)
    take={}
    for k,v in g.items():
        deck=list(v)
        Random(SEEDS[k]).shuffle(deck)
        take[k]=deck[:sizes[k]]
    return g,take


def registry(data):
    return {d:{str(i):masks(data,d,i)[1] for i in range(1,5)} for d in DESIGNS}


def bit(v,j):
    return int(v is not False if j else v is True)


def value(z,key,j):
    pos=TARGETS[key]
    return F(sum(bit(z[i],j) for i in pos),len(pos))


def empirical(rows):
    return {key:[sum(value(z,key,j) for z in rows.values())/len(rows) for j in (0,1)] for key in TARGETS}


def estimate(y,z,g,h):
    """z is restricted to the presampled subset. No full repeat labels here."""
    require(set(g)==set(h) and all(set(h[k])<=set(g[k]) and h[k] for k in g),"lost design")
    for strata,pop in ((g,y),(h,z)):
        require(sum(map(len,strata.values()))==len(pop) and
                set().union(*strata.values())==set(pop),"repeated or absent unit")
    n=len(y)
    tail=F(1,320*len(g))
    def half(i,j):
        point=F(0); direct=F(0)
        lower=upper=0
        for label,keys in g.items():
            got=h[label]
            base={k:bit(y[k][i],j) for k in keys}
            delta={k:bit(z[k][i],j)-base[k] for k in got}
            N,m=len(keys),len(got)
            center=sum(base.values())
            point+=center+F(N,m)*sum(delta.values())
            direct+=F(N,m)*sum(base[k]+delta[k] for k in got)
            positives=sum(base[k] for k in got)
            inc=hypergeom(N-center,m-positives,sum(d==1 for d in delta.values()),tail)
            dec=hypergeom(center,positives,sum(d==-1 for d in delta.values()),tail)
            lower+=max(0,center+inc[0]-dec[1])
            upper+=min(N,center+inc[1]-dec[0])
        return dict(estimate=point/n,direct=direct/n,lo=F(lower,n),hi=F(upper,n))
    step=[[half(i,j) for i in (0,1)] for j in (0,1)]
    return {k:[{name:sum(step[j][i][name] for i in ids)/len(ids) for name in step[j][0]}
               for j in (0,1)] for k,ids in TARGETS.items()}


def precision(y,z,g,h,key,j,rule):
    """Conditional design variance of a request-level mean, including within-unit covariance."""
    require(rule in ("direct","difference"),"unknown estimator")
    total=F(0)
    for t,keys in g.items():
        n,m=len(keys),len(h[t])
        if n==m:
            continue
        a=[value(z[k],key,j)-(value(y[k],key,j) if rule=="difference" else 0) for k in keys]
        var=(sum(v*v for v in a)-sum(a)**2/n)/(n-1)
        total+=F(n*(n-m),m)*var
    return total/len(y)**2


def report(first,second,committed):
    require(set(first)==set(second) and committed==registry(first),"changed samples")
    y,z=({k:r["prefix"] for k,r in rows.items()} for rows in (first,second))
    target=empirical(z)
    changed={k for k in y if y[k]!=z[k]}
    result={}
    for method,plan in committed.items():
        g=partitions(first,method)
        out={}
        for key,h in plan.items():
            mask=set().union(*h.values())
            sub={k:z[k] for k in mask}
            quantities=estimate(y,sub,g,h)
            stats={}
            for t,truth in target.items():
                pts=[]
                for j,actual in enumerate(truth):
                    item=quantities[t][j]
                    val={k:float(v) for k,v in item.items()}
                    for rule,point in (("difference","estimate"),("direct","direct")):
                        val[rule+"_sd"]=sqrt(precision(y,z,g,h,t,j,rule))
                        val[rule+"_error"]=float(item[point]-actual)
                    val["covers"]=item["lo"]<=actual<=item["hi"]
                    if len(mask)==len(y):
                        require(all(v==actual for v in item.values()),"failed census")
                    pts.append(val)
                stats[t]=pts
            out[key]=dict(sample={k:len(v) for k,v in h.items()},n=len(mask),extra_reviews=2*len(mask),
                          found=len(mask&changed),missed=len(changed-mask),results=stats)
        result[method]=dict(groups={k:len(v) for k,v in g.items()},budgets=out)
    def ts(rows):
        return {k:list(map(float,v)) for k,v in empirical(rows).items()}
    return dict(N=len(y),changed=len(changed),first=ts(y),target=ts(z),designs=result)
