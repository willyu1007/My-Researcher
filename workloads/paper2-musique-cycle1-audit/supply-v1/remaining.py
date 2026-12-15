"""Residual packing bounds on pinned TRAIN after the two already-issued draws."""
import os,sys
from pathlib import Path

import frames,queries,certify,passage_frame
import supply_cover as sc
from hotpot import compact
from reading import SAFETY
from collect import audited,read
from public_sample import require


def extras(pair):
    docs=[(t,b) for row in pair for t,b in row["pool"]]
    q=pair[0]["question"]
    normal={compact("question",q),*(compact("body",b) for t,b in docs)}
    titles={k for t,b in docs for k in queries.titles(t)}
    return normal,titles


def frames_after(pairs,spent,prior,mask=SAFETY):
    require(all(type(i) is int and 0<=i<len(pairs) for i in spent),"spent IDs")
    past=set(prior)
    used=set()
    for i in spent:
        ids=set(frames.tokens(pairs[i],"both"))
        require(used.isdisjoint(ids),"issued pair collision")
        used.update(ids)
        past.update(*extras(pairs[i]))
    exact,normal,titles={},{},{}
    for i,p in enumerate(pairs):
        if i in spent: continue
        key=set(frames.tokens(p,"both"))
        if not used.isdisjoint(key): continue
        exact[i]=sorted(key)
        q=p[0]["question"]
        if any(mask.search(v) for v in [q,*(t for _,t in p[0]["steps"])]): continue
        if any(mask.search(v) for row in p for doc in row["pool"] for v in doc): continue
        a,b=extras(p)
        if not a.isdisjoint(past): continue
        key.update(("n",s) for s in a)
        normal[i]=sorted(key)
        if not b.isdisjoint(past): continue
        key.update(("t",s) for s in b)
        titles[i]=sorted(key)
    return dict(exact=exact,normalized=normal,titles=titles)


def propose(fs):
    if not fs: return {"empty":True}
    rows=sc.index(fs.values())
    chosen=sc.packing(rows)
    options=[sc.greedy_cover(rows)]
    lp=sc.fractional_cover(rows,seconds=90)
    if lp is not None: options.append(lp)
    costs=[sc.check(rows,chosen,w,q)["ceiling"] for w,q in options]
    w,q=options[costs.index(min(costs))]
    return dict(rows=frames.key(list(fs),rows),selected=chosen,
                weights={str(i):k for i,k in w.items()},denominator=q)


def verify(fs,proof):
    if not fs:
        require(proof=={"empty":True},"unexpected nonempty proof")
        return 0,0
    rows=sc.index(fs.values())
    require(proof["rows"]==frames.key(list(fs),rows),"frame mismatch")
    s=proof["selected"]
    used=set()
    fields=list(fs.values())
    for i in s:
        require(type(i) is int and 0<=i<len(fs) and used.isdisjoint(fields[i]),"invalid packing")
        used.update(fields[i])
    weights=proof["weights"]
    available={str(j) for row in rows for j in row}
    require(weights.keys()<=available and all(type(k) is int and k>0 for k in weights.values()),"weight")
    q=proof["denominator"]
    require(type(q) is int and q>=1 and all(sum(weights.get(str(j),0) for j in row)>=q for row in rows),
            "failed dual feasibility")
    return len(s),sum(weights.values())//q


def residual(root,record):
    cert=read(root/"checks/packing-both-0.json")
    pairs=frames.all_pairs(root)
    require(certify.inspect(certify.rebuild(pairs,"both"),cert)==(692,991),"baseline")
    issued=read(root/"private/passage/pool.json")["selected"]
    spent=set(issued)|{i for i,_ in read(root/"private/public/draw.json")["ordered_draw"]}
    require(len(pairs)==19938 and len(spent)==479 and spent<=set(cert["selected"]),"issued draws")
    after=frames_after(pairs,spent,passage_frame.exposures(root))
    out=dict(total=len(pairs),spent=len(spent),global_ceiling=991-len(spent),policies={})
    file=root/"private/passage/remaining.json"
    proofs={k:propose(fs) for k,fs in after.items()} if record else read(file)
    for k,fs in after.items():
        a,b=verify(fs,proofs[k])
        require(a<=min(b,out["global_ceiling"]),"contradiction")
        out["policies"][k]=dict(available=len(fs),floor=a,dual=b,ceiling=min(b,out["global_ceiling"]))
    out["fingerprint"]=frames.key(proofs)
    audited(file,proofs,record)
    audited(root/"checks/remaining.json",out,record)
    print(out)


if __name__=="__main__":
    require(sys.argv[1:] in (["record"],["check"]),"mode")
    residual(Path(os.environ["P516_SUPPLY"]),sys.argv[1:]==["record"])
