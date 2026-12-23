# Architecture

## Context and current state
Paper 1 (`T-163`) showed that one-shot Stage-1.5 `Prefix-Survival` excels when per-query mass calibration holds (`TREC-CT`), but suffers severe crowd-out or over-conservatism under cross-query prevalence dispersion (`WANDS`: `0.15x–3.46x` P10–P90) and severe sparsity shift (`STaRK-val`: `2.60%` positive rate, `|P_q| <= 30`). This task develops Paper 2's adaptive calibration-axis solution in isolated external prototyping workspace `/Users/yurui/Desktop/phd-compositional-evidence/paper1/v13-aps/` (prior to promoting into a dedicated directory separate from legacy read-only `../paper2/`).

## Settled design and boundaries
- **Decoupled Proper Prior (`batched_voi_aps.py`)**: Replaces 2D Firth's Jeffreys penalty (which collapsed sparse pools by dragging all-zero observations toward dense `b=0`) with a fixed proper log-normal prior over slope $a \in \{0.75, 1.25, 2.0, 3.2, 5.0\}$ and a fixed intercept/expected-count prior (`UnifB[-10, 4]` or `MixSparse` 50/50 mixture with sparse $[K, 3K]$ expected-count support), preserving exact posterior martingality (`max_err = 1.67e-16`).
- **Model-Independent Earliest Certified Stopping**: Tracks $U_t^{\mathrm{active}} = \{i \in U_t : k_t(i) < K\}$ (unprobed candidates preceded by strictly fewer than $K$ verified positives). Stopping iff $U_t^{\mathrm{active}} = \varnothing$ is both necessary and sufficient for guaranteed 100% target recovery over all label realizations consistent with observations, achieving tight call-saving bound $\mathrm{SavedCalls} \le (L - J_K^\star)_+$.
- **Safe-Splitting VOI (`SafeVOI-PB`)**: Restricts candidate batches strictly inside $\mathrm{Top}_r(\pi_{U_t})$ (where commitment cost is identically zero and $Q(B) \ge V_{\mathrm{1W}}$ under the posterior model), using exact $2^{|B|}$ enumeration for $|B| \le 4$ and stratified posterior MC with hoisted $\mu$ + `scipy.special.gammaincc` exact Poisson survival for $|B| \ge 5$.
- **Fair Matched-Wave Benchmark Contract (`run_track_a_batched_voi.py`)**: Every multi-wave baseline (`4W FixedCC`, `4W AdaptCC-Own`, `4W AdaptCC-Matched`, `4W HardGate`, `4W Thompson`, `4W Epistemic-UCB`) executes on the identical `make_batch_schedule(min(L, m), n_waves)` schedule with identical active dominance filtering and certified stopping.

## Open technical unknowns (to settle in Phase 1)
- **Wave-1 sparse-pool cold-start waste**: On `STaRK-val (K=10, L=30)`, `UnifB` / `MixSparse` put too much initial mass on shallow primary ranks (`W1 med_rank = 7/13`, `0.74/1.53` Wave-1 hits vs `3.34` for pure `Semantic top-7`, `85/133` and `51/133` zero-hit Wave-1 queries), causing a `-2.6 pp` deficit vs in-domain `4W FixedCC` (`0.6211 vs 0.6474`) and even trailing `1W Semantic` (`0.6286`).
- **Slope grid ceiling**: Per-query logistic slope $a$ on standardized $u_i$ reaches `P90 = 5.66` on `STaRK-val` and `4.72` on `WANDS-dev`, hitting the current upper grid bound `a = 5.0`.
- **Fixed-budget VOI vs early stopping & misspecification**: Current `SafeVOI` maximizes terminal recall assuming full budget spend `L`, which delays certifying shallow prefixes (cutting WANDS call savings from `76.2%` to `44.0%`) and over-trusts the 2-parameter logistic link under misspecification (`-0.5` to `-1.5 pp` behind `Myopic-PB` on 5/8 panels).

## Interfaces and contracts
- Core prototype module: `/Users/yurui/Desktop/phd-compositional-evidence/paper1/v13-aps/batched_voi_aps.py`
- Unit test suite: `/Users/yurui/Desktop/phd-compositional-evidence/paper1/v13-aps/test_batched_voi.py`
- 8-panel benchmark runner: `/Users/yurui/Desktop/phd-compositional-evidence/paper1/v13-aps/run_track_a_batched_voi.py`
- Input panels (dev/val only): `wands_dev_scores.npz` (`n=119`), `trec_ct_2021_scores.npz` (`n=74`, `G=2` and `G>=1`), `stark_val_k10_scores.npz` (`n=133`, `rank_asc` and `price_asc`).
