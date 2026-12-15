"""Single issue and independent replay of two isolated source registrations."""
from collections import Counter
from pathlib import Path
import os,sys

import public_sample as s
import frames,measures
from public_sample import READER,sha,stamp,as_bytes,write_once,require
from collect import audited,read,verify_stage

PIN="375c677a23b6295d56c7599cde16c0f5d7fdc950220b25760bbe4f8315610be3"
ROLES={"copper":51616611,"jade":51616612}
GROUPS=("all","unused","strict")


def plan(pool,mode):
    require(mode in GROUPS,"mode")
    take=set(pool["selected"])
    if mode=="unused":
        take-=set(pool["overlap_title"])
    if mode=="strict":
        take=set(pool["novel_title"])
    z=[(i,g) for i,g in zip(pool["selected"],pool["labels"],strict=True) if i in take]
    require([i for i,g in z]==sorted(take),"order")
    return dict(strata={k:dict(n=n,N=n) for k,n in Counter(g for i,g in z).items()},ordered_draw=z)


def inputs(root):
    p=root/"protocol"
    return {f.name:sha(f.read_bytes()) for f in (p/"instructions.md",p/"passage-intake.md",
              p/"passage-draw.md",p/"granularity.md",READER,Path(s.__file__),Path(__file__))}


def scope(root):
    base=root/"private/passage"
    pool=read(base/"pool.json")
    require(frames.key(pool)==PIN and len(pool["selected"])==399,"pool")
    return base,pool


def build(root,pool):
    pairs=frames.all_pairs(root)
    require([frames.key(pairs[i]) for i in pool["selected"]]==pool["hashes"],"different cases")
    return s.canonical(pairs,pool["selected"])


def issue(root):
    base,pool=scope(root)
    cases=build(root,pool)
    log=dict(files=inputs(root),started=stamp(),roles={},frame=PIN)
    log["questions"]=write_once(base/"canonical.json",as_bytes(cases))
    for role,seed in ROLES.items():
        book,mapping=s.packets(cases,seed)
        s.inspect_book(cases,book,mapping)
        require(len(book)==80,"packets")
        dest=write_once(base/(role+".json"),as_bytes(mapping))
        pins={}
        for i,batch in enumerate(book,1):
            name=role[0]+f"{i:02d}"
            here=base/name
            here.mkdir(mode=0o700)
            pins[name]={k:write_once(here/k,data) for k,data in {
                "instructions.md":(root/"protocol/instructions.md").read_bytes(),
                "reader.py":READER.read_bytes(),"cases.json":as_bytes(batch)}.items()}
        log["roles"][role]=dict(mapping=dest,seed=seed,inputs=pins)
    log["ready"]=stamp()
    audited(root/"checks/issue-passage.json",log,True)
    print(len(cases),log["ready"])


def receive(root,capture=False):
    base,pool=scope(root)
    meta=read(root/"checks/issue-passage.json")
    seals=read(root/"checks/passage-delivery.json")
    require(meta["files"]==inputs(root) and meta["frame"]==PIN,"instructions")
    require(set(seals)=={k for v in meta["roles"].values() for k in v["inputs"]},"deliveries")
    cases=read(base/"canonical.json")
    require(meta["questions"]==sha((base/"canonical.json").read_bytes()) and
            cases==build(root,pool),"original contexts")
    sheets={}
    logs={}
    for role,seed in ROLES.items():
        record=meta["roles"][role]
        require(record["seed"]==seed and all(v["instructions.md"]==meta["files"]["instructions.md"]
                for v in record["inputs"].values()),"plan")
        sheet,log=verify_stage(base,cases,role,record,meta["ready"],seals)
        audited(base/f"register-{role}.json",sheet,capture)
        sheets[role]=sheet
        logs[role]=log
    audited(root/"checks/passage-receipt.json",logs,capture)
    result={k:measures.aggregate(plan(pool,k),*sheets.values()) for k in GROUPS}
    audited(root/"checks/passage-results.json",result,capture)
    return pool,cases,sheets,result


if __name__=="__main__":
    mode,=sys.argv[1:]
    root=Path(os.environ["P516_SUPPLY"])
    if mode=="issue":
        issue(root)
    elif mode in ("record","check"):
        d=receive(root,mode=="record")[3]
        print([(k,d[k]["pairs"],d[k]["Q_bounds"]) for k in d])
    else:
        raise ValueError(mode)
