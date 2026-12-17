# Status

## Goal
Build a formal CS top-conference English LaTeX paper writing management and cross-model heterogeneous multi-round review panel capability in `My-Researcher`—starting from a rock-solid CLI-first agent orchestration core and converging into a full backend + desktop workbench module—that deeply reuses accumulated upstream literature, topic-selection, and paper-implementation knowledge with minimal human intervention.

## Progress
- State: in-progress
- Current phase: Phase 4 upstream validation. P516 Cycle 1 remains deferred. Paper 2 **Anchor A** was locked on 2026-12-17 (`anchor-a/protocol.md`), and **Stage 1** completed on Colab L4 (`92aa5585`, `1.14 CU`, 0 truncations, 0 OOM, `0.00/hr` verified): Gate **`S1-A_HEADROOM_REMAINS`** (`Qwen3-Reranker-4B` full `A21=0.6247`, `leak_g1@10=35.14%`, `<eligibility>` ablation delta `+0.0194 [-0.0017, +0.0417]`; `BGE-Reranker-v2-m3` `A21=0.4760`). Both Phase 4 checks remain open; TREC-CT 2022 remains sealed.
- Next step: Confirm launch of Anchor-A Stage 2 (fixed-budget `r` decomposed clause-anchored verifier vs holistic LLM judge and reranker baselines on TREC-CT 2021 `dev`, keeping TREC-CT 2022 sealed), plus optional FollowIR Stage-3 transfer afterward. The optional 14B `readout-v2` replication has no recorded result.
- Blocker: none

## Done when
- [x] Upstream knowledge compiler consumes `My-Researcher` full-lifecycle artifacts (`literature-processing`, `topic-selection`, `experiment-foundation`, `paper-implementation` / `ScientificWritingDelivery`) with traceable claim-to-evidence binding, plus a supported external local-project import entry path.
- [x] CLI-first writing & compilation execution core (extending `F-003` execution-line provenance and read/write-separated tool surfaces) drives English LaTeX drafting, figure/layout verification, venue page-limit enforcement, double-blind zero-leak checks, and clean-environment reproducibility supplement packaging.
- [ ] Cross-model heterogeneous multi-round review panel reuses/shares repository debate disposition semantics (`skeptic -> reconcile -> arbiter` with evidence-backed dispositions and linked delta rounds), enforces hard round caps and off-limits closed findings, and operates autonomously until either convergence or round-cap P0/P1 escalation to the human PI.
- [x] Formal `My-Researcher` module integration (persistent Prisma backend state machine, Electron IPC allowlist, and calm 2-column desktop Paper Writing & Review Workbench) converges cleanly on top of the validated execution core.
- [ ] End-to-end dogfooding validation succeeds on a real CS conference paper run (planned: Paper 2 run end-to-end from Topic Selection through Paper Implementation into this module).
