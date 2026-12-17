# Roadmap

## Scope and constraints

### In scope
- Redesign Paper 1 (`~/Desktop/phd-compositional-evidence/paper1/`) from `V10.1` (*Foundations + Diagnostic*) to `V11` (*Problem-Driven Real-Application System + Foundations + Constructive Stage-1.5 Algorithm*) for SIGIR 2027 Full Papers (*Search and Ranking* track).
- Formalize the 3-tier retrieval architecture (`Stage 1` candidate pool ordered by prescribed external primary sort $c_d$ $\to$ `Stage 1.5` one-shot non-adaptive selection of $L$ candidates using calibrated semantic probability $p_d$ $\to$ `Stage 2` expensive high-precision semantic verifier returning verified survivors sorted by $c_d$).
- Establish the self-contained theoretical spine in service of the real retrieval bottleneck:
  1. Finite-budget `Theorem 1` crowd-out decomposition $L_{\min} = h_q + N_I + N_{P\setminus T}$ and `Corollary 1.1` (`RRF` rank-domain $\frac{W_r}{G_r} = \frac{(H-1)(k_0+H+1)}{k_0+1}$ analytical `383.46×` median CLEF ratio and verified $M=430$ `AUROC = 1.0 -> RRF-60 Recall@20 = Recall@30 = Recall@40 = 0` witness vs `Recall@10 = 1.0` for `Prefix-Survival` under concentrated posteriors $p_i \le 10^{-4}, p_e \ge 1-10^{-4}$);
  2. `Over-fetching Theorem 2` proving a **dimension-free relative width-to-gap lower bound** $\rho_{1/2}^{(b)}(k) = \frac{5\sqrt{3}-3}{72}k + O(1)$ under $\gamma_2(X) \le 1$ (holding in **any unrestricted embedding dimension**) for every over-fetch exception budget $b = o(k^{-1} r^{-k})$ with $r = \frac{6+\sqrt{3}}{9}$ (including every polynomial $b(k)$ and conservative $b = o(N^{0.0795})$);
  3. `Proposition 3` establishing log-space `Prefix-Survival` (`Exact PB` $O(M_q K)$ maximizing expected recovered target count $\mathbb{E}[|S_L \cap T_q|]$ across all budgets $L$ under independent posteriors, together with its closed-form Poisson approximation `Prefix-Poisson` $O(M_q)$ for fixed $K$, both with zero fusion hyperparameters; crediting `Hua, Pei & Lin, VLDBJ 2011` and `Zhang & Chomicki, 2008`) plus the realization-level $L_{\min}$–$\mathrm{Recall}@L$ tail-sum bridge;
  4. `Proposition 4` establishing the exact two-sided post-filtered utility decomposition (`Signed Slot-Fill Change + Eligible Replacement`) for `U20`.
- Execute non-circular, pre-registered confirmatory evaluations in isolated `paper1/v11-experiments/` across:
  1. **Biomedical clinical trial recruitment (`TREC-CT 2021 -> 2022`, governed by Decision `G1`)**: official ClinicalTrials.gov `<study_first_posted>` (`Newest First`) joined from `ClinicalTrials.2021-04-27.part1..5.zip` × pinned `Qwen/Qwen3-Embedding-4B@5cf2132abc99` `m_sem` (`74` 2021 dev topics with strict nested 5×4 cross-fitting $\to$ single-shot blind test on `50` 2022 topics after `pre_unblind_manifest.json` seal).
  2. **Non-medical e-commerce product search (`WANDS`, commit `3b74dcf4ba29ab8ff3e6a50b5b09fc627cb882b5`, MIT License)**: Wayfair `rating_count` popularity proxy × pinned `Qwen/Qwen3-Embedding-4B@5cf2132abc99` (`480` raw queries split deterministically `240 raw dev / 240 raw test` before qualification; two-stage fail-closed `Stage-0` check `WG1–WG3` executed on `WANDS-dev` before encoding/opening `WANDS-test`).
  3. **Controlled zero-noise mechanism wind tunnels & human-utility audit (`CLEF 2017 TAR` & `TREC-COVID Rule B`)**: reproducing `V10.1` anchors (`58/72 vs 19/72` at $L=20$, `72/72 -> 29/72` at `0.8%` width, $\gamma_2$ SDP certificates, $L_{\mathrm{worst}}$ curve) and `Rule B` `43`-topic / `129`-list `U20` decomposition.
