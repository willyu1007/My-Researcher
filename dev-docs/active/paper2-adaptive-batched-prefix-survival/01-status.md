# Status

## Goal
Design, prove, and validate a training-free, calibration-shift-robust batched adaptive verification policy (Paper 2: Calibration Axis closure of Paper 1) that beats matched-round tuned linear and one-shot baselines under strict verification budgets while preserving exact certified early stopping and strict blind-test discipline.

## Progress
- State: in-progress
- Current phase: Phase 2 (Pre-Registered Protocol FROZEN & SHA-256 SEALED — executing single-pass blind evaluation on `WANDS-test`, `CT22`, `STaRK-test`)
- Next step: Complete single-pass blind evaluation across all 8 blind panels (`WANDS-test`, `CT22 G=2/G>=1`, `STaRK-test rank/price`) with Holm-Bonferroni corrected 95% CIs.
- Blocker: none

## Done when
- [x] P2-A1: Formal theory (Exact PB posterior martingality, model-independent earliest certified stopping $U_t^{\mathrm{active}}=\varnothing$ with tight $(L-J_K^\star)_+$ savings bound, myopic suboptimality, commitment-safe exploration, plus Shared Milestone M0 Theorems I–III & uncertainty-aware marginalized operator) is proven and unit-tested to machine precision.
- [x] P2-A2: Redesigned scenario-prior-initialized adaptive policy (`4W_R1Prior` / `4W_R3Prior` with expanded slope support up to `7.5`) resolves the dev/val Wave-1 dense-prior waste on sparse pools (`STaRK-val rank (10,30): 0.6068 -> 0.6263/0.6316`, `K=3: 0.5088 -> 0.5564/0.5714`, `price K=3: 0.4436 -> 0.4912/0.5013`, `p<=0.028`) while improving dense/clinical pools (`WANDS 0.8471`, `CT21 G=2 0.6824`, `CT21 G>=1 0.8743`) and preserving early-stopping call savings (`73.1%` WANDS, `100%` STaRK).
- [x] P2-A3: Pre-registered blind-test protocol is frozen (`T-165-Phase2-Blind-v1`, SHA-256 sealed in `PROTOCOL_SHA256.json`) before touching `STaRK-test`, `WANDS-test`, or `CT22`, with fair matched-wave baselines (`4W FixedCC`, `4W AdaptCC-Dev`, `4W AdaptCC-ZeroShotWANDS`, `4W HardGate`, `4W Thompson`, `4W Epistemic-UCB`) and Holm-corrected paired bootstrap 95% CIs.
- [ ] P2-A4: Single-pass blind-test evaluation, latency audit, and reproducible manuscript/artifact bundle pass all scientific-review and isolation gates (preserving legacy external `../paper2/` untouched).
