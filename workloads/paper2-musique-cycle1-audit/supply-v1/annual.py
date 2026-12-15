"""Question-free whole table parsing, annual row runs and cross-page exclusions."""
from collections import Counter
from hashlib import file_digest
from itertools import groupby
from pathlib import Path
import json,gzip,os,re,sys

import frames,hotpot,queries,retest_frame
from collect import read,audited
from public_sample import require
from reading import SAFETY

DETECT=re.compile(r"<Th>\s*(Year|Season)\s*</Th>",re.I)
TABLE=re.compile("</?Table>")
TR=re.compile(r"<Tr>(.*?)</Tr>",re.S)
CELL=re.compile(r"<(Th|Td)>([^<>]*)</\1>")
EMPTY={"none","n","na","unknown","missing","nil","tbd","tba","vacant","null","notapplicable",
       "notavailable","norecord","tbc","cancelled","canceled","vacated","unavailable","undetermined"}
YEAR=re.compile(r"[0-9]{4}")
EMBED=re.compile(r"(?<![0-9])(?:1[5-9][0-9]{2}|20[0-9]{2})(?![0-9])")


def compact(s):
    return re.sub(r"[\W_]+","",s.casefold())


def read_texts(p,take=None):
    require(p.name=="train.jsonl.gz" and p.is_file() and not p.is_symlink(),"wrong archive")
    with p.open("rb") as f:
        require(file_digest(f,"sha256").hexdigest()==queries.PIN,"pin")
        f.seek(0)
        with gzip.GzipFile(fileobj=f) as z:
            for i,line in enumerate(z):
                if take is None or i in take:
                    yield json.loads(line)["document_text"]


def prior(root):
    seen=retest_frame.exposures(root)
    # Exclude all question frames already issued, even when their passages were not solicited.
    allow=set()
    for name in ("hotpot","retest"):
        allow.update(r["i"] for r in read(root/f"private/{name}/private/iirc-draw.json"))
    require(len(allow)==624,"question overlap")
    for i,r in enumerate(hotpot.load(root)):
        if i in allow:
            for t,_ in r["pool"]:
                seen.update(queries.titles(t))
            allow.remove(i)
    require(not allow,"unavailable selected source")
    for folder,n in (("grounded",96),("swaps",144)):
        items=[v for p in (root/f"private/{folder}").glob("*/articles.json") for v in read(p)]
        require(len(items)==n,"missing issued articles")
        for v in items:
            seen.update(queries.titles(v["title"]))
    return seen


def bounds(doc,counts):
    depth=0
    for match in TABLE.finditer(doc):
        if match[0]=="<Table>":
            if not depth:
                begin=match.start()
                nested=False
            else:
                nested=True
            depth+=1
        elif depth:
            depth-=1
            if not depth:
                if nested:
                    counts["nested"]+=1
                else:
                    counts["flat"]+=1
                    yield begin,match.end()


def parse(doc,a,b):
    t=doc[a+7:b-8]
    cap=re.match(r"\s*<Caption>[^<>]*</Caption>",t)
    pos=cap.end() if cap else 0
    spans=[]
    data=[]
    for r in TR.finditer(t,pos):
        if t[pos:r.start()].strip():
            return None
        cells=[]
        start=0
        body=r[1]
        for c in CELL.finditer(body):
            if body[start:c.start()].strip() or (not spans and c[1]!="Th"):
                return None
            cells.append(c[2].strip())
            start=c.end()
        if body[start:].strip() or not 2<=len(cells)<=24 or data and len(cells)!=len(data[0]):
            return None
        spans.append(dict(start=a+7+r.start(),end=a+7+r.end(),raw=r[0]))
        data.append(cells)
        pos=r.end()
    if t[pos:].strip() or len(spans)<5 or len(spans[0]["raw"])>550:
        return None
    ys=[j for j,x in enumerate(data[0]) if x.casefold() in ("year","season")]
    if len(ys)!=1:
        return None
    return ys[0],spans,data


def can_use(v):
    return (len(v)<=90 and compact(v) not in EMPTY and any(c.isalnum() for c in v)
            and not EMBED.search(v) and not any(c in v for c in "[]") and "..." not in v and "…" not in v)


