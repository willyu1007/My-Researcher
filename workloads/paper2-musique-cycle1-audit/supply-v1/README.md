# Paper 2 development tools for source supply and condition binding

This directory contains the code for a separate feasibility study. All source releases, generated items, votes, local model assets, assignments, sealed positional records, study protocols, proofs and run logs stay outside version control. No step here creates an Experiment Foundation run, changes an admitted revision, accepts an interpretation or reads a sealed partition. The adjacent `code-v2` helpers are reused as frozen dependencies. The earlier preparation remains in [prepare-v2](../prepare-v2/README.md).

## Three levels of verification

1. The anonymous `numerical-checks.zip` is self-contained for numeric reconstruction. In its `calibration-study` directory run `python3 -I -B reproduce.py --full` with CPython 3.12. It checks a manifest and uses only the standard library. The two PDF sources and their optional TeX renderer are under `paper/` inside that archive. None of these commands regenerates votes or source data.
2. On the original research machine, the `handset.py` interface serves a single view or checks an entire set of returns. It depends only on Python's standard library and the local verified ledgers. The routing process is trusted. Do not share a filesystem, history, route token or a paired view with the respondent.
3. Checks of the original studies require the private directory, the existing Python environment, the archived PyArrow wheel contents and some frozen dependencies. The full experimental reconstruction is local. Node verification uses the repository's installed backend dependencies. Review the original protocols before any future development work.

## Offline setup

From the repository root, with the original local archives present, use the existing interpreter. The checks use the already installed dependencies and run offline.

```sh
export P516_SUPPLY="$HOME/Desktop/phd-compositional-evidence/paper2/development/supply-pilot"
export WK="$PWD/workloads/paper2-musique-cycle1-audit/supply-v1"
export PY="$WK/../.venv/bin/python"
export P516_PYTHON="$PY"
export PYTHONDONTWRITEBYTECODE=1 OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1
export HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1
umask 077
```

The study used Python 3.12.6, NumPy 2.5.5, SciPy 1.18.1, scikit-learn 1.9.1, PyArrow 26.0.1 and tokenizers 0.23.3. Reader logs also record MLX 0.32.5 and mlx-lm 0.32.2. Checkpoint files were pinned by the earlier local model manifest. The raw reader replay modes do not generate new answers. The PyArrow directory is local to the source archive. Trust and verify the archive before using it as an import path.

```sh
(
  set -eu
  cd "$WK"
  shasum -a 256 -c "$P516_SUPPLY/checks/code.sha256"
  export PYTHONPATH="$P516_SUPPLY/private/hotpot/lib"
  "$PY" -B -m unittest discover -s tests
  "$PY" -B choice_grammar.py check
  "$PY" -B handset_check.py check
  "$PY" -B review_plan.py --example
)
(
  set -eu
  cd apps/backend
  node --import tsx "$WK/tests/foundation.test.mjs"
  for name in foundation order_fixture place_fixture
  do
    node --import tsx "$WK/$name.mjs" verify
  done
)
```

The Node test uses four artificial inputs and a temporary directory. Node 26.5.0 was used locally. The three `verify` actions bind existing disconnected CPU artifacts. The offline fixture uses the production schema, hashing, local payload and validation code with synthetic identities and no provider transport, admission or result registration. The training data sizes were 8,640 constructed verifier rows, 320 calendar examples and 512 place/date examples. Training accuracy has no status as an independent evaluation.

## One-view interface

A control with no reader submissions is safe for an integrity check. It should count all 2,944 two-filter inputs as absent.

```sh
"$PY" -B "$WK/handset.py" two --score /dev/null
```

A future isolated reader receives only the form returned by the first command below. It must have no access to these tools, filenames, prior case content or answers. Record its initial output externally. Use the second command only on a correctly routed return file.

```sh
"$PY" -B "$WK/handset.py" places --show 0 0
"$PY" -B "$WK/handset.py" places --score "$RETURNS"
```

| Name | Zero-based panels | Zero-based slots | Family | Total views |
| --- | --- | --- | --- | ---: |
| `places` | 0–7 | 0–9149 | Two places, both dates, two link assignments | 73,200 |
| `one` | 0–3 | 0–11578 | One fixed question on a table with one active predicate | 46,316 |
| `two` | 0–3 | 0–735 | A fixed predicate plus a changing predicate | 2,944 |

Each family occurs once per panel, at permuted slots. Do not join families by slot. A local return line has exactly the fields `{"panel":0,"slot":0,"choice":["r3","r2"]}`. `null` is an explicit abstention. Preserve malformed choices and missing answers as such. Malformed routes, foreign positions and duplicate routes fail the import. The form provides all six IDs in both positions, with replacement. The request and answer files in each private ledger have a different internal ID-based format. Use only one routing convention per file.

[choice_grammar.py](choice_grammar.py) implements a prospective greedy answer constraint. Provide a reversible tokenizer and a callback mapping a full answer prefix and legal next IDs to numeric scores. A nonfinite or missing legal score, tie or failed callback is a technical failure. A single allowed token is forced. The selected IDs need not have proper types or a common link. A complete token path yields a syntactically valid response, with no guarantee about meaning. The offline test reads the pinned tokenizer and its manifest and uses fictional scores. An equal-probability choice at each prefix would give null probability 1/2 and each pair 1/72 on this tokenizer. This is an illustration of branch structure, never a model result.

## Navigating the study

| Area | Entry points for checking frozen artifacts |
| --- | --- |
| Public source packing | `frames.py`, `supply_cover.py`, `packing_proof.py`, `remaining.py check` |
| Later unedited passages | `passage_frame.py check`, `passage_seal.py check`, `granularity_audit.py check` |
| Other public screens | `iirc_register.py`, `hotset.py verify`, `retest_review.py verify`, `hybrid_review.py verify`, `query_review.py verify`, `lower_queries.py verify`, `temporal.py check` |
| Structured records | `places.py check`, `place_check.py check`, `ledger_validation.py check`, `column_pairs.py check`, `transfer.py check` |
| Reader and scoring logs | `local_run.py --replay`, `place_reader.py check`, `place_scores.py check`, `retest_bind.py check`, `span_audit.py composed check` |
| Theory | `scale_audit.py check`, `channel_grid.py check`, `dependence_audit.py check`, `orbit_check.py check`, `chord_audit.py check`, `side_audit.py check` |
| Prospective review | `review_plan.py --example` bounds review counts under the stated finite census assumptions using fictional masks. |

The private `checks/verify/*.jsonl` logs give exit statuses and output hashes. In the Python logs a command is written without its `.py` suffix. `@` denotes an interpreter argument, `^/` is relative to the local checks directory. Only the isolated test modes shown in the logs are intended for replay. The ledgers include unsuccessful predictions, incomplete responses and observed technical exceptions. Modes that collect, issue, generate, fit or record are study construction paths and should never be used to overwrite a closed study.

[reproduce.py](reproduce.py) is the driver inside the assembled portable directory. Its tables are intentionally absent here. [bundle.py](bundle.py) assembles a new archive only from an existing, verified local study and refuses to overwrite a file. For the delivered archive use the dedicated manifest and README in the unpacked copy.
