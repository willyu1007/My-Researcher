"""Build a training-only inventory and seal blind predictions before any scoring comparison."""
from pathlib import Path
from collections import Counter
import gzip
import hashlib
from importlib.metadata import version
import math
import os
import sys
from statistics import mean

import kits
import features
import worlds
import frames
import local_run
import probe_model
from probe_model import fit, predict
from public_sample import sha, write_once, as_bytes, require, stamp
from collect import read, audited
from evaluate import confusion


def synthetic(data):
    for family,record in data.items():
        if "skip" in record["kit"]:
            continue
        for changed in ([False] if record["split"]=="train" else [False,True]):
            for w in worlds.expand(record["kit"],changed):
                for e in w["trials"]:
                    if e["claim"] is None:
                        continue
                    yield dict(family=family,world=w["id"],kind=e["kind"],
                               split="reordered" if changed else record["split"],y=e["target"],
                               x=features.features_for(w,e))


def natural(cases,outputs):
    for k,c in sorted(cases.items()):
        prior=[]
        for j,slot in enumerate(outputs[k]):
            if slot["type"]=="claim":
                yield f"{k}/{j}",features.vector(c,j,slot["claim"],prior)
            prior.append(slot.get("claim"))


def summary(rows,probs):
    def channel(part):
        return confusion([(s>=.5,r["y"]) for r,s in part])
    out={}
    for split in ("train","stress","reordered"):
        cur=[(r,s) for r,s in zip(rows,probs,strict=True) if r["split"]==split]
        if not cur:
            continue
        families={r["family"] for r,s in cur}
        by_f={f:channel([(r,s) for r,s in cur if r["family"]==f]) for f in sorted(families)}
        kinds={r["kind"] for r,s in cur}
        out[split]=dict(grammars=len(families),worlds=len({r["world"] for r,s in cur}),
                        authors=len({f.split(".")[0] for f in families}),joint=channel(cur),
                        trivial=confusion([(True,r["y"]) for r,s in cur]),
                        per_family=by_f,macro_fpr=mean(v["negative_acceptance"] for v in by_f.values()),
                        macro_fnr=mean(v["positive_rejection"] for v in by_f.values()),kinds={
            name:dict(decisions=channel([(r,s) for r,s in cur if r["kind"]==name]),
                      probability_histogram=Counter(min(9,int(p*10)) for r,p in cur if r["kind"]==name))
            for name in sorted(kinds)})
    return out


def versions():
    return dict(python=".".join(map(str,sys.version_info[:3])),
                packages={p:version(p) for p in ("numpy","scipy","scikit-learn","joblib","threadpoolctl")})


def material(root):
    docs=kits.completed(root)
    training={f:r for f,r in docs.items() if r["split"]=="train"}
    records=[{k:r[k] for k in ("family","split","x","y")} for r in synthetic(training)]
    require(records and all(row["split"]=="train" for row in records),"training rows missing")
    columns=sorted(records[0]["x"])
    require(all(sorted(r["x"])==columns for r in records),"mismatched numeric features")
    return {"code/probe_model.py":Path(probe_model.__file__).read_bytes(),
            "code/versions.json":as_bytes(versions()),
            "data/training.json.gz":gzip.compress(frames.pack(records).encode(),compresslevel=6,mtime=0)}


def freeze(root,capture=False):
    base=root/"private/probe"
    if capture:
        base.mkdir(mode=0o700)
        (base/"workspace/code").mkdir(parents=True,mode=0o700)
        (base/"workspace/data").mkdir(mode=0o700)
    data=material(root)
    for k,v in data.items():
        p=base/"workspace"/k
        if capture:
            write_once(p,v)
        require(p.read_bytes()==v,"training file changed")
    sources=[Path(m.__file__) for m in (features,worlds,probe_model)]+[
        root/"protocol"/(p+".md") for p in ("fiction","transfer-lock","worlds")]
    contract=dict(inputs={k:sha(v) for k,v in data.items()},
                  definitions={p.name:sha(p.read_bytes()) for p in sources})
    audited(root/"checks/training-inputs.json",contract,capture)
    return contract


def apply(root,capture=False):
    freeze(root)
    base=root/"private/probe"
    receipt=read(root/"checks/ef-offline.json")
    artifact=(base/"fitted.json").read_bytes()
    require(receipt["model_digest"]=="sha256:"+sha(artifact) and receipt["disconnected"] is True,
            "unverified fitted model")
    fitted=read(base/"fitted.json")
    model=fitted["model"]
    require(fitted["feature_digest"]==sha((base/"workspace/data/training.json.gz").read_bytes()),
            "unbound features")
    rows=list(synthetic(kits.completed(root)))
    probs=[predict(model,r["x"]) for r in rows]
    metrics=summary(rows,probs)
    train=metrics["train"]["joint"]
    require(train["counts"]["TP"]+train["counts"]["TN"]==fitted["training_correct"] and
            train["total"]==model["examples"],"wrong fit")
    cases,jobs,outputs,_=local_run.replay(root)
    natural_blind={k:predict(model,x) for k,x in natural(cases,outputs)}
    audit_names=("family","world","kind","split","y")
    anonymous=[dict({k:r[k] for k in audit_names},probability=p) for r,p in zip(rows,probs,strict=True)]
    audited(base/"public-scores.json",natural_blind,capture)
    audited(base/"synthetic-scores.json",anonymous,capture)
    audited(root/"checks/probe.json",metrics,capture)
    seals=dict(model=sha(artifact),unfiltered=sha((base/"public-scores.json").read_bytes()),
               synthetic=sha((base/"synthetic-scores.json").read_bytes()))
    path=root/"checks/prediction-lock.json"
    if capture:
        write_once(path,as_bytes(dict(time=stamp(),digests=seals)))
    require(read(path)["digests"]==seals,"predictions changed")
    return metrics


if __name__=="__main__":
    root=Path(os.environ["P516_SUPPLY"])
    if sys.argv[1:]==["stage"]:
        print(freeze(root,True)["inputs"])
    elif sys.argv[1:]==["confirm"]:
        print(freeze(root)["inputs"])
    else:
        result=apply(root,sys.argv[1:]==["apply"])
        print({k:[v["grammars"],v["worlds"],v["joint"]["counts"]] for k,v in result.items()})
