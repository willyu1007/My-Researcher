# T-163 paper1-v12-mps-layout-and-trec-ps — summary

## Goal and outcome

Upgraded Paper 1 (SIGIR 2027 Full Papers, *Search and Ranking* track; external workspace
`/Users/yurui/Desktop/phd-compositional-evidence/paper1/`; Abstract `2027-01-14 AoE`, Full Paper
`2027-01-21 AoE`) from frozen `V11` (`T-162`) along two isolated tracks: (1) a method-first
`<= 9`-page `acmart v2.22` manuscript restructure putting `Algorithm 1` on Page 3 with a
zero-`gamma_2` barrier across Pages 1–3 and unifying self-contained `Theorem 1 + Theorem 2` in
Section 4; and (2) a Mundlak row-shifted, shared query random-intercept extension
(`GLMM-MPS-5s-EB`, Exact PB, `J = 128`) evaluated prospectively on `TREC Product Search 2023+2024`
(`ESCI-S` `Apache-2.0` corpus) under strict evidence layering while keeping `V11` untouched.

Completed on `2026-12-19` (commits `894a6cfa`, `af8b745b`, `a4f643d2`, `282b429b`, `14e1547b`,
`37b6e837`; `M-000` / `F-000`). The pre-registered primary prospective contrast (`Option S2`,
`n = 157`, `grade >= 2`) returned `EB - V11 PB = +1.97 pp` (95% CI `[-1.21, +5.22]`, lower bound
`<= 0`) and `EB - CC = -4.84 pp` (`[-8.47, -1.21]`), while clinical guards passed (`+1.60 / +7.00 pp`).
Per pre-registered **Gate C Order 1**, the release shipped as **Option 1 (`V11-polished`)** under
`v12` archive filenames (explicitly labeled `V11-polished` in `evidence-v12/README.md`): adopting
the Direction 1 layout and keeping zero-hyperparameter `Prefix-Survival` as the primary method,
with transparent disclosure of the `MPS` / `TREC-PS` Gate C miss in `§6.2`/`§8` and the full
12-panel ledger in empirical supplement `§18` (`Tables S36–S40`).

## Delivered capability

- **Method-first `V11-polished` manuscript & supplements** (TeX Live 2024, `acmart v2.22`,
  `SOURCE_DATE_EPOCH=1797206400`; `0` warnings, `0` Overfull boxes; P1 `Fig 1`, P3 `Alg 1`, zero
  `gamma_2` on P1–P3, self-contained `§4` `Theorem 1 + 2` + `Fig 2`, P6 `§5` & sole body footnote 1
  & AI disclosure, P7 `Table 1`, P8 `Fig 3`, P9 `Table 3` + `§7` + `§8`, P10–P11 References
  `[1]–[57]` matching 57/57 BibTeX entries and 55 distinct destinations across 73 annotations;
  post-3-agent deep review polished and verified `FINAL R3 VERIFICATION: PASS WITH NITS`):
  - `manuscript/paper1_sigir.pdf` (11 pp., `~8.84` body pp., `770,542 B`, SHA-256
    `49909c7370fe1331d5a4a1c1d0acd5271396b6175a176e39bc74c1f67916c5ff`)
  - `manuscript/theorem31_proof_note.pdf` (24 pp., `566,165 B`, SHA-256
    `6dd29c11290ac4a6271a0cf450a901509a4eecadd607ca0a10a5fe1d5c644007`)
  - `manuscript/paper1_sigir_appendix.pdf` (28 pp., `803,940 B`, SHA-256
    `4b1561a61d77c00da722e8aaf710c4d8b70b51c9e4251e6264a8e0984e29f253`)
- **Deterministic release archives & verification suite** (`evidence-v12/SHA256SUMS` 39/39 OK,
  `DELIVERABLES.sha256` 33/33 OK, `check_source.sh` 3/3 PDF byte match, `verify_local.py` 27/27
  PASS, offline `replay.py --no-figures` 42/42 rows matched):
  - `paper1-source-v12.zip` (54 files, `342,245 B`,
    `a944565400b6ca0ff2125278874e630639ea77d73f50981f94e339fddb75ad10`)
  - `anonymous-supplement-v12.zip` (198 files, `14,441,404 B`,
    `4e02998c07efe578cad89c7557aff3aa9edfdcdf615d44103fab20b52defdc9a`)
  - `anonymous-artifacts-v12.zip` (75 files, `8,491,180 B < 10 MB`, 15 score-only `.npz`, 0
    CLEF/NIST human `grade` arrays, `WANDS-LICENSE.txt` MIT & `ESCI-S-LICENSE.txt` Apache-2.0
    bundled, 0 leaks across `16,144 B` scanned XMP `/Metadata`,
    `b23703b8ba98b210130b7e45dba160e659e7264ba02079c4944f78c726acf345`)
