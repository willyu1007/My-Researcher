# Roadmap

## Scope and constraints

### In scope
- CS top-conference English LaTeX paper writing lifecycle management (main paper, companion proof note, anonymous reproducibility supplement, venue constraint profiles, claim-to-evidence ledger, multi-round revision/disposition history).
- Deep upstream knowledge reuse from `My-Researcher` (`literature-processing`, `topic-selection`, `experiment-foundation`, `paper-implementation` / `ScientificWritingDelivery`), plus an external local-directory import adapter.
- CLI-first multi-agent execution core extending `F-003` provenance to 3-family cross-model CLIs (`codex`, `claude`, `gemini`) and sharing pure debate-disposition & convergence semantics modeled on `paper-implementation-trace-debate-semantics.ts` and `T-150`.
- Cross-model heterogeneous multi-round review panel (Theory/Math Referee, Code-to-Table & Experiment Auditor, Venue Area Chair, Layout/Visual & Double-Blind Inspector) with autonomous convergence and minimal human PI intervention (only on post-cap unresolved P0/P1 escalations or final sign-off).
- Progressive convergence from a validated CLI/agent core backed by a swappable file-based repository interface (Phase 1–2) into a formal Prisma-backed backend + desktop workbench module (Phase 3), followed by Paper 2 full-lifecycle dogfooding (Phase 4).

### Out of scope
- Chinese papers, degree theses, and PhD opening proposals (Markdown/Word formatting).
- Direct automated submission to external conference portals (HotCRP/OpenReview/EasyChair).
- Silent unapproved re-running of heavy external GPU experiments from inside a writing review loop (material missing experiments escalate to the human PI or hand back to `experiment-foundation`).

### Constraints and dependencies
- Build the CLI/agent core and multi-round review panel solid first before freezing Prisma persistence and desktop UI surfaces.
- Preserve existing `M-001` invariants (`T-150`, `T-153`, `T-156`, `T-159`) with zero regression in Phase 1, and respect `AGENTS.md` boundaries (repository interfaces, `.ai/llm` authority, approved standalone HTML mock before non-trivial desktop UI).
- Strictly enforce double-blind hygiene and clean-environment reproducibility gates on manuscript and supplement outputs.

## Decision alignment

