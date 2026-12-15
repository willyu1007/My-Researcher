"""Original anonymized searches and paragraph-level supply on a single given page.

Run only on the pinned simplified training release. A row has no gold fields after
projection. Queries in the private sample keep their original spelling and spacing.
"""
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from itertools import batched
from hashlib import file_digest
from multiprocessing import get_context
from pathlib import Path
import gzip
import json
import os
import re
import sys

# The shared literal parser adds directories that also contain collect.py.
# Spawned interpreters inherit this state. Resolve this package first.
sys.path.insert(0,str(Path(__file__).resolve().parent))
from collect import read,audited
from public_sample import require
from reading import terms,SAFETY
from iirc_frame import role,OPEN
from hotpot import compact,first_pack,cover,check
from hybrid_frame import past
from frames import key

PIN="1c76a71a9d5d31f2d15881b202b03241fa56140ffe05d42de5f3124413f92243"
LINK=re.compile(r"\b(?:when|while|before|after|whose|which|who|whom|that|where|during|since|following|"
                r"prior|until|former|previously|at\s+the\s+time)\b",re.I)
MARK=re.compile(r"</?[A-Za-z][^<>]*>")
WORD=re.compile(r"\w")
PARA=re.compile(r"<P>(.*?)</P>",re.S)
RELEASE=" - Wikipedia"


def project(r):
    return (r["question_text"],r["document_text"])


def archive(path,digest=PIN,take=None):
    require(path.name=="train.jsonl.gz" and path.is_file() and not path.is_symlink(),"unexpected input")
    with path.open("rb") as stream:
        require(file_digest(stream,"sha256").hexdigest()==digest,"training input mismatch")
        stream.seek(0)
        with gzip.GzipFile(fileobj=stream,mode="rb") as z:
            for i,line in enumerate(z):
                if take is None or i in take:
                    yield project(json.loads(line))


def title(text):
    s,sep,_=text.partition("<H1>")
    s=s.strip()
    if not sep or not s.endswith(RELEASE):
        return ""
    return s[:-len(RELEASE)].strip()


def titles(s):
    # Both tokenized and untokenized Wikipedia title comparisons.
    return {compact("title",s),compact("bare",re.sub(r"[\W_]+","",s))}


def stratum(q):
    if role(q):
        m=OPEN.search(q.strip())
        return "link" if LINK.search(q.strip()[m.end():]) else "rest"
    return None


def prose(text):
    seen=set()
    data=[]
    for match in PARA.finditer(text):
        s=match[1].strip()
        if not 80<=len(s)<=1600 or ("<" in s and MARK.search(s)) or not WORD.search(s):
            continue
        f=" ".join(s.casefold().split())
        if f not in seen:
            data.append(s)
            seen.add(f)
    return data


def elements(q,t,parts):
    vocabulary=set(terms(q))
    # Equivalent to whole-token intersection with reading.terms. Replacing
    # underscore with a space implements the same token boundaries.
    if vocabulary:
        seek=re.compile(r"\b(?:"+"|".join(map(re.escape,sorted(vocabulary)))+r")\b")
        def rank(z):
            return -len(set(seek.findall(z.casefold().replace("_"," "))))
        parts=sorted(parts,key=rank)
    return dict(question=q,pool=[(t,s) for s in parts[:8]])


def article(q,text):
    return elements(q,title(text),prose(text.partition("<H1>")[2]))


def key_set(r):
    t=r["pool"][0][0]
    return (titles(t)|{compact("question",r["question"])}|
            {compact("body",s) for _,s in r["pool"]})


def describe(row):
    q,doc=row
    t=title(doc)
    a=stratum(q)
    ps=prose(doc.partition("<H1>")[2])
    info=(compact("question",q),compact("title",t) if t else None,len(ps),role(q),a)
    if not a:
        return info,"query",None
    if not t or MARK.search(t) or not re.sub(r"[\W_]+","",t):
        return info,"title",None
    if len(ps)<2:
        return info,"short",None
    r=elements(q,t,ps)
    if SAFETY.search(t) or any(SAFETY.search(s) for _,s in r["pool"]):
        return info,"withheld",None
    return info,"kept",(key_set(r),key(r))


def intake(rows,prior,expected=None,*,workers=0):
    if workers:
        with ProcessPoolExecutor(workers,mp_context=get_context("spawn")) as pool:
            def grouped():
                for batch in batched(rows,384):
                    yield from pool.map(describe,batch,chunksize=6)
            return combine(grouped(),prior,expected)
    return combine(map(describe,rows),prior,expected)


def combine(stream,prior,expected):
    resources=[]
    qs=set()
    ts=set()
    ix=[]
    refs=[]
    reasons=Counter()
    stage=Counter()
    cues=Counter()
    counts=Counter()
    for i,(info,why,details) in enumerate(stream):
        q,t,k,a,s=info
        qs.add(q)
        if t:
            ts.add(t)
        stage[s or "unavailable"]+=1
        cues[a or "unavailable"]+=1
        counts[str(min(9,k))]+=1
        if details:
            names,digest=details
            if prior.isdisjoint(names):
                ix.append(i)
                resources.append(names)
                refs.append((s,digest,a))
            else:
                why="overlap"
        reasons[why]+=1
        if (i+1)%25000==0:
            print("projected",i+1,flush=True)
    lo=first_pack(resources)
    hi=cover(resources)
    check(resources,lo,hi)
    idx=[ix[i] for i in lo]
    if expected is not None:
        require(idx==expected,"unexpected packing")
    record=dict(selected=idx,stratum=[refs[i][0] for i in lo],deck=[refs[i][1] for i in lo],
                kept=ix,upper=hi,incidence=key([sorted(v) for v in resources]))
    status=dict(pin=PIN,records=sum(reasons.values()),questions=len(qs),titles=len(ts),
            paragraphs_capped_9=counts,reasons=reasons,cues=cues,stages=stage,
            kept_strata=Counter(x[0] for x in refs),packed=len(lo),upper=len(hi),
            selected_strata=Counter(record["stratum"]),selected_cue=Counter(refs[i][2] for i in lo),
            exposure=key(sorted(prior)),digest=key(record))
    return record,status


def prior_resources(root):
    used=past(root)
    for name in ("iirc","public","grounded","hotpot/private/iirc","swaps"):
        for row in read(root/f"private/{name}/canonical.json").values():
            for v in row["pool"].values():
                used.update(titles(v["title"]))
    for base in ("iirc","hotpot/private/iirc","hybrid/private/iirc"):
        for r in read(root/f"private/{base}-draw.json"):
            used.add(compact("question",r["question"]))
            if r["title"]:
                used.update(titles(r["title"]))
    for seq in read(root/"private/hybrid/private/visible.json").values():
        for p in seq.values():
            used.update(titles(p["title"]))
            used.add(compact("body",p["body"]))
    return used


def inventory(root,capture):
    home=root/"private/nq"
    prior=prior_resources(root)
    record,status=intake(archive(home/"train.jsonl.gz"),prior,workers=4)
    audited(home/"inventory.json",record,capture)
    audited(root/"checks/nq-frame.json",status,capture)
    print(status)


if __name__=="__main__":
    require(sys.argv[1:] in (["capture"],["verify"]),"unknown command")
    inventory(Path(os.environ["P516_SUPPLY"]),sys.argv[1]=="capture")
