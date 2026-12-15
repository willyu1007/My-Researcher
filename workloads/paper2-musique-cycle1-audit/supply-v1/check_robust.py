"""Independent small-table oracle and replay of the 38 fixed anonymous paths."""
from itertools import combinations_with_replacement,product,combinations
from collections import Counter
from fractions import Fraction
from pathlib import Path
from random import Random
import os
import sys

from collect import read,audited
from public_sample import require,sha
import robust
import alternation

ANON="bdbdf7a31b28215413cf85ba444a29c76604fce6e24e6154673e308391484659"


def literal_oracle(rows,word):
    """All assignments and all sites. No prefix recurrence or interval test in this oracle."""
    keys=sorted(set().union(*rows))
    index={k:1<<i for i,k in enumerate(keys)}
    require(len(index)<=16,"oracle size")
    masks=[sum(index[k] for k in row) for row in rows]
    requests=[]
    for seq in combinations(masks,len(word)):
        yes=no=0
        for m,t in zip(seq,word):
            if t=="+":
                yes|=m
            else:
                no|=m
        requests.append((yes,no))
    data=[[],[]]
    for x in range(1<<len(index)):
        data[any(x&a==a and not x&b for a,b in requests)].append(x)
    return data,index


def validate(rows,known,locked,price,word,budgets,data,index,stats,old=True):
    movable=list(known.keys()-locked)
    mask=sum(index[k] for k in locked)
    truth=sum(index[k] for k,v in known.items() if v)
    # This exercise considers ALL possible fillings, not merely the observed candidate.
    mistakes=[set((x^truth) for x in group if not (x^truth)&mask) for group in data]
    solutions={}
    for count in range(len(movable)+1):
        for retained in combinations(movable,count):
            selected=sum(index[k] for k in retained)
            cost=(sum(price[k] for k in retained),count)
            for sign in (False,True):
                best=min(((v&selected).bit_count() for v in mistakes[not sign]),default=10**9)
                for b in budgets:
                    if best>b:
                        key=(sign,b)
                        solutions[key]=min(cost,solutions.get(key,cost))
    for sign,b in product((False,True),budgets):
        ans=robust.retain(rows,known,b,sign,word,price,locked)
        expected=solutions.get((sign,b))
        actual=(ans["cost"],len(ans["keys"])) if ans is not None else None
        require(actual==expected,str((rows,known,locked,price,word,b,sign,actual,expected)))
        stats["retention_checks"]+=1
        if b==0 and old:
            check=alternation.retain_true if sign else alternation.retain_false
            v=check(rows,known,{**price,**{k:0 for k in locked}},word)
            require((v or {}).get("cost")== (ans or {}).get("cost"),"prior b=0 optimum differs")
            stats["old_agree"]+=1
        if ans:
            selected=sum(index[k] for k in ans["keys"])
            require(all((v&selected).bit_count()>b for v in mistakes[not sign]),"certificate not sufficient")
            stats["feasible"]+=1
    return solutions


def rows_of(segments,n):
    return [[j for j,(a,b) in enumerate(segments) if a<=i<=b] for i in range(n)]


def exhaustive():
    totals=Counter()
    for n in range(1,5):
        intervals=list(combinations_with_replacement(range(n),2))
        for r in range(1,4):
            for shape in combinations_with_replacement(intervals,r):
                rows=rows_of(shape,n)
                if not all(rows):
                    continue
                totals["shapes"]+=1
                for h in range(1,n+1):
                    word=("+-"*2)[:h]
                    data,index=literal_oracle(rows,word)
                    totals["shape_words"]+=1
                    totals["assignments"]+=sum(map(len,data))
                    # unknown, editable 0/1, immutable 0/1
                    for tags in product(range(5),repeat=r):
                        known={k:v%2==0 for k,v in enumerate(tags) if v}
                        locked={k for k,v in enumerate(tags) if v>=3}
                        price={k:(2*k+n+h)%4 for k in known.keys()-locked}
                        validate(rows,known,locked,price,word,(0,1,2),data,index,totals)
    return totals


