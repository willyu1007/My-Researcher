# Roadmap

## Scope and constraints

### In scope
- Constructive closure of Paper 1's Representation Geometry Axis (Theorem 2: escaping $\gamma_2 \le 1$ via $\gamma_2 > 1$ saturating multi-vector / compositional representations).
- Dev/val diagnosis and prototyping anchored on sealed `BAAI/bge-m3` same-backbone outputs (`paper1/v13-aps/bge_m3_pilot/`) and CPU falsification suite (`track_b1_cpu_falsification_report.json`).
- Investigation of training-time width-bounded / saturating multi-vector objectives (e.g., upper-margin plateau loss replacing unbounded InfoNCE push) and negation/exclusion-safe hybrid scoring for long clinical texts (`CT21-dev`).

### Out of scope
- Any modification to locked Paper 1 (`SIGIR 2027`, `T-163`), legacy read-only `../paper2/` (`P516` Anchor A), or `pilot-trec-ct/`.
- Multi-wave adaptive verification controller design (owned by the sibling Paper 2 task; only end-to-end synergy evaluation crosses the boundary).
- Any peeking at, tuning on, or repeated evaluation on sealed `STaRK-test`, `STaRK-human`, `WANDS-test`, or `TREC-CT 2022`.

### Constraints and dependencies
- Same-backbone attribution rule: every architectural/aggregation claim must be isolated on an identical pretrained backbone (`Dense` vs `ColBERT Raw` vs `Saturated/Salience` vs `Trained Width-Bounded`) before cross-backbone comparisons (`Qwen3-4B`).
- Anti-selection-bias reporting rule: always report positive-gap coverage `frac(G90>0)`, absolute `Med_W90`/`Med_G90`, common-support paired `W/G90`, directional target-vs-intruder inversion rate (`DirInvRate`), and `N_I` vs `N_{P\T}` decomposition.
- Colab GPU discipline: follow `.agents/skills/colab-gpu-experiment/SKILL.md` (local `--smoke-test`, `try ... finally: colab stop`, `Active assignments: 0`).

## Decision alignment

| Decision question | Options / tradeoffs | Current direction | Status | Owner / required confirmation | Closure evidence | Consequences |
|---|---|---|---|---|---|---|
| Project hub Feature placement | Keep on `F-000` vs create a dedicated PhD Papers Feature | `F-000` pending researcher review | proposed | Researcher | Researcher reply on opening brief | Updates `.ai/project/registry.json` mapping only |
| Paper 3 core mechanism: Inference-only aggregation vs Width-Bounded Fine-Tuning / LoRA | Frozen `BGE-M3` `Sat-Salience-ColBERT` wins big on `STaRK-val` (`+9.55 pp`, beating 7x larger `Qwen3-4B`), but yields non-significant `WANDS` CC gain (`+1.2–1.8 pp`) and loses `-4.77 pp AUROC` on `CT21` clinical negation; training a width-bounded multi-vector head directly attacks InfoNCE's spread inflation and clinical negation | Diagnose whether a small LoRA / projection-head width-bounded loss (`margin + upper-tail plateau`) on `BGE-M3` or a stronger multi-vector backbone solves `WANDS` & `CT21` jointly | open | Researcher | Phase 1 error analysis + dev/val pilot | Determines whether Paper 3 is inference-only or representation-learning |
| Negation/exclusion handling for long queries (`CT21-dev`) | Learned query-adaptive gate (`Dense` safeguard + `Sat-Salience-ColBERT`) vs polarity-aware clause/exclusion encoding | Test clause-polarity / adaptive Dense+ColBERT gating on existing sealed `BGE-M3` `.npz` first (`0 CU`) before any new GPU spend | open | Researcher | Zero-CU CPU ablation on sealed `ct21_dev_bge_m3.npz` | Addresses `CT21` boundary failure |

### Assumptions

