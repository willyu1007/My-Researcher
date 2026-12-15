"""Paired KQA Pro diagnostic. All policies and phrasing frozen upstream."""
from collections import Counter, defaultdict
from fractions import Fraction as F
from math import log2, fsum
from pathlib import Path
import os, sys

import card_rank, card_packets, kopl_pairs, star, frames
from collect import audited, read
from measures import agreement
from public_sample import require, sha


def mark(cards,q,data,ids):
    if type(data)==str:
        return dict(status=data,fields=None,U=False,Q=False)
    a,b,c,d,e,f,g=data
    fields=[ids[a],b,ids[c],d,ids[e] if e else None,f,g]
    expected=[q["first"],kopl_pairs.subject(cards[q["first"]]),q["last"],
              cards[q["last"]]["qualifier_value"],q["other"],cards[q["other"]]["qualifier_value"]]
    u=fields[:4]==expected[:4]
    hard=u and fields[:6]==expected and bool(g.strip())
    status="Q" if hard else "U" if u else "off"
    return dict(status=status,fields=fields,U=u,Q=hard,
                matched=[v==z for v,z in zip(fields[:6],expected,strict=True)],
                literal=bool(g and card_rank.condition(g,cards[q["last"]]["value"])))


def score(q,order,t):
    seen=set(order[:t])
    a=q["first"] in seen
    b=q["last"] in seen
    c=q["other"] in seen
    wrong=any(i!=q["first"] and i%3==0 for i in seen)
    return dict(first=a,whole=a and b,target=b,target_no_first=b and not a,rival=c,
                wrong_first=wrong,wrong_instead=wrong and not a,rival_only=c and not b,
                both_leaves=b and c,only_target=b and not c,first_rival=a and c and not b)


def entropy(seq):
    n=len(seq)
    return fsum((k/n)*log2(n/k) for k in Counter(seq).values())


def bounds(early,late,groups):
    u,v=F(early,8*groups),F(late,8*groups)
    p=star.frontier(2,u,v)
    return dict(early=float(u),late=float(v),rate=p["bits"],branch=p["kind"])


def quartet(rows,method):
    users=sorted(rows,key=lambda t:(t["q"]["first"],t["q"]["swap"]))
    require([(r["q"]["first"],r["q"]["last"]) for r in users]==[(0,1),(0,2),(3,4),(3,5)],"incomplete panel")
    orders=[tuple(r["orders"][method]) for r in users]
    sets=[[tuple(sorted(o[:k])) for o in orders] for k in (2,4)]
    z=[(r["q"],o) for r,o in zip(users,orders,strict=True)]
    counts=[[score(q,o,k) for q,o in z] for k in (2,4)]
    g,h=[sum(v["first"]+v["whole"] for v in s) for s in counts]
    bits=dict(order=entropy(orders),set2=entropy(sets[0]),set4=entropy(sets[1]),
              joint=entropy(list(zip(*sets,strict=True))))
    primary=counts[0]
    early_rate=bounds(g,0,1)["rate"]
    late_rate=bounds(0,h,1)["rate"]
    b=bounds(g,h,1)
    require(early_rate<=bits["set2"]+1e-10 and late_rate<=bits["set4"]+1e-10 and
            b["rate"]<=bits["joint"]+1e-10<=bits["order"]+1e-10,"inconsistent information")
    return dict(early=g,late=h,min=b["rate"],early_min=early_rate,late_min=late_rate,
                bits=bits,branch=b["branch"],
                routed=all(v["whole"] for v in primary),all_starts=all(v["first"] for v in primary),
                all_last=all(v["whole"] for v in counts[1]),
                all_ordered=all(tuple(o[:2])==(q["first"],q["last"]) for q,o in z),
                value_switches=sum(primary[j]["whole"] and primary[j+1]["whole"] for j in (0,2)),
                direction_switches=sum(primary[j]["whole"] and primary[j+2]["whole"] for j in (0,1)),
                paired_start=sum(primary[j]["first"] and primary[j+1]["first"] for j in (0,2)),
                paired_start_unique=sum(all(primary[j+d]["first"] and not primary[j+d]["wrong_first"]
                                     for d in (0,1)) for j in (0,2)),
                cross_start=sum(all(primary[j+d]["first"] and not primary[j+d]["wrong_first"]
                                     for d in (0,2)) for j in (0,1)))


