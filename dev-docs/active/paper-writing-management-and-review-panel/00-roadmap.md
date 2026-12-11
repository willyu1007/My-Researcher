# Roadmap

## Scope and constraints

### In scope
- CS top-conference English LaTeX paper writing lifecycle management (main paper, companion proof note, anonymous reproducibility supplement, venue constraint profiles, claim-to-evidence ledger, multi-round revision/disposition history).
- Deep upstream knowledge reuse from `My-Researcher` (`literature-processing`, `topic-selection`, `experiment-foundation`, `paper-implementation` / `ScientificWritingDelivery`), plus an external local-directory import adapter.
- CLI-first multi-agent execution core extending `F-003` provenance and reusing/sharing existing repository debate & disposition semantics (`paper-implementation-trace-debate-semantics.ts`, `T-150` retrieval-native linked rounds).
- Cross-model heterogeneous multi-round review panel (Theory/Math Referee, Code-to-Table & Experiment Auditor, Venue Area Chair, Layout/Visual & Double-Blind Inspector) with autonomous convergence and minimal human PI intervention (only on post-cap unresolved P0/P1 escalations or final sign-off).
- Progressive convergence from a validated CLI/agent core (Phase 1–2) into a formal `My-Researcher` backend + desktop workbench module (Phase 3), followed by Paper 2 full-lifecycle dogfooding (Phase 4).

### Out of scope
- Chinese papers, degree theses, and PhD opening proposals (Markdown/Word formatting).
- Direct automated submission to external conference portals (HotCRP/OpenReview/EasyChair).
- Silent unapproved re-running of heavy external GPU experiments from inside a writing review loop (material missing experiments escalate to the human PI or hand back to `experiment-foundation`).

### Constraints and dependencies
- Build the CLI/agent core and multi-round review panel solid first before freezing Prisma persistence and desktop UI surfaces.
- Preserve existing `M-001` invariants (`T-150`, `T-153`, `T-156`, `T-159`) and `AGENTS.md` boundaries (repository interfaces, `.ai/llm` authority, approved HTML mock before non-trivial desktop UI).
- Strictly enforce double-blind hygiene and clean-environment reproducibility gates on manuscript and supplement outputs.

## Decision alignment

| Decision question | Options / tradeoffs | Current direction | Status | Owner / required confirmation | Closure evidence | Consequences |
|---|---|---|---|---|---|---|
| Product placement & delivery pacing | A: Full `My-Researcher` module immediately; B: CLI/skill only; C: Target A, solidify B core first | Target formal `My-Researcher` module (Option A), build CLI/agent core solid first (Option B pace) | decided | Researcher | User reply 2026-12-11 | Phase 1–2 focus on execution core & contracts; Phase 3 adds persistence & desktop UI |
| Agent execution line | A: CLI-first (`F-003` Codex CLI + multi-model CLI); B: Provider API + custom sandbox; C: Hybrid | CLI-first execution line (Option A) with reuse/shared semantics from existing debate modules | decided | Researcher | User reply 2026-12-11 | Extends `F-003` provenance/MCP patterns to multi-model runners and scoped write/compile tools |
| Review panel composition & human gating | Homogeneous vs cross-model heterogeneous; frequent human stops vs minimal human stops | Cross-model heterogeneous panel; minimal human intervention (only on post-cap unresolved P0/P1 or completion) | decided | Researcher | User reply 2026-12-11 | Requires multi-runner adapters, strict triage/off-limits governance, and deterministic escalation criteria |
| Target document scope | CS English LaTeX conferences only vs also Chinese thesis/proposal | CS top-conference English LaTeX only (no Chinese / thesis / opening proposal) | decided | Researcher | User reply 2026-12-11 | Simplifies template/compiler/visual QA/repro gates around LaTeX + BibTeX + ACM/ACL/IEEE/VLDB styles |
| Upstream input priority & Paper 2 strategy | External import only vs full-lifecycle reuse primary + import supported | Full-lifecycle upstream knowledge reuse is primary (import supported); Paper 2 will run full lifecycle from Topic Selection | decided | Researcher | User reply 2026-12-11 | Upstream Knowledge Compiler is a first-class phase; Paper 2 serves as end-to-end validation |
| Cross-model CLI runner set | Codex CLI + Claude CLI + Gemini CLI vs Codex CLI + provider adapters for non-Codex families | Recommend Codex CLI + Claude Code CLI + Gemini CLI (where locally authenticated) with provider fallback | proposed | Researcher | Needs confirmation during Phase 1 planning | Fixes runner interface, credential isolation, and sandbox design |
| Shared debate engine extraction depth | Extract shared `shared/research-lifecycle` debate-convergence contracts/semantics vs keep module-local wrapper | Extract pure semantic/disposition/round-ledger primitives into shared package; keep domain-specific prompts and tools in `paper-writing` | proposed | Architecture review + Researcher | Needs confirmation during Phase 1 planning | Avoids duplicating `F2-1/F2-2/F2-3` disposition checks while keeping `M-001` blast radius small |
| Project Hub Feature placement | Map to existing `F-001` vs create new Feature `Paper Writing & Multi-Round Review Panel` | Created dedicated Feature `F-004 Paper Writing & Multi-Round Review Panel` and mapped `T-160` to `F-004` | decided | Researcher | User confirmation 2026-12-11 | `T-160` tracked under `F-004` in `.ai/project/registry.json` |

