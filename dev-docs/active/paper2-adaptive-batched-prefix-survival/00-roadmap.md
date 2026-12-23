# Roadmap

## Scope and constraints

### In scope
- Constructive closure of Paper 1's Calibration / Shift-Invariance Axis via multi-wave batched adaptive verification (`paper1/v13-aps/` prototype migrating to dedicated Paper 2 workspace once authorized).
- Theory and unit-tested implementation of decoupled-prior Bayesian Prefix-Survival, certified early stopping, and safe exploration/VOI policies.
- Strictly dev/val exploration (`WANDS-dev`, `CT21-dev G=2 & G>=1`, `STaRK-val` across `K=10/5/3` and `rank`/`price` primary orders), followed by a single pre-registered blind evaluation once frozen.

### Out of scope
- Any modification to locked Paper 1 (`SIGIR 2027` submission, `T-163`), legacy external `phd-compositional-evidence/paper2/` (`P516` Anchor A), or `pilot-trec-ct/`.
- Any representation-axis multi-vector model training (owned by the sibling Paper 3 task).
- Any peeking at, tuning on, or repeated evaluation on sealed `STaRK-test`, `STaRK-human`, `WANDS-test`, or `TREC-CT 2022`.

### Constraints and dependencies
- Hard blind-test red line: `STaRK-test` and `STaRK-human` remain 100% unopened until pre-registration freeze; `WANDS-test` and `CT22` are never used for development or hyperparameter tuning.
- Fairness constraint: every multi-wave baseline (`FixedCC`, `AdaptCC-Own`, `AdaptCC-Matched`, `HardGate`, `Thompson`, `Epistemic-UCB`) must share the exact same wave schedule, active dominance filtering, and certified early-stopping rule.
- Legacy directory isolation: `/Users/yurui/Desktop/phd-compositional-evidence/paper2/` belongs to an unrelated earlier `P516` Anchor A clinical-trial thread and must stay strictly read-only.

## Decision alignment

| Decision question | Options / tradeoffs | Current direction | Status | Owner / required confirmation | Closure evidence | Consequences |
|---|---|---|---|---|---|---|
| Project hub Feature placement | Keep on `F-000` (matching `T-155`/`T-162`/`T-163`) vs create a dedicated PhD Papers Feature | `F-000` pending researcher review | proposed | Researcher | Researcher reply on opening brief | Updates `.ai/project/registry.json` mapping only |
| Primary algorithm core: Myopic-PB vs Safe-VOI vs Stop-Aware VOI | `Myopic-PB` is faster (`76 ms`), saves `76.2%` of max calls, and beats `SafeVOI` on 5/8 panels; current `SafeVOI` maximizes fixed-budget terminal recall and hurts early stopping | Diagnose Wave-1 prior waste + explore stopping-aware / misspecification-robust exploration vs clean `Myopic-PB` primary with `SafeVOI` boundary theory | open | Researcher + dev/val ablation | Decisive dev/val ablation before Phase 2 freeze | Determines main algorithm & theorem emphasis |
| Wave-1 probe design on sparse pools | Keep symmetric prior `MixSparse` vs semantic-anchored Wave-1 / adaptive prior over `a` up to `6.0` | Investigate why `UnifB`/`MixSparse` wasted Wave-1 on shallow primary ranks in `STaRK-val (10,30)` (`0.74/1.53` hits vs `3.34` Semantic top-7) | open | Researcher + dev/val ablation | Dev/val check across all 8 panels | Closes the `-2.6 pp` gap to in-domain `4W FixedCC` on `STaRK-val` |
| Dedicated external workspace directory name | Create new `phd-compositional-evidence/paper-adaptive-verification/` (avoiding collision with read-only `paper2/`) | Avoid touching `../paper2/` | proposed | Researcher | Researcher confirmation | Preserves `G1` isolation |

### Assumptions

| Assumption | Risk if wrong | Validation |
|---|---|---|
| Multi-wave batched verification (2–4 parallel waves) is operationally acceptable when Stage-2 verification (LLM/API/clinical audit) dominates latency (`500–2000 ms/wave` vs `76 ms` controller) | If deployment strictly requires 1-wave latency, Paper 1's one-shot regime applies instead | Explicitly scope venue/deployment regime and report wave-count vs recall/calls Pareto curve (`1W/2W/4W/8W`) |
| Single logistic link $\sigma(a u + b)$ over standardized $u$ suffices after decoupled slope prior | Severe non-logistic tails or non-monotone noise can misguide model-based VOI lookahead | Audit link misspecification on `WANDS-dev`, `CT21-dev`, `STaRK-val` in Phase 1 |

## Task relationships

| Task | Relationship from this task | Owned boundary / exchanged contract | Coordination condition |
|---|---|---|---|
| T-163 | derived-from | Paper 1 locks the one-shot Stage-1.5 baseline, Theorem 1 calibration ratio, and frozen `v11` dev data (`wands_dev`, `trec_ct_2021`); Paper 2 extends strictly along the multi-wave adaptive calibration axis | Never alter Paper 1 sealed deliverables or `evidence-v12/` |
| T-164 | depends-on (methodological) | Applies the five scientific review obligations (`proxy_validity`, `baseline_adequacy`, `venue_alignment`, `proof_self_containedness`, `prior_art_coverage`) before blind unblinding | Pre-registration audit before Phase 3 |
| T-166 | sibling | Paper 3 owns the $\gamma_2 > 1$ saturating multi-vector representation axis; Paper 2 owns the multi-wave adaptive verification controller | Shared end-to-end Track A+B synergy check in Phase 2 |

## Implementation plan

