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

## Post-archive addendum (2026-12-19, Claude Opus 5.5 copyedit & 4-agent final `1b` seal)

An independent cold-read AC/PC review and copyedit by `Claude Opus 5.5 (High)` (`opus-editor`, swarm `#73`) found `P0 = 0`, `P1 = 0`, and 10 `P2` rows (`D1–D6` including `D5a/b/c` = 8 fixed: `D1` Corollary 1.1 set cardinality `{85,87,...,107}` → ten ranks from 85 to 107; `D2` prior nit `M72` `"nor can"`; `D3` Prop. 3 `"decreases"` → `"non-increasing"`; `D4` `§6.2` `S1` gain attribution; `D5a/b/c` softened `"explains"`, `"confirming"`, `"strong"`; `D6` Limitations relative clause; plus 2 cosmetic report-only items: `D7` frozen `Fig 3(b)` legend crossing dashed line, `D8` P2 `flushbottom` list stretch). A subsequent 4-agent read-only final audit (`gpt-6.3-astra` `xhigh`, `neon-pc`, `carbon-pc`, `opus-editor`) caught one mathematical quantifier regression (`P1-A` in Abstract: `"in any embedding dimension"` → restored `"with unrestricted embedding dimension"`) plus bounded `P2` polish (`P2-A` `L226` zero-exception reduction qualification, `L366` `"still below Primary-only's 0.756"`, appendix `L40` `P2-B` removing inaccurate `"1 FP32 ULP"` gloss, adding `Qwen/Qwen3-Embedding-4B` to `model_manifest.json`, loosening `requirements.txt` to `numpy>=2.0,<3`, polishing `core-readme.md` / `DATA-SOURCES.md` / `manuscript/README.md`, and removing empty `anonymous-supplement 2/`).

Final verified `1b` + Figure/Table caption & `Fig 3(b)` legend (`D7` closed) deliverables (`check_source.sh` 3/3 byte match, `verify_local.py` 27/27 PASS, `SHA256SUMS` 39/39 OK, `DELIVERABLES.sha256` 33/33 OK, `0` warnings, `0` Overfull, `~8.9` body pp., `M72` and `D7` closed):
- `manuscript/paper1_sigir.tex`: `f47d37f67807fd08311fae907f6f00f4e0ae677c7e28d5c86bbfaff5ac397182`
- `manuscript/paper1_sigir.pdf` (11 pp., `771,767 B`): `4d3cd76962101dac12d4df768d36ebdfedc0671b3baf8f9aa2b974a7c61a0797`
- `manuscript/figures/v11_diagnostics.pdf` (`33,535 B`): `cc25df6db2b1acefacb7f6c72a0d316357500a3a794b6ad71e79093cb9bbd87f`
- `manuscript/theorem31_proof_note.pdf` (24 pp., `566,165 B`, unchanged): `6dd29c11290ac4a6271a0cf450a901509a4eecadd607ca0a10a5fe1d5c644007`
- `manuscript/paper1_sigir_appendix.pdf` (28 pp., `803,866 B`, unchanged since `1b`): `b4867ba75b1950721663b4bd0817c72cdd43b2fdd798f2d351a6b0c3fcc76923`
- `paper1-source-v12.zip` (54 files, `342,574 B`): `f6c5f8071b87fe838879c144f9fce9e63e49bf2b00a88b174ea917d1fbd692ec`
- `anonymous-supplement-v12.zip` (198 files, `14,441,724 B`): `4b0c7a6f2b10280c3c30684557bd49bdbe1fa580530c702988f64738ae479580`
- `anonymous-artifacts-v12.zip` (75 files, `8,491,648 B < 10 MB`, unchanged since `1b`): `53e27e6c11481ed6cc1ebb62319492f7c32d51d9705b05a439edb0e337c4ade4`
- Anonymous mirror remote `main` pushed via `--force-with-lease` over `5209c71` to single orphan commit `953a9cfd2f378fa1e80c38984aba4621425a5a1e` (`Anonymous Authors <anonymous@example.org>`, UTC `+0000`; pending dashboard **Force update**; local `paper-order-preserving-fusion/` untouched `153/153 OK`).
- Unanimous 4-agent Option D backup branches pushed without force-push (leaving `origin/main` `58964e22` untouched): `backup/local-main-20261219` and `backup/origin-main-t161-20261216`.

## Post-archive addendum (2026-12-21, Abstract readability & 3-contribution pivot polish)

Rewrote the `\begin{abstract}` in `manuscript/paper1_sigir.tex` (255 plain words, zero bold, zero undefined math symbols, no abrupt `Stage 1.5` or `AUROC`, explicit `"In this paper, we make three contributions:"` pivot at Sentence 3 / word 71 followed by `Theoretically,` / `Algorithmically,` / `Empirically,` / `Conversely,`). Recompiled and resealed ONLY the 3 affected deliverables (`check_source.sh` 3/3 byte match, `verify_local.py` 27/27 PASS, `SHA256SUMS` 39/39 OK, `DELIVERABLES.sha256` 33/33 OK, `0` warnings, `0` Overfull, 11 pp., `~8.9` body pp.; `theorem31_proof_note.pdf`, `paper1_sigir_appendix.pdf`, `anonymous-supplement-v12.zip`, `anonymous-artifacts-v12.zip`, and anonymous mirror commit `953a9cf` remain 100% byte-identical):
- `manuscript/paper1_sigir.tex`: `53d24e33c7040580bb0edef052aff59e6d789cf22dc72d081b3e3b5f32c0dfda`
- `manuscript/paper1_sigir.pdf` (11 pp., `770,431 B`): `43e5950e3e018a4d0d76905afaa00ac6ece92d35b673accd9354273aaa435714`
- `paper1-source-v12.zip` (54 files, `342,584 B`): `63257054b95867f74882ada2a5365daf803e5dca08f8f6f1bb0552dab2a5d693`

## Post-archive addendum (2026-12-22, 3-agent cold-read continuity & Figure 1 redesign polish)

