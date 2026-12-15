"""Intersections of two independently located evidence registers on matched requests."""
from collections import Counter,defaultdict
from itertools import accumulate
from pathlib import Path
import sys
import os

import frames
import order_credit
import swap_frame
from public_sample import require,sha,stamp,as_bytes,write_once,remap,READER
from collect import audited,read,chain
from measures import decision_pair,agreement,verify_locations

ROLES={"east":51615711,"forest":51615712}


def sources(group,j,a,b):
    flags={}
    for tag in ("C","Q"):
        flags[tag],flags[tag+"_possible"]=decision_pair(a,b,tag)
    def supported(idx,field):
        return set.intersection(*({tuple(x["pins"]["value"]) for x in reg["steps"][idx][field]}
                                  for reg in (a,b)))
    exact=(tuple(group[j]["a"]["year"]) in supported(0,"accepted") and
           tuple(group[j]["b"]["value"]) in supported(1,"accepted"))
    others={tuple(u["b"]["value"]) for i,u in enumerate(group) if i!=j}
    rival=bool(others & supported(1,"incompatible"))
    return dict(**flags,exact=exact,rival=rival,matched=flags["Q"] and exact and rival)


def common(a,b):
    out=[]
    for s,t in zip(a["steps"],b["steps"],strict=True):
        out.append([{r[0] for r in x["refs"]+y["refs"]} for x in s["accepted"] for y in t["accepted"]
                    if x["pins"]["value"]==y["pins"]["value"]])
    return out


def gain(steps,subset):
    return next((i for i,row in enumerate(steps) if not any(q<=subset for q in row)),len(steps))


def profile(offers,documents,selection):
    """Anonymous top-j capacities in half-step units. Exhaust all subsets and nested orders."""
    m,n=len(offers),len(documents)
    require(1<=m<=3 and n<=6 and len(set(documents))==n and set(selection)<=set(documents),"profile size")
    layers=[[] for _ in range(n+1)]
    cap=[[0]*m for _ in range(n+1)]
    for mask in range(1<<n):
        k=mask.bit_count()
        subset={x for i,x in enumerate(documents) if mask>>i&1}
        vec=tuple(gain(z,subset) for z in offers)
        layers[k].append((mask,vec))
        for i,s in enumerate(accumulate(sorted(vec,reverse=True))):
            cap[k][i]=max(cap[k][i],s)
    return dict(all=order_credit.satisfies(layers,cap,range(n+1)),
                cuts=order_credit.satisfies(layers,cap,[min(n,2),min(n,4)]),
                at2=cap[min(n,2)],at4=cap[min(n,4)],total=cap[n][-1],
                selected=sum(gain(z,set(selection)) for z in offers))


def summary(cases,selections,families,index,first,second):
    require(set(first)==set(second)==set(cases)==set(selections),"missing register")
    rows,geometry={},{}
    results=defaultdict(Counter)
    stats=defaultdict(Counter)
    labels={tag:[] for tag in ("C","Q")}
    shapes=Counter()
    for f,r in families.items():
        if "skip" in r:
            continue
        group=r["requests"]
        ids=[f+"."+str(j) for j in range(len(group))]
        pool=cases[ids[0]]["pool"]
        mandatory=[]
        routes=[]
        strata=["all",index[f]["category"],"m"+str(len(group))]
        for j,k in enumerate(ids):
            require(cases[k]["pool"]==pool and selections[k]==selections[ids[0]],"ill-matched")
            a,b=first[k],second[k]
            for tag in labels:
                labels[tag].append((*(decision_pair(g,g,tag)[0] for g in (a,b)),1))
            x,y=[group[j][u]["quote"][0] for u in ("a","b")]
            mandatory.append([[{x}],[{y}]])
            routes.append(common(a,b))
            rows[k]=dict(**sources(group,j,a,b),exposed={x,y}<=set(selections[k]),
                         complete=gain(routes[-1],set(pool))==2,
                         without_bridge=gain(routes[-1],set(pool)-{x})==2,
                         without_target=gain(routes[-1],set(pool)-{y})==2)
            for u in strata:
                results[u].update(dict(requests=1,**rows[k]))
        all_true={field:all(rows[k][field] for k in ids) for field in rows[ids[0]]}
        for u in strata:
            results[u].update(dict(families=1,**{"whole_"+k:v for k,v in all_true.items()}))
        pairs=[[next(iter(s[0])) for s in row] for row in mandatory]
        renaming={}
        shape=".".join("".join(str(renaming.setdefault(t,len(renaming))) for t in row) for row in pairs)
        shapes[shape]+=1
        geometry[f]={}
        for label,offers in (("authored",mandatory),("dual",routes)):
            output=profile(offers,sorted(pool),selections[ids[0]])
            geometry[f][label]=output
            for u in strata+(["matched"] if all_true["matched"] else []):
                stats[label+"/"+u].update(dict(families=1,requests=len(ids),
                     both_sequences=output["cuts"],all_budgets=output["all"],steps_at_two=output["at2"][-1],
                     steps_at_four=output["at4"][-1],steps_selected=output["selected"],steps_total=output["total"],
                     gain=output["at4"][-1]-output["at2"][-1]))
    require(set(rows)==set(cases),"missing analysis")
    return dict(requests=rows,geometry=geometry),dict(groups=results,shapes=shapes,geometry=stats,
             agreement={k:agreement(v) for k,v in labels.items()})


