# Offline checks for evidence selection at two budgets

This directory contains a CPU scorer for paired evidence questions and an exact
arithmetic verifier for ranked lists. The example questions are fictional.
The checks run locally without model calls, accounts, a server or a database.

## Run from a clean checkout

Use Python 3.11 or newer. The commands below use only the standard library.
Start at the repository root.

```sh
cd workloads/paper2-musique-cycle1-audit/readout-v2
python3 -B -S -m unittest discover -v
python3 -B -S theory_cert.py
```

The default suite exercises the paired scorer, checks exact witnesses against
small exhaustive cases, and replays synthetic lists. One additional corpus
replay is skipped when `P516_SUPPLY` is unset.

The certificate program checks a fixed pair of nested ranking cuts under
shared bounded score errors. It verifies a five-document infeasible example,
feasibility after each single-document deletion, and a separate example
where feasibility over the weight parameter is nonconvex. The program prints
JSON. These examples establish properties of the specified ranking model.
They do not measure how often an obstruction occurs in a corpus.

## Try the scorer

From this directory, create a temporary bundle and score one explicit abstention.
The remaining calls deliberately have no response.

```sh
out=$(mktemp -d "${TMPDIR:-/tmp}/readout.XXXXXXXX")
python3 -B -S dataset_builder.py fictional-calibration --n-per-source 1 --out-dir "$out"
python3 -B -S - "$out" <<'PY'
import json
import sys
from pathlib import Path

root = Path(sys.argv[1])
rows = map(json.loads, (root / "private_manifest.jsonl").read_text().splitlines())
row = next(r for r in rows if r["view_kind"] == "missing_link" and r["arm"] == "constrained_2_ref")
prediction = {"call_id": row["call_id"], "choice": None}
(root / "result.json").write_text(json.dumps({"predictions": [prediction]}))
PY
python3 -B -S evaluate_run.py --manifest "$out/private_manifest.jsonl" \
  --result "$out/result.json" --out "$out/report.json"
printf 'Report saved in %s\n' "$out/report.json"
```

Expect 72 planned calls, one return and one correct abstention. The consistency
check (P1) has no eligible pair, so the rate is `null` and the gate stays false.

* `colab_requests.jsonl` contains only the request ID, arm and messages.
  Keep `private_manifest.jsonl` with the evaluator. It contains reference answers.
* Each call ID and each manifest `(view_id, arm)` must be unique. Predictions
  must belong to the manifest. An optional arm must match the planned arm.
* Free answers use `raw_text` containing a JSON array or the text `null`.
  Constrained answers use `choice` with two record IDs or an explicit JSON
  `null`. Missing fields, absent rows and technical failures earn no credit.
  Every planned call remains in the accuracy denominator.
* P1 compares canonical free two-reference responses with observed constrained
  choices. Sequence-MAP diagnostics require both `choice` and `map_eos_choice`.
  Only embedded NPZ probability diagnostics require NumPy. For those runs,
  omit `-S` and use an environment with NumPy installed.

## Optional corpus replay

The external archive is separate from the source distribution. With an
authorized local copy, set `P516_SUPPLY` to the directory containing
`private/passage/`, `private/temporal/train.json` and `checks/passage-coverage.json`.
The loaders in `natural_cert/loaders.py` specify the required files and checks.
Write the derived report outside the checkout.

```sh
python3 -B -S -m natural_cert.run_audit --supply-root "$P516_SUPPLY" \
  --out "$(mktemp -d)/natural-certificates.json"
```
