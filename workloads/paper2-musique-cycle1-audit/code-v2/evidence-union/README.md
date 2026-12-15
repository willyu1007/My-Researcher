# P516 · Evidence coverage and repeated readouts

Offline proposal for a measurement study. No sampler, API mutation, annotation intake, protocol change or selector evaluation. The pinned Q2.0 and single-span binding implementations remain authoritative for their historical results. Run from this directory with Python 3.12. Only the standard library is needed for the checks.

## Reproduce the data-free checks

```sh
set -eu
python3 -B -m unittest discover -s tests
for name in allocation verify_coverage verify_keys verify_lift verify_panel verify_path verify_radius verify_returns
do
    python3 -B "$name.py"
done
```

Each program prints a single JSON document. Save outputs separately. In the original workspace only, run `P516_STUDY=/path/to/development/qualification-v2 python3 -B replay.py`. This last check needs the read-only existing archive layout, including the neighboring simulation and pilot diagnostics. It reads both batches of model records for the same 24 pairs, checks digests, compares locked results and cross-checks against sets of character positions. It does not access a new sample or assign semantic coordinates retrospectively. The portable bundle omits the replay program and all dependent private inputs.

## Scoring

* `grading.coverage` validates every raw fragment. Merge only overlapping or adjacent spans within an assertion, a source and a field. An exact whitespace fragment can be part of a split. A role itself must be nonblank. `extent_score` uses this operation with the original extent rule in `../measurement.py`. `binding_score` applies it to the exact role tuples specified in `../design/bindings.py`. Raw access, selection and slot limits precede coalescing. Missing or contradictory assertions never earn credit.
* `references` validates an annotated complete reference. `compare` returns the four grades on the same draft. It distinguishes structural errors, unavailable projections and grades of zero. `batch` scores one complete stratum at a time, with a fixed step denominator, zero for a missing or duplicate submission and a null mean for no queries.
* `panel.audit` takes previously determined semantic tiers and extracts. It retains incomplete and unilateral contexts in the coverage counts. Only mutual complete drafts enter either directional comparison. A common-reference comparison also requires a complete common reference. The draft uses the first accepted alternative as registered. An unavailable projection stays separate. The fixture generator and panel are not a human validation workflow.
* `readout_key` encodes a sufficient identity for a machine grade under the same frozen question, materials, reference and constraints. Validate every output first. Never pool attempted calls or budgets. Keep failed drafts on the original ledger. Sharing a label across two sets does not allow merging their score lines, perturbations, candidates or costs.

```python
from fixtures import build, SCENARIOS
from panel import audit
cases, left, right, common = map(list, zip(*(build(2, m) for m in SCENARIOS)))
for extra in (0, 2):
    report = audit(cases, left, right, review=common, extra_passages=extra)
    assert report["contexts"] == 8 and report["coverage"]["both"] == 5
    assert report["human_provenance_verified"] is False
```

## Path statements and planning

* `shared.requests` derives nonadaptive key sets without initially known judgments, separately for a responding winner and a committed witness at each site. `shared.word` uses the original exact-rational screen in `../free-witness/trace_bounds.py`. Keep endpoints separate. `shared.bounds(rows, fixed, max_states=100000, method="auto")` consumes ordered nonempty sets of keys and binary fixed labels. Each other key gets a single unknown bit for the path. It returns attainable and unavoidable success–forced failure–success, with assignments when available. A capped search gives `unavoidable=None`. Pointwise diagnostics are relaxations. Additional label dependencies may narrow the bounds. The construction in `affine.py` assumes an expanding source pool.
* `verify_coverage` uses a small independent character-set oracle. `verify_panel` checks both passage limits and constructed perturbations. `verify_path` reuses the earlier six-passage construction and checks error corners. `verify_returns` compares completions, projected requests and both avoidance algorithms. `verify_lift` checks Boolean instances against additive constructions. `verify_keys` implements free bits through exact occurrences in a fictional reference. `verify_radius` checks the geometric bound by rational arithmetic.
* `allocation` computes exact finite-population planning probabilities from counts only. No observed enrichment, stage selection, effect size or approval is implied. Independent reader verification and a new freeze are pending.
