"""Secondary explanations of fixed counts. No draws, adjudication, label substitution or scoring."""
from collections import Counter,defaultdict
from pathlib import Path
import json
import os
import sys

import evidence_check as ec

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import layout
import directions as dr


def exposure(frame,chosen):
    """Count direct subquestion reuse, then diagnose original source sharing on remainder."""
    ec.check(chosen and chosen<=frame.keys(),"foreign question in exposure list")
    subs=set().union(*(set(frame[k]["steps"]) for k in chosen))
    materials=set().union(*(set(frame[k]["source"]) for k in chosen))
    def report(layer):
        out=dict(frame=0,seen=0,direct_step=0,unused_steps=0,no_old_or_new_material=0,
                 prior_source=0,new_source=0,both_sources=0)
        for k,r in frame.items():
            if layer is not None and layer!=r["s"]:continue
            out["frame"]+=1
            if k in chosen:out["seen"]+=1
            elif subs.intersection(r["steps"]):out["direct_step"]+=1
            else:
                out["unused_steps"]+=1
                new=bool(materials.intersection(r["source"]))
                old=r["prior"]
                out[["no_old_or_new_material","prior_source","new_source","both_sources"][old+2*new]]+=1
        return out
    return {k:report(i) for i,k in [(0,"cue"),(1,"other"),(None,"all")]}


def frame_summary(root,private=False):
    plan=ec.read(root/"private/plan.json")
    public=layout.candidates()[1]
    ec.check(layout.token(public)==ec.read(root/"protocol/before.json")["frame"])
    chosen={v["internal_key"] for v in plan["rows"].values()}
    ec.check(len(chosen)==56)
    if private:
        return dict(already_seen_in_this_round=sorted(chosen),
                    also_avoid_direct_step_tokens=sorted({layout.token("sub",x) for k in chosen for x in public[k]["steps"]}),
                    original_frame_digest=layout.token(public))
    return exposure(public,chosen)


def contrast(bundle,options):
    """Nearest complete option. Prioritize the target value, then number and names of changed roles."""
    src=bundle["pins"]
    def against(b):
        p=b["pins"]
        roles=[s for s in ("subject","relation","scope") if sorted(src[s])!=sorted(p[s])]
        if src["value"]!=p["value"]:
            roles.append("value")
            index=2 if ec.norm(src["value"][-1])==ec.norm(p["value"][-1]) else 3
        else:index=1 if roles else 0
        return index,len(roles),"+".join(roles) or "none"
    i,_,names=min(map(against,options))
    return ("exact","same_position","same_literal_other_position","different_literal")[i],names


def group_keys(records):
    result=dict(contexts=len(records),comparable=0,same=0,different=0,unavailable=0,valid_drafts=0,distinct_within_context=0)
    for values in records.values():
        ec.check(len(values)==2)
        ok=[k for k in values if k is not None]
        result["valid_drafts"]+=len(ok)
        result["distinct_within_context"]+=len(set(ok))
        if len(ok)==2:
            result["comparable"]+=1
            result["same" if len(set(ok))==1 else "different"]+=1
        else:result["unavailable"]+=1
    return result

def source_slices(meta,records):
    answer={}
    for name,chosen in [
        ("all",list(meta)),("no_prior_source",[k for k,r in meta.items() if not r["prior_text"]]),
        ("shares_prior_source",[k for k,r in meta.items() if r["prior_text"]]),
        ("drop_largest_source_component",[k for k,r in meta.items() if not r["largest_source"]]),
        ("cue",[k for k,r in meta.items() if r["stratum"]==0]),
        ("other",[k for k,r in meta.items() if r["stratum"]==1])]:
        pairs=defaultdict(list)
        for k in chosen:pairs[meta[k]["pair"]].append(k)
        ec.check(all(len(p)==2 for p in pairs.values()))
        out=answer[name]=dict(pairs=len(pairs))
        for role,rows in records.items():
            q={k for k in chosen if rows[k]["tier"]=="qualified"}
            c={k for k in chosen if rows[k]["tier"] in dr.COMPLETE}
            out[role]=dict(Q=len(q),C=len(c),Q_pairs=len({meta[k]["pair"] for k in q}),
                           C_pairs=len({meta[k]["pair"] for k in c}))
    return answer


