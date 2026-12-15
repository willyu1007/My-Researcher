"""Binding and chain confusions. Seal all decision inputs before any factual votes."""
from pathlib import Path
from collections import Counter
from random import Random
import os
import sys

import frames
import probe
import singletons
import swap_rules
import swap_registry
import swap_read
from swap_frame import decks
from swap_rules import decisions,controls,METHODS,MUTATIONS
from collect import read,audited,decide
from public_sample import require,sha,stamp
from measures import agreement,verify_locations
from evaluate import confusion

ROLES={"sa":{"coast":51615724,"dawn":51615725},"sb":{"coast":51615735,"dawn":51615736}}


def choose(keys):
    seq=sorted(keys)
    Random(51615734).shuffle(seq)
    return {k:tuple(MUTATIONS)[i%len(MUTATIONS)] for i,k in enumerate(seq)}


def prefix(values):
    return [values[0],decide.conjunction(values)]


def by_votes(pred,a,b):
    require(len(a)==len(b)==2,"incomplete votes")
    raw,veto,pairs=[],[],[]
    for j,(s,lv) in enumerate(zip(pred["status"],pred["levels"],strict=True)):
        v=a[j]+b[j]
        if s=="claim":
            d=decide.judgment(lv,v)
            raw.append(d["semantic"])
            veto.append(d["guarded"])
        else:
            require(v==lv=="--","unexpected binding")
            raw.append(False)
            veto.append(False)
        pairs.append(v)
    return dict(pred,binding=raw,votes=pairs,prefix=prefix(raw),guarded=prefix(veto))


def interval(t):
    items=list(t)
    return [items.count(True),len(items)-items.count(False)]


def measures(rows):
    tagged=[(r,j) for r in rows for j in range(2) if r["status"][j]=="claim"]
    pairs=[r["votes"][j] for r,j in tagged]
    def tests(cases,name):
        return {m:confusion((r["choice"][m][j],r[name][j]) for r,j in cases) for m in METHODS}
    return dict(requests=len(rows),positions=2*len(rows),tagged=len(tagged),votes=Counter(pairs),
                missing=Counter(x for r in rows for x in r["status"] if x!="claim"),
                agreement=agreement((s=="V",t=="V",1) for s,t in pairs),
                positive=interval(r["binding"][j] for r,j in tagged),
                steps=interval(x for r in rows for x in r["prefix"]),
                whole=interval(r["prefix"][-1] for r in rows),
                guarded_steps=interval(x for r in rows for x in r["guarded"]),
                guarded_whole=interval(r["guarded"][-1] for r in rows),
                raw=tests(tagged,"binding"),prefix=tests(tagged,"prefix"),
                first=tests([(r,0) for r,j in tagged if j==0],"binding"),
                last=tests([(r,1) for r,j in tagged if j==1],"binding"),
                full={m:confusion((all(r["choice"][m]),r["prefix"][-1]) for r in rows) for m in METHODS})


def intended(options):
    def success(pred,name):
        return all(all(pred[t]["choice"][name][i]==(s=="V") for i,s in enumerate(target))
                   for t,target in MUTATIONS.items())
    def report(which):
        items=[(row[t],i,s=="V") for row in options.values() for t in which
               for i,s in enumerate(MUTATIONS[t])]
        return dict(positions=len(items),tagged=sum(r["status"][j]=="claim" for r,j,_ in items),
                    full={m:confusion((r["choice"][m][j],label) for r,j,label in items) for m in METHODS},
                    tagged_only={m:confusion((r["choice"][m][j],label) for r,j,label in items
                       if r["status"][j]=="claim") for m in METHODS})
    return dict(joint={m:sum(success(pred,m) for pred in options.values()) for m in METHODS},
                by_kind={k:report([k]) for k in MUTATIONS},all=report(MUTATIONS),questions=len(options))


def report(outcomes,tag,assign,source,idx):
    def group(filter_fn):
        return measures([r for k,r in outcomes.items() if filter_fn(k)])
    metrics=dict(all=group(lambda k:True),
                 by_topic={t:group(lambda k:idx[k.split(".")[0]]["category"]==t)
                           for t in sorted({x["category"] for x in idx.values()})},
                 by_flag={field:group(lambda k:source[k][field]) for field in ("C","Q","matched")})
    if tag=="sb":
        hits=Counter()
        for k,r in outcomes.items():
            for j,s in enumerate(MUTATIONS[assign[k]]):
                key=("Y" if s=="V" else "N")
                hits[key+"|"+("absent" if r["status"][j]!="claim" else
                     {True:"Y",False:"N",None:"?"}[r["binding"][j]])]+=1
        metrics.update(agreement_intent=hits,distribution=Counter(assign.values()),
                       by_kind={t:group(lambda k:assign[k]==t) for t in MUTATIONS})
    return metrics


