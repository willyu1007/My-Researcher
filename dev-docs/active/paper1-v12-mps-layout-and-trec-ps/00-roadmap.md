# Roadmap

## Scope and constraints

### In scope
- Preserve frozen `V11` (`T-162`) byte-for-byte via `archive/paper1-before-v12-20261218.zip` and keep three recoverable submission states throughout execution: `V11` (untouched archive), `V11-polished` (Direction 1 layout/narrative upgrade only, default safe baseline), and `V12` (Direction 1 + Direction 2 verified extension).
- **Direction 1 (manuscript restructuring & visual polish, `<= 9` non-reference pages)**:
  - Restructure P1–P3 with zero `gamma_2` communication-complexity barrier: P1 Abstract + `§1` Intro + single-column `Fig 1` (6-item concrete example `K=2, L=3`, survival curve, `Verify -> Re-sort by c`); P2 `§2` Problem Model (`Prop 1` crowd-out identity + `Cor 1.1` RRF witness); P3 `§3` Constructive Stage-1.5 Ranking (`Prefix-Survival` + `MPS` + negative-covariance & `<= K` mass-conservation proposition + 8–10 line log-space `Algorithm 1` + `L_min` tail-sum bridge).
  - Unify `Theorem 1` and `Theorem 2` in `§4` (*Representational Lower Bounds under Over-Fetching*, P4–P5 top) with a tightened **100% self-contained** 4-step proof (retaining every verifiable certificate inequality and proof step while moving discovery prose and `j >= 7` expansion details to `theorem31_proof_note.pdf`), shrinking original `Fig 1` to single-column quartic `Fig 2` (moving the 66-LP convergence panel to the math supplement).
  - Fix the `paper1_sigir.tex:297` `Figure 2` float drift (move declaration earlier before the P8 overflow) and anchor `Fig 3` near `§6.2` showing WANDS `V11 vs MPS` calibration stratification (and/or `Plug-in` vs `E[p]E[F]` vs `Joint MPS` mass conservation; moving `S20` temperature curve to the empirical supplement while keeping headline numbers in prose).
  - Distinguish explicitly in prose between full-dev in-sample `WANDS-dev` mass-ratio `P10–P90` (`0.17x–3.37x`) and strict 5-fold OOF (`0.15x–3.46x`).
- **Direction 2 (`MPS` extension & fresh prospective benchmark, isolated in `paper1/v12-experiments/`)**:
  - Formalize and validate Mundlak row-shifted Marginalized Prefix-Survival (`MPS`): `p_{qi}(b) = sigma(a (z_{qi} - zbar_q) + b)` with shared query random intercept `B_q | X_q ~ N(beta_0 + beta_1 zbar_q [+ beta_2 log M_q], tau^2)` and joint Gauss–Hermite integration `pi_{qi} = E_{B_q}[p_{qi}(B_q) F_{K-1}(c_i | B_q)]` (both `Exact PB` primary and `Prefix-Poisson` closed-form approximation), plus the 4 mechanism ablations (`plug-in`, `marginal-then-PB`, `E[p]E[F]`, `E[pF]`), `Survival Brier`, and the `Oracle b_q` diagnostic upper bound.
  - Enforce strict evidence layering: `V11` `CT22` / `WANDS-test` stay `pre-registered confirmatory` (untouched); `V12` on `CT22` / `WANDS-test` are reported strictly as `post-diagnostic locked-rule retrospective extensions` (zero `R@30` grid tuning on `MPS`); a fresh untouched `Type A3` benchmark (`TREC Product Search 2023+2024 + ESCI-S` primary, fallback `STaRK-Amazon -> MSLR-WEB10K -> V12-lite`) provides `prospective held-out evaluation`.

