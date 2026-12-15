"""Diagnostic deletions. Hold the original random allocations fixed, no replacement draws."""
from collections import Counter
from pathlib import Path
from math import sqrt
import os,sys

import mapping,frames,review_budget as b,iirc_register,retest_metrics
from collect import read,audited
from public_sample import require,sha
from review_budget import empirical,partitions,estimate,precision


def without(rows,removed):
    require(removed<=set(rows),"unknown removal")
    return {k:v for k,v in rows.items() if k not in removed}


def subset_report(first,second,committed,removed):
    require(set(first)==set(second) and committed==b.registry(first),"changed samples")
    first,second=without(first,removed),without(second,removed)
    h0={s:{j:{k:[v for v in take if v not in removed] for k,take in h.items()
         if k in partitions(first,s)} for j,h in by.items()} for s,by in committed.items()}
    return conditional(first,second,h0)


# Retain the exact survey summaries even when the frozen panels are projected to a subset.
def conditional(first,second,committed):
    y,z=({k:r["prefix"] for k,r in rows.items()} for rows in (first,second))
    target=empirical(z)
    changed={k for k in y if y[k]!=z[k]}
    result={}
    for method,plan in committed.items():
        g=partitions(first,method)
        out={}
        for key,h in plan.items():
            mask=set().union(*h.values())
            sub={k:z[k] for k in mask}
            quantities=estimate(y,sub,g,h)
            stats={}
            for t,truth in target.items():
                pts=[]
                for j,actual in enumerate(truth):
                    item=quantities[t][j]
                    val={k:float(v) for k,v in item.items()}
                    for rule,point in (("difference","estimate"),("direct","direct")):
                        val[rule+"_sd"]=sqrt(precision(y,z,g,h,t,j,rule))
                        val[rule+"_error"]=float(item[point]-actual)
                    val["covers"]=item["lo"]<=actual<=item["hi"]
                    if len(mask)==len(y):
                        require(all(v==actual for v in item.values()),"failed census")
                    pts.append(val)
                stats[t]=pts
            out[key]=dict(sample={k:len(v) for k,v in h.items()},n=len(mask),extra_reviews=2*len(mask),
                          found=len(mask&changed),missed=len(changed-mask),results=stats)
        result[method]=dict(groups={k:len(v) for k,v in g.items()},budgets=out)
    def ts(rows):
        return {k:list(map(float,v)) for k,v in empirical(rows).items()}
    return dict(N=len(y),changed=len(changed),first=ts(y),target=ts(z),designs=result)


def positions(src,names):
    p=src/"private/iirc/register"
    aliases=read(p/"north.json")
    marks={key:{aliases[r["id"]]["k"] for r in read(p/key/"cases.json")} for key in names}
    require(sum(map(len,marks.values()))==len(set.union(*marks.values()))==8*len(names),"changed packets")
    return marks


def recheck(root,record):
    src=root/"private/retest"
    checks=root/"checks"
    first,second=(read(src/f"{s}-outcomes.json") for s in ("first","second"))
    tables=[read(src/f"private/iirc/register/register-{s}.json") for s in ("north","ocean")]
    draw=mapping.examples(src,"propose")
    plan=read(src/"masks.json")
    strata=read(src/"checks/iirc-draw.json")["strata"]
    real=read(checks/"retest-sources.json")
    masks=read(checks/"retest-masks.json")
    require(frames.key(first)==masks["source"] and frames.key(plan)==masks["commitment"] and
            retest_metrics.repeated(first,second,tables,draw,strata)==read(checks/"retest-metrics.json"),
            "input mismatch")
    issued={k for k,v in first.items() if "claim" in v["status"]}
    a,b=[{k:rows[k] for k in sorted(issued)} for rows in (first,second)]
    require(subset_report(a,b,plan,set())==read(checks/"retest-designs.json"),"design drift")
    marks=positions(src,("n05","n07"))
    out={}
    for name,u in [*marks.items(),("combined",set.union(*marks.values()))]:
        cut=[without(t,u) for t in tables]
        book=iirc_register.assess(draw,strata,*cut)
        # No population interval is attributed to this post-collection deletion.
        book.pop("conditional_screen_count_interval")
        for k,r in book["strata"].items():
            missed=sum(draw[q]["stratum"]==k for q in u)
            r["excluded"]=missed
            r["failed_map"]-=missed
            require(real["strata"][k]["failed_map"]==r["failed_map"],"not mapped")
        losses=sum(strata[draw[k]["stratum"]]["N"]/strata[draw[k]["stratum"]]["n"] for k in u)
        n=sum(x["N"] for x in strata.values())
        metrics=retest_metrics.repeated(without(first,u),without(second,u),cut,draw,strata)
        book["screen_rates"]["C_possible"]=sum(r["C_possible"]*r["N"]/r["n"] for r in book["strata"].values())/n
        book["unresolved_dropped"]={tag:[book["screen_rates"][tag+"_both"],
                   book["screen_rates"][tag+"_possible"]+losses/n] for tag in ("C","Q")}
        out[name]=dict(source=book,metrics=metrics,omitted=len(u),lost_weight=losses,
                         design=subset_report(a,b,plan,u&issued))
        z=metrics["unanimous"]["summary"]["mapped"]
        print(name,book["screen_rates"]["Q_both"],book["agreement"]["Q"]["raw"]["kappa"],
              z["requests"],z["tagged"],z["whole"])
    audited(checks/"retest-exclusions.json",dict(by_packet=out,groups=frames.key({k:sorted(v) for k,v in marks.items()}),
            code=sha(Path(__file__).read_bytes())),record)


if __name__=="__main__":
    require(sys.argv[1:] in (["record"],["check"]),"mode")
    recheck(Path(os.environ["P516_SUPPLY"]),sys.argv[1]=="record")
