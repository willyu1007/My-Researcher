"""Anonymous verification. Python standard library, no model calls and no installs."""
from collections import Counter
from fractions import Fraction
from functools import lru_cache
from hashlib import sha256
from itertools import combinations,product
from math import log2,fsum,isfinite
from pathlib import Path
import json,os,subprocess,sys

D=Path(__file__).resolve().parent
X=(1,2,4,8,16,64)
Y=(1,2,4,16)
TYPES=("BR","BC","BD","AR","AC","AD")
ACTIONS=[(a,z) for z in combinations(range(6),4) for a in combinations(z,2)]


def need(v,why):
    if not v:
        raise ValueError(why)


def near(x,y,tol=5e-10):
    need(abs(x-y)<tol,(x,y))


def integrity(folder):
    for record in (folder/"SHA256SUMS").read_text(encoding="utf-8").splitlines():
        h,k=record.split("  ",1)
        p=folder/k
        need(p.resolve().is_relative_to(folder.resolve()) and not p.is_symlink(),"path")
        need(sha256(p.read_bytes()).hexdigest()==h,k)


def read(key):
    return json.loads((D/"tables"/(key+".json")).read_bytes())


def code(t):
    return ((0,2) if t[0]=="A" else (0,1),(0,1,2,2+" RCD".index(t[1])))


