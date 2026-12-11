# Status

## Goal
Build a formal CS top-conference English LaTeX paper writing management and cross-model heterogeneous multi-round review panel capability in `My-Researcher`—starting from a rock-solid CLI-first agent orchestration core and converging into a full backend + desktop workbench module—that deeply reuses accumulated upstream literature, topic-selection, and paper-implementation knowledge with minimal human intervention.

## Progress
- State: in-progress
- Current phase: Phase 1 — Execution Core, Shared Debate Semantics & Heterogeneous Review Panel (implementation & deterministic/mocked verification complete; 1 live-auth smoke check remaining to close Phase 1)
- Next step: Refresh local CLI authentication for at least 2 of `{codex (~/.codex-my-researcher), claude (~/.claude), gemini (~/.gemini)}` and run `phase1-live-authenticated-cli-smoke` to close Phase 1; then plan and authorize Phase 2 (Upstream Knowledge Compiler & External Import Bridge).
- Blocker: none

## Done when
- [ ] Upstream knowledge compiler consumes `My-Researcher` full-lifecycle artifacts (`literature-processing`, `topic-selection`, `experiment-foundation`, `paper-implementation` / `ScientificWritingDelivery`) with traceable claim-to-evidence binding, plus a supported external local-project import entry path.
- [ ] CLI-first writing & compilation execution core (extending `F-003` execution-line provenance and read/write-separated tool surfaces) drives English LaTeX drafting, figure/layout verification, venue page-limit enforcement, double-blind zero-leak checks, and clean-environment reproducibility supplement packaging.
- [ ] Cross-model heterogeneous multi-round review panel reuses/shares repository debate disposition semantics (`skeptic -> reconcile -> arbiter` with evidence-backed dispositions and linked delta rounds), enforces hard round caps and off-limits closed findings, and operates autonomously until either convergence or round-cap P0/P1 escalation to the human PI.
- [ ] Formal `My-Researcher` module integration (persistent backend state machine, `.ai/llm/paper-writing/` governance boundary where applicable, and desktop Paper Writing & Review Workbench) converges cleanly on top of the validated execution core.
- [ ] End-to-end dogfooding validation succeeds on a real CS conference paper run (planned: Paper 2 run end-to-end from Topic Selection through Paper Implementation into this module).