- Evaluate the 12-row main-table lineup (2 endpoints + 8 competitive baselines across 4 families + 2 `Prefix-Survival` rows) under the locked single-deployed-ranking protocol (`R@20/30/50, C@30, Mean L` in main `table*`; full 7 columns, CIs, and 20 supplementary/ablation entries `S1–S20` under dev-tuned per-metric stress testing in `paper1_sigir_appendix.pdf`).

### Out of scope
- Any modification to `My-Researcher` application source code (`apps/`, `packages/`, `prisma/`, `.ai/llm/`).
- Any mutation of sealed `paper1/pilot-trec-ct/`, `paper1/evidence-v10/`, `paper1/evidence-v10p1/`, `paper1/*-v10*.zip`, or `paper2/`.
- Computing, logging, or exporting `TREC-CT 2022` `A21(g2 vs g1)`, topical `top-50` `g2/g1` counts, clause diagnostics, or trial texts, or propagating `2022` score arrays into `pilot-trec-ct/` or `paper2/`.
- Pushing to the external `anonymous.4open.science` underlying GitHub repository without explicit separate user authorization.

### Constraints and dependencies
- **SIGIR 2027 hard venue rules**: `acmart v2.22` (`\documentclass[sigconf,natbib,anonymous]{acmart}`), CCS concepts & keywords, `<= 9` non-reference body pages (`<= 8.90–8.95` target on TeX Live 2024), zero post-page-9 in-paper appendix, 100% self-contained core proofs, double-blind zero-leak compliance, and explicit `DATA-SOURCES.md` redistribution constraints.
- **Colab GPU compute discipline (`colab-gpu-experiment`)**: Separate `WANDS-dev` gate scoring from `WANDS-test` scoring so a failed `Stage-0` gate prevents test scoring; stop Colab VM immediately after downloading `.npz` archives and verify `0` active sessions (`0.00/hr`).
- **Dual-subagent consensus loop**: Every phase requires pre-execution consensus on the exact locked digest and post-execution verification by both `gpt-6.3-astra` and `Gemini 4 Neon` Extra High (`<= 4` review rounds under frozen criteria).

## Decision alignment

| Decision question | Options / tradeoffs | Current direction | Status | Owner / required confirmation | Closure evidence | Consequences |
|---|---|---|---|---|---|---|
| Paper 1 strategic positioning & narrative arc | A: Keep `V10.1` diagnostic paper; B: Problem-driven 3-tier retrieval narrative (`Stage 1 -> Stage 1.5 -> Stage 2`) motivating constructive `Prefix-Survival` | **Option B**: Problem-driven real-application narrative backed by self-contained theory and constructive Stage-1.5 solution | decided | Researcher | User confirmation 2026-12-17 | Eliminates SIGIR #1 diagnostic-only rejection risk while retaining mathematical rigor |
| Constructive Stage-1.5 method & novelty boundary | A: 1D `Clamped`; B: Claim novel DP; C: Log-space `Prefix-Survival` family (`Exact PB` maximizing $\mathbb{E}[|S_L \cap T_q|]$ + closed-form `Prefix-Poisson` approximation) with explicit `Hua, Pei & Lin (VLDBJ 2011)` & `Zhang & Chomicki (2008)` attribution | **Option C**: `Prefix-Survival` family (`Prefix-Poisson` & `Exact PB`), zero fusion hyperparameters, explicit uncertain-DB attribution | decided | Researcher | Converged 26-method CV audit + user approval 2026-12-17 | Avoids prior-art collision, prevents log-underflow, and highlights single-ranking cross-budget stability |
| Main-table baseline adequacy & deployment evaluation protocol | A: 3 baselines; B: 12 main-table rows (2 endpoints + 8 comparators across 4 paradigms + 2 `Prefix-Survival`) under locked single-deployed-ranking (`R@20/30/50, C@30, Mean L` in main `table*`) + 20-entry (`S1–S20`) dev-tuned per-metric supplement | **Option B**: 12-row main table under strict nested inner cross-fitting + full 7-column & 20-entry per-metric supplement | decided | Researcher | Dual-agent Phase 1 audit + user approval 2026-12-17 | Preempts Reviewer #2 objections while fitting cleanly inside `<= 8.90` pages |
| Multi-scenario experimental matrix & `WANDS` `Stage-0` contract | A: Biomedical-only; B: Add MIT-licensed `WANDS` (`3b74dcf4...`, `480 -> 240/240` raw alternating split before qualification) gated by two-stage fail-closed `Stage-0` (`WG1` $n_{\mathrm{dev}} \ge 100$, `WG2` `AUROC >= 0.70 / 0.60`, `WG3` `Primary R@30 <= 0.85`) | **Option B**: 4 functional experiment types (`Types A–D`) with fail-closed `WANDS Stage-0` gate before test encoding | decided | Researcher | Dual-agent Phase 1 audit + user approval 2026-12-17 | Adds non-medical e-commerce domain without risking test-label peeking or encoder shopping |
| **`G1`: Cross-paper `TREC-CT 2022` coordination with Paper 2 (`T-160` Anchor A)** | **Option G1-A (Recommended for SIGIR Jan 14 deadline)**: Authorize shared public-benchmark use of `TREC-CT 2021 -> 2022` across orthogonal stages (Paper 1 = Stage-1.5 `<study_first_posted>` selection; Paper 2 = Stage-2 topical `top-50` clause-anchored LLM verifier) with immediate Phase 2B execution inside `v11-experiments/` (`pilot-trec-ct/` & `paper2/` 100% read-only, zero `2022` `A21` / `top-50` / clause / text output, zero propagation into `T-160`); **Option G1-B**: Defer `TREC-CT 2022` until `T-160` Stage-2 lock | **Option G1-A** (`T-162`-isolated immediate execution; `paper2/` untouched) | decided | Researcher | Explicit user selection 2026-12-17 (`G1-A（仅限 T-162 隔离执行）` + `T-162` plan approval) | Unblocks final dual-agent digest sign-off on `protocol-v11.md` (`v11.0-final`) and full Phase 2A+2B+3 execution |
| Project Hub Feature placement | Map to product Feature vs keep on `F-000` matching `T-155` | Keep on `F-000` | decided | Researcher | Repository convention (`T-155` on `F-000`) | Clean tracking of external Paper 1 artifacts |

