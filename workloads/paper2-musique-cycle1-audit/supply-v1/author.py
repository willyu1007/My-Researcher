"""Isolated article handoff. Mechanical checks cannot decide whether a fact is supported."""
import hashlib
import json
import re
import sys
import unicodedata
from datetime import datetime, timezone
from pathlib import Path


def require(test, msg):
    if not test:
        raise ValueError(msg)


def clean(s):
    require(type(s) is str and s.strip(),"expected a nonempty string")
    return " ".join(unicodedata.normalize("NFC",s).casefold().split())


def years(s):
    return {x for x in re.findall(r"\b\d{4}\b",s) if 1500<=int(x)<=2026}


def find(text,sub):
    pos=text.find(sub)
    require(bool(sub.strip()) and pos!=-1 and pos==text.rfind(sub),f"not a unique literal {sub!r}")
    return pos


def proof(doc,item,kind):
    require(type(item) is list and len(item)==(3 if kind=="a" else 4),f"{kind} arity")
    pid, excerpt, *rest = item
    require(type(pid) is int and 1<=pid<=len(doc["pool"]),f"{kind} source number")
    require(all(type(z) is str and z.strip() for z in item[1:]),"blank excerpt, year or value")
    year=rest[-1]
    value=rest[0]
    require(year in years(excerpt) and year.strip()==year,"year must be written in the excerpt")
    body = doc["pool"][pid-1]
    base=find(body,excerpt)
    def locate(text,pos):
        return [f"d{pid:02}","body",pos,pos+len(text),text]
    return dict(quote=locate(excerpt,base),value=locate(value,base+find(excerpt,value)),
                year=locate(year,base+find(excerpt,year)))


def parse(docs,raw,partial=False):
    data = json.loads(raw)
    require(type(data) is list and len(data)<=len(docs) and (partial or len(docs)==len(data)),
            "one array item per source row, in the same order")
    items=[]
    for i,(doc,x) in enumerate(zip(docs,data),1):
        try:
            require(type(x) is dict,"object expected")
            if set(x)=={"skip"}:
                clean(x["skip"])
                items.append(dict(id=doc["id"],skip=x["skip"]))
                continue
            require(set(x)=={"q","bridge","target","a","b","x","why"},"missing or extra field")
            q,bridge,target,why=[clean(x[k]) for k in ("q","bridge","target","why")]
            require(re.findall(r"#\d+",target)==["#1"] and "#" not in (q+bridge),"step 2 requires #1")
            evidence={name:proof(doc,x[name],name) for name in ("a","b","x")}
            a,b,r=[evidence[k] for k in ("a","b","x")]
            require(a["quote"][0]!=b["quote"][0],"separate bridge and target paragraphs required")
            require(a["year"][-1]==b["year"][-1]!=r["year"][-1],"dates do not form a contrast")
            require(clean(b["value"][-1])!=clean(r["value"][-1]),"same value")
            for text in (q,bridge,target):
                require(a["year"][-1] not in text,"requested year leaked")
                require(not re.search(r"(?<!\w)"+re.escape(clean(b["value"][-1]))+r"(?!\w)",text),
                        "step 2 value leaked")
            items.append(dict(id=doc["id"],question=x["q"],steps=[x["bridge"],x["target"]],
                              why=x["why"],proof=evidence))
        except ValueError as e:
            raise ValueError(f"row {i}: {e}") from None
    return items


def encoded(x):
    return (json.dumps(x,ensure_ascii=False,separators=(",",":"),allow_nan=False)+"\n").encode()


def save(p,data):
    with p.open("xb") as f:
        f.write(data)
    p.chmod(0o400)
    return hashlib.sha256(data).hexdigest()


def run(root,args):
    docs=json.loads((root/"articles.json").read_bytes())
    if args and args[0]=="show":
        for n in map(int,args[1:]):
            require(1<=n<=len(docs),"unknown row")
            r = docs[n-1]
            print("Row",n,"of",len(docs),r["title"],"|",r["category"])
            for i,body in enumerate(r["pool"],1):
                print(i,"|",body)
        return
    require(args in (["check"],["seal"]),"show N ... | check | seal")
    require(not (root/"sealed.json").exists(),"already sealed")
    raw=(root/"work.json").read_bytes()
    history=root/"attempts"
    history.mkdir(mode=0o700,exist_ok=True)
    n=1+len(list(history.glob("*.raw")))
    path=history/f"{n:03}"
    meta=dict(stamp=datetime.now(timezone.utc).isoformat(),operation=args[0],
              digest=save(path.with_suffix(".raw"),raw))
    try:
        items=parse(docs,raw.decode(),partial=args[0]=="check")
    except ValueError as exc:
        save(path.with_suffix(".json"),encoded(dict(meta,error=str(exc))))
        raise
    save(path.with_suffix(".json"),encoded(dict(meta,rows=len(items))))
    print("rows",len(items),"of",len(docs))
    if args[0]=="seal":
        print("SHA256",save(root/"sealed.json",encoded(items)))


if __name__=="__main__":
    try:
        run(Path(__file__).resolve().parent,sys.argv[1:])
    except ValueError as exc:
        raise SystemExit(str(exc))
