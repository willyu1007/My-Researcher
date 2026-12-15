"""A held-out calendar ranking check with explicit agreement, ties and information bounds."""
from collections import Counter,defaultdict
from fractions import Fraction as F
from functools import lru_cache
from itertools import permutations
from math import fsum,log2
from pathlib import Path
import os,sys

from collect import read,audited
from public_sample import require,sha
from information import lcm_profile,mixture,cost
import frames,order_fit,order_model,year_packets,year_check
import year_words as w


D=w.DELTAS
KEYS=("base","bound","free")
METHODS=("full","words","shuffle","oracle")
ORDERS=tuple(permutations(D))


def entropy(seq):
    n=len(seq)
    return -fsum(v/n*log2(v/n) for v in Counter(seq).values())


@lru_cache(None)
def limit(x,y):
    p=[F(1,4)]*4
    q=lcm_profile(p,{1:x,3:y})
    mixture(p,q)
    return float(cost(p,q)[1]) if q!=p else 0.


def measures(ranks):
    require(len(ranks)==4 and all(len(z)==4 and set(z)==set(D) for z in ranks),"missing positions")
    def take(k):
        return [tuple(sorted(s[:k])) for s in ranks]
    s,t=take(1),take(3)
    hits=lambda z:sum(d in j for d,j in zip(D,z))
    a,b=hits(s),hits(t)
    x,y=F(a,4),F(b,4)
    ans=dict(hit2=a,hit4=b,all2=int(a==4),all4=int(b==4),bits=entropy(list(map(tuple,ranks))),
             set2=entropy(s),set4=entropy(t),sets=entropy(list(zip(s,t))),
             limit2=limit(x,0),limit4=limit(0,y),limit=limit(x,y))
    for k,t in (("set2","limit2"),("set4","limit4"),("sets","limit")):
        require(ans["bits"]+1e-10>=ans[k] and ans[k]+1e-10>=ans[t],"theory violated")
    return ans


def bag(text):
    return tuple(sorted(w.tokens(text)))


def interpret(votes):
    agree=[a if a==b else None for a,b in votes]
    require(len(agree)==4 and all(v in (*D,None) for z in votes for v in z),"bad reading")
    return dict(resolved=sum(z is not None for z in agree),open=agree.count(None),
                wrong=sum(z is not None and z!=d for z,d in zip(agree,D)),
                matched=tuple(agree)==D,agree=sum(a==b for a,b in votes),
                double_open=sum(a==b==None for a,b in votes),
                each=[sum(v==d for v,d in zip(col,D)) for col in zip(*votes)])


def meanings(ranks,votes,k):
    settled=[a if a==b else None for a,b in votes]
    lo=sum(v is not None and v in order[:k] for v,order in zip(settled,ranks))
    return lo,lo+settled.count(None)

def rank(scores,order,votes):
    require(set(order)==set(D) and len(order)==4 and all(len(row)==4 and all(0<=q<=1 for q in row)
            for row in scores),"incomplete comparisons")
    ans=Counter()
    ranks=[]
    margin=[]
    for d,row in zip(D,scores,strict=True):
        v=dict(zip(D,row))
        r=tuple(sorted(order,key=lambda k:-v[k]))
        ranks.append(r)
        margin.append(v[d]-max(q for k,q in v.items() if k!=d))
        ans["tie2"]+=int(v[r[0]]==v[r[1]])
        ans["tie4"]+=int(v[r[2]]==v[r[3]])
        ans["ties"]+=int(len(set(row))<4)
        pred={k for k,q in v.items() if q>=.5}
        ans["tp"]+=int(d in pred)
        ans["fn"]+=int(d not in pred)
        ans["fp"]+=len(pred-{d})
        ans["tn"]+=3-len(pred-{d})
        ans["unique_true"]+=int(pred=={d})
        ans["multiple"]+=int(len(pred)>1)
        ans["none"]+=int(not pred)
    ans["margin"]=fsum(margin)/4
    ans["min_margin"]=min(margin)
    ans["max_margin"]=max(margin)
    for k in (1,3):
        ans[f"lo{k+1}"],ans[f"hi{k+1}"]=meanings(ranks,votes,k)
    ans.update(measures(ranks))
    return tuple(ranks),dict(ans)


