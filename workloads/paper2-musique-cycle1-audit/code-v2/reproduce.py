"""Reproduce local development evidence. Safe by default: compare every persisted result.
Use --out NEW_DIRECTORY for a fresh copy. No external service or PI state change.
"""
import argparse,csv,io
from collections import Counter
from statistics import mean
from analysis_q2 import HERE,advisory,load_submissions,preaudit,tag,pack,json,sha256
from sample import prepare
from benchmark_check import locked,diagnostic,planning
from score_audit import controls,cross_test
from sensitivity import witness_sensitivity


def dump_rows(rows):
    buf=io.StringIO(newline="")
    wr=csv.DictWriter(buf,fieldnames=rows[0].keys(),lineterminator="\n")
    wr.writeheader()
    wr.writerows(rows)
    return buf.getvalue()


def pretty(x):
    return json.dumps(x,ensure_ascii=False,indent=2,allow_nan=False)+"\n"


def compute():
    data,key,ann,paired,offsets=load_submissions()
    agreement=preaudit(paired,key)
    if (HERE/"results/pilot-before-review.json").read_text()!=pack(agreement)+"\n":
        raise ValueError("pre-adjudication results differ")
    _,rv=locked()
    _,_,sample=prepare()
    # An already frozen engineering replay first. Read the separate benchmark labels last.
    ctrl=controls(data,key,rv)
    cross=cross_test(data,key,paired)
    stress=witness_sensitivity(data,key,paired)
    calc=planning()
    sanity=diagnostic()
    by_case=[]
    by_step=[]
    for u in sorted(key,key=lambda h:tag(key,h)):
        a,b=paired[u]
        r=rv[u]
        name=tag(key,u)
        by_case.append({"row":name,"anonymous_id":u,"question":data[u]["question"],"groups":len(r["groups"]),
                       "first":a["tier"],"second":b["tier"],"advisory":r["tier"],
                       "source_review":r["source_review"]["why"]})
        for g,h,j,q in zip(a["groups"],b["groups"],r["groups"],data[u]["steps"]):
            by_step.append({"row":name,"step":g["step"],"subquestion":q,
                            "first":g["s"],"second":h["s"],"advisory":j["s"],
                            "contrast_first":int(bool(g["incompatible"])),"contrast_second":int(bool(h["incompatible"])),
                            "contrast_review":int(bool(j["incompatible"])),"first_reason":g["why"],"second_reason":h["why"],
                            "reviewed_witnesses":pack(j["accepted"]),"incompatible":pack(j["incompatible"])})
    total=sum(offsets.values(),Counter())
    report={"version":"P516-Q2.0-local-clarification","status":"advisory_not_accepted_in_PI_or_EF",
            "design_lock":sha256((HERE/"protocol/lock.sha256").read_bytes()).hexdigest(),
            "reader_commitment":sha256((HERE/"private/receipts.sha256").read_bytes()).hexdigest(),
            "review_commitment":sha256((HERE/"protocol/review-lock.sha256").read_bytes()).hexdigest(),
            "sample":sample,"independence":"4 isolated Codex contexts, two per twin half, same underlying model family. No human labels.",
            "submitted_offsets":total,"per_reader_offsets":offsets,
            "per_reader_tiers":{name:Counter(a["tier"] for a in entries.values()) for name,entries in ann.items()},
            "pre_adjudication":agreement,"advisory_tiers":Counter(row["tier"] for row in rv.values()),
            "step_disagreements":sum(x["first"]!=x["second"] for x in by_step),
            "advisory_Q_rows":[x["row"] for x in by_case if x["advisory"]=="qualified"],
            "planning":calc,"scoring_control_counts":{k:v for k,v in ctrl.items() if k!="details"},
            "scoring_control_total":sum(sum(v.values()) for k,v in ctrl.items() if k!="details"),
            "post_lock_cross_stress":{k:v for k,v in cross.items() if k not in ("rows","conflicts")},
            "post_lock_reference_sensitivity":stress,"post_lock_reference_check":sanity,
            "review":"Point thresholds met in related model pilot. Reliability unresolved, effective sample not established, reference-dependent scoring. Do not advance to selector comparisons or sealed evaluation."}
    return {"development-result.json":pretty(report),"reference-replays.json":pretty(ctrl),
            "cross-readers.json":pretty(cross),"case-ledger.csv":dump_rows(by_case),"group-ledger.csv":dump_rows(by_step)}


if __name__=="__main__":
    ap=argparse.ArgumentParser()
    ap.add_argument("--out",type=str)
    args=ap.parse_args()
    results=compute()
    if args.out:
        from pathlib import Path
        folder=Path(args.out)
        folder.mkdir(exist_ok=False)
        for name,body in results.items():
            (folder/name).write_text(body)
    else:
        for name,body in results.items():
            if (HERE/"results"/name).read_bytes()!=body.encode():
                raise SystemExit(f"replay differs for {name}")
    for name,body in results.items():
        print(sha256(body.encode()).hexdigest(),name)

