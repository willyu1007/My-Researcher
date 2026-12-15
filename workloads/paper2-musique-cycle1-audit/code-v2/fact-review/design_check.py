"""Read-only planning examples for a fixed, unapproved specification.

There is deliberately no enrollment, score input or work-order interface here.
The current-state inputs are reconciled with the local audits by verify_local.py.
"""
from fractions import Fraction as F
from pathlib import Path
import json
import sys

from bounds import ALPHA, DELTA, FAMILY, WIDTH, at_risk, profile, required


CONTROLS = ("no_condition", "entity_first", "structure_only", "retrieval_rank")
BUDGETS = ("h", "h+2")


def contrasts():
    return [f"{c}@{r}" for c in CONTROLS for r in BUDGETS]


def draft():
    return dict(
        version="fact-prospective-1", status="development_draft", run=False, new_access=False,
        primary="strict_Q", secondary="complete_without_competitor",
        denominator="all_fixed_steps_then_queries", paired="same_query_both_budgets",
        inspection_limit=20, raw_slots="2h", substantive_claims_per_step=1,
        preregister="source_only_two_sealed_tables", review="all_claims_two_blind_opinions",
        unresolved="paired_range_with_dependency_closure", regrade_existing=False,
        controls=list(CONTROLS), h=list(BUDGETS), alpha=float(ALPHA),
        width=float(WIDTH), delta=float(DELTA), variance=1, best_radius=0,
        kappa=.65, agreement=.8, offset_accuracy=.98,
        undefined_passes=False, pre_review="fresh_validation_absent",
        independent_negative_validation=False, prior_claim_votes={"VV":88},
        inventory_cap=1812, initially_sealed=3636, dev_audit_rows=1198,
        old_development_pairs=261, exposed_pairs=56, shared_step_pairs=35,
        fresh_by_source_strata=[11,19], resource_extension=False, retries=0,
        days_ceiling=7, person_weeks_ceiling=1.5, a100_hour_ceiling=2,
    )


def assess(spec):
    # This command checks this exact proposal. New assumptions need a separate proposal.
    if (json.dumps(spec, sort_keys=True, allow_nan=False) !=
            json.dumps(draft(), sort_keys=True, allow_nan=False)):
        raise ValueError("different specification")
    n = required(spec["variance"], spec["best_radius"])
    remaining = spec["old_development_pairs"]-spec["exposed_pairs"]-spec["shared_step_pairs"]
    fresh = sum(spec["fresh_by_source_strata"])
    return dict(
        version=spec["version"], status="hold", contrasts=contrasts(),
        alpha_per_contrast=float(ALPHA/FAMILY), normal_min_units=n,
        shortfall_even_at_cap=n-spec["inventory_cap"], step_disjoint_pairs=remaining,
        fresh_development_pairs=fresh, fresh_context_cap=2*fresh, audit_claim_kappa=None,
        reasons=["precision_under_original_variance", "strict_yield_unresolved",
                 "no_independent_natural_negative_validation", "score_disputes",
                 "no_fresh_review_or_approved_specification"],
    )


def scenarios(rows, radius=F(0)):
    """Conditional envelope only. None marks full risk, [] needs proof of invariance.

    Inputs are hypothetical equally weighted designs, one graph per query.
    Repeated cluster identifiers allow arbitrary dependence within the cluster.
    """
    if not rows:
        raise ValueError("empty frame")
    seen = set()
    buckets = {c: [] for c in contrasts()}
    for row in rows:
        if set(row) != {"key","cluster","parents","uncertified"}:
            raise ValueError("design fields only")
        key, cluster = row["key"], row["cluster"]
        if (not all(isinstance(x,str) and x.strip() for x in (key,cluster))
                or key in seen):
            raise ValueError("missing identity or duplicate query")
        seen.add(key)
        links, masks = row["parents"], row["uncertified"]
        if (not isinstance(links,list) or not 1<=len(links)<=4
                or not all(isinstance(p,list) for p in links)
                or not isinstance(masks,dict) or set(masks)!=set(buckets)):
            raise ValueError("graph and all eight masks required")
        for comparison, roots in masks.items():
            if roots is None:
                roots = list(range(1,len(links)+1))
            if not isinstance(roots,list):
                raise ValueError("need list or full risk")
            buckets[comparison].append((cluster, at_risk(links,roots)))
    result = {}
    for comparison, entries in buckets.items():
        item = profile(entries, radius)
        result[comparison] = dict(item,
            normal_compatible=item["delta_possible"] and item["normal"]<=float(WIDTH),
            bounded_compatible=item["delta_possible"] and item["hoeffding"]<=float(WIDTH))
    return result


if __name__=="__main__":
    spec = json.loads(Path(sys.argv[1]).read_bytes())
    print(json.dumps(assess(spec), indent=2, sort_keys=True))
