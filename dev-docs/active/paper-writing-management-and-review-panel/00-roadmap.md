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
| Phase 2 upstream compiler intake mode | A: Consume narrow read-only repository interfaces (`Pick<..., ...>`) directly in backend services AND accept a schema-validated `UpstreamKnowledgeRawSnapshot` JSON via CLI (`compile-upstream --snapshot`), keeping Phase 2 Postgres-independent yet zero-rewrite-ready for Phase 3; B: Wire Prisma DB connections directly into CLI scripts in Phase 2 | **Option A**: repository-interface compiler + offline snapshot CLI intake (zero premature Prisma coupling in Phase 2) | decided | Researcher | User confirmation 2026-12-11 | Enables full upstream projection tests with in-memory/fixture repositories now and seamless Prisma injection in Phase 3 |
| Phase 2 on-demand knowledge retrieval surface | A: Persist read-only `knowledge-bundle.json` + compiled `.bib` in workspace artifacts, inject a concise claim-ceiling/risk/numeric digest into prompts, and provide a deterministic read-only `query-knowledge` CLI/service tool (deferring live backend MCP server hosting to Phase 3); B: Launch a standalone MCP server process in Phase 2 | **Option A**: compiled read-only bundle + prompt digest + deterministic `query-knowledge` service/CLI in Phase 2; live backend MCP exposure in Phase 3 | decided | Researcher | User confirmation 2026-12-11 | Keeps Phase 2 self-contained, auditable, and read-only across all CLI runners (`codex`, `claude`, `gemini`) |
| Phase 3 desktop UI integration surface | A: Full-surface `PaperWritingToolView` launched from Paper Workspace's Writing stage (matching `ExperimentFoundationToolView` & `AdvancedLiteratureToolView` in `App.tsx`) plus a compact status/launch card inside `ExperimentAndWritingCards.tsx`; B: Squeeze all multi-round review traces, claim ledger, knowledge query, and gate outputs into the narrow right floating drawer | **Option A**: calm full-surface `PaperWritingToolView` launched from Paper Workspace + compact inline Writing stage summary card, preceded by a standalone HTML mock at `~/Desktop/html-communication/paper-writing-workbench/` for user approval | decided | Researcher | User confirmation 2026-12-11 | Preserves `docs/context/ui/current-state-alignment.md` single-shell discipline while giving dense multi-round review traces & escalation decisions clean visual hierarchy |
| Phase 3 Prisma persistence & binary artifact split | A: 5 normalized Prisma models (`PaperWritingProject`, `PaperWritingKnowledgeBundle`, `PaperWritingReviewRound`, `PaperWritingTraceArtifact`, `PaperWritingEscalation`, all index/FK names `<=63B` pinned via `map:`) while large compiled PDFs and rendered page PNGs stay on local disk referenced by path + SHA-256; B: Store PDFs/PNGs as bytea blobs in Postgres | **Option A**: structured metadata/rounds/dispositions/traces/escalations in Postgres + binary PDF/PNG build outputs on local disk with SHA-256 provenance | decided | Researcher | User confirmation 2026-12-11 | Keeps Postgres lean, passes `pnpm ci:prisma-drift` & `pnpm db:context:check`, and matches existing `PaperWorkspaceFileDiffSnapshot` conventions |
| P516 Cycle 1 interpretation | Select the pending interpretation or revisit measurement | Keep the topic and defer closure. Isolated model reviews are allowed for development. | decided | Researcher | Explicit deferral and later permission for model review and a bounded ten-hour exploration | The exploration ended on 2026-12-15. Scientific sign-off remains with the researcher. |
| P516 reader diagnostic | Separate reference selection from answer formatting | Run three matched response formats on fresh development units with missing-link controls. | decided | Researcher | Recorded 2026-12-15 authorization for the cloud manifest, cross-family review and a bounded readout (USD 10 ceiling) | The 7B reader failed G2. Keep the eight natural effect comparisons on hold. |
| P516 scientific scope | Decide which claims the ranking proofs, list certificates and reader results support | Retain the topic. Consider finite-list mechanism claims separately from any natural-language effect. | proposed | Researcher | Pending scientific review with the original interpretation still deferred | A 14B replication remains optional. Model-assisted prior-art reviews inform the decision. |
| Publication scope for this cleanup | Isolate independently verifiable work from existing unpublished history | Base the public commit directly on the public main branch. Limit it to offline Paper 2 scoring, verification, tests and usage guidance. | decided | Researcher | Explicit scope selection on 2026-12-16 | Keep private research assets, project records, unrelated commits and local runtime checks out of the public update. |

