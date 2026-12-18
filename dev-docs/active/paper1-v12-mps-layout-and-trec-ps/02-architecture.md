# Architecture

## Context and current state
Paper 1 (`V11`, `T-162`) resides at `/Users/yurui/Desktop/phd-compositional-evidence/paper1/` and is frozen:
- `manuscript/paper1_sigir.pdf` (`11` pp, `~8.80` body pages on P1–P9 + P10–P11 References `[1]–[52]`, `0` warnings, `0` Overfull boxes; `acmart v2.22`, TeX Live 2024 `pdfTeX 1.40.26`).
- `v11-experiments/` holds sealed Phase 1/2 scripts, `protocol-v11.md`, and pre-unblind manifests. `anonymous-supplement/data/v11/` holds score arrays (`trec_ct_2021_scores.npz`, `trec_ct_2022_scores.npz`, `wands_dev_scores.npz`, `wands_test_scores.npz`, `v11_frozen_fits.json`, `v11_gbdt_trees.npz`).
- `anonymous-artifacts-v11.zip` is `7.41 MB` (`< 10 MB` budget, `2.59 MB` remaining).
- `TREC-CT 2022` and `WANDS-test` are permanently unblinded; `TREC-CT 2021` (`n=74`) and `WANDS-dev` (`n=119`) remain the dev-only splits for Phase 1.

## Settled design and boundaries

### 1. Directory and immutability isolation
- **Strictly read-only (never mutated in `T-163`)**: `v11-experiments/`, `evidence-v11/`, `*-v11*.zip`, `pilot-trec-ct/`, `paper2/`, `paper-order-preserving-fusion/`, `archive/paper1-before-v11-20261217.zip`, and `My-Researcher` app code + foreign `workloads/paper1-clef-tar-order-preservation/code-v3/*`.
- **Snapshot backup**: `archive/paper1-before-v12-20261218.zip` (verbatim `manuscript/` + `anonymous-supplement/`).
- **Phase 1 writable zones (disjoint ownership)**:
  - `paper1/v12-experiments/{mps_methods.py,dev_mps_eval.py,test_mps.py,dev_mps_report.json}` — owned by `neon-pc` (reads only `trec_ct_2021_scores.npz`, `wands_dev_scores.npz`, `v11_frozen_fits.json`, `v11_methods.py`).
  - `paper1/v12-experiments/stage0_trec_ps/` — owned by coordinator (metadata, upstream license files, mechanical Stage-0 scripts, `stage0_report.json`).
  - `paper1/manuscript-v12/` — owned by `carbon-pc` (full copy of `manuscript/` during Phase 1–2; original `manuscript/` stays untouched until Phase 3 promotion).
  - `dev-docs/active/paper1-v12-mps-layout-and-trec-ps/` & `.ai/project/` — owned by coordinator.

### 2. Mundlak Row-Shifted Marginalized Prefix-Survival (`MPS`)
- **Hierarchical generative calibration**:
  - Conditional item probability: `p_{qi}(b) = sigmoid(a * (z_{qi} - zbar_q) + b)` in `(0, 1)`, where `zbar_q` is the query-pool mean semantic score.
  - Shared query random intercept: `B_q | X_q ~ Normal(mu_q, tau^2)`, with `mu_q = beta_0 + beta_1 * zbar_q` (`MPS-4`) or `beta_0 + beta_1 * zbar_q + beta_2 * log M_q` (`MPS-5` / `MPS-5s`).
  - Jointly integrated inclusion probability: `pi_{qi} = E_{B_q}[p_{qi}(B_q) * F_{K-1}(c_i | B_q)]`, evaluated in log-space via `J`-node Gauss–Hermite quadrature (`logsumexp` over weighted nodes, `J = 128` default, convergence checked over `{32, 64, 128, 256}`).
  - Conditional prefix survival `F_{K-1}(c_i | b)` is computed with either `Exact PB` (in-place log-space DP, primary, `O(J M_q K)`) or `Prefix-Poisson` (closed-form log-space Poisson CDF, `O(J M_q K)` vectorized, approximation).
- **Key invariants**:
  - `0 < p_{qi}(b) < 1` at every quadrature node; zero `exp(-mu)` underflow.
  - Budget-uniform Bayes optimality for `E[|S_L ∩ T_q|]` across all `L` simultaneously with zero fusion hyperparameters (parameters are fitted solely by likelihood/moment estimation on dev `(z, y)`, never by grid search over `Recall@30`).
  - Exact target-mass conservation: `sum_i pi_{qi} = E[min(K, sum_i Y_{qi})] <= K` (verified numerically in unit tests).
  - Negative-covariance dominance: `Cov_B(p_i(B), F_i(B)) <= 0 => E[p_i F_i] <= E[p_i] E[F_i]`.
  - Continuous limit: as `tau -> 0`, `MPS` reduces to plug-in `Prefix-Survival`.
