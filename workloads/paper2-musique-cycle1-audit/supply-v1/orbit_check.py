"""Explicit channels and arbitrary joint distributions. No model or source reads."""
from collections import Counter,defaultdict
from itertools import product,combinations_with_replacement
from math import log2,fsum
from pathlib import Path
import json,sys,os

import orbit as o

B=range(4)
EPS=5e-11


def need(condition,why):
    if not condition: raise ValueError(why)


def table(changes):
    return [[(.25*(1-t) if j==i else .25*t if j==(i^1) else 0.) for j in B]
            for i,t in enumerate(changes)]


def law(kind,posterior):
    rows=[Counter() for i in B]
    for y in B:
        for r in B:
            primary=(0,1) if kind[0]=="B" else (r//2,2+r)
            other=r^{"R":1,"C":2,"D":3}[kind[1]]
            late=(0,1,*sorted([r+2,other+2]))
            rows[y][primary,late]+=posterior[r^y]
    return rows


def mi(pairs):
    x=Counter()
    y=Counter()
    for (i,j),p in pairs.items():
        x[i]+=p
        y[j]+=p
    return fsum(w*log2(w/(x[i]*y[j])) for (i,j),w in pairs.items() if w)


def report(joint,channel):
    ys=Counter()
    xs=Counter()
    pay=[0.,0.]
    for i,j in product(B,repeat=2):
        if not joint[i][j]: continue
        for order,w in channel[j].items():
            if not w: continue
            p=w*joint[i][j]
            ys[j,order]+=p
            xs[i,order]+=p
            for k,part in enumerate(order):
                if i//2 in part:
                    pay[k]+=p*(1+int(i+2 in part))/2
    return dict(report=mi(ys),intent=mi(xs),early=pay[0],late=pay[1])


def empirical_tables():
    for slots in combinations_with_replacement(range(16),4):
        yield [[slots.count(4*i+j)/4 for j in B] for i in B]


def functions():
    for word in product(B,repeat=4):
        p=[[int(word[i]==j)/4 for j in B] for i in B]
        yield p
        yield [list(v) for v in zip(*p)]


def inspect(group):
    rules={k:law(k,[.5,.125,.3125,.0625]) for k in ("BR","BC","BD","AR","AC","AD")}
    rules["constant"]=law("BR",[.25]*4)
    # BR has two possible late rows. Replace by an invariant mixture, with no report dependence.
    rules["all"]=law("AD",[1,0,0,0])
    rules["clean"]=law("AR",[16/22,4/22,1/22,1/22])
    total=cases=0
    counts=Counter()
    max_difference=max_gain=max_excess=0.
    exemplar=None
    for joint in group:
        total+=1
        clean=o.uniform(joint)
        error=[sum(joint[i][i^j] for i in B) for j in B]
        need(all(clean[i][j]==error[i^j]/4 for i,j in product(B,repeat=2)),"average")
        for tag,rule in rules.items():
            real,base=report(joint,rule),report(clean,rule)
            diff=real["report"]-base["report"]
            gain=max(abs(real[k]-base[k]) for k in ("early","late"))
            need(diff<EPS and gain<EPS and real["intent"]<=real["report"]+EPS,"claim")
            max_gain=max(gain,max_gain)
            max_excess=max(diff,max_excess)
            delta=real["intent"]-base["intent"]
            counts["higher" if delta>EPS else "lower" if delta< -EPS else "equal"]+=1
            if delta>max_difference:
                max_difference=delta
                exemplar=dict(joint=joint,rule=tag,real=real,averaged=base)
            cases+=1
    return dict(tables=total,checks=cases,observed=counts,excess=max_excess,gain_gap=max_gain,
                peak=max_difference,witness=exemplar)


def perfect_late():
    maximum=defaultdict(float)
    tables=tests=0
    for z in product(range(9),repeat=4):
        s=sum(z)
        if not 0<s<=16: continue
        rho=s/32
        joint=table([i/8 for i in z])
        earlier=2.
        tables+=1
        for j in range(9):
            t=j/16
            v=report(joint,law("AR",[1-t,t,0.,0.]))
            need(abs(v["early"]-(1-o.clock(rho,t)/2))<EPS and abs(v["late"]-1)<EPS,"reward")
            need(v["intent"]<=earlier+EPS,"garbling")
            earlier=v["intent"]
            maximum[s,j]=max(maximum[s,j],v["intent"])
            tests+=1
    err=0.
    for (s,j),mx in maximum.items():
        rho,t=s/32,j/16
        win=law("AR",[1-t,t,0.,0.])
        vertex=report(table(o.vertex(rho)),win)
        clean=report(table([rho]*4),win)
        r=o.slice_cost(rho,clean["early"])
        err=max(err,abs(vertex["intent"]-mx))
        if rho<.5 or j==8:
            err=max(err,abs(mx-r["robust"]),abs(r["report"]-clean["report"]),
                    abs(r["standard"]-clean["intent"]))
            if t<.5 and rho<.5:
                need(mx>clean["intent"]+EPS,"strict rate")
    need(err<EPS,"closed form")
    return dict(tables=tables,checks=tests,vertices=len(maximum),gap=err,example=o.slice_cost(.25,.875))


def sample():
    return dict(empirical=inspect(empirical_tables()),deterministic=inspect(functions()),
                slice=perfect_late())


if __name__=="__main__":
    result=sample()
    if sys.argv[1:]:
        mode,=sys.argv[1:]
        need(mode in ("record","check"),"mode")
        path=Path(os.environ["P516_SUPPLY"])/"checks/orbit.json"
        if mode=="record":
            with path.open("x") as f: json.dump(result,f,indent=2)
        need(result==json.loads(path.read_bytes()),"replay")
    print(json.dumps(result))
