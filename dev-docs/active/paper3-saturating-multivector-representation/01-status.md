# Status

## Goal
Design, analyze, and validate a $\gamma_2 > 1$ saturating multi-vector representation and training/aggregation framework (Paper 3: Representation Geometry Axis closure of Paper 1 Theorem 2) that jointly improves both ineligible discrimination ($N_I$) and within-eligible spread compression ($W/G$ / $N_{P\setminus T}$) across short-attribute, compositional natural-language, and long negation-heavy queries.

## Progress
- State: in-progress
- Current phase: Phase 1 Targeted Representation Pilots COMPLETED (`T-166A` `0 CU` + `T-166B` Colab T4 `fp16` `0.87 CU`, strictly dev/val) — Ready for Phase 1.5 contrastive/polarity training vs zero-training scope decision
- Next step: Review the clean double dissociation on `CT21` polarity disentanglement (`+1.59/+2.02 pp AUROC, p<=0.001` & `+3.92 pp 4W_R3, p=0.024` on strict `G=2` while flipping negative `-1.82 pp, p<0.0001` on `G>=1`) and the `WANDS` contrast (lexical field gate `G3` `+4.37–5.13 pp, p<=0.045` on `BGE-M3` vs frozen neural `Title+Class` `-5.21` to `-8.07 pp`), then decide whether to authorize targeted `Partial`-hard-negative + polarity LoRA training for `T-166`.
- Blocker: none

## Done when
- [ ] P3-A1: Theoretical characterization links Theorem 2's $\gamma_2 \le 1$ obstruction to finite-margin / bounded-width multi-vector separability and explains why standard InfoNCE contrastive training inflates within-eligible spread $W$.
- [ ] P3-A2: Constructive representation method (combining learned token/clause salience, asymmetric saturation, negation-safe global safeguard, and/or width-bounded training objective) resolves the dev/val shortfalls observed on `WANDS-dev` (`N_I` vs `N_{P\T}` balance) and `CT21-dev` (negation/exclusion handling) while preserving or expanding the `+9.5 pp` `STaRK-val` gains.
- [ ] P3-A3: Anti-selection-bias geometry audit (`frac(G90>0)`, absolute `W90`/`G90`, common-support paired `W/G90`, directional target-vs-intruder inversion rate) and Stage-1.5 downstream evaluation (`1W CC`, `1W PB`, plus Track A+B synergy) pass pre-registered single-pass blind validation.
- [ ] P3-A4: Reproducible manuscript, proofs, and sealed artifact bundle pass all scientific-review, license, and double-blind gates.