| Assumption | Risk if wrong | Validation |
|---|---|---|
| Standard contrastive InfoNCE training actively inflates within-eligible spread $W$ on frozen encoders (`BGE-M3`, `Qwen3`) | If spread is irreducible due to label noise (`Exact` vs `Partial` overlap), training-time plateau loss will yield small gains | Measure oracle upper-bound separability and Exact-vs-Partial score overlap on `WANDS-dev` and `STaRK-val` in Phase 1 |
| Multi-vector index/latency overhead is acceptable for Stage-1.5 candidate pools (`M = 100–500` reranked, not full-corpus brute force) | Full-corpus PLAID/ColBERT indexing complexity could invite systems critiques | Explicitly position as Stage-1.5 `M=500` late-interaction scoring (sub-10 ms on cached token reps) and measure latency |

## Task relationships

| Task | Relationship from this task | Owned boundary / exchanged contract | Coordination condition |
|---|---|---|---|
| T-163 | derived-from | Paper 1 locks Theorem 2 ($\gamma_2 \le 1$ obstruction), the multivector separation remark, and `v11` dev datasets; Paper 3 builds the constructive $\gamma_2 > 1$ representation escape | Never alter Paper 1 sealed deliverables or `evidence-v12/` |
| T-164 | depends-on (methodological) | Enforces scientific review gates (`proxy_validity`, `baseline_adequacy`, `prior_art_coverage`) before blind unblinding | Pre-registration audit before Phase 3 |
| T-165 | sibling | Paper 2 owns the multi-wave adaptive verification controller; Paper 3 owns the $\gamma_2 > 1$ saturating multi-vector representation axis | Shared end-to-end Track A+B synergy check in Phase 2 |

## Implementation plan

### Phase 1 — Deep error analysis on sealed BGE-M3 outputs & training/safeguard design
- Outcome: Pinpoint exact causes of the `WANDS-dev` (`N_I` dominance, `MedG90 < 0`), `CT21-dev` (negation polarity collapse), and `NullCal-NoisyAND` (cross-query shift + soft-modifier over-penalization) shortfalls, and decide between inference-only gated aggregation vs lightweight width-bounded head training.
- Approach: Run zero-CU offline diagnostics on already-sealed `wands_dev_bge_m3.npz`, `ct21_dev_bge_m3.npz`, and `stark_val_bge_m3.npz` (`12.1 MB`), then test a bounded dev-only prototype of the chosen remedy.
- Planned changes:
  1. Decompose `WANDS-dev` `N_I` (Exact vs Partial vs Irrelevant) and `STaRK-val` salience-vs-saturation gain attribution (`0 CU`).
  2. Test polarity/safeguard gating and soft-percentile saturation without cross-query z-score distortion (`0 CU`).
  3. Design & scope a low-CU (`< 2 CU`) dev-only pilot of width-bounded plateau loss (if needed) vs stronger multi-vector backbone.
- Affected boundaries / entry points: `/Users/yurui/Desktop/phd-compositional-evidence/paper1/v13-aps/bge_m3_pilot/` (to migrate to dedicated external `paper3/` workspace once authorized).
- Dependencies: Researcher alignment on shortfalls and whether Paper 3 should include lightweight representation training.
- Exit criteria: Clear causal explanation of all three domains + concrete single-recipe candidate passing dev/val geometry and Stage-1.5 gates.
- Verification: `P3-V1` (anti-selection-bias geometry + 5-fold CV Stage-1.5 + `N_I`/`N_{P\T}` audit across `WANDS-dev`, `CT21-dev`, `STaRK-val`).
- Recovery: Preserve verified `Sat-Salience-ColBERT` (`M6`) and sealed `bge_m3_pilot/out/` unchanged.