def sequence(parsed):
    j,spans,data=parsed
    h=data[0]
    headers=Counter(compact(s) for s in h)
    years=Counter(row[j] for row in data[1:])
    valid=[i for i in range(1,len(data)) if YEAR.fullmatch(data[i][j]) and
           1500<=int(data[i][j])<=2025 and years[data[i][j]]==1 and
           len(spans[i]["raw"])<=1200 and not SAFETY.search(spans[i]["raw"])]
    if len(valid)<4 or SAFETY.search(spans[0]["raw"]):
        return
    for k,v in enumerate(h):
        if (k==j or not 1<=len(v)<=45 or not any(c.isalpha() for c in v)
                or headers[compact(v)]!=1):
            continue
        seen=Counter(compact(row[k]) for row in data[1:])
        allowed=sorted((int(data[i][j]),i) for i in valid
                       if can_use(data[i][k]) and seen[compact(data[i][k])]==1)
        for _,part in groupby(enumerate(allowed),key=lambda z:z[1][0]-z[0]):
            selected=[p for _,p in part][:20]
            if len(selected)>=4:
                rows=[dict(spans[i],y=y,text=data[i][k]) for y,i in selected]
                yield dict(header=spans[0],year=j,col=k,field=v,rows=rows)


def priority(v):
    return -len(v["rows"]),v["i"],v["start"],v["col"],v["rows"][0]["y"]


def single(i,doc,prior,counts):
    name,sep,body=doc.partition("<H1>")
    name=name.strip()
    if not sep or not name.endswith((" - Wikipedia"," - wikipedia")):
        counts["layout"]+=1
        return None
    title=name[:-12].strip()
    if not compact(title) or "<" in title or ">" in title or SAFETY.search(title):
        counts["title"]+=1
        return None
    if not prior.isdisjoint(queries.titles(title)):
        counts["exposed"]+=1
        return None
    if not DETECT.search(body):
        counts["no_year_heading"]+=1
        return None
    best=None
    for a,b in bounds(doc,counts):
        if not DETECT.search(doc,a,b):
            continue
        counts["year_heading"]+=1
        parsed=parse(doc,a,b)
        if parsed is None:
            counts["nonrectangular_or_header"]+=1
            continue
        counts["viable_format"]+=1
        for option in sequence(parsed):
            counts["options"]+=1
            entry=dict(i=i,title=title,start=a,end=b,**option)
            if best is None or priority(entry)<priority(best):
                best=entry
    counts["no_run" if best is None else "candidate"]+=1
    if best:
        best["table"]=hotpot.compact("table",doc[best["start"]:best["end"]])
    return best


def display_tags(item):
    header=item["header"]["raw"]
    return {item["table"]}|{hotpot.compact("table_row",header+" "+r["raw"])
                             for r in item["rows"]}


def screen(texts,prior,verbose=False):
    by_page={}
    counts=Counter()
    for i,doc in enumerate(texts):
        if i%25000==0 and i and verbose:
            print("processed",i,flush=True)
        counts["docs"]+=1
        info=single(i,doc,prior,counts)
        if info:
            k=compact(info["title"])
            if k not in by_page or priority(info)<priority(by_page[k]):
                by_page[k]=info
    counts["pages"]=len(by_page)
    counts["title_reuse"]=counts["candidate"]-counts["pages"]
    tags=set()
    records=[]
    for x in sorted(by_page.values(),key=priority):
        p=display_tags(x)
        if not tags.isdisjoint(p):
            counts["row_conflict"]+=1
            continue
        records.append(x)
        tags.update(p)
    counts["kept"]=len(records)
    sizes=Counter(str(len(x["rows"])) for x in records)
    return records,dict(counts=counts,sizes=sizes,visible=sum(len(d["rows"]) for d in records),
                        private=sum(len(d["rows"])//2 for d in records),
                        overlapping=sum(len(d["rows"])-1 for d in records),
                        records=frames.key(records),prior=frames.key(sorted(prior)),input=queries.PIN)


def build(root,capture):
    p=root/"private/nq/train.jsonl.gz"
    entries,receipt=screen(read_texts(p),prior(root),verbose=True)
    require(receipt["counts"]["docs"]==307373,"incomplete")
    if capture:
        (root/"private/annual").mkdir(mode=0o700)
    audited(root/"private/annual/sequences.json",entries,capture)
    audited(root/"checks/annual.json",receipt,capture)
    print(receipt)


if __name__=="__main__":
    build(Path(os.environ["P516_SUPPLY"]),sys.argv[1:]==["capture"])