def plan(root,issue=False):
    cases,sel,families,tables,records,_=swap_registry.process(root)
    ids,steps,spans,stats=swap_read.extract(root)
    require(ids==cases,"changed sample")
    pairs=swap_read.point_all(root,cases,steps,spans,"check")
    for t in ROLES:
        require(stats["ended"]<=read(root/f"checks/issue-point-{t}.json")["ready"],"pointer too early")
    fitted=root/"private/probe/fitted.json"
    h=read(root/"checks/ef-offline.json")
    require(h["disconnected"] is True and h["model_digest"]=="sha256:"+sha(fitted.read_bytes()),"invalid probe")
    model=read(fitted)["model"]
    def all_slots(tag):
        _,answers,roles=pairs[tag]
        out={}
        for k in cases:
            missing=[{"type":x["type"]} for x in roles.get(k,spans[k])]
            require(k in answers or all(d["type"] not in ("tagged","span") for d in missing),"lost claims")
            out[k]=answers.get(k,missing)
        return out
    cpu=all_slots("sa")
    options=controls(families,all_slots("sb"))
    assign=choose(cases)
    predictions={"sa":{},"sb":{}}
    def compute(k,slots):
        c=cases[k]
        verify_locations(c,dict(steps=slots))
        scores={s:probe.predict(model,x) for s,x in probe.natural({k:c},{k:slots})}
        return decisions(c,slots,[r[k] for r in tables],[scores.get(f"{k}/{i}") for i in range(2)])
    for k in cases:
        predictions["sa"][k]=compute(k,cpu[k])
        predictions["sb"][k]={t:compute(k,slots) for t,slots in options[k].items()}
    base=root/"private/swaps"
    path=root/"checks/predictions-swaps.json"
    audited(base/"decisions.json",predictions,issue)
    header=dict(forecasts=frames.key(predictions),submissions=frames.key(cpu,options),
                code={p.name:sha(p.read_bytes()) for p in [Path(__file__),Path(swap_rules.__file__),
                      Path(probe.__file__),Path(decide.__file__),Path(probe.features.__file__),
                      Path(probe.probe_model.__file__),root/"protocol/swap-judgments.md"]},
                model=h["model_digest"],control=frames.key(assign),
                time=stamp() if issue else read(path)["time"])
    require(all(entry["sealed"]<=header["time"] for t in ROLES
                for entry in read(root/f"checks/point-{t}-receipt.json").values()),"late attribution")
    audited(path,header,issue)
    selected={"sa":cpu,"sb":{k:options[k][assign[k]] for k in cases}}
    return cases,pairs,selected,assign,predictions,records["requests"],header["time"]


def action(root,mode):
    require(mode in ("freeze","issue","receive","check"),"unknown stage")
    cases,pairs,selected,assign,predictions,source,when=plan(root,mode=="freeze")
    if mode=="freeze":
        print("sealed",len(cases),"CPU and",len(cases)*len(MUTATIONS),"controlled decisions")
        return
    totals={}
    for t,roles in ROLES.items():
        values={k:v for k,v in selected[t].items() if any(s["type"]=="claim" for s in v)}
        visible={k:(pairs[t][0][k] if t=="sa" else cases[k]) for k in values}
        name="bind-"+t
        if mode=="issue":
            singletons.issue_check(root,visible,values,roles,name,packager=decks)
            continue
        capture=mode=="receive"
        require(when<=read(root/f"checks/issue-{name}.json")["ready"],"premature issue")
        votes=singletons.collect_check(root,visible,values,roles,name,capture,packager=decks)
        rows={}
        for k,entry in predictions[t].items():
            pred=entry if t=="sa" else entry[assign[k]]
            rows[k]=by_votes(pred,*(v[k]["votes"] if k in values else "--" for v in votes))
        audited(root/f"private/swaps/results-{t}.json",rows,capture)
        metrics=report(rows,t,assign,source,read(root/"private/swaps/index.json"))
        if t=="sb":
            metrics["construction"]=intended(predictions[t])
        audited(root/f"checks/results-{t}.json",metrics,capture)
        totals[t]=metrics["all"]
        print(t,{k:v for k,v in totals[t].items() if k not in ("raw","prefix","first","last","full")})
    return totals


if __name__=="__main__":
    action(Path(os.environ["P516_SUPPLY"]),sys.argv[1])
