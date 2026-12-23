# Status

## Goal
Design, analyze, and validate a $\gamma_2 > 1$ saturating multi-vector representation and training/aggregation framework (Paper 3: Representation Geometry Axis closure of Paper 1 Theorem 2) that jointly improves both ineligible discrimination ($N_I$) and within-eligible spread compression ($W/G$ / $N_{P\setminus T}$) across short-attribute, compositional natural-language, and long negation-heavy queries.

## Progress
- State: in-progress
- Current phase: Phase 1.5 Pivot AUTHORIZED (`2026-12-23`) — Small-data backbone LoRA halted (`t166_routeA_lora_oof_report.json`); pivoted to Frozen-Backbone `SalCol` + Lightweight Head-Only / Zero-Shot Polarity & Field Gating (strictly dev/val, zero blind-test touch)
- Next step: Build and evaluate the unified `0 CU` frozen-backbone `T-166` representation head (`SalCol` + polarity disentanglement + structured lexical/head-noun field gating, keeping `BGE-M3` pre-trained ColBERT weights strictly frozen) across all 3 dev/val domains (`WANDS-dev`, `CT21-dev G=2 & G>=1`, `STaRK-val K=10 & K=3`) with full anti-selection-bias geometry metrics and Track A synergy, before deciding Phase 2 pre-registered blind-test readiness.
- Blocker: none

## Done when
- [ ] P3-A1: Theoretical characterization links Theorem 2's $\gamma_2 \le 1$ obstruction to finite-margin / bounded-width multi-vector separability and explains why standard InfoNCE contrastive training inflates within-eligible spread $W$.
- [ ] P3-A2: Constructive representation method (combining learned token/clause salience, asymmetric saturation, negation-safe global safeguard, and/or width-bounded training objective) resolves the dev/val shortfalls observed on `WANDS-dev` (`N_I` vs `N_{P\T}` balance) and `CT21-dev` (negation/exclusion handling) while preserving or expanding the `+9.5 pp` `STaRK-val` gains.
- [ ] P3-A3: Anti-selection-bias geometry audit (`frac(G90>0)`, absolute `W90`/`G90`, common-support paired `W/G90`, directional target-vs-intruder inversion rate) and Stage-1.5 downstream evaluation (`1W CC`, `1W PB`, plus Track A+B synergy) pass pre-registered single-pass blind validation.
- [ ] P3-A4: Reproducible manuscript, proofs, and sealed artifact bundle pass all scientific-review, license, and double-blind gates.
