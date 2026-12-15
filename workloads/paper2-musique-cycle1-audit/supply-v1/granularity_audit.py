"""Separate exhaustive tests on whole passages and intervals, without model scoring."""
from itertools import combinations,product
from collections import Counter
from random import Random
from pathlib import Path
import os,sys

import granularity as g
import passage_seal as p
from collect import read,audited
from public_sample import require,sha


def whole(docs,groups,forbidden,h,result,counts):
    # Enumerate all subsets of relevant documents. Other docs are blank padding.
    subjects=set().union(*forbidden,*(w for group in groups for w in group))
    n=len(docs)
    pad=n-len(subjects)
    available=[False,False]
    safe=[False,False]
    valid=[]
    for t in range(len(subjects)+1):
        for seq in combinations(sorted(subjects),t):
            counts["examined"]+=1
            x=set(seq)
            if not all(any(x.issuperset(a) for a in options) for options in groups):
                continue
            clean=all(not x.issuperset(a) for a in forbidden)
            for j,budget in enumerate((h,h+2)):
                if t<=budget<=t+pad:
                    available[j]=True
                    if clean:
                        safe[j]=True
            if clean:
                valid.append(frozenset(x))
    small=[x for x in valid if len(x)<=h<=len(x)+pad]
    large=[x for x in valid if len(x)<=h+2<=len(x)+pad]
    nested=any(x<=y and h-len(x)<=h+2-len(y) for x in small for y in large)
    # Independent test of all choices, with no antichain pruning.
    options={frozenset().union(*v) for v in product(*groups)}
    m=[z for z in options if not any(w<z for w in options)]
    totals=[sum(z.issuperset(v) for v in forbidden) for z in m]
    truth=dict(positive1=available[0],positive2=available[1],safe1=safe[0],safe2=safe[1],
               nested=nested,any=bool(valid),smallest=min(map(len,valid),default=None),
               largest=max((len(z)+pad for z in valid),default=None),
               size=min(map(len,options),default=None),minimal=len(m),
               min_rivals=min(totals,default=None),max_rivals=max(totals,default=None),
               within1=any(len(z)<=h for z in valid),within2=any(len(z)<=h+2 for z in valid))
    require(result==truth,("location check",result,truth))
    counts["positive_choices"]+=len(options)
    counts["calls"]+=1


def random_trials(n=4096):
    rng=Random(51616631)
    c=Counter()
    for t in range(n):
        docs=list(range(rng.randint(1,9)))
        def choose():
            return frozenset(rng.sample(docs,rng.randint(1,min(4,len(docs)))))
        h=rng.randint(1,4)
        groups=[[choose() for _ in range(rng.randint(0 if t%10==0 else 1,3))] for _ in range(h)]
        rival=[choose() for _ in range(rng.randint(0,6))]
        result=g.test(docs,groups,rival,h)
        whole(docs,groups,rival,h,result,c)
        c["trials"]+=1
        c["positives"]+=int(result["nested"])
        c["cannot_pad"]+=int(result["within1"] and len(docs)>=h+2 and not result["nested"])
    return c


def covered(pieces,witness):
    for doc,field,left,right in witness:
        cursor=left
        for d,f,a,b in sorted(pieces):
            if d==doc and f==field and a<=cursor<b:
                cursor=b
        if cursor<right:
            return False
    return True


def intervals(positive,negative,h,results,counts):
    def docs(v):
        return set(z[0] for z in v)
    gp=[[docs(w) for w in seq] for seq in positive]
    neg=[docs(w) for w in negative]
    whole(results["all_docs"],gp,neg,h,results["whole"],counts)
    unique={}
    for a in product(*positive):
        counts["choices"]+=1
        witness=tuple(sorted(set(z for v in a for z in v)))
        if any(covered(witness,w) and covered(w,witness) for w in unique):
            continue
        unique[witness]=sum(covered(witness,w) for w in negative)
    narrow={u:v for u,v in unique.items() if not any(w!=u and covered(u,w) for w in unique)}
    size=[len(docs(u)) for u in narrow]
    clean=[len(docs(u)) for u,v in narrow.items() if v==0]
    d=dict(minimal=len(narrow),min_rivals=min(narrow.values(),default=None),max_rivals=max(narrow.values(),default=None),
           size=min(size,default=None),smallest=min(clean,default=None),any=bool(clean),
           within1=any(i<=h for i in clean),within2=any(i<=h+2 for i in clean))
    require(d==results["displays"],("interval coverage",d,results["displays"]))