### Assumptions

| Assumption | Risk if wrong | Validation |
|---|---|---|
| Local `codex` (`~/.codex-my-researcher`), `claude` (`~/.claude`), and `gemini` (`~/.gemini`) installations have active authenticated sessions for live smoke checks | Live 3-family smoke test degrades to single-family or mocked mode until remaining families are re-authenticated | Verified 2026-12-11: `codex 0.174.0` (`gpt-6.2-sol`) is authenticated and passed live review+triage convergence; `gemini` and `claude` auth deferred by user (`phase4-live-multi-family-authenticated-smoke`) |
| Existing `topic-selection`, `literature-processing`, and `paper-implementation` repositories expose sufficient read surfaces to compile rich upstream writing context without breaking historical immutability | Upstream knowledge reuse falls back to sparse numeric summaries only | Verified 2026-12-11: `PaperWorkspaceRecord` anchors `title_card_id`, `literature_topic_id`, `paper_project_id`, and `implementation_project_id`, and all 4 upstream repository families expose typed read-only list/find surfaces |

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
- Verification: `phase1-shared-debate-contracts` (passed), `phase1-latex-blind-repro-gates` (passed), `phase1-heterogeneous-panel-convergence` (passed: deterministic/mocked 3-family convergence + quota fallback + live 3-family CLI flag/trace verification + live authenticated Codex CLI review+triage convergence). **Phase 1 closed (`af33a976` + live Codex verification 2026-12-11)**; remaining >=2-family authenticated live smoke moved to `phase4-live-multi-family-authenticated-smoke` per user deferral of Gemini/Claude OAuth login.
- Recovery: Purely additive modules (`packages/shared/src/research-lifecycle/paper-writing*`, `apps/backend/src/services/paper-writing/`, `scripts/paper-writing-cli.mjs`); revert cleanly with zero migration or existing-module impact.