| Decision question | Options / tradeoffs | Current direction | Status | Owner / required confirmation | Closure evidence | Consequences |
|---|---|---|---|---|---|---|
| Product placement & delivery pacing | A: Full `My-Researcher` module immediately; B: CLI/skill only; C: Target A, solidify B core first | Target formal `My-Researcher` module (Option A), build CLI/agent core solid first (Option B pace) | decided | Researcher | User reply 2026-12-11 | Phase 1–2 focus on execution core & contracts; Phase 3 adds persistence & desktop UI |
| Agent execution line | A: CLI-first (`F-003` Codex CLI + multi-model CLI); B: Provider API + custom sandbox; C: Hybrid | CLI-first execution line (Option A) with reuse/shared semantics from existing debate modules | decided | Researcher | User reply 2026-12-11 | Extends `F-003` provenance/sandbox patterns to multi-model runners and scoped write/compile tools |
| Review panel composition & human gating | Homogeneous vs cross-model heterogeneous; frequent human stops vs minimal human stops | Cross-model heterogeneous panel; minimal human intervention (only on post-cap unresolved P0/P1 or completion) | decided | Researcher | User reply 2026-12-11 | Requires multi-runner adapters, strict triage/off-limits governance, and deterministic escalation criteria |
| Target document scope | CS English LaTeX conferences only vs also Chinese thesis/proposal | CS top-conference English LaTeX only (no Chinese / thesis / opening proposal) | decided | Researcher | User reply 2026-12-11 | Simplifies template/compiler/visual QA/repro gates around LaTeX + BibTeX + ACM/ACL/IEEE/VLDB styles |
| Upstream input priority & Paper 2 strategy | External import only vs full-lifecycle reuse primary + import supported | Full-lifecycle upstream knowledge reuse is primary (import supported); Paper 2 will run full lifecycle from Topic Selection | decided | Researcher | User reply 2026-12-11 | Upstream Knowledge Compiler is a first-class phase; Paper 2 serves as end-to-end validation |
| Project Hub Feature placement | Map to existing `F-001` vs create new Feature `Paper Writing & Multi-Round Review Panel` | Created dedicated Feature `F-004 Paper Writing & Multi-Round Review Panel` and mapped `T-160` to `F-004` | decided | Researcher | User confirmation 2026-12-11 | `T-160` tracked under `F-004` in `.ai/project/registry.json` |
| Cross-model CLI runner lineup | A: 3-family local CLI (`codex 0.174.0` + `claude 2.1.289` + `gemini 0.70.0`, all verified installed locally) with explicit role-to-family mapping and clean 2-family degradation on quota; B: Codex CLI + Provider API adapters for non-Codex families | **Option A**: native 3-family CLI adapters (`Codex`, `Claude Code` `--print --restricted --json-schema`, `Gemini` `-p -o json --approval-mode plan`) + `Mocked` adapter for fast deterministic CI tests | decided | Researcher | User confirmation 2026-12-11 | Fixes `HeterogeneousRunnerAdapter` interface, per-CLI sandbox isolation flags, and role-to-family defaults |
| Shared debate-semantics extraction boundary | A: Add pure, zero-dependency shared debate/disposition/convergence primitives in `packages/shared/src/research-lifecycle/` for `paper-writing` without touching existing `M-001` runtime services in Phase 1; B: Refactor existing `paper-implementation` & `topic-selection` debate services simultaneously in Phase 1 | **Option A**: extract canonical pure disposition/convergence primitives into `packages/shared` for immediate use by `paper-writing` while keeping `M-001` services untouched (zero regression blast radius); optional `M-001` consolidation deferred | decided | Researcher | User confirmation 2026-12-11 | Delivers full semantic sharing with `paper-implementation-trace-debate-semantics.ts` & `T-150` while protecting existing `M-001` test suites |

### Assumptions

| Assumption | Risk if wrong | Validation |
|---|---|---|
| Local `codex` (`~/.codex-my-researcher`), `claude` (`~/.claude`), and `gemini` (`~/.gemini`) installations have active authenticated sessions for live smoke checks | Live 3-family smoke test degrades to 2-family or mocked mode until re-authenticated | Run non-destructive live preflight check for each CLI family during Phase 1 verification (`phase1-heterogeneous-panel-convergence`) |
| Existing `topic-selection`, `literature-processing`, and `paper-implementation` repositories expose sufficient read surfaces to compile rich upstream writing context without breaking historical immutability | Upstream knowledge reuse falls back to sparse numeric summaries only | Audit repository read surfaces during Phase 2 design |

## Task relationships

| Task | Relationship from this task | Owned boundary / exchanged contract | Coordination condition |
|---|---|---|---|
| T-153 | depends-on | `F-003` product-driven Codex CLI runner, MCP handle gating, and trace provenance envelope | Reuse runner/trace conventions without breaking existing `topic-selection` CLI profiles |
| T-150 | derived-from | Retrieval-native debate (`debate-retrieval-request`) and linked multi-round carry-over semantics | Reuse/share debate convergence patterns without regressing `topic-selection` convergence tests |
| T-156 | depends-on | Immutable `ScientificWritingDelivery` / `WritingEntryPacket` numeric handoff contract | Consume as canonical verified numeric authority from `paper-implementation` |
| T-159 | depends-on | Hardened `paper-implementation` claim trace packs, negative-result reviews, and audit checkpoints | Consume full claim/audit lineage as upstream writing evidence |

## Implementation plan

