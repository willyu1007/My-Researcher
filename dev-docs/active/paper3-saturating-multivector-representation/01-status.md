# Status

## Goal
Design, analyze, and validate a $\gamma_2 > 1$ saturating multi-vector representation and training/aggregation framework (Paper 3: Representation Geometry Axis closure of Paper 1 Theorem 2) that jointly improves both ineligible discrimination ($N_I$) and within-eligible spread compression ($W/G$ / $N_{P\setminus T}$) across short-attribute, compositional natural-language, and long negation-heavy queries.

## Progress
- State: in-progress
- Current phase: Phase 1.5 Frozen-Backbone `F-SatMV` Unified Prototype COMPLETED (`0 CU`, strictly dev/val, zero blind-test touch) — 20/20 metric×panel wins over `BGE-M3 Dense` (`+5.68` to `+11.03 pp 4W_R3, p<=0.0094`) — Ready for Phase 2 pre-registration decision
- Next step: Review the complete 5-panel dev/val validation in `t166_frozen_unified_report.json`: `U3_Head_Schema` (`F-SatMV`: 100% frozen `568M BGE-M3` + `4–9` scalar OOF head over `[Dense, SalCol, SatSal(tau=0.65), log1p(Sparse)]` + automatic corpus-schema Polarity / Title+Class Field Gate) strictly beats same-backbone `M0_Dense` on 20/20 cells (`WANDS 4W_R3 +6.47 pp p=0.0094`; `CT21 G=2 1W_CC +4.73 pp p<0.0001` & `4W_R3 +5.68 pp p=0.0002`; `STaRK K=10 1W_CC +10.75 pp p<0.0001`, `4W_R3 +9.70 pp p<0.0001`, beating 7x larger `Qwen3-4B` by `+3.46 pp 1W_CC`; `STaRK K=3 4W_R3 +11.03 pp p<0.0001`), cuts `ComWG` by `-16%` to `-88%` across all 5 panels, and proves `SatSal` upper-tail capping outperforms explicit positive-variance head penalties on sparse `STaRK`. Keep all blind splits untouched until explicit Phase 2 pre-registration authorization.
- Blocker: none

## Done when
- [ ] P3-A1: Theoretical characterization links Theorem 2's $\gamma_2 \le 1$ obstruction to finite-margin / bounded-width multi-vector separability and explains why standard InfoNCE contrastive training inflates within-eligible spread $W$.
- [x] P3-A2: Constructive representation method (`F-SatMV`: 100% frozen `BGE-M3` multi-granularity `[Dense, SalCol, SatSal, Sparse]` + schema-aware Polarity / Field Gate scalar head) resolves the dev/val shortfalls observed on `WANDS-dev` (`+3.26 pp AUROC`, `+4.54 pp 1W_PB`, `+6.47 pp 4W_R3`) and `CT21-dev` (`+4.73 pp 1W_CC`, `+5.68 pp 4W_R3`) while expanding `STaRK-val` gains (`+10.75 pp 1W_CC`, `+9.70/+11.03 pp 4W_R3`, beating 7x larger `Qwen3-4B`).
- [ ] P3-A3: Anti-selection-bias geometry audit (`frac(G90>0)`, absolute `W90`/`G90`, common-support paired `W/G90`, directional target-vs-intruder inversion rate) and Stage-1.5 downstream evaluation (`1W CC`, `1W PB`, plus Track A+B synergy) pass pre-registered single-pass blind validation.
- [ ] P3-A4: Reproducible manuscript, proofs, and sealed artifact bundle pass all scientific-review, license, and double-blind gates.