- **Sealed pre-registered `V12` experiment record & `V11` backup**:
  - `archive/paper1-before-v12-20261218.zip` (lossless `V11` restore verified `26/26` + `35/35`,
    `290e0e9dae4019dfab67a25842ec5cac2bb2027496a27ca014c9818211f3ae0a`)
  - `v12-experiments/protocol-v12.md`
    (`b133ecb3983ff14365470a387f60606a2906cbda3800c8bacb0917ce41fbd818`)
  - `v12-experiments/pre_unblind_manifest_v12.json`
    (`ea44ad0b85cb1355b74e2ac29de16dddc951c9d96afd3406803483f792f5e7e4`)
  - `v12-experiments/gpu_out/v12_gpu_scores.tar.gz` (68,379 sanitized `TREC-PS` docs, 205 queries,
    89,212 pairs on `NVIDIA L4`, `ebe57ee734dd0187773033b2c5b601c52f1ab71f935d7c090dc85bf2d77c7665`)
  - `v12-experiments/eval_out/v12_eval_report.json`
    (`07e20f037f74d4c2db8414b1430084d276b7a5d7a938e84640aa01437aa79504`)
- **Anonymous mirror push & live submission documentation**:
  - Pushed unpacked `anonymous-artifacts-v12.zip` as a single orphan commit
    `5209c71fe8ea4854187bbbb0e92d282b31db3848` (`Anonymous Authors <anonymous@example.org>`,
    `Sat Dec 19 00:00:00 2026 +0000`) via `--force-with-lease` over `c8eee52` to
    `https://github.com/willyu1007/paper-order-preserving-fusion.git` `main`.
  - Updated `paper1/evidence-v12/README.md`, `paper1/manuscript/README.md`, and
    `/Users/yurui/Desktop/html-communication/paper1-submission/index.html`.

## Decisions that still constrain behavior and maintenance

- **Strict Gate C Order 1 integrity**: Option 1 (`V11-polished`) is frozen. Overriding Gate C
  (`Option 2`) and omitting `TREC-PS` (`Option 3`) were explicitly rejected to preserve
  pre-registration integrity; do not retroactively alter `protocol-v12.md` or
  `v12_eval_report.json`.
- **Rejected alternative model families**: Standalone `EB-NB` / Negative Binomial, query-only
  `z-score`, adaptive two-wave micro-probing, and second-encoder / cross-encoder Stage-1.5
  substitutions remain excluded to preserve the one-shot Stage-1.5 contract and avoid
  apples-to-oranges comparisons with threshold algorithms.
- **Disclosed operational deviations (`V12-DEV-1..6`)**: Preserve intact in empirical supplement
  `§18` — notably 5-pair canary `0.002753` (`pass_bf16_5e3` vs. `< 1e-3` written prose),
  integer-lattice bootstrap tie p-value sensitivity (CIs, Holm decisions, and Gate C unchanged),
  pre-encoding value-level sanitizer `r2` (`0/113,847` residual hard hits across 14 patterns),
  `311` unindexed `doc_id`s / `50` error stubs / `641` drops and `2025` `051–100` exclusion,
  `grade >= 2` harmonization (`n = 157`, retaining `grade == 3` `n = 71` sensitivity), and the
  rating-first 19-method subset.
- **Permanent immutability & publishing constraints**:
  - Hard exploration freeze: `2027-01-05`.
  - Preserve `G1` isolation with Paper 2 (`T-160` / `P516` Anchor A): keep `pilot-trec-ct/` and
    `../paper2/` strictly read-only.
  - Keep `v11-experiments/`, `evidence-v11/`, `*-v11*.zip`,
    `archive/paper1-before-v12-20261218.zip`, and `paper1/paper-order-preserving-fusion/`
    (untouched `V10` checkout referenced by `DELIVERABLES.sha256`, `153/153 OK`) byte-unchanged;
    never push directly from `paper-order-preserving-fusion/`.
  - Always invoke Python checks with `python3 -B` and keep public bundles free of raw NIST/CLEF
    grades and operational files (`protocol-v12.md*`, `sanitization_report.json`,
    `sanitize_trec_ps.py`, `test_sanitize_trec_ps.py`, `wands_dev_canary_5pairs.json`,
    `evaluate_v12_all.py`, `openreview-checklist-sigir2027.md`).