### Phase 2 — Upstream Knowledge Compiler & External Import Bridge
- Outcome: First-class, hash-verified compilation of accumulated upstream `My-Researcher` research knowledge (`literature-processing`, `topic-selection`, `experiment-foundation`, and `paper-implementation` / `ScientificWritingDelivery`) into structured `WritingProjectContext` + `CompiledWritingKnowledgeBundle` packets—with full schema parity for external local-directory imports and a deterministic on-demand read-only knowledge query surface wired into the writing/review prompts.
- Approach: Build pure Phase 2 knowledge/query contracts in `packages/shared/src/research-lifecycle/paper-writing-knowledge-contracts.ts`; implement a strictly read-only `UpstreamKnowledgeCompilerService` consuming narrow repository interfaces (`Pick<..., ...>`) or offline JSON snapshots without touching upstream repositories; implement `LocalDirectoryImportAdapter` projecting external CS LaTeX folders (`.tex`, `.bib`, optional proof note & JSON supplement artifacts) into the exact same contracts; wire bundle persistence, prompt digests (claim ceilings, forbidden overclaims, sealed numeric rows, negative results, known debate risks), and `query-knowledge` / `compile-upstream` / `import-local` CLI subcommands.
- Planned changes:
  1. **Shared knowledge bundle & query contracts** (`packages/shared/src/research-lifecycle/paper-writing-knowledge-contracts.ts` + schema tests):
     - AJV-validated `CompiledWritingKnowledgeBundle` (`literature_catalog[]`, `compiled_bibtex`, `motivation_and_problem[]`, `prior_risks_and_conflicts[]`, `admitted_claims[]`, `rejected_or_forbidden_overclaims[]`, `sealed_numeric_rows[]`, `negative_results_and_limitations[]`, `upstream_anchors`, `bundle_hash`), `UpstreamKnowledgeRawSnapshot`, and `KnowledgeQueryRequest`/`KnowledgeQueryResult`.
  2. **Read-only Upstream Knowledge Compiler** (`apps/backend/src/services/paper-writing/upstream-knowledge-compiler.ts` + unit/integration tests):
     - Reads via narrow `Pick<..., ...>` interfaces from `PaperWorkspaceRepository`, `LiteratureRepository`, `TopicSelectionEvidenceMapRepository`, `TopicSelectionV1bTopicPackageRepository`, `TopicSelectionRecheckRiskMemoryRepository`, `PaperImplementationMotiveRepository`, `PaperImplementationResultClaimDossierRepository`, and `PaperImplementationAuditCheckpointRepository` (or from `UpstreamKnowledgeRawSnapshot`).
     - Projects admitted `ClaimCandidate`s + sealed `ScientificWritingDelivery` numeric rows into `WritingProjectContext.claim_evidence_ledger[]` with verbatim values and pinned `dossier_hash` / `ScientificWritingDelivery.content_hash`, failing closed on blocked dossiers or hash drift; generates grounded `compiled-references.bib`.
  3. **External Local-Directory Import Parity Adapter** (`apps/backend/src/services/paper-writing/local-directory-import-adapter.ts` + unit tests):
     - Scans a local CS LaTeX workspace (`.tex`, `.bib`, optional `proof_note_tex`, optional `supplement_root` JSON artifacts / optional `claim-ledger.json`), extracts BibTeX entries, LaTeX section/theorem/table anchors, and SHA-256 artifact digests, and produces schema-identical `WritingProjectContext` + `CompiledWritingKnowledgeBundle` (`source_mode: 'local_import'`).
  4. **On-Demand Knowledge Query Service & Review Panel Prompt Integration** (`apps/backend/src/services/paper-writing/knowledge-query-service.ts`, additive updates to `workspace-repository.ts` and `multi-round-review-panel-service.ts`):
     - Adds `saveKnowledgeBundle` / `loadKnowledgeBundle` to `PaperWritingWorkspaceRepository`; provides deterministic filtered lookup (`queryKnowledgeBundle`); enriches panelist/triage/writer prompts with a bounded Upstream Knowledge & Claim-Ceiling Digest (forbidden overclaims, sealed numbers, negative results, known debate risks, grounded BibTeX keys).
  5. **CLI Subcommands** (`scripts/paper-writing-cli.mjs`):
     - Adds `compile-upstream`, `import-local`, and `query-knowledge` commands and verifies real-manuscript import + mocked multi-round review parity on a Paper 1 SIGIR scratch copy.
- Affected boundaries / entry points: `packages/shared/src/research-lifecycle/`, `apps/backend/src/services/paper-writing/`, `scripts/paper-writing-cli.mjs`. Zero writes to existing upstream `literature-processing`, `topic-selection`, `experiment-foundation`, or `paper-implementation` repositories or runtime services.
- Dependencies: Phase 1 closed; user confirmation of the 2 Phase 2 decisions + authorization `through phase 2`.
- Exit criteria:
  - `pnpm typecheck`, `pnpm lint`, `packages/shared` tests, and `paper-writing` + `M-001` non-regression tests pass cleanly.
  - Full-lifecycle upstream repository fixture compiles into a schema-valid `WritingProjectContext` + `CompiledWritingKnowledgeBundle` + grounded `.bib` with intact provenance hashes, preserved negative results / forbidden overclaims, fail-closed hash-drift rejection, and zero silent numeric drift (`phase2-upstream-knowledge-projection`).
  - External local CS LaTeX directory (including real Paper 1 SIGIR scratch copy) compiles via `import-local` into identical contracts accepted seamlessly by `query-knowledge`, `gates`, and `review` (`phase2-local-import-parity`).
- Verification: `phase2-upstream-knowledge-projection` (passed), `phase2-local-import-parity` (passed). **Phase 2 closed (2026-12-11)**.
- Recovery: Purely additive modules under `packages/shared` and `apps/backend/src/services/paper-writing/`; read-only projections leave upstream repositories untouched and revert cleanly with zero migration impact.

