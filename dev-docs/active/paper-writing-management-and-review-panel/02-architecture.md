# Architecture

## Context and current state

In `My-Researcher` today, the research lifecycle ends at an immutable numeric handoff rather than manuscript authoring or peer-review simulation:
- `literature-processing` owns managed literature ingestion, fulltext preprocessing, chunk embeddings, and retrieval.
- `topic-selection` (`T-150`, `T-153`) owns retrieval-native Debate (`debate-retrieval-request`), linked multi-round carry-over (`delta_hash`, `prior_role_artifact_hashes`), and the `F-003` product-driven `codex_cli` execution line (`codex app-server`, isolated `CODEX_HOME`, scoped per-attempt MCP handles, per-role reasoning tiers, full trace provenance).
- `paper-implementation` (`T-156`, `T-159`) owns motive evidence boards, validation cycles, sealed scientific observations, negative-result reviews, trace-integrity and claim-boundary debates (`paper-implementation-trace-debate-semantics.ts`, `paper-implementation-p1-runtime-review-service.ts`), and `PaperImplementationWritingDeliveryService` (`ScientificWritingDelivery`), which explicitly projects immutable numeric rows without generating prose, LaTeX, figures, or review cycles.

No `paper-writing` module, manuscript version manager, LaTeX/visual-QA/reproducibility tool surface, or cross-model heterogeneous multi-round review panel currently exists in the repository.

## Settled design and boundaries

The following product and architectural boundaries are settled from user confirmation and repository inspection:
1. **Target destination & pacing**: The end state is a formal `My-Researcher` core module (backend persistence + desktop Paper Writing & Review Workbench), delivered by building the CLI-first agent orchestration core and shared contracts solid first (Phase 1–2) before locking Prisma persistence and desktop UI (Phase 3).
2. **Scope boundary**: Strictly CS top-conference English LaTeX manuscripts (main paper, optional companion proof note, anonymous reproducibility supplement, venue profiles). Chinese papers, degree theses, and opening proposals are excluded.
3. **Reuse of existing repository debate & execution patterns**:
   - **Debate & disposition semantics (share/reuse)**: Reuse the proven role-chain and fail-closed verification invariants from `paper-implementation-trace-debate-semantics.ts` (`support_mapper -> skeptic -> reconcile -> arbiter`, exact 1-to-1 finding-to-disposition coverage, non-empty evidence citation required for `resolved`/`rebutted` dispositions, single shared evaluator across runtime and admission) and linked-round carry-over / on-demand evidence retrieval from `T-150`.
   - **CLI execution & provenance (`F-003` extension)**: Extend `F-003`'s isolated CLI runner, per-role reasoning effort, scoped MCP handle gating, and full trace artifact provenance to support **cross-model heterogeneous runners** rather than OpenAI Codex alone.
   - **Read/write sandbox separation**: Cold-read review panelists run strictly in `read-only` sandboxes (inspecting `.tex`, proofs, raw code/JSON, compiled PDFs, rendered page PNGs); only Writer / Typesetter / Packager roles receive scoped workspace-write access and deterministic build/check tools.
4. **Cross-model heterogeneous multi-round review & minimal human intervention**:
   - Distinct model families staff specialized cold-read roles (Theory/Math Referee, Code-to-Table & Experiment Auditor, Venue Area Chair, Layout/Visual & Double-Blind Inspector).
   - Multi-round convergence enforces: (a) author-side factual triage before editing, (b) explicit `off-limits` ledger for rejected/closed findings, (c) delta-scoped re-review, (d) frozen acceptance criteria per cycle, and (e) a hard round cap (e.g., max 4 rounds).
   - Human PI intervention is minimized to two conditions: unresolved verified P0/P1 findings at round cap (or requiring scope/experiment decisions), and final convergence sign-off.
5. **Upstream knowledge priority + import parity**: Full-lifecycle upstream knowledge reuse (`literature-processing` + `topic-selection` + `experiment-foundation` + `paper-implementation`) is the primary recommended entry path; external local-directory import is supported through an adapter mapping into the exact same `WritingProjectContext` contract.

## Interfaces and contracts

Detailed schemas are not yet finalized and will be settled during Phase 1–2 planning. The planned boundary contracts are:
- **`WritingProjectContext`**: Canonical read-only upstream knowledge + local-import bundle (Claim-to-Evidence Ledger, sealed numeric rows, BibTeX/literature refs, topic/debate/negative-result context, raw code/result pointers, target venue profile).
- **`HeterogeneousRunnerAdapter`**: Model-family-agnostic CLI/agent execution interface emitting uniform trace provenance (`provider_id`, `model_id`, `runner_version`, `role_slot`, `reasoning_effort`, `sandbox_mode`, `trace_artifact_ref`, `usage`, `tool_calls`).
- **`MultiRoundReviewPacket` & `FindingDispositionLedger`**: Versioned round artifacts carrying per-panelist structured findings (`P0`–`P3`, locator, falsifiable evidence, reviewer challenge), author triage dispositions (`accepted_fix` / `scoped_clarify` / `rejected_with_evidence`), `off_limits_finding_ids`, and convergence/escalation status.
- **`DeterministicSubmissionGateReport`**: Machine-checked results for LaTeX compile (0 errors, 0 Overfull), strict venue page budget, rendered visual check artifacts, double-blind zero-leak scan, and clean-environment supplement reproduction.

### Unsettled before Phase 1 kickoff
- Exact CLI runner lineup and credential/isolation setup for non-Codex model families (e.g., Claude Code CLI, Gemini CLI, or provider fallback).
- Exact shared-package extraction boundary between `paper-implementation-trace-debate-semantics.ts` / `T-150` and `paper-writing` to maximize reuse without regressing `M-001`.
- Exact read-surface projection contract for `literature-processing`, `topic-selection`, and `paper-implementation` upstream knowledge compilation.
