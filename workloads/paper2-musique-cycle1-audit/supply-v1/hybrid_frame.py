"""Ten-source hybrid frame. Candidate scoring sees only question, table and link names."""
from collections import Counter
from functools import lru_cache
from hashlib import sha256
from pathlib import Path
from urllib.parse import unquote
import os
import sys

import hybrid
import hotpot
import frames
from iirc_frame import role
from reading import terms,SAFETY
from public_sample import require
from collect import audited,read

LIMITS=(1,9,19)


@lru_cache(maxsize=4096)
def title(link):
    if not link.startswith("/wiki/"):
        return ""
    try:
        value=unquote(link[6:],errors="strict").replace("_"," ")
    except UnicodeError:
        return ""
    return value if value.strip() and not ({"\r","\n"}&set(value)) else ""


def render(t):
    h=t["header"]
    rows=t["data"]
    if not (4<=len(rows)<=20 and all(len(r)==len(h) for r in rows) and
            len({hybrid.plain(s) for s,x in h if s.strip()})==len(h)):
        return None
    section=t.get("section_title","")
    lines=[section] if section and section.strip() else []
    for row in (h,*rows):
        if any(" | " in x or "\n" in x or "\r" in x for x,u in row):
            return None
        lines.append(" | ".join(x for x,u in row))
    body="\n".join(lines)
    return body if len(body)<=4800 else None


@lru_cache(maxsize=24000)
def words(s):
    return frozenset(terms(s))


def lexicon(t,q,i):
    v=words(q)
    h=t["header"]
    scores={}
    for row in (h,*t["data"]):
        w=set().union(*(words(cell) for cell,refs in row))
        score=len(v&w)
        for col,(cell,refs) in enumerate(row):
            for path in refs:
                cand=(score,len(v&(words(cell)|words(title(path)))),len(v&words(h[col][0])))
                scores[path]=max(scores.get(path,()),cand)
    def ordering(path):
        tie=sha256(f"{i}/{path}".encode()).digest()
        return (*(-n for n in scores[path]),tie)
    return sorted(scores,key=ordering)


def release(t,passages,i,q,limit):
    if not role(q):
        return None
    body=render(t)
    if not body or not t["title"].strip() or not t["url"]:
        return None
    pool=[(t["title"],body)]
    occupied={hybrid.plain(t["title"])}
    included={hybrid.plain(body)}
    for path in lexicon(t,q,i):
        x=title(path)
        s=passages.get(path,"")
        if not x or not s or not s.strip() or len(s)>3200:
            return None
        a,b=hybrid.plain(x),hybrid.plain(s)
        if a not in occupied and b not in included:
            pool.append((x,s))
            occupied.add(a)
            included.add(b)
            if len(pool)==limit+1:
                break
    if len(pool)<=1:
        return None
    return dict(pool=pool,question=q,url=t["url"])


def seen(r):
    return hotpot.fields(r)|{hotpot.compact("url",r["url"])}


def past(root):
    result=hotpot.known(root)
    for name in ("hotpot/private/iirc","swaps"):
        for c in read(root/f"private/{name}/canonical.json").values():
            result.update(hotpot.fields(dict(question=c["question"],pool=[(p["title"],p["body"])
                 for p in c["pool"].values()])))
    return result


def calculate(items,prior,limit):
    qs,texts,tables=items
    indices=[]
    resources=[]
    tally=Counter()
    for i,(k,q) in enumerate(qs):
        # Visible count and eligibility are recomputed separately for each cap.
        layer=role(q)
        if not layer:
            tally["format"]+=1
            continue
        r=release(tables[k],texts[k],i,q,limit)
        if not r:
            tally["invalid"]+=1
            continue
        if any(SAFETY.search(t) for t,s in r["pool"]):
            tally["withheld"]+=1
            continue
        ids=seen(r)
        if not prior.isdisjoint(ids):
            tally["overlap"]+=1
            continue
        indices.append(i)
        resources.append(ids)
        tally[layer]+=1
    pack=hotpot.first_pack(resources)
    cover=hotpot.cover(resources)
    hotpot.check(resources,pack,cover)
    chosen=[indices[j] for j in pack]
    cert=dict(chosen=chosen,kept=indices,cover=cover)
    require(sum(tally.values())==len(qs),"unaccounted row")
    return cert,dict(link_cap=limit,screen=tally,kept=len(indices),packed=len(chosen),upper=len(cover),
         layers=Counter(role(qs[j][1]) for j in chosen),digest=frames.key(cert))


def validate(root,capture):
    parts=hybrid.load(root)
    prior=past(root)
    log={}
    for limit in LIMITS:
        proof,record=calculate(parts,prior,limit)
        print(record,flush=True)
        log[str(limit)]=record
        audited(root/f"private/hybrid/cert-{limit}.json",proof,capture)
    audited(root/"checks/hybrid-frame.json",dict(summary=log,exposure=frames.key(sorted(prior))),capture)
    return log


if __name__=="__main__":
    validate(Path(os.environ["P516_SUPPLY"]),sys.argv[1:]==["capture"])
