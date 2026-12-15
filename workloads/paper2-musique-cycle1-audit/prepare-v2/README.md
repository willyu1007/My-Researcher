# Paper 2 development replay

`paper2-musique-cycle1-audit@v2` prepares a retrospective check of two scoring rules on the same exposed drafts. It accepts only `prepare_only` and `local-cpu`. The source is the completed V1 preparation identified by its canonical preview hash in [pins.json](../authority-v2/pins.json). The repository verifies the project, cycle, current branch, assertions and receipt. The branch frame stays fixed. A new objective comes from [work-order.json](../authority-v2/work-order.json).

## Reproduce the preview

Use the repository root, the frozen local fact-review archive and Python 3.12.6. Set `P516_FACT` to the directory containing `P516-fact-checks.zip`, `checks/summary.json` and `checks/locations.json`. No raw question, passage, answer or evaluation partition is needed.

```sh
set -eu
umask 077
work=workloads/paper2-musique-cycle1-audit
"$work/.venv/bin/python" -I -B "$work/prepare-v2/stage.py" "$P516_FACT"
```

Staging accepts only the pinned archive and aggregates. It copies seven fixed verification programs and the replay wrapper to the ignored local code directory. Input 1 contains the anonymous ledger. Input 2 contains the numeric references, aggregate controls and prospective draft. Staging is repeatable on identical files and refuses to overwrite changed files.

Use the loopback backend that owns the project. Read `PROJECT`, `CYCLE` and `BRANCH` from its experiment lineage. The branch argument is its ID. The CLI checks the exact local manifests and obtains the current completed preparation through scoped GET requests. Its only POST target is the read-only preview route.

```sh
cd apps/backend
node --import tsx scripts/preview-paper2-replay.mjs "$API" "$PROJECT" "$CYCLE" "$BRANCH" --intent-only
node --import tsx scripts/preview-paper2-replay.mjs "$API" "$PROJECT" "$CYCLE" "$BRANCH" --preview
```

The second command requires a backend that has loaded this template. Check the returned preview hash, source hash, asset plan and unchanged branch frame. Neither command calls acceptance, admission or execution endpoints. Recheck the live preview before a separate human decision. The old data confirmation and the pending interpretation do not cover a new revision.

## Reading the comparison

The two cells are `guarded-review` and `legacy-exact`. Both replay the same 18 fixed step positions in 9 drafts from 2 strict Q contexts. Missing steps remain in the denominator. Only a definite pass adds one. Report open steps and paired transitions, broken down by h and h+2. Counting positions weights contexts with more drafts more heavily. This is a post-observation diagnostic. The prospective query-level estimand stays on hold.

The comparison subtracts the archived exact count from the reconstructed guarded count. An integer difference of at least one in either direction reports its sign. Equal totals can hide opposite changes. The metric is informational. None of the three directions is a test of method effectiveness, power or reliability.

The complete-only C stratum, disputed judgments and fictional controls stay diagnostic. The old exact bits are inputs. The guarded decisions are reconstructed from frozen model votes, status, registration levels and dependencies. No independent natural negatives are available. Unanimous positive submissions give undefined kappa. No reviewer is represented as human.

Each report binds the finite path and retention checks to the archived reference outputs. A return requires three ordered sites with unanimous signs +, −, +. A minimum retained set counts decisions sufficient to exclude a return under the recorded constraints. Exhaustive finite checks cannot establish a general theorem or originality.

## Offline checks

From the repository root, with `P516_FACT` exported, run the following. The integration fixture uses temporary identifiers, two isolated Python invocations and the EF schemas. It has no provider or application database dependency.

```sh
work=workloads/paper2-musique-cycle1-audit
"$work/.venv/bin/python" -B -m unittest discover -s "$work/prepare-v2" -v
cd apps/backend
node --import tsx --test src/services/paper2-preparation-replay.{unit,integration}.test.ts
```

The archive-dependent tests are skipped when `P516_FACT` is absent. Set `P516_PYTHON` to an absolute Python 3.12.6 executable if the local virtual environment is elsewhere.