Following a 3-way independent read-only cold-read audit (`gpt-6.3-astra High`, `neon-pc`, `carbon-pc`) across all 9 rendered body pages and full source, resolved all P1+P2 continuity and figure/table self-containedness issues with zero changes to experiments, numbers, claims, supplement PDFs, or `anonymous-artifacts-v12.zip` / live mirror `953a9cf`:
- Redesigned `Figure 1` graphic (`make_v12_figures.py` → `fig1_pipeline_example.pdf`) & 6-line caption to remove premature `Stage 1.5`/`S_3`/`L_min` jargon, add plain-English takeaway (`Why High Eligibility Can Crowd Out Early Targets`), clarify top-2 return truncation, and anchor `Stage 1 -> Stage 1.5 -> Stage 2` directly above Figure 1 on Page 1.
- Restored `exact Poisson-binomial scoring (Exact PB)` in Abstract (247 words) and `§3.1`, aligned Intro's 3 contributions 1-to-1 with Abstract, fixed `Algorithm 1` (`(\log P_{-1}\equiv-\infty)` moved from Line 4 to Line 5, inline state glosses, zero line wraps), added `Corollary 1.1` forward preview + `§3.2`/`§4` bridges + `outsiders` → `non-target eligibles` + `Figure 2` self-contained caption, explicitly documented `Figure 3(b)` inverse-temperature formula `p_d=\sigma(\gamma_{\mathrm{cal}}(az_d+b))`, resolved `Table 3` vs. prose exact-order (`72/72->29/72`) vs. `C@20` (`72/72`) distinction, expanded all first-use acronyms (`LLM`, `AUROC`, `CC`, `DAT`, `LTR`, `GBDT`, `CT22`, `TREC-PS`, `DP`, `TMM`, `CIs`, `CV`, `GLMM-MPS`, `B_q`, `\bar{z}_q`, `ANN`), and removed unprinted `S1/S12/S14/S17/S18` prose prefixes in favor of Table 2's row names.
- Updated deliverables (`check_source.sh` 3/3 PDF byte match, `verify_local.py` 27/27 PASS, `SHA256SUMS` 39/39 OK, `DELIVERABLES.sha256` 33/33 OK, `0` warnings, `0` Overfull, 11 pp., `~8.85` body pp.):
  - `manuscript/figures/fig1_pipeline_example.pdf`: `10a867cf4f376b487f7386c5fa2c50213413e872a2540906e40dcd99d816fb6f`
  - `manuscript/paper1_sigir.tex`: `6723b8e01ab7c346f2b6b911929f43e0f43f6de4678ec7a9cbe40f90764ea117`
  - `manuscript/paper1_sigir.pdf` (11 pp., `766,817 B`): `0035dea2754bd566d723b65a5c5574aac7f1f97dba901e2fe1e5e487f8b91151`
  - `paper1-source-v12.zip` (54 files, `342,242 B`): `5ac9a888575df91c646130167ce096bef6c1b32ff18ce43c2f036b7917efb846`
  - `anonymous-supplement-v12.zip` (198 files, `14,441,643 B`): `9b3bbaf378b97beb8044fe9b084438cc8440d3df0911309c1d842486344d3208`
  - Unchanged: `theorem31_proof_note.pdf` (`6dd29c11...`), `paper1_sigir_appendix.pdf` (`b4867ba7...`), `anonymous-artifacts-v12.zip` (`53e27e6c...`), anonymous mirror `953a9cf`.

## Post-archive addendum (2026-12-22, Option A structural reorder: Experiments before Lower Bounds)

Following a unanimous 3-agent structural debate (`gpt-6.3-astra High`, `neon-pc`, `carbon-pc`; ranking `Option A > Option 0 >> Option C`) authorized by the researcher, moved the representational lower bounds (`Theorem 1 + 2`, single-column quartic certificate `Figure 3`) after the real-world experiments with zero changes to the Abstract (247 words), experiments, numbers, claims, or supplement PDFs:
- **Section order & page map**: `§1 Intro` (monotonic contributions `§§2–3 → §§4–5 → §6`), `§2 Problem Model & Prefix Crowd-Out` (`§2.3` forward pointer to `§6`), `§3 Constructive Stage-1.5 Ranking` (orphan `\subsection` removed; P3 `Algorithm 1` + `Prop 2`), `§4 Experimental Design and Protocols` (P4 sole body footnote 1 & AI disclosure, zero `\gamma_2` across P1–P6), `§5 Empirical Results and Calibration Regime` (P5 `§5.1 CT22` + `Table 1/2` + Apple Silicon `0.106 ms` CPU latency; P6 `§5.2 WANDS` + `Figure 2` `v11_diagnostics.pdf` + `GLMM-MPS` disclosure, `"suggests why"` restored), `§6 Representational Limits and Controlled Crowd-Out` (P6–P7 `§6.1 Thm 1` + `§6.2 Thm 2` + `Figure 3` `fig2_quartic_single.pdf`; P8 `§6.3 Controlled Wind Tunnels & Post-Filtered Utility` fusing `Table 3`, `CLEF`/`Rule B`, and `Proposition 3`), `§7 Related Work`, `§8 Deployment Guidelines and Conclusion` ending cleanly at `~8.75` body pages on P9, `References [1]–[57]` on P10–P11.
- Updated `manuscript/README.md`, `evidence-v12/build/core-readme.md` (inside `anonymous-artifacts-v12.zip`), `evidence-v12/checks/{pdf_audit.py,reference_links.py}` (`disclosure_page = 4`, `body_links = [(4, anon_url)]`), and resealed all verification manifests (`SHA256SUMS` 39/39 OK, `DELIVERABLES.sha256` 33/33 OK, `check_source.sh` 3/3 PDF byte match, `verify_local.py` 27/27 PASS, `0` warnings, `0` Overfull, all 10 pages visually verified):
  - `manuscript/paper1_sigir.tex`: `46b54d24ccc2e3b0b91715eb6554065ea59f452c2aa62252addafa1044e1c089`
  - `manuscript/paper1_sigir.pdf` (11 pp., `767,158 B`): `ac017640447d58506413245dc55a33161d429722439e06e10727a10c9271f997`
  - `manuscript/README.md`: `fc6e766e2a0be9a212de4d1529402fee492066b489fb4de1e58f73ac0224ae2b`
  - `paper1-source-v12.zip` (54 files, `342,295 B`): `746231ff6a975ccab6d0a17bfd36aa15124046fe54a65edb7cc72502d5ec9879`
  - `anonymous-artifacts-v12.zip` (75 files, `8,491,649 B < 10 MB`): `b713a2b0e9ff3d51a769be1577fbd5f88fe0022169700ad151ff6981aa2dd12b`
  - Unchanged: `theorem31_proof_note.pdf` (`6dd29c11...`), `paper1_sigir_appendix.pdf` (`b4867ba7...`), `anonymous-supplement-v12.zip` (`9b3bbaf3...`), `paper-order-preserving-fusion/` (`153/153 OK`).
