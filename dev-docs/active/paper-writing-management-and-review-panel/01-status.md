# Status

## Goal
Build a formal CS top-conference English LaTeX paper writing management and cross-model heterogeneous multi-round review panel capability in `My-Researcher`—starting from a rock-solid CLI-first agent orchestration core and converging into a full backend + desktop workbench module—that deeply reuses accumulated upstream literature, topic-selection, and paper-implementation knowledge with minimal human intervention.

## Progress
- State: in-progress
- Current phase: Phase 4 upstream validation. P516 Cycle 1 remains deferred. Paper 2 **Anchor A** Stage 1 (`92aa5585`, `1.14 CU`, Gate `S1-A`) and **Stage 2** (`664c696d`, `Qwen/Qwen3-4B` shared-KV `D3/D2/H3/H2` on `2,109` pairs / `40,898` clauses, `2.16 CU`, `0` truncations, `0` OOM, `0.00/hr` verified) are complete on `TREC-CT 2021 dev`. `D3_conj` beat `Qwen3-Reranker-4B` by `+12.12 pp` on `qwen3_top20` `A21` (`0.5590→0.6802`), with deterministic `EXC` sign flip contributing `+11.03 pp`; `D3` alone is topic-blind (`g12_vs_g0=0.4995` union), while exploratory dual-track `0.5*z(H2)+0.5*z(D3_renorm_2way)` combines topic and clause eligibility (`A21=0.7062` `q20`, `0.7255` `union`). Both Phase 4 checks remain open; `TREC-CT 2022` remains sealed.
- Next step: Confirm with the researcher whether to run Stage 2b (e.g., `Qwen3-8B` / nested-OR & brief-CoT refinement or `COND` gate on `2021 dev`), proceed to Stage 3 (`FollowIR` pure-narrowing transfer), or freeze the Stage-2 dual-track protocol for single-shot Stage 4 confirmation on sealed `TREC-CT 2022` (`50` topics).
- Blocker: none

## Done when
- [x] Upstream knowledge compiler consumes `My-Researcher` full-lifecycle artifacts (`literature-processing`, `topic-selection`, `experiment-foundation`, `paper-implementation` / `ScientificWritingDelivery`) with traceable claim-to-evidence binding, plus a supported external local-project import entry path.
- [x] CLI-first writing & compilation execution core (extending `F-003` execution-line provenance and read/write-separated tool surfaces) drives English LaTeX drafting, figure/layout verification, venue page-limit enforcement, double-blind zero-leak checks, and clean-environment reproducibility supplement packaging.
- [ ] Cross-model heterogeneous multi-round review panel reuses/shares repository debate disposition semantics (`skeptic -> reconcile -> arbiter` with evidence-backed dispositions and linked delta rounds), enforces hard round caps and off-limits closed findings, and operates autonomously until either convergence or round-cap P0/P1 escalation to the human PI.
- [x] Formal `My-Researcher` module integration (persistent Prisma backend state machine, Electron IPC allowlist, and calm 2-column desktop Paper Writing & Review Workbench) converges cleanly on top of the validated execution core.
- [ ] End-to-end dogfooding validation succeeds on a real CS conference paper run (planned: Paper 2 run end-to-end from Topic Selection through Paper Implementation into this module).
