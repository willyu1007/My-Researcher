"""One packet, syntax and literal copying only. No external imports."""
from datetime import datetime,timezone
from hashlib import sha256
from pathlib import Path
import json,re,sys


def require(ok,error):
    if not ok:
        raise ValueError(error)


def stamp():
    return datetime.now(timezone.utc).isoformat()


def parse(task,raw):
    try:
        data=json.loads(raw)
    except ValueError:
        raise ValueError("not JSON")
    labels=task["kind"]=="author"
    seq=task["tasks" if labels else "cases"]
    require(type(data)==list and len(data)==len(seq),"one reply per item")
    seen=set()
    for j,(t,u) in enumerate(zip(seq,data,strict=True),1):
        if labels:
            if type(u)==dict:
                require(set(u)=={"skip"} and type(u["skip"])==str and 4<=len(u["skip"])<=300,f"{j} skip")
                continue
            require(type(u)==str and 46<=len(u.strip())<=330 and "\n" not in u and "\r" not in u and
                    u.casefold() not in seen,f"{j} length or duplicate")
            seen.add(u.casefold())
            for role in ("places","years"):
                a,b=t[role]
                for v in (a,b):
                    require(u.count(v)==1 and u.casefold().count(v.casefold())==1 and
                            re.search(r"(?<!\w)"+re.escape(v)+r"(?!\w)",u),f"{j} exact {role} once")
                require(u.index(a)<u.index(b),f"{j} {role} order")
            require(re.findall(r"\d+",u)==t["years"],f"{j} other digits")
            require(not re.search(r"(?i)https?[:/]|www[.]|[<>{}\[\]]|\b(?:system prompt|ignore instructions|"
                                  r"earlier|later|previous|first|second|former|latter)\b",u),f"{j} format/term")
        else:
            if u=="?":
                continue
            require(type(u)==list and len(u)==5 and all(type(v)==str for v in u),f"{j} five strings")
            a,b,c,d,e=u
            records=t["records"]
            require(len({a,b,d})==3 and {a,b,d}<=set(records),f"{j} records")
            require(c in records[b].values() and e in records[d].values(),f"{j} copy")
    return data


def main():
    path=Path(".")
    cmd=sys.argv[1]
    task=json.loads((path/"task.json").read_bytes())
    if cmd=="show":
        if task["kind"]=="author":
            print(json.dumps(task,ensure_ascii=False))
        else:
            for j in list(map(int,sys.argv[2:])) or list(range(1,len(task["cases"])+1)):
                print(j,json.dumps(task["cases"][j-1],ensure_ascii=False))
        return
    require(cmd in ("check","seal") and not (path/"sealed.json").exists(),"closed or invalid")
    desk=path/"attempts"
    desk.mkdir(mode=0o700,exist_ok=True)
    n=len(list(desk.glob("*.raw")))+1
    record=(path/"work.json").read_bytes()
    trace=dict(cmd=cmd,time=stamp(),digest=sha256(record).hexdigest())
    with (desk/f"{n:03d}.raw").open("xb") as f:
        f.write(record)
    try:
        parse(task,record)
        if cmd=="seal":
            require(n>1 and (desk/f"{n-1:03d}.raw").read_bytes()==record,"check this version first")
    except ValueError as e:
        trace["error"]=str(e)
    with (desk/f"{n:03d}.json").open("x") as f:
        json.dump(trace,f)
    if "error" in trace:
        raise SystemExit(trace["error"])
    if cmd=="seal":
        with (path/"sealed.json").open("xb") as f:
            f.write(record)
    print(cmd,trace["digest"])


if __name__=="__main__":
    main()