### Phase 3A — Prisma Persistence, Backend HTTP API & Desktop Workbench HTML Mock
- Outcome: Formal backend persistence (`PrismaPaperWritingWorkspaceRepository` + versioned migration + `docs/context/db/schema.json` alignment), Fastify HTTP API (`/paper-writing/**` wired directly to live upstream `My-Researcher` repositories in `apps/backend/src/app.ts`), full backend integration + Prisma drift verification, AND a standalone static HTML UI mock (`~/Desktop/html-communication/paper-writing-workbench/index.html`) ready for user review before Phase 3B desktop TSX implementation.
- Approach: Follow `prisma/migrations/AGENTS.md` and `sync-db-from-prisma` to add 5 additive Prisma models (`pw_writing_*` pinned short index/FK names `<= 63` bytes); implement `PrismaPaperWritingWorkspaceRepository` against the existing `PaperWritingWorkspaceRepository` interface with zero rewrite of Phase 1–2 orchestration/compiler services; wire `PaperWritingController` + `registerPaperWritingRoutes` into `apps/backend/src/app.ts` using live upstream repositories (`paperWorkspaceRepository`, `literatureRepository`, `topicSelection*`, `paperImplementation*`); design and deliver the standalone static HTML mock strictly honoring `ui/styles/tokens.css`, `contract.css`, and `paper-workspace.css` (`morethan.light` / `morethan.dark`).
- Planned changes:
  1. **Prisma schema, migration & DB context alignment** (`prisma/schema.prisma`, `prisma/migrations/<ts>_add_paper_writing_workbench_tables/migration.sql`, `docs/context/db/schema.json`):
     - Add `PaperWritingProject`, `PaperWritingKnowledgeBundle`, `PaperWritingReviewRound`, `PaperWritingTraceArtifact`, and `PaperWritingEscalation` models with pinned `map:` names (`<= 63` bytes).
     - Validate via disposable shadow DB (`pnpm ci:prisma-drift`) and sync/verify `pnpm db:context:sync` + `pnpm db:context:check`.
  2. **Prisma repository implementation** (`apps/backend/src/repositories/prisma/prisma-paper-writing-workspace-repository.ts` + unit/Prisma tests):
     - Implements `PaperWritingWorkspaceRepository` (`createProject`, `loadProject`, `listProjects`, `saveKnowledgeBundle`, `loadKnowledgeBundle`, `saveTraceArtifact`, `appendLedgerSnapshot`, `saveRoundRecord`, `listRoundRecords`, `recordEscalation`, `loadEscalation`) plus explicit escalation resolution (`resolveEscalation`) and trace lookup (`getTraceArtifact`).
     - Business services remain strictly behind `PaperWritingWorkspaceRepository` (never import Prisma directly).
  3. **Backend HTTP API & live upstream wiring** (`apps/backend/src/controllers/paper-writing-controller.ts`, `apps/backend/src/routes/paper-writing-routes.ts`, `apps/backend/src/routes/paper-writing-routes.integration.test.ts`, additive wiring in `apps/backend/src/app.ts`):
     - Endpoints under `/paper-writing`:
       - `GET /paper-writing/projects`, `GET /paper-writing/projects/:projectId`
       - `POST /paper-writing/projects/compile-upstream` (compiles live from `workspace_id` using real backend upstream repositories!)
       - `POST /paper-writing/projects/import-local` (local CS LaTeX directory import)
       - `GET /paper-writing/projects/:projectId/knowledge` & `POST /paper-writing/projects/:projectId/knowledge/query`
       - `POST /paper-writing/projects/:projectId/gates` (runs deterministic LaTeX/Overfull/page-budget/blind/repro gates)
       - `POST /paper-writing/projects/:projectId/review` (executes bounded multi-round review cycle; supports `mode: 'live' | 'mocked'`, `review_only`, `max_rounds`)
       - `GET /paper-writing/projects/:projectId/rounds` & `GET /paper-writing/projects/:projectId/rounds/:roundIndex/traces/:artifactName`
       - `GET /paper-writing/projects/:projectId/escalation` & `POST /paper-writing/projects/:projectId/escalation/resolve` (explicit human PI sign-off / scope resolution)
       - `POST /paper-writing/projects/:projectId/export-package` (exports verified submission summary manifest + blind-hygiene/gate certificate + grounded `.bib` into target artifact dir)
     - Wired cleanly in `apps/backend/src/app.ts`: uses `PrismaPaperWritingWorkspaceRepository` when `PAPER_WORKSPACE_REPOSITORY === 'prisma'`, and `FilePaperWritingWorkspaceRepository` (under isolated local data root) in memory/test mode.
  4. **Standalone static HTML UI mock** (`~/Desktop/html-communication/paper-writing-workbench/index.html`):
     - Grounded strictly in `My-Researcher`'s `morethan.light` / `morethan.dark` token scale, `data-ui` contracts, and calm `paper-workspace.css` layout.
     - Demonstrates: (a) compact Writing & Review launch card inside Paper Workspace's Writing stage, and (b) full-surface `PaperWritingToolView` with Project/Venue Header + Deterministic Gate Strip, Round Timeline & 3-Family Heterogeneous Panelist Trace Inspector + 1-to-1 Author Dispositions + Off-Limits Badges, Human PI Escalation Sign-Off Card, Claim-to-Evidence Ledger & On-Demand Knowledge Query Drawer, and Submission Package Export view.