### Assumptions

| Assumption | Risk if wrong | Validation |
|---|---|---|
| Local environment has working LaTeX toolchain (`pdflatex`, `bibtex`, `pdfinfo`, `pdftoppm`) and at least two distinct model families accessible via CLI or API for heterogeneous review | Heterogeneous review degrades to single-family review or visual/compile gates fail | Verify CLI binaries, auth isolation, and LaTeX toolchain in Phase 1 preflight |
| Existing `topic-selection`, `literature-processing`, and `paper-implementation` repositories expose enough read APIs to compile rich upstream writing context without breaking historical immutability | Upstream knowledge reuse falls back to sparse numeric summaries only | Audit repository read surfaces during Phase 2 design |

## Task relationships

| Task | Relationship from this task | Owned boundary / exchanged contract | Coordination condition |
|---|---|---|---|
| T-153 | depends-on | `F-003` product-driven Codex CLI runner, MCP handle gating, and trace provenance envelope | Reuse runner/trace conventions without breaking existing `topic-selection` CLI profiles |
| T-150 | derived-from | Retrieval-native debate (`debate-retrieval-request`) and linked multi-round carry-over semantics | Reuse/share debate convergence patterns without regressing `topic-selection` convergence tests |
| T-156 | depends-on | Immutable `ScientificWritingDelivery` / `WritingEntryPacket` numeric handoff contract | Consume as canonical verified numeric authority from `paper-implementation` |
| T-159 | depends-on | Hardened `paper-implementation` claim trace packs, negative-result reviews, and audit checkpoints | Consume full claim/audit lineage as upstream writing evidence |

## Implementation plan

### Phase 1 — Execution Core, Shared Debate Semantics & Heterogeneous Review Panel (CLI-First)
- Outcome: A runnable, standalone CLI-first paper-writing and cross-model multi-round review engine capable of drafting/revising CS English LaTeX manuscripts, verifying compiles/visuals/blindness/reproducibility, and autonomously converging across bounded heterogeneous review rounds with minimal human stops.
- Approach: Define the `paper-writing` manifest, claim-evidence ledger, venue-profile contract, and multi-round disposition/convergence state machine (reusing `paper-implementation-trace-debate-semantics.ts` and `T-150` linked-round patterns); generalize `F-003` runner provenance to cross-model heterogeneous CLI/runner adapters with read-only reviewer sandboxes and scoped write/compile/visual-QA tools for writer/typesetter/packager roles; validate on a real local CS LaTeX manuscript fixture (e.g., Paper 1 snapshot or synthetic regression bundle).
- Planned changes:
  1. Finalize settled design in `02-architecture.md` (runner lineup, shared debate-semantics extraction boundary, venue profile schema, convergence/escalation rules).
  2. Implement shared debate disposition & linked-round convergence primitives plus heterogeneous runner adapter layer.
  3. Implement deterministic writing/verification tool surface (LaTeX compile, page-budget & Overfull check, PDF-to-PNG visual QA, double-blind leak check, clean-env reproducibility verifier) and CLI orchestrator.
  4. Validate multi-round autonomous convergence, off-limits closed-finding enforcement, and round-cap escalation end to end on controlled and realistic CS LaTeX fixtures.
