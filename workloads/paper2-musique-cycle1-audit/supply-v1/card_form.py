"""Literal transcription checks for one folder only. No reference data."""
from pathlib import Path
from datetime import datetime,timezone
from hashlib import sha256
import sys,json


def require(ok,e):
    if not ok:
        raise ValueError(e)


def parse(tasks,raw):
    try:
        data=json.loads(raw)
    except ValueError:
        raise ValueError("invalid JSON array")
    require(type(data)==list and len(data)==len(tasks),"one reply per item")
    for j,(case,d) in enumerate(zip(tasks,data),1):
        rows=case["cards"]
        if d in ("D","M","A","W","?"):
            continue
        require(type(d)==list and len(d)==7 and all(type(z)==str for z in d),f"{j} shape")
        a,b,c,e,f,g,h=d
        require(a!=c and a in rows and c in rows,f"{j} references")
        require(b in rows[a].values() and e in rows[c].values(),f"{j} literal copy")
        if f==g==h=="":
            continue
        require(f not in (a,c) and f in rows and g in rows[f].values(),f"{j} alternative copy")
        require(h.strip() and h in case["question"],f"{j} condition copy")
    return data


def main():
    tasks=json.loads(Path("tasks.json").read_bytes())
    cmd=sys.argv[1]
    if cmd=="show":
        for j in list(map(int,sys.argv[2:])) or list(range(1,len(tasks)+1)):
            require(1<=j<=len(tasks),"invalid item")
            print(j,json.dumps(tasks[j-1],ensure_ascii=False))
        return
    require(cmd in ("check","seal") and not Path("sealed.json").exists(),"closed or invalid")
    data=Path("work.json").read_bytes()
    desk=Path("attempts")
    desk.mkdir(mode=0o700,exist_ok=True)
    n=len(list(desk.glob("*.raw")))+1
    info=dict(cmd=cmd,time=datetime.now(timezone.utc).isoformat(),digest=sha256(data).hexdigest())
    with (desk/f"{n:03}.raw").open("xb") as f:
        f.write(data)
    try:
        parse(tasks,data)
        if cmd=="seal":
            require(n>1 and (desk/f"{n-1:03}.raw").read_bytes()==data,"check this version first")
    except ValueError as e:
        info["error"]=str(e)
    with (desk/f"{n:03}.json").open("x") as f:
        json.dump(info,f)
    if "error" in info:
        raise SystemExit(info["error"])
    if cmd=="seal":
        with Path("sealed.json").open("xb") as f:
            f.write(data)
    print(cmd,info["digest"])


if __name__=="__main__":
    main()