- **Locked primary specification (`2026-12-18`)**: **`GLMM-MPS-5s-EB (pair, Exact PB, J=128)`** (stateless 21-node AGHQ marginal GLMM MLE + closed-form positive-part LRT profile-curvature EB shrinkage on standardized `log M_q` only, never penalizing `zbar_q`, joint penalized refit; paired with `Prefix-Poisson` approximation and mandatory `GLMM-MPS-4` secondary ablation).

### 3. Restructured 9-page manuscript layout (`manuscript-v12/`)
- Target `8.80–8.85` non-reference pages (`<= 9` hard limit), `acmart v2.22`, `SOURCE_DATE_EPOCH=1797206400 FORCE_SOURCE_DATE=1` for deterministic builds.
- Section order: `§1` Intro (+ single-column `Fig 1` 6-item concrete example `K=2, L=3`) → `§2` Problem Model & Prefix Crowd-Out (`Prop 1`, `Cor 1.1`) → `§3` Constructive Stage-1.5 Ranking (`Prefix-Survival`, `MPS`, negative-covariance & mass-conservation proposition, 8–10 line `Algorithm 1`, `L_min` bridge) → `§4` Representational Lower Bounds under Over-Fetching (`Theorem 1`, `Theorem 2` tightened 100% self-contained 4-step proof, single-column quartic `Fig 2`) → `§5` Experimental Design & Evidence Layering → `§6` Empirical Results (`Table 1`, anchored `Fig 3`, mechanism ablations, `Type A3`, wind tunnels, `U20`, latency) → `§7` Related Work → `§8` Deployment Guidelines, Limitations & Conclusion → `References`.
- `Fig 3` (original `Fig 2`) is placed in the LaTeX source before the P7→P8 page overflow so it anchors on P7/P8 adjacent to `§6.2` instead of floating to P9.

### 4. Three-tier evidence layering & `Type A3` Stage-0 contract
- `V11` `CT22` / `WANDS-test`: `pre-registered confirmatory` (unchanged).
- `V12` `CT22` / `WANDS-test`: `post-diagnostic locked-rule retrospective extension`.
- `Type A3` (`TREC Product Search 2023+2024 + ESCI-S` primary, `2025 001–050` separate external): `prospective held-out evaluation`. Corpus & `ESCI-S` metadata are `Apache-2.0`; NIST qrels/topics have separate NIST provenance (public zip ships score-only `.npz`, zero raw grades). Value-level sanitizer (`sanitize_trec_ps.py`, `4d7db32d...`, pre-encoding patch r2 replacing `558ff373...`; `test_sanitize_trec_ps.py` `6/6 OK`) strips scraped Amazon product-details bullets and inline rating/star/BSR/ASIN/price/stars-and-up strings into frozen `trec_ps_clean_serialized.jsonl.gz` (`7953a9e5...`, replacing `07c46956...`, `85,429,229 B`, `0/113,847` residual hard hits across all 14 hard patterns, `0` empty docs). Approved `P1-1` amendment qualifies queries by `|Grade >= 2| >= 10, |I_q| >= 1, M_q > 30` (`n = 157` on `2023+2024`, retaining `grade == 3` `n = 71` sensitivity); approved `P1-2` locks **`Option S2`** primary (`WANDS-dev 119 -> TREC-PS 2023+2024 157`, 3-origin-group stratified 20k bootstrap `PCG64(20261218)`) with `S1` stratified 5-fold OOF as principal secondary and exhaustive 4-row Gate C (`>= 2.0 pp` `CT22` guard).
- **Phase 2 execution & empirical boundary (`2026-12-18`)**: Because a single-session Colab `L4` run dropped at `~52 min`, encoding was executed via 8 deterministic length-balanced contiguous shards (`run_v12_remote_gpu.py`, 4 retained successful `NVIDIA L4` sessions rotated at 2 shards/session, `homogeneous_gpu = true`, bit-identical shared `q_emb.npz` `51bb841e...`, `3/68,379` truncated at `8192` tokens max `12,831`) and verified-merged locally (`89,212/89,212` pairs, `0` missing/dup/NaN). Primary `S2` triggered **Gate C Order 1 (`V11-polished fallback`)** (`+1.97 pp`, 95% CI `[-1.21, +5.22]`, `-4.84 pp` vs `Tuned CC`), while all 5 in-domain panels (`CT22 G=2/G>=1`, `WANDS-test pop/rating`, `TREC-PS S1`) strongly beat `V11 Exact PB` (`+1.60` to `+15.53 pp`). Post-hoc first-principles audits (`neon-pc` + `gpt-6.3-astra`) traced the `S2 2023` (`-3.60 pp`) and `S3 2023->2024` (`-20.29 pp`) misses to unmodeled within-query score dispersion (`within_z_sd` Jensen shift: `0.0565` in `WANDS-dev` vs `0.1592` in `2023` vs `0.0815` in `2024`) and cross-year prevalence/pool-size reversal (`beta_2 = +2.454` vs `-1.080`), with zero implementation bugs.