def summary(pairs):
    if not pairs:
        return None
    n=sum(k for _,k in pairs)
    fields=list(pairs[0][0])
    require(all(k>0 and set(z)==set(fields) for z,k in pairs),"inhomogeneous group")
    count=[t for t in fields if t not in ("margin","min_margin","max_margin","bits","set2",
                                           "set4","sets","limit2","limit4","limit")]
    total={t:sum(z[t]*k for z,k in pairs) for t in count}
    avg={t:fsum(z[t]*k for z,k in pairs)/n for t in fields if t not in count}
    x,y=F(total["hit2"],4*n),F(total["hit4"],4*n)
    floor=limit(x,y)
    require(avg["limit"]+1e-10>=floor,"averaging gain error")
    return dict(pages=n,requests=4*n,total=total,mean=avg,hit2=float(x),hit4=float(y),
                prefix2=float((1+x)/2),prefix4=float((1+y)/2),pooled=floor,
                pooled2=limit(x,0),pooled4=limit(0,y),
                worst_margin=min(s["min_margin"] for s,k in pairs),
                best_margin=max(s["max_margin"] for s,k in pairs))


def verify_words(data,cfg):
    front=w.structure(data,cfg)
    a=front["first"]
    nice={}
    for i,r in enumerate(data["rows"]):
        cells=year_check.parse(r["raw"])
        require(str(r["y"])==cells[data["year"]] and r["text"]==cells[data["col"]],"copy")
        nice[i]=(r["y"],r["text"])
    require(len(nice)==len(set(v for _,v in nice.values()))==len(set(y for y,_ in nice.values())),
            "underdetermined")
    cue=nice[a][1]
    for d,t in front["adjacent"].items():
        def resolve(missing=()):
            causes=[y for i,(y,word) in nice.items() if word==cue and i not in missing]
            ends=[i for i,(y,_) in nice.items() if y-d in causes and i not in missing]
            return [len(causes),ends]
        require(resolve()==[1,[t]] and resolve({a})==[0,[]] and resolve({t})==[1,[]] and
                resolve(set(nice)-{a,t})==[1,[t]],"not minimal")
    positions={v:d for d,v in front["adjacent"].items()}
    return tuple(positions[i] for i in cfg["order"] if i in positions)

def lookups(root):
    out,idx,logs=year_packets.process(root,"lookup","check")
    trace=defaultdict(dict)
    ref={}
    for packet,rows in out.items():
        for answer,proof in zip(rows,idx[packet],strict=True):
            key=proof["key"]
            require(packet[0] not in trace[key],"case repeated")
            loc=year_packets.location(answer,proof)
            loc.update(clean=loc["first"] and loc["last"] and loc["rival"])
            trace[key][packet[0]]=loc
            ident=(proof["tag"],proof["delta"])
            require(ref.setdefault(key,ident)==ident,"aliased question")
    by=defaultdict(Counter)
    for key,reviews in trace.items():
        require(set(reviews)==set("ab"),"vote count")
        for group in ("all",ref[key][0],str(ref[key][1])):
            nums=by[group]
            nums["n"]+=1
            for k in ("first","last","open","rival","clean"):
                a,b=reviews["a"][k],reviews["b"][k]
                nums[k+"_a"]+=int(a)
                nums[k+"_b"]+=int(b)
                nums[k+"_both"]+=int(a and b)
                nums[k+"_discord"]+=int(a!=b)
    return dict(aggregate=dict(by),key=frames.key(trace),sealed=max(t["sealed"] for t in logs.values()))