@lru_cache(None)
def g(pair):
    return tuple(tuple(int(i//2 in v)*(1+int(2+i in v)) for i in range(4)) for v in pair)


@lru_cache(None)
def fold(v,p):
    add=sum if all(type(x)==int for x in p) else fsum
    return [add(v[i^b]*p[b] for b in range(4)) for i in range(4)]


def transform(action,p,x,y):
    a,b=g(action)
    return [x**u*y**v for u,v in zip(fold(a,tuple(p)),fold(b,tuple(p)),strict=True)]


def price(p,x,y):
    return log2(max(fsum(transform(j,p,x,y)) for j in ACTIONS)/4)


def winner(x):
    def lower(v):
        # Monotone integer bisection to 28 places, including rational x.
        t=v.numerator*10**2800//v.denominator
        l,r=0,1<<((t.bit_length()+99)//100)
        while r-l>1:
            mid=(r+l)//2
            if mid**100>t: r=mid
            else: l=mid
        need(l**100<=t<(l+1)**100,"root bracket")
        return l
    def value(t):
        u,v=g(code(t))
        return sum(lower(Fraction(x)**i*20**j)
                   for i,j in zip(fold(u,(68,12,17,3)),fold(v,(68,12,17,3)),strict=True))
    ranks=sorted([(value(t),t) for t in TYPES],reverse=True)
    need(ranks[0][0]>ranks[1][0]+4,"intervals overlap")
    return ranks[0][1]


def decode(row,beta,offset):
    def logit(active):
        need(active==sorted(set(active)) and all(0<=j<len(beta) for j in active),"coordinates")
        return offset+fsum(beta[i] for i in active)
    a,b,c,d=map(logit,row["active"])
    need(a!=b and c!=d and all(isfinite(v) for v in (a,b,c,d)),"tie or nonfinite")
    return row["target"]^(2*int(b>a)+int(d>c))


def estimates():
    table=read("estimator")
    beta=table["weights"]
    need(len(beta)==5611 and len(table["rows"])==384,"design dimensions")
    parts={k:Counter() for k in ("train","cal","test","confirmed")}
    for r in table["rows"]:
        err=decode(r,beta,table["constant"])
        parts[r["split"]][err]+=1
        if r["confirmed"]:
            need(r["split"]=="test","cohort")
            parts["confirmed"][err]+=1
    out={}
    for key,b in parts.items():
        hist=[b[i] for i in range(4)]
        need(hist==read("language")[key]["order"]["table"],key)
        out[key]=[v/sum(hist) for v in hist]
        print("  ",key,hist)
    return out


def net(action,weights,p,x,y):
    near(fsum(weights),1)
    u,v=g(code(action))
    a,b=[fsum(weights[i]*z[j]*p[i^j] for i,j in product(range(4),repeat=2))/2 for z in (u,v)]
    info=fsum(w*log2(4*w) for w in weights if w>0)
    return dict(early=a,late=b,observed=info,net=2*a*log2(x)+2*b*log2(y)-info)


def evaluate(laws):
    p=laws["cal"]
    a,b=p[0]+p[1],p[0]+p[2]
    models=dict(joint=p,product=[a*b,a*(1-b),(1-a)*b,(1-a)*(1-b)],assumed_clean=[1,0,0,0])
    actual=laws["test"]
    for name,series in read("policies").items():
        values=[]
        for v,(x,y) in zip(series["grid"],product(X,Y),strict=True):
            need((v["x"],v["y"])==(x,y),"price order")
            opts={k:transform(code(k),models[name],x,y) for k in TYPES}
            best=max(fsum(w) for w in opts.values())
            t=next(k for k,z in opts.items() if abs(log2(fsum(z)/best))<1e-13)
            need(t==v["action"],"choice")
            w=[z/fsum(opts[t]) for z in opts[t]]
            for a1,a2 in zip(w,v["posterior"],strict=True): near(a1,a2)
            out=net(t,w,actual,x,y)
            for k,r in out.items(): near(r,v["held"][k])
            near(log2(best/4),price(models[name],x,y))
            gap=price(actual,x,y)-out["net"]
            near(gap,v["regret"])
            values.append(gap)
        near(fsum(values)/24,series["mean"])
        near(max(values),series["largest"])
        need(len([x for x in values if x>1e-10])==series["nonzero"],"loss count")
        print("  ",name,"mean",format(fsum(values)/24,".8f"),"peak",format(max(values),".8f"))


def law(d,e,f):
    return [max(0.,u/4) for u in (1+d+e+f,1+d-e-f,1-d+e-f,1-d-e+f)]


def robust(full):
    import price_robust
    cases=0
    worst=0.
    series=read("dependence")["grid"]
    a=(1,1+2**-12,1.5,2,4,8,16,64,128,2048)
    b=(1,1+2**-8,2,4,16,512)
    for i,j in product(range(25),repeat=2):
        d,e=i/24,j/24
        for x,y in product(a,b):
            if not full and (x,y) not in [(1,1),(2,4),(8,16),(2048,512)]:
                continue
            sol=price_robust.saddle(d,e,x,y)
            ps=[law(d,e,f) for f in (d+e-1,1-abs(d-e))]
            outcomes=[net(sol["action"],sol["posterior"],p,x,y) for p in ps]
            gain=2*(min(z["early"] for z in outcomes)*log2(x)
                 +min(z["late"] for z in outcomes)*log2(y))-outcomes[0]["observed"]
            ub=price(law(d,e,sol["f"]),x,y)
            near(gain,ub)
            worst=max(worst,abs(gain-ub))
            cases+=1
    need(cases==(series["checks"] if full else 2500),"grid cardinality")
    print("  ",cases,"prices, max discrepancy",format(worst,".2g"))


def advice():
    q=read("count-code")["panels"]
    for name,table in q.items():
        tables=table["h"]
        values={}
        for c in table["log"]:
            lo,hi=c["left"],c["right"]
            a=tables[lo-tables[0][0]]
            b=tables[hi-tables[0][0]]
            n=sum(a)
            losses=[]
            for z,(x,y) in zip(c["grid"],product(X,Y),strict=True):
                need((x,y)==(z["x"],z["y"]),"price")
                p,q=[u/n for u in a],[u/n for u in b]
                t=z["t"]
                need(0<=t<=1,"mixing probability")
                w=[(1-t)*i+t*j for i,j in zip(p,q,strict=True)]
                lb=(1-t)*price(p,x,y)+t*price(q,x,y)-price(w,x,y)
                near(lb,z["value"])
                near(sum(prop for prop,_ in z["laws"]),1)
                need(all(prop>=0 for prop,_ in z["laws"]),"negative probability")
                for r in (p,q):
                    ub=price(r,x,y)-fsum(prop*net(u["action"],u["posterior"],r,x,y)["net"]
                                           for prop,u in z["laws"])
                    near(ub,lb)
                losses.append(max(lb,0))
            values[lo,hi]=max(losses)
        left,right=tables[0][0],tables[-1][0]
        need(len(values)==len(tables)*(len(tables)+1)//2,"intervals")
        @lru_cache(None)
        def cost(i,j):
            if j==1: return values[i,right]
            return min(max(values[i,k],cost(k+1,j-1)) for k in range(i,right-j+2))
        for k,v in enumerate(table["partitions"],1):
            near(cost(left,k),v["loss"])
            end=left-1
            prefix=0.
            for i,j in v["intervals"]:
                need(i==end+1,"gap in advice")
                end=j
                prefix=max(prefix,values[i,j])
            need(end==right,"last bucket")
            near(prefix,v["loss"])
        print("  ",name,"worst regrets",*[format(cost(left,min(len(tables),2**w)),".7f")
                for w in range(1+(len(tables)-1).bit_length())])


def demo():
    import bound_pair
    z=read("demo")
    response={r["id"]:r["ref"] for r in z["keys"]}
    a=bound_pair.report(z["inputs"],z["keys"],response)
    need(a["matched"]["exact_both"]==4,"paired positives")
    response={r["id"]:[r["ref"][0],r["alternative"]] for r in z["keys"]}
    b=bound_pair.report(z["inputs"],z["keys"],response)
    need(b["swapped"]["condition"]==b["original"]["condition"]==4,"controlled years")
    print("   4 paired lookups, four paired year negatives")


def covers():
    import granularity
    levels=read("passage-coverage")["by_group"]
    incidence=read("incidence")
    for group in ("all","unused","strict"):
        for kind in ("q","paired"):
            key=group+"/"+kind
            result=levels[key]
            npair=0
            kept=[]
            for line in incidence:
                if group!="all" and not line[group]: continue
                contributing=0
                for r in line["sides"]:
                    def shared(field):
                        return [bool({tuple(v["pins"]["value"]) for v in a[field]} &
                                     {tuple(w["pins"]["value"]) for w in c[field]})
                                for a,c in zip(r["a"],r["b"],strict=True)]
                    if kind=="paired" and not (all(shared("accepted")) and any(shared("incompatible"))):
                        continue
                    contributing+=1
                    kept.append(granularity.compare(range(r["docs"]),r["a"],r["b"]))
                npair+=bool(contributing)
            need((result["pairs"],result["cases"])==(npair,len(kept)),key)
            for setting in ("A","B","dual","same","strict"):
                summary=result["answers"][setting]["full"]
                for source,keys,prefix in [
                     ("whole",["positive1","positive2","safe1","safe2","nested","any","within1","within2"],""),
                     ("displays",["any","within1","within2"],"spans_")]:
                    for k in keys:
                        total=sum(c[setting][source][k] for c in kept if c[setting]["whole"]["minimal"])
                        need(total==summary.get(prefix+k,0),(key,setting,k,total))
            print("  ",key,npair,"pairs,",len(kept),"contexts")


def construction():
    import packing_proof as proof
    import scale_audit,channel_grid
    print("Signal threshold and numerical checks")
    obs=scale_audit.run()
    table=read("scale-boundary")
    need(obs["lattice"]==table["lattice"],"sign enumeration")
    for name,v in table["contact"].items(): near(obs["contact"][name],v)
    for a,b in zip(obs["asymptotic"],table["asymptotic"],strict=True):
        near(a["scaled_width"],b["scaled_width"])
    print("  ",obs["lattice"]["observations"],"pair comparisons,",obs["contact"]["d"],"threshold")
    print("Measured switch witnesses")
    levels=read("measured-grid")
    for key,d in channel_grid.laws(read("column-pairs"),read("language")):
        z=levels[key]
        need(d==z["counts"],"histogram")
        if "witness" not in z: continue
        w=z["witness"]
        y=proof.shape(d,w["j"],w["k"])
        need(y["actual"]==w["codes"]==["BC","AC","AR","AC"],"strict winners")
        print("  ",key,d,w["j"],w["k"])
    test=read("transfer")
    w=levels["literal"]["witness"]
    need(test["j"]==w["j"] and test["k"]==w["k"] and test["forecast"]==w["codes"],"frozen prices")
    check=proof.shape(test["counts"],test["j"],test["k"])
    result=test["result"]
    need(check["actual"]==result["actual"]!=w["codes"] and not result["prediction"],"transfer")
    need(check["radii"]==result["radii"] and min(check["radii"])==result["radius"],"radius")
    for v,u in zip(check["margins"],result["margins"],strict=True): near(v,u)
    print("   Failed transfer preserved:",check["actual"],"conservative radius",result["radius"])
    print("Integer resource certificates")
    resource=read("resources")
    expected=dict(steps=(19938,2112,2112),both=(19938,692,991),exact=(1377,230,243),
                  normalized=(493,125,129),titles=(68,27,27))
    for k,z in expected.items():
        need(proof.certificate(resource[k])==z,"resource "+k)
        print("  ",k,*z)


def run():
    need(__debug__,"Do not use -O")
    need(sys.version_info[:2]>=(3,10),"Python 3.10 or newer")
    need(sys.argv[1:] in ([],["--full"]),"optional flag is --full")
    integrity(D)
    sys.path.insert(0,str(D))
    print("Integer switch witness")
    leaders=[winner(v) for v in (Fraction(3,2),Fraction(7,3),4,16)]
    need(leaders==["BC","AC","AR","AC"],"switching labels")
    print("  "," -> ".join(leaders))
    construction()
    print("Calibrated prices and frozen sensor")
    evaluate(estimates())
    print("Universal floors")
    robust("--full" in sys.argv)
    if "--full" in sys.argv:
        import orbit_check
        a=orbit_check.sample()
        for label in ("empirical","deterministic","slice"):
            need(a[label]["checks"]==read("orbit")[label]["checks"],"orbit grid")
        print("  ",sum(v["checks"] for v in a.values()),"arbitrary-law checks")
    print("Finite advice over all 24 prices")
    advice()
    print("Scorer on fictional data")
    demo()
    print("Exact certificate checks")
    for name,f in (("block_square","block-squares"),("verify_numeric","rate-certificates")):
        cmd=[sys.executable,"-B",str(D/(name+".py")),str(D/"tables"/(f+".json"))]
        print(subprocess.check_output(cmd,text=True).strip())
    print("Positive passage incidence")
    covers()
    print("All requested reconstructions passed.")


if __name__=="__main__":
    run()
