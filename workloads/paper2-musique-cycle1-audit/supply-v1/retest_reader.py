"""New measurement cohort. A single run, immutable logits, two blinded panels."""
from pathlib import Path
from importlib.metadata import version
from contextlib import contextmanager
import json,gzip,time
import os,sys

from tokenizers import Tokenizer
import span,span_task,span_audit
import reading,frames,probe
import iirc_register,singletons
import swap_rules
from collect import read,audited,decide
from public_sample import require,stamp,sha,as_bytes,write_once
from measures import verify_locations


def plan(cases):
    require(all(len(v["pool"])==10 and len(v["steps"])==2 for v in cases.values()),"changed inventory")
    return span_task.plans(cases,"composed")


def extract(root,run=False):
    source=root/"private/retest"
    cases=iirc_register.canonical(source)
    receipts=read(source/"checks/iirc-register-receipt.json")
    issued=read(source/"checks/issue-iirc-register.json")
    packs={k for r in issued["roles"].values() for k in r["inputs"]}
    heads=read(source/"checks/iirc-register-delivery.json")
    require(set(receipts)==packs|set(issued["roles"]) and packs==set(heads)
            and issued["cases"]==frames.key(cases) and
            all(heads[k]==receipts[k]["sha256"] for k in packs),"bad review")
    last=max(receipts[k]["sealed"] for k in packs)
    sel=plan(cases)
    folder=root/"private/extract-retest"
    hdr=dict(source=frames.key(cases,sel),sealed=frames.key(receipts),models=read(root/"checks/onnx-files.json"),
             packages={p:version(p) for p in ("numpy","onnxruntime","tokenizers")},
             code={p.name:sha(p.read_bytes()) for p in (Path(__file__),Path(span.__file__),
                   Path(reading.__file__),Path(span_task.__file__),root/"protocol/retest-draw.md",
                   root/"protocol/retest-audit.md",root/"protocol/iirc-content.md",root/"protocol/swap-judgments.md")})
    if run:
        folder.mkdir(mode=0o700)
        write_once(folder/"lock.json",as_bytes(dict(time=stamp(),header=hdr)))
        write_once(folder/"selection.json",as_bytes(sel))
        start=time.monotonic()
        tok,engine=span.engine(root/"private/reader-onnx",hdr["models"])
        files={}
        for i,(k,docs) in enumerate(sorted(sel.items()),1):
            if docs:
                r=span.run_row(cases[k],docs,tok,engine)
                data=gzip.compress(frames.pack(r).encode(),mtime=0)
                name=f"row-{i:04}.json.gz"
                files[name]=write_once(folder/name,data)
                if i%20==0:
                    print("CPU finished",i,flush=True)
        write_once(folder/"end.json",as_bytes(dict(time=stamp(),seconds=time.monotonic()-start,files=files)))
    lock,end=read(folder/"lock.json"),read(folder/"end.json")
    span_task.confirm_header(lock["header"],hdr)
    require(last<=lock["time"]<=end["time"] and sel==read(folder/"selection.json"),"late reviews or changed inputs")
    path=root/"private/reader-onnx/tokenizer.json"
    require(sha(path.read_bytes())==hdr["models"]["tokenizer.json"],"wrong tokenizer")
    tok=Tokenizer.from_file(str(path))
    tok.enable_truncation(max_length=480,stride=96,strategy="only_second")
    answer,entries={},[]
    for i,(k,docs) in enumerate(sorted(sel.items()),1):
        if not docs:
            answer[k]=[dict(type="withheld",pin=None) for _ in cases[k]["steps"]]
            continue
        p=folder/f"row-{i:04}.json.gz"
        data=p.read_bytes()
        require(sha(data)==end["files"][p.name],"edited log")
        r=json.loads(gzip.decompress(data))
        require(lock["time"]<=r["completed"]<=end["time"],"date change")
        answer[k]=span.replay_row(cases[k],docs,r,tok)
        entries.append(r)
    require(len(entries)==len(end["files"])==len(list(folder.glob("row-*.json.gz"))),"record drift")
    report=dict(**span_task.summarize(answer,entries),wall_seconds=end["seconds"],ended=end["time"],
                pins=frames.key(answer),evidence_digest=frames.key(end["files"]))
    audited(folder/"answers.json",answer,run)
    audited(root/"checks/extract-retest.json",report,run)
    return cases,sel,answer,report


