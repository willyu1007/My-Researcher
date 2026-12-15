"""Single-packet literal locator. No external services, answers, rankings or model calls."""
import ast
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re
import sys

T = ("title",)

def text(x):
    if type(x)!=str or not x.strip():
        raise ValueError("nonblank literal/reason required")
    return x

def pid(p):
    if type(p) is int:
        p=f"p{p:02d}"
    return text(p)

def locate(case,p,spec):
    """Use a unique literal, an explicit occurrence, or an external source coordinate."""
    field,occ="body",None
    if type(spec) is tuple and len(spec) in (3,4):
        p,field,literal,*index=spec
        occ=index[0] if index else None
    elif type(spec) is tuple and len(spec)==2:
        literal,occ=spec
    elif spec==T:
        field,literal="title",None
    else:
        literal=spec
    p=pid(p)
    if p not in case["pool"] or field not in ("body","title"):
        raise ValueError(f"unknown source {p}/{field}")
    raw=case["pool"][p][field]
    if spec==T:
        literal=raw
    text(literal)
    if occ is None:
        i=raw.find(literal)
        if i<0 or i!=raw.rfind(literal):
            raise ValueError(f"{p}/{field} absent or repeated, specify occurrence for {literal!r}")
    else:
        if type(occ)!=int or not 1<=occ<=len(raw):
            raise ValueError("occurrence starts at one")
        i=-1
        for _ in range(occ):
            i=raw.find(literal,i+1)
            if i<0:
                raise ValueError(f"{p}/{field} missing occurrence {occ} of {literal!r}")
    return [p,field,i,i+len(literal),literal]

def aslist(value):
    return value if isinstance(value,list) else [value]

def locations(c,p,spec):
    return [locate(c,p,v) for v in aslist(spec)]

def assertion(c,p,subject,relation,value,quote,scope=()):
    pins=dict(subject=locations(c,p,subject),relation=locations(c,p,relation),
              value=locate(c,p,value),scope=[] if scope==() else locations(c,p,scope))
    refs=locations(c,p,quote)
    if not pins["subject"] or not any(a[1]=="body" for a in pins["relation"]):
        raise ValueError("need subject and a body predicate")
    for source,f,l,r,t in [pins["value"],*pins["subject"],*pins["relation"],*pins["scope"]]:
        if not all(any(s==source and a==f and i<=k<j for s,a,i,j,_ in refs) for k in range(l,r)):
            raise ValueError(f"pin outside displayed quotes {source}/{f} {t!r}")
    return dict(pins=pins,refs=refs)

def contrast(cue,target,other,why,binding):
    from unicodedata import normalize
    if not isinstance(binding,dict) or set(binding)!={"refs","pins"}:
        raise ValueError("need one full alternative")
    a,b=(" ".join(normalize("NFC",text(x)).casefold().split()) for x in (target,other))
    if a==b:
        raise ValueError("target and alternative conditions must differ")
    return dict(binding, cue=text(cue),target=target,other=other,why=text(why))

def support(why,*choices,against=None):
    if not choices or any(not isinstance(x,dict) or set(x)!={"pins","refs"} for x in choices):
        raise ValueError("S requires at least one bundle")
    rivals=[] if against is None else aslist(against)
    if any(not isinstance(x,dict) or set(x)!={"pins","refs","cue","target","other","why"} for x in rivals):
        raise ValueError("expected X(...) alternatives")
    if rivals:
        from unicodedata import normalize
        key=lambda x:" ".join(normalize("NFC",x["pins"]["value"][4]).casefold().split())
        if {key(x) for x in choices}&{key(x) for x in rivals}:
            raise ValueError("same value is not a different-value competitor")
        if any(not x["pins"]["scope"] for x in [*choices,*rivals]):
            raise ValueError("indicate the condition in each supported and competing bundle")
    return dict(s="S",why=text(why),accepted=list(choices),incompatible=rivals,other_refs=[])

def unsupported(c,state,why,p=None,quote=None):
    if (p is None)!=(quote is None):
        raise ValueError("supply source and quote together")
    refs=[] if p is None else locations(c,p,quote)
    if state=="I" and not any(r[1]=="body" for r in refs):
        raise ValueError("I requires body counterevidence")
    return dict(s=state,why=text(why),accepted=[],incompatible=[],other_refs=refs)

def record(case,steps):
    if len(steps)!=len(case["steps"]):
        raise ValueError("include one judgment per original step")
    prev=[]
    for i,(question,r) in enumerate(zip(case["steps"],steps),1):
        if not isinstance(r,dict) or set(r)!={"s","why","accepted","incompatible","other_refs"}:
            raise ValueError("expected step judgment")
        deps=[int(n) for n in re.findall(r"#(\d+)",question)]
        if any(not 0<j<i for j in deps):
            if r["s"]!="U":
                raise ValueError(f"ill-formed dependency at {i} requires U")
        elif (r["s"]=="D")!=any(prev[j-1]!="S" for j in deps):
            raise ValueError(f"dependency mismatch at {i}")
        for x in r["incompatible"]:
            if not any(x["cue"] in t for t in [question,case["question"],*[case["steps"][j-1] for j in deps]]):
                raise ValueError(f"contrast cue not in question, step or dependency at {i}")
        prev.append(r["s"])
    tier=next((v for k,v in (("U","unresolved"),("A","ambiguous"),("I","inapplicable_only"),
              ("M","missing")) if k in prev),"qualified" if any(s["incompatible"] for s in steps) else "supported_only")
    return dict(id=case["id"],steps=list(steps),tier=tier)

