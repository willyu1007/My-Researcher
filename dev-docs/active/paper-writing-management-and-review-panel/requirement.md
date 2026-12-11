# Paper Writing Management & Cross-Model Multi-Round Review Panel — Requirements

## Sources and ownership

- Owner / confirmer: Researcher / Product Owner (user)
- Source documents:
  - `apps/backend/src/services/paper-implementation-writing-delivery-service.ts` (current immutable numeric writing handoff boundary)
  - `apps/backend/src/services/paper-implementation-trace-debate-semantics.ts` (existing debate & finding-disposition semantics)
  - `docs/context/process/codex-cli-execution-line.md` (`F-003` product-driven CLI execution line)
  - Paper 1 SIGIR 4-round drafting, review, compilation, and anonymous-release operational lessons
- Host plan input: none

## Required outcome

Deliver a formal `My-Researcher` CS top-conference English LaTeX paper writing management module with specialized tool-using agents and an autonomous cross-model heterogeneous multi-round review panel—built CLI-execution-core-first and then integrated into backend persistence and the desktop workbench—that deeply exploits upstream research lifecycle knowledge while requiring human intervention only on unresolved post-cap P0/P1 escalations or final completion.

## Scenarios and detailed acceptance

### Scenario 1: Full-lifecycle paper writing from `My-Researcher` upstream stages (primary recommended flow)
- Actor / caller: Researcher / automated writing orchestrator
- Trigger: A paper project completes `paper-implementation` and produces a closed `ScientificWritingDelivery` / `ImplementationDossier`, linked back to `topic-selection` and `literature-processing` records.
- Expected flow:
  1. Upstream Knowledge Compiler gathers structured upstream assets (managed literature BibTeX/chunks/key claims, topic-selection evidence map/research questions/debate risks, motive evidence boards, validation-cycle lineage, negative results, sealed observations, claim trace packs, and raw scripts/results).
  2. Writing Management creates a versioned manuscript workspace (`v1`, `v2`, ...) bound to a target CS conference profile (e.g., SIGIR, ACL, VLDB, WWW, NeurIPS: template, strict page limit, blind-review rules, artifact expectations) and maintains a Claim-to-Evidence-to-Table/Figure ledger.
  3. Specialized writing/typesetting/packaging agents draft LaTeX, generate/verify figures, compile PDFs (`pdflatex`/`bibtex`), run visual page/layout QA, and assemble an anonymized reproducibility supplement.
- [ ] Every quantitative claim, table cell, and theorem/proof citation in the manuscript maps back to a sealed upstream or verified local artifact with zero silent drift.
- [ ] Target-venue constraints (exact page budget, zero compilation errors/Overfull overflows, figure-caption/axis parity, double-blind zero-leak scan) pass deterministically before submission readiness.

### Scenario 2: External local research directory import (secondary compatibility flow)
- Actor / caller: Researcher
- Trigger: Researcher imports an existing local directory (code, raw result JSONs, proofs, draft outline/LaTeX) that did not originate inside `My-Researcher`.
- Expected flow: An import adapter normalizes local files into the same manuscript manifest and claim-evidence ledger so the writing agents and multi-round review panel run identically.
- [ ] Local import produces a valid manifest and enters the exact same writing and multi-round review loop without a separate parallel implementation.

### Scenario 3: Autonomous cross-model heterogeneous multi-round review panel & minimal human intervention
- Actor / caller: Writing orchestrator (autonomous loop) and Researcher (escalation / final sign-off)
- Trigger: A draft round compiles cleanly and passes pre-review deterministic gates.
- Expected flow:
  1. Independent cold-read reviewers from distinct model families run in parallel with specialized roles (e.g., Theory/Math Referee, Code-to-Table & Experiment Auditor, Venue Area Chair, Layout/Visual & Double-Blind Inspector) in read-only sandboxes.
  2. Findings are recorded in a structured Review Packet (severity P0–P3, exact locator, falsifiable evidence, reviewer challenge).
  3. Author triage verifies every finding against real code/math/data and writes an explicit per-finding disposition (`accepted_fix`, `scoped_clarify`, `rejected_with_evidence`), marking rejected/closed items `off-limits` for later rounds.
  4. Verified P0/P1 defects and frozen acceptance failures are fixed, recompiled, and sent to delta-scoped re-review up to a hard round cap (e.g., max 4 rounds).
  5. Human PI is interrupted only if verified P0/P1 issues remain unresolved at the round cap (or require a human scope/re-experiment decision), or once the manuscript converges cleanly for final sign-off.
