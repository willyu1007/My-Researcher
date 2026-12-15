"""Independent HotpotQA measurement replication. No scoring until readers are sealed."""
from collections import Counter
from fractions import Fraction
from pathlib import Path
from random import Random
import os,sys

import frames
import hotpot
import hotset
import mapping
import iirc_register
from measures import hypergeom
from collect import audited,read
from public_sample import require

FRAME="35e49fb6eb15cd7aebdcc7b81312553d1db1d779396125736270dbc9de7971c5"
NAMES=("specific","cue","other")


def draw(stream,inv,quota=(240,60,60)):
    levels=dict(zip(inv["selected"],inv["stratum"],strict=True))
    pins=dict(zip(inv["selected"],inv["inputs"],strict=True))
    require(set(levels.values())==set(NAMES) and len(pins)==len(inv["selected"]),"selection corrupted")
    sample={}; pop={}
    for j,(level,n) in enumerate(zip(NAMES,quota,strict=True)):
        seed=51616101+j
        ids=sorted(i for i,v in levels.items() if v==level)
        N=len(ids)
        sample.update({i:level for i in Random(seed).sample(ids,n)})
        pop[level]=dict(N=N,n=n,pi=n/N,seed=seed)
    asks={}
    for i,t in enumerate(stream):
        if i in sample:
            require(frames.key(t["question"],t["pool"])==pins[i],"drifting text")
            asks[i]=dict(i=i,question=t["question"],stratum=sample[i],title="")
    require(set(asks)==set(sample),"lost question")
    return [asks[i] for i in sample],pop


def bands(strata):
    require(set(strata)==set(NAMES),"wrong number of strata")
    result={}
    for tag in ("Q","C","screened"):
        pair=[]
        for j,suffix in enumerate(("_both","_possible")):
            key=tag if tag=="screened" else tag+suffix
            pair.append(sum(hypergeom(s["N"],s["n"],s.get(key,0),Fraction(1,120))[j]
                            for s in strata.values()))
        result[tag]=pair
    return result


def stage(root,b,capture):
    inv=read(b/"frame.json")
    require(frames.key(inv)==FRAME,"invalid frame")
    sample,pop=draw(hotpot.load(root),inv)
    require(tuple(pop[k]["N"] for k in NAMES)==(4431,1119,6487),"wrong allocation")
    if capture:
        for name in ("private","checks","protocol"):
            (b/name).mkdir(mode=0o700)
    hotset.rubrics(root,b,capture)
    audited(b/"private/iirc-draw.json",sample,capture)
    audited(b/"checks/iirc-draw.json",dict(strata=pop,sample=frames.key(sample),index=FRAME,
                                         instrument="HotpotQA replicate"),capture)
    if capture:
        mapping.issue(b,"propose")


def launch(root,b,capture):
    approved=mapping.kept(b,capture)
    selected=hotset.release(hotpot.load(root),approved)
    audited(b/"private/iirc/canonical.json",selected,capture)
    audited(b/"checks/iirc-pool.json",dict(pool=frames.key(selected),instrument="HotpotQA replicate",
                                           contexts=len(selected)),capture)
    if capture:
        iirc_register.issue(b)


def finish(root,b,capture):
    _,_,sealed=iirc_register.receive(b,capture)
    info=dict(sealed)
    # Retire the inherited two-stratum helper field in the common receipt.
    info.pop("conditional_screen_count_interval")
    info.update(bands=bands(info["strata"]),tail="1/120 within endpoint",
                sample=read(b/"checks/iirc-draw.json"),flow=read(b/"checks/iirc-map-flow.json"))
    audited(root/"checks/retest-sources.json",info,capture)
    print(info["strata"],info["bands"])


if __name__=="__main__":
    root=Path(os.environ["P516_SUPPLY"])
    b=root/"private/retest"
    mode=sys.argv[1]
    if mode=="draw":
        stage(root,b,True)
    elif mode=="review":
        got=mapping.receive(b,"propose",True)
        print("proposed",sum("skip" not in v for v in got.values()))
        mapping.issue(b,"review")
    elif mode=="register":
        print(Counter(t["vote"] for t in mapping.receive(b,"review",True).values()))
        launch(root,b,True)
    elif mode in ("receive","verify"):
        stage(root,b,False)
        launch(root,b,False)
        finish(root,b,mode=="receive")
    else:
        raise SystemExit("invalid stage")
