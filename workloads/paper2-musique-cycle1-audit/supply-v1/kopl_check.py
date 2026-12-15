"""Independent reconstruction of the issued two-fact traces from plain KB statements."""
from collections import Counter,defaultdict
from datetime import datetime
from hashlib import sha256
from fractions import Fraction
from decimal import Decimal
from pathlib import Path
import json,os,re,sys

from collect import read,audited
from public_sample import require
import frames,kopl


def words(s):
    return " "+" ".join(re.split(r"[\W_]+",s.casefold())).strip()+" "


def raw(v):
    t=v["type"]
    x=str(v["value"])
    if t=="quantity":
        return t,v["unit"],Fraction(x)
    if t=="year":
        return t,None,int(x)
    if t=="date":
        return t,None,datetime.strptime(x.replace("-","/"),"%Y/%m/%d").date()
    require(t=="string","unknown type")
    return t,None,x


def fits(s,a):
    t,u,obj=raw(a)
    if t=="string":
        return s==obj
    try:
        if t=="quantity":
            parts=s.split(" ",1)
            return (parts[1] if len(parts)>1 else "1")==u and Fraction(parts[0])==obj
        if t=="year":
            return int(s)==obj
        return datetime.strptime(s.replace("-","/"),"%Y/%m/%d").date()==obj
    except (ValueError,ZeroDivisionError):
        return False


class Manual:
    def __init__(self,kb):
        self.es=kb["entities"]
        self.link=defaultdict(list)
        self.keys=defaultdict(list)
        self.cn=kb["concepts"]
        self.names=defaultdict(list)
        for i,f in self.es.items():
            self.names[f["name"]].append(i)
            for h,s in enumerate(f["relations"]):
                self.link[f["name"],s["predicate"],s["direction"]].append((s["object"],h))
            for h,s in enumerate(f["attributes"]):
                if s["value"]["type"]=="string":
                    self.keys[s["key"],s["value"]["value"]].append((i,h))

    def typecheck(self,oid,label):
        reached=set(self.es[oid]["instanceOf"])
        while True:
            nextset={c for r in reached for c in self.cn[r]["instanceOf"]}-reached
            if not nextset:
                return label in {self.cn[t]["name"] for t in reached}
            reached|=nextset

    def prove(self,c,item):
        prod=item["program"]
        p=tuple(s["function"] for s in prod)
        require(item["question"]==c["question"] and len(prod)==4 and
                [r["dependencies"] for r in prod]==[[],[0],[1],[2]] and
                p[2:]==("FilterConcept","QueryAttrQualifier"),"question or flow")
        init,operation,(kind,),(field,spec,want)=map(lambda v:v["inputs"],prod)
        first=c["first"]
        entity=c["entity"]
        body=self.es[entity]
        title=body["name"]
        require(not c["visible"] and words(title) not in words(c["question"]) and
                self.names[title]==[entity] and entity!=c["source"],"subject ambiguity")
        require(first==dict(kind=c["kind"],seed=init,match=operation,concept=kind,entity=title),
                "changed bridge")
        if p[:2]==("FindAll","FilterStr"):
            require(c["kind"]=="string" and not init and c["source"] is None,"filter")
            origins=self.keys[tuple(operation)]
        else:
            require(p[:2]==("Find","Relate") and c["kind"]=="relation" and
                self.names[init[0]]==[c["source"]],"relation")
            origins=[(i,h) for i,h in self.link[tuple(init+operation)] if i in self.es]
        require(c["depends"]==(len(origins)>1) and
                [(i,h) for i,h in origins if self.typecheck(i,kind)]==[(entity,c["record"])],
                "non-unique bridge")
        pool={i:t for i,t in enumerate(body["attributes"]) if t["key"]==field}
        expect=c["target"]
        j=expect["pos"]
        require([i for i,t in pool.items() if fits(spec,t["value"])]==[j],"target not unique")
        positions=Counter(raw(t["value"]) for t in pool.values())
        vt,ut,xt=raw(expect["given"])
        at,bt,yt=raw(expect["result"])
        comparisons=[]
        for i,t in pool.items():
            facts=t["qualifiers"].get(want,[])
            if len(facts)!=1:
                continue
            tv,uv,x=raw(t["value"])
            ta,ba,y=raw(facts[0])
            if (tv,uv,ta,ba)==(vt,ut,at,bt) and x!=xt and y!=yt and positions[raw(t["value"])]==1:
                comparisons.append(i)
        require(comparisons and len(comparisons)==c["nr"] and
                comparisons[:3]==[r["pos"] for r in c["against"]],"rival")
        for r in [expect,*c["against"]]:
            i=r["pos"]
            t=pool[i]
            require((c["kind"]=="relation" or i!=c["record"]) and r["field"]==field and
                    r["output"]==want and t["value"]==r["given"] and
                    t["qualifiers"].get(want)==[r["result"]],"fact mismatch")
        return True


def check(root,capture):
    def get(file):
        buf=(root/f"private/kopl/{file}.json").read_bytes()
        require(sha256(buf).hexdigest()==kopl.PINS[file],"source changed")
        return json.loads(buf,parse_float=Decimal)
    db=Manual(get("kb"))
    items=get("train")
    packed=read(root/"private/kopl/records.json")
    records=json.loads((root/"private/kopl/records.json").read_bytes(),parse_float=Decimal)
    ref=read(root/"checks/kopl.json")
    hold=kopl.prior(root)
    used=set(hold)
    require(ref["records"]==frames.key(packed) and ref["prior"]==frames.key(sorted(hold)),"drift")
    stats=Counter()
    for c in records:
        db.prove(c,items[c["id"]])
        r=kopl.resources(c)
        require(used.isdisjoint(r),"overlap")
        used.update(r)
        stats["n"]+=1
        stats["distinct_first"]+=1
        stats["distinct_second"]+=1
        stats["other"]+=len(c["against"])
        stats[c["kind"]]+=1
    require(stats["n"]==ref["all"]["packed"],"loss")
    metadata=dict(counts=stats,pin=ref["records"],parser=sha256(Path(__file__).read_bytes()).hexdigest())
    audited(root/"checks/kopl-check.json",metadata,capture)
    print(stats)


if __name__=="__main__":
    require(sys.argv[1:] in (["record"],["check"]),"unsupported")
    check(Path(os.environ["P516_SUPPLY"]),sys.argv[1]=="record")
