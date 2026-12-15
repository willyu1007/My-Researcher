"""Public-only HotpotQA inventory. Only question, context and opaque ID are projected."""
from collections import Counter,defaultdict
from pathlib import Path
from hashlib import file_digest,sha256
import heapq
import os
import re
import sys

from collect import read,audited
from public_sample import require
from reading import SAFETY
from iirc_frame import role
from frames import key

PINS=("76d3bb3048a7cc73c1958107c0c5872a00d7e7d00c105b81e92f6769e7822e68",
      "713661628434fbb19fff7392e2e321e4ed107e3c7c7784d0690946e5f722763f")
YEAR=re.compile(r"\b(?:1[5-9][0-9]{2}|20[012][0-9])\b")


def compact(field,s):
    # Keep field-specific equality. Every equal normalized input MUST conflict.
    return sha256((field+"\x00"+" ".join(s.casefold().split())).encode()).hexdigest()


def data(record):
    source=record["context"]
    pool=[(t,"".join(s)) for t,s in zip(source["title"],source["sentences"],strict=True)]
    return dict(id=record["id"],question=record["question"],pool=pool)


def fields(r):
    return {compact("question",r["question"]),
            *(compact(field,t) for pair in r["pool"] for field,t in zip(("title","body"),pair,strict=True))}


def load(root):
    import pyarrow
    import pyarrow.parquet as pq
    require(pyarrow.__version__=="26.0.1","unrecognized parquet reader")
    for j,d in enumerate(PINS):
        p=root/f"private/hotpot/train-{j:05d}-of-00002.parquet"
        with p.open("rb") as h:
            require(file_digest(h,"sha256").hexdigest()==d,"different archive")
        for batch in pq.ParquetFile(p).iter_batches(512,columns=["id","question","context"],use_threads=False):
            for row in batch.to_pylist():
                yield data(row)


def known(root):
    # Exposure to the cases already issued in the current pilot only.
    seen=set()
    for name in ("iirc","public","grounded"):
        for x in read(root/f"private/{name}/canonical.json").values():
            seen.update(fields(dict(question=x["question"],pool=[(z["title"],z["body"])
                for z in x["pool"].values()])))
    return seen


def descriptors(r,earlier,res=None):
    src=r["pool"]
    overlap=not earlier.isdisjoint(fields(r) if res is None else res)
    question=r["question"]
    years=[len(set(YEAR.findall(b))) for t,b in src]
    irregular=(not question.strip() or len(src)!=10 or any(not s.strip() or len(s)>3200 for pair in src for s in pair))
    return dict(overlap=overlap,width=len(src),multi=sum(y>=2 for y in years),cue=role(question),
                withheld=bool(SAFETY.search(question) or any(SAFETY.search(t) for pair in src for t in pair)),
                irregular=irregular)


def first_pack(rows):
    degree=Counter(z for row in rows for z in row)
    scores=[sum(degree[z]-1 for z in s) for s in rows]
    chosen,used=[],set()
    for i in sorted(range(len(rows)),key=scores.__getitem__):
        if used.isdisjoint(rows[i]):
            used.update(rows[i])
            chosen.append(i)
    return sorted(chosen)


def cover(rows):
    # Greedy set cover in sparse postings. Equal scores use the canonical key.
    freq=Counter(z for row in rows for z in row)
    inv=defaultdict(list)
    for i,row in enumerate(rows):
        for z in row:
            if freq[z]>1:
                inv[z].append(i)
    heap=[(-len(v),z) for z,v in inv.items()]
    heapq.heapify(heap)
    active=bytearray([1])*len(rows)
    selected=[]
    while heap:
        neg,z=heapq.heappop(heap)
        ids=[i for i in inv[z] if active[i]]
        if len(ids)<2:
            continue
        if len(ids)<-neg:
            heapq.heappush(heap,(-len(ids),z))
            continue
        selected.append(z)
        for i in ids:
            active[i]=0
    selected.extend(min(rows[i]) for i,b in enumerate(active) if b)
    return selected


def check(rows,subset,ceil):
    require(len(ceil)==len(set(ceil)) and len(subset)==len(set(subset)),"duplicates")
    used=set()
    for i in subset:
        require(0<=i<len(rows) and used.isdisjoint(rows[i]),"not disjoint")
        used.update(rows[i])
    covered=set(ceil)
    require(all(not covered.isdisjoint(r) for r in rows),"uncovered")
    return True


def inventory(root,capture=False):
    before=known(root)
    ids,queries,titles,bodies=set(),set(),set(),set()
    lists=[]
    info=[]
    for r in load(root):
        ids.add(r["id"])
        queries.add(compact("question",r["question"]))
        titles.update(compact("title",t) for t,_ in r["pool"])
        bodies.update(compact("body",b) for _,b in r["pool"])
        s=fields(r)
        lists.append(s)
        info.append(descriptors(r,before,s))
    lo=first_pack(lists)
    hi=cover(lists)
    check(lists,lo,hi)
    clean=[i for i,r in enumerate(info) if not (r["overlap"] or r["withheld"] or r["irregular"]) and r["cue"]]
    subset=[lists[i] for i in clean]
    l2,h2=first_pack(subset),cover(subset)
    check(subset,l2,h2)
    target=[clean[i] for i in l2]
    cert=dict(raw=lo,upper=hi,kept=clean,selected=target,upper_kept=h2)
    audited(root/"private/hotpot/inventory.json",cert,capture)
    def amounts(indices):
        return Counter(str(info[i]["cue"] or "none")+("/multi" if info[i]["multi"] else "/other") for i in indices)
    stats=dict(records=len(info),ids=len(ids),q=len(queries),titles=len(titles),bodies=len(bodies),pins=PINS,
               pack=[len(lo),len(hi)],kept=len(clean),kept_pack=[len(l2),len(h2)],cert=key(cert),
               exclusions_including_overlap={f:sum(int(r[f]) for r in info) for f in
                                             ("overlap","irregular","withheld")},
               width=Counter(str(t["width"]) for t in info),groups=amounts(range(len(info))),
               groups_kept=amounts(clean),groups_selected=amounts(target),seen=key(sorted(before)))
    audited(root/"checks/hotpot-inventory.json",stats,capture)
    return stats


if __name__=="__main__":
    print(inventory(Path(os.environ["P516_SUPPLY"]),sys.argv[1:]==["inventory"]))
