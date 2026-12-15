"""Frozen matched ONNX pass. It shares the mathematics and binary with the first span pass."""
from pathlib import Path
from importlib.metadata import version
import os
import sys
import gzip
import json
import time
from tokenizers import Tokenizer

import frames
import span
import reading
import span_audit
import span_task
import swap_frame
from public_sample import require,stamp,as_bytes,write_once,sha
from collect import read,audited


def selections(cases,chosen):
    shared={}
    out={}
    require(set(cases)==set(chosen),"incomplete choices")
    for k,c in cases.items():
        v=chosen[k]
        require(len(v)==len(set(v))==4 and shared.setdefault(k.split(".")[0],v)==v,"not matched")
        if reading.restricted(c):
            out[k]=[]
        else:
            span.prepare_case(c,v)
            out[k]=v
    return out


def anchors(cases,families):
    pins={}
    for k,f in families.items():
        for j,x in enumerate(f.get("requests",[])):
            pins[k+"."+str(j)]=[dict(type="span",pin=p) for p in (x["a"]["year"],x["b"]["value"])]
    return span_audit.exposed(cases,{k:list(c["pool"]) for k,c in cases.items()},pins)


def plan(root):
    folder=root/"private/swaps"
    check=root/"checks"
    previous=read(check/"swaps-receipts.json")
    cases=read(folder/"canonical.json")
    chosen=read(folder/"chosen.json")
    require(frames.key(cases)==previous["pool"] and frames.key(chosen)==previous["selection"],"changed sample")
    task=read(check/"issue-swap-register.json")
    receipt=read(check/"swap-register-receipt.json")
    require(task["bodies"]==frames.key(cases) and set(task["inputs"])==set(receipt) and
            all(t["sealed"]>=task["ready"] for t in receipt.values()),"incomplete source review")
    sel=selections(cases,chosen)
    hdr=dict(source=frames.key(cases,sel),sealed=frames.key(receipt),models=read(check/"onnx-files.json"),
             packages={p:version(p) for p in ("numpy","onnxruntime","tokenizers")},
             code={p.name:sha(p.read_bytes()) for p in (Path(__file__),Path(span.__file__),
                   Path(reading.__file__),Path(span_task.__file__),root/"protocol/iirc-content.md",
                   root/"protocol/swap-judgments.md")})
    return cases,sel,hdr,max(t["sealed"] for t in receipt.values())


def extract(root,run=False):
    cases,sel,hdr,last=plan(root)
    base=root/"private/extract-sa"
    if run:
        base.mkdir(mode=0o700)
        write_once(base/"lock.json",as_bytes(dict(time=stamp(),header=hdr)))
        start=time.monotonic()
        tok,engine=span.engine(root/"private/reader-onnx",hdr["models"])
        files={}
        for i,(k,docs) in enumerate(sorted(sel.items()),1):
            if not docs:
                continue
            r=span.run_row(cases[k],docs,tok,engine)
            data=gzip.compress(frames.pack(r).encode(),mtime=0)
            name=f"row-{i:04}.json.gz"
            files[name]=write_once(base/name,data)
            if i%20==0:
                print("CPU finished",i,flush=True)
        write_once(base/"end.json",as_bytes(dict(time=stamp(),seconds=time.monotonic()-start,files=files)))
    lock,end=read(base/"lock.json"),read(base/"end.json")
    span_task.confirm_header(lock["header"],hdr)
    require(last<=lock["time"]<=end["time"],"premature extraction")
    path=root/"private/reader-onnx/tokenizer.json"
    require(sha(path.read_bytes())==hdr["models"]["tokenizer.json"],"changed tokenizer")
    tok=Tokenizer.from_file(str(path))
    tok.enable_truncation(max_length=480,stride=96,strategy="only_second")
    answer,entries={},[]
    for i,(k,docs) in enumerate(sorted(sel.items()),1):
        if not docs:
            answer[k]=[dict(type="withheld",pin=None) for _ in cases[k]["steps"]]
            continue
        p=base/f"row-{i:04}.json.gz"
        data=p.read_bytes()
        require(sha(data)==end["files"][p.name],"edited log")
        r=json.loads(gzip.decompress(data))
        require(lock["time"]<=r["completed"]<=end["time"],"date change")
        answer[k]=span.replay_row(cases[k],docs,r,tok)
        entries.append(r)
    require(len(entries)==len(end["files"])==len(list(base.glob("row-*.json.gz"))),"record drift")
    report=dict(**span_task.summarize(answer,entries),wall_seconds=end["seconds"],ended=end["time"],
                pins=frames.key(answer),evidence_digest=frames.key(end["files"]))
    audited(base/"answers.json",answer,run)
    audited(root/"checks/extract-sa.json",report,run)
    return cases,sel,answer,report


def point_all(root,cases,sel,answer,mode):
    families=read(root/"private/swaps/families.json")
    require(frames.key(families)==read(root/"checks/swaps-receipts.json")["links"],"changed author")
    channels={"sa":span_audit.exposed(cases,sel,answer),"sb":anchors(cases,families)}
    out={}
    for key,(visible,raw) in channels.items():
        roles=span_audit.point(root,key,visible,raw,mode,packager=swap_frame.decks)
        if roles is not None:
            out[key]=(*span_audit.entered(visible,raw,roles),roles)
    return out


if __name__=="__main__":
    root=Path(os.environ["P516_SUPPLY"])
    mode=sys.argv[1]
    require(mode in ("run","point","receive","check","replay"),"bad mode")
    cases,sel,answer,report=extract(root,mode=="run")
    print(report)
    if mode in ("point","receive","check"):
        point_all(root,cases,sel,answer,"issue" if mode=="point" else mode)