### Phase 1 — Execution Core, Shared Debate Semantics & Heterogeneous Review Panel (CLI-First)
- Outcome: A runnable, standalone CLI-first CS English LaTeX paper-writing and 3-family heterogeneous multi-round review engine—backed by shared pure contracts, a swappable repository interface, deterministic submission gates, and full runner trace provenance—proven end to end on controlled tests and a real CS LaTeX manuscript fixture.
- Approach: Build pure contracts and shared debate/disposition/convergence primitives in `packages/shared/src/research-lifecycle/`; implement the modular `paper-writing` services under `apps/backend/src/services/paper-writing/` behind a file-backed `PaperWritingWorkspaceRepository` (so Phase 3 can swap in Prisma with zero domain-logic rewrite); expose a thin CLI entrypoint (`scripts/paper-writing-cli.mjs`) for immediate terminal execution.
- Planned changes:
  1. **Shared contracts & debate-convergence primitives** (`packages/shared/src/research-lifecycle/`):
     - `research-debate-convergence-primitives.ts`: Pure finding/disposition/off-limits/delta-round evaluators enforcing 1-to-1 finding-to-disposition coverage, non-empty evidence refs for `accepted_fix`/`scoped_clarify`/`rejected_with_evidence`, `off_limits` carry-over, `loop_transcript_hash`, and hard-cap escalation logic.
     - `paper-writing-contracts.ts`: AJV-validated schemas for `VenueProfile` (SIGIR, ACL, VLDB, WWW, NeurIPS presets), `WritingProjectContext`, `ClaimEvidenceLedger`, `HeterogeneousRunnerOutcome`, `MultiRoundReviewPacket`, `FindingDispositionLedger`, and `DeterministicSubmissionGateReport`.
  2. **File-backed repository & manuscript workspace manager** (`apps/backend/src/services/paper-writing/workspace-repository.ts`):
     - Versioned round directories (`rounds/r01`, `r02`, ...), immutable trace artifacts, claim-evidence ledger persistence, and clean repository interface ready for Phase 3 Prisma backing.
  3. **Heterogeneous 3-family CLI runner layer** (`apps/backend/src/services/paper-writing/heterogeneous-cli-runner.ts`):
     - Non-throwing `HeterogeneousRunnerAdapter` with concrete adapters for `codex` (isolated `CODEX_HOME`, `read-only` / scoped `workspace-write`, structured output schema), `claude` (`--print --output-format json --json-schema --restricted --no-session-persistence`, explicit `--tools` for read-only vs scoped write), `gemini` (`-p -o json --approval-mode plan` for read-only reviewers), plus `mocked` adapter for deterministic CI tests.
  4. **Deterministic LaTeX, Visual-QA, Double-Blind & Reproducibility gates** (`apps/backend/src/services/paper-writing/deterministic-latex-gates.ts`):
     - Runs `pdflatex`/`bibtex` compile pass, parses LaTeX errors and Overfull `\hbox` warnings, checks strict venue body-page limit and pure-references boundary via `pdfinfo`/`pdftotext`, renders page PNGs via `pdftoppm` for visual inspection, scans `.tex`/PDF/supplement for forbidden identity tokens, and executes clean-`/tmp` reproducibility commands when declared.
  5. **Multi-round autonomous review panel & writing orchestrator + CLI entrypoint** (`apps/backend/src/services/paper-writing/multi-round-review-panel-service.ts`, `apps/backend/src/services/paper-writing/paper-writing-orchestrator-service.ts`, `scripts/paper-writing-cli.mjs`):
     - Orchestrates Draft/Revise (Writer + Typesetter + Packager) -> Deterministic Pre-Review Gates -> Parallel Heterogeneous Cold-Read Panel (Theory/Math Referee [Claude], Code-to-Table Auditor [Codex], Venue Area Chair [Gemini], Visual/Blind Inspector [Deterministic + Multimodal]) -> Author Factual Triage & Disposition Ledger -> Delta-Scoped Re-Review -> Autonomous convergence or Round-4 escalation summary for Human PI.