### Out of scope
- Any modification to `My-Researcher` application source code (`apps/`, `packages/`, `prisma/`, `.ai/llm/`) or pre-existing foreign changes under `workloads/paper1-clef-tar-order-preservation/code-v3/*`.
- Any mutation of sealed `paper1/v11-experiments/`, `paper1/evidence-v11/`, `paper1/manuscript/` (until Phase 3 promotion), `paper1/anonymous-supplement/` (until Phase 3 promotion), `paper1/*-v11*.zip`, `paper1/pilot-trec-ct/`, `paper1/paper2/`, or `paper1/archive/paper1-before-v11-20261217.zip`.
- Running `v11-experiments/verify_phase2_audit_sidecar.py` in-place (overwrites `created_utc` in sealed sidecar).
- Accessing, tuning on, or scoring `wands_test_scores.npz` or `trec_ct_2022_scores.npz` during Phase 1.
- Standalone `Negative Binomial / Gamma-Poisson` (`EB-NB`), query-only `z-score`, adaptive `two-wave` / micro-probing (excluded from main text; preserves one-shot contract and avoids Fagin-threshold apples-to-oranges comparison), or adding a cross-encoder / second encoder as the primary Stage-1.5 method.
- Pushing to `origin/main` or the external `anonymous.4open.science` GitHub repository without explicit separate user authorization.

### Constraints and dependencies
- **SIGIR 2027 deadlines & CFP**: `<= 9` non-reference body pages (`acmart v2.22`, target `8.80–8.85` pages); unlimited references; reviewers are not obliged to read external supplements (`T-161` `proof_self_containedness`); Abstract deadline `2027-01-14 AoE` (locks full author list and OpenReview profiles); Full Paper deadline `2027-01-21 AoE`.
- **Hard exploration freeze**: Stop exploring new models after `2027-01-05`; fall back to `V11-polished` if `V12` fails Gate C or layout checks.
- **Public archive budget & license hygiene**: `anonymous-artifacts-v12.zip < 10 MB` (`V11` is `7.41 MB`, leaving `2.59 MB` headroom); score-only derived `.npz` only (zero raw NIST/CLEF human grades, zero product/trial text, zero `NCT########`, zero timezone/identity leaks); do not export large GBDT tree files for the new `Type A3` benchmark if it risks crossing `10 MB`.
- **Cross-paper `G1` isolation (`T-160`)**: Keep `pilot-trec-ct/` and `paper2/` 100% read-only; no `TREC-CT 2022` `A21` / topical `top-50` / clause / trial-text outputs.
- **Python hygiene**: Always invoke Python with `python3 -B` so no `__pycache__`/`.pyc` leaks into release directories.
- **Colab GPU hygiene (`colab-gpu-experiment`)**: Phase 1 is `0`-CU (CPU only). Any Phase 2 GPU encoding must stop the Colab VM immediately and verify `0.00/hr`.

## Decision alignment

