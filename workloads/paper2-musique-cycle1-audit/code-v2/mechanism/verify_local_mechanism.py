"""Read-only offline replay. Packet regeneration occurs only in a temporary directory."""
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import os
import shutil

import packets
from adjudicate import read, source, receive, issue_judges, require, verify_manifest
from collect import archive, INPUT
import check_paths
import controls
import decisions
import feasible
import graph_audit
import pathbook
import recount


def compare_log(old,new):
    def fixed(row):
        return {k:v for k,v in row.items() if k!="time"}
    require(fixed(old)==fixed(new),"different input manifest")

def owner(base):
    request=read(base/"request.json")
    capture=read(base/"result.json")
    record=capture["checkpoint"]
    require(not capture["replayed"] and all(record[k]==v for k,v in request.items()),"owner response")
    require(record["checkpoint_kind"]=="theory_proof" and record["auditor_actor_type"]=="llm" and
            record["signed_off_at"] is None and record["confirmation_record_id"] is None,
            "authority at time of capture")
    digests=[]
    for s in record["subject_artifacts"]:
        actual="sha256:"+sha256(Path(s["artifact_ref_or_path"]).read_bytes()).hexdigest()
        require(actual==s["sha256_digest"],"checkpoint artifact changed")
        digests.append(actual)
    require(digests[0]==record["primary_subject_digest"],"different primary digest")
    for c in record["checks"]:
        require(set(c["evidence_digests"])<=set(digests),"missing checkpoint evidence")
    failed=[c for c in record["checks"] if c["status"]=="failed"]
    require(failed and not any(c["blocking"] for c in failed) and
            record["machine_verdict"]=="passed_with_warnings","wrong verdict")

def verify(root,old):
    owner(root/"checks/owner")
    verify_manifest(root/"private/score/manifest.sha256")
    for lock in sorted((root/"protocol").glob("*.sha256")):
        verify_manifest(lock)
    # The new registry is derived from old accepted ballots before any new response.
    cases,meta,tasks=source(root,old)
    _,_,raw=packets.recover(old,["initial","independent","review"])
    require(packets.build_books(cases,meta,raw)==read(root/"private/registry.json"),"registry")
    stage1=receive(root,"read",cases,tasks)
    judge=receive(root,"judge",cases,tasks,stage1)
    cc,cm,ct,cr,_,_=controls.construct()
    first=read(root/"checks/receipt-read.json")["time"]
    require(first<=read(root/"checks/issued-judge.json")["time"],"pre-seal access")
    with TemporaryDirectory(prefix="p516-offline-") as tmp:
        dest=Path(tmp)
        (dest/"protocol").mkdir()
        (dest/"checks").mkdir()
        for role in ("read","judge","control"):
            shutil.copyfile(root/"protocol"/(role+".md"),dest/"protocol"/(role+".md"))
        for stage,issued in [
            ("read",packets.issue(dest,"read",cases,meta,tasks,516121401)),
            ("judge",issue_judges(dest,"judge",cases,meta,tasks,stage1,516121402)),
            ("control",issue_judges(dest,"control",cc,cm,ct,cr,516121403))]:
            compare_log(read(root/"checks"/f"issued-{stage}.json"),issued)
        print("Registry, read and review packet inputs, returns, controls and CP-2 receipt agree.",flush=True)
        archive((old/"private/selected.json").read_bytes(),INPUT,dest/"score")
        for name in ("paths.json","sets.tsv.gz","manifest.sha256"):
            require((dest/"score"/name).read_bytes()==(root/"private/score"/name).read_bytes(),name)
        print("All candidate scores and plans agree.",flush=True)
    def same(a,p):
        normalized=json.loads(json.dumps(a,allow_nan=False))
        require(normalized==read(root/p),"different result "+p)
    metrics,details=decisions.report(root,old)
    same(metrics,"checks/assessment.json")
    same(details,"private/certificates.json")
    ledger=pathbook.build(root,old)
    same(ledger,"checks/pathbook.json")
    same(check_paths.verify(ledger),"checks/public-replay.json")
    print("Grades, denominators, pathbook and witnesses agree.",flush=True)
    result,proofs=recount.run(root,old)
    same(result,"checks/recount.json")
    same(proofs,"private/exclusions.json")
    same(graph_audit.suite(),"checks/graphs.json")
    same(feasible.record(old),"checks/precision.json")
    print("Independent ledger, graph families, and original precision constraints agree.",flush=True)
    return dict(contexts=len(cases),drafts=len(judge),constructed=len(ct),
                sets=result["verified"]["sets"],network=False,model_calls=0)


if __name__=="__main__":
    print(json.dumps(verify(Path(os.environ["P516_MECHANISM"]),Path(os.environ["P516_AGENT_STUDY"])),
                     sort_keys=True))