def process(root,mode="check"):
    require(mode in ("issue","receive","check"),"bad mode")
    issue=mode=="issue"
    receive=mode=="receive"
    cases,sel,previous=swap_frame.receive(root)
    base=root/"private/swaps/register"
    path=root/"checks/issue-swap-register.json"
    if issue:
        base.mkdir(mode=0o700)
    def compare(path,data):
        if issue:
            return write_once(path,data)
        require(path.read_bytes()==data,"changed input "+path.name)
        return sha(data)
    manifest=dict(bodies=frames.key(cases),inputs={},maps={},seeds=ROLES,
                  rules=sha((root/"protocol/swap-judgments.md").read_bytes()))
    packets=[]
    for name,seed in ROLES.items():
        book,idx=swap_frame.decks(cases,seed,8)
        manifest["maps"][name]=compare(base/(name+".json"),as_bytes(idx))
        for i,batch in enumerate(book,1):
            folder=base/f"{name[0]}{i:02d}"
            if issue:
                folder.mkdir(mode=0o700)
            data={"cases.json":as_bytes(batch),"instructions.md":(root/"protocol/instructions.md").read_bytes(),
                  "reader.py":READER.read_bytes()}
            manifest["inputs"][folder.name]={f:compare(folder/f,v) for f,v in data.items()}
            packets.append((name,idx,folder,batch))
    ready=stamp() if issue else read(path)["ready"]
    require(all(t["sealed"]<=ready for t in previous["receipts"].values()),"early issue")
    audited(path,dict(manifest,ready=ready),issue)
    if issue:
        print(len(cases),"requests,",len(packets)//2,"packets per role")
        return
    heads=read(root/"checks/swap-register-delivery.json")
    require(set(heads)==set(manifest["inputs"]),"wrong heads")
    logs,tables={}, {k:{} for k in ROLES}
    for name,idx,folder,batch in packets:
        receipt=chain.inspect(folder,manifest["inputs"][folder.name])
        require(receipt["sha256"]==heads[folder.name] and ready<=receipt["first_checked"]<=receipt["sealed"],
                "wrong registration or sequence")
        count=0
        for c,v in zip(batch,receipt.pop("records"),strict=True):
            info=idx[c["id"]]
            k=info["k"]
            require(c["id"]==v["id"] and k not in tables[name],"registration mismatch")
            entry=remap(v,k,info["names"])
            count+=verify_locations(cases[k],entry)[0]
            tables[name][k]=entry
        logs[folder.name]=dict(receipt,locators=count)
    for name,table in tables.items():
        audited(base/(name+"-sealed.json"),table,receive)
    families=read(base.parent/"families.json")
    idx=read(base.parent/"index.json")
    records,stats=summary(cases,sel,families,idx,*tables.values())
    audited(base/"analysis.json",records,receive)
    audited(root/"checks/swap-register-metrics.json",dict(stats,details=frames.key(records)),receive)
    audited(root/"checks/swap-register-receipt.json",logs,receive)
    return cases,sel,families,list(tables.values()),records,stats


if __name__=="__main__":
    r=process(Path(os.environ["P516_SUPPLY"]),sys.argv[1])
    if r:
        print(r[-1]["groups"],r[-1]["agreement"])
