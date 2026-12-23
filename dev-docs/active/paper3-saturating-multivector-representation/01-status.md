# Status

## Goal
Design, analyze, and validate a $\gamma_2 > 1$ saturating multi-vector representation and training/aggregation framework (Paper 3: Representation Geometry Axis closure of Paper 1 Theorem 2) that jointly improves both ineligible discrimination ($N_I$) and within-eligible spread compression ($W/G$ / $N_{P\setminus T}$) across short-attribute, compositional natural-language, and long negation-heavy queries.

## Progress
- State: planned
- Current phase: Phase 1 — Root-cause diagnosis of Track B1/B2 shortfalls and training-objective / safeguard design on dev/val panels (strictly zero touch on sealed blind tests)
- Next step: Align with researcher on the verified Track B1/B2 shortfalls (why frozen inference-time saturation underwhelmed on `WANDS-dev` and `CT21-dev`, and how to transition from zero-shot post-hoc capping to $W$-compressing training + negation-aware safeguard) and confirm project Feature placement before committing this task opening.
- Blocker: none

## Done when
- [ ] P3-A1: Theoretical characterization links Theorem 2's $\gamma_2 \le 1$ obstruction to finite-margin / bounded-width multi-vector separability and explains why standard InfoNCE contrastive training inflates within-eligible spread $W$.
- [ ] P3-A2: Constructive representation method (combining learned token/clause salience, asymmetric saturation, negation-safe global safeguard, and/or width-bounded training objective) resolves the dev/val shortfalls observed on `WANDS-dev` (`N_I` vs `N_{P\T}` balance) and `CT21-dev` (negation/exclusion handling) while preserving or expanding the `+9.5 pp` `STaRK-val` gains.
- [ ] P3-A3: Anti-selection-bias geometry audit (`frac(G90>0)`, absolute `W90`/`G90`, common-support paired `W/G90`, directional target-vs-intruder inversion rate) and Stage-1.5 downstream evaluation (`1W CC`, `1W PB`, plus Track A+B synergy) pass pre-registered single-pass blind validation.
- [ ] P3-A4: Reproducible manuscript, proofs, and sealed artifact bundle pass all scientific-review, license, and double-blind gates.
