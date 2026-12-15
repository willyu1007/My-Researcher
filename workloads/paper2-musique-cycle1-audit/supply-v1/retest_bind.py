"""Precommit the recheck masks between the first and second sets of return receipts."""
from pathlib import Path
import os,sys

import frames,mapping,singletons
import review_budget,retest_metrics
from retest_reader import forecast,roles_for
from swap_scores import by_votes
from collect import read,audited
from public_sample import require,sha,stamp


def after_issuance(when,issues,a):
    require(when<=min(issues) and max(issues)<=min(t["first_checked"] for t in a.values()),"pre-exposed")


def replay(root,mode):
    checks=root/"checks"
    b=root/"private/retest"
    shown,values,pred,tables,when=forecast(root,"check")
    policies=("first","second")
    issues=[read(checks/f"issue-retest-{s}.json")["ready"] for s in policies]
    def collect(s,capture):
        name="retest-"+s
        votes=singletons.collect_check(root,shown,values,roles_for(s),name,capture)
        out={}
        for k,item in pred.items():
            out[k]=by_votes(item,*(t[k]["votes"] if k in shown else "--" for t in votes))
        recorded=read(checks/f"{name}-receipt.json")
        after_issuance(when,issues,recorded)
        audited(b/f"{s}-outcomes.json",out,capture)
        return out,recorded
    freeze=mode=="masks"
    a,first=collect("first",freeze)
    def conditional(t):
        return {k:t[k] for k in shown}
    masks=review_budget.registry(conditional(a))
    path=checks/"retest-masks.json"
    stamp1=stamp() if freeze else read(path)["at"]
    require(max(t["sealed"] for t in first.values())<=stamp1,"premature selection")
    audited(b/"masks.json",masks,freeze)
    audited(path,dict(at=stamp1,source=frames.key(a),commitment=frames.key(masks),
                      code=sha(Path(review_budget.__file__).read_bytes())),freeze)
    if freeze:
        print("first panel closed, masks sealed",frames.key(masks))
        return
    keep=mode=="receive"
    c,second=collect("second",keep)
    require(stamp1<=min(t["first_checked"] for t in second.values()),"second examined before draw")
    flow=review_budget.report(conditional(a),conditional(c),masks)
    audited(checks/"retest-designs.json",flow,keep)
    results=retest_metrics.repeated(a,c,tables,mapping.examples(b,"propose"),
                                    read(b/"checks/iirc-draw.json")["strata"])
    audited(checks/"retest-metrics.json",results,keep)
    print(results["transition"]["mapped"],flow["first"],flow["target"])


if __name__=="__main__":
    mode=sys.argv[1]
    require(mode in ("masks","receive","check"),"unsupported stage")
    replay(Path(os.environ["P516_SUPPLY"]),mode)