## Relationships and follow-ups

- Derived from `T-162` (archived at `dev-docs/archive/paper1-v11-prefix-survival-multi-domain-redesign/`).
- Depends on `T-161` (`scientific-review-and-submission-readiness-hardening`, five scientific review
  obligations; currently exists only on `origin/main` `58964e22`, not on local `main`).
- Sibling `T-160` (Paper 2 `P516` Anchor A, sharing `G1` isolation on `TREC-CT 2022`).
- Confirmed follow-up (author checklist before `2027-01-14 AoE`, tracked in
  `~/Desktop/html-communication/paper1-submission/index.html`): finalize OpenReview profiles,
  ORCID/DBLP, advisor co-authorship and reciprocal-reviewing nomination (keeping author/advisor
  names strictly out of anonymous bundles and mirror commits).

## Deployment changes not yet confirmed

- **`anonymous.4open.science` web mirror cache**: Orphan commit
  `5209c71fe8ea4854187bbbb0e92d282b31db3848` is pushed to `willyu1007/paper-order-preserving-fusion.git`
  `main`, but the researcher must click **Force update** at `https://anonymous.4open.science/dashboard`
  and confirm the cached `paper-order-preserving-fusion-DC6B` view serves `V12`.
- **`My-Researcher` `origin/main` push**: Withheld pending researcher decision on reconciling the
  diverged `origin/main` (`58964e22ac41517d0eb34db6b1be7a9e873fabee`, 6 `T-161` commits behind vs.
  435+ local commits ahead).

## Checks taken over

None.

## Known limitations

- One minor editorial nit (`M72`: `"nor can"` phrasing in `paper1_sigir.tex`) remains intentionally
  deferred rather than reopening another deterministic compile/seal cycle.
- Pre-existing historical `.pyc` caches remain untouched in read-only `v11-experiments/` (5) and
  `../paper2/` (14); `v12-experiments/` has `0` `__pycache__`.
- Two bibliography entries (`LeeShraibman2013`, `LvWang2012`) retain empty `pdf_uri` fields to
  preserve the locked 55-destination check.
- Tracked on placeholder `M-000` / `F-000` matching `T-155` and `T-162` (external paper artifact).

## Post-archive addendum (2026-12-19, Claude Opus 5.5 copyedit)

An independent cold-read AC/PC review and copyedit by `Claude Opus 5.5 (High)` (`opus-editor`, swarm `#73`) found `P0 = 0`, `P1 = 0`, `P2 = 9` (7 fixed: `D1` Corollary 1.1 set cardinality `{85,87,...,107}` → ten ranks from 85 to 107; `D2` prior nit `M72` `"nor can"`; `D3` Prop. 3 `"decreases"` → `"non-increasing"`; `D4` `§6.2` `S1` gain attribution; `D5a/b/c` softened `"explains"`, `"confirming"`, `"strong"`; `D6` Limitations relative clause; plus 2 cosmetic report-only items: `D7` `Fig 3(b)` legend crossing dashed line on frozen figure, `D8` P2 `flushbottom` list stretch). Applied the combined defect + style patch plus 3 micro-edits (Abstract widow pull-up, `L123` `however`, `L366` explicit `GLMM-MPS` subject) strictly to `manuscript/paper1_sigir.tex` (233/233 decimals and 57/57 citations unchanged; `0` warnings, `0` Overfull, 11 pp., `~8.85` body pp., `M72` now closed). Only three deliverables changed:
- `manuscript/paper1_sigir.tex`: `5b4c25b4f0d6e1ea695cec576e050f39d3de322afa85fedc1a476735ba728ec1`
- `manuscript/paper1_sigir.pdf` (11 pp., `770,643 B`): `a799dac3d2d8a14368ab763c55daed233291f6178b9e1bfbaca6da417eeb672b`
- `paper1-source-v12.zip` (54 files, `342,327 B`): `abffad71abc51436816b6b358d33427988158eaa6098658033cce3609c2d6100`

Both supplements (`theorem31_proof_note.pdf`, `paper1_sigir_appendix.pdf`), `anonymous-supplement-v12.zip`, `anonymous-artifacts-v12.zip`, and pushed anonymous mirror commit `5209c71fe8ea4854187bbbb0e92d282b31db3848` remain 100% byte-identical.
