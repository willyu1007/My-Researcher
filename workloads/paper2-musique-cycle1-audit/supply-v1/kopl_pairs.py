"""Paired display groups for real paraphrases and exact single-number interventions."""
from collections import Counter,defaultdict
from decimal import Decimal
from pathlib import Path
import os,re,sys

import frames,kopl,hotpot
from collect import read,audited
from public_sample import require,sha
from kopl import guard

NUM=re.compile(r"[+-]?(?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\.[0-9]+)?")


def numerals(s):
    for z in NUM.finditer(s):
        a,b=z.span()
        if re.search(r"[\w/+\-−.]$|[0-9],$",s[:a]) or re.match(r"[\w/\-−]|[,.][0-9]",s[b:]):
            continue
        yield Decimal(z[0].replace(",","")),a,b,z[0]


def decimal(v,comma=False):
    text=format(Decimal(str(v)),",f" if comma else "f")
    return text.rstrip("0").rstrip(".") if "." in text else text


def replace(s,x,y):
    terms=list(numerals(s))
    hit=[z for z in terms if z[0]==x]
    guard(x>0 and y>0 and y!=x,"nonpositive")
    guard(len(hit)==1,"occurrence")
    guard(all(z[0]!=y for z in terms),"foil_present")
    _,a,b,v=hit[0]
    u=decimal(y,"," in v)
    t=s[:a]+u+s[b:]
    end=a+len(u)
    check=list(numerals(t))
    guard(t[:a]+v+t[end:]==s and
          [z for z in check if z[0] in (x,y)]==[(y,a,end,u)] and len(check)==len(terms),"inverse")
    return t,dict(a=a,old=v,new=u)


def printed(v):
    if v["type"]=="quantity":
        return decimal(v["value"])+(" "+v["unit"] if v["unit"]!="1" else "")
    return str(v["value"])


def make(s):
    q=s["question"]
    a=s["target"]
    b=min(s["against"],key=lambda t:sha(f"ko-other/1/{s['id']}/{t['pos']}".encode()))
    cue=s["first"]
    title=cue["entity"]
    seed=cue["seed"]
    if cue["kind"]=="string":
        prop,word=cue["match"]
        first=dict(subject=title,attribute=prop,value=word,subject_type=cue["concept"])
    else:
        pred,direction=cue["match"]
        require(direction in ("forward","backward"),"unknown direction")
        if direction=="forward":
            first=dict(subject=seed[0],relation=pred,object=title,object_type=cue["concept"])
        else:
            first=dict(subject=title,relation=pred,object=seed[0],subject_type=cue["concept"])
    def field(r):
        return dict(subject=title,attribute=r["field"],value=printed(r["given"]),
                    qualifier=r["output"],qualifier_value=printed(r["result"]))
    cards=[first,field(a),field(b)]
    require(all(cards[1][k]!=cards[2][k] for k in ("value","qualifier_value")),"rendered collision")
    meta=dict(id=s["id"],entity=s["entity"],title=title,first=s["kind"],dep=s["depends"],cards=cards,
              question=q,foil=b["pos"],pred=cue["match"][0])
    meta["signature"]=[a["field"],a["output"],*kopl.spelled(a["given"])[:2],*kopl.spelled(a["result"])[:2]]
    try:
        guard(a["given"]["type"]=="quantity","not_quantity")
        x,y=[kopl.spelled(z["given"])[2] for z in (a,b)]
        t,edit=replace(q,x,y)
        guard(kopl.safe(t) and not kopl.mentions(t,title),"changed_form")
    except kopl.Drop as e:
        meta["reason"]=str(e)
    else:
        meta.update(changed=t,edit=edit)
    return meta


def regroup(pool):
    held=list(pool)
    def tie(item):
        return sha(f"ko-pair/1/{item['id']}".encode())
    for j in range(4):
        groups=defaultdict(list)
        for r in held:
            key=tuple(["edit" if "edit" in r else "no"] if j<3 else [])
            if j<2:
                key+=tuple(r["signature"])
            if j==0:
                key+=(r["first"],r["pred"])
            groups[key].append(r)
        held=[]
        for g in groups.values():
            g.sort(key=tie)
            if len(g)%2:
                held.append(g.pop())
            for i in range(0,len(g),2):
                yield j,g[i:i+2]
        held.sort(key=lambda v:v["id"])
    if held:
        require(len(held)==1,"unpaired")
        yield 4,held