### Phase 1 — Diagnose dev/val shortfalls & refine adaptive policy
- Outcome: Resolve the two measured Track A shortfalls (Wave-1 dense-prior waste on sparse pools; Safe-VOI vs Myopic-PB early-stopping and misspecification trade-off) strictly on dev/val panels (`0` GPU CU).
- Approach: Inspect Wave-1 probe allocations, posterior slope ceiling (`a` up to `6+`), non-parametric/robust Wave-1 anchoring, and stopping-aware VOI objective (`E[Recall - c * ActualCalls]`) against the existing 8-panel fair 4W harness.
- Planned changes:
  1. Run targeted dev/val diagnostics on `WANDS-dev`, `CT21-dev`, and `STaRK-val` inside isolated workspace.
  2. Test candidate Wave-1 & stopping-aware VOI fixes with zero per-dataset branching and verify unit tests.
  3. Lock one single-recipe algorithm + ablation matrix.
- Affected boundaries / entry points: `/Users/yurui/Desktop/phd-compositional-evidence/paper1/v13-aps/` (to be promoted to a dedicated external folder once named).
- Dependencies: Researcher alignment on shortfalls and direction.
- Exit criteria: Dev/val matrix closes the `STaRK-val (10,30)` gap to in-domain `4W FixedCC` (or establishes a principled minimax bound), preserves `WANDS`/`CT21` gains & call savings, and passes all unit tests.
- Verification: `P2-V1` (unit tests + 8-panel dev/val fair 4W matrix + paired bootstrap CIs).
- Recovery: Retain verified `batched_voi_aps.py` (`Myopic-PB MixSparse/UnifB`) as clean fallback baseline.

### Phase 2 — Pre-registration freeze & multi-domain blind evaluation (provisional)
- Outcome: Freeze exact protocol, code hashes, and hypothesis ledger, then run single-pass blind evaluation on `STaRK-test`, `WANDS-test`, and `CT22` (plus optional Track A+B synergy check with Paper 3).
- Approach: Lock protocol document + SHA-256 manifest before touching blind inputs; run Colab GPU encoding only if `STaRK-test` scores are needed under strict zero-idle-CU discipline.
- Planned changes:
  1. Write pre-registered protocol and SHA-256 freeze manifest.
  2. Execute single-pass blind evaluation with zero post-hoc tuning.
- Affected boundaries / entry points: New dedicated external Paper 2 directory + Colab CLI runner.
- Dependencies: Phase 1 closure and explicit researcher authorization to unblind.
- Exit criteria: Complete blind ledger with Holm-corrected CIs, call savings, and latency.
- Verification: `P2-V2` (pre-registration SHA-256 audit + blind-test single-pass replay).
- Recovery: Report exact pre-registered primary and secondary outcomes honestly regardless of sign.

### Phase 3 — Manuscript drafting, independent review, and artifact sealing (provisional)
- Outcome: Venue-ready manuscript, self-contained proofs, and reproducible anonymous artifact package.
- Approach: Draft LaTeX manuscript, run multi-agent scientific review, and seal deterministic archives.
- Planned changes:
  1. Draft manuscript, theorem proofs, figures, and tables.
  2. Execute reproducible replay and double-blind leak audit.
- Affected boundaries / entry points: Dedicated external Paper 2 manuscript and release archives.
- Dependencies: Phase 2 closure.
- Exit criteria: Clean PDF build, 100% replay match, zero double-blind leaks.
- Verification: `P2-V3` (deterministic build + offline replay + leak scan).
- Recovery: Hold submission until all P0/P1 review findings close.

## Kickoff gate

- Status: ready
- Authorized boundary: through phase 1
- [x] Decisions: researcher confirmed `F-000` placement, committed opening (`edab16c2`), and explicitly approved executing the Shared Pre-Milestone (M0: Scenario Parameterization Proof, `0 GPU CU`, strictly dev/val) before further algorithm training.
- [x] Design: two-layer causal parameterization ($\boldsymbol{\Psi}_{\mathrm{scene}} \to \boldsymbol{\Theta}_f$) and uncertainty-aware marginalized operator frozen in `scenario_param/THEORY_SPEC.md` and `02-architecture.md`.
- [x] Route: Phase 1 Shared Milestone M0 deliverables (1–5) are executable on dev/val with explicit falsification tolerances.
- [x] Verification: Phase 1–3 verification items recorded in `verification.md`.

## Risks and recovery

| Risk | Detection | Mitigation | Recovery / rollback |
|---|---|---|---|
| Accidental blind-test leakage (`STaRK-test`, `WANDS-test`, `CT22`) | Automated path/filename audit before every run | Keep blind tests out of all Phase 1 scripts; require explicit pre-registration manifest | Disclose any leak immediately and exclude affected split from confirmatory claims |
| Overfitting to 8 dev/val panels via per-dataset tuning | Requiring identical single recipe & hyperparameters across all 8 panels | Forbid dataset-specific branches; audit cross-domain `src=WANDS` transfer | Revert to simplest zero-parameter prior if complexity does not generalize |
| Collision with read-only legacy `../paper2/` (`P516` Anchor A) | Directory isolation check | Place new Paper 2 artifacts in a fresh directory (never inside legacy `../paper2/`) | Keep `../paper2/` strictly read-only |

## Phase closeout

- Review: Independent audit of theory proofs, fair baseline parity, and shortfall resolution before Phase 2 freeze.
- Record update: Update `01-status.md`, `02-architecture.md`, and `verification.md` at each phase boundary.
- Checkpoint: Scoped `ctl-project-governance.mjs sync --task <ID> --apply` and `lint`, plus task-linked commit when approved.