| Decision question | Options / tradeoffs | Current direction | Status | Owner / required confirmation | Closure evidence | Consequences |
|---|---|---|---|---|---|---|
| Execute both Direction 1 and Direction 2 for `V12` | A: Keep `V11`; B: Direction 1 only; C: Both Direction 1 (unconditional) + Direction 2 (conditional with `V11-polished` fallback) | **Option C**: Both directions, three-state fallback (`V11` / `V11-polished` / `V12`) | decided | Researcher | User instruction `2026-12-18` (`1. 授权并启动phase 1`) | Opens `T-163` with isolated Phase 1 execution |
| Direction 1 layout & `Theorem 2` proof treatment | A: Keep `§2->§3->§4` on P2–P5; B: Sketch-only `Theorem 2`; C: Move `Prefix-Survival + MPS` to `§3` (P3), unify `Theorem 1 + 2` in `§4` (P4–P5) with tightened 100% self-contained proof | **Option C**: Method-first P1–P3 (zero `gamma_2` barrier) + tightened self-contained `§4` | decided | Researcher + 3-agent consensus | Unanimous swarm/Astra consensus `#49–#52` + user authorization `2026-12-18` | Satisfies `T-161` `proof_self_containedness` while putting method on P3 |
| Direction 2 model family | A: `EB-NB` / `NegBin`; B: Query `z-score`; C: Two-wave micro-probing; D: Mundlak row-shifted `MPS` (shared logit random intercept + joint Gauss–Hermite integration) | **Option D**: `MPS` only (`A/B/C` explicitly rejected) | decided | Researcher + 3-agent consensus | Dev-only probes (`#46–#50`, `astra_v12_discuss.md`) + user authorization `2026-12-18` | Unifies with `Theorem 1` row shift and proves `Cov_B <= 0` & `<= K` mass conservation |
| Single locked primary `MPS` specification & estimator | `MPS-4` vs `MPS-5` vs `MPS-5s` (`log M_q`-only shrinkage, never penalizing `zbar_q`); two-stage FE vs true marginal `GLMM MLE` | **`GLMM-MPS-5s-EB (pair, Exact PB, J=128)`** locked as unique primary (`Prefix-Poisson` approximation; `GLMM-MPS-4` mandatory secondary) | decided | Researcher + 3-agent consensus | `dev_mps_report.json` (`9/9` strict Gate A), Astra audit `PASS`, user authorization `2026-12-18` | Prevents `CT21 G=2` `log M_q` overfitting (`-0.55 pp` 20-seed) while achieving `WANDS-dev +8.25 pp` (`20/20` partition wins) |
| Fresh `Type A3` qualification & primary protocol (`P1-1`, `P1-2`) | `grade == 3` (`n=71`) vs `grade >= 2` (`n=157`); `S1` vs `S2` vs `S3` | **`P1-1`**: `|Grade >= 2| >= 10` (`n=157`, `grade == 3` `n=71` mandatory sensitivity). **`P1-2`**: **`Option S2`** primary (`WANDS-dev 119 -> TREC-PS 2023+2024 157`, 3-origin-group stratified 20k bootstrap `PCG64(20261218)`), `S1` stratified 5-fold principal secondary, exhaustive 4-row Gate C (`>= 2.0 pp` `CT22` guard) | decided | Researcher | Explicit user approval `2026-12-18` (`2项都批准,然后授权进入 phase 2`) + `protocol-v12.md` `v12.0-final` (`8cf18bc8...`, revised pre-encoding to `b133ecb3...` for sanitizer r2 patch only) | Eliminates post-score benchmark/split discretion and restores clean `n=157` zero-label-touch blind test |
| Project Hub Feature placement | Map to existing product Feature vs keep on `F-000` matching `T-155` and `T-162` | Keep on `F-000` | proposed | Researcher | Matches `T-162` convention; confirm or remap if desired | Clean tracking of external Paper 1 artifacts |

### Assumptions

| Assumption | Risk if wrong | Validation |
|---|---|---|
| `MPS-4` / `MPS-5s` (or true marginal `GLMM MLE`) preserves Gate A across 20 seeds on `wands_dev` and `ct21` | `MPS` gain could be seed-specific or regress `CT21 G=2` | Phase 1 Track A: `dev_mps_eval.py` (20 seeds + exact `V11 outer_5folds`, dev-only) |
| `TREC Product Search 2023+2024 + ESCI-S` has usable licensing, `>= 90%` `ratings` coverage, aligned labels, and `>= 100` qualifying queries | Would fail Gate B and require fallback to `STaRK-Amazon` / `MSLR-WEB10K` / `V12-lite` | Phase 1 Track B: mechanical Stage-0 inspection (zero model scoring) |
| Tightened `Theorem 1 + 2` + `MPS` + `Fig 1` + `Algorithm 1` + `V12` table fit in `8.80–8.85` body pages on TeX Live 2024 | Page-10 spillover under `acmart v2.22` | Phase 1 Track C: `manuscript-v12/` compile check |

## Task relationships

