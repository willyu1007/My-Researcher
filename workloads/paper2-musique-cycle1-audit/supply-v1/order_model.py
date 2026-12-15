"""Fixed calendar grammar estimator. No originals, test phrases or remote libraries."""
from hashlib import sha256
from pathlib import Path
from importlib.metadata import version
import sys,math,gzip,os,json


def check(ok,msg):
    if not ok:
        raise ValueError(msg)


def indices(v,n):
    check(type(v)==list and all(type(i)==int and 0<=i<n for i in v)
          and v==sorted(set(v)),"index out of range")
    return v


def validate(table):
    check(set(table)=={"names","rows"} and table["rows"],"training only")
    names=table["names"]
    check(names==sorted(set(names)) and names,"unrecognized columns")
    for row in table["rows"]:
        check(set(row)=={"x","y","family"} and type(row["family"])==int and row["family"] in range(1,6)
              and type(row["y"])==bool,"fiction only")
        indices(row["x"],len(names))
    check({r["y"] for r in table["rows"]}=={True,False},"one class")


def predict(m,active):
    idx=indices(active,len(m["weights"]))
    score=m["constant"]+math.fsum(m["weights"][i] for i in idx)
    check(math.isfinite(score),"nonfinite logit")
    return 1/(1+math.exp(-score)) if score>=0 else math.exp(score)/(1+math.exp(score))


def fit(table):
    import numpy as np
    from sklearn.linear_model import LogisticRegression
    from sklearn.preprocessing import StandardScaler
    from threadpoolctl import threadpool_limits

    validate(table)
    rows,keys=table["rows"],table["names"]
    x=np.zeros((len(rows),len(keys)))
    for i,r in enumerate(rows):
        x[i,r["x"]]=1
    labels=[r["y"] for r in rows]
    with threadpool_limits(limits=1):
        transform=StandardScaler()
        scaled=transform.fit_transform(x)
        method=LogisticRegression(C=1,l1_ratio=0,solver="lbfgs",class_weight="balanced",max_iter=2000)
        method.fit(scaled,labels)
        expected=method.predict_proba(scaled)[:,1]
    check(0<method.n_iter_[0]<2000,"nonconvergent fit")
    weights=method.coef_[0]/transform.scale_
    bias=method.intercept_[0]-math.fsum(weights*transform.mean_)
    m=dict(constant=float(bias),weights=weights.tolist(),examples=len(labels),columns=keys,
           positives=sum(labels),iterations=int(method.n_iter_[0]))
    actual=[predict(m,r["x"]) for r in rows]
    check(np.allclose(expected,actual,rtol=0,atol=1e-12),"coefficient export disagreement")
    return m


def dump(x):
    return json.dumps(x,sort_keys=True,separators=(",",":"),ensure_ascii=False,allow_nan=False).encode()


def train():
    check(sys.argv[1:]==["--cell-key=synthetic-verifier"],"invalid cell")
    src=json.loads(os.environ["EXPERIMENT_FOUNDATION_SOURCE_BINDING_JSON"])
    check(src["cell_key"]=="synthetic-verifier" and src["run_id"].startswith("offline-p516-")
          and src["parser_profile_version"]=="scientific_result_parser@v1","fixture only")
    out=Path(os.environ["EXPERIMENT_FOUNDATION_OUTPUT_DIR"])
    code=Path(os.environ["EXPERIMENT_FOUNDATION_CODE_DIR"])
    cfg=json.loads((code/"versions.json").read_bytes())
    check(all(version(k)==v for k,v in cfg["packages"].items()) and
          cfg["python"]==".".join(map(str,sys.version_info[:3])),"software drift")
    raw=(Path(os.environ["EXPERIMENT_FOUNDATION_INPUT_1_DIR"])/"training.json.gz").read_bytes()
    schedule=json.loads(gzip.decompress(raw))
    check(len(schedule["rows"])==320 and sum(r["y"] for r in schedule["rows"])==80,"size")
    m=fit(schedule)
    correct=sum((predict(m,r["x"])>=.5)==r["y"] for r in schedule["rows"])
    fitted=dump(dict(task="year-order-v1",cell=src["cell_key"],disconnected=True,versions=cfg,
                     feature_digest=sha256(raw).hexdigest(),training_correct=correct,model=m))
    result=dict(schema_version="ExperimentFoundationScientificResultPayload@v1",
        observations=[dict(observation_key="p516_fit_calendar_correct",metric_key="training_correct",
                           split_key="fiction_train",value=correct,value_type="number",unit="claims",
                           statistic=dict(kind="sum",sample_size=len(schedule["rows"])),
                           uncertainty=dict(kind="none",reason="not_required_by_protocol"))],
        artifacts=[dict(artifact_key="order_coefficients",artifact_kind="probe_weights_json",
                        content_hash="sha256:"+sha256(fitted).hexdigest(),byte_size=len(fitted),
                        media_type="application/json")])
    out.mkdir(parents=True,mode=0o700,exist_ok=False)
    for file,record in (("probe.json",fitted),("result.json",dump(dict(src,outputs=dict(scientific_result=result))))):
        with (out/file).open("xb") as f:
            f.write(record)


if __name__=="__main__":
    train()
