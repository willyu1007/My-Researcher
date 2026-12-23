# Status

## Goal
Design, analyze, and validate a $\gamma_2 > 1$ saturating multi-vector representation and training/aggregation framework (Paper 3: Representation Geometry Axis closure of Paper 1 Theorem 2) that jointly improves both ineligible discrimination ($N_I$) and within-eligible spread compression ($W/G$ / $N_{P\setminus T}$) across short-attribute, compositional natural-language, and long negation-heavy queries.

## Progress
- State: in-progress
- Current phase: Phase 1.5 Route A 3-Fold LoRA Pilot COMPLETED (`3.03 CU`, strictly dev/val, zero blind-test touch) — DO NOT PROMOTE small-data joint LoRA to blind test; pivot to frozen-backbone `SalCol` + lightweight head-only / zero-shot polarity & field gating
- Next step: Review the clean diagnostic separation from `t166_routeA_lora_oof_report.json`: small-data joint LoRA (`~200` queries across 3 domains) compresses `ComWG` (`1.87->0.78` WANDS, `1.15->0.48` STaRK, `33.57->6.21` CT21 `G>=1`) and reproduces `CT21` polarity double dissociation (`+4.32 pp 1W_PB, p=0.0175` on `G=2` vs `-6.54 pp AUROC, p<0.0001` on `G>=1`), but degrades `AUROC` and destroys `BGE-M3`'s pre-trained ColBERT alignment (`WANDS -4.03 pp 1W_CC, p=0.0028` vs `A0_Frozen_Dense`; `STaRK -6.84/-9.52 pp 1W_CC, p<=0.0028` vs `A0_Frozen_SalCol`), whereas zero-shot `A0_Frozen_SalCol` already beats 7x larger `Qwen3-4B` on `STaRK-val` (`0.6662 vs 0.6451` at `K=10`; `0.5965 vs 0.5714` `4W_R3` at `K=3`). Confirm Paper 3 pivot to frozen-backbone `SalCol` + lightweight head-only/zero-shot adapters (or large-scale pre-training) while keeping all blind splits untouched.
- Blocker: none

## Done when
- [ ] P3-A1: Theoretical characterization links Theorem 2's $\gamma_2 \le 1$ obstruction to finite-margin / bounded-width multi-vector separability and explains why standard InfoNCE contrastive training inflates within-eligible spread $W$.
- [ ] P3-A2: Constructive representation method (combining learned token/clause salience, asymmetric saturation, negation-safe global safeguard, and/or width-bounded training objective) resolves the dev/val shortfalls observed on `WANDS-dev` (`N_I` vs `N_{P\T}` balance) and `CT21-dev` (negation/exclusion handling) while preserving or expanding the `+9.5 pp` `STaRK-val` gains.
- [ ] P3-A3: Anti-selection-bias geometry audit (`frac(G90>0)`, absolute `W90`/`G90`, common-support paired `W/G90`, directional target-vs-intruder inversion rate) and Stage-1.5 downstream evaluation (`1W CC`, `1W PB`, plus Track A+B synergy) pass pre-registered single-pass blind validation.
- [ ] P3-A4: Reproducible manuscript, proofs, and sealed artifact bundle pass all scientific-review, license, and double-blind gates.