def randomized():
    totals=Counter()
    rng=Random(51615791)
    for _ in range(3000):
        n=rng.randint(2,10)
        r=rng.randint(3,9)
        shape=[]
        while True:
            shape=[tuple(sorted((rng.randrange(n),rng.randrange(n)))) for _ in range(r)]
            rows=rows_of(shape,n)
            if all(rows):
                break
        known={k:bool(rng.getrandbits(1)) for k in range(r) if rng.randrange(10)}
        locked={k for k in known if not rng.randrange(6)}
        price={k:rng.randrange(9) for k in known.keys()-locked}
        word=rng.choice(("+-","-+"))*n
        word=word[:rng.randint(1,n)]
        data,index=literal_oracle(rows,word)
        totals["assignments"]+=sum(map(len,data))
        validate(rows,known,locked,price,word,(0,1,2,3),data,index,totals)
        totals["draws"]+=1
    # Draw complete paired copies of a sign by position to ensure nontrivial robust positives.
    for _ in range(500):
        groups=rng.randint(1,4)
        rows,known=[],{}
        for t in range(groups):
            sign=(t%2==0)
            for j in range(2):
                k=len(known)
                known[k]=sign
                rows.append([k])
            if groups<=3 and rng.randrange(2):
                k=len(known)
                known[k]=sign
                rows[-1].append(k)
                rows[-2].append(k)
        price={k:rng.randrange(10) for k in known}
        word=('+-'*groups)[:groups]
        data,index=literal_oracle(rows,word)
        validate(rows,known,set(),price,word,(0,1,2),data,index,totals)
        totals["designed"]+=1
        totals["assignments"]+=sum(map(len,data))
    return totals


def verify(root):
    path=root.parent/"fact-review/checks/anonymous.json"
    require(sha(path.read_bytes())==ANON,"old path changed")
    reports=[]
    totals=Counter()
    for rec in read(path):
        rows=[]
        last=None
        for i,(l,h,g) in enumerate(rec["atoms"]):
            require((last is None or Fraction(l)==last) and
                    (Fraction(l)<Fraction(h) if i%2 else Fraction(l)==Fraction(h)),"atom error")
            rows.append(g)
            last=Fraction(h)
        data,index=literal_oracle(rows,"+-+")
        totals["paths"]+=1
        totals["assignments"]+=sum(map(len,data))
        views=rec["views"]
        locked={k for k,v in views.items() if v["forced"]}
        report=dict(id=rec["id"],budget=rec["r"],keys=len(index),sites=len(rows),locked=sorted(locked),channels={})
        bare=robust.frontier(rows,{},set())
        remaining=robust.frontier(rows,{k:False for k in locked},locked)
        totals["bare"]+=int(bool(bare))
        totals["mechanical"]+=int(bool(remaining))
        require(bool(bare)==rec["certificate"]["unconstrained"]["possible"] and
                bool(remaining)==rec["certificate"]["mechanical"]["possible"],"incidence discrepancy")
        for name in ("exact","guarded","semantic"):
            info={k:v[name] for k,v in views.items() if v[name] is not None}
            require(all(info.get(k) is False for k in locked),"mutable structural failure")
            price={k:1 for k in info.keys()-locked}
            validate(rows,info,locked,price,"+-+",(0,1,2),data,index,totals)
            f=robust.frontier(rows,info,locked)
            distance=min((len(t) for _,t in f),default=None)
            entry=dict(distance=distance,triplets=[dict(sites=list(v),blockers=sorted(k)) for v,k in f],
                       bounds=[],compatibility={})
            for b in (0,1,2):
                a=robust.retain(rows,info,b,False,immutable=locked)
                entry["bounds"].append(a)
                totals[name+"_"+str(b)]+=int(a is not None)
                require((distance is None or distance>b)==(a is not None),"wrong distance")
                valid=sum(1 for z in data[1] if not any(z&index[k] for k in locked) and
                          sum(bool(z&index[k])!=v for k,v in info.items())<=b)
                entry["compatibility"][str(b)]=valid
                require((valid==0)==(a is not None),"assignment discrepancy")
            if f:
                entry["acquisition"]={}
                base=info.keys()-locked
                entry["acquisition"]["trusted"]=robust.query_policy(rows,info)
                entry["acquisition"]["suspect"]=robust.query_policy(rows,info,base,1)
                if name=="guarded":
                    require(len(f)==2 and set().union(*(w for v,w in f))=={"k1"},"different critical unit")
                    entry["acquisition"]["trusted_k1"]=robust.query_policy(rows,info,base,1,recheck={"k1"})
                    entry["acquisition"]["k1_flipped"]=robust.query_policy(rows,dict(info,k1=False))
            report["channels"][name]=entry
        reports.append(report)
    tree=robust.query_policy([("a",),("b",),("c",),("d",)],{})
    return dict(input=ANON,totals=totals,paths=reports,branch=tree)


if __name__=="__main__":
    name=sys.argv[1]
    root=Path(os.environ["P516_SUPPLY"])
    result={"fixed":lambda:verify(root),"random":randomized,"small":exhaustive}[name]()
    audited(root/f"checks/robust-{name}.json",result,sys.argv[2:]==["capture"])
    print(result.get("totals",result))
