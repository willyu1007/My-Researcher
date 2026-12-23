# Architecture

## Context and current state
Paper 1 (`T-163`, Theorem 2) established that single-vector representations ($\gamma_2(X) \le 1$) face a dimension-free width obstruction, whereas multivector max similarity can achieve $G=1, W=0, \gamma_2(M^{(k)}) \ge 2k/3$ in idealized settings. Initial dev/val falsification (`Track B1`, pure CPU) and same-backbone `BAAI/bge-m3` (`568M`) encoding (`Track B2`, Colab L4 `0.61 CU`) are stored in `/Users/yurui/Desktop/phd-compositional-evidence/paper1/v13-aps/` and `v13-aps/bge_m3_pilot/`.

## Settled design and boundaries
- **Split-Stage Sealed Compute**: `remote_encode_bge_m3.py` performs ONE pure-PyTorch `BAAI/bge-m3` forward pass (`AutoModel` + official `colbert_linear.pt` + `sparse_linear.pt`, zero `FlagEmbedding` conflicts) using streaming document-batch scoring and stores compact `float16` per-query-token MaxSim vectors `m_t(q, d)`, learned query-token salience weights `w_t(q)`, `z_dense`, `z_sparse`, and `z_colbert_raw` (`12.1 MB` total across `117,518` unique docs / `173,682` pairs). All aggregation and statistical evaluation run locally on CPU at `0 CU`.
- **Anti-Selection-Bias Evaluation Harness (`eval_bge_m3_pilot.py`)**: Evaluates every same-backbone representation on 6 joint metrics (`AUROC`, `frac(G90>0)`, absolute `Med_W90`/`Med_G90`, common-support paired `W/G90`, 100%-query directional target-vs-late-eligible inversion rate `DirInvRate`, and 5-fold CV `1W CC` / `1W PB` with `Mean_L = H + N_I + N_{P\T}` decomposition + paired bootstrap 95% CIs).
- **Verified Zero-Tuning Baseline (`Sat-Salience-ColBERT`, `M6`)**: Combines `BGE-M3`'s own learned query-token salience $\tilde{w}_t = w_t / \sum_{t'} w_{t'}$ with absolute-threshold upper-tail saturation $\sum_t \tilde{w}_t \phi_\tau(m_t)$ (preserving cross-query calibration $\alpha_q$), achieving `+9.55 pp` (`CC`) / `+8.05 pp` (`PB`, `p<0.0001`) on `STaRK-val (10,30)` and `+6.77 pp` / `+6.02 pp` on `STaRK-val (3,9)` over same-backbone `BGE-M3 Dense` and outperforming 7x larger `Qwen3-Embedding-4B`.

## Open technical unknowns (to settle in Phase 1)
- **`N_I` dominance & Exact-vs-Partial overlap on `WANDS-dev`**: Even after `M6a` cuts common-support `W/G90` by `-82%` (`1.87 -> 0.33`), `MedG90` stays negative (`-0.0322`, `G90+ = 26%`), `N_I = 92.04` accounts for `82%` of `CC_MeanL`, and `M6a` CC gain is flat/non-significant vs `Dense` (while `Qwen3-4B` leads by `+5.6 pp` purely via stronger `AUC 0.851 vs 0.785`).
- **Clinical negation & exclusion failure on `CT21-dev`**: `BGE-M3` token MaxSim loses `-4.77 pp AUROC` vs `BGE-M3 Dense` (`0.6937 vs 0.7414`, `G90+ = 0.00`) because bag-of-tokens MaxSim matches negated patient terms against exclusion criteria.
- **`NullCal-NoisyAND` failure mechanisms**: Per-query z-score normalization destroyed cross-query prevalence calibration (`alpha_q`), and conjunctive `log sigma` over-penalized soft natural-language modifiers (`STaRK CC 0.6662 -> 0.6008`, `WANDS PB 0.6202 -> 0.5815`).
- **Frozen-encoder saturation ceiling**: Because off-the-shelf encoders are trained with unbounded InfoNCE (which rewards pushing easy positives arbitrarily high, inflating $W$), post-hoc inference-time capping only trims the small `N_{P\T}` slice (`+0.1` to `+2.3 pp` over `Salience-ColBERT` on `STaRK-val`) without improving `N_I`. Whether a width-bounded plateau training loss + negation-aware safeguard resolves all three domains remains open.

## Interfaces and contracts
- Frozen dev/val text bundle (`53.95 MB`, SHA-256 `8caac870...`): `/Users/yurui/Desktop/phd-compositional-evidence/paper1/v13-aps/bge_m3_pilot/bundle/bge_m3_dev_bundle.tar.gz`
- Sealed GPU score outputs (`12.1 MB`, verified): `wands_dev_bge_m3.npz` (`f61c14df...`), `ct21_dev_bge_m3.npz` (`5eef0a31...`), `stark_val_bge_m3.npz` (`b118726f...`)
- Evaluation scripts: `run_track_b1_cpu_falsification.py`, `bge_m3_pilot/{prepare_bge_m3_bundle.py,remote_encode_bge_m3.py,run_bge_m3_colab.py,eval_bge_m3_pilot.py}`