def marks(rows):
    offers=[r["votes"] for r in rows]
    val=dict(n=len(rows),cross=Counter(a["status"]+"/"+b["status"] for a,b in offers))
    for key in ("U","Q"):
        labels=[(a[key],b[key],1) for a,b in offers]
        val[key]=dict(both=sum(a and b for a,b,_ in labels),either=sum(a or b for a,b,_ in labels),
                      **agreement(labels))
    common=[(a,b) for a,b in offers if a["fields"] and b["fields"]]
    qualified=[(a,b) for a,b in common if a["Q"] and b["Q"]]
    val.update(both_mapped=len(common),
               same_field=[sum(a["fields"][i]==b["fields"][i] for a,b in common) for i in range(7)],
               present_and_equal=[sum(a["fields"][i]==b["fields"][i] and a["fields"][i] not in ("",None)
                                      for a,b in common) for i in range(7)],
               one_mapping=sum(bool(a["fields"])!=bool(b["fields"]) for a,b in offers),
               match_first_six=[sum(a["matched"][i] and b["matched"][i] for a,b in common) for i in range(6)],
               same_cue_Q=sum(a["fields"][-1]==b["fields"][-1] for a,b in qualified),
               nested_cue_Q=sum(a["fields"][-1] in b["fields"][-1] or b["fields"][-1] in a["fields"][-1]
                                for a,b in qualified),
               both_literal_Q=sum(a["literal"] and b["literal"] for a,b in qualified),
               either_literal_Q=sum(a["literal"] or b["literal"] for a,b in qualified))
    for j,label in enumerate("gh"):
        sub=[ab[j] for ab in offers if ab[j]["fields"]]
        val[label]=dict(n=len(sub),match=[sum(a["matched"][i] for a in sub) for i in range(6)],
                        rival=sum(bool(a["fields"][6]) for a in sub))
    return val


def shortcut(rows,name):
    data=[(r["short"][name],r["q"]["first" if name=="start" else "last"]) for r in rows]
    return dict(matches=Counter(str(x["n"]) for x,t in data),tied_pick=sum(x["pick"]==t for x,t in data),
                unique_right=sum(x["n"]==1 and x["pick"]==t for x,t in data),
                unique_wrong=sum(x["n"]==1 and x["pick"]!=t for x,t in data),
                zero_hit_right=sum(x["n"]==0 and x["pick"]==t for x,t in data))


def ranks(rows):
    if not rows:
        return dict(n=0)
    out=dict(n=len(rows),short={k:shortcut(rows,k) for k in rows[0]["short"]})
    for k in (2,4):
        data={}
        detail={}
        for method in rows[0]["orders"]:
            vals=[score(r["q"],r["orders"][method],k) for r in rows]
            stats={v:sum(z[v] for z in vals) for v in vals[0]}
            stats["prefix"]=(stats["first"]+stats["whole"])/2
            data[method]=stats
            detail[method]=vals
        out[str(k)]=data
        for method,other in (("by_value","link"),("interleave","link"),("by_value","interleave")):
            shifts=Counter()
            for a,b in zip(detail[method],detail[other],strict=True):
                shifts["gain"+str((a["first"]+a["whole"])-(b["first"]+b["whole"]))]+=1
                shifts["whole"+str(a["whole"]-b["whole"])]+=1
            out[f"{method}_{other}_{k}"]=shifts
    return out


def cohort(rows):
    strict=[r for r in rows if all(v["Q"] for v in r["votes"])]
    return dict(labels=marks(rows),attempted=ranks(rows),confirmed=ranks(strict))


