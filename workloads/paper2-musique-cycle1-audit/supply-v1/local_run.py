"""Local, once-only public reader. Offline. Replay consumes the recorded complete prefix."""
from pathlib import Path
import argparse
import hashlib
import json
import os
import sys
import subprocess
import time
from collections import Counter
from public_sample import HERE, require, sha, stamp, as_bytes, write_once
from frames import pack, save
import reading

MANIFEST = HERE.parent/"data/protocol/model_manifest.json"
REV = "c26a38f6a37d0a51b4e9a1eb3026530fa35d9fed"
REPO = "mlx-community/Qwen2.5-7B-Instruct-4bit"
TIME_LIMIT = 1700


def read(path):
    return json.loads(path.read_bytes())


def model_directory():
    manifest = read(MANIFEST)
    require(manifest["repo_id"]==REPO and manifest["pinned_revision"]==REV, "checkpoint changed")
    d = Path.home()/".cache/huggingface/hub"/("models--"+REPO.replace("/","--"))/"snapshots"/REV
    require({p.name for p in d.iterdir()}==set(manifest["snapshot_files"]),"unexpected contents")
    for name,meta in manifest["snapshot_files"].items():
        p = d/name
        with p.open("rb") as stream:
            digest = hashlib.file_digest(stream,"sha256").hexdigest()
        require("sha256:"+digest==meta["sha256"] and p.stat().st_size==meta["byte_size"],
                "different checkpoint")
    return d


def plans(root):
    base = root/"private/public"
    issue = read(root/"checks/issue-public.json")
    require(sha((base/"canonical.json").read_bytes())==issue["canonical"],"question inputs changed")
    receipts = read(root/"checks/registration-receipt.json")
    require(sum(len(s["receipts"]) for s in receipts.values())==32,"register before local generation")
    cases = read(base/"canonical.json")
    excluded = set()
    for name,row,role in [("a06",10,"amber")]:
        view = read(base/name/"cases.json")[row-1]
        excluded.add(read(base/(role+".json"))[view["id"]]["k"].split(".")[0])
    jobs = {}
    for k,c in cases.items():
        jobs[k] = (dict(selected=[],scores={},inspected=[],reason="withheld")
                   if k.split(".")[0] in excluded else reading.prepare(c))
    return cases,jobs


def ledger_check(cases,jobs,entries,short):
    require(set(jobs)==set(cases),"incomplete plan")
    queue = reading.order(cases)
    served = [k for k in queue if jobs[k]["reason"]=="ok"]
    require([r["k"] for r in entries]==served[:len(entries)],"non-prefix queue")
    require(short or len(entries)==len(served),"unrecorded skips")
    raw = {r["k"]:r for r in entries}
    result = {}
    for k in queue:
        c,plan = cases[k],jobs[k]
        if k in raw:
            record = raw[k]
            if record["finish"]=="stop":
                result[k]=reading.decode(c,plan,record["text"])
                continue
            reason="truncated"
        else:
            reason = "unserved" if plan["reason"]=="ok" else "withheld"
        result[k] = [dict(type=reason) for _ in c["steps"]]
    return result


def summarize(output):
    return dict(contexts=len(output),slots=Counter(s["type"] for v in output.values() for s in v),
                invalid=Counter(s["reason"] for v in output.values() for s in v if s["type"]=="invalid"),
                multiple=Counter(name for v in output.values() for s in v for name in s.get("repeated",[])))


def generate(root):
    require(os.environ.get("HF_HUB_OFFLINE")=="1" and os.environ.get("TRANSFORMERS_OFFLINE")=="1",
            "offline loading only")
    base=root/"private/local"
    jobfile=base/"prompts.jsonl"
    require(sha(jobfile.read_bytes())==read(base/"lock.json")["queue"],"queue drift")
    import mlx.core as mx
    mx.set_default_device(mx.gpu)
    from mlx_lm import load, stream_generate
    from mlx_lm.sample_utils import make_sampler
    mx.random.seed(51615015)
    model, tokenizer = load(str(model_directory()),tokenizer_config={"trust_remote_code":False})
    sampler=make_sampler(temp=0.0)
    with jobfile.open() as tasks, (base/"raw.jsonl").open("x",encoding="utf-8") as out:
        for i,line in enumerate(tasks,1):
            k,messages=json.loads(line)
            rendered=tokenizer.apply_chat_template(messages,tokenize=False,add_generation_prompt=True)
            start=time.monotonic()
            chunks=[]
            for res in stream_generate(model,tokenizer,rendered,sampler=sampler,
                                       stream=mx.default_stream(mx.gpu),max_tokens=320,prefill_step_size=512):
                chunks.append(res.text)
            elapsed=time.monotonic()-start
            row=dict(k=k,finish=res.finish_reason,text="".join(chunks),time=stamp(),elapsed=elapsed,
                     prompt_tokens=res.prompt_tokens, output_tokens=res.generation_tokens,
                     prompt_sha=sha(rendered.encode()))
            out.write(pack(row)+"\n")
            out.flush()
            os.fsync(out.fileno())
            if i==1 or i%20==0:
                print("finished",i,flush=True)