def independent(docs,one,two,z,counts):
    def refs(w):
        return [tuple(v[:4]) for v in w["refs"]]
    def index(reg,field):
        return [[(tuple(w["pins"]["value"]),refs(w)) for w in s[field]] for s in reg]
    pos=[index(t,"accepted") for t in (one,two)]
    neg=[index(t,"incompatible") for t in (one,two)]
    raw=[[[r for k,r in vs] for vs in col] for col in pos]
    deny=[[r for vs in col for k,r in vs] for col in neg]
    strict=[[u+v for i,u in a for j,v in b if i==j] for a,b in zip(*pos,strict=True)]
    common=[ref for side in (0,1) for j,part in enumerate(neg[side])
            for k,ref in part if any(q==k for q,_ in neg[1-side][j])]
    h=len(one)
    for name,yes,no in (("A",raw[0],deny[0]),("B",raw[1],deny[1]),("dual",raw[0]+raw[1],sum(deny,[])),
                        ("same",strict,sum(deny,[])),("strict",strict,common)):
        # Identical display unions count once, including different decompositions.
        exclude=[]
        for w in no:
            if not any(covered(w,v) and covered(v,w) for v in exclude):
                exclude.append(w)
        intervals(yes,exclude,h,dict(z[name],all_docs=docs),counts)


def one_case(docs,one,two,counts):
    A,B=one["steps"],two["steps"]
    def hit(a,b,label):
        return bool(set(tuple(v["pins"]["value"]) for v in a[label]) &
                    set(tuple(v["pins"]["value"]) for v in b[label]))
    def compare(s,t):
        result=g.compare(docs,s,t)
        independent(docs,s,t,result,counts)
        return result
    steps=[]
    for a,b in zip(A,B,strict=True):
        steps.append(dict(shared_positive=hit(a,b,"accepted"),shared_negative=hit(a,b,"incompatible"),
                          competing=bool(a["incompatible"] or b["incompatible"]),positions=compare([a],[b])))
    shared=all(z["shared_positive"] for z in steps) and any(z["shared_negative"] for z in steps)
    return dict(shared=shared,steps=steps,full=compare(A,B),h=len(steps),docs=len(docs))


def outcomes(source):
    c=Counter()
    for r in source:
        c["n"]+=1
        a,b=r["whole"],r["displays"]
        if not a["minimal"]:
            c["no_positive"]+=1
            continue
        c["positive"]+=1
        c["minimal_whole"]+=a["minimal"]
        c["minimal_spans"]+=b["minimal"]
        c["min_rivals"]+=a["min_rivals"]
        c["max_rivals"]+=a["max_rivals"]
        c["unavoidable"]+=int(not a["any"])
        c["span_only"]+=int(not a["any"] and b["any"])
        c["neither"]+=int(not b["any"])
        c["capacity_lost"]+=int(a["any"] and not a["within1"])
        c["padding_lost"]+=int(a["within1"] and not a["nested"])
        for k in ("positive1","positive2","safe1","safe2","nested","any","within1","within2"):
            c[k]+=int(a[k])
        for k in ("any","within1","within2"):
            c["spans_"+k]+=int(b[k])
        require(not a["any"] or b["any"],"display implication")
    return c


def sum_rows(rows):
    result={}
    for k in ("A","B","dual","same","strict"):
        both=outcomes(r["full"][k] for r in rows)
        each=outcomes(q["positions"][k] for r in rows for q in r["steps"])
        origin=Counter()
        for z in rows:
            v=z["full"][k]["whole"]
            if v["minimal"] and not v["any"]:
                if all(q["positions"][k]["whole"]["any"] for q in z["steps"]):
                    origin["joint_only"]+=1
                else:
                    origin["one_step"]+=1
        result[k]=dict(full=both,each=each,obstruction=origin)
    return result


def quantify(root,capture):
    pool,cases,tables,rates=p.receive(root)
    one,two=tables.values()
    z=Counter()
    rows={}
    for i,case in cases.items():
        if one[i]["tier"]==two[i]["tier"]=="qualified":
            rows[i]=one_case(list(case["pool"]),one[i],two[i],z)
    strata={}
    for mode in p.GROUPS:
        mask={i for i,k in p.plan(pool,mode)["ordered_draw"]}
        relevant={k:v for k,v in rows.items() if int(k.split(".")[0]) in mask}
        joint={k:v for k,v in relevant.items() if v["shared"]}
        label=rates[mode]
        for cohort,data,key in (("q",relevant,"Q_both"),("paired",joint,"same_accepted_and_rival_occurrence_Q")):
            pairs=len({s.split(".")[0] for s in data})
            require(len(data)==sum(s["counts"][key+"_sides"] for s in label["strata"].values())
                    and pairs==sum(s["counts"][key+"_any"] for s in label["strata"].values()),"unit mismatch")
            strata[mode+"/"+cohort]=dict(pairs=pairs,cases=len(data),lengths=Counter(str(v["h"]) for v in data.values()),
                    answers=sum_rows(list(data.values())))
    report=dict(by_group=strata,checks=z,simulated=random_trials(),
                code={f:sha(Path(f).read_bytes()) for f in ("granularity.py","granularity_audit.py")},
                source=sha((root/"checks/passage-results.json").read_bytes()))
    audited(root/"private/passage/coverage.json",rows,capture)
    audited(root/"checks/passage-coverage.json",report,capture)
    return report


if __name__=="__main__":
    mode,=sys.argv[1:]
    if mode=="toy":
        print(random_trials())
    elif mode in ("record","check"):
        print(quantify(Path(os.environ["P516_SUPPLY"]),mode=="record")["checks"])
    else:
        raise ValueError(mode)