| Task | Relationship from this task | Owned boundary / exchanged contract | Coordination condition |
|---|---|---|---|
| T-162 | derived-from | `T-162` (`done`) owns the frozen `V11` submission package (`manuscript/`, `v11-experiments/`, `evidence-v11/`, `*-v11.zip`); `T-163` builds `V12` in isolated directories with `V11` preserved byte-for-byte | Never mutate `v11-experiments/` or `evidence-v11/`; archive `V11` before any Phase 3 promotion |
| T-161 | depends-on | Five structured scientific review obligations (`proxy_validity`, `baseline_adequacy`, `venue_alignment`, `proof_self_containedness`, `prior_art_coverage`) and PDF-bound readiness hygiene | `T-163` Phase 3 final audit must close all five obligations (especially `proof_self_containedness` for tightened `Theorem 2`) |
| T-160 | sibling | `T-160` owns Paper 2 (`P516` Anchor A) on `TREC-CT` Stage-2 clause-anchored verification | Preserve `G1` isolation: `pilot-trec-ct/` and `paper2/` 100% read-only; no `TREC-CT 2022` `A21` / topical `top-50` / trial-text outputs |

## Implementation plan

### Phase 1 — `V11` Backup, 20-Seed Dev `MPS` Verification, `TREC-PS` Mechanical Stage-0, and 9-Page TeX Skeleton (`12/18–12/23`)
- Outcome: Verified `V11` backup archive, formal dev-only 20-seed `MPS` report locking a single primary specification (Gate A), pure mechanical `TREC-PS + ESCI-S` Stage-0 & license report selecting the deterministic split/fallback branch (Gate B), compiled `8.80–8.85`-page isolated `manuscript-v12/` skeleton, draft `protocol-v12.md`, and `gpt-6.3-astra` Phase 1 Gate audit ready for user Phase 2 authorization.
- Approach: Execute three strictly disjoint read/write tracks in parallel (`neon-pc` owns `v12-experiments/` MPS dev verification; `carbon-pc` owns `manuscript-v12/` skeleton + preliminary figures; coordinator owns `T-163` bundle, backup zip, and `v12-experiments/stage0_trec_ps/`), followed by a single `gpt-6.3-astra` Gate review.
- Planned changes:
  1. Create `archive/paper1-before-v12-20261218.zip` (`manuscript/` + `anonymous-supplement/`), verify integrity (`unzip -tq`) and record SHA-256; copy `manuscript/` to isolated `manuscript-v12/`; create `v12-experiments/stage0_trec_ps/`.
  2. Track A (`neon-pc`, dev-only `0`-CU): Implement `v12-experiments/mps_methods.py` and `v12-experiments/dev_mps_eval.py` (with unit tests `test_mps.py`), evaluating `V11` reproduction, strict outer-fold `Tuned CC`, `MPS-4`, `MPS-5`, `MPS-5s`, and true marginal `GLMM MLE` (both `Exact PB` and `Prefix-Poisson`), 4 mechanism ablations (`plug-in`, `marginal-then-PB`, `E[p]E[F]`, `E[pF]`), `Survival Brier`, `J ∈ {32, 64, 128, 256}` convergence, CPU latency (`M = 500, 5000`), and `WANDS-dev` OOF vs in-sample dispersion across 20 deterministic seeds + exact `V11 outer_5folds`. Output `v12-experiments/dev_mps_report.json`.
  3. Track B (coordinator, zero model scoring): Download/inspect `TREC Product Search 2023+2024` qrels/topics/corpus metadata and `ESCI-S` metadata + upstream `LICENSE` files into `v12-experiments/stage0_trec_ps/`; run mechanical Stage-0 (`n_qual`, `ratings` coverage, deduplication, 2023/2024 label consistency, leakage-field audit, projected `.npz` size) and write `stage0_report.json` (fallback to `STaRK-Amazon` check if needed).
  4. Track C (`carbon-pc`, isolated `manuscript-v12/`): Draft preliminary `Fig 1` (6-item concrete example), single-column `Fig 2` (quartic), `Algorithm 1` (8–10 lines), reordered `§1–§8` with `Theorem 1 + 2` unified & tightened 100% self-contained proof in `§4`, and anchored `Fig 3` without P9 float drift; compile on TeX Live 2024 and verify `8.80–8.85` body pages, `0` warnings, `0` Overfull boxes.
  5. Synthesize `v12-experiments/protocol-v12.md`, run `gpt-6.3-astra` Phase 1 Gate audit, and report Gate A/B/C status to the user.