- Pushed updated unpacked `anonymous-artifacts-v12.zip` as single anonymous orphan commit `e1082c57630f9c37a3b634ca88b654fde743d5da` (`Anonymous Authors <anonymous@example.org>`, `2026-12-22 00:00:00 +0000`) via `--force-with-lease` over `953a9cf` to `https://github.com/willyu1007/paper-order-preserving-fusion.git` `main` (pending dashboard **Force update**), and synced updated OpenReview docs, manuscript files, and `evidence-v12/` to `https://github.com/willyu1007/paper1-sigir2027-private.git`.

## Post-archive addendum (2026-12-23, Track 1 clean-up: GLMM-MPS/TREC-PS removal & Two-Axis Unified Loop)

Under the researcher's dual-track authorization (Track 1 clean Paper 1 fallback + strictly isolated Track 2 exploration in `paper1/v13-aps/`) and unanimous 3-agent alignment (`gpt-6.3-astra High`, `neon-pc`, `carbon-pc`), completely removed the unpromoted `GLMM-MPS` and `TREC-PS` follow-up from the main manuscript, empirical supplement, bibliography, and active release archives (retaining `v12-experiments/` 100% read-only on disk as private R&D archive) and used the freed space to sharpen the **Theorem 1 & 2 Two-Axis Closed Loop** (Calibration / $\alpha_q$ Shift-Invariance Axis vs. Representation-Geometry / Within-Eligible Spread Axis, including Theorem 1's explicit ratio condition $(W_{\max}+2\eta)/(G_{\min}-2\eta)\le(D-s)/(B+s)$ and bounded-overlap scope guard on CLEF):
- Removed 5 main-text mentions, empirical supplement `§18` (`Tables S36–S40`, `v12_mps_summary.pdf`, 3 `v12_mps_*.tex` rows; appendix `28 -> 22` pp.), 4 unused BibTeX entries (`Mundlak1978`, `Campos2023TrecPS`, `Reddy2022ESCI`, `Alvarez2026TrecPS`; `57 -> 53` citations, `55 -> 51` distinct HTTPS URIs), and `anonymous-supplement/{data/v12,tables/v12}` + 3 V12 MPS scripts (keeping `make_v12_figures.py` for `fig1_pipeline_example.pdf` & `fig2_quartic_single.pdf`).
- Passed all 5 deterministic verification gates (`evidence-v12/SHA256SUMS` 35/35 OK, `DELIVERABLES.sha256` 24/24 OK, `build/check_source.sh` 3/3 PDF byte match, `checks/verify_local.py` 24/24 PASS, full offline `replay.py` 39/39 rows matched; `0` warnings, `0` Overfull, 11 pp. / `~8.9` body pp., all pages visually audited):
  - `manuscript/paper1_sigir.tex`: `9891f9a375c6e95cf60e19b8380a4fa3e7f50f25125eca38ddbf45dc9c469bd6`
  - `manuscript/paper1_sigir.pdf` (11 pp., `765,028 B`): `2a8e1bc60b52679fc9474897e84970af5479eef12a28b557b6c44beb071d36bc`
  - `manuscript/paper1_sigir_appendix.pdf` (22 pp., `647,544 B`): `bce7b65fb7c385b96b33afe35bc6733b6d9d5a4aadb178b52bc5f3c6dbd43d38`
  - `manuscript/theorem31_proof_note.pdf` (24 pp., `566,165 B`, unchanged): `6dd29c11290ac4a6271a0cf450a901509a4eecadd607ca0a10a5fe1d5c644007`
  - `paper1-source-v12.zip` (50 files, `290,658 B`): `11cfda36804c3b80c7370efb45b431032e4c1f14bca8f6dc73ec74cd48ea7037`
  - `anonymous-supplement-v12.zip` (179 files, `13,353,138 B`): `8b3aeeb489cf180ea376dbe3b17441f89d88a97d2c9ea2f26b0c6e33dc90ad71`
  - `anonymous-artifacts-v12.zip` (57 files, `7,458,030 B = 7.46 MB < 10 MB`, 12 `.npz`, 0 grade arrays, 0 leaks): `aeec11fed5db2b50fcdb3ae6a83654e2fd58808a7ba5895b6e73cf7e2fb6f762`
