"""Account for residual TRAIN cases before a separate study of registered locations."""
from collections import Counter
from pathlib import Path
import os,sys

import public_sample as s
import frames,certify,queries,hotpot,kopl
from reading import SAFETY
from collect import audited,read
from public_sample import require


def exposures(root):
    past=kopl.prior(root)
    ids=set()
    for name in ("hotpot","retest"):
        ids.update(r["i"] for r in read(root/f"private/{name}/private/iirc-draw.json"))
    require(len(ids)==624,"hotpot draws")
    for i,r in enumerate(hotpot.load(root)):
        if i in ids:
            past.update(hotpot.fields(r))
            ids.remove(i)
    require(not ids,"not all texts available")
    for scene in read(root/"private/kopl/scenes.json"):
        for q in scene["items"]:
            past.add(hotpot.compact("question",q["question"]))
    return past


def remaining(pairs,packing,exclude,prior):
    require(exclude<=set(packing) and len(set(packing))==len(packing),"wrong earlier packing")
    stages=Counter()
    selected,strict,groups,tag=[],[],[],[]
    earlier=[]
    used=set()
    titles=set()
    for i in sorted(packing):
        if i in exclude:
            stages["past"]+=1
            continue
        pair=pairs[i]
        passage=[(t,b) for row in pair for t,b in row["pool"]]
        q=pair[0]["question"]
        if (any(SAFETY.search(t) for t in [q,*[z[1] for z in pair[0]["steps"]]]) or
            any(SAFETY.search(t) for v in passage for t in v)):
            stages["withheld"]+=1
            continue
        ids={hotpot.compact("question",q),*(hotpot.compact("body",b) for t,b in passage)}
        if not ids.isdisjoint(prior):
            stages["overlap"]+=1
            continue
        if not ids.isdisjoint(used):
            stages["internal"]+=1
            continue
        used.update(ids)
        selected.append(i)
        groups.append("cue" if s.detect(pair[0]) else "other")
        tag.append(frames.key(pair))
        stages["kept"]+=1
        tset=set().union(*(queries.titles(t) for t,b in passage))
        if not tset.isdisjoint(prior):
            earlier.append(i)
        elif tset.isdisjoint(titles):
            strict.append(i)
            titles.update(tset)
    require(sum(stages.values())==len(packing),"loss")
    result=dict(selected=selected,labels=groups,hashes=tag,overlap_title=earlier,novel_title=strict)
    counts=dict(stages=stages,labels=Counter(groups),overlap_title=len(earlier),novel_title=len(strict),
                without_prior_title=Counter(g for i,g in zip(selected,groups,strict=True) if i not in earlier),
                stricter=Counter(g for i,g in zip(selected,groups,strict=True) if i in strict),
                origin=frames.key(sorted(prior)),hash=frames.key(result))
    return result,counts


def inventory(root,capture=False):
    cert=read(root/"checks/packing-both-0.json")
    pairs=frames.all_pairs(root)
    require(cert["policy"]=="both" and certify.inspect(certify.rebuild(pairs,"both"),cert)==(692,991),
            "unrecognized baseline")
    old,measure=s.draw(pairs,cert["selected"])
    log=read(root/"private/public/draw.json")
    require(len(old)==80 and log["ordered_draw"]==[list(e) for e in old.items()] and
            measure==log["strata"],"previous cases")
    pool,t=remaining(pairs,cert["selected"],set(old),exposures(root))
    base=root/"private/passage"
    if capture:
        base.mkdir(mode=0o700)
    audited(base/"pool.json",pool,capture)
    audited(root/"checks/passage-inventory.json",t,capture)
    print(t)


if __name__=="__main__":
    mode,=sys.argv[1:]
    require(mode in ("record","check"),"mode")
    inventory(Path(os.environ["P516_SUPPLY"]),mode=="record")
