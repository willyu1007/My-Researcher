"""Separate role contact, value aliases and dependency carriage on immutable occurrences."""
from copy import deepcopy
import re

from collect import decide
from public_sample import require

MUTATIONS={"nominal":"VV","wrong_year":"VX","coherent_wrong":"XX",
           "broken":"XX","subject":"VL","scope":"VL"}
LOCAL=("all","none","probe","O","W","R","H","A")
LINKED=("W","H","A")
METHODS=LOCAL+tuple(m+"&" for m in LOCAL)+tuple(m+"&year" for m in LINKED)
WORD=re.compile(r"[^\W_]+")


def alias(s,t):
    if s==t:
        return True
    if s[:2]!=t[:2]:
        return False
    a,b=sorted((s,t),key=lambda y:len(y[-1]))
    if not b[2]<=a[2]<a[3]<=b[3] or b[4][a[2]-b[2]:a[3]-b[2]]!=a[4]:
        return False
    return (a[3]==b[3] and b[4][:a[2]-b[2]].casefold()=="the " or
            a[2]==b[2] and b[4][a[3]-b[2]:].casefold() in (" university"," college"))


def tokens(c,locations):
    positions=decide.positions(locations)
    fields={(p,f) for p,f,*_ in locations}
    return {(p,f,m.start(),m.end(),m.group()) for p,f in fields
            for m in WORD.finditer(c["pool"][p][f])
            if all((p,f,i) in positions for i in range(m.start(),m.end()))}


def contact(c,registered,claim,allow_alias):
    r,q=registered["pins"],claim["pins"]
    if not (r["value"]==q["value"] or allow_alias and alias(r["value"],q["value"])):
        return False
    if not decide.positions(registered["refs"])<=decide.positions(claim["refs"]):
        return False
    return all(not tokens(c,r[name]).isdisjoint(tokens(c,q[name])) for name in decide.ROLES
               if name!="scope" or r[name])


def link(c,slots):
    if not all(t["type"]=="claim" for t in slots):
        return False
    year=slots[0]["claim"]["pins"]["value"][-1]
    scope=slots[1]["claim"]["pins"]["scope"]
    return bool(re.fullmatch(r"\d{4}",year)) and year in {v[-1] for v in tokens(c,scope)}


def decisions(c,slots,regs,prob):
    require(len(regs)==len(slots)==len(prob)==2,"paired input")
    choice={m:[] for m in LOCAL}
    levels=[]
    for i,v in enumerate(slots):
        if v["type"]!="claim":
            require(prob[i] is None,"score for nonclaim")
            levels.append("--")
            for m in LOCAL:
                choice[m].append(False)
            continue
        claim=v["claim"]
        authorities=[t["steps"][i] for t in regs]
        lv="".join(decide.grade_relation(w,claim) for w in authorities)
        levels.append(lv)
        route=min(lv,key=decide.LEVELS.index)
        scores=dict(all=True,none=False,probe=prob[i]>=0.5,O=route!="U",W=route in "WR",R=route=="R")
        for m in ("H","A"):
            scores[m]=all(any(contact(c,r,claim,m=="A") for r in w["accepted"]) for w in authorities)
        require(scores["H"]<=scores["W"] and scores["H"]<=scores["A"],"non-nested test")
        for m in LOCAL:
            choice[m].append(bool(scores[m]))
    linked=link(c,slots)
    for m in LOCAL:
        choice[m+"&"]=[choice[m][0],all(choice[m])]
    for m in LINKED:
        choice[m+"&year"]=[choice[m][0],all(choice[m]) and linked]
    return dict(levels=levels,choice=choice,link=linked,prob=prob,status=[v["type"] for v in slots])


def controls(families,fold):
    out={}
    for f,r in families.items():
        members=r.get("requests",[])
        for i,item in enumerate(members):
            k=f+"."+str(i)
            x=fold[k]
            y=fold[f+"."+str((i+1)%len(members))]
            s,t=deepcopy(x),deepcopy(x)
            if x[1]["type"]=="claim":
                s[1]["claim"]["pins"]["subject"]=[item["b"]["year"]]
                t[1]["claim"]["pins"]["scope"]=[]
            out[k]=dict(zip(MUTATIONS,(x,[x[0],y[1]],y,[y[0],x[1]],s,t),strict=True))
    require(set(out)==set(fold),"incomplete controls")
    return out
