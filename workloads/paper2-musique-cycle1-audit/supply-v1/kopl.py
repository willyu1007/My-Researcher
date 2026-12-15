"""Two source-bearing steps in KQA Pro. No execution of source scripts or target answer access."""
from collections import defaultdict,Counter
from datetime import date
from decimal import Decimal
from pathlib import Path
from hashlib import file_digest
import json,os,re,sys

import annual,frames,queries,hotpot,year_packets
from reading import SAFETY
from collect import read,audited
from public_sample import require,sha

PINS={"kb":"04da7408320c5cb7023c44372cce32846d56d369d8865d2e61a18c3956661a7c",
      "train":"e9fbe4c1cdf207aac83ae0d5e4a1a53a9965a2b13b403de699ca6d5dae6e4510"}
PATHS={("FindAll","FilterStr"):"string",("Find","Relate"):"relation"}


class Drop(ValueError):
    pass


def guard(ok,label):
    if not ok:
        raise Drop(label)


def spelled(raw):
    s=raw["type"]
    v=raw["value"]
    u=raw.get("unit","1")
    if s=="date":
        t=str(v).replace("/","-")
        if not re.fullmatch(r"\d{4}-\d\d?-\d\d?",t):
            return None
        try:
            t=date(*map(int,t.split("-")))
        except ValueError:
            return None
        return s,u,t.isoformat()
    if s=="quantity":
        return s,u,Decimal(str(v))
    if s=="year":
        return s,u,int(v)
    require(s=="string" and isinstance(v,str),"unexpected data type")
    return s,u,v


def equal(q,raw):
    # Only exact strings or typed literals with the same value.
    z=spelled(raw)
    if z is None:
        return False
    s,u,t=z
    if s=="quantity":
        digits,sep,unit=q.partition(" ")
        return bool(re.fullmatch(r"[+-]?\d+(?:\.\d+)?",digits)) and (
            unit if sep else "1")==u and Decimal(digits)==t
    if s=="date":
        return spelled(dict(type="date",value=q))==z
    if s=="year":
        return bool(re.fullmatch(r"-?\d+",q)) and int(q)==t
    return q==t


def mentions(question,s):
    def words(z):
        return " "+" ".join(re.findall(r"[^\W_]+",z.casefold()))+" "
    return words(s) in words(question)


def safe(s):
    return bool(s.strip()) and len(s)<=650 and not any(ord(c)<32 or c in "<>" for c in s) and not SAFETY.search(s)


def values(s):
    if isinstance(s,list):
        for y in s:
            yield from values(y)
    elif isinstance(s,dict):
        for y in s.values():
            yield from values(y)
    else:
        yield str(s)


def branch(path):
    return PATHS.get(path[:2]) if path[2:]==("FilterConcept","QueryAttrQualifier") else None


def attribute_options(subject,key,q,value):
    allattr=subject["attributes"]
    pool=[(i,r) for i,r in enumerate(allattr) if r["key"]==key]
    correct=[(i,r) for i,r in pool if equal(value,r["value"])]
    guard(len(correct)==1,"target_count")
    hits=Counter(spelled(r["value"]) for i,r in pool)
    def choice(i,r):
        z=r["qualifiers"].get(q,[])
        return dict(pos=i,field=key,given=r["value"],output=q,result=z[0]) if len(z)==1 else None
    target=choice(*correct[0])
    guard(target is not None,"target_qualifier")
    start,answer=spelled(target["given"]),spelled(target["result"])
    guard(start and answer,"target_type")
    rivals=[]
    for i,r in pool:
        u=choice(i,r)
        if not u:
            continue
        a,b=spelled(u["given"]),spelled(u["result"])
        if a and b and a[:2]==start[:2] and b[:2]==answer[:2] and a!=start and b!=answer and hits[a]==1:
            rivals.append(u)
    guard(rivals,"rival")
    return target,rivals