def text_bank(root):
    authors,_,_=year_packets.process(root,"author","check")
    answers,idx,logs=year_packets.process(root,"read","check")
    calls=defaultdict(dict)
    for key,fields in idx.items():
        for coord,raw in zip(fields,answers[key],strict=True):
            item=calls[tuple(coord)]
            require(key[0] not in item,"reread")
            item[key[0]]=int(raw) if raw!="?" else None
    bank={"base":[(list(w.conditions().values()),tuple(zip(D,D)))]}
    grades={}
    for kind in ("bound","free"):
        bank[kind]=[]
        for person in sorted(authors):
            for k in (1,2):
                field=f"{kind}{k}"
                text=authors[person][field]
                if type(text)==list:
                    votes=tuple(tuple(calls[(person,field,i)][q] for q in "de") for i in range(4))
                    grades[f"{person}-{field}"]=interpret(votes)
                    bank[kind].append((text,votes))
                else:
                    grades[f"{person}-{field}"]=dict(skipped=True)
                    bank[kind].append(None)
        require(len(bank[kind])==32,"allocations")
    require(len(calls)==4*sum(x is not None for k,v in bank.items() if k!="base" for x in v),
            "incomplete set")
    return bank,grades,logs


def languages(bank):
    out={}
    training=[q for i,q,d in w.training()]
    items={k:[txt for tpl in tpls if tpl for txt in tpl[0]] for k,tpls in bank.items()}
    items.update(authored=items["bound"]+items["free"],fit=training)
    for name,fn in (("literal",lambda x:x),("tokens",lambda x:tuple(w.tokens(x))),("bag",bag)):
        groups={k:Counter(map(fn,v)) for k,v in items.items()}
        out[name]={k:dict(n=sum(g.values()),unique=len(g),repeated=sum(n>1 for n in g.values()),
                     excess=sum(n-1 for n in g.values()),maximum=max(g.values(),default=0),
                     in_groups={j:sum(n for x,n in g.items() if x in h)
                        for j,h in groups.items() if j!=k}) for k,g in groups.items()}
    return out

def predict(m,bank):
    vocab=w.roster(w.training())
    require(m["columns"]==order_fit.training_features()["names"],"unknown features")
    col={n:i for i,n in enumerate(m["columns"])}
    @lru_cache(None)
    def apply(text,d,mask):
        indices=sorted(col[n] for n in w.active(text,d,vocab,ablate=mask))
        return order_model.predict(m,indices)
    all_scores=[]
    for label,series in bank.items():
        for index,pair in enumerate(series):
            if not pair:
                continue
            txt,votes=pair
            rec=dict(label=label,index=index,votes=votes,matched=interpret(votes)["matched"],
                     text_digest=frames.key(txt),probs={})
            scores=rec["probs"]
            for method in METHODS:
                if method=="oracle":
                    z=[[float(h==d) for d in D] for h in D]
                elif method=="shuffle":
                    z=[[.25]*4 for _ in D]
                else:
                    z=[[apply(t,d,method=="words") for d in D] for t in txt]
                scores[method]=z
                if label!="free" and method=="words":
                    require(len(set(map(bag,txt)))==1 and all(row==z[0] for row in z),"bag leak")
            all_scores.append(rec)
    return all_scores


