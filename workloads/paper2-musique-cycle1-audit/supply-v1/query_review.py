"""Given-page natural queries with separate measurement of upstream disagreement."""
from collections import Counter
from fractions import Fraction
from pathlib import Path
from random import Random
import os
import sys
import frames
import hotset
import iirc_register
import mapping
import queries
from collect import read,audited
from public_sample import require
from measures import agreement,decision_pair

PLANS=("first","replicate")
GOALS=("proposed","validated","C","Q","strict")


def draws(record):
    members=record["selected"]
    register=dict(zip(members,record["deck"],strict=True))
    require(len(set(members))==len(members),"repeated index")
    groups=dict(zip(members,record["stratum"],strict=True))
    require(set(groups.values())<={"link","rest"},"unplanned stratum")
    plans={name:({},{}) for name in PLANS}
    for j,(name,take) in enumerate((("link",240),("rest",384))):
        pool=sorted(i for i in members if groups[i]==name)
        if not pool:
            continue
        seed=51615901+j
        chosen=Random(seed).sample(pool,min(take,len(pool)))
        for design,values in zip(PLANS,(chosen,chosen[:96]),strict=True):
            sample,stat=plans[design]
            sample.update({i:name for i in values})
            stat[name]=dict(N=len(pool),n=len(values),pi=len(values)/len(pool),seed=seed)
    return plans,register


def select(rows,sample,deck,prior):
    occupied=set(prior)
    chosen={}
    displays={}
    for i,(q,doc) in zip(sorted(sample),rows,strict=True):
        r=queries.article(q,doc)
        ids=queries.key_set(r)
        require(queries.stratum(q)==sample[i] and len(r["pool"])>=2 and
                not any(queries.SAFETY.search(p) for x in r["pool"] for p in x)
                and frames.key(r)==deck[i] and ids.isdisjoint(occupied),"projection drift")
        occupied.update(ids)
        k=f"p{i:04d}"
        displays[k]={f"a{n:02d}":dict(title=t,body=s) for n,(t,s) in enumerate(r["pool"],1)}
        chosen[i]=dict(i=i,title="",question=q,stratum=sample[i])
    return [chosen[i] for i in sample],displays


def outcomes(maps,accepted,tables):
    left,right=tables
    require(set(accepted)==set(left)==set(right) and set(accepted)<=set(maps),"join error")
    out={}
    for k,r in maps.items():
        z={g:False for g in GOALS}
        z["proposed"]="skip" not in r
        if k in accepted:
            require(z["proposed"],"skip accepted")
            z["validated"]=True
            a,b=left[k],right[k]
            for t in ("C","Q"):
                z[t]=decision_pair(a,b,t)[0]
            def same(j,role):
                x,y=({tuple(s["pins"]["value"]) for s in v["steps"][j][role]} for v in (a,b))
                return bool(x&y)
            z["strict"]=z["Q"] and all(same(j,"accepted") for j in (0,1)) and any(
                same(j,"incompatible") for j in (0,1))
        out[k]=z
    return out


def compare(a,b,common,stats):
    require(set(b)==set(common)<=set(a),"misaligned replication")
    out={}
    for typ in GOALS:
        data=[]
        for k,case in common.items():
            s=stats[case["stratum"]]
            data.append((a[k][typ],b[k][typ],Fraction(s["N"],s["n"])))
        out[typ]=dict(raw=agreement((x,y,1) for x,y,w in data),adjusted=agreement(data))
    return out


