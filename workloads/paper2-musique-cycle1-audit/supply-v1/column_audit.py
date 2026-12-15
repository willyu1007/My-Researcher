"""Independent rectangle, display and readout checks for the WikiSQL construction."""
from collections import Counter,defaultdict
from fractions import Fraction
from itertools import product
import re
from functools import lru_cache

from frames import pack
from public_sample import require
import column_scores as cs


def norm(s):
    return " ".join(s.casefold().split())


def rebuild(row):
    t,s=row["table"],row["sql"]
    f=s["conds"]
    no=None,[]
    if s["agg"] or any(len(f[k])!=1 for k in ("operator_index","condition","column_index")): return no
    if f["operator_index"][0]: return no
    p,a=f["column_index"][0],s["sel"]
    h=list(map(norm,t["header"]))
    if a==p or min(p,a)<0 or max(p,a)>=len(h): return no
    if len(t["types"])!=len(h): return no
    try: cols=list(zip(h,*t["rows"],strict=True))
    except ValueError: return no
    if not t["rows"]: return no
    col=[norm(v) for v in cols[p][1:]]
    wanted=norm(f["condition"][0])
    if col.count(wanted)!=1: return no
    i=col.index(wanted)
    possible=[]
    labels=Counter(col)
    for j in range(len(col)):
        if j==i or labels[col[j]]>1: continue
        for b,typ in enumerate(t["types"]):
            if typ!=t["types"][a] or len({a,b,p})<3: continue
            if any(h.count(h[k])!=1 for k in (a,b,p)): continue
            names={h[k] for k in (p,a,b)}
            names.update(norm(cols[k][r+1]) for k,r in product((p,a,b),(i,j)))
            if len(names)==9 and all(re.search(r"[^\W_]",v) for v in names):
                possible.append((b,j))
    return (p,a,i),sorted(possible)


def mask(data,first,last):
    docs={k:{s:v for s,v in d.items()
             if not ((first and "property" in d and s=="key") or (last and s=="selector"))}
          for k,d in data["records"].items()}
    return pack(dict(data,records=docs))


@lru_cache(maxsize=20000)
def appears(q,term):
    return bool(re.search(r"(?<!\w)"+re.escape(norm(term))+r"(?!\w)",norm(q)))


def tokens(v):
    return set(re.findall(r"[^\W_]+",norm(v)))


@lru_cache(maxsize=20000)
def features(q,t):
    parts=tokens(t)
    return appears(q,t),Fraction(len(parts&tokens(q)),len(parts))


def policy(data,method):
    q,d=data["question"],data["records"]
    picks,ties=[],[]
    for field in ("property","selector"):
        labels=sorted({v[field] for v in d.values() if field in v},key=norm)
        require(len(labels)==2,"wrong number of alternatives")
        scores=[]
        for label in labels:
            exact,f=features(q,label)
            scores.append(dict(unique=int(exact),literal=(exact,f),fraction=f,first=0)[method])
        ties.append(scores[0]==scores[1])
        picks.append(labels[int(scores[1]>scores[0])])
    if method=="unique" and any(ties): return None,tuple(ties)
    start,= (i for i,doc in d.items() if doc.get("property")==picks[0])
    end,= (i for i,doc in d.items() if doc.get("selector")==picks[1] and doc["key"]==d[start]["key"])
    return [start,end],tuple(ties)


def audit(chosen,groups):
    metrics=defaultdict(Counter)
    seen=Counter()
    positions=0
    for (idx,record,z,alt,_),views in zip(chosen,groups,strict=True):
        stmt=record["sql"]
        names,rows=record["table"]["header"],record["table"]["rows"]
        q=record["question"]
        p,a,i=z
        b,j=alt
        target=names[stmt["sel"]]
        flt=norm(stmt["conds"]["condition"][0])
        require(norm(rows[i][p])==flt and len(views)==4,"wrong condition or number of views")
        v=[f["input"] for f,k in views]
        ys=[k["value"] for f,k in views]
        require(len({norm(y) for y in ys})==4,"duplicate answer")
        seen["property"]+=appears(q,target)
        seen["condition"]+=appears(q,flt)
        seen["both"]+=appears(q,target) and appears(q,flt)
        seen["any_answer"]+=any(appears(q,t) for t in ys)
        seen["original_answer"]+=appears(q,ys[0])
        for first,last,xor,n in [(False,True,1,2),(True,False,2,2),(True,True,3,1)]:
            masked=[mask(t,first,last) for t in v]
            require(len(set(masked))==n and all(masked[k]==masked[k^xor] for k in range(4)),
                    "identification leak")
        require(len({pack(x) for x in v})==4,"duplicate views")
        policies=defaultdict(set)
        for w,(item,k) in enumerate(views):
            data=item["input"]
            require(w==k["world"] and idx==k["source"] and item["id"]==k["id"],"id")
            require(data["question"]==q and data["filter_column"]==names[p],"rewritten")
            d=data["records"]
            x,y=divmod(w,2)
            for bit,c in enumerate((a,b)):
                start,=(s for s in d if d[s].get("property")==names[c])
                for jbit,r in enumerate((i,j)):
                    pos,=(s for s in d if d[s]["key"]==d[start]["key"]
                          and d[s].get("selector")==rows[r][p])
                    expected=rows[(i,j)[jbit^y]][(a,b)[bit^x]]
                    require(d[pos]["value"]==expected,"bad swap")
                    if bit==jbit==0:
                        require([start,pos]==k["ref"] and k["value"]==expected,"bad reference")
            outcomes=Counter()
            for pair in product(d,repeat=2):
                tag,one,value=cs.measure(d,k["ref"],list(pair))
                require(one==int(pair[0]==k["ref"][0]) and (tag=="exact")==bool(value==k["value"]),
                        "status")
                outcomes[tag]+=1
                positions+=1
            require(outcomes==dict(type=28,link=4,property=2,condition=1,exact=1),"wrong status counts")
            for method in ("first","fraction","literal","unique"):
                result,tie=policy(data,method)
                obj=None
                if result is not None:
                    obj=d[result[0]]["property"],d[result[1]]["selector"]
                    require(d[result[0]]["key"]==d[result[1]]["key"],"wrong key")
                    require((obj==(target,rows[i][p]))==(result==k["ref"]),"answer")
                policies[method].add((obj,tie))
        for m,s in policies.items():
            require(len(s)==1,"policy changes choices by swap")
            obj,tie=next(iter(s))
            pa=bool(obj and obj[0]==target)
            pb=bool(obj and norm(obj[1])==flt)
            metrics[m].update(dict(attempted=1,answered=int(obj is not None),
                property=int(pa),condition=int(pb),all=int(pa and pb),tie_property=int(tie[0]),
                tie_condition=int(tie[1]),tied=int(any(tie))))
    require(positions==len(groups)*144,"exhaustion")
    return dict(positions=positions,policies=dict(metrics),appears=seen)
