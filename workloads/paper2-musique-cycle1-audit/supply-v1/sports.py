"""Attainable controlled slates with a verified maximum per player and position."""
from collections import Counter,defaultdict,deque
from hashlib import file_digest
from pathlib import Path
import csv
import os
import sys
import re

import frames
from collect import audited
from public_sample import require

PINS={"Batting":"a4083e2d4bacf411c352686fd7c0696eaa4bc8719b718db5e9c45ac90fd95b35",
      "Fielding":"202fbf252db61fc9cc579a220b28a34dd1a1cf39e3555bed7bbf925f70cccaee"}
POS={"P","C","1B","2B","3B","SS","OF","LF","CF","RF"}


def load(base,table):
    path=base/(table+".csv")
    with path.open("rb") as stream:
        require(file_digest(stream,"sha256").hexdigest()==PINS[table],"archive drift")
    fields=["rownames","playerID","yearID","stint","teamID","lgID"]+(
            ["AB"] if table=="Batting" else ["POS","PO"])
    with path.open(encoding="utf-8",newline="") as f:
        seen=set()
        for row in csv.DictReader(f):
            item={k:row[k] for k in fields}
            key=int(item["rownames"])
            require(key not in seen and item["playerID"] and item["yearID"].isdigit(),"bad record")
            seen.add(key)
            yield item


def entries(batting,fielding):
    flow=Counter()
    B,F=defaultdict(list),defaultdict(list)
    for r in batting:
        flow["batting"]+=1
        B[r["playerID"],int(r["yearID"])].append(r)
    for r in fielding:
        flow["fielding"]+=1
        F[r["playerID"],int(r["yearID"]),r["POS"]].append(r)
    flow["batting_years"]=len(B)
    flow["batting_player_ids"]=len({k[0] for k in B})
    flow["fielding_position_years"]=len(F)
    flow["batting_multiple_rows"]=sum(len(x)!=1 for x in B.values())
    out=[]
    for (player,year,pos),candidates in sorted(F.items()):
        base=B.get((player,year),[])
        if not 1950<=year<=2020 or pos not in POS:
            reason="out_of_frame"
        elif len(candidates)!=1:
            reason="many_fields"
        elif len(base)!=1:
            reason="many_bats" if base else "no_bats"
        else:
            b,f=base[0],candidates[0]
            if b["lgID"] not in ("AL","NL") or b["stint"]!="1" or not b["teamID"]:
                reason="league_or_stint"
            elif any(b[k]!=f[k] for k in ("teamID","lgID","stint")):
                reason="bad_join"
            elif not re.fullmatch("[0-9]+",b["AB"]) or not re.fullmatch("[0-9]+",f["PO"]):
                reason="missing_numeric"
            elif int(b["AB"])<=0:
                reason="no_at_bats"
            else:
                out.append(dict(player=player,position=pos,year=year,team=b["teamID"],
                                ab=int(b["AB"]),po=int(f["PO"]),b=int(b["rownames"]),f=int(f["rownames"])))
                reason="matched"
        flow["filter_"+reason]+=1
    require(sum(v for k,v in flow.items() if k.startswith("filter_"))==len(F),"unaccounted")
    return out,flow


def certify(rows,matched,cover):
    require(len(matched)==len(cover) and
            len({t["ab"] for t in matched})==len({t["po"] for t in matched})==len(matched) and
            all(x in rows for x in matched),"bad matching")
    vertices=set(cover)
    require(len(vertices)==len(cover) and all(("l",e["ab"]) in vertices or
            ("r",e["po"]) in vertices for e in rows),"dual gap")
    return True


def matching(rows):
    links=defaultdict(list)
    for r in sorted(rows,key=lambda x:(x["year"],x["b"],x["f"])):
        links[r["ab"]].append(r)
    right={}
    def extend(v,seen):
        for r in links[v]:
            b=r["po"]
            if b in seen:
                continue
            seen.add(b)
            if b not in right or extend(right[b]["ab"],seen):
                right[b]=r
                return True
        return False
    for a in sorted(links):
        extend(a,set())
    pair=sorted(right.values(),key=lambda r:r["year"])
    L=set(links)-{r["ab"] for r in pair}
    work=deque(sorted(L))
    R=set()
    while work:
        a=work.popleft()
        for r in links[a]:
            b=r["po"]
            if b in R:
                continue
            R.add(b)
            t=right[b]["ab"]
            if t not in L:
                L.add(t)
                work.append(t)
    cover=[("l",a) for a in sorted(set(links)-L)]+[("r",b) for b in sorted(R)]
    certify(rows,pair,cover)
    return pair,cover


def select(rows):
    blocks=defaultdict(list)
    for r in rows:
        blocks[r["player"],r["position"]].append(r)
    candidate={}
    trace=[]
    for (player,position),g in sorted(blocks.items()):
        pair,cover=matching(g)
        trace.append((player,position,len(g),len(pair),cover))
        if len(candidate.get(player,[]))<len(pair):
            candidate[player]=pair
    selected={k:v[:10] for k,v in candidate.items() if len(v)>=2}
    lengths=Counter(str(len(v)) for v in candidate.values())
    info=dict(blocks=len(blocks),players=len(candidate),lengths=lengths,
              usable=len(selected),triads=sum(len(v)>=3 for v in selected.values()),
              at_least_five=sum(len(v)>=5 for v in selected.values()),
              contexts=sum(len(v) for v in selected.values()),size_counts=Counter(str(len(v)) for v in selected.values()),
              positions=Counter(v[0]["position"] for v in selected.values()),proof_digest=frames.key(trace))
    require(len({r["b"] for v in selected.values() for r in v})==len({r["f"] for v in selected.values()
            for r in v})==info["contexts"],"reuse")
    return selected,info


def inventory(root,capture=False):
    base=root/"private/sports"
    groups,flow=entries(load(base,"Batting"),load(base,"Fielding"))
    selected,info=select(groups)
    audited(base/"matches.json",selected,capture)
    stats=dict(ingress=flow,sizes=info,inputs=PINS,link_digest=frames.key(selected))
    audited(root/"checks/sports-inventory.json",stats,capture)
    return selected,stats


if __name__=="__main__":
    print(inventory(Path(os.environ["P516_SUPPLY"]),sys.argv[1:]==["inventory"])[1])