class Index:
    def __init__(self,kb):
        self.kb=kb
        self.named=defaultdict(list)
        self.filters=defaultdict(list)
        self.types={}
        for e,r in kb["entities"].items():
            self.named[r["name"]].append(e)
            for i,t in enumerate(r["attributes"]):
                if t["value"]["type"]=="string":
                    self.filters[t["key"],t["value"]["value"]].append((e,i))

    def isa(self,e):
        if e not in self.types:
            todo=list(self.kb["entities"][e]["instanceOf"])
            found=set()
            while todo:
                t=todo.pop()
                if t not in found:
                    found.add(t)
                    todo.extend(self.kb["concepts"][t]["instanceOf"])
            self.types[e]={self.kb["concepts"][v]["name"] for v in found}
        return self.types[e]

    def resolve(self,i,item):
        e=self.kb["entities"]
        steps=item["program"]
        way=branch(tuple(t["function"] for t in steps))
        guard(way and [t["dependencies"] for t in steps]==[[],[0],[1],[2]],"dependencies")
        start,find,(tag,),(key,value,q)=[t["inputs"] for t in steps]
        base=None
        if way=="string":
            guard(not start,"search_all")
            options=self.filters[tuple(find)]
        else:
            name,=start
            guard(len(self.named[name])==1,"start_identity")
            base=self.named[name][0]
            pred,direction=find
            options=[(r["object"],j) for j,r in enumerate(e[base]["relations"])
                          if r["predicate"]==pred and r["direction"]==direction and r["object"] in e]
        sel=[(oid,j) for oid,j in options if tag in self.isa(oid)]
        guard(len(sel)==1,"bridge_count")
        entity,j=sel[0]
        guard(entity!=base,"loop")
        target,rivals=attribute_options(e[entity],key,q,value)
        guard(way=="relation" or target["pos"]!=j,"same_record")
        guard(way=="relation" or all(r["pos"]!=j for r in rivals[:3]),"rival_overlap")
        title=e[entity]["name"]
        guard(len(self.named[title])==1,"entity_homonym")
        first=dict(kind=way,seed=start,match=find,concept=tag,entity=title)
        query=item["question"]
        guard(all(map(safe,values([query,first,target,rivals[:3]]))),"text")
        return dict(id=i,source=base,entity=entity,kind=way,question=query,first=first,record=j,
                target=target,against=rivals[:3],nr=len(rivals),depends=len(options)>1,
                visible=mentions(query,title))

def resources(ref):
    r={hotpot.compact("question",ref["question"])}
    for v in [ref["first"]["entity"]]+ref["first"]["seed"]:
        r.update(queries.titles(v))
    return r


def scan(items,kb,prior):
    idx=Index(kb)
    names=set()
    taken=set()
    ledger=defaultdict(Counter)
    targets=Counter()
    special=0
    selected=[]
    for i,item in enumerate(items):
        z=tuple(v["function"] for v in item["program"])
        targets[z[-1]]+=1
        special+=any(s.startswith("QFilter") or s=="QueryAttrUnderCondition" for s in z)
        kind=branch(z)
        if kind is None:
            continue
        c=ledger[kind]
        c["total"]+=1
        try:
            ref=idx.resolve(i,item)
        except Drop as v:
            c[str(v)]+=1
            continue
        c["can_display"]+=1
        c["type_essential"]+=int(ref["depends"])
        if ref["visible"]:
            c["visible"]+=1
            continue
        r=resources(ref)
        if not prior.isdisjoint(r):
            c["prior"]+=1
            continue
        names.add(ref["entity"])
        if not taken.isdisjoint(r):
            c["overlap"]+=1
            continue
        taken.update(r)
        c["packed"]+=1
        selected.append(ref)
    return selected,dict(all=sum(ledger.values(),Counter()),by_kind=dict(ledger),
                         terminal=targets,explicit_filter=special,n=len(items),subject_cap=len(names),
                         prior=frames.key(sorted(prior)),records=frames.key(selected),pins=PINS)


def open_inputs(root):
    def get(k):
        p=root/f"private/kopl/{k}.json"
        require(p.is_file() and not p.is_symlink(),"not data")
        with p.open("rb") as f:
            require(file_digest(f,"sha256").hexdigest()==PINS[k],"wrong source")
            f.seek(0)
            return json.load(f)
    kb=get("kb")
    train=[dict(program=z["program"],question=z["question"]) for z in get("train")]
    return train,kb


def prior(root):
    held=annual.prior(root)
    for tag,seq in year_packets.corpora(root):
        for z in seq:
            held.update(queries.titles(z["title"]))
    for group in ("hotpot","retest"):
        for r in read(root/f"private/{group}/private/iirc-draw.json"):
            held.add(hotpot.compact("question",r["question"]))
    return held


def build(root,record):
    subjects=prior(root)
    items,kb=open_inputs(root)
    selected,c=scan(items,kb,subjects)
    require(c["n"]==94376 and c["all"]["total"]==4437 and c["explicit_filter"]==5611,
            "program counts changed")
    c["code"]=sha(Path(__file__).read_bytes())
    audited(root/"private/kopl/records.json",selected,record)
    audited(root/"checks/kopl.json",c,record)
    print(len(selected),"subject cap",c["subject_cap"],dict(c["all"]))


if __name__=="__main__":
    require(sys.argv[1:] in (["record"],["check"]),"unsupported")
    build(Path(os.environ["P516_SUPPLY"]),sys.argv[1]=="record")
