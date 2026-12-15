"""Transfer to paired, independently parsed sports controls, no refit."""
from collections import Counter
from hashlib import sha256
from random import Random
from itertools import chain
from pathlib import Path
import os
import sys

import features
import frames
import sports
import scorecards as cards
import scorekeys as rules
import singletons
import probe_model

from collect import read,audited
from public_sample import sha,stamp,require
from evaluate import confusion

LABELS=("bridge","answer","other_bridge","wrong_season","broken_aligned","broken_actual")
TRUE=(True,True,False,False,False,False)
GATE=(0,0,2,0,2,2)
VOTES={"lime":51615502,"magenta":51615503}


def details(probs):
    require(len(probs)==6 and all(0<=p<=1 for p in probs),"probability vector")
    return [dict(name=n,truth=ok,probability=p,local=p>=0.5,down=p>=0.5 and probs[g]>=0.5,
                 all=True,none=False) for n,ok,p,g in zip(LABELS,TRUE,probs,GATE,strict=True)]


def summary(table):
    def tests(z):
        return {m:confusion((r[m],r["truth"]) for r in z) for m in ("local","down","all","none")}
    def perfect(z,method):
        return sum(all(x[method]==x["truth"] for x in chain.from_iterable(v)) for v in z)
    def allok(z):
        return {m:perfect(z,m) for m in ("local","down")}
    both=list(table.values())
    out=dict(players=len(table),both_languages_perfect=allok(both),shift={},panels={})
    out["pooled"]=tests([x for p in both for trial in p for x in trial])
    for style in range(2):
        group=[p[style] for p in both]
        trial={name:tests([r[n] for r in group]) for n,name in enumerate(LABELS)}
        out["panels"][str(style)]=dict(perfect=allok([[v] for v in group]),trials=trial,
                                        total=tests(list(chain.from_iterable(group))))
    for n,name in enumerate(LABELS):
        out["shift"][name]={m:Counter("".join(str(int(batch[n][m])) for batch in p) for p in both)
                            for m in ("local","down")}
    return out


def sample(selected):
    keys=sorted(selected)
    Random(51615501).shuffle(keys)
    tasks,raw,truth={},{},{}
    for j,k in enumerate(keys[:48]):
        rows=selected[k]
        i=cards.draw(k,"focus")%len(rows)
        style=(j//4)%2
        c,slots,origin=cards.build(rows,style,i)
        v=(1,3,4,5)[j%4]
        name,a,b,ok=cards.examine(c,slots,i)[v]
        alias=f"z{j:04d}"
        tasks[alias]=dict(c,id=alias)
        raw[alias]=[dict(claim=a),dict(claim=b)]
        truth[alias]=dict(split="stress",kind=name,intended=[GATE[v]==0,ok],style=style)
    return tasks,raw,truth


def material(root):
    base=root/"private/sports"
    selected=read(base/"matches.json")
    require(frames.key(selected)=="32494dceb2481ecf2060deadfa5f86deacf48ce445dce335885c67a43e3177ce",
            "wrong player frame")
    return selected


def records(base,table,subset):
    rows={int(x["rownames"]):x for x in sports.load(base,table) if int(x["rownames"]) in subset}
    require(set(rows)==subset,"incomplete row lookup")
    return rows


def evaluate(root,capture=False):
    base=root/"private/sports"
    selected=material(root)
    f=root/"private/probe/fitted.json"
    identity="sha256:"+sha(f.read_bytes())
    require(read(root/"checks/ef-offline.json")["model_digest"]==identity,"model change")
    model=read(f)["model"]
    code={p.name:sha(p.read_bytes()) for p in map(Path,(
             __file__,cards.__file__,rules.__file__,sports.__file__,features.__file__,probe_model.__file__,
             root/"protocol/sports-controls.md"))}
    lock=base/"run.json"
    cfg=dict(model=identity,code=code,program=frames.key(selected))
    audited(lock,dict(**cfg,started=stamp() if capture else read(lock)["started"]),capture)
    def idx(name):
        return {e[name] for v in selected.values() for e in v}
    bats=records(base,"Batting",idx("b"))
    fields=records(base,"Fielding",idx("f"))
    counts=Counter()
    dig=sha256()
    probabilities={}
    seen=set()
    for k,i,style,(c,slots,raw) in cards.cases(selected):
        dec=rules.verify(c,slots,raw,bats,fields)
        ab=rules.parse_request(c,dec)
        year,putouts=rules.solve(dec,ab)
        choice=selected[k][i]
        require((ab,year,putouts)==(choice["ab"],choice["year"],choice["po"]),"link drift")
        require(cards.perturbations(dec,ab)==((None,None),(year,None)),"invalid omission")
        counts["player_styles"]+=1
        counts["certified_omissions"]+=2
        counts["rendered_records"]+=len(dec)
        if not style:
            require(c["question"] not in seen,"repeated request")
            seen.add(c["question"])
        ps=[]
        for j,(name,a,b,expected) in enumerate(cards.examine(c,slots,i)):
            require(name==LABELS[j] and (b is None)==(j in (0,2)) and
                    rules.effect(dec,ab,a,b)==expected==TRUE[j],"label drift")
            x=features.vector(c,0,a,[]) if b is None else features.vector(c,1,b,[a])
            ps.append(probe_model.predict(model,x))
            counts["claims"]+=1
        require(len(ps)==6,"wrong number of calls")
        probabilities.setdefault(k,[]).append(ps)
        dig.update(frames.key(c,slots,raw,i).encode())
    table={k:[details(p) for p in v] for k,v in probabilities.items()}
    require(set(probabilities)==set(selected)==set(table) and len(seen)==len(table),"missing player")
    report=dict(counts=counts,model=identity,stimuli=dig.hexdigest(),predictions=frames.key(probabilities),
                scores=summary(table))
    audited(base/"probs.json",probabilities,capture)
    audited(root/"checks/sports-test.json",report,capture)
    return report


def launch(root,action):
    if action in ("score","verify"):
        report=evaluate(root,action=="score")
        print(report["counts"],report["scores"]["pooled"]["local"]["counts"])
        return
    tasks,raw,truth=sample(material(root))
    name="sports-exam"
    if action=="stage":
        require((root/"checks/sports-test.json").exists(),"predictions first")
        return singletons.issue_check(root,tasks,raw,VOTES,name)
    require(action in ("receive","check"),"unrecognized action")
    collect=action=="receive"
    votes=singletons.collect_check(root,tasks,raw,VOTES,name,collect)
    summary={s:singletons.audit_counts({k:r for k,r in truth.items() if s=="all" or str(r["style"])==s},
                                       *votes)["all"] for s in ("all","0","1")}
    audited(root/"checks/sports-exam.json",summary,collect)
    print(summary["all"])


if __name__=="__main__":
    launch(Path(os.environ["P516_SUPPLY"]),sys.argv[1])
