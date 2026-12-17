# Status

## Goal
Build a formal CS top-conference English LaTeX paper writing management and cross-model heterogeneous multi-round review panel capability in `My-Researcher`—starting from a rock-solid CLI-first agent orchestration core and converging into a full backend + desktop workbench module—that deeply reuses accumulated upstream literature, topic-selection, and paper-implementation knowledge with minimal human intervention.

## Progress
- State: in-progress
- Current phase: Phase 4 upstream validation. P516 Cycle 1 remains deferred. Paper 2 **Anchor A** (single-vector collapse to fixed-budget dynamic condition verification and grounded readout) was locked on 2026-12-17 (`anchor-a/protocol.md`). The 7B reader passed consistency checks but missed the readout target; offline scoring and certificate replay are verified. Both Phase 4 checks remain open.
- Next step: Confirm launch of Anchor-A Stage 1 (TREC-CT 2021 `top-50` `3,700`-pair cross-encoder ladder on Colab L4: `Qwen/Qwen3-Reranker-4B` with/without eligibility ablation and `BAAI/bge-reranker-v2-m3`, keeping TREC-CT 2022 sealed), then design the Stage 2 fixed-budget decomposed verifier from the measured headroom. The optional 14B replication has no recorded result.
- Blocker: none

## Done when
- [x] Upstream knowledge compiler consumes `My-Researcher` full-lifecycle artifacts (`literature-processing`, `topic-selection`, `experiment-foundation`, `paper-implementation` / `ScientificWritingDelivery`) with traceable claim-to-evidence binding, plus a supported external local-project import entry path.
- [x] CLI-first writing & compilation execution core (extending `F-003` execution-line provenance and read/write-separated tool surfaces) drives English LaTeX drafting, figure/layout verification, venue page-limit enforcement, double-blind zero-leak checks, and clean-environment reproducibility supplement packaging.
- [ ] Cross-model heterogeneous multi-round review panel reuses/shares repository debate disposition semantics (`skeptic -> reconcile -> arbiter` with evidence-backed dispositions and linked delta rounds), enforces hard round caps and off-limits closed findings, and operates autonomously until either convergence or round-cap P0/P1 escalation to the human PI.
- [x] Formal `My-Researcher` module integration (persistent Prisma backend state machine, Electron IPC allowlist, and calm 2-column desktop Paper Writing & Review Workbench) converges cleanly on top of the validated execution core.
- [ ] End-to-end dogfooding validation succeeds on a real CS conference paper run (planned: Paper 2 run end-to-end from Topic Selection through Paper Implementation into this module).
