"""Local model annotation materials. No PI submission, scoring service or official data."""
import json
import os
from pathlib import Path
import secrets
import sys
from collections import Counter
import reader,layout,chain,audit
from layout import SOURCE, require,digest,complete,display,STAGES,STRATA,ALLOC,SIZES
from chain import now,hashes,verify,write

D=Path(os.environ["P516_AGENT_STUDY"]).resolve()
P=D/"private"
H=D/"checks"
F=D/"protocol"
PIN=F/"before.json"

def read(p):
    return json.loads(p.read_bytes())

def pin():
    data,public=layout.candidates()
    older=[SOURCE.parent/n for n in ("analysis_q2.py","measurement.py","sample.py","design/bindings.py",
        "design/planning.py","design/frame.py","design/screening.py","evidence-union/panel.py","evidence-union/grading.py")]
    inputs=[D/"scope.md",H/"baseline.sha256",H/"prior-review.json",H/"practice-summary.json",
            F/"plan.md",F/"reader.md",F/"review.md", *SOURCE.glob("*.py"), *SOURCE.glob("tests/*.py"),*older]
    require(not (P/"seeds.json").exists(),"already sampled")
    return write(PIN,dict(time=now(),python=sys.version,allocation=ALLOC,sizes=SIZES,
                   frame=layout.token(public),corpus=layout.sample.QHASH,old=layout.sample.OLDHASH,
                   package=hashes(D,inputs),human_provenance_verified=False,approval_issued=False))

def fixed():
    doc=read(PIN)
    require(doc["allocation"]==list(ALLOC) and doc["sizes"]==list(SIZES),"inconsistent strata")
    verify(D,doc["package"])
    return doc

def seed():
    fixed()
    require(not (P/"plan.json").exists(),"one draw only")
    return write(P/"seeds.json",dict(time=now(),pin=digest(PIN.read_bytes()),
                               seeds=[secrets.token_hex(32) for _ in range(3)]))

def prepare(replay=False):
    doc=fixed()
    seeds=read(P/"seeds.json")
    require(seeds["pin"]==digest(PIN.read_bytes()) and seeds["time"]>=doc["time"],"seed chain invalid")
    data,public=layout.candidates()
    require(layout.token(public)==doc["frame"],"new frame")
    plan,cases=layout.arrange(data,ALLOC,seeds["seeds"])
    complete(plan)
    if replay:
        require(plan==read(P/"plan.json") and cases==read(P/"selected.json"),"draw failed independent replay")
    else:
        write(P/"plan.json",plan)
        write(P/"selected.json",cases)
        saved=hashes(D,[PIN,P/"seeds.json",P/"plan.json",P/"selected.json"])
        write(H/"draw.json",dict(time=now(),hashes=saved,
                    counts=Counter(v["role"] for v in plan["packets"].values()),
                    pairs=len(cases)//2,blocks=len(plan["packets"]),
                    sizes=Counter(len(c["pool"]) for c in cases.values()),
                    hops=Counter(len(c["steps"]) for c in cases.values()),
                    prior_pairs=sum(d["prior_text"] for d in plan["rows"].values())//2,
                    largest_source_pairs=sum(d["largest_source"] for d in plan["rows"].values())//2,
                    disjoint_within_packet=True))
    return plan,cases

def load():
    fixed()
    verify(D,read(H/"draw.json")["hashes"])
    plan=read(P/"plan.json")
    cases=read(P/"selected.json")
    complete(plan)
    require(set(cases)==set(plan["rows"]),"missing materials")
    return plan,cases

def todo(plan,stage):
    return {k:v for k,v in plan["packets"].items() if v["role"] in
                     (("a","b") if stage=="initial" else ("j",))}

def location(stage,uid):
    return P/stage/uid

def bytes_cases(seq):
    # Preserve the pre-randomized display order.
    return (json.dumps(seq,ensure_ascii=False,separators=(",",":"))+"\n").encode()

def packets(stage):
    require(stage in ("initial","independent","review"),"unknown phase")
    plan,cases=load()
    require(not (P/stage).exists(),"already issued")
    prior=read(H/"draw.json")
    if stage!="initial":
        a=collect("initial",True)
        prior=read(H/"receipt-initial.json")
        if stage=="review":
            j=collect("independent",True)
            first=chain.disclose(plan,a|j)
            prior=read(H/"receipt-independent.json")
    folder=P/stage
    folder.mkdir(mode=0o700)
    created={}
    for uid,v in todo(plan,stage).items():
        dst=folder/uid
        dst.mkdir(mode=0o700)
        reader.save(dst/"cases.json",bytes_cases(display(v,cases)))
        reader.save(dst/"reader.py",(SOURCE/"reader.py").read_bytes())
        reader.save(dst/"reader.md",(F/"reader.md").read_bytes())
        if stage=="review":
            reader.save(dst/"review.md",(F/"review.md").read_bytes())
            reader.save(dst/"first.txt",(location("independent",uid)/"work.txt").read_bytes())
            write(dst/"comparison.json",[first[k] for k in v["keys"]])
        created[uid]=chain.inputs(dst)
    fp=write(H/("issued-"+stage+".json"),dict(time=now(),prior=layout.token(prior),inputs=created))
    print(stage,fp,[(uid,len(plan["packets"][uid]["keys"])) for uid in sorted(created)])