def subject(row):
    return row["object"] if "object_type" in row else row["subject"]


def validate(scene,query):
    cards=scene["cards"]
    i,j,h=[query[w] for w in ("first","last","other")]
    require(len({i,j,h})==3 and {i,j,h}<=set(range(len(cards))),"roles")
    a,b,c=cards[i],cards[j],cards[h]
    require("qualifier" not in a and subject(a)==b["subject"]==c["subject"] and
            b["value"]!=c["value"] and b["qualifier_value"]!=c["qualifier_value"] and
            b["attribute"]==c["attribute"] and b["qualifier"]==c["qualifier"],"not rival")
    people=scene["people"]
    whom,= (v for v in people if v["id"]==query["id"])
    t=query["swap"]
    require(whom["title"]==subject(a) and whom["cards"]==[a,c if t else b,b if t else c] and
       query["question"]==whom["changed" if t else "question"],"wrong request")
    def solve(ids):
        seed={k:v for k,v in a.items() if k!=("object" if "object_type" in a else "subject")}
        starts=[(l,subject(cards[l])) for l in ids if "qualifier" not in cards[l] and
                all(cards[l].get(k)==v for k,v in seed.items())]
        return [(l,w) for l,title in starts for w in ids if "qualifier" in cards[w] and
                title==cards[w]["subject"] and all(cards[w][k]==b[k] for k in ("attribute","value","qualifier"))]
    u=set(range(len(cards)))
    require(solve(u)==solve({i,j})==[(i,j)] and not solve(u-{i}) and not solve(u-{j}),"nonminimal")
    return True


def form(records):
    def key(text):
        return hotpot.compact("question",text)
    items=[make(s) for s in sorted(records,key=lambda z:z["id"])]
    held={key(v["question"]) for v in items}
    require(len(held)==len(items)==len({r["entity"] for r in items}),"overlapping inputs")
    edits=Counter(key(r["changed"]) for r in items if "edit" in r)
    flow=Counter()
    for r in items:
        if "edit" in r and (key(r["changed"]) in held or edits[key(r["changed"])]>1):
            del r["edit"],r["changed"]
            r["reason"]="repeat"
        flow[r.get("reason","edits")]+=1
    scenes=[]
    for pos,(stage,people) in enumerate(regroup(items)):
        queries=[]
        cards=[]
        for r in people:
            i=len(cards)
            cards.extend(r["cards"])
            for j,tag in enumerate(("question","changed")):
                if tag in r:
                    queries.append(dict(id=r["id"],key=f"{r['id']}/{j}",question=r[tag],
                                      first=i,last=i+j+1,other=i+2-j,swap=bool(j)))
        whole=len(queries)==4
        s=dict(group=pos,cards=cards,people=people,items=queries,stage=stage,complete=whole)
        for q in queries:
            validate(s,q)
        scenes.append(s)
        flow["groups"]+=1
        flow[f"pairs_{stage}"]+=1
        flow["complete"]+=int(whole)
        flow["total"]+=len(queries)
        flow["controls"]+=3*len(queries)
    require(flow["total"]==len(records)+flow["edits"],"wrong partition")
    return scenes,flow


def generate(root,record):
    items=read(root/"private/kopl/records.json")
    c=read(root/"checks/kopl-check.json")
    require(frames.key(items)==c["pin"] and len(items)==533,"not verified")
    packs,flow=form(items)
    note=dict(source=c["pin"],code=sha(Path(__file__).read_bytes()),key=frames.key(packs),flow=flow)
    audited(root/"private/kopl/scenes.json",packs,record)
    audited(root/"checks/kopl-scene.json",note,record)
    print(flow)


if __name__=="__main__":
    require(sys.argv[1:] in (["record"],["check"]),"unsupported")
    generate(Path(os.environ["P516_SUPPLY"]),sys.argv[1]=="record")
