"""Verify stage chronology, exact contents shown to reviewers and source of verdicts."""
from collections import Counter
from pathlib import Path
from math import ceil, sqrt
from statistics import NormalDist
import json
import os
import evidence_check as ec


def planning():
    cap=1812  # prior inventory of distinct prompts, no sealed-file access
    z=NormalDist().inv_cdf(1-.05/(2*4*2))
    return dict(double_sided_per_contrast=.05/8,z=z,
                n_worst=ceil((z/.05)**2),n_sensitivity=ceil(.5*(z/.05)**2),
                prior_distinct_upper=cap,best_case_worst_half_width=z/sqrt(cap),
                max_variance_at_cap=cap*(.05/z)**2)


def check_display(pair,swap,records,result):
    k=pair["id"]
    ec.check(result["id"]==result["record"]["id"]==k and result["why"].strip())
    ec.check(pair["self"]==records["j"][k])
    order=("b","a") if swap else ("a","b")
    votes={"a":{},"b":{}}
    seq=[]
    for who,z in zip(("A","B"),order,strict=True):
        ec.check(pair[who]==records[z][k])
        for i,s in enumerate(pair[who]["steps"],1):
            for name in ("accepted","incompatible"):
                for j,_ in enumerate(s[name],1):
                    seq.append((z,f"{i}|{name}|{j}"))
    for (z,item),letter in zip(seq,result["verdict"],strict=True):
        ec.check(letter in "VLXFU")
        votes[z][item]=letter
    return votes


def inspect(root):
    h=root/"checks"
    p=root/"private"
    stages=("initial","independent","review")
    c,m,r=ec.recover(root,stages)
    d=ec.read(p/"directions.json")
    previous=ec.read(h/"draw.json")["time"]
    stages_summary={}
    actors={}
    coverage=Counter()
    for stage in stages:
        issue=ec.read(h/f"issued-{stage}.json")
        lock=ec.read(h/f"receipt-{stage}.json")
        t0,t1=issue["time"],lock["time"]
        ec.check(previous<=t0<=t1)
        previous=t1
        records=lock["commits"]
        all_agents=set()
        checks=blocked=0
        for uid,item in records.items():
            receipt=item["receipt"]
            ec.check(t0<=item["first_checked"]<=item["sealed"]<=receipt["time"]<=t1)
            ec.check(receipt["provenance"]=="Codex" and receipt["human_provenance_verified"] is False)
            ec.check(uid not in all_agents and receipt["agent"]=="reader_"+uid)
            all_agents.add(uid)
            checks+=item["attempts"]
            blocked+=item["blocked_checks"]
            folder=p/stage/uid
            if stage!="review":
                ec.check(set(issue["inputs"][uid])=={"reader.py","reader.md","cases.json"})
                continue
            original=p/"independent"/uid
            ec.check(ec.sha(folder/"first.txt")==ec.sha(original/"work.txt"))
            ec.check(ec.sha(folder/"cases.json")==ec.sha(original/"cases.json"))
            for a,b in zip(ec.read(folder/"comparison.json"),ec.read(folder/"cases.json"),strict=True):
                k=a["id"]
                ec.check(k==b["id"])
                votes=check_display(a,m[k]["swap"],r,r["f"][k])
                ec.check(votes==d["rows"][k]["votes"])
                coverage[k]+=1
        actors[stage]=all_agents
        stages_summary[stage]=dict(issued=t0,locked=t1,actors=len(all_agents),
                rows=sum(len(ec.read(p/stage/uid/"cases.json")) for uid in all_agents),
                logged_versions=checks,blocked_versions=blocked)
    ec.check(actors["initial"].isdisjoint(actors["independent"]) and actors["independent"]==actors["review"])
    ec.check(coverage==Counter(c.keys()))
    for items in d["directions"].values():
        for row in items:
            k,z=row["id"],row["direction"]
            votes=d["rows"][k]["votes"][z]
            ec.check([votes[f"{i}|accepted|1"] for i in range(1,len(c[k]["steps"])+1)]==row["verdict"])
    result=Counter()
    for row in d["rows"].values():
        for sheet in row["votes"].values():
            result.update(key.split("|")[1]+" "+v for key,v in sheet.items())
    ec.check(dict(result)==ec.read(h/"post.json")["assessments"])
    return dict(stages=stages_summary,actors=len(set.union(*actors.values())),adjudicated=len(coverage),
                assignments_verified=sum(result.values()),assessments=result,planning=planning())


if __name__=="__main__":
    print(json.dumps(inspect(Path(os.environ["P516_AGENT_STUDY"])),indent=2,sort_keys=True))
