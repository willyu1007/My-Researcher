# Verification

## Evidence

| Claim / reference | Check / procedure | Latest result | Baseline / source | Evidence / limitation |
|---|---|---|---|---|
| `V10.1` pre-redesign manuscript & supplement baseline | `check_source.sh`, `verify_local.py` (`22/22`), `16/16` deliverables, `57/57` evidence checksums, `153/153` supplement checksums, `V10` restoration (`16/16`) | passed | `paper1_sigir.tex` `af55951e...`, `paper1_sigir.pdf` `1e6a78f0...` (TeX Live 2024 `pdfTeX 1.40.26`, `10` pages, `0` warnings/overfulls), 2026-12-17 | `~/Desktop/phd-compositional-evidence/paper1/evidence-v10p1/` |
| `TREC-CT` `Stage-0` corpus seal & `2021` frozen `Qwen3-Embedding-4B` scores | `test_trec_ct_pilot.py` (`6/6`), `prepare_trec_ct_bundle.py`, Colab L4 `run_trec_ct_remote.py` (`4.10 CU`, VM stopped `0.00/hr`), `evaluate_trec_ct_local.py` | passed | `trec_ct_frozen_input.tar.gz` `339b74b5...`, `ClinicalTrials.2021-04-27.part1..5.zip` (`48,714` trials, `0` missing `<study_first_posted>`), `scores_2021.npz` `a23d270f...`, 2026-12-17 | `~/Desktop/phd-compositional-evidence/paper1/pilot-trec-ct/`; `2022` trial-document scoring remains unopened |
| `v11-phase1-protocol-and-dual-consensus` (`D1`) | 3-round dual-subagent adversarial & delta review (`gpt-6.3-astra` Max/High + `Gemini 4 Neon` Extra High `#31, #33, #35`), researcher `G1-A` confirmation, and `ctl-project-governance.mjs lint --task T-162` | passed | `protocol-v11.md` (`v11.0-final`, SHA-256 `5947fd8219c7db7903ab4d3dde842a23c8e4fdba67369187b70cb69d9ad1116b`), 2026-12-17 | Unanimous `PHASE 1 CONSENSUS: READY` on identical SHA-256 prior to any `WANDS` download or `TREC-CT 2022` trial scoring; `paper2/` (`818b9a95...`) and `pilot-trec-ct/` (`339b74b5...`, `a0192f0f...`) verified untouched |

## Outstanding verification

- `v11-phase2-wands-stage0-and-eval`:
  - **Behavior to prove & qualification**: `wayfair/WANDS` (`3b74dcf4ba29ab8ff3e6a50b5b09fc627cb882b5`) raw SHA-256s, UTF-8 `sep='\t'` parsing, first-occurrence deduplication, rating-excluded product text byte-invariance test, and global `480 -> 240/240` raw split pass unit tests; `WANDS-dev` is scored first and checked against non-circular `WG1` ($n_{\mathrm{dev}} \ge 100$), `WG2` (`AUROC >= 0.70` and `Exact vs Partial >= 0.60`), and `WG3` (`Primary-only R@30 <= 0.85`); if `PASS`, `pre_unblind_manifest.json` is sealed and `WANDS-test` is scored/evaluated once; if `FAIL`, `WANDS-test` remains unopened.
  - **Condition to run**: Phase 2, after `v11-phase1-protocol-and-dual-consensus` closes.
  - **Owner**: `T-162`.
- `v11-phase2-trec-ct-2022-blind-eval`:
  - **Behavior to prove & qualification**: Under confirmed `G1`, 5-pair `2021` canary check matches `scores_2021.npz` (`< 1e-3`), `pilot-trec-ct/` (`339b74b5...`, `a0192f0f...`) and `paper2/` remain byte-unchanged, unit-tested output allowlist blocks any `2022` `A21` / topical `top-50` / clause / text output, `pre_unblind_manifest.json` locks `2021`-fitted parameters/models prior to `2022` evaluation, and single-shot `TREC-CT 2022` (`50` topics) results pass dual-agent numeric audit.
  - **Condition to run**: Phase 2, after `v11-phase1-protocol-and-dual-consensus` closes (and per `G1` schedule).
  - **Owner**: `T-162`.
- `v11-phase2-windtunnel-u20-and-latency`:
  - **Behavior to prove & qualification**: Deterministic local replay reproduces `CLEF` / `TREC-COVID Rule B` controlled wind-tunnel anchors (`58/72 vs 19/72`, `72/72 -> 29/72`, $\gamma_2$ certificates, `383.46×` median `RRF-60` ratio, $L_{\mathrm{worst}}$ curve), zero-residual `Proposition 4` `U20` decomposition (`43` positive-IDCG `Rule B` topics / `129` lists + `CLEF` human judgments), and single-thread Apple Silicon CPU latency benchmarks (`M = 500, 5000`).
  - **Condition to run**: Phase 2, after `v11-phase1-protocol-and-dual-consensus` closes.
  - **Owner**: `T-162`.
- `v11-phase2-colab-zero-idle-waste`:
  - **Behavior to prove & qualification**: Immediately upon downloading Phase 2 `.npz` score archives (or upon `Stage-0` abort), `colab stop` terminates the remote GPU VM and `colab sessions` + `colab usage` confirm `0` active sessions (`0.00/hr` burn rate).
  - **Condition to run**: Phase 2, immediately following remote Colab GPU execution.
  - **Owner**: `T-162`.
- `v11-phase3-manuscript-and-proofs`:
  - **Behavior to prove & qualification**: `archive/paper1-before-v11-20261217.zip` restores `V10.1` `manuscript/` and `anonymous-supplement/` into an isolated directory matching `16/16` deliverables and `153/153` supplement hashes; early layout skeleton check and final `manuscript/paper1_sigir.pdf` compile on TeX Live 2024 (`acmart v2.22`, `[sigconf,natbib,anonymous]`, CCS concepts & keywords) in `<= 8.95` non-reference pages (`0` warnings, `0` Overfull boxes, zero post-page-9 appendix) with 100% self-contained core proofs.
  - **Condition to run**: Phase 3, after Phase 2 verification items close.
  - **Owner**: `T-162`.
- `v11-phase3-cleanroom-repro-and-blind-hygiene`:
  - **Behavior to prove & qualification**: `evidence-v11/` (`check_source.sh`, `verify_local.py`), clean-`/tmp` `replay.py` regenerating all `.tex` tables byte-identically from derived `.npz` score arrays, `anonymous-artifacts-v11.zip` (`< 10 MB`, including both `theorem31_proof_note.pdf` and `paper1_sigir_appendix.pdf` plus explicit `DATA-SOURCES.md` redistribution constraints), and double-blind scans all exit `0`.
  - **Condition to run**: Phase 3, after `v11-phase3-manuscript-and-proofs`.
  - **Owner**: `T-162`.
- `v11-phase3-dual-agent-final-audit`:
  - **Behavior to prove & qualification**: Independent cold-read audits by `gpt-6.3-astra` and `Gemini 4 Neon` Extra High verify mathematical proofs, code-to-table parity, pre-registration compliance, all five `T-161` scientific review obligations, and double-blind hygiene, both returning `FINAL VERIFICATION: PASS` within `<= 4` rounds.
  - **Condition to run**: Phase 3, after `v11-phase3-cleanroom-repro-and-blind-hygiene`.
  - **Owner**: `T-162`.

## Deployment changes

- None
