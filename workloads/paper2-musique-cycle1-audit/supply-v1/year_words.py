"""Printed relation channel. Standalone tools, no external packages, corpora or labels."""
from collections import Counter
from hashlib import sha256
from random import Random
import re

DELTAS=(-2,-1,1,2)
SETS=("bound1","bound2","free1","free2")
PINS={"nq":"98d28f9a604eb0dad6f76fd54e26c225f3866111097feff4ed52d6968a282b08",
      "tab":"a7d80a5da85030d68cbdf08b726a2b368bdd499001788b7da26979051f657567"}


def require(valid,why):
    if not valid:
        raise ValueError(why)


def tokens(s):
    return re.findall(r"[^\W_]+",s.casefold())


def gap(n):
    return "one year" if n==1 else "two years"


def direction(delta,reverse=False):
    return ("target","anchor") if (delta<0)!=reverse else ("anchor","target")


def conditions():
    """Held-out order controls, with identical word counts in all four directions."""
    q={}
    for delta in DELTAS:
        a,b=direction(delta)
        n=abs(delta)
        q[delta]=(f"The {a} year comes before the {b} year. The gap is exactly "
                  f"{gap(n)}, not {gap(3-n)}.")
    return q


def training():
    """Five disjoint artificial syntax families and four placements per quartet."""
    out=[]
    for d in DELTAS:
        n=abs(d)
        u,v=gap(n),gap(3-n)
        a,b=direction(d)
        for start in ("The","This","Our","That"):
            for i,c in enumerate((
                f"{start} {a} year comes {u} before the {b} year.",
                f"{start} {b} year comes {u} after the {a} year.",
                f"{start} {a} year is earlier than the {b} year by {u} rather than {v}.",
                f"{start} {b} year follows the {a} year. The gap is {u}, not {v}.",
                f"{start} {a} year comes before the {b} year by exactly {u}, not {v}."),1):
                out.append((i,c,d))
    return out


def atoms(phrase):
    raw=tokens(phrase)
    doc=["^",*raw,"$"]
    a={"word "+w for w in set(raw)}
    for n in (2,3):
        a.update("seq "+" ".join(doc[i:i+n]) for i in range(len(doc)-n+1))
    a.update("order "+u+" "+v for i,u in enumerate(raw) for v in raw[i+1:])
    return a


def roster(rows):
    return sorted(set.union(*(atoms(t) for _,t,_ in rows))|{"base"})


def active(text,d,vocab,ablate=False):
    require(d in DELTAS,"displacement")
    keep={"base"}|atoms(text)
    return {f"{d} {s}" for s in vocab if s in keep and
            (not ablate or s=="base" or s.startswith("word "))}


def digest(s):
    return int.from_bytes(sha256(s.encode()).digest(),"big")


def bind(source,d):
    n=len(d["rows"])
    require(source in PINS and 5<=n<=20,"outside four-way task")
    key=f"{source}.{d['i']}"
    a=2+digest("year-anchor/1/"+key)%(n-4)
    shown=list(range(n))
    Random(digest("year-tie/1/"+key)).shuffle(shown)
    return dict(anchor=a,order=shown,key=key,
                bound=digest("year-bound/1/"+key)%32,free=digest("year-free/1/"+key)%32)


def structure(d,cfg):
    data=d["rows"]
    cue=data[cfg["anchor"]]["text"]
    anchors=[i for i in cfg["order"] if data[i]["text"]==cue]
    require(len(anchors)==1,"not one anchor")
    a=anchors[0]
    calendar={data[i]["y"]:i for i in cfg["order"]}
    require(len(calendar)==len(data),"printed keys repeated")
    t=data[a]["y"]
    options={year-t:i for year,i in calendar.items() if year-t in DELTAS}
    require(set(options)==set(DELTAS),"incomplete alternatives")
    return dict(first=a,year=t,adjacent=options)


def question(d,cfg,phrase):
    col=str(d["col"]+1)+" ("+d["field"]+")"
    mark=d["rows"][cfg["anchor"]]["text"]
    intro=(f"Use the displayed table for {d['title']}. Read column {d['year']+1} as calendar years. "
           f"The anchor row has the exact entry “{mark}” in column {col}.")
    return dict(question=intro,steps=["What is the year of the anchor row?",
                phrase+f" Give the exact entry in column {col} for the target year, using #1 as the anchor year."])


def realize(d,cfg,ranking):
    src=structure(d,cfg)
    require(len(ranking)==len(set(ranking)) and set(ranking)<=set(DELTAS),"duplicate or invalid rank")
    front=[src["first"],*(src["adjacent"][i] for i in ranking)]
    return front+[i for i in cfg["order"] if i not in front]
