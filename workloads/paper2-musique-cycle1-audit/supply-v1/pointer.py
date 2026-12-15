"""Record literal roles around a submitted occurrence without changing it."""
from datetime import datetime,timezone
from pathlib import Path
from hashlib import sha256
import json
import sys

if not Path(__file__).with_name("reader.py").is_file():
    sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"code-v2/agent-review"))
import reader


def need(condition,reason):
    if not condition:
        raise ValueError(reason)


def display(case,pin):
    need(type(pin) is list and len(pin)==5,"expected a single submitted occurrence")
    p,f,a,b,s=pin
    need(p in case["pool"] and f=="body" and type(a) is type(b) is int,"invalid location")
    source=case["pool"][p]
    need(0<=a<b<=len(source[f]) and source[f][a:b]==s,"changed occurrence")
    refs=[[p,k,0,len(source[k]),source[k]] for k in ("title","body") if source[k]]
    return dict(pins=dict(value=pin),refs=refs)


def bind(case,pin,item):
    if pin is None:
        need(item is None,"need null for an omitted step")
        return {"type":"absent"}
    claim=display(case,pin)
    p=pin[0]
    need(type(item) is dict,"missing object for submitted span")
    if set(item)=={"missing"}:
        return dict(type="unattributed",why=reader.text(item["missing"]),pin=pin)
    need(set(item)=={"s","r","c"},"roles s r c only")
    def locate(spec):
        if spec=="@title":
            spec=reader.T
        elif type(spec) is not str:
            need(type(spec) is list and len(spec)==3 and spec[0] in ("body","title") and
                 type(spec[2]) is int and spec[2]>=1,"use [field,literal,occurrence]")
            spec=(p,*spec)
        return reader.locate(case,p,spec)
    for role,full in (("s","subject"),("r","relation"),("c","scope")):
        need(type(item[role]) is list,"need a list for "+role)
        claim["pins"][full]=[locate(z) for z in item[role]]
    need(claim["pins"]["subject"] and any(r[1]=="body" for r in claim["pins"]["relation"]),
         "need a fixed argument and body predicate")
    return dict(type="tagged",claim=claim)


def objects(pairs):
    need(len(dict(pairs))==len(pairs),"duplicate key")
    return dict(pairs)


def parse(cases,rows,raw):
    answers=json.loads(raw,object_pairs_hook=objects)
    need(type(answers) is list and len(answers)==len(rows)==len(cases),"one row for every case")
    out=[]
    for i,(c,r,labels) in enumerate(zip(cases,rows,answers,strict=True),1):
        need(r["id"]==c["id"] and type(labels) is list and len(labels)==len(c["steps"])==
             len(r["pins"])==2,f"row {i}: need two slots")
        items=[]
        for j,(pin,x) in enumerate(zip(r["pins"],labels,strict=True),1):
            try:
                items.append(bind(c,pin,x))
            except ValueError as e:
                raise ValueError(f"row {i} slot {j}: {e}") from e
        out.append(dict(id=c["id"],steps=items))
    return out


def save(path,data):
    with path.open("xb") as f:
        f.write(data)
    path.chmod(0o400)
    return sha256(data).hexdigest()


def run(p,args):
    cases,rows=[json.loads((p/name).read_bytes()) for name in ("cases.json","pins.json")]
    if args[:1]==["show"]:
        need(len(args)>1,"show N [N ...]")
        for s in args[1:]:
            i=int(s)-1
            need(0<=i<len(cases),"bad row number")
            c,r=cases[i],rows[i]
            print("ROW",i+1,c["question"])
            for n,(q,pin) in enumerate(zip(c["steps"],r["pins"],strict=True),1):
                print("Step",n,q,"\nValue",json.dumps(pin,ensure_ascii=False))
                if pin:
                    print("Source",pin[0],json.dumps(c["pool"][pin[0]],ensure_ascii=False))
        return
    need(args in (["check"],["seal"]) and not (p/"sealed.json").exists(),"check or seal first time only")
    h=p/"attempts"
    h.mkdir(mode=0o700,exist_ok=True)
    path=h/f"{1+len(list(h.glob('*.raw'))):03d}"
    raw=(p/"work.json").read_bytes()
    meta={"sha":save(path.with_suffix(".raw"),raw),"time":datetime.now(timezone.utc).isoformat(),"cmd":args[0]}
    try:
        items=parse(cases,rows,raw)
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