- Affected boundaries / entry points: `dev-docs/active/paper1-v12-mps-layout-and-trec-ps/`, `.ai/project/`, `~/Desktop/phd-compositional-evidence/paper1/{archive/paper1-before-v12-20261218.zip,v12-experiments/,manuscript-v12/}`.
- Dependencies: User Phase 1 authorization (`2026-12-18`); `T-162` frozen `V11` artifacts.
- Exit criteria: Backup zip verified; `test_mps.py` passes; `dev_mps_report.json` produced with zero test-set access; `stage0_report.json` produced with zero performance peeking; `manuscript-v12/paper1_sigir.pdf` compiles in `<= 8.90` body pages (`8.80–8.85` target) with `0` warnings / `0` Overfull; `protocol-v12.md` drafted and audited by `gpt-6.3-astra`.
- Verification: `v12-phase1-backup-and-isolation`, `v12-phase1-dev-mps-gate-a`, `v12-phase1-trec-ps-stage0-gate-b`, `v12-phase1-tex-skeleton-compile`, `v12-phase1-astra-gate-audit`.
- Recovery: Purely additive (`v12-experiments/`, `manuscript-v12/`, backup zip); `V11` `manuscript/`, `v11-experiments/`, `evidence-v11/`, `pilot-trec-ct/`, and `paper2/` remain untouched.

### Phase 2 — Pre-Locked `V12` Prospective & Retrospective Experiments (`12/18`, **CLOSED — Gate C Order 1 → `V11-polished fallback`**)
- Outcome: Round-2 Astra delta confirmed `0` remaining P1 blockers (`5` regex edge cases fixed in pre-encoding sanitizer patch r2, `protocol-v12.md` `8cf18bc8... -> b133ecb3...`); SHA-256 sealed `trec_ps_frozen_input.tar.gz` (`b2fcf948...`) and `pre_unblind_manifest_v12.json` (`ea44ad0b...`, UTC `01:58:46Z`) prior to encoding; Colab homogeneous `NVIDIA L4` 8-shard encoded `v12_gpu_scores.tar.gz` (`ebe57ee7...`, `777,458 B`, `68,379` docs + `205` queries, `3/68,379` truncated at `8192`, `p1-v12-trecps` verified stopped); single-shot `evaluate_v12_all.py --mode run-once` (`138.92s`, `v12_eval_report.json` `07e20f03...`) passed `12/12` `V11` retro anchors and triggered **Gate C Order 1 → `V11-polished fallback`** (`S2` `EB − PB = +1.97 pp`, 95% CI `[-1.21, +5.22]`; `EB − CC = -4.84 pp`; clinical guards passed `+1.60 / +7.00 pp`). Heterogeneous audit (`gpt-6.3-astra` `xhigh`, `neon-pc`, `carbon-pc`) confirmed zero scoring/fitting/leakage bugs and recorded `DEV-1` (canary `0.002753` `pass_bf16_5e3` vs `< 1e-3` written target) and `DEV-2` (float bootstrap tie p-value sensitivity; CIs/Holm/Gate C unchanged) in `verification.md`.
- Approach: Reuse `V11`'s `Qwen3Encoder` (`Qwen/Qwen3-Embedding-4B@5cf2132abc99cad020ac570b19d031efec650f2b`, subclassed to log `>8192`-token docs instead of aborting) and exact `WANDS_QUERY_INSTRUCT` on `trec_ps_clean_serialized.jsonl.gz` (`7953a9e5...`); 8 deterministic contiguous length-balanced shards with proactive 2-shard/session rotation and bit-identical `q_emb.npz` (`51bb841e...`) after a `~52 min` single-session L4 drop; strictly isolate `p1-v12-trecps` from sibling `p2-*` sessions; run all metrics/bootstraps locally on CPU; verify `V11` `26/26` digests unchanged and audit with `gpt-6.3-astra` + `neon-pc` + `carbon-pc`.
- Planned changes:
  1. Complete `gpt-6.3-astra` scoped Round-2 delta check on `P0-1` sanitizer + `eb_j128_vs_256.json` + `protocol-v12.md` (`8cf18bc8...`).
  2. Build `prepare_v12_trec_ps_bundle.py`, pack `trec_ps_frozen_input.tar.gz` (`68,379` docs, `205` queries, `wands_dev_canary_5pairs.json`, pre-encoding frozen `S1` 3-origin-group stratified outer/inner folds), and build/smoke-test `run_v12_remote_gpu.py` + `run_v12_colab.py`.
  3. Build and unit-test `evaluate_v12_all.py` + `test_v12_pipeline.py` (by `neon-pc`, tested solely on synthetic panels and `wands_dev` prior to manifest lock).
  4. Seal `pre_unblind_manifest_v12.json` (fitting all `WANDS-dev` and `CT21` `GLMM-MPS` & comparator models/hashes before scoring any `TREC-PS` test metric).
  5. Run `run_v12_colab.py --session p1-v12-trecps` (`A100`, fallback `L4,G4,H100`), verify canary `< 1e-3`, download `v12_gpu_scores.tar.gz`, confirm `[p1-v12-trecps]` absent from `colab sessions`.
  6. Execute `evaluate_v12_all.py` strictly once to generate `v12_eval_report.json` + `V12_PHASE2_SUMMARY.md`, evaluate ordered Gate C, and run Phase 2 audit with `gpt-6.3-astra`.