### Assumptions

| Assumption | Risk if wrong | Validation |
|---|---|---|
| Zero-shot `Qwen/Qwen3-Embedding-4B@5cf2132abc99` passes `WG1 ∧ WG2 ∧ WG3` on `WANDS-dev` | Hard-negative `Partial` products or saturated `rating_count` could trigger `Stage-0` stop | Confirmed in Phase 2 (`WG1`: `n_dev = 119 >= 100`, `WG2`: `AUROC_all = 0.8506 >= 0.70` and `AUROC_part = 0.7902 >= 0.60`, `WG3`: `Primary R@30 = 0.5933 <= 0.85` -> `stage0_passed = true`) |
| Compact 5-metric main `table*` (`R@20/30/50, C@30, Mean L`) + self-contained proofs fit in `<= 8.90` pages on TeX Live 2024 | Page-10 body spillover under `pdfTeX 1.40.26` | Confirmed in Phase 3 (`manuscript/paper1_sigir.pdf` `22ba4c20...` compiles in `~8.80` body pages on Pages 1–9 + Pages 10–11 References `[1]–[52]`, `0` warnings, `0` Overfull boxes) |

## Task relationships

| Task | Relationship from this task | Owned boundary / exchanged contract | Coordination condition |
|---|---|---|---|
| T-155 | derived-from | `T-155` owns historical R42–R66 discovery and earlier Paper 1 `v2/v3` milestones; `T-162` owns the SIGIR 2027 `V11` redesign | Preserve all frozen historical artifacts recorded in `T-155` untouched |
| T-159 | depends-on | Hardened empirical-validity and negative-result disclosure principles | Full-pool evaluation, nested inner cross-fitting, and verbatim dense-regime trade-off disclosure |
| T-160 | sibling | `T-160` (Phase 4) owns Paper 2 (`P516` Anchor A: Stage-2 decomposed clause-anchored LLM verifier on topical `top-50` `g2 vs g1`), which currently declares `TREC-CT` absent from Paper 1 and holds `2022` sealed until Stage-2 pre-registration | Governed by Decision **`G1`**: keep `pilot-trec-ct/` (`339b74b5...`, `a0192f0f...`) and `paper2/` 100% read-only; prohibit `2022` `A21` / `top-50` / trial-text outputs in `V11`; sync `T-160`'s 3 overlap-note lines only if user explicitly requests |

## Implementation plan

