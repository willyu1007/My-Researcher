# Verification

## Evidence

| Claim / reference | Check / procedure | Latest result | Baseline / source | Evidence / limitation |
|---|---|---|---|---|
| Track B1: Falsify 1D score-only concave capping on single-vector `Qwen3` & run repaired 7-field `STaRK-val` lexical ablation | `python3 -B paper1/v13-aps/run_track_b1_cpu_falsification.py` | passed | `track_b1_cpu_falsification_report.json` (2026-12-23, macOS CPU, `0 CU`) | Score-only capping on `Qwen3` fails/flattens on all 4 panels (`WANDS CC 0.7378->0.7319`, `CT21 0.6203->0.6176`, `STaRK(10,30) 0.6451->0.6444`). Repaired 7-field lexical `FieldMax_Sat` cuts `WANDS` common-support `W/G90` `-54.3%` (`1.539->0.703`) and lifts `PB` (`0.6798`), but still loses badly on `STaRK-val` (`AUC 0.8695 vs Qwen3 0.9317`) |
| Track B2 GPU encoding: Same-backbone `BAAI/bge-m3` (`568M`, `bf16`) across all 3 dev/val domains | `python3 -B paper1/v13-aps/bge_m3_pilot/run_bge_m3_colab.py` | passed | `bge_m3_pilot/out/bge_m3_pilot_manifest.json` (`NVIDIA L4`, `756s`, `0.61 CU` total; `Active assignments: 0`; 3/3 `.npz` SHA-256 verified) | Covers `wands_dev` (`31,148` docs), `ct21_dev` (`25,781` trials), `stark_val` (`60,589` docs) = `173,682` pairs; zero NaN/Inf; strictly dev/val only |
| Track B2 local CPU evaluation & `M6 Sat-Salience-ColBERT` + Track A synergy | `eval_bge_m3_pilot.py` + `M6` synergy check | passed (mixed across domains — shortfalls logged) | `track_b2_bge_m3_report.json` & `track_b2_m6_synergy.json` (2026-12-23, macOS CPU, `0 CU`) | **Strong wins**: On `STaRK-val`, `M6` beats same-backbone `Dense` by `+9.55 pp` (`CC`, `p<0.0001`) / `+8.05 pp` (`PB`, `p<0.0001`) at `K=10` and `+6.77 pp` / `+6.02 pp` (`p<0.02`) at `K=3`, outperforming 7x larger `Qwen3-4B` (`0.6677 vs 0.6451`; `0.5739 vs 0.5063`); combined with Track A `4W Myopic-PB` hits `0.6602` (`K=10`) & `0.5865` (`K=3`). **Material shortfalls**: (1) `STaRK` gain is mostly `Salience` (`+4.2` to `+7.3 pp`), with post-hoc `Saturation` adding only `+0.1` to `+2.3 pp`; (2) `WANDS-dev` `M6` slashes `ComWG` `-82%` (`1.87->0.33`) yet `CC_MeanL` worsens (`112.2->119.8`), `N_I` rises (`86.9->92.0`), `DirInv` stays `0.55`, and `CC`/`PB` deltas vs `Dense` are not statistically significant (`p>0.2`); (3) `CT21-dev` `ColBERT` drops `-4.77 pp AUROC` vs `Dense` (`0.6937 vs 0.7414`, `G90+=0.00`), only partially rescued by `Dense+NC-AND` safeguard (`CC 0.5392`, `+2.70 pp` vs `ColRaw`, `p=0.0021`); (4) `NullCal-NoisyAND` hurts `WANDS` & `STaRK` due to cross-query calibration loss and soft-modifier over-penalization |
| Blind-test & Colab resource audit | Path scan + `colab usage` | passed | Local check (2026-12-23) | Zero blind-test files in `v13-aps/`; Colab `Active assignments: 0`, balance `4,448.97 CU` |

## Outstanding verification

- **P3-V1 (Phase 1 shortfall diagnosis & remedy pilot)**: Decompose `WANDS` Exact-vs-Partial `N_I`, isolate `Salience` vs `Saturation` on `STaRK`, test zero-CU negation/safeguard gating on `CT21`, and evaluate whether a width-bounded plateau training loss is required to lift `N_I` and `N_{P\T}` jointly. Condition: researcher alignment and `Kickoff: ready`. Owner: this task.
- **P3-V2 (Phase 2 pre-registered blind evaluation)**: Single-pass blind evaluation on `STaRK-test`, `WANDS-test`, and `CT22` with full anti-selection-bias geometry metrics and Track A+B synergy. Condition: Phase 1 closure and explicit researcher unblinding authorization. Owner: this task.
- **P3-V3 (Phase 3 manuscript & artifact verification)**: Deterministic build, proof audit, offline replay, and double-blind leak scan. Condition: Phase 2 closure. Owner: this task.

## Deployment changes

- None.
