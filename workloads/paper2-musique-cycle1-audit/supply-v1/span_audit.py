"""Disjoint audits for value alone and attribution on a frozen CPU extraction."""
from pathlib import Path
import sys
import os

from public_sample import as_bytes, require, inspect_book, write_once, remap, sha, stamp, READER
from collect import read, audited
import frames
import pointer
import singletons
import span_task
import probe
from measures import verify_locations

SEED={"composed":51615300,"human":51615310,"sa":51615720,"sb":51615730}


def exposed(cases,selections,answers):
    require(set(cases)==set(answers)==set(selections),"case omission")
    visible,raw={},{}
    for k,c in cases.items():
        pool={p:c["pool"][p] for p in selections[k]}
        record=dict(c,pool=pool)
        slots=[]
        for i,(s,q) in enumerate(zip(answers[k],c["steps"],strict=True)):
            p=s["pin"]
            require((s["type"]=="span")==bool(p),"pin mismatch")
            if p:
                require(p[0] in pool and (i==0 or slots[0]),"unselected passage or omitted bridge")
                slots.append(dict(claim=pointer.display(record,p)))
            else:
                slots.append({})
        if any(slots):
            visible[k]=record
            raw[k]=slots
    return visible,raw


def opinion(votes):
    require(len(votes)==2 and all(a in "VXFU" for a in votes),"inapplicable vote on value")
    return True if votes=="VV" else False if all(a in "XF" for a in votes) else None


def intake(p,head,ready,cases,pins):
    files=sorted((p/"attempts").glob("*.raw"))
    require(files and len(files)==len(list((p/"attempts").glob("*.json"))),"drafts missing")
    witness=[]
    last=ready
    first_valid=None
    for n,f in enumerate(files,1):
        data=f.read_bytes()
        meta=read(f.with_suffix(".json"))
        require(f.stem==f"{n:03d}" and meta["time"]>=last and
                meta["sha"]==sha(data) and meta["cmd"] in ("check","seal"),"draft drift")
        last=meta["time"]
        try:
            rows=pointer.parse(cases,pins,data)
        except ValueError as e:
            require(meta.get("error")==str(e),"wrong diagnostic")
        else:
            require(meta.get("n")==len(rows) and "error" not in meta and
                    (meta["cmd"]!="seal" or n==len(files)),"bad seal")
            if first_valid is None:
                first_valid=rows
        witness.append(meta)
    require(meta["cmd"]=="seal" and "error" not in meta and data==(p/"sealed.json").read_bytes()
            ==(p/"work.json").read_bytes() and head==sha(data),"wrong final")
    return rows,dict(sealed=last,sha=head,attempts=len(witness),ledger=frames.key(witness),
                     errors=sum("error" in w for w in witness),changed_valid=first_valid!=rows)


def point(root,kind,cases,raw,mode,*,packager=singletons.standalone):
    require(mode in ("issue","receive","check"),"invalid step")
    name="point-"+kind
    directory=root/"private"/name
    issue=mode=="issue"
    seed=SEED[kind]+3
    projected={}
    pins={}
    for k,c in cases.items():
        ps=[r["claim"]["pins"]["value"] if r else None for r in raw[k]]
        cited={p[0] for p in ps if p}
        projected[k]=dict(c,pool={s:t for s,t in c["pool"].items() if s in cited})
        pins[k]=dict(id=k,pins=ps)
    book,idx=packager(projected,seed,8)
    inspect_book(projected,book,idx)
    if issue:
        directory.mkdir(mode=0o700)
    def compare(path,b):
        if issue:
            return write_once(path,b)
        require(path.read_bytes()==b,"changed issued file "+path.name)
        return sha(b)
    def view(c):
        alias=c["id"]
        info=idx[alias]
        return remap(pins[info["k"]],alias,{p:a for a,p in info["names"].items()})
    issuefile=root/f"checks/issue-{name}.json"
    digests={}
    mapping=compare(directory/"index.json",as_bytes(idx))
    packets=[]
    for i,batch in enumerate(book,1):
        p=directory/f"t{i:02d}"
        if issue:
            p.mkdir(mode=0o700)
        selectors=[view(c) for c in batch]
        digests[p.name]={a:compare(p/a,b) for a,b in {
            "instructions.md":(root/"protocol/point.md").read_bytes(),"reader.py":READER.read_bytes(),
            "pointer.py":Path(pointer.__file__).read_bytes(),"cases.json":as_bytes(batch),
            "pins.json":as_bytes(selectors)}.items()}
        packets.append((p,batch,selectors))
    config=dict(seed=seed,mapping=mapping,inputs=digests,frozen=frames.key(cases,raw))
    if issue:
        audited(issuefile,dict(config,ready=stamp()),True)
        print("attribution packets",len(packets))
        return
    ready=read(issuefile)["ready"]
    audited(issuefile,dict(config,ready=ready),False)
    heads=read(root/f"checks/{name}-delivery.json")
    require(set(heads)==set(digests),"incomplete heads")
    receipts,table={},{}
    for p,batch,selectors in packets:
        rows,receipts[p.name]=intake(p,heads[p.name],ready,batch,selectors)
        for row in rows:
            info=idx[row["id"]]
            k=info["k"]
            restored=remap(row,k,info["names"])
            verify_locations(cases[k],restored)
            require(k not in table,"duplicate")
            table[k]=restored["steps"]
    require(set(table)==set(cases),"missing")
    audited(root/f"checks/{name}-receipt.json",receipts,mode=="receive")
    audited(directory/"roles.json",table,mode=="receive")
    return table