@contextmanager
def additional_seed():
    """Supply the fixed seed to the generic issuer, restoring the registry on exit."""
    require("retest" not in span_audit.SEED,"seed conflict")
    span_audit.SEED["retest"]=51616110
    try:
        yield
    finally:
        del span_audit.SEED["retest"]


def roles_for(stage):
    return {"first":dict(coral=51616114,dew=51616115),"second":dict(elm=51616116,fern=51616117)}[stage]


def closed(k,c,slots,regs,prob):
    verify_locations(c,dict(steps=slots))
    out=swap_rules.decisions(c,slots,regs,[prob.get(f"{k}/{i}") for i in range(2)])
    del out["link"]
    for m in swap_rules.LINKED:
        del out["choice"][m+"&year"]
    return out


def forecast(root,mode):
    cases,sel,answer,report=extract(root)
    visible,raw=span_audit.exposed(cases,sel,answer)
    with additional_seed():
        roles=span_audit.point(root,"retest",visible,raw,mode)
    if mode=="issue":
        return
    formed,values=span_audit.entered(visible,raw,roles)
    capture=mode=="receive"
    prob=span_audit.forecasts(root,"retest",formed,values,capture)
    src=root/"private/retest"
    canonical,tables,_=iirc_register.receive(src)
    require(canonical==cases,"changed sources")
    predictions={}
    for k,c in cases.items():
        slots=values.get(k,[dict(type=x["type"]) for x in roles.get(k,answer[k])])
        require(k in values or all(d["type"] not in ("span","tagged","claim") for d in slots),"untracked loss")
        predictions[k]=closed(k,c,slots,[t[k] for t in tables],prob)
    path=root/"checks/rules-retest.json"
    now=stamp() if capture else read(path)["time"]
    audited(src/"forecasts.json",predictions,capture)
    audited(path,dict(time=now,key=frames.key(predictions),submitted=frames.key(formed,values),
                 sources=frames.key(tables),code={p.name:sha(p.read_bytes()) for p in
                 (Path(__file__),Path(swap_rules.__file__),Path(probe.__file__),Path(decide.__file__),
                  Path(probe.features.__file__),Path(probe.probe_model.__file__),Path(span_audit.__file__))}),capture)
    receipts=read(root/"checks/point-retest-receipt.json")
    point=read(root/"checks/issue-point-retest.json")
    require(report["ended"]<=point["ready"] and point["seed"]==51616113 and
            max(r["sealed"] for r in receipts.values())<=read(root/"checks/predictions-retest.json")["at"]<=now,
            "wrong schedule")
    return formed,values,predictions,tables,now


def issue(root):
    retained,values,_,_,at=forecast(root,"check")
    for stage in ("first","second"):
        singletons.issue_check(root,retained,values,roles_for(stage),"retest-"+stage)
        require(read(root/f"checks/issue-retest-{stage}.json")["ready"]>=at,"premature judgments")


if __name__=="__main__":
    root=Path(os.environ["P516_SUPPLY"])
    mode=sys.argv[1]
    if mode in ("run","replay"):
        print(extract(root,mode=="run")[-1])
    elif mode=="point":
        forecast(root,"issue")
    elif mode in ("freeze","check"):
        p=forecast(root,"receive" if mode=="freeze" else "check")
        print("requests",len(p[2]),"with claims",len(p[0]))
    elif mode=="issue":
        issue(root)
    else:
        raise ValueError("unknown stage")