### Phase 1 — Pre-Registered `V11` Protocol Freeze & Dual-Agent Consensus
- Outcome: Reconciled `protocol-v11.md` (`v11.0-final`) incorporating all mathematical, numerical, leakage, `WANDS`, and cross-paper safeguards, confirmed researcher disposition `G1-A`, unanimous `PHASE 1 CONSENSUS: READY` sign-off from both `gpt-6.3-astra` and `Gemini 4 Neon` Extra High on the identical final file digest, and a committed `T-162` planning checkpoint.
- Approach: Apply all converged technical fixes from Round-1/Round-2 dual-agent audits (`M1–M4`, `E1–E2`, `W1`, `T1`, `L1`, `[P1-1]–[P1-8]`) and researcher decision `G1-A`, verify final digest sign-off with `gpt-6.3-astra` and `neon-pc` on the identical `protocol-v11.md`, record `protocol-v11.md.sha256`, and commit `T-162`.
- Planned changes:
  1. Reconcile `protocol-v11.md` (`v11.0-final`) and `T-162` bundle documents with all mathematical/empirical/governance audit fixes and `G1-A`.
  2. Record researcher's `G1` answer, verify final digest sign-off with both subagents, write `protocol-v11.md.sha256`, set `Kickoff: ready`, and create the `T-162` git checkpoint.
- Affected boundaries / entry points: `dev-docs/active/paper1-v11-prefix-survival-multi-domain-redesign/`, `.ai/project/`, `~/Desktop/phd-compositional-evidence/paper1/v11-experiments/protocol-v11.md`.
- Dependencies: Researcher disposition on Decision `G1`.
- Exit criteria: `ctl-project-governance.mjs lint --task T-162` passes; `G1` is `decided`; both `gpt-6.3-astra` and `neon-pc` issue `READY` on the identical final `protocol-v11.md` SHA-256; `T-162` planning checkpoint is committed.
- Verification: `v11-phase1-protocol-and-dual-consensus` (passed: `protocol-v11.md` `5947fd8219c7db7903ab4d3dde842a23c8e4fdba67369187b70cb69d9ad1116b`, unanimous `PHASE 1 CONSENSUS: READY` by `gpt-6.3-astra` and `Gemini 4 Neon` Extra High, 2026-12-17). **Phase 1 closed**.
- Recovery: Additive task bundle and `protocol-v11.md`; `V10.1`, `pilot-trec-ct/`, and `paper2/` remain untouched.

### Phase 2 — Pre-Registered Confirmatory Experiments (`WANDS` & `TREC-CT 2022` + Wind Tunnels)
- Outcome: Unit-tested `V11` pipeline, `pre_unblind_manifest.json` SHA-256 lock prior to test unblinding, `0.00/hr` verified Colab L4 `.npz` score archives, and audited confirmatory JSON/table outputs for `WANDS` (gated by `WG1–WG3`), `TREC-CT 2021 -> 2022` (per `G1`), and `CLEF` / `TREC-COVID Rule B` wind-tunnel + `U20` + CPU latency benchmarks.
- Approach: Implement and unit-test dedicated `V11` preparation, two-stage Colab scoring, pre-unblinding seal, and local evaluation scripts under `paper1/v11-experiments/`; score `WANDS-dev` first and enforce `WG1–WG3` before any `WANDS-test` encoding/evaluation; verify 5-pair `2021` canary parity (`< 1e-3`) and enforce the `T-160` output allowlist on `TREC-CT 2022`; seal `pre_unblind_manifest.json` before unblinding test splits; verify `0.00/hr` Colab stop and audit all numbers with both subagents.
- Planned changes:
  1. Build and pass unit tests (`test_v11_pipeline.py`) covering log-space `Exact PB` / `Prefix-Poisson`, `Proposition 4` signed slot-fill identity (`0` residual), `Corollary 1.1` $M=430$ witness, strict nested 5×4 cross-fitting (asserting zero outer-validation label flow), `WANDS` rating-perturbation text byte-invariance, and `TREC-CT 2022` prohibited-metric allowlist.
  2. Run `prepare_wands_bundle.py` (pinned commit `3b74dcf4ba29ab8ff3e6a50b5b09fc627cb882b5`) and Colab L4 scoring (`WANDS-dev` $\to$ automated `WG1–WG3` gate $\to$ conditional `WANDS-test`, plus `TREC-CT 2022` per `G1`), download derived `.npz` scores, immediately `colab stop`, and verify `0.00/hr`.
  3. Fit dev parameters/models, freeze `pre_unblind_manifest.json`, run single-shot blind test evaluations + `CLEF`/`Rule B`/`U20`/CPU benchmarks (`evaluate_v11_all.py`), and obtain dual-subagent numeric verification.
