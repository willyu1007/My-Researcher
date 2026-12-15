"""Recreate main descriptive quantities from aggregate-only inputs, using the standard library."""
from fractions import Fraction
from pathlib import Path
import sys
import json
import evidence_check as ec

STRATA={"cue":(103,24),"other":(158,32)}


def exchange(counts,den):
    out={x:counts.get(x,0) for x in ("old_only","new_only","neither","both","unavailable")}
    ec.check(set(counts)<=out.keys() and all(type(n)==int and n>=0 for n in out.values()) and sum(out.values())==den)
    return dict(out,available=den-out["unavailable"],old=out["both"]+out["old_only"],new=out["both"]+out["new_only"])


def agreement(groups):
    ec.check(groups.keys()==STRATA.keys())
    raw=[x+y for x,y in zip(*groups.values(),strict=True)]
    weights=[sum(groups[g][i]*Fraction(*pair) for g,pair in STRATA.items()) for i in range(4)]
    return dict(cells=raw,**ec.scores(raw),weighted_kappa=ec.scores(weights)["kappa"])


def yield_bounds(groups):
    ec.check(groups.keys()==STRATA.keys())
    for g,(_,n) in STRATA.items():
        ec.check(0<=groups[g]["least"]<=groups[g]["most"]<=n)
    limits=("least","most")
    totals=[sum(groups[g][x] for g in STRATA) for x in limits]
    estimate=[float(sum(groups[g][x]*Fraction(*pair) for g,pair in STRATA.items())) for x in limits]
    interval,upper=ec.frame(*totals)
    return dict(sample=totals,expansion=estimate,interval=interval,upper=upper)


def extract(h):
    a=ec.read(h/"pre.json")["agreement"]["statistics"]
    b=ec.read(h/"post.json")
    return dict(agreement={k:{g:v["strata"][g]["cells"] for g in STRATA} for k,v in a.items()},
                yield_by_stage={z:v["strata"] for z,v in b["yield_by_reader"].items()}|
                               {"ambiguous":b["final_include_ambiguous_as_unknown"]["strata"]},
                exchange={f"{cost}.{phase}.{level}.{mode}":[table["groups"],table["paired"]]
                          for cost,layers in b["comparisons"].items() for phase,groups in layers.items()
                          for level,t in groups.items() for mode,table in t["both"].items()})


def compute(d):
    return dict(agreement={k:agreement(x) for k,x in d["agreement"].items()},
                yield_by_stage={z:yield_bounds(x) for z,x in d["yield_by_stage"].items()},
                exchange={k:exchange(t,n) for k,(n,t) in d["exchange"].items()})


if __name__=="__main__":
    path=Path(sys.argv[1])
    data=extract(path) if path.is_dir() else compute(ec.read(path))
    print(json.dumps(data,sort_keys=True,indent=2))