def sample_sources(root,capture,raw=False):
    home=root/"private/nq"
    record=read(home/"inventory.json")
    expected=read(root/"checks/nq-frame.json")
    prior=queries.prior_resources(root)
    require(frames.key(record)==expected["digest"] and expected["pin"]==queries.PIN and
            frames.key(sorted(prior))==expected["exposure"],"frame mismatch")
    plans,deck=draws(record)
    take=plans["first"][0]
    if capture or raw:
        rows=dict(zip(sorted(take),queries.archive(home/"train.jsonl.gz",take=take),strict=True))
    for design,(sample,stat) in plans.items():
        b=home/design
        if capture:
            for part in ("private","protocol","checks"):
                (b/part).mkdir(mode=0o700,parents=True)
        hotset.rubrics(root,b,capture)
        if capture or raw:
            pack=(rows[i] for i in sorted(sample))
            draw,pool=select(pack,sample,deck,prior)
        else:
            draw=read(b/"private/iirc-draw.json")
            pool=read(b/"private/visible.json")
            require([r["i"] for r in draw]==list(sample),"resampling")
            seen=set(prior)
            for r in draw:
                i=r["i"]
                passages=pool[f"p{i:04d}"]
                v=dict(question=r["question"],pool=[(w["title"],w["body"]) for w in passages.values()])
                ids=queries.key_set(v)
                require(r["title"]=="" and r["stratum"]==sample[i] and frames.key(v)==deck[i]
                        and seen.isdisjoint(ids),"frozen sample mismatch")
                seen.update(ids)
        audited(b/"private/visible.json",pool,capture)
        audited(b/"private/iirc-draw.json",draw,capture)
        audited(b/"checks/iirc-draw.json",dict(strata=stat,instrument="Natural Questions",
                sample=frames.key(draw),pools=frames.key(pool),index=expected["digest"]),capture)
        if capture:
            mapping.issue(b,"propose")


def register(base,capture):
    approved=mapping.kept(base,capture)
    pool=read(base/"private/visible.json")
    require(frames.key(pool)==read(base/"checks/iirc-draw.json")["pools"],"wrong texts")
    cases={k:dict(id=k,question=d["question"],steps=d["steps"],pool=pool[k]) for k,d in approved.items()}
    audited(base/"private/iirc/canonical.json",cases,capture)
    audited(base/"checks/iirc-pool.json",dict(instrument="Natural Questions",
            pool=frames.key(cases),contexts=len(cases)),capture)
    if capture:
        iirc_register.issue(base)


def finish(root,capture):
    result={}
    decisions={}
    for design in PLANS:
        b=root/f"private/nq/{design}"
        stats=read(b/"checks/iirc-draw.json")
        members=mapping.examples(b,"propose")
        proposals=mapping.receive(b,"propose")
        kept=mapping.kept(b)
        cases,pair,record=iirc_register.receive(b,capture)
        table=outcomes(proposals,kept,pair)
        require(sum(v["strict"] for v in table.values())==sum(
                s["Q_agree_occurrence"] for s in record["strata"].values()),"location drift")
        result[design]=dict(record,flow=read(b/"checks/iirc-map-flow.json"),draw=stats)
        decisions[design]=table
        print(design,record["strata"],record["conditional_screen_count_interval"])
    result["replication"]=compare(decisions["first"],decisions["replicate"],members,stats["strata"])
    audited(root/"checks/nq-results.json",result,capture)


if __name__=="__main__":
    root=Path(os.environ["P516_SUPPLY"])
    mode=sys.argv[1]
    if mode=="draw":
        sample_sources(root,True)
    elif mode in {"review","register"}:
        design=sys.argv[2]
        require(design in PLANS,"unknown plan")
        base=root/f"private/nq/{design}"
        if mode=="review":
            r=mapping.receive(base,"propose",True)
            print(design,"proposed",sum("skip" not in v for v in r.values()))
            mapping.issue(base,"review")
        else:
            r=mapping.receive(base,"review",True)
            print(design,Counter(v["vote"] for v in r.values()))
            register(base,True)
    elif mode in {"receive","verify","reconstruct"}:
        sample_sources(root,False,mode=="reconstruct")
        for design in PLANS:
            register(root/f"private/nq/{design}",False)
        finish(root,mode=="receive")
    else:
        raise ValueError("unknown command")