def matched_pages(root,entries):
    counts=Counter()
    seen=set()
    asign=defaultdict(Counter)
    births=defaultdict(Counter)
    registry={}
    @lru_cache(None)
    def one(label,i,method,tie):
        z=registry[label,i]
        return rank(z["probs"][method],tie,z["votes"])
    for z in entries:
        registry[z["label"],z["index"]]=z
    for tag,items in year_packets.corpora(root):
        for d in items:
            counts[tag+"_seen"]+=1
            if len(d["rows"])<5:
                counts[tag+"_short"]+=1
                continue
            cfg=w.bind(tag,d)
            require(cfg["key"] not in seen,"nonunique")
            seen.add(cfg["key"])
            tie=verify_words(d,cfg)
            counts[tag+"_assigned"]+=1
            value=w.structure(d,cfg)
            for label in KEYS:
                i=cfg.get(label,0)
                counts[f"{tag}_{label}_eligible"]+=1
                if (label,i) not in registry:
                    counts[f"{tag}_{label}_skipped"]+=1
                    continue
                counts[f"{tag}_{label}_written"]+=1
                asign[tag,label,i][tie]+=1
                births[tag,label][i]+=1
                for method in METHODS:
                    orders,stats=one(label,i,method,tie)
                    check=[0,0]
                    for h,s in zip(D,orders):
                        actual=w.realize(d,cfg,s)
                        pos=actual.index(value["adjacent"][h])
                        require(actual[0]==value["first"] and len(actual)==len(set(actual))==len(d["rows"])
                            and pos==s.index(h)+1,"selection mismatch")
                        check[0]+=pos<2
                        check[1]+=pos<4
                    require(check==[stats["hit2"],stats["hit4"]],"wrong coverage")
    for z in entries:
        asign["language",z["label"],z["index"]].update(ORDERS)
    parts=defaultdict(list)
    for (tag,label,i),table in sorted(asign.items()):
        clean=registry[label,i]["matched"]
        for method in METHODS:
            for tie,n in table.items():
                ranks,stats=one(label,i,method,tie)
                if method=="shuffle" or method=="words" and label!="free":
                    require((stats["hit2"],stats["hit4"],stats["bits"])==(1,3,0.),"shuffled bound")
                if method=="oracle":
                    require(stats["hit2"]==4 and stats["fp"]==stats["fn"]==0,"oracle failure")
                for group in ["all",f"template{i:02}"]+(["clear"] if clean and label!="base" else []):
                    parts[tag,label,group,method].append((stats,n))
    results={f"{t}/{l}/{g}/{s}":summary(pairs) for (t,l,g,s),pairs in sorted(parts.items())}
    return dict(counts=counts,distribution={f"{k}/{l}":dict(v) for (k,l),v in births.items()},
          pages=len(seen),placements=frames.key({f"{x}/{y}/{k}":sorted(t.items()) for (x,y,k),t in asign.items()}),
          rankings=results)


def execute(root,mode):
    require(mode in ("record","check"),"mode")
    first=mode=="record"
    look=lookups(root)
    bank,grades,logs=text_bank(root)
    training=order_fit.prepare(root,False)
    model=order_fit.weights(root)
    meta_path=root/"checks/year-before.json"
    header=dict(issued_before=max(look["sealed"],max(v["sealed"] for v in logs.values())),
        reviews=frames.key(look,grades),training=frames.key(training),receipt=frames.key(read(root/"checks/ef-calendar.json")),
        code={f.name:sha(f.read_bytes()) for f in [Path(__file__),root/"protocol/conditional-counts.md"]},
        at=year_packets.stamp() if first else read(meta_path)["at"])
    require(header["issued_before"]<=header["at"],"late reviewer")
    audited(meta_path,header,first)
    forecast=predict(model,bank)
    audited(root/"private/order/vectors.json",forecast,first)
    result=dict(lookups=look,grades=grades,overlap=languages(bank),vectors=frames.key(forecast),
                **matched_pages(root,forecast))
    audited(root/"checks/year-results.json",result,first)
    print("checked",result["pages"],"pages",len(result["rankings"]),"views")
    for tag in ("language","nq","tab"):
        for label in KEYS:
            z=result["rankings"][tag+"/"+label+"/all/full"]
            print(tag,label,"full",z["requests"],round(z["hit2"],5),round(z["hit4"],5),
                  z["total"]["fp"],z["total"]["fn"])


if __name__=="__main__":
    execute(Path(os.environ["P516_SUPPLY"]),sys.argv[1])