### Phase 2 — Pre-registered blind validation & Track A+B synergy study (provisional)
- Outcome: Freeze exact training/aggregation protocol and execute single-pass blind evaluation on `STaRK-test`, `WANDS-test`, and `CT22` (including cross-axis synergy with Paper 2's adaptive controller).
- Approach: Pre-register protocol + SHA-256 manifest, run Colab GPU encoding/training under zero-idle-CU governance, evaluate locally on CPU.
- Planned changes:
  1. Freeze pre-registration protocol and input bundle hashes.
  2. Execute single-pass blind evaluation and latency profiling.
- Affected boundaries / entry points: Dedicated external Paper 3 directory + Colab CLI runner.
- Dependencies: Phase 1 closure and explicit researcher authorization to unblind.
- Exit criteria: Complete blind results with Holm-corrected CIs across all geometry and downstream metrics.
- Verification: `P3-V2` (SHA-256 bundle/return verification + single-pass blind replay).
- Recovery: Report negative or boundary findings transparently per scientific review obligations.

### Phase 3 — Manuscript drafting, independent review, and artifact sealing (provisional)
- Outcome: Venue-ready manuscript, theoretical bounds, and reproducible anonymous artifact package.
- Approach: Draft LaTeX manuscript, run multi-agent scientific audit, seal deterministic archives.
- Planned changes:
  1. Draft manuscript, proofs, figures, and tables.
  2. Run full offline replay and double-blind leak audit.
- Affected boundaries / entry points: Dedicated external Paper 3 manuscript and release archives.
- Dependencies: Phase 2 closure.
- Exit criteria: Clean PDF build, 100% replay match, zero leaks.
- Verification: `P3-V3` (deterministic build + offline replay + leak scan).
- Recovery: Hold submission until all P0/P1 findings close.

## Kickoff gate

- Status: ready
- Authorized boundary: through phase 1
- [x] Decisions: researcher confirmed `F-000` placement, committed opening (`0f5ed44b`), and explicitly approved executing the Shared Pre-Milestone (M0: Scenario Parameterization Proof, `0 GPU CU`, strictly dev/val) before selecting any post-training loss.
- [x] Design: two-layer causal parameterization ($\boldsymbol{\Psi}_{\mathrm{scene}} \to \boldsymbol{\Theta}_f$) and frozen label-blind stratification rules recorded in `scenario_param/THEORY_SPEC.md`.
- [x] Route: Phase 1 Shared Milestone M0 deliverables (1–5) are executable at `0 GPU CU` on existing dev/val bundles.
- [x] Verification: Phase 1–3 verification items recorded in `verification.md`.

## Risks and recovery

| Risk | Detection | Mitigation | Recovery / rollback |
|---|---|---|---|
| Selection bias in `W/G90` when `frac(G90>0)` changes across models | Comparing raw median `W/G90` over different query subsets | Always report common-support paired `W/G90`, `frac(G90>0)`, absolute `Med_W90`/`Med_G90`, and 100%-query `DirInvRate` | Reject any claim driven solely by shrinking positive-gap support |
| Improving `N_{P\T}` while degrading `N_I` (exact-vs-partial overlap) | `Mean_L` rising even when `ComWG` drops (already observed on `WANDS-dev M6a`) | Track `N_I` and `N_{P\T}` separately on every run; enforce joint improvement or Pareto dominance | Relax upper-tail cap or move saturation into training loss rather than hard post-hoc clipping |
| Blind-test leakage or Colab idle CU burn | Automated path scan + `try ... finally: colab stop` + `colab usage` check | Strict dev/val bundle sealing and local `--smoke-test` before GPU launch | Halt immediately on any integrity mismatch |

## Phase closeout

- Review: Independent audit of anti-selection-bias metrics, same-backbone attribution, and shortfall closure before Phase 2 freeze.
- Record update: Update `01-status.md`, `02-architecture.md`, and `verification.md` at each phase boundary.
- Checkpoint: Scoped `ctl-project-governance.mjs sync --task <ID> --apply` and `lint`, plus task-linked commit when approved.