- Affected boundaries / entry points: `prisma/schema.prisma`, `prisma/migrations/`, `docs/context/db/schema.json`, `apps/backend/src/repositories/prisma/`, `apps/backend/src/controllers/`, `apps/backend/src/routes/`, `apps/backend/src/app.ts`, `~/Desktop/html-communication/paper-writing-workbench/`. Zero edits to `apps/desktop/` until HTML mock is approved.
- Dependencies: Phase 2 closed; user confirmation of the 2 Phase 3 decisions + authorization `through phase 3a`.
- Exit criteria:
  - `pnpm ci:prisma-drift` passes against a disposable shadow DB; `pnpm db:context:check`, `pnpm typecheck`, and `pnpm lint` pass cleanly.
  - `paper-writing-routes.integration.test.ts` and Prisma repository tests pass (`phase3-persistence-and-api-closure`) with zero regression in existing `paper-workspace-routes` or `M-001` tests.
  - Standalone HTML mock delivered at `~/Desktop/html-communication/paper-writing-workbench/index.html` and ready for user review before Phase 3B.
- Verification: `phase3-persistence-and-api-closure` (passed). **Phase 3A closed (2026-12-11)**; standalone static HTML mock delivered at `/Users/yurui/Desktop/html-communication/paper-writing-workbench/index.html` and awaiting user review/approval before Phase 3B.
- Recovery: Additive Prisma tables (no destructive alterations to existing tables), isolated `/paper-writing/**` Fastify plugin, and out-of-repo HTML mock; roll back cleanly without touching existing `M-001` data.

### Phase 3B — Desktop Paper Writing & Multi-Round Review Workbench UI
- Outcome: Production React/TypeScript Paper Writing & Multi-Round Review Workbench integrated into `apps/desktop/src/renderer/` matching the user-approved de-noised v2 HTML mock verbatim, verified on a shipping-configuration Electron desktop build.
- Approach: Allowlist `/paper-writing/` in Electron main `desktop:governance-request` IPC (`apps/desktop/src/main/main.ts`) and read-only GET patterns in `packages/shared/src/research-lifecycle/loopback-authority.mjs`; add typed desktop API client (`paper-writing-api.ts`) and researcher-facing zero-noise display formatters (`paper-writing-formatters.ts`); mount calm `PaperWritingEntryCard` inside `PaperWorkspaceShell.tsx` plus sidebar jump link; implement calm 2-column `PaperWritingToolView.tsx` (State 2 workbench + State 3 human decision view + upstream sync / local import intake) strictly styled via existing `--pw-*` tokens in `ui/styles/paper-workspace.css` (zero inline styles, zero raw hex colors).
- Planned changes:
  1. Allowlist `/paper-writing/` in `apps/desktop/src/main/main.ts` and read-only GET patterns in `packages/shared/src/research-lifecycle/loopback-authority.mjs`.
  2. Implement `apps/desktop/src/renderer/paper-writing/{paper-writing-api.ts,paper-writing-formatters.ts,paper-writing-formatters.unit.test.ts,PaperWritingEntryCard.tsx,PaperWritingToolView.tsx}` and wire into `App.tsx`, `PaperWorkspaceShell.tsx`, `PaperWorkspaceSidebar.tsx`, and `ui/styles/paper-workspace.css`.
  3. Run UI style/token/noise audit (`current-state-alignment.md`), desktop typecheck, governance lint, and real shipping-configuration Electron E2E walk with screenshot verification.
