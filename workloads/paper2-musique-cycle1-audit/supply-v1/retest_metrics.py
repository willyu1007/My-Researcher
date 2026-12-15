"""Repeated factual decisions, retaining both within-pair and between-pair uncertainty."""
from collections import Counter
from fractions import Fraction as F
from itertools import combinations

from collect import decide
from public_sample import require
from evaluate import confusion
from measures import agreement,ratio,decision_pair
from swap_scores import prefix,interval
from swap_rules import LOCAL

METHODS=LOCAL+tuple(t+"&" for t in LOCAL)
SYMBOL={True:"Y",False:"N",None:"?"}


def unanimity(a,b):
    return a if a is b else None


def together(a,b):
    require(all(a[k]==b[k] for k in ("status","levels","choice")),"different submissions")
    binding=[unanimity(x,y) for x,y in zip(a["binding"],b["binding"],strict=True)]
    votes=[x+y for x,y in zip(a["votes"],b["votes"],strict=True)]
    veto=[]
    for role,lv,d in zip(a["status"],a["levels"],binding,strict=True):
        if role!="claim":
            veto.append(False)
        else:
            route=min(lv,key=decide.LEVELS.index)
            veto.append(None if (d is True and route=="U") or (d is False and route=="R") else d)
    return dict(a,binding=binding,prefix=prefix(binding),guarded=prefix(veto),votes=votes)


def examine_votes(pairs):
    pairs=list(pairs)
    n=len(pairs)
    name=Counter(pairs)
    return dict(table=name,exact=ratio(sum(x==y for x,y in pairs),n),
                binary=agreement((x=="V",y=="V",1) for x,y in pairs))


def examination(rows):
    tag=[(r,j) for r in rows for j in (0,1) if r["status"][j]=="claim"]
    pairs=[r["votes"][j] for r,j in tag]
    width=len(pairs[0]) if pairs else 2
    require(all(len(t)==width and not set(t)-set("VLXFU") for t in pairs),"bad factual vote")
    def tests(points,name):
        return {m:confusion((r["choice"][m][j],r[name][j]) for r,j in points) for m in METHODS}
    return dict(requests=len(rows),positions=2*len(rows),tagged=len(tag),
                decisions=Counter(pairs),missing=Counter(x for r in rows for x in r["status"] if x!="claim"),
                comparisons={str(i+1)+str(j+1):examine_votes(s[i]+s[j] for s in pairs)
                             for i,j in combinations(range(width),2)},
                positive=interval(r["binding"][j] for r,j in tag),
                steps=interval(x for r in rows for x in r["prefix"]),
                whole=interval(r["prefix"][-1] for r in rows),
                guarded_steps=interval(x for r in rows for x in r["guarded"]),
                guarded_whole=interval(r["guarded"][-1] for r in rows),
                raw=tests(tag,"binding"),prefix=tests(tag,"prefix"),
                first=tests([(r,0) for r,j in tag if j==0],"binding"),
                last=tests([(r,1) for r,j in tag if j==1],"binding"),
                full={m:confusion((all(r["choice"][m]),r["prefix"][-1]) for r in rows) for m in METHODS})


def between(left,right):
    pairs=list(zip(left,right,strict=True))
    tags=[(x["binding"][j],y["binding"][j]) for x,y in pairs for j in (0,1) if x["status"][j]=="claim"]
    def table(v):
        return Counter(SYMBOL[u]+SYMBOL[w] for u,w in v)
    return dict(binding=table(tags),prefix=table((x["prefix"][j],y["prefix"][j]) for x,y in pairs for j in (0,1)),
                whole=table((x["prefix"][1],y["prefix"][1]) for x,y in pairs),
                firm_only=agreement((a,b,1) for a,b in tags if a is not None and b is not None),
                firm_both=sum(a is not None and b is not None for a,b in tags),
                all_equal=sum(a is b for a,b in tags),tagged=len(tags))


def population(rows,weights):
    require(set(rows)<=set(weights),"lost question weights")
    den=dict(attempted=sum(weights.values()),mapped=sum(weights[k] for k in rows),
             submitted=sum(weights[k] for k,v in rows.items() if "claim" in v["status"]))
    def outcome(steps):
        return [sum(weights[k] for k,r in rows.items() for i in steps
                    if r["prefix"][i] is True or hi and r["prefix"][i] is None) for hi in (0,1)]
    a,b=outcome((0,1)),outcome((1,))
    return dict(denominators={k:float(n) for k,n in den.items()},prefix_count=list(map(float,a)),
                whole_count=list(map(float,b)),by_denominator={
                    key:dict(prefix=[ratio(v,2*n) for v in a],whole=[ratio(v,n) for v in b]) for key,n in den.items()})


def repeated(first,second,tables,draw,pop):
    require(set(first)==set(second)==set(tables[0])==set(tables[1])<=set(draw),"incomplete rows")
    weights={k:F(pop[v["stratum"]]["N"],pop[v["stratum"]]["n"]) for k,v in draw.items()}
    unit={k:F(1) for k in draw}
    pooled={k:together(first[k],second[k]) for k in first}
    groups={"mapped":sorted(first),"submitted":sorted(k for k,r in first.items() if "claim" in r["status"])}
    for label in pop:
        groups[label]=sorted(k for k in first if draw[k]["stratum"]==label)
    for label in ("C","Q"):
        for j,tag in enumerate(("both","possible")):
            groups[label+"_"+tag]=sorted(k for k in first if decision_pair(tables[0][k],tables[1][k],label)[j])
    def assess(rows):
        return dict(summary={t:examination([rows[k] for k in keys]) for t,keys in groups.items()},
                    weighted=population(rows,weights),unweighted=population(rows,unit))
    return dict(first=assess(first),second=assess(second),unanimous=assess(pooled),
                transition={t:between([first[k] for k in keys],[second[k] for k in keys])
                            for t,keys in groups.items()})