- Affected boundaries / entry points: `~/Desktop/phd-compositional-evidence/paper1/v12-experiments/{data/,gpu_out/,eval_out/,*.py,protocol-v12.md*,pre_unblind_manifest_v12.json*}` only; `v11-experiments/`, `evidence-v11/`, `manuscript/`, `pilot-trec-ct/`, `paper2/` remain strictly read-only.
- Dependencies: Phase 1 closed; user approval of `P1-1`, `P1-2`, and Phase 2 (`2026-12-18`).
- Exit criteria: Round-2 Astra delta `PASS` (`0` P1); `test_v12_pipeline.py` passes (`9/9`); `pre_unblind_manifest_v12.json` sealed before unblinding; canary `< 1e-3` *(written criterion — **not met**, see `DEV-1` in `verification.md`: observed `0.002753`, `pass_bf16_5e3` `< 5e-3`, preserved without retroactive rewrite)*; `p1-v12-trecps` verified stopped; `v12_eval_report.json` & Gate C audited by `gpt-6.3-astra` and `neon-pc`; `V11` `26/26` digests intact.
- Verification: `v12-phase2-astra-delta-p0`, `v12-phase2-bundle-and-tests`, `v12-phase2-colab-encoding-and-stop`, `v12-phase2-manifest-and-eval`, `v12-phase2-gate-c-audit`.
- Recovery: Unblinding `TREC-PS` cannot restore blindness; rollback promotes `V11-polished` (or restores `V11` verbatim) while honestly disclosing executed prospective runs.

### Phase 3 — Final 9-Page Manuscript, Reproducibility Suite & Heterogeneous Audit (`01/06–01/21`, provisional)
- Outcome: Promoted `manuscript/paper1_sigir.pdf` (`<= 8.90` body pages + references), updated `theorem31_proof_note.pdf` and `paper1_sigir_appendix.pdf`, deterministic `replay.py`, `paper1-source-v12.zip`, `anonymous-supplement-v12.zip`, `anonymous-artifacts-v12.zip` (`< 10 MB`, score-only, zero leaks), `evidence-v12/`, synced desktop trackers, and unanimous `FINAL VERIFICATION: PASS` from heterogeneous auditors in `<= 4` rounds ahead of `2027-01-14 AoE` (Abstract) and `2027-01-21 AoE` (Full Paper).
- Approach: Replan against Phase 2 Gate C outcome; complete full manuscript drafting by `2027-01-09`, double-blind audit & abstract freeze by `2027-01-12`, final candidate freeze by `2027-01-17`.
- Exit criteria: All `T-161` five obligations closed; clean-room offline verification exits `0`; zero identity/grade/timezone leaks; unanimous auditor `PASS`.
- Verification: `v12-phase3-release-and-final-audit` (provisional).
- Recovery: `archive/paper1-before-v12-20261218.zip` restores `V11` byte-for-byte; `V11-polished` remains archived separately before `V12` promotion.

