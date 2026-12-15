"""Independent, data-free-of-text verification. Uses no other research code."""
from collections import Counter
from fractions import Fraction
import json
import sys


def check(ok, msg):
    if not ok:
        raise ValueError(msg)


def sweep(atoms, views):
    """One bit per active candidate, with all ties quantified universally."""
    last = None
    labels = {}
    masks = []
    for i,(lo,hi,group) in enumerate(atoms):
        a,b = Fraction(lo),Fraction(hi)
        check(group and len(set(group))==len(group) and
              (last is None or last==a) and (a<b if i%2 else a==b), "bad cells")
        last=b
        masks.append(sum(labels.setdefault(k,1<<len(labels)) for k in group))
    check(len(atoms)%2 and set(views)<=set(labels) and len(labels)<=16, "unexpected size")
    constrained = {}
    for name in ["unconstrained","mechanical","free_disputes","exact","semantic","guarded"]:
        high = low = 0
        for k,v in views.items():
            if name=="unconstrained":
                continue
            if name=="mechanical":
                y=False if v["forced"] else None
            elif name=="free_disputes":
                y=v["guarded"] if v["forced"] or not v["disputed"] else None
            else:
                y=v[name]
            if y is True:
                high |= labels[k]
            if y is False:
                low |= labels[k]
        constrained[name]=(high,low)
    valid=Counter()
    hit=Counter()
    best=None
    for bits in range(1<<len(labels)):
        state = 0
        for mask in masks:
            if (state!=1 and bits & mask==mask) or (state==1 and not bits & mask):
                state+=1
                if state==3:
                    break
        for name,(need,avoid) in constrained.items():
            if bits & need == need and not bits & avoid:
                valid[name]+=1
                if state==3:
                    hit[name]+=1
                    if name=="mechanical":
                        high,low=constrained["guarded"]
                        delta=(high & ~bits | low & bits).bit_count()
                        best=delta if best is None else min(delta,best)
    return dict(assignments=valid["unconstrained"],returns=hit["unconstrained"],distance=best,
                statuses={k:dict(possible=hit[k]>0,unavoidable=hit[k]==valid[k],
                                 allowed=valid[k],events=hit[k]) for k in constrained})


def regrade(ledger):
    # Encode possible bits as 1 for {0}, 2 for {1} and 3 for {0,1}.
    guarded, semantic = [], []
    for i,step in enumerate(ledger):
        v, reg = step["votes"], step["levels"]
        if step["status"]!="valid":
            selected = plain = 1
        else:
            check(len(v)==len(reg)==2 and set(reg)<=set("ROWU") and set(v)<=set("VLFXU"),
                  "incomplete opinions")
            plain = 2 if v=="VV" else 3 if "U" in v or "V" in v else 1
            selected = 3 if (plain==2 and "U" in reg) or (plain==1 and reg=="RR") else plain
        for arr,bit in ((guarded,selected),(semantic,plain)):
            for j in step["dependencies"]:
                check(1<=j<=i,"bad predecessor")
                parents = arr[j-1]
                bit = ((bit | parents)&1) | (bit & parents & 2)
            arr.append(bit)
    return tuple("".join("!01?"[x] for x in row) for row in (guarded,semantic))


def verdict(bits):
    return False if "0" in bits else None if "?" in bits else True


def verify(batch):
    totals = Counter()
    groups = {k:Counter() for k in ("Q","C")}
    details = []
    check(len({(r["id"],r["r"]) for r in batch})==len(batch), "duplicate path")
    for path in batch:
        pid, h, r = path["id"], path["h"], path["r"]
        check(r in (h,h+2) and set(path["observed"])==set(path["views"]), "candidate identity")
        group = groups[pid[0]]
        for k,item in path["observed"].items():
            val=path["views"][k]
            guarded, semantic = regrade(item["steps"])
            check((guarded,semantic)==(item["guards"],item["semantic"]), "step mismatch")
            check(len(item["exact"])==len(item["steps"])==h, "denominator mismatch")
            check(verdict(guarded) is val["guarded"] and verdict(semantic) is val["semantic"]
                  and verdict(item["exact"]) is val["exact"], "row mismatch")
            check(val["forced"]==any(x["status"]!="valid" for x in item["steps"]), "forced")
            group["reads"]+=1
            group["steps"]+=h
            for col,bits in (("guarded",guarded),("semantic",semantic),("exact",item["exact"])):
                group[col+"-yes"]+=bits.count("1")
                group[col+"-unknown"]+=bits.count("?")
                group[col+"-whole"]+=int(verdict(bits) is True)
                group[col+"-undecided"]+=int(verdict(bits) is None)
            for x in item["steps"]:
                group["votes-"+x["votes"]]+=1
        check(Fraction(path["atoms"][0][0])==Fraction(1,2) and
              Fraction(path["atoms"][-1][1])==2, "path endpoints")
        result=sweep(path["atoms"],path["views"])
        for channel,record in result["statuses"].items():
            stated=path["certificate"][channel]
            for name in ("possible","unavoidable"):
                check(stated[name]==record[name],"event mismatch")
                totals[channel+"-"+name]+=int(record[name])
        witness=path["certificate"]["distance"]
        if witness is None:
            check(result["distance"] is None, "missing edit witness")
        else:
            check(result["distance"]==witness["cost"]==len(witness["change"]), "edit distance")
            i,j,k=witness["triple"]
            check(0<=i<j<k<len(path["atoms"]), "edit triplet")
            a,b,c=[set(path["atoms"][x][2]) for x in [i,j,k]]
            check(not (a|c)&b, "contradictory signs")
            edits=set()
            for name,v in path["views"].items():
                if name in (a|c):
                    check(not v["forced"],"immutable failure")
                if v["guarded"] is not None and name in a|b|c and v["guarded"]!=(name not in b):
                    edits.add(name)
            check(edits==set(witness["change"]), "edit set")
        totals["assignments"]+=result["assignments"]
        totals["paths"]+=1
        details.append(dict(id=pid,r=r,**result))
    return dict(totals=dict(totals),groups={k:dict(v) for k,v in groups.items()},details=details)


if __name__=="__main__":
    with open(sys.argv[1],encoding="utf-8") as f:
        print(json.dumps(verify(json.load(f)),indent=2,sort_keys=True))
