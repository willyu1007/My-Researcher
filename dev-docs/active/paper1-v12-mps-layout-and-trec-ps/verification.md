# Verification

## Evidence

| Claim / reference | Check / procedure | Latest result | Baseline / source | Evidence / limitation |
|---|---|---|---|---|
| Repository governance clean before task open | `node .ai/scripts/ctl-project-governance.mjs lint` and duplicate query for `paper1` / `prefix-survival` | passed | `/Volumes/DataDisk/Project/My-Researcher` `main` `e3cf9448` (`2026-12-18`); foreign `workloads/paper1-clef-tar-order-preservation/code-v3/*` untouched | Only `T-162` (`done`) matched; zero conflicts |
| `V11` pre-`V12` snapshot backup (`v12-phase1-backup-and-isolation`, partial) | `zip -qr archive/paper1-before-v12-20261218.zip manuscript anonymous-supplement -x '*.DS_Store'` + `unzip -tq` + `shasum -a 256` | passed | `2026-12-18`, `15M` archive; `manuscript/paper1_sigir.pdf` `22ba4c20...`, `anonymous-artifacts-v11.zip` `40d27ccb...`, `paper1-source-v11.zip` `59c4deb3...`, `anonymous-supplement-v11.zip` `1fc776ad...` all match `T-162` locked digests | Backup SHA-256 `290e0e9dae4019dfab67a25842ec5cac2bb2027496a27ca014c9818211f3ae0a`; isolated `manuscript-v12/` copy created |

## Outstanding verification

- **`v12-phase1-backup-and-isolation`** — Prove `archive/paper1-before-v12-20261218.zip` archives `manuscript/` and `anonymous-supplement/` losslessly (`unzip -tq` exits `0`, SHA-256 recorded) and `v11-experiments/` / `evidence-v11/` / `pilot-trec-ct/` / `paper2/` remain byte-identical after Phase 1. Condition: immediate (Phase 1). Owner: this task.
- **`v12-phase1-dev-mps-gate-a`** — Prove `test_mps.py` passes (mass conservation `<= K`, `tau -> 0` limit, log-space finiteness, zero outer-validation label flow, quadrature convergence `J ∈ {32, 64, 128, 256}`) and `dev_mps_eval.py` evaluates `MPS-4`, `MPS-5`, `MPS-5s`, and true marginal `GLMM MLE` across 20 deterministic seeds + exact `V11 outer_5folds` on `wands_dev` and `ct21` only (zero access to `wands_test` / `trec_ct_2022`), producing `dev_mps_report.json` with `Survival Brier`, 4 mechanism ablations, latency, and OOF vs in-sample dispersion parity. Condition: immediate (Phase 1). Owner: this task.
- **`v12-phase1-trec-ps-stage0-gate-b`** — Prove pure mechanical Stage-0 (zero model scoring) inspects upstream licenses, `ESCI-S` `ratings`/`stars` coverage (`>= 90%`), 2023/2024 label consistency and deduplication, leakage-field stripping, `N_qual` (`>= 100` target), and projected `< 10 MB` public zip budget, writing `stage0_report.json` and locking the deterministic split or fallback branch. Condition: immediate (Phase 1, network access to NIST/HF/GitHub). Owner: this task.
- **`v12-phase1-tex-skeleton-compile`** — Prove isolated `manuscript-v12/paper1_sigir.pdf` compiles cleanly on TeX Live 2024 (`acmart v2.22`, `0` warnings, `0` Overfull boxes, `8.80–8.85` non-reference body pages) with method on P3, tightened self-contained `Theorem 1 + 2` in `§4`, preliminary `Fig 1` / `Fig 2` / `Algorithm 1`, and `Fig 3` anchored adjacent to `§6.2` (not floating to P9). Condition: immediate (Phase 1). Owner: this task.
- **`v12-phase1-astra-gate-audit`** — Prove `gpt-6.3-astra` (`xhigh`, read-only) audits Phase 1 Gate A/B outputs, `manuscript-v12/` compiled PDF, `Theorem 2` self-containedness, and draft `protocol-v12.md` before Phase 2 authorization. Condition: after Tracks A–C complete (Phase 1). Owner: this task.
- **`v12-phase2-manifest-and-eval`** *(provisional)* — Prove `pre_unblind_manifest_v12.json` is sealed before single-shot prospective evaluation on `Type A3` and post-diagnostic replay on `CT22` / `WANDS-test`, with Colab VM verified stopped at `0.00/hr` (if used) and Gate C recorded by `2027-01-05`. Condition: Phase 1 closed + explicit user Phase 2 authorization. Owner: this task.
- **`v12-phase3-release-and-final-audit`** *(provisional)* — Prove promoted submission package (`V12`, `V12-lite`, or `V11-polished`) meets `<= 9` non-reference pages, `< 10 MB` public zip, zero identity/grade/timezone leaks, deterministic `replay.py`, all five `T-161` obligations, and unanimous heterogeneous auditor `PASS`. Condition: Phase 2 closed + explicit user Phase 3 authorization. Owner: this task.

## Deployment changes

None (Phase 1 is strictly local and isolated; external `anonymous.4open.science` mirror remains at `V10` until separate explicit authorization).
