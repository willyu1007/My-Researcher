"""Role and excerpt comparison at fixed budgets. Reuse original offline graders."""
from collections import Counter,defaultdict
from copy import deepcopy
from layout import require, STRATA
from grading import compare, references, readout_key, binding_score
from panel import draft,passed,RULES,COMPLETE
import reader

def sheet(r):
    ref=None
    if r["tier"] in COMPLETE:
        groups=[dict(step=i,**{t:[dict(refs=o["refs"],pins=o["pins"]) for o in row[t]]
                                for t in ("accepted","incompatible")}) for i,row in enumerate(r["steps"],1)]
        ref=dict(id=r["id"],groups=groups)
    return dict(id=r["id"],tier=r["tier"],ref=ref)

def offsets(c,r):
    require(c["id"]==r["id"] and len(r["steps"])==len(c["steps"]),"record mismatch")
    count=dict(steps=0,steps_ok=0,quotes=0,quotes_ok=0,pins=0,pins_ok=0)
    for s in r["steps"]:
        quotes=s["other_refs"][:]
        pins=[]
        for g in s["accepted"]+s["incompatible"]:
            quotes.extend(g["refs"])
            p=g["pins"]
            pins.extend([*p["subject"],*p["relation"],*p["scope"],p["value"]])
        ok=True
        for name,items in [("quotes",quotes),("pins",pins)]:
            for h,f,i,j,x in items:
                raw=c["pool"][h][f]
                match=0<=i<j<=len(raw) and raw[i:j]==x
                count[name]+=1
                count[name+"_ok"]+=match
                ok=ok and match
        if s["s"]=="S":
            count["steps"]+=1
            count["steps_ok"]+=bool(ok and s["accepted"] and pins and quotes)
        require(ok,"bad submitted offsets")
    if r["tier"] in COMPLETE:
        references(c,sheet(r)["ref"])
    return count

def caps(c,slack):
    require(type(slack)==int and slack in (0,2),"budget")
    h=len(c["steps"])
    return dict(inspections=20,passages=h+slack,slots=2*h)

def grade(c,ref,submit,slack):
    ans=compare(c,ref,submit,**caps(c,slack))
    bundles=[item for step in ref["groups"] for t in ("accepted","incompatible") for item in step[t]]
    for g in list(submit["claims"])+bundles:
        if "pins" not in g:
            continue
        p,f,i,j,_=g["pins"]["value"]
        if not any(a==p and b==f and u<=i and j<=v for a,b,u,v,_ in g["refs"]):
            ans["excerpt_original"]=None
            ans["reason"]=ans["reason"] or "selected_occurrence_split"
    return ans

def transformed(c,original,style):
    d=deepcopy(original)
    for g in d["claims"]:
        p0,f0,a0,b0,_=g["pins"]["value"]
        subject=g["pins"]["subject"][0]
        out=[]
        for p,f,a,b,x in g["refs"]:
            raw=c["pool"][p][f]
            if style=="broad":
                out.append([p,f,0,len(raw),raw])
            elif style=="split":
                cuts=[j for j in range(a+1,b)
                      if not (p==p0 and f==f0 and a0<j<b0)
                      and raw[a:j].strip() and raw[j:b].strip()]
                if cuts:
                    def key(j):
                        in_pin=(p==subject[0] and f==subject[1] and subject[2]<j<subject[3])
                        return (not in_pin,abs(2*j-(a+b)),j)
                    j=min(cuts,key=key)
                    out.extend([[p,f,a,j,raw[a:j]],[p,f,j,b,raw[j:b]]])
                else:
                    out.append([p,f,a,b,x])
            else:
                raise ValueError("unknown display")
        g["refs"]=out
    return d

def slim(result):
    record={"reason":result["reason"]}
    for rule in RULES:
        v=result[rule]
        record[rule]=None if v is None else dict(groups=v["groups"],all=v["fidelity"]==1,
                          invalid_query=v["invalid_query"],score=v["fidelity"])
    return record

def entry(c,src,ref,verdict,slack):
    d=draft(c,src)
    v=dict(baseline=d,split=transformed(c,d,"split"),broad=transformed(c,d,"broad"))
    result={m:slim(grade(c,ref,sub,slack)) for m,sub in v.items()}
    keys={}
    for mode,x in v.items():
        try:
            keys[mode]=readout_key(c,x,**caps(c,slack))
        except ValueError:
            keys[mode]=None
    for mode in ("split","broad"):
        require(result["baseline"]["binding_new"]==result[mode]["binding_new"],"changed typed grade")
        require(keys["baseline"]==keys[mode],"changed readout identity")
        result["same_key_"+mode]=True if keys[mode] is not None else None
        result["changed_"+mode]=d!=v[mode]
    require(result["baseline"]["extent"]==result["split"]["extent"],"coverage changed by a partition")
    used={s[0] for g in d["claims"] for q in [g["pins"]] for s in
          [*q["subject"],*q["relation"],*q["scope"],q["value"]]}
    return dict(result,id=c["id"],verdict=verdict,structural_cost=dict(
        inspected=len(d["inspected"]),distinct_paragraphs=len(d["selected"]),pinned_paragraphs=len(used),
        claims=len(d["claims"]),budget=caps(c,slack)["passages"]))

def tabulate(rows,mode="baseline"):
    n=len(rows)
    stat={}
    count=sum(len(r["verdict"]) for r in rows)
    common=[r for r in rows if all(r[mode][q] is not None for q in RULES)]
    for rule in RULES:
        seen=[(r[mode][rule],r["verdict"]) for r in rows if r[mode][rule] is not None]
        pairs=[(g,v) for x,vs in seen for g,v in zip(x["groups"],vs,strict=True)]
        ok=sum(passed(g) for g,v in pairs)
        stat[rule]=dict(rows=len(seen),groups=len(pairs),passed=ok,all_pass=sum(x["all"] for x,_ in seen),
             macro=sum(x["score"] for x,_ in seen)/len(seen) if seen else None,
             invalid_query=sum(x["invalid_query"] for x,_ in seen),
             flags=Counter(t for g,v in pairs for t in g),
             semantic=Counter(v+("_passed" if passed(g) else "_rejected") for g,v in pairs),
             all_four_pass=sum(passed(g) for r in common for g in r[mode][rule]["groups"]))
    crossed=Counter()
    for r in rows:
        old=r[mode]["excerpt_original"]
        if old is None:
            crossed["unavailable"]+=len(r["verdict"])
            continue
        for a,b in zip(old["groups"],r[mode]["binding_new"]["groups"],strict=True):
            crossed[(("both" if passed(b) else "old_only") if passed(a) else
                    ("new_only" if passed(b) else "neither"))]+=1
    require(sum(crossed.values())==count,"uncounted projection")
    return dict(rows=n,groups=count,modes=stat,paired=crossed,
                reasons=Counter(r[mode]["reason"] for r in rows if r[mode]["reason"]),
                all_four_rows=len(common),all_four_groups=sum(len(r["verdict"]) for r in common))
