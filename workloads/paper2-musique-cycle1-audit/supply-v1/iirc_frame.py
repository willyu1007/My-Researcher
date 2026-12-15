"""Exposure certificate and targeted, one-question-per-article sample. No source gold fields."""
from pathlib import Path
from random import Random
import json
import os
import re
import sys
import hashlib

from extra import project_iirc, verified
from reading import SAFETY
from public_sample import require, sha
from frames import key, save
from collect import audited, read
import supply_cover

OPEN = re.compile(r"^(?:what|which|who(?:se|m)?|where|when|in (?:which|what)|at (?:which|what)|"
                  r"on (?:what|which)|from (?:what|which)|to (?:what|which)|of (?:what|which))\b",re.I)
COMPUTED = re.compile(r"\b(?:how many|how long|how old|sum|difference|total number|combined|"
                      r"older than|younger than|or|duration|time elapsed|number of years)\b",re.I)
CUE = re.compile(r"\b(?:[12]\d{3}|\d+(?:st|nd|rd|th)|first|second|third|last|earliest|latest|"
                 r"as|when|before|after|during|between|while|prior|following|previous|former|current|"
                 r"at the time|in the year|in the same|season|position|term|role|version|edition|"
                 r"held|served|governor|president|capital|district|province|council|state of)\b",re.I)


def role(question):
    t=question.strip()
    if not OPEN.search(t) or COMPUTED.search(t) or SAFETY.search(t):
        return None
    return "cue" if CUE.search(t) else "other"


def resources(page):
    norm=lambda t:" ".join(t.casefold().split())
    return [("main",key(page["text"])),("article",norm(page["title"])),
            *(("article",norm(x)) for x in page["links"])]


def incidence(pages):
    return supply_cover.index(resources(x) for x in pages)


def candidates(pages,packed,available):
    rows=[]
    for i in packed:
        p=pages[i]
        if (len(p["text"])>1800 or SAFETY.search(p["title"]+" "+p["text"]) or
                not any(t.casefold() in available for t in p["links"])):
            continue
        options=[q for q in p["questions"] if role(q)]
        if not options:
            continue
        question=min(options,key=lambda q:(role(q)!="cue",key("IIRC:51615200",q)))
        rows.append(dict(i=i,title=p["title"],question=question,stratum=role(question)))
    return sorted(rows,key=lambda x:x["i"])


def fit_frame(pool):
    expected={}
    result=[]
    for k,cap,seed in (("cue",72,51615201),("other",48,51615202)):
        possible=sorted((v for v in pool if v["stratum"]==k),key=lambda v:v["i"])
        n=min(cap,len(possible))
        expected[k]=dict(N=len(possible),n=n,seed=seed,inclusion=[n,len(possible)])
        result.extend(Random(seed).sample(possible,n))
    return result,expected


def check_draw(source,rows,counts):
    seen=set()
    for row in rows:
        page=source[row["i"]]
        require(page["title"]==row["title"] and row["question"] in page["questions"]
                and row["stratum"]==role(row["question"]),"question edited")
        group=set(resources(page))
        require(seen.isdisjoint(group),"exposure overlap")
        seen.update(group)
    for k in counts:
        require(sum(s["stratum"]==k for s in rows)==counts[k]["n"],"unregistered allocation")
    return len(rows)


def pages(root):
    return [project_iirc(r) for r in read(verified(root,"iirc.train.json"))]


def certificate(source):
    rows=incidence(source)
    packed=supply_cover.packing(rows)
    greedy=supply_cover.greedy_cover(rows)
    linear=supply_cover.fractional_cover(rows, seconds=120)
    options=[v for v in (greedy,linear) if v]
    weights,q=min(options,key=lambda v:supply_cover.check(rows,packed,*v)["ceiling"])
    return dict(incidence=key(rows),selected=packed,weights=weights,
                stats=supply_cover.check(rows,packed,weights,q))


def verify_certificate(source,record):
    rows=incidence(source)
    w={int(k):v for k,v in record["weights"].items()}
    stats=record["stats"]
    require(key(rows)==record["incidence"] and stats==supply_cover.check(
        rows,record["selected"],w,stats["denominator"]),"exposure certificate changed")


def draw(root,capture=False):
    source=pages(root)
    coverage=read(root/"checks/iirc-cover.json")
    verify_certificate(source,coverage)
    available=set()
    digest=hashlib.sha256()
    with (root/"private/link_subset.jsonl").open("rb") as f:
        for line in f:
            digest.update(line)
            available.add(json.loads(line)[0].casefold())
    require(len(available)==read(root/"checks/extra-counts.json")["anchors"]["hit"],"link index incomplete")
    eligible=candidates(source,coverage["selected"],available)
    chosen,counts=fit_frame(eligible)
    n=check_draw(source,chosen,counts)
    results=dict(page_policy=coverage["stats"],frame=len(eligible),strata=counts,selected=n,
                 projected_links=digest.hexdigest(),source=key(source),sample=key(chosen),
                 policy=sha(Path(__file__).read_bytes()),plan=sha((root/"protocol/iirc-frame.md").read_bytes()))
    audited(root/"private/iirc-draw.json",chosen,capture)
    audited(root/"checks/iirc-draw.json",results,capture)
    return chosen,results


if __name__=="__main__":
    root=Path(os.environ["P516_SUPPLY"])
    if sys.argv[1:]==["cover"]:
        record=certificate(pages(root))
        verify_certificate(pages(root),record)
        save(root/"checks/iirc-cover.json",record)
        print(record["stats"])
    else:
        chosen,results=draw(root,sys.argv[1:]==["draw"])
        print(results["frame"],results["strata"])