- Affected boundaries / entry points: `packages/shared/src/research-lifecycle/`, new `paper-writing` CLI/orchestration services, `F-003` runner abstractions, `.ai/llm/paper-writing/` (or CLI profile registry).
- Dependencies: Confirmed runner lineup and shared-debate extraction boundary; verified local LaTeX + CLI runner availability.
- Exit criteria: All Phase 1 unit/integration checks pass; a full multi-round heterogeneous review-and-revision dry run converges cleanly with complete disposition ledger, deterministic gate checks, and trace provenance.
- Verification: `phase1-shared-debate-contracts`, `phase1-heterogeneous-panel-convergence`, `phase1-latex-blind-repro-gates`.
- Recovery: Keep Phase 1 isolated behind additive packages/services and CLI entry points without mutating existing `topic-selection` or `paper-implementation` runtime paths; revert cleanly via feature/package removal if runner assumptions fail.

### Phase 2 — Upstream Knowledge Compiler & External Import Bridge (provisional)
- Outcome: First-class compilation of accumulated upstream `My-Researcher` knowledge (`literature-processing` BibTeX/chunks/claims, `topic-selection` evidence maps/debate risks, `paper-implementation` motive boards/negative results/sealed observations/claim trace packs) into structured writing-context packets, alongside a unified external local-directory import adapter.
- Approach: Design read-only upstream context compilers that project verified upstream records with stable provenance refs into the Phase 1 Claim-to-Evidence Ledger and retrieval-native reviewer MCP surface, so both writers and reviewers can inspect original literature chunks, rejected alternatives, and sealed experiment artifacts without manual copy-paste.
- Planned changes:
  1. Audit read-only repository surfaces across `literature-processing`, `topic-selection`, `experiment-foundation`, and `paper-implementation`.
  2. Implement Upstream Knowledge Compiler and parity-checked External Local Import Adapter targeting the same `WritingProjectContext` contract.
  3. Connect writing/review MCP tools to query managed literature and upstream audit artifacts on demand.
- Affected boundaries / entry points: Read-only consumers of existing backend repositories, writing context compiler, MCP tool surface.
- Dependencies: Phase 1 closure.
- Exit criteria: Both a `My-Researcher` full-lifecycle dossier and an imported local directory compile into valid `WritingProjectContext` packets with intact provenance refs and zero silent numeric drift.
- Verification: `phase2-upstream-knowledge-projection`, `phase2-local-import-parity`.
- Recovery: Read-only projections leave upstream repositories untouched; revert compiler additions without data migration impact.

### Phase 3 — Formal Backend Persistence & Desktop Paper Writing Workbench (provisional)
- Outcome: Formal `My-Researcher` module integration (Prisma persistence + repository interfaces + HTTP API + approved HTML-mock-backed desktop Paper Writing & Multi-Round Review Workbench UI) exposing manuscript versions, claim-evidence ledger, multi-round review panel traces, escalation checkpoints, and final submission package export.
- Approach: Persist writing projects, draft rounds, review packets, finding dispositions, and escalation records via Prisma + repositories; produce and get user approval on a standalone HTML UI mock per `AGENTS.md` before implementing desktop renderer surfaces.
- Planned changes:
  1. Add Prisma models, migration (following `prisma/migrations/AGENTS.md`), repositories, and backend HTTP routes/controllers.
  2. Design and obtain approval for standalone HTML mock of the Paper Writing & Review Workbench (`docs/context/ui/current-state-alignment.md`).
  3. Implement desktop UI integrated into `apps/desktop/` and verify end-to-end API/UI flows.
- Affected boundaries / entry points: `prisma/schema.prisma`, `docs/context/db/schema.json`, `apps/backend/`, `apps/desktop/`, `ui/styles/`.
- Dependencies: Phase 2 closure; user approval of standalone HTML UI mock.
- Exit criteria: End-to-end writing management, multi-round heterogeneous review monitoring, human escalation/sign-off, and artifact export work through the desktop workbench with `pnpm db:context:check`, typecheck, lint, and targeted tests passing.
- Verification: `phase3-persistence-and-api-closure`, `phase3-desktop-workbench-e2e`.
- Recovery: Additive schema/routes/UI isolated under the new `paper-writing` domain boundary; roll back via disposable migration discipline prior to release.

