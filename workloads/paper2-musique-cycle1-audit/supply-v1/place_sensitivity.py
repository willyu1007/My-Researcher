"""Post hoc finite edit counts. No fitting or modification of source decisions."""
from fractions import Fraction as F
from functools import lru_cache
from collections import Counter
from math import comb
from pathlib import Path
import os,sys,json

import place_noise as noise
from public_sample import require,sha
from collect import audited,read


def cube(n):
    for a in range(n+1):
        for b in range(n-a+1):
            for c in range(n-a-b+1):
                yield (a,b,c,n-a-b-c)


def distance(a,b):
    assert sum(a)==sum(b)
    return sum(abs(i-j) for i,j in zip(a,b))//2


def clean(d,e,f,n):
    # q(s,t) = (1+s*n/(2d)+t*n/(4e)+st*n/(4f))/4. Check all signs.
    if d*e*f==0:
        return False
    D=4*d*e*f
    a,b,c=2*n*e*f,n*d*f,n*d*e
    if D>0:
        return min(D+a+b+c,D+a-b-c,D-a+b-c,D-a-b+c)>=0
    return max(D+a+b+c,D+a-b-c,D-a+b-c,D-a-b+c)<=0


def identify(z):
    n=sum(z)
    x=2*(z[0]+z[1])-n
    y=2*(z[0]+z[2])-n
    h=2*(z[0]+z[3])-n
    d,e,f=abs(x),abs(y),abs(h)
    lo,hi=d+e-n,n-abs(d-e)
    return dict(date=e>max(d,f),subject=d>max(e,f),one_law=not
                (3*d>n and d>=e>0 and 3*d*(n-d-e)>n*e),
                gain=max(z[0]+z[1]+max(z[:2]),z[2]+z[3]+max(z[2:]))>n,
                robust_gain=3*d>n or 2*d+e>n,
                joint=clean(x,y,h,n),
                independent=(d*e>0 and 4*d*e>=n*(2*e+n-d) and 4*d*e+2*e*n>=n*(n+d)),
                canonical=clean(d,e,max(lo,-e),n),
                every=lo>0 and clean(d,e,lo,n) and clean(d,e,hi,n))


@lru_cache(maxsize=1024)
def bounds(x):
    """Enclose log2 exactly using floor-rounded atanh terms and a geometric tail."""
    require(x>0,"positive")
    exponent=x.numerator.bit_length()-x.denominator.bit_length()
    if x<F(2)**exponent:
        exponent-=1

    def natural(r):
        a=(r-1)/(r+1)
        require(0<=a<=F(1,3),"range")
        den=10**35
        v=0
        w=a
        for j in range(45):
            v+=(2*den*w)//(2*j+1)
            w*=a*a
        require(2*w*den<1-a*a,"tail")
        return F(v,den),F(v+46,den)
    lo,hi=natural(x/(F(2)**exponent))
    A,B=natural(F(2))
    return exponent+lo/B,exponent+hi/A


SCALE=10**25


