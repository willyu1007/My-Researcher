"""Apply the weighted scans to redacted candidate paths. Cross-check every retained subset."""
from collections import Counter
from itertools import combinations
import json
import sys
from alternation import edits, retain_false, retain_true
from verify_numeric import check


def conflicts(rows,known,hard):
    """Independently derive the hitting constraints on labels by listing all feasible triples."""
    constraints=set()
    for a,b,c in combinations(map(set,rows),3):
        front=a|c
        if front & b:
            continue
        miss=frozenset(x for x,v in known.items() if (not v and x in front) or (v and x in b))
        constraints.add(miss)
    feasible=[]
    keys=sorted(known)
    for n in range(len(keys)+1):
        for chosen in combinations(keys,n):
            if all(not constraint.isdisjoint(chosen) for constraint in constraints):
                feasible.append(list(chosen))
    check(feasible,"the frozen path should be excluded")
    card=len(feasible[0])
    minimum=[s for s in feasible if len(s)==card]
    paid=min(len(set(s)-hard) for s in feasible)
    edits_needed=[set(a) for a in constraints if a.isdisjoint(hard)]
    delta=min(map(len,edits_needed),default=None)
    return minimum,paid,delta,edits_needed,feasible


def record(item):
    rows=[row[2] for row in item["atoms"]]
    known={k:v["guarded"] for k,v in item["views"].items() if v["guarded"] is not None}
    hard={k for k,v in item["views"].items() if v["forced"]}
    check(all(known.get(k) is False for k in hard),"hard means a known negative")
    full=dict.fromkeys(known,1)
    complete=retain_false(rows,known,full)
    reduced=retain_false(rows,known,{x:int(x not in hard) for x in known})
    flips=edits(rows,known,{x:(None if x in hard else 1) for x in known})
    minimum,paid,delta,options,feasible=conflicts(rows,known,hard)
    check(complete is not None and sorted(complete["keys"]) in minimum and
          complete["cost"]==len(minimum[0]), "total witness")
    check(reduced is not None and reduced["cost"]==paid==len(set(reduced["keys"])-hard)
          and sorted(reduced["keys"]) in feasible, "retention witness")
    check(retain_true(rows,known,full) is None,"incompatible certificates")
    report=item["certificate"]["distance"]
    check((flips["cost"] if flips else None)==delta==(report["cost"] if report else None)
          and (not flips or set(flips["keys"]) in options),"edit disagreement")
    return dict(id=item["id"],r=item["r"],all=complete,semantic=reduced,edit=flips,
                mechanical_only=not paid,minimum_sets=minimum,
                minimum_edits=sorted(sorted(u) for u in options if len(u)==delta))


def study(paths):
    table=[record(p) for p in paths]
    keys=sum(len(p["views"]) for p in paths)
    return dict(whole_readouts=keys,per_path_total=sum(p["all"]["cost"] for p in table),
                paid=sum(p["semantic"]["cost"] for p in table),
                total_histogram=dict(Counter(str(p["all"]["cost"]) for p in table)),
                subsets=sum(2**sum(v["guarded"] is not None for v in p["views"].values()) for p in paths),
                paths=table)


if __name__=="__main__":
    with open(sys.argv[1], encoding="utf-8") as f:
        print(json.dumps(study(json.load(f)),indent=2,sort_keys=True))
