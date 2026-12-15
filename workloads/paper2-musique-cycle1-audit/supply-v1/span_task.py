"""One extractive pass per source with full logit replay. Never fits an extractor."""
from pathlib import Path
from importlib.metadata import version
from collections import Counter
import time
import os
import sys
import json
import gzip

import frames
import reading
from public_sample import require, sha, stamp, write_once, as_bytes
from collect import read, audited
import span
from tokenizers import Tokenizer

SOURCES=("human","composed")


def sources(root,kind):
    require(kind in SOURCES,"unsupported frame")
    if kind=="composed":
        base=root/"private/grounded"
        issued=read(root/"checks/issue-composed.json")
        require(sha((base/"canonical.json").read_bytes())==issued["bodies"],"unexpected articles")
        full=read(base/"canonical.json")
        selected={k:v for k,v in full.items() if k.endswith(".0")}
        require(len(selected)==57 and len(full)==2*len(selected),"omission variants not allowed")
        evidence=root/"checks/composed-receipt.json"
        logs=read(evidence)
        require(set(logs)=={"iris","jade"} and all(len(d["receipts"])==12 for d in logs.values()),
                "unsealed registers")
    else:
        import iirc_register
        selected=iirc_register.canonical(root)
        evidence=root/"checks/iirc-register-receipt.json"
        logs=read(evidence)
        issued=read(root/"checks/issue-iirc-register.json")
        require(set(logs)=={n for d in issued["roles"].values() for n in d["inputs"]}|set(issued["roles"]),
                "incomplete registers")
    return selected,sha(evidence.read_bytes())


def plans(cases,kind):
    require(kind in SOURCES,"unrecognized kind")
    out={}
    for k,s in cases.items():
        if kind=="human":
            selected=sorted(s["pool"])[:4]
        else:
            selected=reading.prepare(s)["selected"]
        if reading.restricted(s):
            selected=[]
        if selected:
            span.prepare_case(s,selected)
        out[k]=selected
    return out


def confirm_header(observed,expected):
    require(observed==expected,"different execution inputs")


def summarize(values,entries):
    n=Counter(x["type"] for row in values.values() for x in row)
    return dict(contexts=len(values),positions=sum(n.values()),submitted=n["span"],counts=n,
                all_submitted=sum(all(x["type"]=="span" for x in row) for row in values.values()),
                windows=sum(len(s["runs"]) for r in entries for s in r["steps"]),
                reader_seconds=sum(s.get("seconds",0) for r in entries for s in r["steps"]))


def schedule(root,kind):
    cases,receipt=sources(root,kind)
    selections=plans(cases,kind)
    hdr=dict(corpus=kind,source_digest=frames.key(cases),receipt=receipt,selection=frames.key(selections),
             models=read(root/"checks/onnx-files.json"),packages={p:version(p) for p in (
                 "numpy","onnxruntime","tokenizers")},code={p.name:sha(p.read_bytes()) for p in (
                 Path(__file__),Path(span.__file__),Path(reading.__file__),root/"protocol/iirc-content.md")})
    return cases,selections,hdr


def run(root,kind):
    cases,selections,hdr=schedule(root,kind)
    folder=root/"private"/("extract-"+kind)
    folder.mkdir(mode=0o700)
    write_once(folder/"lock.json",as_bytes(dict(time=stamp(),header=hdr)))
    write_once(folder/"selection.json",as_bytes(selections))
    start=time.monotonic()
    tokenizer,model=span.engine(root/"private/reader-onnx",hdr["models"])
    for i,(k,sel) in enumerate(sorted(selections.items()),1):
        if not sel:
            continue
        row=span.run_row(cases[k],sel,tokenizer,model)
        write_once(folder/f"row-{i:04}.json.gz",gzip.compress(frames.pack(row).encode(),mtime=0))
        if i%20==0:
            print(kind,"processed",i,flush=True)
    write_once(folder/"end.json",as_bytes(dict(time=stamp(),seconds=time.monotonic()-start,
                 files={p.name:sha(p.read_bytes()) for p in sorted(folder.glob("row-*.json.gz"))})))
    return replay(root,kind,True)


def replay(root,kind,capture=False):
    cases,selections,hdr=schedule(root,kind)
    folder=root/"private"/("extract-"+kind)
    lock=read(folder/"lock.json")
    confirm_header(lock["header"],hdr)
    require(read(folder/"selection.json")==selections,"different visits")
    end=read(folder/"end.json")
    path=root/"private/reader-onnx/tokenizer.json"
    require(sha(path.read_bytes())==hdr["models"]["tokenizer.json"],"different tokenizer")
    tok=Tokenizer.from_file(str(path))
    tok.enable_truncation(max_length=480,stride=96,strategy="only_second")
    answer={}
    entries=[]
    for i,(k,sel) in enumerate(sorted(selections.items()),1):
        if not sel:
            answer[k]=[dict(type="withheld",pin=None) for _ in cases[k]["steps"]]
            continue
        p=folder/f"row-{i:04}.json.gz"
        data=p.read_bytes()
        require(sha(data)==end["files"][p.name],"changed record")
        entry=json.loads(gzip.decompress(data))
        require(lock["time"]<=entry["completed"]<=end["time"],"log time drift")
        answer[k]=span.replay_row(cases[k],sel,entry,tok)
        entries.append(entry)
    require(len(entries)==len(end["files"])==len(list(folder.glob("row-*.json.gz"))),"extra entry")
    stats=dict(**summarize(answer,entries),wall_seconds=end["seconds"],pins=frames.key(answer),
               ended=end["time"],evidence_digest=frames.key(end["files"]))
    audited(folder/"answers.json",answer,capture)
    audited(root/f"checks/extract-{kind}.json",stats,capture)
    return cases,selections,answer,stats


if __name__=="__main__":
    root=Path(os.environ["P516_SUPPLY"])
    kind,mode=sys.argv[1:]
    output=run(root,kind) if mode=="run" else replay(root,kind)
    print(output[-1])
