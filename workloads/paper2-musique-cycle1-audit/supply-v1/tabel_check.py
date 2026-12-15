"""Re-read selected TabEL lines and verify the serialization without the inventory generator."""
from collections import Counter
import json,os,sys,gzip,re
from hashlib import file_digest
from pathlib import Path

import frames,year_check,queries,annual,tabel
from public_sample import require,sha
from collect import read,audited
from reading import SAFETY


def recover(full,kind):
    pieces=year_check.parse(full)
    for tag in ("<"+kind+">","</"+kind+">"):
        require(full.count(tag)==len(pieces),"wrong cell class")
    return pieces


def same(shown,raw,kind):
    parsed=recover(shown,kind)
    require(parsed==[w["text"].strip() for w in raw] and not SAFETY.search(shown),"not literal")
    wrapper="<Tr> "+" ".join("<%s> %s </%s>"%(kind,w["text"],kind) for w in raw)+" </Tr>"
    require(wrapper==shown,"spacing drift")
    return parsed


def confirm(v,line):
    require(sha(line)==v["line"],"line drift")
    data=json.loads(line)
    require((data["pgId"],data["tableId"],data["pgTitle"])==(v["page"],v["id"],v["title"])
            and not SAFETY.search(v["title"]),"identity")
    hd=data["tableHeaders"]
    rows=data["tableData"]
    require(len(hd)==1 and all(len(r)==len(hd[0]) for r in rows),"wrong shape")
    for r in hd+rows:
        for c in r:
            require(c["subtableID"]==-1 and not re.search(
                r'''(?:colspan|rowspan)\s*=\s*["']?(?:0|[2-9]|[1-9]\d+)''',c["tdHtmlString"],re.I),"spanning")
    h=same(v["header"]["raw"],hd[0],"Th")
    j,k=v["year"],v["col"]
    require(v["header"]["row"]==-1 and h[k]==v["field"] and h[j].casefold() in ("year","season")
            and len([s for s in h if year_check.key(s)==year_check.key(h[k])])==1,"column")
    years=Counter(r[j]["text"].strip() for r in rows)
    codes=Counter(year_check.key(r[k]["text"]) for r in rows)
    calendar={}
    for e in v["rows"]:
        require(type(e["row"])==int and 0<=e["row"]<len(rows),"missing row")
        fields=same(e["raw"],rows[e["row"]],"Td")
        code=year_check.key(fields[k])
        require(fields[j]==str(e["y"]) and fields[k]==e["text"] and years[fields[j]]==codes[code]==1
                and 1<=len(fields[k])<=90 and code and code not in annual.EMPTY,"broken conditions")
        calendar[e["y"]]=e["text"]
    require(list(calendar)==[r["y"] for r in v["rows"]]==sorted(calendar),"duplicate or order drift")
    return year_check.task_checks(calendar)


def pairs(x):
    def fields(row):
        return tuple(" ".join(s.casefold().split()) for s in year_check.parse(row["raw"]))
    header=fields(x["header"])
    return {(header,fields(row)) for row in x["rows"]}


def audit(root,capture=False):
    folder=root/"private/tab"
    samples=read(folder/"sequences.json")
    log=read(root/"checks/tabel.json")
    previous=read(root/"private/annual/sequences.json")
    require(frames.key(previous)==log["previous"]==year_check.LOCK
            and frames.key(samples)==log["records"],"changed set")
    seen=annual.prior(root)
    displayed=set()
    for x in previous:
        displayed.update(pairs(x))
        seen.update(queries.titles(x["title"]))
    require(frames.key(sorted(seen))==log["prior"],"earlier exposures")
    pick={r["i"]:r for r in samples}
    require(len(pick)==len(samples)==len({r["page"] for r in samples}),"reused page")
    receipt=Counter()
    with (folder/"tables.json.gz").open("rb") as f:
        require(file_digest(f,"sha256").hexdigest()==log["input"]==tabel.PIN,"checksum")
        f.seek(0)
        with gzip.GzipFile(fileobj=f) as z:
            for i,line in enumerate(z):
                if i not in pick:
                    continue
                item=pick.pop(i)
                receipt.update(confirm(item,line))
                ids=queries.titles(item["title"])
                rows=pairs(item)
                require(ids.isdisjoint(seen) and rows.isdisjoint(displayed),"reuse")
                displayed.update(rows)
                seen.update(ids)
    require(not pick and len(samples)==log["counts"]["kept"] and receipt["years"]==log["visible"]
            and receipt["overlap"]==log["overlapping"] and receipt["private"]==log["private"],"omission")
    result=dict(receipt,pages=len(samples),pin=log["records"])
    audited(root/"checks/tabel-check.json",result,capture)
    print(result)


if __name__=="__main__":
    audit(Path(os.environ["P516_SUPPLY"]),sys.argv[1:]==["capture"])
