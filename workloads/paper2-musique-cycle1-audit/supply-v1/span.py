"""Frozen reader. Resolve dependencies via exact source occurrences, including null decisions."""
from collections import Counter
import math
from pathlib import Path
import re
import time
import hashlib

from public_sample import require, stamp
import frames
from collect import read


def legal(body,i,j):
    return (0<=i<j<=len(body) and not body[i].isspace() and not body[j-1].isspace() and
            (not i or not body[i-1].isalnum() or not body[i].isalnum()) and
            (j==len(body) or not body[j-1].isalnum() or not body[j].isalnum()) and
            any(t.isalnum() for t in body[i:j]))


def candidates(body,coords,start,end,null):
    require(len(coords)==len(start)==len(end),"shape mismatch")
    for i,p in enumerate(coords):
        if p is None or p[0]>=p[1]:
            continue
        for j in range(i,min(i+24,len(coords))):
            if coords[j] is None:
                break
            left,right=p[0],coords[j][1]
            if legal(body,left,right):
                yield start[i]+end[j]-null,left,right


def choose(options):
    valid=[c for c in options if c is not None and c["margin"]>0]
    if valid:
        return min(valid,key=lambda c:(-c["margin"],c["number"],c["begin"],c["end"],c["window"]))
    return None


def query(step,preceding):
    deps=[int(i)-1 for i in re.findall(r"#(\d+)",step)]
    if any(not 0<=k<len(preceding) or not preceding[k] for k in deps):
        return None
    return re.sub(r"#(\d+)",lambda m:preceding[int(m[1])-1],step)


def audit_pick(case,selected,pick):
    n,pid=pick["number"],pick["pid"]
    require(type(n) is int and 0<=n<len(selected) and selected[n]==pid,"source mismatch")
    b,e=pick["begin"],pick["end"]
    body=case["pool"][pid]["body"]
    require(legal(body,b,e) and math.isfinite(pick["margin"]),"broken span")
    return [pid,"body",b,e,body[b:e]]


def best_window(case,selected,window):
    pid=window["pid"]
    n=window["number"]
    require(selected[n]==pid and len(window["coords"])<=480,"wrong passage or input too long")
    best=None
    for value,start,end in candidates(case["pool"][pid]["body"],window["coords"],
                                      window["start"],window["end"],window["null"]):
        require(math.isfinite(value),"nonfinite margin")
        rank=(-value,start,end)
        if best is None or rank<best:
            best=rank
    if best is None:
        return None
    return dict(pid=pid,number=n,window=window["window"],margin=-best[0],begin=best[1],end=best[2])


def prepare_case(case,selection):
    require(len(case["steps"])==2 and 0<len(case["pool"])<=20 and
            0<len(selection)<=4 and len(set(selection))==len(selection)
            and set(selection)<=set(case["pool"]),"wrong selection")
    return dict(question=case["question"],steps=list(case["steps"]),
                pool={k:case["pool"][k] for k in selection})


def engine(directory,pins):
    import onnxruntime as ort
    from tokenizers import Tokenizer
    for name,digest in pins.items():
        file=directory/name
        with file.open("rb") as f:
            require(not file.is_symlink() and hashlib.file_digest(f,"sha256").hexdigest()==digest,
                    "model drift")
    require(pins["model.onnx"]=="c8a6cf87089f3c92ba4ee35610fdd3c03f38136fb10133a19ffd23e71d60e49c",
            "unknown checkpoint")
    tok=Tokenizer.from_file(str(directory/"tokenizer.json"))
    tok.enable_truncation(max_length=480,stride=96,strategy="only_second")
    opts=ort.SessionOptions()
    opts.intra_op_num_threads=1
    opts.inter_op_num_threads=1
    model=ort.InferenceSession(str(directory/"model.onnx"),opts,providers=["CPUExecutionProvider"])
    require(model.get_providers()==["CPUExecutionProvider"] and
            [t.name for t in model.get_inputs()]==["input_ids","attention_mask"],"runtime mismatch")
    return tok,model


def windows(question,page,tokenizer):
    prefix=page["title"]+"\n"
    raw=prefix+page["body"]
    offset=len(prefix)
    require(len(tokenizer.encode(question,add_special_tokens=False).ids)<370,"step too long")
    first=tokenizer.encode(question,raw)
    for n,enc in enumerate([first,*first.overflowing]):
        coords=[[l-offset,r-offset] if side==1 and l>=offset and r<=len(raw) else None
                for (l,r),side in zip(enc.offsets,enc.sequence_ids,strict=True)]
        yield n,coords,enc


def run_row(case,selection,tokenizer,model):
    import numpy as np
    prepare_case(case,selection)
    values,steps=[],[]
    for step in case["steps"]:
        q=query(step,values)
        if not q:
            steps.append(dict(type="blocked",runs=[]))
            values.append(None)
            continue
        started=time.monotonic()
        runs=[]
        try:
            for num,p in enumerate(selection):
                for j,coords,enc in windows(q,case["pool"][p],tokenizer):
                    x={"input_ids":np.asarray([enc.ids],dtype=np.int64),
                       "attention_mask":np.asarray([enc.attention_mask],dtype=np.int64)}
                    s,e=model.run(["start_logits","end_logits"],x)
                    start,end=s[0].tolist(),e[0].tolist()
                    null=start[0]+end[0]
                    runs.append(dict(window=j,pid=p,number=num,coords=coords,start=start,end=end,
                                     null=null,encoded=frames.key(enc.ids,enc.attention_mask)))
            best=choose(best_window(case,selection,r) for r in runs)
            pin=audit_pick(case,selection,best) if best is not None else None
            steps.append(dict(type="span" if pin else "null",pin=pin,best=best,runs=runs,q=frames.key(q),
                              seconds=time.monotonic()-started))
            values.append(pin[-1] if pin else None)
        except Exception as e:
            steps.append(dict(type="error",runs=runs,error=type(e).__name__,
                              seconds=time.monotonic()-started))
            values.append(None)
    return dict(id=case["id"],selection=selection,steps=steps,completed=stamp())


def replay_row(case,selection,entry,tokenizer):
    prepare_case(case,selection)
    require(entry["id"]==case["id"] and selection==entry["selection"],"selection mismatch")
    values=[]
    for step,r in zip(case["steps"],entry["steps"],strict=True):
        q=query(step,values)
        if not q:
            require(r==dict(type="blocked",runs=[]),"broken dependency")
            values.append(None)
            continue
        if r["type"]=="error":
            require(bool(r.get("error")),"unlogged error")
            values.append(None)
            continue
        require(r["q"]==frames.key(q),"query mismatch")
        specs=[]
        for num,p in enumerate(selection):
            for j,coords,enc in windows(q,case["pool"][p],tokenizer):
                specs.append((p,num,j,coords,frames.key(enc.ids,enc.attention_mask)))
        for spec,run in zip(specs,r["runs"],strict=True):
            require(spec==(run["pid"],run["number"],run["window"],run["coords"],run["encoded"]),
                    "changed window")
            require(run["null"]==run["start"][0]+run["end"][0],"null score drift")
        best=choose(best_window(case,selection,d) for d in r["runs"])
        pin=audit_pick(case,selection,best) if best is not None else None
        require(best==r["best"] and pin==r["pin"] and r["type"]==("span" if pin else "null"),
                "incorrect span")
        values.append(pin[-1] if pin else None)
    return [dict(type=s["type"],pin=s.get("pin")) for s in entry["steps"]]