def describe(rows,records,cases,slack):
    keys=defaultdict(list)
    costs=Counter()
    attributes=Counter()
    disagreements=Counter()
    changes=Counter()
    same_ref=defaultdict(list)
    for row in rows:
        k,z=row["id"],row["direction"]
        c=cases[k]
        draft=dr.draft(c,dr.sheet(records[z][k])["ref"])
        against="f" if row["phase"]=="common" else ("b" if z=="a" else "a")
        ref=records[against][k]
        limits=dr.caps(c,int(slack))
        try:
            key=dr.readout_key(c,draft,**limits)
        except ValueError:
            key=None
        keys[k].append(key)
        cost=row["structural_cost"]
        u=cost["distinct_paragraphs"]-cost["pinned_paragraphs"]
        ec.check(u>=0)
        costs["selected_minus_pinned "+str(u)]+=1
        costs["budget_minus_selected "+str(cost["budget"]-cost["distinct_paragraphs"])]+=1
        costs["changed_split"]+=row["changed_split"]
        costs["changed_broad"]+=row["changed_broad"]
        costs["keys_valid"]+=key is not None
        for mode in ("split","broad"):
            ec.check(row["same_key_"+mode]==(True if key is not None else None))
        base=row["baseline"]
        same_ref[k].append(base["binding_new"]["groups"])
        for i,(claim,step,v) in enumerate(zip(draft["claims"],ref["steps"],row["verdict"],strict=True)):
            category,names=contrast(claim,step["accepted"])
            flag=base["binding_new"]["groups"][i]
            result="pass" if dr.passed(flag) else "reject"
            attributes[f"{v} {result} {category}"]+=1
            if result=="reject":
                disagreements[f"{v} {names}"]+=1
            for rule in ec.RULES:
                def value(mode):
                    g=row[mode][rule]
                    return "-" if g is None else ("1" if dr.passed(g["groups"][i]) else "0")
                changes[rule+" "+v+" "+"".join(map(value,("baseline","split","broad")))]+=1
    paired=group_keys(keys)
    # Same A/B keys have the same reference only in the common-reference comparison.
    if rows and rows[0]["phase"]=="common":
        paired["same_key_fixed_reference_equal"]=sum(
            a is not None and a==b and same_ref[k][0]==same_ref[k][1] for k,(a,b) in keys.items())
    return dict(keys=paired,costs=costs,binding_value=attributes,
                rejected_by_nearest_roles=disagreements,patterns_baseline_split_broad=changes)


def report(root):
    cases,meta,rec=ec.recover(root,("initial","independent","review"))
    rec["f"]={k:r["record"] for k,r in rec["f"].items()}
    data=ec.read(root/"private/directions.json")
    output=dict(slices=source_slices(meta,rec),comparisons={})
    for slack,rows in data["directions"].items():
        out=output["comparisons"][slack]={}
        for phase in ("pre","common"):
            focus=[r for r in rows if r["phase"]==phase]
            out[phase]={label:describe([r for r in focus if label=="all" or r["level"]==label],rec,cases,slack)
                        for label in ["all",*sorted({r["level"] for r in focus})]}
    return output


if __name__=="__main__":
    root=Path(os.environ["P516_AGENT_STUDY"])
    op=sys.argv[1]
    if op in ("frame","used"):data=frame_summary(root,op=="used")
    elif op=="diagnostic":data=report(root)
    else:raise ValueError("expected frame, used, or diagnostic")
    print(json.dumps(data,indent=2,sort_keys=True))
