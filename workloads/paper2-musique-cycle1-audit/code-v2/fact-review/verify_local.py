"""Offline replay of the fixed fact audit, no provider, fresh sample or product calls."""
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import shutil

import intake
from intake import read, require, verify_manifest
import handoff
import pairing
import results
import recount_pins
import verify_numeric
import path_costs
import enumerate_costs
import verify_blocks
import bounds
import design_check


def compare(obj, path):
    a = json.dumps(obj, sort_keys=True, allow_nan=False)
    b = json.dumps(read(path), sort_keys=True, allow_nan=False)
    require(a == b, "different record " + path.name)


def regenerate(root):
    cases, meta, _ = intake.sources()
    tasks, raw, _ = pairing.tasks_from_archive()
    full = {k:(k,list(c["pool"])) for k,c in cases.items()}
    with TemporaryDirectory(prefix="p516-forms-") as folder:
        dst = Path(folder)
        (dst/"checks").mkdir()
        (dst/"protocol").mkdir()
        for name, seed in {**intake.KEEPERS, **handoff.EXAMINERS}.items():
            filename = name+".md"
            shutil.copyfile(root/"protocol"/filename, dst/"protocol"/filename)
            if name in intake.KEEPERS:
                issued = intake.packets.issue(dst,name,cases,meta,full,seed)
            else:
                issued = handoff.issue_judges(dst,name,cases,meta,tasks,raw,seed)
            old = read(root/"checks"/f"issued-{name}.json")
            for obj in (issued,old):
                del obj["time"]
            require(issued==old, "packet regeneration mismatch")
    print("All four rounds of anonymized materials match.",flush=True)


def plan(root, summary):
    spec = read(root/"protocol/prospective.json")
    reference = Path(os.environ["P516_AGENT_STUDY"])/"checks"
    remaining = read(reference/"remainder.json")
    frame = remaining["all"]
    old = read(reference/"delivery.json")["planning"]
    comparisons = design_check.assess(spec)
    require([frame[k] for k in ("frame","seen","direct_step")] ==
            [spec[k] for k in ("old_development_pairs","exposed_pairs","shared_step_pairs")]
            and frame["unused_steps"]==comparisons["step_disjoint_pairs"]
            and frame["no_old_or_new_material"]==comparisons["fresh_development_pairs"]
            and [remaining[s]["no_old_or_new_material"] for s in ("cue","other")]==spec["fresh_by_source_strata"]
            and old["prior_distinct_upper"]==spec["inventory_cap"]
            and old["n_worst"]==comparisons["normal_min_units"]
            and old["double_sided_per_contrast"]==comparisons["alpha_per_contrast"],
            "inconsistent frame, cap or precision inputs")
    votes = summary["main"]["QC.both"]["agreement"]
    require(votes["cross"]==spec["prior_claim_votes"] and votes["kappa"]==comparisons["audit_claim_kappa"],
            "unexpected submitted-claim table")
    policy = read(Path(__file__).resolve().parents[2]/"authority/data-policies.json")
    first = policy[0]["draft_content"]["use_constraints"][0]
    require(all(f'{spec[f]:,}' in first for f in ("initially_sealed","dev_audit_rows")),
            "different split policy")
    compare(comparisons,root/"checks/assessment.json")
    compare(bounds.scenarios(),root/"checks/precision.json")


def verify(root):
    for lock in sorted((root/"protocol").glob("*.sha256")):
        verify_manifest(lock)
    if (root/"checksums.sha256").exists():
        verify_manifest(root/"checksums.sha256")
    before, after = (read(root/"checks"/("owner-"+phase+".json")) for phase in ("before","after"))
    require(before.pop("time") < after.pop("time") and before == after and after["matches_old_cp2"],
            "stored project projections differ")
    regenerate(root)
    summary, details, paths = results.compute(root)
    compare(summary,root/"checks/summary.json")
    compare(details,root/"private/grades.json")
    compare(paths,root/"checks/anonymous.json")
    compare(recount_pins.audit(root),root/"checks/locations.json")
    print("Deliveries, timing, original offsets, grades and agreements match.",flush=True)
    compare(verify_numeric.verify(paths),root/"checks/numeric.json")
    compare(path_costs.study(paths),root/"checks/costs.json")
    case, = (p for p in paths if p["id"]=="Q02" and p["r"]==4)
    for keys, events, allowed in (([],93,65536),(["k6"],4,32768),(["k6","k1"],0,16384),
                                  (list(case["views"]),0,4096)):
        views = {k:case["views"][k] for k in keys}
        counts = verify_numeric.sweep(case["atoms"],views)["statuses"]["guarded"]
        require((counts["events"],counts["allowed"])==(events,allowed),"Q02 display")
    plan(root, summary)
    print("Completions, retention costs and planning examples match.",flush=True)
    compare(verify_blocks.run(),root/"checks/blocks.json")
    print("Cover and continuous realization checks match.",flush=True)
    compare(enumerate_costs.run(),root/"checks/exhaustive.json")
    print("Exhaustive small-instance results match.",flush=True)


if __name__=="__main__":
    verify(Path(os.environ["P516_FACT"]))
