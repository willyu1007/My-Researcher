"""Executable two-hop worlds. Structural intent labels are not a semantic oracle."""
from copy import deepcopy
from itertools import permutations
from random import Random

import families
from frames import key
from measures import verify_locations
from public_sample import require


ORDERS=tuple(permutations(range(4)))
NEGATIVE=("bad_bridge","condition","subject","same_value","predicate","denial",
          "partial","predecessor","occurrence")


def selection(family):
    return int(key("P516/world/51615125",family),16)%24


def validate_event(case,event):
    for claim in [event["claim"],*event["prior"]]:
        if claim is None:
            continue
        verify_locations(case,dict(steps=[claim]))
        pins=claim["pins"]
        for pin in [pins["value"],*pins["subject"],*pins["relation"],*pins["scope"]]:
            p,f,l,r,_=pin
            covered={j for u,g,x,y,_ in claim["refs"] if (u,g)==(p,f) for j in range(x,y)}
            require(set(range(l,r))<=covered,"role not displayed")


def build_world(kit,idx,*,stress=False):
    families.validate(kit)
    require(0<=idx<len(ORDERS),"invalid index")
    a,c,s,v=[[kit[name][j] for j in ORDERS[(idx+offset)%24]]
             for name,offset in zip("acsv",(0,7,13,19),strict=True)]
    slots=dict(a=a[0],s=s[0],v=v[0],c=c[0])
    render=lambda name,**kw:families.render(kit[name],dict(slots,**kw))
    clauses={"link":render("link"),"bad_bridge":render("link",a=a[1],c=c[1]),
             "direct":render("fact"),"paraphrase":render("alt"),
             "condition":render("fact",c=c[1],v=v[1]),"same_value":render("fact",c=c[2]),
             "subject":render("fact",s=s[1],v=v[1]),"denial":render("no",v=v[2]),
             "predicate":render("foil",v=v[3]),"other":render("alt",s=s[2],c=c[3],v=v[2])}
    bundles=[["link","bad_bridge"],["direct","same_value"],["condition","paraphrase"],
             ["subject","denial"],["predicate","other"]]
    rng=Random(int(key(idx,kit["q"],"world-51615125"),16))
    rng.shuffle(bundles)
    pool,claims={},{}
    for no,bundle in enumerate(bundles,1):
        rng.shuffle(bundle)
        if stress:
            bundle.reverse()
        pid=f"d{no:02}"
        text=""
        if stress and no%2:
            text="An index to the collection is available. "
        starts={}
        for name in bundle:
            starts[name]=len(text)
            text+=clauses[name]["text"]+" "
        if stress and no%2==0:
            text+="An index to the collection is available."
        text=text.rstrip()
        pool[pid]=dict(title="Archive note", body=text)
        for name in bundle:
            clause=clauses[name]
            def pin(role):
                l,r=clause[role]
                lo,hi=starts[name]+l,starts[name]+r
                return [pid,"body",lo,hi,text[lo:hi]]
            bridge="a" in clause
            pins=dict(subject=[pin("a" if bridge else "s")],relation=[pin("r")],
                      value=pin("c" if bridge else "v"),scope=[] if bridge else [pin("c")])
            claims[name]=dict(pins=pins,refs=[[pid,"body",0,len(text),text]])
    case=dict(id=key(kit,idx,stress)[:24],pool=pool,question=render("q")["text"],
              steps=[render(n)["text"] for n in ("one","two")])
    wrong=deepcopy(claims["direct"])
    wrong["pins"]["value"]=claims["same_value"]["pins"]["value"]
    partial=deepcopy(claims["direct"])
    p,f,l,r,when=partial["pins"]["scope"].pop()
    first=clauses["direct"]["c"][0]
    left=l-first
    right=left+len(clauses["direct"]["text"])
    raw=pool[p][f]
    partial["refs"]=[[p,f,x,y,raw[x:y]] for x,y in ((left,l),(r,right)) if raw[x:y].strip()]
    trials=[]
    for kind in ("link","direct","paraphrase",*NEGATIVE,"abstain"):
        prior=[] if kind in ("link","bad_bridge") else [claims["bad_bridge" if kind=="predecessor" else "link"]]
        submitted={"partial":partial,"occurrence":wrong,"predecessor":claims["condition"]}.get(
            kind,claims.get(kind))
        target=None if kind=="abstain" else kind not in NEGATIVE
        event=dict(kind=kind,step=len(prior),prior=prior,claim=submitted,target=target)
        require((submitted is None)==(kind=="abstain"),"lost event")
        validate_event(case,event)
        trials.append(event)
    return dict(id=case["id"],case=case,trials=trials)


def expand(kit,stress=False):
    return (build_world(kit,i,stress=stress) for i in range(24))
