"""Literal-only intake for question maps and independent fidelity opinions."""
from datetime import datetime,timezone
from pathlib import Path
from hashlib import sha256
import sys
import json
import re


def need(x,msg):
    if not x:
        raise ValueError(msg)


def parse(stage,data,count):
    rows=json.loads(data)
    need(type(rows) is list and len(rows)==count,"one object per row")
    for n,r in enumerate(rows,1):
        msg=f"row {n}"
        need(type(r) is dict,msg)
        if stage=="review":
            need(set(r)=={"vote","why"} and r["vote"] in ("V","F","U"),msg+": V F or U")
        elif set(r)!={"skip"}:
            need(set(r)=={"steps","relation","subject","scope","why","output"},msg+": wrong columns")
            q=r["steps"]
            need(type(q) is list and len(q)==2 and all(type(t) is str and t.strip() for t in q)
                 and "#" not in q[0] and re.findall(r"#\d*",q[1])==["#1"],msg+": check both steps")
        need(all(type(value) is str and value.strip() for key,value in r.items() if key!="steps"),
             msg+": nonempty strings only")
    return rows


def save(path,data):
    with path.open("xb") as f:
        f.write(data)
    path.chmod(0o400)
    return sha256(data).hexdigest()


def run(p,args):
    item=json.loads((p/"task.json").read_bytes())
    if args==["show"]:
        for i,r in enumerate(item["rows"],1):
            print(i,json.dumps({k:v for k,v in r.items() if k!="id"},ensure_ascii=False))
        return
    need(args in (["check"],["seal"]) and not (p/"sealed.json").exists(),"check or seal first time only")
    h=p/"attempts"
    h.mkdir(mode=0o700,exist_ok=True)
    path=h/f"{1+len(list(h.glob('*.raw'))):03d}"
    raw=(p/"work.json").read_bytes()
    meta={"sha":save(path.with_suffix(".raw"),raw),"time":datetime.now(timezone.utc).isoformat(),"cmd":args[0]}
    try:
        items=parse(item["stage"],raw,len(item["rows"]))
    except ValueError as exc:
        save(path.with_suffix(".json"),json.dumps(dict(meta,error=str(exc))).encode())
        raise
    save(path.with_suffix(".json"),json.dumps(dict(meta,n=len(items))).encode())
    print("rows",len(items))
    if args[0]=="seal":
        print("SHA256",save(p/"sealed.json",raw))


if __name__=="__main__":
    try:
        run(Path(__file__).resolve().parent,sys.argv[1:])
    except ValueError as exc:
        raise SystemExit(str(exc))