### Phase 4 — Full-Lifecycle Dogfooding Validation on Paper 2 (provisional)
- Outcome: End-to-end operational validation by running Paper 2 cleanly from `topic-selection` through `paper-implementation` into `paper-writing` and multi-round heterogeneous review, feeding real-flow findings back to harden the module.
- Approach: Execute Paper 2 through the full `My-Researcher` lifecycle rather than extracting from the PhD opening proposal; verify upstream knowledge reuse, autonomous multi-round panel convergence, minimal human stops, and publication-grade LaTeX + anonymous supplement output.
- Planned changes:
  1. Run Paper 2 through full `My-Researcher` lifecycle intake into `paper-writing`.
  2. Record real-flow quality, latency, escalation, and provenance findings and resolve blocking defects.
- Affected boundaries / entry points: Full lifecycle handoff (`topic-selection` -> `paper-implementation` -> `paper-writing`).
- Dependencies: Phase 3 closure (or Phase 2 closure if Paper 2 starts early on the CLI core before UI finishes).
- Exit criteria: Paper 2 completes at least one full multi-round writing-and-review cycle using genuine upstream `My-Researcher` knowledge with verified provenance and zero blind-review leaks.
- Verification: `phase4-paper2-full-lifecycle-dogfood`.
- Recovery: Paper 2 manuscript files remain versioned independently so module adjustments never endanger paper content.

## Kickoff gate

- Status: pending
- Authorized boundary: none
- [ ] Decisions: cross-model CLI runner lineup and shared debate-semantics extraction boundary are confirmed by the user.
- [ ] Design: Phase 1 settled contracts (runner abstraction, shared debate/disposition primitives, writing manifest, deterministic gates) are recorded in `02-architecture.md`.
- [ ] Route: Phase 1 is broken into concrete executable steps with verification and recovery criteria after Phase 1 design settles.
- [ ] Verification: Phase 1 test fixtures, live CLI preflight criteria, and acceptance checks are finalized in `verification.md`.

## Risks and recovery

| Risk | Detection | Mitigation | Recovery / rollback |
|---|---|---|---|
| Review panel hallucinated P0/P1 or infinite nitpick loops | Same or trivial findings recur across rounds; round count hits cap without reducing real defects | Author triage must verify every finding against code/math/data; rejected items become `off-limits`; freeze acceptance criteria per cycle and enforce hard round cap (max 4) | Escalate concise residual summary to Human PI at round cap instead of looping |
| Cross-model CLI runner instability, quota exhaustion, or auth/config leakage | Runner timeout, non-zero exit, or unexpected host config read in trace | Follow `F-003` isolated home/scratch pattern per CLI; record full trace on failure; support deterministic provider fallback or explicit runner swap | Mark attempt `failed_runtime` with preserved trace and retry or swap runner without corrupting draft state |
| Silent numerical or claim drift between upstream experiments and manuscript LaTeX | Table values or scope claims diverge from sealed observations or raw JSON | Enforce Claim-to-Evidence-to-Table ledger and dedicated Code-to-Table Auditor role reading raw scripts/JSON alongside `.tex` | Block convergence gate until ledger mismatch is fixed and re-verified |
| Premature UI/DB lock-in before agent workflow proves effective | Frequent schema churn while iterating on writing/review prompts and tools | Strict B-then-A pacing: solidify Phase 1–2 CLI/agent core and contracts first; defer Prisma migration and desktop UI to Phase 3 | Re-iterate contracts in Phase 1 without breaking migrations or UI |

## Phase closeout

- Review: Architecture & diff audit against `AGENTS.md` invariants, `M-001` non-regression, and real-manuscript gate checks.
- Record update: Update `01-status.md`, `02-architecture.md`, `verification.md`, and run `node .ai/scripts/ctl-project-governance.mjs sync --task T-160 --apply` + `lint`.
- Checkpoint: Verified code/artifact commit carrying `Task: T-160` trailer after each closed phase.
