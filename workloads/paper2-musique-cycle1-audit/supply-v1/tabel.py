"""Second annual-row inventory. Literal cells and page-level exclusion only."""
from collections import Counter
from pathlib import Path
from hashlib import file_digest
import gzip,json,os,re,sys

import annual,year_check,queries,frames
from collect import read,audited
from public_sample import require,sha
from reading import SAFETY

PIN="c9b9912b232da4e71ad3ce555146d1a41836008aff886480d26cf71c2f3ebb3f"
SPAN=re.compile(r'''\b(?:row|col)span\s*=\s*["']?([^\s"'>/]+)''',re.I)


def records(path,needed=None):
    require(path.is_file() and not path.is_symlink() and path.name=="tables.json.gz","not the archive")
    with path.open("rb") as f:
        require(file_digest(f,"sha256").hexdigest()==PIN,"archive pin")
        f.seek(0)
        with gzip.GzipFile(fileobj=f) as z:
            for i,line in enumerate(z):
                if needed is not None and i not in needed:
                    continue
                row=json.loads(line)
                pin=sha(line) if row.get("numHeaderRows")==1 and row.get("numDataRows",0)>=4 else ""
                yield i,row,pin


def render(row,head):
    tag="Th" if head else "Td"
    return "<Tr> "+" ".join("<"+tag+"> "+z["text"]+" </"+tag+">" for z in row)+" </Tr>"


def allowed(cell):
    if (not isinstance(cell.get("text"),str) or not isinstance(cell.get("tdHtmlString"),str)
           or cell.get("subtableID")!=-1):
        return False
    text=cell["text"]
    if "<" in text or ">" in text:
        return False
    markup=cell["tdHtmlString"]
    return (not any(x!="1" for x in SPAN.findall(markup)) and
            len(SPAN.findall(markup))==len(re.findall(r"\b(?:row|col)span\s*=",markup,re.I)))


def adapt(i,row,old,pin,counts):
    if row.get("numHeaderRows")!=1 or row.get("numDataRows",0)<4 or not 2<=row.get("numCols",0)<=24:
        return None,"shape"
    headers=row["tableHeaders"]
    entries=row["tableData"]
    if len(headers)!=1 or len(headers[0])!=row["numCols"] or len(entries)!=row["numDataRows"]:
        return None,"header"
    labels=[c.get("text") for c in headers[0]]
    yrs=[j for j,f in enumerate(labels) if type(f)==str and f.strip().casefold() in ("year","season")]
    if len(yrs)!=1:
        return None,"time"
    counts["time_field"]+=1
    title=row.get("pgTitle")
    if (not isinstance(title,str) or not annual.compact(title) or "<" in title or ">" in title or
            SAFETY.search(title) or type(row.get("pgId"))!=int or type(row.get("tableId"))!=int):
        return None,"identity"
    if not old.isdisjoint(queries.titles(title)):
        return None,"exposed"
    blocks=headers+entries
    if any(len(v)!=row["numCols"] for v in blocks):
        return None,"width"
    if any(not allowed(c) for r in blocks for c in r):
        return None,"cell"
    spans=[dict(raw=render(r,q==0),row=q-1) for q,r in enumerate(blocks)]
    data=[[c["text"].strip() for c in r] for r in blocks]
    best=None
    for option in annual.sequence((yrs[0],spans,data)):
        counts["options"]+=1
        candidate=dict(i=i,start=0,title=title,page=row["pgId"],id=row["tableId"],line=pin,**option)
        if best is None or annual.priority(candidate)<annual.priority(best):
            best=candidate
    return (best,"candidate") if best else (None,"no_run")


def shared(item):
    def parts(v):
        return [" ".join(y.casefold().split()) for y in year_check.parse(v["raw"])]
    labels=parts(item["header"])
    return {frames.key(labels,parts(row)) for row in item["rows"]}


def scan(stream,prior,previous,verbose=False):
    old=set(prior)
    displays=set()
    for d in previous:
        old.update(queries.titles(d["title"]))
        displays.update(shared(d))
    candidates=[]
    counts=Counter()
    for i,data,pin in stream:
        if i%100000==0 and i and verbose:
            print("tables scanned",i,flush=True)
        counts["all"]+=1
        entry,reason=adapt(i,data,old,pin,counts)
        counts[reason]+=1
        if entry:
            candidates.append(entry)
    selected=[]
    seen=set()
    for x in sorted(candidates,key=annual.priority):
        ident=queries.titles(x["title"])|{x["page"]}
        if not ident.isdisjoint(seen):
            counts["page_reuse"]+=1
            continue
        seen.update(ident)
        codes=shared(x)
        if not codes.isdisjoint(displays):
            counts["row_conflict"]+=1
            continue
        selected.append(x)
        displays.update(codes)
    counts["kept"]=len(selected)
    size=Counter(str(len(x["rows"])) for x in selected)
    return selected,dict(counts=counts,sizes=size,visible=sum(len(d["rows"]) for d in selected),
                         private=sum(len(d["rows"])//2 for d in selected),
                         overlapping=sum(len(d["rows"])-1 for d in selected),
                         records=frames.key(selected),prior=frames.key(sorted(old)),previous=frames.key(previous),
                         input=PIN)


def run(root,capture):
    folder=root/"private/tab"
    history=read(root/"private/annual/sequences.json")
    require(frames.key(history)==year_check.LOCK,"old material changed")
    out,log=scan(records(folder/"tables.json.gz"),annual.prior(root),history,True)
    audited(folder/"sequences.json",out,capture)
    audited(root/"checks/tabel.json",log,capture)
    print(log)


if __name__=="__main__":
    run(Path(os.environ["P516_SUPPLY"]),sys.argv[1:]==["capture"])