def preserved(stage,uid,agent,checksum,note):
    require(stage in ("initial","independent","review"),"unknown stage")
    pins=read(H/("issued-"+stage+".json"))["inputs"][uid]
    src=location(stage,uid)
    receipt=chain.inspect(src,pins)
    require(checksum==receipt["sha256"],"agent digest differs from submission")
    require(agent=="reader_"+uid,"unexpected agent")
    dest=P/"receipts"/stage/uid
    dest.mkdir(parents=True,mode=0o700)
    reader.save(dest/"return.jsonl",(src/"return.jsonl").read_bytes())
    info=dict(time=now(),agent=agent,note=note,sha256=checksum,provenance="Codex",
              human_provenance_verified=False)
    write(dest/"receipt.json",info)
    print(uid,len(receipt["records"]),receipt["blocked_checks"],"blocked checks")

def collect(stage,replay=False):
    plan,cases=load()
    issued=read(H/("issued-"+stage+".json"))
    earlier={"initial":"draw","independent":"receipt-initial","review":"receipt-independent"}[stage]
    require(issued["prior"]==layout.token(read(H/(earlier+".json"))),"bad stage link")
    pins=issued["inputs"]
    batch=todo(plan,stage)
    require(set(batch)==set(pins)=={x.name for x in (P/"receipts"/stage).iterdir() if x.is_dir()},
            "incomplete receipt stage")
    records={z:{} for z in (["a","b"] if stage=="initial" else ["j" if stage=="independent" else "f"])}
    commits={}
    for uid,v in sorted(batch.items()):
        label="f" if stage=="review" else v["role"]
        src=location(stage,uid)
        out=chain.inspect(src,pins[uid])
        r=out.pop("records")
        dest=P/"receipts"/stage/uid
        note=read(dest/"receipt.json")
        require(out["sha256"]==note["sha256"]==digest((dest/"return.jsonl").read_bytes()),"changed bytes")
        require(note["agent"]=="reader_"+uid and note["provenance"]=="Codex","unknown actor")
        require([x["id"] for x in r]==v["keys"],"packet order or assignment")
        require((src/"cases.json").read_bytes()==bytes_cases(display(v,cases)),"wrong case display")
        require(issued["time"]<=out["first_checked"]<=out["sealed"]<=note["time"],"incorrect chronology")
        commits[uid]=dict(out,receipt=note)
        records[label].update({x["id"]:x for x in r})
    require(all(set(r)==set(cases) for r in records.values()),"partial role")
    saved=dict(commits=commits,stage=stage,issued=layout.token(issued),
               records={k:layout.token(v) for k,v in records.items()})
    name=H/("receipt-"+stage+".json")
    if replay:
        old=read(name)
        require(dict(saved,time=old["time"])==old,"changed locked snapshot")
    else:
        print(stage,write(name,dict(saved,time=now())))
    return records

def report(stage,replay=False):
    p,cases=load()
    raw=collect("initial",True)
    if stage=="initial":
        reports=[(H/"pre.json",audit.initial(p,cases,raw))]
    else:
        raw.update(collect("independent",True))
        raw.update(collect("review",True))
        post,grades=audit.final(p,cases,raw)
        reports=[(H/"post.json",post),(P/"directions.json",grades)]
    for path,obj in reports:
        if replay:
            require(read(path)==json.loads(json.dumps(obj,allow_nan=False)),"changed report")
            print(path.name,"matched")
        else:
            print(path.name,write(path,obj))

def main(op,*args):
    if op=="pin": print(pin())
    elif op=="seed":print(seed())
    elif op=="draw":prepare()
    elif op=="issue":packets(*args)
    elif op=="archive":preserved(*args)
    elif op=="collect":collect(*args)
    elif op=="report":report(*args)
    elif op=="replay":
        prepare(True)
        report("initial",True)
        report("review",True)
    else:raise ValueError("unknown command")

if __name__=="__main__":
    main(*sys.argv[1:])
