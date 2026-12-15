"""Post-test diagnostics on the two locked renderings. No selection, training or threshold search."""
from collections import Counter,defaultdict
from statistics import fmean
from pathlib import Path
import math
import os
import sys
import features
import frames
from score_run import material, cards, GATE
from collect import read,audited
from public_sample import require,sha


def classes(groups):
    return dict(classes=len(groups),observations=sum(sum(c) for c in groups.values()),
                mixed=sum(min(c)>0 for c in groups.values()),
                irreducible=sum(min(c) for c in groups.values()),
                mixed_rows=sum(sum(c) for c in groups.values() if min(c)>0))


def contribution(model,x):
    return {name:(x[name]-mean)/std*b for name,mean,std,b in zip(
            model["columns"],model["mean"],model["scale"],model["coefficients"],strict=True)}


def identities(vecs,j,bits):
    here=vecs[j]
    prior=None if j==GATE[j] else vecs[GATE[j]]
    bit=None if prior is None else bits[GATE[j]]
    return {"local":here,"extra_bit":(here,bit),"both":(here,prior)}


def audit(root,capture=False):
    summary=read(root/"checks/sports-test.json")
    f=root/"private/probe/fitted.json"
    require("sha256:"+sha(f.read_bytes())==summary["model"],"model drift")
    model=read(f)["model"]
    locked=read(root/"private/sports/probs.json")
    require(frames.key(locked)==summary["predictions"],"score drift")
    global_groups=defaultdict(lambda:defaultdict(lambda:[0,0]))
    within=Counter()
    contribs=defaultdict(list)
    check=0.0
    for k,i,style,(c,slots,raw) in cards.cases(material(root)):
        ps=locked[k][style]
        jobs=cards.examine(c,slots,i)
        bits=[p>=.5 for p in ps]
        values=[]
        truth=[]
        for j,(name,a,b,flag) in enumerate(jobs):
            v=features.vector(c,1,b,[a]) if b else features.vector(c,0,a,[])
            scores=contribution(model,v)
            logit=math.fsum(scores.values())+model["bias"]
            actual=1/(1+math.exp(-logit)) if logit>=0 else math.exp(logit)/(1+math.exp(logit))
            check=max(check,abs(actual-ps[j]))
            if not j:
                if not style:
                    earlier=scores
                    location=list(features.anchor_features(a["pins"],a["refs"]))
                else:
                    diff={n:scores[n]-earlier[n] for n in scores}
                    for n,value in diff.items():
                        contribs[n].append(value)
                    contribs["__location"].append(math.fsum(diff[n] for n in location))
                    contribs["__rest"].append(math.fsum(t for n,t in diff.items() if n not in location))
                    contribs["__base"].append(model["bias"]+math.fsum(earlier.values()))
                    contribs["__flipped"].append(logit)
                    contribs["__delta"].append(math.fsum(diff.values()))
            truth.append(flag)
            values.append(tuple(v[t] for t in model["columns"]))
        localgroups=defaultdict(lambda:defaultdict(lambda:[0,0]))
        for j,y in enumerate(truth):
            for mode,ident in identities(values,j,bits).items():
                global_groups[mode][ident][int(y)]+=1
                localgroups[mode][ident][int(y)]+=1
        for mode,sub in localgroups.items():
            counts=classes(sub)
            within[f"{mode}_errors"]+=counts["irreducible"]
            within[f"{mode}_units"]+=int(counts["mixed"]>0)
    require(check<=1e-14 and len(contribs["__base"])==len(locked),"coefficient audit")
    out=dict(probability_error=check,classes={n:classes(g) for n,g in global_groups.items()},
             within_player_style=within,location=location,
             paired_logit_difference={name:dict(mean=fmean(v),lo=min(v),hi=max(v)) for name,v in contribs.items()})
    audited(root/"checks/sports-account.json",out,capture)
    return out


if __name__=="__main__":
    out=audit(Path(os.environ["P516_SUPPLY"]),sys.argv[1:]==["capture"])
    print(out["classes"],out["within_player_style"])
    print(sorted(((k,round(v["mean"],4)) for k,v in out["paired_logit_difference"].items()),
                 key=lambda z:-abs(z[1]))[:14])