- Affected boundaries / entry points: `~/Desktop/phd-compositional-evidence/paper1/v11-experiments/` only (`pilot-trec-ct/`, `evidence-v5/`, `evidence-v10p1/`, `paper2/` strictly read-only).
- Dependencies: Phase 1 closed (`v11-phase1-protocol-and-dual-consensus`).
- Exit criteria: Unit tests pass; `pre_unblind_manifest.json` sealed prior to test evaluation; Colab VM stopped (`0.00/hr`); `pilot-trec-ct/` SHA-256 digests unchanged; all scheduled Phase 2 verification items pass (accommodating lawful `WANDS Stage-0` stop if `WG1–WG3` fails).
- Verification: `v11-phase2-wands-stage0-and-eval` (passed), `v11-phase2-trec-ct-2022-blind-eval` (passed), `v11-phase2-windtunnel-u20-and-latency` (passed), `v11-phase2-colab-zero-idle-waste` (passed). Unanimous `PHASE 2 AUDIT: PASS` from `gpt-6.3-astra` and `Gemini 4 Neon` Extra High (`2026-12-17`). **Phase 2 closed**.
- Recovery: Isolated in `paper1/v11-experiments/`; `V10.1` and `pilot-trec-ct/` remain untouched (noting honestly that once blind test metrics are unblinded, rollback restores `V10.1` deliverables rather than test blindness).

### Phase 3 — 9-Page Problem-Driven `V11` Manuscript, `evidence-v11` Suite & Dual-Agent Final Audit
- Outcome: Submission-ready `V11` SIGIR 2027 package (`manuscript/paper1_sigir.pdf` `<= 8.95` body pages + references, `theorem31_proof_note.pdf`, `paper1_sigir_appendix.pdf`, `paper1-source-v11.zip`, `anonymous-supplement-v11.zip`, `anonymous-artifacts-v11.zip` containing both supplement PDFs `< 10 MB`, and `evidence-v11/`), verified `V10.1` full archive restoration, and unanimous `FINAL VERIFICATION: PASS` from `gpt-6.3-astra` and `Gemini 4 Neon` Extra High.
- Approach: Archive `V10.1` (`manuscript/` + `anonymous-supplement/`) and verify clean restoration against `16/16` deliverables and `153/153` supplement hashes first; run an early TeX Live 2024 layout skeleton gate (`<= 8.90` body pages); complete deterministic `replay.py` + manuscript/supplement rewrite + `DATA-SOURCES.md` redistribution constraints; run `evidence-v11` verification and dual-agent cold-read audit.
- Planned changes:
  1. Create `archive/paper1-before-v11-20261217.zip` (`manuscript/` + `anonymous-supplement/`) and verify byte-exact restoration into a temporary directory against all `16/16` `V10.1` deliverables and `153/153` supplement checksums.
  2. Run early TeX Live 2024 layout skeleton compile check, then complete `manuscript/paper1_sigir.tex`, `manuscript/paper1_refs.bib`, `theorem31_proof_note.tex`, `paper1_sigir_appendix.tex`, `DATA-SOURCES.md`, and `anonymous-supplement/scripts/replay.py`.
  3. Build `*-v11.zip` packages (including both supplement PDFs in `anonymous-artifacts-v11.zip` `< 10 MB`), run `evidence-v11/` (`check_source.sh` + `verify_local.py` + clean-`/tmp` `replay.py`), sync Desktop tracking docs, and complete dual-subagent cold-read audit (`<= 4` rounds).