def evaluate(c,node):
    if isinstance(node,ast.Name) and node.id=="T":
        return T
    if isinstance(node,ast.Constant) and type(node.value) in (int,str):
        return node.value
    if isinstance(node,(ast.Tuple,ast.List)):
        a=[evaluate(c,x) for x in node.elts]
        return a if isinstance(node,ast.List) else tuple(a)
    if isinstance(node,ast.Call) and isinstance(node.func,ast.Name):
        name=node.func.id
        f={"S":support,"B":lambda *a,**k:assertion(c,*a,**k),"X":contrast}
        if name in ("D","I","U","M","A"):
            f[name]=lambda *a,**k:unsupported(c,name,*a,**k)
        if name in f and all(v.arg for v in node.keywords) and len({v.arg for v in node.keywords})==len(node.keywords):
            return f[name](*(evaluate(c,x) for x in node.args),
                           **{v.arg:evaluate(c,v.value) for v in node.keywords})
    raise ValueError("only literal data and the documented commands are accepted")

def parse(cases,source,*,partial=False,comparison=None):
    try:
        calls=ast.parse(source).body
    except SyntaxError as e:
        raise ValueError(f"syntax error at line {e.lineno}, column {e.offset} ({e.msg})") from None
    rows={}
    for stmt in calls:
        call=stmt.value if isinstance(stmt,ast.Expr) else None
        verb="put" if comparison is None else "decide"
        if not (isinstance(call,ast.Call) and isinstance(call.func,ast.Name) and call.func.id==verb
                and not call.keywords and call.args and isinstance(call.args[0],ast.Constant)):
            raise ValueError(f"line {stmt.lineno} requires {verb}(number,...)")
        k=call.args[0].value
        if type(k)!=int or not 1<=k<=len(cases) or k in rows:
            raise ValueError(f"duplicate or unknown row {k}")
        c=cases[k-1]
        try:
            args=[evaluate(c,x) for x in call.args[1:]]
            rows[k]=record(c,args) if comparison is None else decision(c,comparison[k-1],*args)
        except (TypeError,ValueError,KeyError,IndexError) as e:
            raise ValueError(f"row {k}, line {stmt.lineno}: {e}") from None
    if not partial and len(rows)!=len(cases):
        raise ValueError(f"missing rows {sorted(set(range(1,len(cases)+1))-rows.keys())}")
    return [rows[i] for i in sorted(rows)]

def items(pair):
    for who in ("A","B"):
        for i,s in enumerate(pair[who]["steps"],1):
            for cat in ("accepted","incompatible"):
                for j,b in enumerate(s[cat],1):
                    yield who,i,cat,j,b

def decision(case,pair,why,verdict,*steps):
    if not all(case["id"]==p["id"] for p in (pair,pair["A"],pair["B"],pair["self"])):
        raise ValueError("comparison packet mismatch")
    n=len(list(items(pair)))
    if not isinstance(verdict,str) or len(verdict)!=n or set(verdict)-set("VLXFU"):
        raise ValueError(f"need {n} verdict letters VLXFU in display order")
    result=record(case,steps) if steps else pair["self"]
    return dict(id=case["id"],record=result,why=text(why),verdict=verdict)

def compact(obj):
    return json.dumps(obj,ensure_ascii=False,separators=(",",":"),sort_keys=True)

def describe(pair):
    for name in ["self","A","B"]:
        print("View",name)
        for i,g in enumerate(pair[name]["steps"],1):
            print(i,g["s"],g["why"])
            if g["other_refs"]:
                print("  Other",compact(g["other_refs"]))
            for cat in ("accepted","incompatible"):
                for j,b in enumerate(g[cat],1):
                    print(" ",cat,j,compact(b))
    print("Verdict order",[(w,i,c,j) for w,i,c,j,b in items(pair)])

def save(path,raw):
    with path.open("xb") as f:
        f.write(raw)
    path.chmod(0o400)
    return hashlib.sha256(raw).hexdigest()

def run(root,args):
    cases=json.loads((root/"cases.json").read_bytes())
    review=root/"comparison.json"
    pair=json.loads(review.read_bytes()) if review.exists() else None
    if args and args[0]=="show":
        for k in map(int,args[1:]):
            if not 1<=k<=len(cases):
                raise ValueError("unknown row")
            c=cases[k-1]
            print("Row",k,"of",len(cases),c["question"])
            for n,s in enumerate(c["steps"],1):
                print(n,s)
            for p,v in c["pool"].items():
                print(p,"|",v["title"],"|",v["body"])
            if pair is not None:
                describe(pair[k-1])
        return
    if args not in (["check"],["seal"]):
        raise ValueError("show N ... | check | seal")
    target=root/"return.jsonl"
    if target.exists():
        raise ValueError("already sealed")
    raw=(root/"work.txt").read_bytes()
    store=root/"attempts"
    store.mkdir(exist_ok=True,mode=0o700)
    version=f'{len(list(store.glob("*.txt")))+1:04}'
    meta=dict(time=datetime.now(timezone.utc).isoformat(),operation=args[0],
              sha256=save(store/(version+".txt"),raw))
    try:
        rows=parse(cases,raw.decode("utf-8"),partial=args==["check"],comparison=pair)
    except ValueError as e:
        save(store/(version+".json"),compact(dict(meta,error=str(e))).encode())
        raise
    save(store/(version+".json"),compact(dict(meta,valid_rows=len(rows))).encode())
    print("Accepted rows",len(rows),"of",len(cases))
    if args==["seal"]:
        print("SHA256",save(target,"".join(compact(a)+"\n" for a in rows).encode()))

if __name__=="__main__":
    try:
        run(Path(__file__).resolve().parent,sys.argv[1:])
    except ValueError as e:
        raise SystemExit(str(e))
