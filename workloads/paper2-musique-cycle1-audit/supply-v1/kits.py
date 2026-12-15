"""Topic-separated author packets and immutable receipts."""
import os
from pathlib import Path
import json
import families
import frames
from public_sample import sha,write_once,stamp,require
from collect import read, audited

TOPICS=("sports exhibitions","visual arts","commerce","student events","civic festivals",
        "music and theater","farming competitions","libraries and archives")


def inputs(root,topic):
    return {"instructions.md":("Your assigned domain is "+topic+".\n\n").encode()+
             (root/"protocol/kit.md").read_bytes(),"families.py":Path(families.__file__).read_bytes()}


def stage(root):
    base=root/"private/fiction"
    base.mkdir(mode=0o700)
    packet={}
    for j,topic in enumerate(TOPICS,1):
        p=base/f"f{j:02d}"
        p.mkdir(mode=0o700)
        packet[p.name]={k:write_once(p/k,v) for k,v in inputs(root,topic).items()}
    specs={n:sha((root/"protocol"/(n+".md")).read_bytes()) for n in ("kit","fiction","transfer-lock")}
    frames.save(root/"checks/issue-kits.json",dict(ready=stamp(),inputs=packet,specs=specs))


def verify(p,pins,digest,ready):
    require(all(sha((p/k).read_bytes())==v for k,v in pins.items()),"source changed")
    files=sorted((p/"attempts").glob("*.raw"))
    require(len(files)>0 and len(files)==len(list((p/"attempts").glob("*.json"))),"absent draft")
    log=[]
    for i,path in enumerate(files,1):
        raw=path.read_bytes()
        meta=read(path.with_suffix(".json"))
        require(sha(raw)==meta["sha"] and ready<=meta["time"] and path.stem==f"{i:03d}"
                and meta["cmd"] in ("check","seal"),"bad attempt")
        try:
            rows=families.parse(raw,partial=meta["cmd"]=="check")
        except ValueError as e:
            require(str(e)==meta.get("error"),"error mismatch")
        else:
            require(meta["n"]==len(rows) and not meta.get("error"),"attempt drift")
            require(meta["cmd"]!="seal" or i==len(files),"earlier seal")
        log.append(meta)
    require(meta["cmd"]=="seal" and not meta.get("error"),"no final lock")
    require(raw==(p/"work.json").read_bytes()==(p/"sealed.json").read_bytes() and sha(raw)==digest,
            "changed return")
    return rows,dict(log=frames.key(log),checks=len(log),errors=sum("error" in x for x in log),
                     sealed=meta["time"],hash=digest)


def completed(root,capture=False):
    log=read(root/"checks/issue-kits.json")
    heads=read(root/"checks/kit-delivery.json")
    require(set(log["inputs"])==set(heads),"author coverage")
    for name,digest in log["specs"].items():
        require(sha((root/"protocol"/(name+".md")).read_bytes())==digest,"changed experiment")
    base=root/"private/fiction"
    out,records={},{}
    for j,topic in enumerate(TOPICS,1):
        code=f"f{j:02d}"
        pins={k:sha(v) for k,v in inputs(root,topic).items()}
        require(log["inputs"][code]==pins,"wrong domain")
        rows,records[code]=verify(base/code,pins,heads[code],log["ready"])
        for i,row in enumerate(rows,1):
            out[f"{code}.{i}"]=dict(kit=row,domain=topic,split="train" if j<=5 else "stress")
    audited(base/"grammars.json",out,capture)
    audited(root/"checks/kit-receipt.json",records,capture)
    return out


if __name__=="__main__":
    import sys
    base=Path(os.environ["P516_SUPPLY"])
    if sys.argv[1:]==["stage"]:
        stage(base)
    else:
        items=completed(base,sys.argv[1:]==["receive"])
        print(len(items),sum("skip" in s["kit"] for s in items.values()))