- Affected boundaries / entry points: `packages/shared/src/research-lifecycle/`, `apps/backend/src/services/paper-writing/`, `scripts/paper-writing-cli.mjs`. Zero edits to existing `topic-selection` or `paper-implementation` runtime paths.
- Dependencies: User confirmation of the 2 proposed Phase 1 decisions (3-family CLI lineup and shared debate-primitive extraction boundary) + authorization to execute through Phase 1.
- Exit criteria:
  - `pnpm typecheck` and `pnpm lint` pass cleanly with zero regressions in existing `packages/shared` and `apps/backend` tests.
  - All Phase 1 unit and integration suites pass (`phase1-shared-debate-contracts`, `phase1-heterogeneous-panel-convergence`, `phase1-latex-blind-repro-gates`).
  - A live end-to-end CLI dry run on a real CS English LaTeX fixture (e.g., Paper 1 SIGIR snapshot copy in scratch) produces valid trace artifacts, deterministic gate reports, structured 3-family review packets, 1-to-1 dispositions, and clean convergence/escalation state.
- Verification: `phase1-shared-debate-contracts` (passed), `phase1-latex-blind-repro-gates` (passed), `phase1-heterogeneous-panel-convergence` (deterministic/mocked & live CLI flag/trace passed), `phase1-live-authenticated-cli-smoke` (pending local CLI OAuth/auth refresh).
- Recovery: Purely additive modules (`packages/shared/src/research-lifecycle/paper-writing*`, `apps/backend/src/services/paper-writing/`, `scripts/paper-writing-cli.mjs`); revert cleanly with zero migration or existing-module impact.

### Phase 2 — Upstream Knowledge Compiler & External Import Bridge (provisional)
- Outcome: First-class compilation of accumulated upstream `My-Researcher` knowledge (`literature-processing` BibTeX/chunks/claims, `topic-selection` evidence maps/debate risks, `paper-implementation` motive boards/negative results/sealed observations/claim trace packs) into structured `WritingProjectContext` packets, alongside a unified external local-directory import adapter.
- Approach: Design read-only upstream context compilers that project verified upstream records with stable provenance refs into the Phase 1 Claim-to-Evidence Ledger and retrieval-native reviewer tool surface, so both writers and reviewers can inspect original literature chunks, rejected alternatives, and sealed experiment artifacts without manual copy-paste.
- Planned changes:
  1. Audit read-only repository surfaces across `literature-processing`, `topic-selection`, `experiment-foundation`, and `paper-implementation`.
  2. Implement Upstream Knowledge Compiler and parity-checked External Local Import Adapter targeting `WritingProjectContext`.
  3. Connect writing/review tool surface to query managed literature and upstream audit artifacts on demand.
- Affected boundaries / entry points: Read-only consumers of existing backend repositories, writing context compiler, tool surface.
- Dependencies: Phase 1 closure.
- Exit criteria: Both a `My-Researcher` full-lifecycle dossier and an imported local directory compile into valid `WritingProjectContext` packets with intact provenance refs and zero silent numeric drift.
- Verification: `phase2-upstream-knowledge-projection`, `phase2-local-import-parity`.
- Recovery: Read-only projections leave upstream repositories untouched; revert compiler additions without data migration impact.

### Phase 3 — Formal Backend Persistence & Desktop Paper Writing Workbench (provisional)
- Outcome: Formal `My-Researcher` module integration (Prisma persistence + repository interfaces + HTTP API + approved HTML-mock-backed desktop Paper Writing & Multi-Round Review Workbench UI) exposing manuscript versions, claim-evidence ledger, multi-round review panel traces, escalation checkpoints, and final submission package export.
- Approach: Swap the Phase 1 file-backed `PaperWritingWorkspaceRepository` for a Prisma-backed implementation via repository interfaces; add HTTP routes/controllers; produce and get user approval on a standalone HTML UI mock per `AGENTS.md` before implementing desktop renderer surfaces.
- Planned changes:
  1. Add Prisma models, migration (`prisma/migrations/AGENTS.md`), repositories, and backend HTTP routes/controllers.
  2. Design and obtain approval for standalone HTML mock of the Paper Writing & Review Workbench (`docs/context/ui/current-state-alignment.md`).
  3. Implement desktop UI integrated into `apps/desktop/` and verify end-to-end API/UI flows on a shipping-config client build.
