# Status

## Goal
Design, prove, and validate a training-free, calibration-shift-robust batched adaptive verification policy (Paper 2: Calibration Axis closure of Paper 1) that beats matched-round tuned linear and one-shot baselines under strict verification budgets while preserving exact certified early stopping and strict blind-test discipline.

## Progress
- State: in-progress
- Current phase: Phase 1 COMPLETED (`0 GPU CU`, strictly dev/val — Shared Milestone M0 + Cross-Domain / Cross-Backbone / 15-Shot Transfer verified) — Ready for Phase 2 pre-registered blind-test freeze
- Next step: Obtain user approval to freeze the Phase 2 pre-registered blind-test protocol (primary methods: zero-training `4W_R1Prior` + 15-query onboarding `4W_FS15Prior` / full `4W_R3Prior` with cross-backbone invariance test) before a single-pass evaluation on `STaRK-test`, `WANDS-test`, and `CT22`.
- Blocker: none

## Done when
- [x] P2-A1: Formal theory (Exact PB posterior martingality, model-independent earliest certified stopping $U_t^{\mathrm{active}}=\varnothing$ with tight $(L-J_K^\star)_+$ savings bound, myopic suboptimality, commitment-safe exploration, plus Shared Milestone M0 Theorems I–III & uncertainty-aware marginalized operator) is proven and unit-tested to machine precision.
- [x] P2-A2: Redesigned scenario-prior-initialized adaptive policy (`4W_R1Prior` / `4W_R3Prior` with expanded slope support up to `7.5`) resolves the dev/val Wave-1 dense-prior waste on sparse pools (`STaRK-val rank (10,30): 0.6068 -> 0.6263/0.6316`, `K=3: 0.5088 -> 0.5564/0.5714`, `price K=3: 0.4436 -> 0.4912/0.5013`, `p<=0.028`) while improving dense/clinical pools (`WANDS 0.8471`, `CT21 G=2 0.6824`, `CT21 G>=1 0.8743`) and preserving early-stopping call savings (`73.1%` WANDS, `100%` STaRK).
- [ ] P2-A3: Pre-registered blind-test protocol is frozen before touching `STaRK-test`, `WANDS-test`, or `CT22`, with fair matched-wave baselines (`4W FixedCC`, `4W AdaptCC-Own`, `4W AdaptCC-Matched`, `4W HardGate`, `4W Thompson`, `4W Epistemic-UCB`) and paired bootstrap 95% CIs.
- [ ] P2-A4: Single-pass blind-test evaluation, latency audit, and reproducible manuscript/artifact bundle pass all scientific-review and isolation gates (preserving legacy external `../paper2/` untouched).