def entered(cases,raw,rows):
    require(set(cases)==set(raw)==set(rows),"key coverage")
    retained,answers={},{}
    for k,c in cases.items():
        slots=[]
        for draft,t in zip(raw[k],rows[k],strict=True):
            if not draft:
                require(t==dict(type="absent"),"cannot fill an omitted answer")
            elif t["type"]=="tagged":
                v=t["claim"]
                require(draft["claim"]["pins"]["value"]==v["pins"]["value"] and
                        v["refs"]==draft["claim"]["refs"],"changed value or citation")
                verify_locations(c,dict(steps=[v]))
                slots.append(dict(type="claim",claim=v))
                continue
            else:
                require(t["type"]=="unattributed" and t["pin"]==draft["claim"]["pins"]["value"],
                        "unaccounted loss")
            slots.append(dict(type=t["type"]))
        if any(s["type"]=="claim" for s in slots):
            retained[k]=c
            answers[k]=slots
    return retained,answers


def forecasts(root,kind,cases,role_answers,capture=False):
    artifact=root/"private/probe/fitted.json"
    receipt=read(root/"checks/ef-offline.json")
    require(receipt["model_digest"]=="sha256:"+sha(artifact.read_bytes()) and receipt["disconnected"] is True,
            "unknown model")
    model=read(artifact)["model"]
    predictions={k:probe.predict(model,x) for k,x in probe.natural(cases,role_answers)}
    path=root/f"private/point-{kind}/predictions.json"
    digest=root/f"checks/predictions-{kind}.json"
    audited(path,predictions,capture)
    audited(digest,dict(at=stamp() if capture else read(digest)["at"],
                        authorities=receipt["model_digest"],count=len(predictions),
                        inputs=frames.key(cases,role_answers),digest=sha(path.read_bytes())),capture)
    return predictions


def action(root,kind,stage):
    cases,selections,answers,stats=span_task.replay(root,kind)
    visible,raw=exposed(cases,selections,answers)
    vname="values-"+kind
    bname="bindings-"+kind
    seed=SEED[kind]
    val={"amber":seed+1,"blue":seed+2}
    exam={"cobalt":seed+4,"denim":seed+5}
    if stage=="values":
        return singletons.issue_check(root,visible,raw,val,vname,rubric="value.md")
    values=singletons.collect_check(root,visible,raw,val,vname,stage=="attribute",rubric="value.md")
    for k in raw:
        for n,claim in enumerate(raw[k]):
            if claim:
                opinion("".join(t[k]["votes"][n] for t in values))
    if stage=="attribute":
        return point(root,kind,visible,raw,"issue")
    freeze=stage=="bind"
    roles=point(root,kind,visible,raw,"receive" if freeze else "check")
    retained,submitted=entered(visible,raw,roles)
    scores=forecasts(root,kind,retained,submitted,freeze)
    if freeze:
        return singletons.issue_check(root,retained,submitted,exam,bname)
    require(stage in ("receive","check"),"bad mode")
    capture=stage=="receive"
    exams=singletons.collect_check(root,retained,submitted,exam,bname,capture)
    require(stats["ended"]<=read(root/f"checks/issue-{vname}.json")["ready"]
            <=read(root/f"checks/issue-point-{kind}.json")["ready"]
            <=read(root/f"checks/predictions-{kind}.json")["at"]
            <=read(root/f"checks/issue-{bname}.json")["ready"],"issuance order")
    import span_results
    return span_results.summarize(root,kind,cases,answers,values,roles,exams,scores,capture)


if __name__=="__main__":
    action(Path(os.environ["P516_SUPPLY"]),*sys.argv[1:])