- Affected boundaries / entry points: `prisma/schema.prisma`, `docs/context/db/schema.json`, `apps/backend/`, `apps/desktop/`, `ui/styles/`.
- Dependencies: Phase 2 closure; user approval of standalone HTML UI mock.
- Exit criteria: End-to-end writing management, multi-round heterogeneous review monitoring, human escalation/sign-off, and artifact export work through the desktop workbench with `pnpm db:context:check`, typecheck, lint, UI match check, and targeted tests passing.
- Verification: `phase3-persistence-and-api-closure`, `phase3-desktop-workbench-e2e`, `phase3-desktop-ui-mock-conformance`.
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

- Status: ready
- Authorized boundary: through phase 1
- [x] Decisions: user confirmed all Phase 1 top-level decisions including the 3-family native CLI runner lineup and zero-blast-radius shared debate-primitive extraction (2026-12-11).
- [x] Design: Phase 1 settled architecture, repository seams, CLI sandbox rules, and module boundaries are recorded in `02-architecture.md`.
- [x] Route: Phase 1 is concrete and executable with exit, verification, and recovery criteria; Phases 2–4 are marked `(provisional)`.
- [x] Verification: Phase 1–4 verification items (including regression checks and live CLI preflight) are scheduled in `verification.md`.

## Risks and recovery

| Risk | Detection | Mitigation | Recovery / rollback |
|---|---|---|---|
| Review panel hallucinated P0/P1 or infinite nitpick loops | Same or trivial findings recur across rounds; round count hits cap without reducing real defects | Author triage must verify every finding against code/math/data; rejected items become `off-limits`; freeze acceptance criteria per cycle and enforce hard round cap (max 4) | Escalate concise residual summary to Human PI at round cap instead of looping |
| Cross-model CLI runner instability, quota exhaustion, or auth/config leakage | Runner timeout, non-zero exit, or unexpected host config read in trace | Enforce per-CLI isolation (`CODEX_HOME=~/.codex-my-researcher`, `claude --restricted --no-session-persistence`, `gemini --approval-mode plan --sandbox`); record full trace on failure; support explicit runner swap or 2-family degradation | Mark attempt `failed_runtime` with preserved trace and retry or swap runner without corrupting draft state |
| Silent numerical or claim drift between upstream experiments and manuscript LaTeX | Table values or scope claims diverge from sealed observations or raw JSON | Enforce Claim-to-Evidence-to-Table ledger and dedicated Code-to-Table Auditor role reading raw scripts/JSON alongside `.tex` | Block convergence gate until ledger mismatch is fixed and re-verified |
| Premature UI/DB lock-in before agent workflow proves effective | Frequent schema churn while iterating on writing/review prompts and tools | Strict B-then-A pacing: solidify Phase 1–2 CLI/agent core behind a swappable repository interface first; defer Prisma migration and desktop UI to Phase 3 | Re-iterate contracts in Phase 1 without breaking migrations or UI |

## Phase closeout

- Review: Architecture & diff audit against `AGENTS.md` invariants, `M-001` non-regression, and real-manuscript gate checks.
- Record update: Update `01-status.md`, `02-architecture.md`, `verification.md`, and run `node .ai/scripts/ctl-project-governance.mjs sync --task T-160 --apply` + `lint`.
- Checkpoint: Verified code/artifact commit carrying `Task: T-160` trailer after each closed phase.