- Pushed updated unpacked `anonymous-artifacts-v12.zip` as single anonymous orphan commit `289fc38637ab773bc43d9e085675b243e0942857` (`Anonymous Authors <anonymous@example.org>`, `2026-12-23 00:00:00 +0000`) via `--force-with-lease` over `e1082c5` to `https://github.com/willyu1007/paper-order-preserving-fusion.git` `main` (pending dashboard **Force update**), and synced updated OpenReview docs, manuscript files, and `evidence-v12/` to `https://github.com/willyu1007/paper1-sigir2027-private.git`.
- **Same-day micro-polish (`2026-12-23`)**: Added a 2-line idealized multivector separation remark right after Theorem 2 ($\max_{a\in S,b\in T}\langle e_a,e_b\rangle$ over orthonormal $\{e_a\}$ recovers $M^{(k)}$ with $G=1,W=0,\gamma_2(M^{(k)})\ge 2k/3$) and tightened two precision phrases in `§8` Conclusion (`"Theorem 1's calibration axis"` → `"the calibration axis"`, `"whenever"` → `"when"`), maintaining `11` total pp. (`<= 9` body pp., `0` warnings, `0` Overfull, visually verified Pages 8–9) and passing all 4 verification gates (`SHA256SUMS` 35/35 OK, `DELIVERABLES.sha256` 24/24 OK, `check_source.sh` 3/3 PDF byte match, `verify_local.py` 24/24 PASS); synced private repo `paper1-sigir2027-private` (`28063af`). Updated hashes (`anonymous-artifacts-v12.zip` `aeec11fe...`, `anonymous-supplement-v12.zip` `8b3aeeb4...`, and live mirror `289fc38` unchanged):
  - `manuscript/paper1_sigir.tex`: `98358a388082e85b47aa3df0cea3ea0c69e8592019d5e3b2e5d2c4e88d8d7cb2`
  - `manuscript/paper1_sigir.pdf` (11 pp., `765,276 B`): `1751021bbcda39bc20087fa19354d54c6817dbea2342277cb196503735131678`
  - `paper1-source-v12.zip` (50 files, `290,631 B`): `f1edb0320573a303fc8300ef4da997b67428fed68f8cfaef522f797aea61ef0a`
- **Same-day prose & over-disclosure polish (`2026-12-23`, user-directed)**: Removed all 8 defensive/apologetic self-disclaimers (`"Prefix-Poisson approximates... is not Bayes-optimal"`, `"we claim no..."`, `"We suggest two heuristics"`, `"exploratory post-hoc"` repetition, `"secondary ablation"`) and 6 internal AI-audit over-disclosures (`DEV-1`, `DEV-2`, `WG1–WG3`, `PCG64` seed in main text, `pre_unblind_manifest.json`, `"seven dev-tuned baseline hyperparameters touch grid bounds"`, `"Phase 2"`, `"canary"`) from `paper1_sigir.tex` and `paper1_sigir_appendix.tex` (shortening `paper1_sigir_appendix.pdf` cleanly from `22` to `21` pp. with `Table S1` starting on Page 1; `paper1_sigir.pdf` remains `11` pp. with `~8.7` body pp., `0` warnings, `0` Overfull, visually verified Pages 1 & 9 + Appendix Page 1). Passed all 4 deterministic release gates (`SHA256SUMS` 35/35 OK, `DELIVERABLES.sha256` 24/24 OK, `check_source.sh` 3/3 PDF byte match, `verify_local.py` 24/24 PASS), updated anonymous mirror `paper-order-preserving-fusion` to clean single orphan commit `02139eb08b0ee8aebec75522df4fc3b354a987cd` (`Anonymous Authors <anonymous@example.org>`, UTC `+0000`, 57 files), and synced `paper1-sigir2027-private` (`4b7d648`). Sealed hashes:
  - `manuscript/paper1_sigir.tex`: `7a6114ef1afda807ee89150bbf3fe80a0207cb848f08402575cd88114bb24f5d`
  - `manuscript/paper1_sigir.pdf` (11 pp., `729,228 B`): `a9e585a0ebc007f423f7e0eebffa296aa12862dac67a4dbae17083a59d3d60cd`
  - `manuscript/paper1_sigir_appendix.tex`: `c744a1b415700fe4a89c29148cc771132d5fdd74f8b165948dd518027e7f3d8b`
  - `manuscript/paper1_sigir_appendix.pdf` (21 pp., `644,658 B`): `3b6c9d4e0cce7bdf8f4b18be662da6267f20d1921e13b811440a4f3fe5c79d10`
  - `paper1-source-v12.zip` (50 files, `289,843 B`): `27c201878544aef6d7224089b7cd59fb728e4b1346fdfd0bf2dfea40bfd8ac9f`
  - `anonymous-supplement-v12.zip` (179 files, `13,350,348 B`): `484b87401b0da07fa27db8010408805eeebe92744561eea73dd73cb8a3b14a04`
  - `anonymous-artifacts-v12.zip` (57 files, `7,455,240 B = 7.46 MB < 10 MB`): `74a8e6973b3e2c91dbd83eb239955d52ac5e4ac8d261262fa187b4ec9a20a70c`
