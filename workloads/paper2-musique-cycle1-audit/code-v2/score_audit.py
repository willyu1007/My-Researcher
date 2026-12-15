"""Reference stress tests on locked records. Cross scoring is diagnostic only, no gate added."""
from collections import Counter
from statistics import mean
from analysis_q2 import replay, tag, score, assertions, as_submission, norm


def controls(data,key,reviewed):
    totals={tier:Counter() for tier in ("qualified","supported_only")}
    details={}
    for u,label in reviewed.items():
        if not label["complete"]:
            continue
        r=replay(data[u],label)
        n=len(data[u]["steps"])
        count=totals[label["tier"]]
        for name,val in r.items():
            expected=(1 if name in {"reference","duplicate","alternative"} else
                      0 if name in {"empty","abstain"} else (n-1)/n)
            series=val if isinstance(val,list) else [val]
            if not all(abs(v-expected)<1e-10 for v in series):
                raise ValueError(f"failed {name} on {u}")
            count[name]+=len(series)
        details[tag(key,u)]=r
    return dict(totals,details=details)


def cross_test(data,key,paired):
    rows=[]
    conflicts=[]
    accepted=groups=0
    for u,(a,b) in paired.items():
        if not (a["complete"] and b["complete"]):
            continue
        for reader,label,source in ((a,b,"first_to_second"),(b,a,"second_to_first")):
            claims=assertions(reader)
            out=score(data[u],label,as_submission(data[u],claims))
            for i,status in enumerate(out["groups"]):
                groups+=1
                if status==["accepted"]:
                    accepted+=1
                    continue
                expected=label["groups"][i]["accepted"]
                same=norm(claims[i]["value"]) in {norm(x["value"]) for x in expected}
                conflicts.append({"row":tag(key,u),"step":i+1,"direction":source,"value":claims[i]["value"],
                                  "other_value":expected[0]["value"],"same_value":same,"status":status,
                                  "cited":[r[:4] for r in claims[i]["refs"]],"required":[r[:4] for r in expected[0]["refs"]]})
            rows.append({"row":tag(key,u),"direction":source,"fidelity":out["fidelity"],
                         "both_Q":a["qualified"] and b["qualified"]})
    return {"scope":"Post-lock stress test of literal alternatives and citation containment on the 8 jointly complete contexts. No indicator of answer quality, no new decision threshold.",
            "groups":groups,"accepted":accepted,"same_value_different_evidence":sum(c["same_value"] for c in conflicts),
            "differing_values":sum(not c["same_value"] for c in conflicts),
            "full_query_passes":sum(x["fidelity"]==1 for x in rows),"directed_query_checks":len(rows),
            "conflicts":conflicts,"rows":rows}

