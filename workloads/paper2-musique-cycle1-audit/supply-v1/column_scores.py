"""Score two-record choices in four hypothetical views. No third-party dependencies."""
import json,sys
from collections import Counter
from pathlib import Path

from bound_pair import MISSING,parse,require,verified


def measure(docs,ref,choice):
    if choice is MISSING: return "absent",0,None
    if choice is None: return "abstain",0,None
    if type(choice)!=list or len(choice)!=2 or any(type(x)!=str for x in choice):
        return "shape",0,None
    a,b=choice
    first=int(a==ref[0])
    if a not in docs or b not in docs: return "unknown",first,None
    if "property" not in docs[a] or "selector" not in docs[b]: return "type",first,None
    if docs[a]["key"]!=docs[b]["key"]: return "link",first,None
    v=docs[b]["value"]
    if not first: return "property",0,v
    return ("exact" if b==ref[1] else "condition"),first,v


def score(entries,keys,answers):
    lookup={r["id"]:r["input"]["records"] for r in entries}
    ids={k["id"] for k in keys}
    require(len(ids)==len(keys)==len(entries)==len(lookup) and lookup.keys()==ids,"bad linkage")
    require(set(answers)<=ids,"foreign submission")
    results={}
    states="absent abstain shape unknown type link property condition exact"
    counts=[Counter(dict.fromkeys(states.split(),0)) for _ in range(4)]
    for k in keys:
        ix=k["id"]
        docs=lookup[ix]
        ref=k["ref"]
        require(measure(docs,ref,ref)==("exact",1,k["value"]),"bad reference")
        status,start,value=measure(docs,ref,answers.get(ix,MISSING))
        exact=int(status=="exact")
        require(exact==(value==k["value"]),"nonunique value")
        group=results.setdefault(k["source"],{})
        w=k["world"]
        require(type(w) is int and 0<=w<4 and w not in group,"duplicate view")
        group[w]=exact,start
        c=counts[w]
        c[status]+=1
        c.update(dict(cases=1,first=start,copied=int(value is not None),credit_sum=(start+exact)/2))
    paired=Counter(cases=len(results),exact_all=0,first_all=0)
    for group in results.values():
        require(len(group)==4,"missing view")
        a,b=zip(*group.values(),strict=True)
        paired["exact_all"]+=all(a)
        paired["first_all"]+=all(b)
        paired["exact_on_"+str(sum(a))]+=1
    return dict(worlds=counts,paired=paired)


if __name__=="__main__":
    if len(sys.argv)!=3: raise SystemExit("usage: python3 -B column_scores.py CORPUS ANSWERS.jsonl")
    with open(sys.argv[2],"rb") as f:
        submissions=parse(f)
    print(json.dumps(score(*verified(Path(sys.argv[1])),submissions),indent=2,sort_keys=True))