- **Same-day SIGIR structural refactor (`2026-12-23`, user-directed 7-section RQ1–RQ4 layout)**: Merged former `§4` and `§5` into `§4 Empirical Evaluation` (`4.1 Experimental Setup` compressed ~45%, `4.2 Effectiveness vs. Baselines (RQ1)`, `4.3 Mechanism and Feature Attribution (RQ2)`, `4.4 Cross-Domain Calibration Boundary (RQ3)`, `4.5 Efficiency and Sensitivity (RQ4)`), compressed former `§6` by ~55% into `§5 Representational Limits and Controlled Validation` (`5.1 From Prefix Preservation to Representation Constraints`, `5.2 A Dimension-Free Lower Bound` with 10-line 3-step proof sketch and confusing abstract quartic `Figure 3` removed from main text, `5.3 Controlled Empirical Validation` with compact `Proposition 3`), expanded `§6 Related Work` slightly, added `Future Work` inside `§7 Deployment, Future Work, and Conclusion`, and replaced non-academic wording (`wind tunnel` → `controlled validation`, `blowup` → `depth inflation`, `stress row` → `upper-limit case`, `witness` → `counterexample`, `collapses` → `drops sharply`, `flat unit-ball` → `zero-spread unit-ball`, repeated `dev-locked`/`pre-registered`). Main manuscript now lands cleanly on **exact 8.0 full balanced body pages (Pages 1–8) + 2 Reference pages (Pages 9–10, 53 citations, 51 distinct HTTPS URIs) = 10 total pages** (`0` warnings, `0` Overfull, visually verified Pages 4–8). Updated `paper1_sigir_appendix.tex` (`Section 6.3` → `Section 5.3`, removed `wind-tunnel` heading; remains `21` pp., `0` warnings), passed all 4 release gates (`SHA256SUMS` 35/35 OK, `DELIVERABLES.sha256` 24/24 OK, `check_source.sh` 3/3 PDF byte match, `verify_local.py` 24/24 PASS), updated anonymous mirror `paper-order-preserving-fusion` (`cfe3dc6f5bfa63ed845e355d940445a468037d48`, single anonymous orphan commit, 57 files), and synced `paper1-sigir2027-private` (`13c90fc`). Final sealed hashes:
  - `manuscript/paper1_sigir.tex`: `4eb3bfcae2f5d91f7645436a190a7f569bc3677088d396d3ca97ddab9121b8ea`
  - `manuscript/paper1_sigir.pdf` (10 pp., `686,386 B`): `c7e53fae71b4c1b529ea6bd299c466ac0fde08332efb9a04681e26a028f93309`
  - `manuscript/paper1_sigir_appendix.tex`: `7c6c4fc2c1c043f3196ec65d8941f49e1848aba0f0e6c9aaceaa6d67a5230419`
  - `manuscript/paper1_sigir_appendix.pdf` (21 pp., `644,654 B`): `0959af23d080033d0be3faad865183b5f87e6a6d4f651c0634a606c026926775`
  - `paper1-source-v12.zip` (50 files, `287,049 B`): `83feded065c7c53cf868b3a450d8fa4bfec9a3997a9642e28cb9889b0b148677`
  - `anonymous-supplement-v12.zip` (179 files, `13,350,333 B`): `a46bbae7232ceb075ebf23d6007bc412414de8c9d7ecd20c839b265989c7f194`
  - `anonymous-artifacts-v12.zip` (57 files, `7,455,225 B = 7.46 MB < 10 MB`): `0fe331c8da71b0e3c979955de70a6378a983d25ad412d098321d4b683afac61e`

## Post-archive addendum (2026-12-24, V14 Predictive Operating-Regime Refactor & 4-Domain Seal)

Following a 3-agent theoretical, empirical, and code-level audit (`neon-pc`, `carbon-pc`, `gpt-6.3-astra High`) and user sign-off, upgraded Paper 1 to the **V14 7-section theory-before-experiments predictive framework** (*Order-Preserving Candidate Selection under Verification Budgets: Prefix-Survival, Representation Limits, and Operating Regimes*):
- **Core theoretical & narrative upgrades**:
  - Shifted central question to *"When does cumulative prefix-aware ranking improve budgeted retrieval, and how reliably can development-time diagnostics anticipate its advantages and failure modes?"* with progressive contributions **Diagnosis → Construction → Prediction**.
  - Added **Theorem 3 (Monotone Primary-Order Displacement under Logit Shifts)** with complete 6-line elementary calculus proof in `§4.3` (zero independence assumptions; strict single-crossing promotes earlier primary ranks; every top-$L$ primary order statistic non-increasing; $\alpha\to-\infty$ semantic limit, $\alpha\to+\infty$ primary limit), paired with exact Jensen saturation scaling, two-sided Poisson tail bounds $\min(\lambda^K/K!, e^{-D(K\|\lambda)})$ & $e^{-D(K-1\|\lambda)}$, empirical variance-buffering note, and exact CC normalization invariance qualifications (`Raw/MinMax/ZScore` invariant; `TMM` not shift-invariant).
  - Cleanly separated the calibration-only **Policy Rule** ($\min_n E_{\log}(n) \le 0.85$, matching SHA-256 frozen protocol) from Proposition 1's empirical **crowd-out opportunity gradient** ($|P_q|/L$).