## Kickoff gate

- Status: ready
- Authorized boundary: through phase 2
- [x] Decisions: All Phase 1 and Phase 2 user-owned choices — including `GLMM-MPS-5s-EB (pair, Exact PB, J=128)`, `P1-1` (`grade >= 2`, `n=157`, `grade == 3` `n=71` mandatory sensitivity), `P1-2` (`Option S2` primary + `S1` stratified 5-fold principal secondary + exhaustive 4-row Gate C with `>= 2.0 pp` `CT22` guard), and Phase 2 authorization — are decided (`2026-12-18`).
- [x] Design: Settled Phase 1 architecture, isolation boundaries, and `MPS` contracts are reflected in `02-architecture.md`.
- [x] Route: The 3-phase route connects the Goal to the completion contract; Phase 1 is concrete with disjoint parallel tracks, exit criteria, verification labels, and additive recovery; Phases 2–3 are marked `provisional`.
- [x] Verification: All Phase 1 verification checks and provisional Phase 2–3 placeholders are recorded in `verification.md`.

## Risks and recovery

| Risk | Detection | Mitigation | Recovery / rollback |
|---|---|---|---|
| `MPS` regresses `CT21 G=2` (`R@30` or `C@30`) across 20 seeds | Phase 1 Gate A (`CT21 G=2 ΔR@30 < -1.0 pp` or severe `C@30` collapse) | Compare `MPS-4`, `MPS-5s` (`log M_q`-only shrinkage), and true marginal `GLMM MLE` | Prefer `MPS-4`/`MPS-5s`; if all regress, stop Direction 2 and ship `V11-polished` |
| `TREC-PS 2023+2024 + ESCI-S` fails `N_qual >= 100`, `ratings >= 90%`, or license hygiene | Phase 1 Gate B mechanical Stage-0 | Check licenses & metadata before any encoding | Advance deterministically to `STaRK-Amazon -> MSLR-WEB10K -> V12-lite` |
| `anonymous-artifacts-v12.zip` exceeds `10 MB` (`2.59 MB` remaining headroom) | Projected `.npz` size in Stage-0 & Phase 3 build check | Store score-only float32 `.npz`; omit large GBDT tree dumps for `Type A3` | Compress/prune optional debug arrays or move non-essential trees to author-local supplement |
| Tightened `Theorem 2` proof drops a verifiable step (`proof_self_containedness`) | Phase 1/3 cold-read audit by `gpt-6.3-astra` & `neon-pc` | Preserve all 4 proof modules and exact certificate inequalities; only trim discovery prose & `j >= 7` expansion | Reclaim lines from intro/prose/figures rather than proof steps |
| Schedule slip approaching `2027-01-14 AoE` | Hard freeze date `2027-01-05` | Maintain `V11-polished` independently of Direction 2 | Freeze and submit `V11-polished` on schedule |

## Phase closeout

- Review: Heterogeneous `gpt-6.3-astra` (`xhigh`) audit of Phase 1 Gate A/B outputs, `manuscript-v12/` compiled PDF, and draft `protocol-v12.md`.
- Record update: Update `01-status.md`, `00-roadmap.md`, `02-architecture.md`, `verification.md`, and run `ctl-project-governance.mjs sync --task T-163 --apply && lint --task T-163`.
- Checkpoint: Commit explicit task-bundle and governance paths with `Task: T-163` trailer after Phase 1 exit verification (preserving foreign `workloads/` edits); do not push unless asked.