def queue_bytes(cases,jobs):
    return "".join(pack([k,reading.prompt(cases[k],jobs[k])])+"\n"
                   for k in reading.order(cases) if jobs[k]["reason"]=="ok").encode()


def contract(root):
    from importlib.metadata import version
    return dict(files={p.name:sha(p.read_bytes()) for p in (
                   Path(__file__),Path(reading.__file__), MANIFEST,
                   root/"checks/registration-receipt.json",root/"protocol/public-reader.md",
                   root/"protocol/reader-hardware-lock.md")},
                release=REV,reader=REPO,packages={p:version(p) for p in ("mlx","mlx-lm","transformers")},
                cap_seconds=TIME_LIMIT)


def replay(root,capture=False):
    base=root/"private/local"
    cases,jobs=plans(root)
    lock=read(base/"lock.json")
    require(lock["contract"]==contract(root),"run configuration drift")
    require(read(base/"selection.json")==jobs and sha((base/"selection.json").read_bytes())==lock["jobs"],
            "selection changed")
    require((base/"prompts.jsonl").read_bytes()==queue_bytes(cases,jobs)
            and sha(queue_bytes(cases,jobs))==lock["queue"],"prompt changed")
    status=read(root/"checks/local-wall.json")
    raw=(base/"raw.jsonl").read_bytes() if (base/"raw.jsonl").is_file() else b""
    require(sha(raw)==status["digest"],"output drift")
    lines=raw.splitlines(keepends=True)
    tail=bool(lines and not lines[-1].endswith(b"\n"))
    if tail:
        require(status["state"]!="complete","partial last output")
        lines.pop()
    entries=[json.loads(s) for s in lines]
    require(all(lock["started"]<=r["time"]<=status["ended"] for r in entries),"entry order")
    values=ledger_check(cases,jobs,entries,status["state"]!="complete")
    totals=dict(**summarize(values),complete_calls=len(entries),partial_tail=tail,
                prompt_tokens=sum(r["prompt_tokens"] for r in entries),
                output_tokens=sum(r["output_tokens"] for r in entries),
                generation_seconds=sum(r["elapsed"] for r in entries),
                wall_seconds=status["wall_seconds"],state=status["state"])
    if capture:
        write_once(base/"decoded.json",as_bytes(values))
        save(root/"checks/local-counts.json",totals)
    require(read(base/"decoded.json")==values and read(root/"checks/local-counts.json")==totals,
            "draft mismatch")
    return cases,jobs,values,totals


def run(root):
    cases,jobs=plans(root)
    base=root/"private/local"
    base.mkdir(mode=0o700)
    lock=dict(contract=contract(root),queue=write_once(base/"prompts.jsonl",queue_bytes(cases,jobs)),
              jobs=write_once(base/"selection.json",as_bytes(jobs)),started=stamp())
    write_once(base/"lock.json",as_bytes(lock))
    env=dict(os.environ, HF_HUB_OFFLINE="1",TRANSFORMERS_OFFLINE="1",TOKENIZERS_PARALLELISM="false")
    start=time.monotonic()
    try:
        ret=subprocess.run([sys.executable,"-B","-u",str(Path(__file__).resolve()),"--worker"],
                           env=env,timeout=TIME_LIMIT)
        state="complete" if ret.returncode==0 else "failed"
    except subprocess.TimeoutExpired:
        state="timeout"
    wall=time.monotonic()-start
    raw=(base/"raw.jsonl").read_bytes() if (base/"raw.jsonl").is_file() else b""
    save(root/"checks/local-wall.json",dict(state=state,wall_seconds=wall,ended=stamp(),digest=sha(raw)))
    if (base/"raw.jsonl").exists():
        (base/"raw.jsonl").chmod(0o400)
    replay(root,capture=True)
    print(state,round(wall,2))


if __name__=="__main__":
    p=argparse.ArgumentParser()
    g=p.add_mutually_exclusive_group(required=True)
    for arg in ("--worker","--run","--check","--replay"):
        g.add_argument(arg,action="store_true")
    args=p.parse_args()
    root=Path(os.environ["P516_SUPPLY"])
    if args.worker:
        generate(root)
    elif args.run:
        run(root)
    elif args.check:
        print(contract(root)["packages"],model_directory().name)
    else:
        print(replay(root)[-1])
