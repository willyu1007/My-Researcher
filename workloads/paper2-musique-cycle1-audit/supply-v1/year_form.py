"""Packet-local checks. Accept exact copies and abstentions. No answer key or training data."""
from collections import Counter
from datetime import datetime,timezone
from hashlib import sha256
from pathlib import Path
import json,re,sys

SETS=("bound1","bound2","free1","free2")


def require(ok,error):
    if not ok:
        raise ValueError(error)


def stamp():
    return datetime.now(timezone.utc).isoformat()


def bag(s):
    return Counter(re.findall(r"[^\W_]+",s.casefold()))


def parse_offer(values):
    require(type(values)==dict and set(values)==set(SETS),"four named groups required")
    for name,u in values.items():
        if type(u)==dict:
            require(set(u)=={"skip"} and type(u["skip"])==str and 4<=len(u["skip"].strip())<=300,name+" skip")
            continue
        require(type(u)==list and len(u)==4 and all(type(q)==str and 10<=len(q.strip())<=320 and
                "\n" not in q and len(bag(q))>=3 for q in u) and len(set(u))==4,name+" needs four distinct short phrases")
        if name.startswith("bound"):
            require(all(bag(q)==bag(u[0]) for q in u),name+" has unequal word counts")
    return values


def interpret(values,n):
    require(type(values)==list and len(values)==n and all(v in ("-2","-1","+1","+2","?") for v in values),
            "one string for each item")
    return values


def answer(rows,j,k,reply):
    if reply=="?":
        return reply
    require(type(reply)==list and len(reply)==6 and all(type(v)==str for v in reply),"six strings or ?")
    a,yr,b,word,c,rival=reply
    require(a in rows and yr==rows[a][j],"copy year of indicated anchor exactly")
    require(b in rows and word==rows[b][k],"copy entry of indicated target exactly")
    require((c==rival=="") or (c in rows and rival==rows[c][k]),"rival has to be an exact copy")
    return reply


def parse(task,data):
    out=json.loads(data)
    if task["kind"]=="author":
        return parse_offer(out)
    if task["kind"]=="read":
        return interpret(out,len(task["texts"]))
    require(task["kind"]=="lookup" and type(out)==list and len(out)==len(task["cases"]),"one answer per case")
    for i,(q,row) in enumerate(zip(task["cases"],out),1):
        try:
            answer(q["rows"],q["year_index"],q["field_index"],row)
        except ValueError as e:
            raise ValueError(f"row {i} / {e}")
    return out


def main():
    path=Path(".")
    cmd=sys.argv[1]
    task=json.loads((path/"task.json").read_bytes())
    if cmd=="show":
        key="cases" if task["kind"]=="lookup" else "texts"
        ids=[int(sys.argv[2])] if len(sys.argv)>2 else range(1,len(task[key])+1)
        for i in ids:
            print(i,json.dumps(task[key][i-1],ensure_ascii=False))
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
