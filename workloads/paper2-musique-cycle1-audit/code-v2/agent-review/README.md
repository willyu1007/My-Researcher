# P516 · Development-only Codex source review

This directory contains a local measurement tool for the next version of eligibility and scoring. The actual submissions, source passages, assigned packet IDs, private correspondence table and seeds stay outside Git. The study used separate model contexts under the researcher's instruction. No product API, official answer, system output, researcher endorsement, identity verification or network access is part of these programs.

## Safe replay on the coordinator's machine

Use Python 3.12.6 and NumPy 2.3.4 for the recorded random streams. The tests and replay run from this directory. One test checks the actual private frame. The aggregate-only zip lists the other tests explicitly so they also run without corpus access. The two paths below refer to sibling study directories. The earlier corpus and audit ID manifest must match the hashes in `../sample.py`. The private archive and relative locations of the research tree and repository are needed to check the path-based manifests.

```sh
set -eu
umask 077
export PYTHONDONTWRITEBYTECODE=1 OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
export P516_STUDY="$HOME/Desktop/phd-compositional-evidence/paper2/development/qualification-v2"
export P516_AGENT_STUDY="$(dirname "$P516_STUDY")/agent-review"
python3 -B -m unittest discover -s tests
python3 -B -m unittest discover -s verification
python3 -B study.py replay
h="$P516_AGENT_STUDY/checks"
python3 -B verification/evidence_check.py pre  | cmp - "$h/independent-pre.json"
python3 -B verification/evidence_check.py post | cmp - "$h/independent-post.json"
python3 -B verification/delivery.py           | cmp - "$h/delivery.json"
python3 -B verification/tries.py              | cmp - "$h/tries.json"
python3 -B verification/meaning.py frame      | cmp - "$h/remainder.json"
python3 -B verification/meaning.py used       | cmp - "$P516_AGENT_STUDY/private/seen.json"
python3 -B verification/meaning.py diagnostic | cmp - "$h/meaning.json"
python3 -B verification/totals.py "$h"        | cmp - "$h/tables.json"
python3 -B verification/totals.py "$h/tables.json" | cmp - "$h/recount.json"
python3 -B verification/whole.py              | cmp - "$h/math-full.json"
(cd "$P516_AGENT_STUDY" && shasum -a 256 -c checksums.sha256)
```

`study.py replay` regenerates the draw, order, packet allocation and aggregates in memory. It also verifies each issued input, receipt, ledger, check attempt, final literal command and seal. It uses the existing model submissions. A fresh model run would involve new judgments. Only the tests exercise a new end-to-end handoff, using fictional cases in a temporary directory. The separate `totals.py` recomputes agreement, finite-frame intervals and cross-tabs using stratum counts alone.

## Provenance and interpretation

- The pre-draw manifest `protocol/before.json` binds `scope.md`, the plan and instructions, six top-level program files, original tests and upstream measurement dependencies. The design used a single 24+32 stratified sample of pairs. The initial and independent receipts precede release of comparisons. Each model sees at most one side per question, with disjoint assigned packets in isolated contexts. They share a model family and filesystem. Logged instructions and digests cannot establish cognitive or statistical independence.
- The write-once sequence for this completed run was pin, seed, draw, then issue/individual archive/collect for initial, independent and review in that order. The initial report was locked before independent packets were issued. Adjudication uses the same agents as the independent pass and preserves all three blind records. Do not issue further packets for this draw. The 56 pairs are exposed.
- `layout.py` reconstructs the blinded frame and linkage. `reader.py` handles a restricted literal grammar and field-local Unicode positions. `chain.py` and `study.py` link inputs and receipts. `audit.py` preserves the dimensions of the paired design. `directions.py` adapts the fixed underlying scoring programs to the first listed bundle per supported step and the two passage caps.
- The `verification/` folder was developed separately to recount and explain the frozen outputs. It cannot change the decision rules, issue packets or submit a project decision. `evidence_check.py` rebuilds label counts, primary agreement, conservative hypergeometric inversions and group decisions using raw receipts, individual character sets and integer combinatorics. `delivery.py` checks disclosure and vote ordering. `tries.py` examines the earliest syntactically readable command per row. It cannot capture any drafts made before the first local tool invocation. `meaning.py` diagnoses disagreements and data reuse. For each draft the nearest whole alternative prioritizes the same value location, then the same normalized string, then the smallest number of differing role lists and their names in fixed order. It never mixes alternatives. `whole.py` checks the algebraic construction on explicit two-source families, separately from the source review.
- Within `checks/post.json`, keys `0` and `2` represent passage limits h and h+2. `pre` compares each draft with the opposite initial reference. `common` retains those contexts with a complete final reference and grades both drafts against it. `groups` counts directional steps. `all_four_groups` restricts to directions where all four projections exist. A missing projection has no score. Invalid submissions at a supported endpoint retain their original denominator and penalties. The paired contrast requires both directions, averages them within a context and weights the sampled pairs by stratum. Its diagnostic interval is sensitive to rare cases and empty draws.
- In `checks/meaning.json`, the three characters of a display pattern are baseline, partition and entire original field. A dash is unavailable. The flags V, L, X, F and U come from the separate adjudication record. Neither the final reference nor that model's judgments can serve as an independently validated semantic gold standard.
