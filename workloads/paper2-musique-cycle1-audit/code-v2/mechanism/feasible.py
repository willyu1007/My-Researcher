"""Prospective precision conditions, bounded audit counts and distinct sampling targets."""
from math import ceil, sqrt
from pathlib import Path
from statistics import NormalDist
import json
import os

M=4*2
FAMILY=.05
WIDTH=.05
DELTA=.05
Z=NormalDist().inv_cdf(1-FAMILY/(2*M))


def envelope(cap,variance):
    if type(cap) is not int or cap<1 or not 0<=variance<=1:
        raise ValueError("invalid prospective cap or variance")
    need=ceil((Z/WIDTH)**2*variance)
    return dict(need=need,rate=need/cap,variance_limit=cap*(WIDTH/Z)**2,
                best_half=Z*sqrt(variance/cap),exceeds_cap=need>cap)

def guard(cap,exposure):
    """If all differences vanish outside a certified set of mass <= exposure,
    |E[D]| <= E[|D|] <= exposure and Var(D) <= E[D^2] <= exposure for |D| <= 1.
    Failure means this sufficient variance bound cannot certify precision.
    """
    return dict(precision_excluded=envelope(cap,exposure)["exceeds_cap"],
                delta_excluded=exposure<DELTA)


def finite_only(population,variance):
    """Different target: SRS without replacement from the entire fixed eligible pool.

    Variance is defined with divisor N. No transport to a future-case estimand.
    """
    envelope(population,variance)
    a=(Z/WIDTH)**2*variance
    return max(1,ceil(population*a/(population-1+a))) if a else 1

def frames(distinct,r):
    a=r["no_old_or_new_material"]
    b=r["frame"]-r["seen"]-r["direct_step"]
    if not (0<a<=b==r["unused_steps"]<=r["frame"]):
        raise ValueError("cohort overlap")
    return {k:dict(cap=n,v1=envelope(n,1),v05=envelope(n,.5),
                    finite_target_only=finite_only(n,1),at_delta_exposure=guard(n,DELTA))
            for k,n in (("inventory",distinct),("development_before",r["frame"]),
                        ("step_fresh",b),("source_fresh",a))}


def record(old):
    load=lambda p:json.loads(p.read_bytes())
    previous=load(old.parent/"qualification-v2/results/development-result.json")["planning"]
    confirmed=load(old/"checks/delivery.json")["planning"]
    plan=load(old.parent/"feasibility-design/checks/planning.json")["family"]
    r=load(old/"checks/remainder.json")["all"]
    final=load(old/"checks/post.json")
    cap=confirmed["prior_distinct_upper"]
    if not (cap==previous["cluster_ceiling_from_manifest"] and
            previous["z"]==Z==confirmed["z"] and M==previous["family"]==plan["budgets"]*plan["comparisons"]
            and FAMILY==previous["alpha"]==plan["alpha"] and
            WIDTH==previous["halfwidth"]==plan["half_width"] and DELTA==previous["delta"]):
        raise ValueError("historical design mismatch")
    scenarios=frames(cap,r)
    for col,k in (("v1","n_worst"),("v05","n_sensitivity")):
        if scenarios["inventory"][col]["need"]!=previous[k] or previous[k]!=confirmed[k]:
            raise ValueError("inconsistent precision")
    return dict(family=M,z=Z,alpha=FAMILY,half_width=WIDTH,minimum_delta=DELTA,scenarios=scenarios,
                strict=final["yield_by_reader"]["f"],
                ambiguity_sensitivity=final["final_include_ambiguous_as_unknown"],
                minimum_units_for_exposure_bound=envelope(cap,DELTA)["need"],
                provider_runs=0,independence_assumed_for_planning_only=True)


if __name__=="__main__":
    print(json.dumps(record(Path(os.environ["P516_AGENT_STUDY"])),sort_keys=True,indent=2))