- Affected boundaries / entry points: `~/Desktop/phd-compositional-evidence/paper1/{archive,manuscript,anonymous-supplement,evidence-v11,*-v11.zip}`, `~/Desktop/paper1-进度与后续规划-20261216.md`, `~/Desktop/html-communication/paper1-submission/index.html`.
- Dependencies: Phase 2 closed.
- Exit criteria: `D4`–`D6` hold; `verify_local.py`, `check_source.sh`, clean-`/tmp` `replay.py`, and `V10.1` `16/16 + 153/153` restoration check all exit `0`; both subagents issue `FINAL VERIFICATION: PASS`.
- Verification: `v11-phase3-manuscript-and-proofs` (passed), `v11-phase3-cleanroom-repro-and-blind-hygiene` (passed), `v11-phase3-dual-agent-final-audit` (passed: unanimous Round-3 `FINAL VERIFICATION: PASS` from `gpt-6.3-astra` `xhigh` and `Gemini 4 Neon` Extra High `#43` on identical locked SHA-256 digests, 2026-12-17). **Phase 3 closed**.
- Recovery: `archive/paper1-before-v11-20261217.zip` restores `V10.1` `manuscript/` and `anonymous-supplement/` byte-for-byte; `V10` and `V10.1` zips/evidence directories remain untouched.

## Kickoff gate

- Status: ready
- Authorized boundary: complete task
- [x] Decisions: All user-owned choices — including problem-driven 3-tier narrative, log-space `Prefix-Survival` (`Prefix-Poisson` & `Exact PB`), 12-row main table + 20-entry (`S1–S20`) supplement, `WANDS Stage-0` (`WG1–WG3`), cross-paper Decision `G1-A`, and full Phases 1–3 execution — are decided (2026-12-17).
- [x] Design: Reconciled `v11.0-final` contracts are reflected in `02-architecture.md` and `protocol-v11.md` (`5947fd82...`) with unanimous `PHASE 1 CONSENSUS: READY` from `gpt-6.3-astra` and `Gemini 4 Neon` Extra High.
- [x] Route: Phases 1–3 connect the current Goal to `D1`–`D6` with pre-unblinding seals, fail-closed gates, early layout verification, and rollback archives.
- [x] Verification: All Phase 1–3 verification items are scheduled in `verification.md`.

## Risks and recovery

| Risk | Detection | Mitigation | Recovery / rollback |
|---|---|---|---|
| Cross-task governance conflict or blind-seal leak into Paper 2 (`T-160` Anchor A) on `TREC-CT 2022` | `G1` gate + automated allowlist test in `test_v11_pipeline.py` + `pilot-trec-ct/` SHA-256 check | Require explicit researcher `G1` decision before `2022` scoring; never reuse `pilot-trec-ct/run_trec_ct_remote.py`; prohibit `2022` `A21` / `top-50` / clause / text outputs; keep `pilot-trec-ct/` & `paper2/` read-only | Follow `G1-B` staged deferral if researcher prefers `T-160` Stage-2 lock first |
| `WANDS` zero-shot bi-encoder signal fails `Stage-0` (`WG1–WG3`) | Two-stage pipeline evaluates `WG1–WG3` on `WANDS-dev` prior to encoding/opening `WANDS-raw-test` | Strict two-stage fail-closed runner; zero encoder/prompt shopping | Halt `WANDS-test` unopened, retain `TREC-CT + CLEF + Rule B`, and report `Stage-0` diagnostic transparently |
| `Prefix-Survival` loses or ties on dense `Grade >= 1` or specific per-metric columns on blind test | Blind test evaluation table | Report all outcomes verbatim; frame contribution around sparse strict eligibility, candidate-level prefix mass (`GBDT-4 vs GBDT-5`), and zero-parameter single-deployed-ranking stability | Never alter `K=10`, splits, or grids post-unblinding |
| TeX Live 2024 page-9 overflow (`8.85p` nominal budget) | Early Phase 3A TeX Live 2024 layout skeleton compile check & `check_source.sh` | Compact 5-metric main `table*` (`R@20/30/50, C@30, Mean L`), move full 7-column/CI/per-metric tables to `paper1_sigir_appendix.pdf` | Trim prose redundancy before full drafting so Page 9 retains `>= 6` column-lines margin |

## Phase closeout

- Review: Dual-subagent (`gpt-6.3-astra` + `Gemini 4 Neon` Extra High) verification against frozen phase acceptance items and `AGENTS.md` / `T-161` obligations.
- Record update: Update `01-status.md`, `00-roadmap.md`, `02-architecture.md`, `verification.md`, and run `node .ai/scripts/ctl-project-governance.mjs sync --task T-162 --apply` + `lint --task T-162`.
- Checkpoint: Task-linked commit (`Task: T-162`) staging only `T-162` bundle and `.ai/project/` projections while preserving pre-existing `workloads/paper1-clef-tar-order-preservation/code-v3/` files untouched.
