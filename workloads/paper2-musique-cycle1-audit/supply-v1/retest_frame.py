"""Unused natural multihop questions. Mechanical opportunity is not qualification."""
from collections import Counter
from pathlib import Path
import os
import re
import sys

import queries
import frames
import hotpot
from hotset import FRAME
from collect import audited,read
from iirc_frame import role
from public_sample import require

SPECIFIC=re.compile(r"\b(?:[12][0-9]{3}|[0-9]+(?:st|nd|rd|th)|first|second|third|fourth|last|"
       r"earliest|latest|before|after|during|between|while|prior|following|previous|former|current|"
       r"at the time|in the year|in the same|season|position|term|role|version|edition|character|portrayed|"
       r"played by|played the|held|served|as the)\b",re.I)
ROLES=re.compile(r"\b(?:first|second|third|last|former|later|played|role|season|term|between|during|"
                 r"appeared|starred|portrayed|positions?|served|successor|predecessor)\b",re.I)


def layer(r):
    q=r["question"]
    a=role(q)
    require(a,"outside question pool")
    if SPECIFIC.search(q):
        for t,b in r["pool"]:
            text=t+" "+b
            if len(set(hotpot.YEAR.findall(text)))>=2 or len(ROLES.findall(text))>=2:
                return "specific"
    return a


def keys(row):
    z=hotpot.fields(row)
    for t,_ in row["pool"]:
        z.update(queries.titles(t))
    return z


def exposures(root):
    prior=queries.prior_resources(root)
    for name in ("first","lower"):
        base=root/f"private/nq/{name}"
        record=read(base/"checks/iirc-draw.json")
        asks=read(base/"private/iirc-draw.json")
        text=read(base/"private/visible.json")
        require(frames.key(asks)==record["sample"] and frames.key(text)==record["pools"],"NQ drift")
        for r in asks:
            prior.add(hotpot.compact("question",r["question"]))
        for d in text.values():
            for z in d.values():
                prior.update(queries.titles(z["title"]))
                prior.add(hotpot.compact("body",z["body"]))
    return prior


def proof(source,index,exclude,prior):
    require(len(index)==len(set(index)) and exclude<=set(index),"broken earlier cohort")
    pending=set(index)-exclude
    tally=Counter(packed_before=len(index),old_study=len(exclude))
    rows=[]; idx=[]; info={}
    for i,r in enumerate(source):
        if i not in pending:
            continue
        pending.remove(i)
        ids=keys(r)
        if not ids.isdisjoint(prior):
            tally["overlap"]+=1
            continue
        props=hotpot.descriptors(r,prior,ids)
        require(props["cue"] and not props["withheld"] and not props["irregular"],"lost input condition")
        tally["kept"]+=1
        rows.append(ids); idx.append(i)
        info[i]=(layer(r),frames.key(r["question"],r["pool"]))
    require(not pending,"missing source")
    lo=hotpot.first_pack(rows)
    hi=hotpot.cover(rows)
    hotpot.check(rows,lo,hi)
    selected=[idx[j] for j in lo]
    proof=dict(selected=selected,stratum=[info[i][0] for i in selected],
               inputs=[info[i][1] for i in selected],upper=hi,kept=idx)
    return proof,dict(stages=tally,packed=len(lo),upper=len(hi),eligible=Counter(w for w,_ in info.values()),
                     strata=Counter(proof["stratum"]),seen=frames.key(sorted(prior)),commitment=frames.key(proof))


def inventory(root,capture):
    b=root/"private/hotpot"
    record=read(b/"inventory.json")
    draws=read(b/"private/iirc-draw.json")
    require(frames.key(record)==FRAME and frames.key(draws)==read(b/"checks/iirc-draw.json")["sample"]
            and len(draws)==264,"historical intake changed")
    proof1,log=proof(hotpot.load(root),record["selected"],{v["i"] for v in draws},exposures(root))
    if capture:
        (root/"private/retest").mkdir(mode=0o700)
    audited(root/"private/retest/frame.json",proof1,capture)
    audited(root/"checks/retest-frame.json",log,capture)
    print(log)


if __name__=="__main__":
    inventory(Path(os.environ["P516_SUPPLY"]),sys.argv[1:]==["capture"])
