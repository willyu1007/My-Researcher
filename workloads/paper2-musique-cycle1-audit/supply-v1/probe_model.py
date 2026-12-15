"""Standalone diagnostic training cell. Inputs are numeric training features and artificial labels only."""
import json
import math
import hashlib
import os
import sys
from pathlib import Path


def fit(rows):
    samples=[r for r in rows if r["split"]=="train"]
    if not samples or {x["y"] for x in samples}!={True,False}:
        raise ValueError("require two classes on training only")
    if any(type(x["y"]) is not bool or not x["family"].startswith(("f01.","f02.","f03.","f04.","f05."))
           for x in samples):
        raise ValueError("out-of-domain exposure")
    from sklearn.preprocessing import StandardScaler
    from sklearn.linear_model import LogisticRegression
    from threadpoolctl import threadpool_limits
    import numpy as np
    columns=sorted(samples[0]["x"])
    if any(columns!=sorted(r["x"]) for r in samples):
        raise ValueError("invalid features")
    data=np.asarray([[ro["x"][name] for name in columns] for ro in samples],dtype="float64")
    labels=np.asarray([ro["y"] for ro in samples],dtype="int32")
    if not np.isfinite(data).all():
        raise ValueError("nonfinite values")
    with threadpool_limits(limits=1):
        scaler=StandardScaler().fit(data)
        fitted=LogisticRegression(C=1,fit_intercept=True,class_weight="balanced",solver="lbfgs",
                                  l1_ratio=0,max_iter=2000).fit(scaler.transform(data),labels)
    if fitted.n_iter_[0]>=2000:
        raise ValueError("prespecified probe did not converge")
    model=dict(columns=columns,mean=scaler.mean_.tolist(),scale=scaler.scale_.tolist(),
               bias=float(fitted.intercept_[0]),coefficients=fitted.coef_[0].tolist(),
               iterations=int(fitted.n_iter_[0]),examples=len(samples),positives=int(labels.sum()))
    expected=fitted.predict_proba(scaler.transform(data))[:,1]
    recorded=np.asarray([predict(model,r["x"]) for r in samples])
    if not np.allclose(recorded,expected,atol=1e-12,rtol=0):
        raise ValueError("portable prediction disagreement")
    return model


def predict(model,x):
    if sorted(x)!=model["columns"]:
        raise ValueError("unexpected features")
    z=model["bias"]+math.fsum((x[c]-m)/s*b for c,m,s,b in zip(model["columns"],model["mean"],
                  model["scale"],model["coefficients"],strict=True))
    if not math.isfinite(z):
        raise ValueError("nonfinite prediction")
    return 1/(1+math.exp(-z)) if z>=0 else math.exp(z)/(1+math.exp(z))


def dump(value):
    return json.dumps(value,sort_keys=True,ensure_ascii=False,separators=(",",":"),allow_nan=False).encode()


def main():
    from importlib.metadata import version
    from gzip import decompress
    if sys.argv[1:]!=["--cell-key=synthetic-verifier"]:
        raise ValueError("one CPU verifier cell")
    root=Path(os.environ["EXPERIMENT_FOUNDATION_INPUT_1_DIR"])
    code=Path(os.environ["EXPERIMENT_FOUNDATION_CODE_DIR"])
    out=Path(os.environ["EXPERIMENT_FOUNDATION_OUTPUT_DIR"])
    binding=json.loads(os.environ["EXPERIMENT_FOUNDATION_SOURCE_BINDING_JSON"])
    if (binding["cell_key"]!="synthetic-verifier" or binding["parser_profile_version"]!="scientific_result_parser@v1"
         or binding["result_envelope_schema"]!="ExperimentFoundationProviderResultEnvelope@v1"
         or not binding["run_id"].startswith("offline-p516-")):
        raise ValueError("requires the disconnected diagnostic binding")
    versions=json.loads((code/"versions.json").read_bytes())
    if versions["python"]!=".".join(map(str,sys.version_info[:3])) or any(
            version(p)!=v for p,v in versions["packages"].items()):
        raise ValueError("different software")
    data=(root/"training.json.gz").read_bytes()
    rows=json.loads(decompress(data))
    if not all(set(r)=={"split","family","x","y"} and r["split"]=="train" for r in rows):
        raise ValueError("training file must be numeric training rows only")
    model=fit(rows)
    correct=sum((predict(model,r["x"])>=.5)==r["y"] for r in rows)
    report=dict(disconnected=True, cell="synthetic-verifier", feature_digest=hashlib.sha256(data).hexdigest(),
                training_correct=correct, model=model, versions=versions)
    payload=dump(report)
    scientific=dict(schema_version="ExperimentFoundationScientificResultPayload@v1",
        observations=[dict(observation_key="p516_fit_synthetic_correct",metric_key="training_correct",
                           split_key="fiction_train",value=correct,value_type="number",unit="claims",
                           statistic=dict(kind="sum",sample_size=len(rows)),
                           uncertainty=dict(kind="none",reason="not_required_by_protocol"))],
        artifacts=[dict(artifact_key="probe_coefficients",artifact_kind="probe_weights_json",
                        content_hash="sha256:"+hashlib.sha256(payload).hexdigest(),byte_size=len(payload),
                        media_type="application/json")])
    out.mkdir(mode=0o700,parents=True,exist_ok=True)
    with (out/"probe.json").open("xb") as f:
        f.write(payload)
    with (out/"result.json").open("xb") as f:
        f.write(dump(dict(binding,outputs=dict(scientific_result=scientific))))


if __name__=="__main__":
    main()
