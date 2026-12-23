# Verification

## Evidence

| Claim / reference | Check / procedure | Latest result | Baseline / source | Evidence / limitation |
|---|---|---|---|---|
| P2-A1: Theoretical invariants (myopic suboptimality, exact PB martingale, Safe-Splitting $Q(B)\ge V_{\mathrm{1W}}$, certified stopping & $(L-J_K^\star)_+$ bound) | `python3 -B paper1/v13-aps/test_batched_voi.py` | passed | `batched_voi_aps.py` (2026-12-23, macOS CPU, `0 CU`) | Counterexample `0.7000 vs 0.7850 (+8.5 pp)`; Exact PB martingale `max_err=1.67e-16`; 150/150 safe subsets pass; stopping necessity/sufficiency/bound verified |
| Track A dev/val 8-panel fair 4W benchmark & wave ablation (1W/2W/4W/8W) | `python3 -B paper1/v13-aps/run_track_a_batched_voi.py` | passed (with material shortfalls logged) | `track_a_batched_voi_report.json` (2026-12-23, 8 dev/val panels, `M=500` CPU latency `Myopic-PB 76.0 ms`, `SafeVOI-PB 380.6 ms`) | Wins: beats zero-shot `4W AdaptCC (src=WANDS)` on 7/7 transfer panels (`+2.78` to `+14.46 pp`, `p<=0.0037`); beats in-domain `4W AdaptCC` on `WANDS-dev` (`+4.37 pp [+1.76,+7.06]`, `p=0.0013`, `76.2%` max call savings), `CT21 G>=1` (`0.8622 vs 0.8486`), `STaRK rank K=3` (`0.5439 vs 0.5414`), `STaRK price K=3` (`0.4586 vs 0.4486`). **Shortfalls**: (1) `SafeVOI-PB` trails `Myopic-PB` on 5/8 panels (`-0.15` to `-1.49 pp`) and halves WANDS call savings (`76.2% -> 44.0%`); (2) `4W Myopic-PB` (`0.6068/0.6211`) trails in-domain `4W FixedCC` (`0.6474`) and even `1W Semantic` (`0.6286`) on `STaRK-val (10,30)` |
| Diagnostic root-cause audit of `STaRK-val (10,30)` shortfall | Wave-by-wave hit breakdown & per-query logistic slope fit across `WANDS-dev`, `CT21-dev`, `STaRK-val` | passed (root cause isolated) | `task-4702` diagnostic run (2026-12-23, dev/val only) | `UnifB`/`MixSparse` Wave 1 averages only `0.74`/`1.53` hits (`85/133` & `51/133` zero-hit W1 queries; `med_rank=7/13`, `med_u=0.87/1.49` vs true pos mean `u=1.75`, Semantic top-7 `3.34` hits); `STaRK-val` per-query slope `P90=5.66` exceeds current `a<=5.0` grid |
| Blind-test isolation audit | File scan of `paper1/v13-aps/` for `test`/`ct22`/`2022` outputs | passed | Local workspace audit (2026-12-23) | Zero blind-test artifacts or reads in `v13-aps/`; legacy `../paper2/` untouched |

## Outstanding verification

- **P2-V1 (Phase 1 dev/val shortfall closure)**: Prove whether Wave-1 prior/anchor redesign, expanded slope support, and stopping-aware VOI close the `STaRK-val (10,30)` gap without regressing `WANDS-dev`/`CT21-dev` or early-stopping savings. Condition: researcher alignment on Phase 1 direction and `Kickoff: ready`. Owner: this task.
- **P2-V2 (Phase 2 single-pass blind evaluation)**: Freeze pre-registered protocol & SHA-256 manifest, then execute one-shot blind evaluation on `STaRK-test`, `WANDS-test`, and `CT22` with Holm-corrected 95% CIs. Condition: Phase 1 closure and explicit researcher unblinding authorization. Owner: this task.
- **P2-V3 (Phase 3 manuscript & artifact verification)**: Deterministic PDF build, self-contained proof audit, offline replay, and double-blind leak scan. Condition: Phase 2 closure. Owner: this task.

## Deployment changes

- None.