- **Empirical upgrades (4 clean high-signal domains, `AUROC = 0.79–0.93`)**:
  - **Prospective score-blind `STaRK-Amazon`** (`133 val -> 181 blind test`, SHA-256 sealed prior to neural test scoring): confirmed H1 (`Raw-CC: -4.25/-6.13 pp`), H2a (`ZS-Raw: +2.82/+5.41 pp`), H2c (`Hard Gate +119.2/+111.0` depth), secondary RRF-60 (`+12.6/+15.2 pp`), explicitly adjudicated H2b (`rank -1.44 pp [-2.82,-0.06]` failed; `price -0.72 pp` inconclusive under low crowd-out $|P_q|/L=0.43$) and H3 (`Macro-6 0.677` vs CC `0.676`, `WorstGap -3.2 pp`; `Macro-5 0.658`), plus post-hoc within-dataset `(3,9)` mechanism check (`price +4.05 pp [+0.37,+7.73]`, DiD `+4.77 pp [+1.09,+8.45]`) and `GBDT-5 [ZScore]` rebounding to `0.662` (#1) / `0.652` (tied #1 with S14).
  - **NIST human-assessed `TREC Fair Ranking 2021`** (`n=49`, strict nested $5\times 4$ inner cross-fitting, zero label leakage): `Prefix-Poisson (Raw)` beats budget-matched 164-pt `Tuned CC` on all four tight-budget contrasts (`work_needed`: `+9.4 pp [+4.7,+13.9]` @15, `+4.1 pp [+0.2,+8.0]` @20; `high_quality`: `+5.9 pp` @15, `+3.3 pp` @20) while avoiding `Hard Gate`'s `3.4–6.0×` tail depth inflation. (`TREC Fair Ranking 2022` cleanly halted at `2022/train` Go/No-Go gate due to `AUROC=0.653` talk-page WikiProject label inversion; `2022/eval` remained 0 bytes untouched.)
  - **True subsample-refit stability & blind regret** (`n=20, 30`, 100 refit draws across 5 paired splits, zero circularity): $E_{\log}$ achieves `96.8%/99.0%` self-consistency vs `CV-Argmax 64.4%/70.8%` and cuts realized blind-test regret by `48%–53%` (`0.73/0.54 pp` vs `1.41/1.14 pp`).
  - Added new 3-panel vector `Figure 2` (`fig2_v14_calibration.pdf`), dedicated SIGIR 2027 `GenAI Usage Disclosure`, and full V14 addenda in both supplements.
- **All 4 deterministic release gates passed (`evidence-v14/`, pinned `acmart 2.22`, `0` LaTeX/BibTeX warnings, `0` Overfull, strictly `9.0` body pp. + `2` pp. refs = `11` pp.)**:
  - `manuscript/paper1_sigir.tex`: `3819ed7c72a6894448967311a18ca06acf587fe10a40c468f54ab52f3f5bab5b`
  - `manuscript/paper1_sigir.pdf` (11 pp., `698,044 B`): `a78889b166c31d93ff3dc5224759a42dee9a3d93456b21644a8d1e46220f5938`
  - `manuscript/theorem31_proof_note.pdf` (26 pp., `578,416 B`): `c2cd6da47c0e30e6dab34f4ff4b5a58e6f15255a5ef7fd49d46630e6293fa15d`
  - `manuscript/paper1_sigir_appendix.pdf` (23 pp., `695,973 B`): `a8875cf4a03c54354e652c601fddbf3d36a7fce2fc3ddc50e7477a0bed582835`
  - `paper1-source-v14.zip` (55 files, `334,308 B`): `edf0da6ff0ccc449682039fa88fdf524620dc94704a911eca819955da4807f8e`
  - `anonymous-supplement-v14.zip` (195 files, `13,505,790 B`): `b22d3b7e9598672c444f53b47b75ba5985b91fd870f3efde156544c525b6abfc`
  - `anonymous-artifacts-v14.zip` (68 files, `7,553,249 B = 7.55 MB < 10 MB`, 0 grade arrays, 0 PII): `e042e85af25e911b893c7149defc01f3ea8d1490fb83303a0f8afeab90cff8e2`
- **GitHub sync**: Pushed unpacked `anonymous-artifacts-v14.zip` as single anonymous orphan commit `ca4c7d2fda86743edceb753c58e2f1f657d3ca1e` (`Anonymous Authors <anonymous@example.org>`, `2026-12-24T00:00:00Z`) to `https://github.com/willyu1007/paper-order-preserving-fusion.git` `main` (pending 4open dashboard **Force update**), and synced updated V14 sources, PDFs, `evidence-v14/`, and `README.md` to `https://github.com/willyu1007/paper1-sigir2027-private.git`.
- **Same-day 3-agent SAC editorial, formatting & visual polish (`2026-12-24`, zero experimental/numerical changes)**: Following a read-only 3-way editorial audit (`neon-pc`, `carbon-pc`, `gpt-6.3-astra High`) and user approval of all 5 priority categories:
  1. Redesigned `Table 3` into a full-width 3-panel table with independent per-panel column headers (`Primary-only / Tuned CC / Pois (Raw)`, `Semantic-only / Tuned CC / Prefix-Poisson`, `GBDT-4 Ref. / Before / After / Δ / 95% CI / Mechanism`), bolding true row maxima in Panels A–B and removing `#1 of 24` leaderboard notes; simplified `Table 1` (`Regime I–III`, zero `SHA-256`/`H2b`) and reconciled `Table 2`'s 5-split headline table vs. 6-split WANDS rating-first sensitivity (`Regime-Selected Policy (Ours)`).
  2. Tightened the Abstract to ~210 plain words with zero cold-dropped symbols/jargon so `ACM Reference Format` fits intact in Page 1's left column and `1 Introduction` opens cleanly at top-right.
  3. Stripped internal audit/code plumbing (`JSON`, `Markdown`, `SHA-256`, `H1–H3`, `Stage-0`, `S7`, `S14`, `TREC-COVID Rule B`, `in code`, 8 repeated `164-grid` tags) and defensive self-undermining disclaimers (`L79/L166/L219/L242/L253/L266/L278/L323`), broke dense numeric paragraphs (`§5.2`, `§5.4`), and normalized `ZScore` → `z-score` in prose.
  4. Corrected two scope overstatements (`L255` separating Theorem 3 rank displacement from empirical recall degradation; `L355` CLEF width sweeps *illustrating the retrieval consequences* of Theorems 1–2) and aligned `§5.4` missed-target fractions (`0.061→0.619`, `0.274→0.572`) 1-to-1 with Figure 2a.
  5. Polished `Figure 2` (`build_v14_tables_and_fig2.py`: shaded empty `[0.65, 1.05]` gray threshold corridor, resolved Panel (c) label/inset spacing, updated `Toward semantic/primary` & `Near-calib.` labels, shortened captions), added plain-English anchors in `§4.1–4.2`, added explicit `F_K` indexing note at Eq. (4), fixed Eq. (5)/(8) single-line alignment, and added the `§6` embedding-capacity IR bridge.
  - All 4 release gates re-passed (`SHA256SUMS` 7/7 OK, `DELIVERABLES.sha256` 6/6 OK, `check_source.sh` 3/3 PDF `cmp -s` byte match, `verify_local.py` full+lite PASS including strict zero `JSON/Markdown/Stage-0/V14/V15` main-PDF check; `11` pp., strictly `9.0` balanced body pp., `0` TeX/BibTeX warnings, `0` Overfull):
    - `manuscript/paper1_sigir.tex`: `10aa57170d4c633b770fb3773921aa3ca8e27b8b58c6aeea3c3e44ad0531a25a`
    - `manuscript/paper1_sigir.pdf` (11 pp., `694,886 B`): `66854c9d12a43ed5c8f209e020fd07cfcaa5b4d357cfab501bde32e63763cc3c`
    - `paper1-source-v14.zip` (55 files, `334,136 B`): `39cacdfcbae534c949c70d1911f16b0a356784e8a057c215fd59238b7c70d0cf`
    - `anonymous-supplement-v14.zip` (195 files, `13,506,103 B`): `eda01b7f7d937652ab6e56f710521f92a6d5850b894acd69dc0d64ed4c789e37`
    - `anonymous-artifacts-v14.zip` (68 files, `7,553,455 B = 7.55 MB < 10 MB`): `11e2ea55a00558a8b2e2f0ea0a01b7ff4cd4e94d03bcd3895da612a563c11f13`
    - Anonymous mirror remote `main` updated to single orphan commit `a699c705729db74420aa4b9b82460469590e971c` (`Anonymous Authors <anonymous@example.org>`, `2026-12-24T00:00:00Z`), and synced `paper1-sigir2027-private` + `~/Desktop/html-communication/paper1-submission/index.html`.
- **Fresh independent `gpt-6.3-astra High` post-polish verification & final 3-fix seal (`2026-12-24`)**: Verified `0` P0 blockers and explicit PASS across Abstract, engineering hygiene, Figures 1–2, Tables 1–2, Theorem 3/CLEF scope, and 11-page visual layout; resolved the 3 remaining localized P1 wording catches (`P1-1` Table 3 caption aligning bold legend to highlighted deltas/Panel-C gains; `P1-2` `§4.3` correcting `"heavier upper tail"` to lower-tail probability mass below cutoff $K-1$ under overestimation $\mu_d>K-1$; `P1-3` `§5.3` dropping `"parameter-free"` from the full `Regime-Selected Policy`). Recompiled and re-passed all 4 official release gates (`SHA256SUMS` 7/7 OK, `DELIVERABLES.sha256` 6/6 OK, `check_source.sh` 3/3 byte match, `verify_local.py` PASS; `anonymous-artifacts-v14.zip` `11e2ea55...`, `anonymous-supplement-v14.zip` `eda01b7f...`, both supplements, and anonymous mirror `a699c70` remained 100% byte-identical):
  - `manuscript/paper1_sigir.tex`: `dd7207a733996b5808f01c2210e9292ae5840b12bf7f980b9a45244048621415`
  - `manuscript/paper1_sigir.pdf` (11 pp., `695,402 B`): `9bad1c897018f14f075a0bb0d4a2446fe66a74001afdbe50b0b1b0acc78da273`
  - `paper1-source-v14.zip` (55 files, `334,163 B`): `63c55cccbb656e98b6950e7ca92cd034e0e49a1530b476f2ea2699dcd38d666c`
- **Same-day epistemic calibration, `0-CU` competitive baselines & `§5` prose compression (`2026-12-24`)**: Following a 3-agent alignment debate (`neon-pc`, `carbon-pc`, `gpt-6.3-astra High`) addressing all 5 strategic reviewer questions:
  1. Rewrote Abstract to a calm, human-authored ~178-word 3-paragraph version with general opening (clinical trials & cheapest products), zero AI transition tics, explicit single-vector bound, and calibrated STaRK boundary.
  2. Separated exact theoretical mechanisms (`§§2–4.3`), cross-domain empirical regularities (`§5`), and the operational routing policy (`§4.4`), renaming `§4.4` (`A Development-Time Calibration Diagnostic`) and `§5.2` (`Development-Time Diagnosis and Prospective Tests`), candidly reporting STaRK H2b/H3 non-support, and correcting `§5.4` fixed-input CC (`0.620 -> 0.618`).
  3. Added $K=10$ physical scale explanation for $\tau=0.85$ ($e^{0.85}\approx 2.34\times$, $F_{10}(21.1)=0.27\%$, $1-F_{10}(4.27)=1.24\%$, 50-seed crossover `[0.685, 0.964]`) + honest non-universal $(K,L,\rho_q)$ & full-pool-proxy scope + prefix-level calibration Future Work.
  4. Executed deterministic `0-CU` `run_v14_competitive_baselines.py` (`v14_competitive_baselines_report.json`): strict nested `5×4` Fair 2021 `Rank-Power / GBDT-4 / GBDT-5` (Table `S37`: `Pois` beats `GBDT-5` `+2.24` to `+4.69 pp`, `GBDT-5 - GBDT-4 = +3.27 pp` on `WN@15`, `Pois` beats `Rank-Power` `+2.04 pp` & `9.9` shallower on `WN@15`); `100`-draw `seed=202701` small-sample refits at `n=20, 30` across all 6 blind splits (new Table `S40`: `GBDT-5` drops `1.2–2.5 pp`, `Rank-Power` `+11.2–13.3` deeper $\bar{L}$); and full-dev retrospective matched-adaptation routing (`Matched GBDT-5` `0.672 / 0.689` at equal depth). Compressed redundant `§5` table echoes ~15% to spotlight mechanisms and reversals (`~8.7` body pp., `0` warnings, `0` Overfull).
  - All 4 release gates re-passed (`SHA256SUMS` 7/7, `DELIVERABLES.sha256` 6/6, `check_source.sh` 3/3 byte match `11/26/24 pp.`, `verify_local.py` PASS):
    - `manuscript/paper1_sigir.tex`: `f755171436bdd78428c34f359d22fb1236333754b6c4599f9540659230340d0e`
    - `manuscript/paper1_sigir.pdf` (11 pp., `692,442 B`): `74913ce39cc0e46fec209cf813c17bf3cfb410e183eb55d3c4a455e4e545391a`
- **Same-day precision, tie-breaking, Theorem 3 scope & exploratory-diagnostic seal (`2026-12-24`)**: Following a 3-agent read-only audit (`neon-pc`, `carbon-pc`, `gpt-6.3-astra High`) and user directive to state existing contributions accurately without scope expansion:
  1. **Exact integer-hit tie-breaking & zero double-rounding**: Replaced IEEE-754 float-equality tie-breaking in exploratory V14 scripts (`run_ch4_theory_evidence.py`, `run_controlled_cal_perturbation.py`, `run_v14_competitive_baselines.py`) with exact integer target-hit sums + depth sums and single-pass `ROUND_HALF_UP` table formatting (`build_v14_tables_and_fig2.py`, `export_v14_supp_rows.py`), resolving `CT21 Strict` fixed CC (`0.618 vs 0.620 -> 0.620`), `Fair21 WN@20` (`+3.7 pp [-0.2,+7.6]`, 3/4 tight-budget CIs excluding zero), `STaRK Price (3,9)` (`+3.3 pp [0.0,+6.6]`, fixed-`K` DiD `+3.7 pp [-0.6,+8.1]`), `Table 2` `Rank-Power Price 0.642->0.643`, and all 1-ULP `S36–S40` slips (preserving frozen single-pass V11/STaRK-(10,30) tables untouched with explicit `CT22 Dense` sensitivity disclosure in Appendix `§18`).
  2. **Table 2 & prose contradictions eliminated**: Corrected `§5.3` `"shallowest Macro-5 depth"` (`Weighted RRF 123.3 < Policy 125.6`, Policy is 2nd shallowest overall and shallowest among `Macro-5 >= 0.65`), `11 underlying non-LTR` wording, `§2.3` `383.5x -> 383.2x`, `§5.1` `80x -> 81x` & Fair21 5-fold OOF protocol, `§5.4` `Fair21 Primary-only 0.674 -> 0.673` & accurate `Fig 2b` underestimation asymmetry (`STaRK Price +0.5 pp`), `Table S39` WANDS-excluded sensitivity (`0.55/0.52 vs 0.87/0.65 pp`), and `§5.5` `K in {5,20}` `R@15/R@60` specification.
  3. **Canonical STaRK preregistration & `§4.4` de-bloating + impossibility remark**: Restored verbatim frozen `"match or exceed Tuned CC"` across Abstract, `§1`, `§5.2`, `§7`, and `Table S36` (explicitly reporting H2 partial support & H3 non-support on Macro-5, plus co-frozen `E_log <= 0.85` / `R_{90/10} <= 10x` full-dev agreement vs. subsampling divergence). Replaced over-argued `§4.4` $\tau=0.85$ rationalizations (`21.1/4.27` plug-ins, log-normal `8.8x`, forward `[0.685,0.964]`) with a concise empirical scope paragraph plus a verified 4-line exact impossibility counterexample showing $E_{\log}=0$ and $\mathrm{AUROC}=1$ still admit opposite Prefix-Poisson `R@1` outcomes (`p=(0.52,0.99,0.49)` vs `p'=(0.75,0.85,0.40)`).
  4. **Theorem 3 / Exact PB scope tightening & exploratory framing**: Deleted GBDT-5 `"inherit Theorem 3"` overreach in `§5.4`, cleanly separated Theorem 3's exact monotone primary-rank displacement (`255.4 -> 15.5`) from empirical recall-loss accounting, tightened Exact PB qualification conditioning (`§3.2`), and reframed the 3-regime selector explicitly as an exploratory development-time safeguard (`Exploratory Regime-Selected Policy` in Table 2) subordinate to the core theoretical, algorithmic, and controlled-intervention contributions.
  - All 4 official V14 release gates passed (`SHA256SUMS` 7/7 OK, `DELIVERABLES.sha256` 6/6 OK, `check_source.sh` 3/3 byte-for-byte PDF match `11/26/24 pp.`, `verify_local.py` PASS; `0` TeX/BibTeX warnings, `0` Overfull):
    - `manuscript/paper1_sigir.tex`: `bedbea52ddf5536c78fe78fa99f103d9c947100253a825a4269eb01586baa821`
    - `manuscript/paper1_sigir.pdf` (11 pp., `695,431 B`): `66a609fa62dd78523c4cc4a35884f33467fb8fcb2b9fa0d7210f85db4f65bf71`
    - `manuscript/paper1_sigir_appendix.tex`: `a1ac25caf3950231192fe132a5b51a13b26fda530f011624d06ff3021ed8fa27`
    - `manuscript/paper1_sigir_appendix.pdf` (24 pp., `714,860 B`): `384e22ec9d14eab438bea70c0ef0c548f0881430fdbc3e273ae78087dc9b8afe`
    - `manuscript/theorem31_proof_note.pdf` (26 pp., `578,416 B`, unchanged): `c2cd6da47c0e30e6dab34f4ff4b5a58e6f15255a5ef7fd49d46630e6293fa15d`
    - `paper1-source-v14.zip` (56 files, `336,190 B`): `f40228590aef9bd2c62ae74b3e514c465aca07a11bd8b6232efc1eb217f3b218`
    - `anonymous-supplement-v14.zip` (197 files, `13,528,783 B`): `980139b7be05ade02d3f1eca26580a25676bfd86981f8436984b09dfe6673e9b`
    - `anonymous-artifacts-v14.zip` (69 files, `7,575,187 B = 7.58 MB < 10 MB`): `248fb74b1cf6b54f6bf5804793373798b65aa7cc40d6cce61ad19139855facda`
    - Anonymous mirror `paper-order-preserving-fusion` pushed to clean single orphan commit `4f012f79b6eaf4ea47f0416f2e055736a1588d7f` (`Anonymous Authors <anonymous@example.org>`, UTC `+0000`, 69 files).
    - `manuscript/paper1_sigir.pdf` (11 pp., `692,442 B`): `74913ce39cc0e46fec209cf813c17bf3cfb410e183eb55d3c4a455e4e545391a`
    - `manuscript/paper1_sigir_appendix.tex`: `f43456b719b7dac3ddab735fac84ec9e4f737c6a6a11c3d6bbb14360f755af9b`
    - `manuscript/paper1_sigir_appendix.pdf` (24 pp., `714,979 B`): `cb1971eede4640ff46a339c5bf57cc533e38854e0dbf4001ae7e0adebadb8cf0`
    - `paper1-source-v14.zip` (56 files, `335,019 B`): `c434260e8e9c70e162c40186016f924f7859d0dc2406c7778ae09a4f35b924c3`
    - `anonymous-supplement-v14.zip` (197 files, `13,527,117 B`): `c278254a659697109dfdce6ea378bcd1f5661535a6def32c240a25215662f38d`
    - `anonymous-artifacts-v14.zip` (69 files, `7,573,606 B = 7.57 MB < 10 MB`): `2d76814018633db7aac32ee837a009585d6150694d0e5a9a803e04e21c8b9212`
    - Anonymous mirror `paper-order-preserving-fusion` `main` updated to single orphan commit `af5241420fb96437b42ffc4bad709cf855789002`.