- [ ] Every panel finding receives exactly one evidence-backed disposition; accepted P0/P1 blockers cannot be silently dropped before closure.
- [ ] Re-review rounds remain scoped to new diffs and open blockers, and terminate cleanly at convergence or hard round cap without infinite nitpicking loops.

### Scenario 4: End-to-end dogfooding on Paper 2
- Actor / caller: Researcher
- Trigger: Start Paper 2 cleanly from `topic-selection` (rather than extracting from the PhD opening proposal) and progress through `paper-implementation` into the new writing and review module.
- Expected flow: Full upstream knowledge accumulation feeds directly into Paper 2 writing and multi-round review.
- [ ] Paper 2 validates full-lifecycle upstream knowledge reuse end to end.

## Boundaries

### In scope
- CS top-conference English LaTeX paper writing management (main manuscript, optional companion proof note, anonymous reproducibility supplement).
- Deep upstream knowledge compilation and reuse from `literature-processing`, `topic-selection`, `experiment-foundation`, and `paper-implementation`.
- External local research directory import adapter.
- CLI-first agent execution core (extending `F-003` patterns to multi-model heterogeneous runners and read/write-separated tool surfaces).
- Shared/reused debate and disposition semantics (`support_mapper / skeptic / reconcile / arbiter`, linked delta rounds, retrieval-native evidence queries).
- Multi-round cross-model heterogeneous review panel with hard round caps, severity ownership, off-limits closed-item tracking, and minimal human intervention.
- Progressive integration into formal `My-Researcher` backend persistence and desktop Paper Writing & Review Workbench (after CLI/agent execution core is proven solid).

### Out of scope
- Chinese-language papers, Chinese degree theses, and PhD opening proposals (Markdown/Word workflows).
- Automated submission to external conference portals (OpenReview/EasyChair/HotCRP uploads remain human-executed).
- Automatic re-training or unapproved large-scale GPU re-execution without explicit human/budget authorization (experiment re-runs escalate or hand back to `experiment-foundation` / Colab workflows).

## Constraints and dependencies
- Product architecture must respect `AGENTS.md`: `.ai/llm/**` owns shipped provider/prompt config where applicable (while CLI execution lines follow `F-003` environment/provenance rules), `prisma/schema.prisma` owns persisted schema, business code uses repository interfaces, and desktop UI follows `docs/context/ui/current-state-alignment.md` and requires an approved HTML mock before non-trivial new UI surfaces.
- Pacing constraint: prove the CLI/Agent execution core and multi-round review panel solid first (Option B pace) before locking backend schema and desktop UI (Option A destination).
- Double-blind hygiene: anonymous review artifacts and mirrors must never leak local usernames, repository paths, or private repository URLs.

## Unresolved before planning

| Question or assumption | Owner | Impact if unresolved or wrong | Validation / due point |
|---|---|---|---|
| Exact cross-model CLI/runner lineup for the heterogeneous panel (e.g., Codex CLI + Claude Code CLI + Gemini CLI vs Provider API fallback for non-Codex families) | Researcher + Phase 1 discovery | Determines runner adapter abstraction, credential/isolation setup, and cost/quota handling | Phase 1 kickoff |
| Exact reuse boundary with `topic-selection` / `paper-implementation` debate code: extract a shared debate-semantics/orchestration package vs share contracts and compose | Architecture discovery | Determines refactor blast radius on existing `M-001` tests vs clean modular reuse | Phase 1 design |
| Exact upstream knowledge projection schema from `literature-processing`, `topic-selection`, and `paper-implementation` | Architecture discovery | Determines how rich and traceable upstream knowledge injection is during drafting and review | Phase 2 design |
| Project Hub placement: confirmed as dedicated Feature `F-004 Paper Writing & Multi-Round Review Panel` | Researcher | Closed at opening review | Confirmed 2026-12-11 |

## Confirmation

- [x] Outcome, scenarios, boundaries, and constraints are confirmed or their unresolved owners are explicit.
- [x] The current goal and relevant acceptance references have been transferred to `01-status.md`.