def panels(groups):
    m=len(groups)
    out=dict(n=m)
    if not groups:
        return out
    for method in groups[0][0]["orders"]:
        take=[quartet(g,method) for g in groups]
        def total(k):
            return sum(v[k] for v in take)
        res=bounds(total("early"),total("late"),m)
        res.update(avg_min=total("min")/m,avg_early_min=total("early_min")/m,avg_late_min=total("late_min")/m,
                   branches=Counter(v["branch"] for v in take),
                   spectrum=Counter(f'{v["early"]}/{v["late"]}' for v in take),
                   exact_joint=sum(abs(v["min"]-v["bits"]["joint"])<1e-10 for v in take),
                   bits={k:fsum(v["bits"][k] for v in take)/m for k in take[0]["bits"]})
        for k in ("routed","all_starts","all_last","all_ordered","value_switches","direction_switches",
                  "paired_start","paired_start_unique","cross_start"):
            res[k]=total(k)
        require(res["rate"]<=res["avg_min"]+1e-10,"conditioning")
        out[method]=res
    return out


def summarize(scenes,predictions,answers,codes):
    reverse=defaultdict(dict)
    for name,book in codes.items():
        for ref,d in zip(book,answers[name],strict=True):
            require(name[0] not in reverse[ref["key"]],"duplicate")
            reverse[ref["key"]][name[0]]=ref,d
    strata=defaultdict(list)
    groups=[]
    clean=[]
    rows=[]
    paired=Counter()
    for scene in scenes:
        cards=scene["cards"]
        each=[]
        for q in scene["items"]:
            k=q["key"]
            people=scene["people"][q["first"]//3]
            require(people["id"]==q["id"] and q["first"]%3==0 and q["last"]//3==q["first"]//3,
                    "triplet encoding")
            role=reverse[k]
            require(set(role)==set("gh") and all(a["group"]==scene["group"] for a,b in role.values()),"roles")
            votes=[mark(cards,q,d,r["ids"]) for r,d in [role["g"],role["h"]]]
            r=dict(q=q,votes=votes,**predictions[k])
            each.append(r)
            rows.append(r)
            arm="edited" if q["swap"] else "source"
            for label in ["all",arm,"stage/"+str(scene["stage"]),"length/"+str(len(scene["items"])),
                          "kind/"+str(people["first"]),"dependent/"+str(people["dep"]),
                          "attribute/"+str(people["signature"][0]),"qualifier/"+str(people["signature"][1]),
                          "type/"+str(people["signature"][2])]:
                strata[label].append(r)
                if "/" in label:
                    strata[arm+"/"+label].append(r)
            if scene["complete"]:
                strata["complete"].append(r)
                strata["complete/"+arm].append(r)
        for i in range(len(each)-1):
            if each[i+1]["q"]["swap"]:
                for key in ("U","Q"):
                    bits=[int(all(v[key] for v in e["votes"])) for e in each[i:i+2]]
                    paired[key+str(bits[0])+str(bits[1])]+=1
        if scene["complete"]:
            groups.append(each)
            if all(v["Q"] for r in each for v in r["votes"]):
                clean.append(each)
                strata["clean"].extend(each)
                for r in each:
                    strata["clean/"+("edited" if r["q"]["swap"] else "source")].append(r)
    require(len(rows)==len(reverse)==len(predictions),"unexpected extras")
    return dict(views={k:cohort(v) for k,v in sorted(strata.items())},
                paired=paired,panels=panels(groups),clean=panels(clean),
                agreement_groups={k:Counter(str(sum(all(v[k] for v in r["votes"]) for r in g))
                                      for g in groups) for k in ("U","Q")})


def evaluate(root,capture):
    scenes,predictions=card_rank.freeze(root,False)
    answers,codes=card_packets.perform(root,"check")
    res=summarize(scenes,predictions,answers,codes)
    require(res["panels"]["n"]==181 and res["views"]["all"]["attempted"]["n"]==896 and
            sum(res["paired"].values())==726,"lost pairs")
    res["lineage"]=dict(scenes=frames.key(scenes),answers=frames.key(answers),table=frames.key(codes),
                        predictions=frames.key(predictions),
                        code={Path(p).name:sha(Path(p).read_bytes()) for p in (__file__,star.__file__,
                              card_packets.__file__,card_rank.__file__,kopl_pairs.__file__)})
    audited(root/"checks/card-results.json",res,capture)
    print(len(res["views"]),"views",res["clean"]["n"],"confirmed groups")


if __name__=="__main__":
    require(sys.argv[1:] in (["record"],["check"]),"stage")
    evaluate(Path(os.environ["P516_SUPPLY"]),sys.argv[1]=="record")
