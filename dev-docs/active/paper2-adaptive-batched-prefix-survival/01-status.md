# Status

## Goal
Design, prove, and validate a training-free, calibration-shift-robust batched adaptive verification policy (Paper 2: Calibration Axis closure of Paper 1) that beats matched-round tuned linear and one-shot baselines under strict verification budgets while preserving exact certified early stopping and strict blind-test discipline.

## Progress
- State: planned
- Current phase: Phase 1 — Root-cause diagnosis and Wave-1 / Safe-VOI redesign on dev/val panels (strictly zero touch on sealed blind tests)
- Next step: Align with researcher on the verified Track A shortfalls (Wave-1 dense-prior waste on sparse STaRK-val and Safe-VOI vs Myopic-PB trade-off) and confirm project Feature placement before committing this task opening.
- Blocker: none

## Done when
- [ ] P2-A1: Formal theory (Exact PB posterior martingality, model-independent earliest certified stopping $U_t^{\mathrm{active}}=\varnothing$ with tight $(L-J_K^\star)_+$ savings bound, myopic suboptimality, and commitment-safe exploration) is proven and unit-tested to machine precision.
- [ ] P2-A2: Redesigned adaptive policy resolves the dev/val Wave-1 dense-prior waste on sparse pools (`STaRK-val K=10/L=30` and `K=5/L=15`) without regressing dense/clinical pools (`WANDS-dev`, `CT21-dev`) or early-stopping call savings.
- [ ] P2-A3: Pre-registered blind-test protocol is frozen before touching `STaRK-test`, `WANDS-test`, or `CT22`, with fair matched-wave baselines (`4W FixedCC`, `4W AdaptCC-Own`, `4W AdaptCC-Matched`, `4W HardGate`, `4W Thompson`, `4W Epistemic-UCB`) and paired bootstrap 95% CIs.
- [ ] P2-A4: Single-pass blind-test evaluation, latency audit, and reproducible manuscript/artifact bundle pass all scientific-review and isolation gates (preserving legacy external `../paper2/` untouched).