def values(grid):
    totals=[[F(0),F(0)] for _ in range(4)]
    for item in grid:
        q=list(map(lambda t:F(str(t)),item["posterior"]))
        q=[t/sum(q) for t in q]
        v=tuple(sum(t*bounds(t*4)[k] for t in q if t) for k in range(2))
        x,y=item["x"],item["y"]
        i,j=x.bit_length()-1,y.bit_length()-1
        require(2**i==x and 2**j==y,"price logarithms")
        u,w=noise.profiles(item["action"])
        for z in range(4):
            reward=sum(t*(u[z^k]*i+w[z^k]*j) for k,t in enumerate(q))
            totals[z][0]+=reward-v[1]
            totals[z][1]+=reward-v[0]
    return [(a*SCALE//len(grid),-((-b*SCALE)//len(grid))) for a,b in totals]


def coefficients(policies):
    m={k:values(v["grid"]) for k,v in policies.items()}
    return {first+"-"+second: [(i-n,j-k) for (i,j),(k,n) in zip(m[first],m[second])]
            for first,second in (("joint","assumed_clean"),("product","assumed_clean"),("joint","product"))}


def contrast(c,y):
    return (sum(y[j]*c[j][0] for j in range(4)),sum(y[j]*c[j][1] for j in range(4)))


def audit(w,coefs):
    # All integer histograms, all parametric decisions. For the affine contrasts,
    # exact sorted replacement calculation with bounds for all smaller distances.
    n=sum(w)
    init=identify(w)
    best={}
    count=0
    for v in cube(n):
        count+=1
        h=identify(v)
        d=distance(w,v)
        for k in init:
            if h[k]!=init[k] and (k not in best or best[k]["distance"]>d):
                best[k]=dict(distance=d,witness=v)
    require(count==comb(n+3,3),"composition count")
    require(set(best)==set(init),"missing switch")
    for k,item in best.items():
        y=item["witness"]
        require(min(y)>=0 and sum(y)==n and distance(y,w)==item["distance"] and
                identify(y)[k]!=init[k],"invalid edit")
    net={}
    for name,c in coefs.items():
        order=sorted(range(4),key=c.__getitem__)
        require(all(c[i][1]<c[j][0] for i,j in zip(order,order[1:])),"slope direction")
        u=list(w)
        require(contrast(c,u)[0]>0,"expected initial sign")
        smallest=order[0]
        for t in range(n+1):
            x,y=contrast(c,u)
            if y<=0:
                break
            require(x>0,"ambiguous contrast")
            prev=x
            top=next(j for j in reversed(order) if u[j]>0)
            require(top!=smallest,"no adverse sign")
            u[top]-=1
            u[smallest]+=1
        require(distance(w,u)==t and y<=0 and prev>0,"sign threshold")
        net[name]=dict(distance=t,witness=u,previous_min=prev,upper=y)
    return dict(compositions=count,switches=best,contrasts=net,start=init)


def summaries(cohort,coef):
    total=Counter()
    metrics=[]
    for u in cohort:
        n=sum(u)
        total.update({k:int(t) for k,t in identify(u).items()})
        p=[v/n for v in u]
        a,b=noise.maximum(p)
        metrics.append(dict(correct=p[0],early=a,late=b,information=noise.info(p),
               **{k:sum(contrast(c,u))/(2*SCALE*n) for k,c in coef.items()}))
    return dict(n=len(metrics),frequency=total,metric={k:[min(t[k] for t in metrics),max(t[k] for t in metrics)]
                for k in metrics[0]})


def run(d):
    z=d["language"]
    w=z["test"]["order"]["table"]
    rest=z["confirmed"]["order"]["table"]
    c=coefficients(d["policies"])
    numeric=audit(w,c)
    changed=sum(w)-sum(rest)
    require(changed==3 and min(i-j for i,j in zip(w,rest))>=0,"bad mask")
    dvariants=[[a+b for a,b in zip(rest,edits)] for edits in cube(changed)]
    by_group={}
    for k in ("writers","contexts"):
        orders=[v["order"]["table"] for v in z[k].values()]
        require([sum(v) for v in zip(*orders)]==w,"cohort")
        by_group[k]=summaries([[a-b for a,b in zip(w,g)] for g in orders],c)
    return dict(numeric=numeric,limits=by_group,unconfirmed=summaries(dvariants,c),
                actual=summaries([w],c),scale=SCALE,coefficients=c)


def syntax(base):
    def kind(text):
        try:
            v=json.loads(text)
        except ValueError:
            return "invalid"
        if v is None:
            return "null"
        if type(v)!=list:
            return type(v).__name__
        return "array_"+"_".join(type(t).__name__ for t in v)
    summaries={"all":Counter()}
    for line in (base/"raw.jsonl").read_text().splitlines():
        r=json.loads(line)
        arm=r["k"].split("/",1)[1]
        group=kind(r["text"])
        summaries["all"][group]+=1
        summaries.setdefault(arm,Counter())[group]+=1
    return summaries


if __name__=="__main__":
    mode,=sys.argv[1:]
    require(mode in ("record","check"),"mode")
    root=Path(os.environ["P516_SUPPLY"])
    p=root/"checks/place-results.json"
    source=root/"private/place-local"
    report=run(read(p))
    report.update(syntax=syntax(source),source=sha(p.read_bytes()),code=sha(Path(__file__).read_bytes()))
    require(sha((source/"raw.jsonl").read_bytes())==read(root/"checks/place-wall.json")["digest"],"raw ledger")
    audited(root/"checks/place-sensitivity.json",report,mode=="record")
    print(report["numeric"]["compositions"],report["numeric"]["switches"])
