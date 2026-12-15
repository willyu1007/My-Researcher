"""Separate NQ lower-case header population. Preserve every primary candidate."""
from collections import Counter
from fractions import Fraction
from pathlib import Path
from random import Random
import os,sys
import queries
import query_review as qr
import hotset
import mapping
import iirc_register
import frames
from measures import hypergeom
from collect import audited,read
from public_sample import require

SECOND=" - wikipedia"
PRIMARY="e3ca416e12f93574efd7717074ce5e6bf421f062b3fe76685a9dcdc74ff7e9ec"


def convert(row):
    q,doc=row
    s,sep,tail=doc.partition("<H1>")
    s=s.rstrip()
    if not sep or not s.endswith(SECOND):
        return None
    # The reader never receives this discarded marker. The heading before
    # the marker and the paragraphs after it remain verbatim.
    return q,s[:-len(SECOND)]+queries.RELEASE+sep+tail


def exposures(root):
    a=root/"private/nq"
    prior=queries.prior_resources(root)
    data=read(a/"inventory.json")
    require(frames.key(data)==PRIMARY,"wrong base")
    ids=data["selected"]
    require(ids==sorted(set(ids)),"repeated training row")
    entries=queries.archive(a/"train.jsonl.gz",take=set(ids))
    for row,pin in zip(entries,data["deck"],strict=True):
        r=queries.article(*row)
        tags=queries.key_set(r)
        require(convert(row) is None and pin==frames.key(r) and prior.isdisjoint(tags),"primary drift")
        prior.update(tags)
    return prior


def layout(rows,ids,counts):
    for i,r in enumerate(rows):
        t=convert(r)
        if t is not None:
            counts["lower"]+=1
            ids.append(i)
            yield t
        elif queries.title(r[1]):
            counts["original"]+=1
        else:
            counts["other"]+=1


def identify(root,capture):
    a=root/"private/nq"
    before=exposures(root)
    indices=[]
    groups=Counter()
    record,status=queries.intake(layout(queries.archive(a/"train.jsonl.gz"),indices,groups),
                                 before,workers=4)
    for key in ("selected","kept"):
        record[key]=[indices[j] for j in record[key]]
    status.update(layout=groups,primary=PRIMARY,digest=frames.key(record))
    require(sum(groups.values())==307373 and status["records"]==groups["lower"],"lost instances")
    audited(a/"lower-inventory.json",record,capture)
    audited(root/"checks/nq-lower-frame.json",status,capture)
    print(status)


def plan(frame):
    groups=dict(zip(frame["selected"],frame["stratum"],strict=True))
    deck=dict(zip(frame["selected"],frame["deck"],strict=True))
    require(set(groups.values())<={"link","rest"} and len(groups)==len(frame["selected"]),"wrong layers")
    sample={}; stats={}
    for j,(tag,n) in enumerate((("link",192),("rest",384))):
        ids=sorted(i for i,g in groups.items() if tag==g)
        if not ids:
            continue
        seed=51615911+j
        chosen=Random(seed).sample(ids,min(n,len(ids)))
        sample.update({k:tag for k in chosen})
        stats[tag]=dict(N=len(ids),n=len(chosen),pi=len(chosen)/len(ids),seed=seed)
    return sample,stats,deck


def total(first,second):
    combined={}
    for label,lower,upper in (("qualified","Q_both","Q_possible"),("mapping","screened","screened")):
        a=b=0
        for metric in (first,second):
            for s in metric["strata"].values():
                def band(k):
                    return hypergeom(s["N"],s["n"],s.get(k,0),Fraction(1,160))
                a+=band(lower)[0]
                b+=band(upper)[1]
        combined[label]=[a,b]
    return combined


def screen(root,capture,raw=False):
    a=root/"private/nq"
    b=a/"lower"
    record=read(a/"lower-inventory.json")
    status=read(root/"checks/nq-lower-frame.json")
    require(frames.key(record)==status["digest"] and len(record["selected"])>=2991,"wrong screen")
    chosen,stat,deck=plan(record)
    if capture:
        for folder in ("private","checks","protocol"):
            (b/folder).mkdir(mode=0o700,parents=True)
    hotset.rubrics(root,b,capture)
    if capture or raw:
        prior=exposures(root)
        require(frames.key(sorted(prior))==status["exposure"],"different primary exposure")
        rows=(convert(v) for v in queries.archive(a/"train.jsonl.gz",take=chosen))
        data,pool=qr.select(rows,chosen,deck,prior)
    else:
        data=read(b/"private/iirc-draw.json")
        pool=read(b/"private/visible.json")
        require([t["i"] for t in data]==list(chosen),"query drift")
        for t in data:
            i=t["i"]
            item=dict(question=t["question"],pool=[(v["title"],v["body"]) for v in pool[f"p{i:04d}"].values()])
            require(t["title"]=="" and t["stratum"]==chosen[i] and frames.key(item)==deck[i],"wrong text")
    audited(b/"private/visible.json",pool,capture)
    audited(b/"private/iirc-draw.json",data,capture)
    audited(b/"checks/iirc-draw.json",dict(strata=stat,instrument="Natural Questions lower",
           sample=frames.key(data),pools=frames.key(pool),index=status["digest"]),capture)
    if capture:
        mapping.issue(b,"propose")


def finish(root,capture):
    b=root/"private/nq/lower"
    stats=read(b/"checks/iirc-draw.json")
    cases,tables,record=iirc_register.receive(b,capture)
    out=dict(record,flow=read(b/"checks/iirc-map-flow.json"),draw=stats)
    first=read(root/"checks/nq-results.json")["first"]
    out["both_layouts"]=total(first,out)
    audited(root/"checks/nq-lower-results.json",out,capture)
    print(out["strata"],out["conditional_screen_count_interval"],out["both_layouts"])


if __name__=="__main__":
    root=Path(os.environ["P516_SUPPLY"])
    b=root/"private/nq/lower"
    mode=sys.argv[1]
    if mode in ("capture","inventory"):
        identify(root,mode=="capture")
    elif mode=="draw":
        screen(root,True)
    elif mode=="review":
        rows=mapping.receive(b,"propose",True)
        print("proposed",sum("skip" not in v for v in rows.values()))
        mapping.issue(b,"review")
    elif mode=="register":
        print(Counter(t["vote"] for t in mapping.receive(b,"review",True).values()))
        qr.register(b,True)
    elif mode in ("receive","verify","reconstruct"):
        screen(root,False,mode=="reconstruct")
        qr.register(b,False)
        finish(root,mode=="receive")
    else:
        raise ValueError("unknown mode")
