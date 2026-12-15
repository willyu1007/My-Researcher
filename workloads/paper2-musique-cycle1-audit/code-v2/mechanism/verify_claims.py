"""Offline, literal-only semantic review. No reference, reader rationale or score input."""
from datetime import datetime, timezone
from pathlib import Path
import ast
import json
import sys

from reader import compact, save


def anonymous(c, submission):
    claims = []
    if submission["id"] != c["id"] or len(submission["steps"]) != len(c["steps"]):
        raise ValueError("wrong draft")
    for item in submission["steps"]:
        b = item["accepted"]
        if item["incompatible"] or len(b) != int(item["s"]=="S"):
            raise ValueError("one or zero assertions per step required")
        claims.append(dict(pins=b[0]["pins"],refs=b[0]["refs"]) if b else None)
    return dict(id=c["id"],claims=claims)


def parse(cases, claims, source, *, partial=False):
    result = {}
    try:
        statements = ast.parse(source).body
    except SyntaxError as err:
        raise ValueError(f"line {err.lineno}: {err.msg}") from None
    for line in statements:
        call = line.value if isinstance(line,ast.Expr) else None
        if not (isinstance(call,ast.Call) and isinstance(call.func,ast.Name)
                and call.func.id=="mark" and not call.keywords and len(call.args)==3
                and all(isinstance(x,ast.Constant) for x in call.args)):
            raise ValueError(f"use literal mark(row, votes, reason) at line {line.lineno}")
        n,votes,why = [x.value for x in call.args]
        if type(n) is not int or n in result or not 1 <= n <= len(cases):
            raise ValueError(f"unknown or duplicate row {n}")
        c, a = cases[n-1],claims[n-1]
        if a["id"] != c["id"] or len(a["claims"]) != len(c["steps"]):
            raise ValueError("misaligned assertions")
        if not (type(votes) is str and len(votes)==len(c["steps"])
                and all(v in ("-" if b is None else "VLXFU") for v,b in zip(votes,a["claims"]))
                and type(why) is str and why.strip()):
            raise ValueError(f"row {n}: one letter per step, dash only for absent assertions, give reasons")
        result[n] = dict(id=c["id"],votes=votes,why=why)
    if not partial and len(result)!=len(cases):
        raise ValueError("missing rows")
    return [result[k] for k in sorted(result)]

def sources(base):
    return [json.loads((base/f).read_bytes()) for f in ("cases.json","claims.json")]


def encoded(rows):
    return "".join(compact(r)+"\n" for r in rows).encode()


def run(base,args):
    cases,claims=sources(base)
    if args and args[0]=="show":
        for i in map(int,args[1:]):
            if not 1 <= i <= len(cases):
                raise ValueError("bad row")
            c = cases[i-1]
            print("Row", i,"of",len(cases),c["question"])
            for k,q in enumerate(c["steps"],1):
                print(k,q)
            for k,row in c["pool"].items():
                print(k,"|",row["title"],"|",row["body"])
            for k,b in enumerate(claims[i-1]["claims"],1):
                print("Claim",k,compact(b) if b else "no assertion")
        return
    target=base/"return.jsonl"
    if target.exists() or args not in (["check"],["seal"]):
        raise ValueError("already sealed or bad command")
    raw=(base/"work.txt").read_bytes()
    history=base/"attempts"
    history.mkdir(mode=0o700,exist_ok=True)
    seq=f"{1+len(list(history.glob('*.txt'))):04d}"
    meta = dict(operation=args[0],time=datetime.now(timezone.utc).isoformat(),
                sha256=save(history/(seq+".txt"),raw))
    try:
        rows=parse(cases,claims,raw.decode(),partial=args==["check"])
    except ValueError as e:
        save(history/(seq+".json"),compact(dict(meta,error=str(e))).encode())
        raise
    save(history/(seq+".json"),compact(dict(meta,valid_rows=len(rows))).encode())
    print("Accepted rows",len(rows),"of",len(cases))
    if args==["seal"]:
        print("SHA256",save(target,encoded(rows)))


def inspect(base, pins):
    from chain import inputs, digest, require
    require(inputs(base)==pins,"changed review input")
    cases,claims=sources(base)
    events=[]
    files=sorted((base/"attempts").glob("*.txt"))
    require(files and len(files)==len(list((base/"attempts").glob("*.json"))),"absent attempts")
    for j,f in enumerate(files,1):
        meta=json.loads(f.with_suffix(".json").read_bytes())
        raw=f.read_bytes()
        require(f.stem==f"{j:04d}" and digest(raw)==meta["sha256"],"modified attempt")
        require(meta["operation"] in ("seal","check"),"unknown operation")
        try:
            rows=parse(cases,claims,raw.decode(),partial=meta["operation"]=="check")
        except ValueError as e:
            require(meta.get("error")==str(e),"error mismatch")
        else:
            require(not meta.get("error") and len(rows)==meta["valid_rows"],"changed parsing")
            require(meta["operation"]!="seal" or j==len(files),"earlier seal")
        events.append(meta)
    require(meta["operation"]=="seal" and not meta.get("error"),"not sealed")
    require((base/"work.txt").read_bytes()==raw and (base/"return.jsonl").read_bytes()==encoded(rows),
            "changed after seal")
    return dict(records=rows,sha256=digest(encoded(rows)),inputs=pins,attempts=len(files),
                edits=len({x["sha256"] for x in events})-1,blocked_checks=sum("error" in x for x in events),
                first_checked=events[0]["time"],sealed=meta["time"],event_hash=digest(encoded(events)))


if __name__ == "__main__":
    try:
        run(Path(__file__).resolve().parent,sys.argv[1:])
    except ValueError as e:
        raise SystemExit(str(e))