- Affected boundaries / entry points: `apps/desktop/src/main/main.ts`, `packages/shared/src/research-lifecycle/loopback-authority.mjs`, `apps/desktop/src/renderer/App.tsx`, `apps/desktop/src/renderer/paper-workspace/`, `apps/desktop/src/renderer/paper-writing/`, `ui/styles/paper-workspace.css`.
- Dependencies: Phase 3A closure AND explicit user approval of the de-noised v2 standalone HTML mock (approved 2026-12-12).
- Exit criteria: Desktop UI matches the approved HTML mock (`phase3-desktop-ui-mock-conformance`), passes `pnpm typecheck` / `pnpm lint` / zero inline styles & raw hex audit, and completes the shipping-config Electron E2E walk (`phase3-desktop-workbench-e2e`).
- Verification: `phase3-desktop-ui-mock-conformance` (passed), `phase3-desktop-workbench-e2e` (passed). **Phase 3B closed (2026-12-12)**.
- Recovery: Isolated `paper-writing/` renderer directory and additive route/entry hooks; revert cleanly with zero impact on existing Paper Workspace flows.

### Phase 4 — Full-Lifecycle Dogfooding Validation on Paper 2
- Outcome: End-to-end operational validation by running Paper 2 cleanly from `topic-selection` through `paper-implementation` into `paper-writing` and multi-round heterogeneous review, feeding real-flow findings back to harden the module.
- Approach: Execute Paper 2 through the full `My-Researcher` lifecycle rather than extracting from the PhD opening proposal; verify upstream knowledge reuse, autonomous multi-round panel convergence, minimal human stops, and publication-grade LaTeX + anonymous supplement output.
- Planned changes:
  1. Resume from the existing P516 Cycle 1 interpretation review. Align the evidence plan with the researcher. Continue to the writing intake once Paper Implementation issues its verified delivery.
  2. Record real-flow quality, latency, escalation, and provenance findings and resolve blocking defects.
- Affected boundaries / entry points: Full lifecycle handoff (`topic-selection` -> `paper-implementation` -> `paper-writing`).
- Dependencies: Phase 3B closed. Upstream scientific review and numeric delivery remain with Paper Implementation. The live multi-family check requires a second authenticated CLI family.
- Exit criteria: Paper 2 completes at least one full multi-round writing-and-review cycle using genuine upstream `My-Researcher` knowledge with verified provenance and zero blind-review leaks.
- Verification: `phase4-paper2-full-lifecycle-dogfood`, `phase4-live-multi-family-authenticated-smoke`.
- Recovery: Paper 2 manuscript files remain versioned independently so module adjustments never endanger paper content.

## Kickoff gate

- Status: pending
- Authorized boundary: through phase 3b (plus development-only `readout-v2`, natural-source priority audit, prior-art originality audit, and real-list exact rational certification)
- [ ] Decisions: The researcher deferred Cycle 1 (`a5e6bd69`). Confirm the claim limits and next evidence plan separately from any disposition of that proposal.
- [x] Design: Phase 1–3 settled design (CLI core, upstream knowledge compiler, Prisma persistence, HTTP API, Electron IPC allowlist, and calm 2-column desktop workbench) is recorded in `02-architecture.md`.
- [ ] Route: Phases 1–3B closed. The 7B development result and exact list certificates leave natural method effects unresolved. A verified Paper Implementation delivery remains a prerequisite for writing.
- [x] Verification: All Phase 1–3 verification items have passed; remaining Phase 4 verification items (`phase4-paper2-full-lifecycle-dogfood`, `phase4-live-multi-family-authenticated-smoke`) are scheduled in `verification.md`.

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
