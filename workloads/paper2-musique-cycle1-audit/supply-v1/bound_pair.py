"""Controlled paired record decisions. Python standard library only."""
from collections import Counter
from hashlib import sha256
from pathlib import Path
from sys import argv
import json

MISSING=object()
KINDS=("absent","abstain","shape","unknown","type","link","subject","condition","exact")


def require(condition,message):
    if not condition:
        raise ValueError(message)


def strict(pairs):
    obj=dict(pairs)
    require(len(obj)==len(pairs),"duplicate JSON key")
    return obj


def finite(token):
    raise ValueError(f"bad constant {token}")


def line(raw):
    return json.loads(raw,object_pairs_hook=strict,parse_constant=finite)


def parse(lines):
    by_id={}
    for raw in lines:
        v=line(raw)
        require(isinstance(v,dict) and set(v)=={"id","choice"} and type(v["id"]) is str,
                "submission envelope")
        require(v["id"] not in by_id,"duplicate submission")
        by_id[v["id"]]=v["choice"]
    return by_id


def evaluate(records,ref,choice):
    """Return mutually exclusive status, first-slot success and grounded value (if present)."""
    if choice is MISSING: return "absent",0,None
    if choice is None: return "abstain",0,None
    if type(choice)!=list or len(choice)!=2 or any(type(k)!=str for k in choice):
        return "shape",0,None
    x,y=choice
    start=int(x==ref[0])
    if x not in records or y not in records: return "unknown",start,None
    a,b=records[x],records[y]
    if "place" not in a or "year" not in b: return "type",start,None
    if a["key"]!=b["key"]: return "link",start,None
    value=b["population"]
    if not start: return "subject",0,value
    return "exact" if y==ref[1] else "condition",start,value


def report(entries,keys,submitted):
    lookup={r["id"]:r["input"] for r in entries}
    ids={k["id"] for k in keys}
    require(len(keys)==len(ids)==len(lookup)==len(entries) and lookup.keys()==ids,"duplicate or missing row")
    require(set(submitted)<=ids,"foreign submission")
    worlds=[Counter(dict.fromkeys(KINDS,0)) for i in (0,1)]
    together={}
    for k in keys:
        ix=k["id"]
        docs=lookup[ix]["records"]
        ref=k["ref"]
        require(evaluate(docs,ref,ref)==("exact",1,k["value"]),"inconsistent reference")
        state,start,value=evaluate(docs,ref,submitted.get(ix,MISSING))
        exact=int(state=="exact")
        require(exact==(value==k["value"]),"answer and location disagree")
        w=int(k["flip"])
        counts=worlds[w]
        counts.update((state,))
        counts["cases"]+=1
        counts["first"]+=start
        counts["copied"]+=value is not None
        counts["credit_sum"]+=(start+exact)/2
        pair=together.setdefault((k["display"],k["z"]),{})
        require(w not in pair,"duplicated world")
        pair[w]=(exact,start)
    require(all(v.keys()=={0,1} for v in together.values()),"missing twin")
    paired=Counter(cases=len(together),exact_both=0,first_both=0)
    for pair in together.values():
        (a,b),(c,d)=pair[0],pair[1]
        paired.update({"exact_both":a*c,"first_both":b*d,f"exact_{a}{c}":1})
    return dict(original=worlds[0],swapped=worlds[1],matched=paired)


def verified(folder):
    meta=line((folder/"manifest.json").read_bytes())
    data=[]
    for f in ("requests.jsonl","private-references.jsonl"):
        b=(folder/f).read_bytes()
        require(meta["files"][f]==sha256(b).hexdigest(),"source hash "+f)
        rows=[line(s) for s in b.splitlines()]
        require(len(rows)==meta["cases"],"row count "+f)
        data.append(rows)
    return data


if __name__=="__main__":
    if len(argv)!=3:
        raise SystemExit("usage: python3 -B bound_pair.py CORPUS ANSWERS.jsonl")
    with open(argv[2],"rb") as f:
        answers=parse(f)
    score=report(*verified(Path(argv[1])),answers)
    print(json.dumps(score,indent=2,sort_keys=True))
