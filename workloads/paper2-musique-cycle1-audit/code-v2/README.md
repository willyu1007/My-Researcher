# Paper 2 • Q2.0 development and finite-list checks

These are research workload sources for P516, separate from the admitted first-cycle bundle. The original `code/`, `authority/`, lock file and data pins are unchanged. This directory does not register a preparation, request a provider, create a PI result, or accept an interpretation.

## What can run without the study

Use Python 3.12.6 for the recorded run. The measurement core and reader use the standard library. The planning and theory checks used NumPy 2.3.4 and SciPy 1.16.2. The original v1 model environment is not required. From this directory, run

```sh
python3 -B -m unittest discover -s tests
(
  cd theory
  python3 -B -m unittest discover -s tests
  python3 -B exact_example.py
  python3 -B verify_common.py
  python3 -B verify.py
)
```

The last command writes only to the ignored workload cache `.run_cache/qualification-v2-theory/`. It enumerates the four-source binary case, verifies the extremal construction and compares direct witness optimization, a directed-cost LP and a balanced-flow dual. The separate `verify_common.py` checks the shared-weight ablation curve against direct box enumeration. It compares the simultaneous coverage bound with small exact placement problems and three-line constructions. The supplied grids are mathematical checks. They contain no benchmark answers and establish no selector effect.

## Replaying the development pilot

Set `P516_STUDY` to the absolute path of the local research directory `paper2/development/qualification-v2`. Its private study materials are deliberately not tracked. The original local audit corpus, first-run audited-case manifest, split manifest and post-review reference file must match their recorded SHA-256 digests. The study contains the frozen original scripts as evidence of what was used. This source edition locates the corpus relative to the workload and uses the study path for its locked observations. No database access or sealed partition is needed.

```sh
python3 -B -m unittest discover -s integration
python3 -B reproduce.py
```

Replay checks the four sealed model submissions, pre-review agreement, separate source decisions and five final result files. It fails closed on changed or missing inputs. `reproduce.py --out NEW_DIRECTORY` produces a fresh copy for comparison. `sample.py --out NEW_DIRECTORY` rebuilds the same development packets only. Never use its output as a new sample. The analysis is descriptive and model-assisted. Treat the within-study review as advisory.

## Input and output separation

* `protocol/plan.md` and `protocol/reader.md` contain the frozen decisions and source instructions. `measurement.py` has no file or provider access.
* `sample.py` reads only the blinded development corpus and the historical audit IDs. It never inspects support or answerability labels. The output includes a private mapping. Share only an individual blind packet with each assigned reader.
* `check.py` and `reader_tool.py` operate on one packet. `packet.py --out NEW_DIRECTORY` reconstructs four self-contained local archives from the locked reader materials. No distribution is performed.
* `human_round.py RETURNED COMPARISON` takes four individually returned files named cedar.jsonl, maple.jsonl, birch.jsonl and elm.jsonl. Verify the independence and provenance of the actual people separately. The program rejects byte-identical model submissions. It cannot authenticate humanity. It writes a fresh pre-review summary and review input. For each row, a separate adjudicator supplies a JSON object with `record` in reader format and a nonempty `rationale`. Run `human_round.py RETURNED COMPARISON --decisions DECISIONS --destination NEW_DIRECTORY` to validate and preserve the separate review. No automatic approval.
* `analysis_q2.py` reconstructs the model pilot. `score_audit.py` checks scoring invariants and literal reference sensitivity. `sensitivity.py` varies a common reference within each row. `benchmark_check.py` restricts answerability to a separate post-lock sanity check. It never feeds answers into the scorer.
* Never use cases from the pilot to validate a changed rubric. Human rereading of these same 24 pairs tests the original reader instructions. A substantive change requires review, a new freeze, authorized capacity and fresh development cases.

## Scientific boundary

The prior template's one metric is not the Q2 endpoint. Do not substitute Q2 data under the v1 metric, route the post-hoc replay as prospective evidence or use synthetic movement in a score path as natural retrieval evidence. Native preparation, admission, human confirmation, execution, scientific validation and closure continue to belong to the project services.

## Proposed development redesign and expanded proof checks

The original analysis lock applies to Q2.0 only. The new [measurement and design sources](design/README.md) are proposed instruments for a future reviewed protocol. From `design/` run the tests and count-only checks documented there. The new score comparison calls the unchanged Q2.0 scorer on faithfully projected inputs. No new development labels or sealed rows are required.

For the additional theory checks use CVXPY 1.7.3, Clarabel 0.11.1 and SCS 3.2.9 in addition to the Python packages listed above. Run from `theory/`.

```sh
python3 -B check_frontier.py
python3 -B verify_shared.py
python3 -B verify_quota.py
python3 -B verify_incidence.py
python3 -B verify_orbit.py
python3 -B verify_static.py
```

These write JSON to stdout. The coverage calculation in `verify_common.py` is auxiliary. `frontier.py` treats free sites and bounded set representations. `quota.py` treats all subsets and an actual vector per source. `orbit.py` realizes prescribed windows on one shared corpus and verifies the finite formula using active exchanges, integer flows and small SDPs. The latter tasks have different assumptions. `verify_static.py` checks the comparison with fresh directions at each site. Its six-source example uses free document Grams and all 720 permutations for the two tied problems. `shared_errors.py` treats the exact simultaneous loss factor, and `incidence.py` checks prescribed pools under a common error scalar per source. The notes use the measured overlap graph only for a conditional disjointness certificate. A repeated string does not validate a common error assumption.
