# Architecture

## Context and current state

The writing and review module consumes an immutable numeric handoff from upstream research services.
- `literature-processing` owns managed literature ingestion, fulltext preprocessing, chunk embeddings, and retrieval.
- `topic-selection` (`T-150`, `T-153`) owns retrieval-native Debate (`debate-retrieval-request`), linked multi-round carry-over (`delta_hash`, `prior_role_artifact_hashes`), `TopicSelectionBoundedDebateCoreService` (append-only role turns, parallel fan-out `DivergentDebateLoopResult`, `loop_transcript_hash`), and the `F-003` product-driven `codex_cli` execution line (`TopicSelectionCodexCliRunnerService`: isolated `CODEX_HOME`, non-throwing `RunOutcome`, observed `runner_version`, scoped MCP handles, full trace provenance).
- `paper-implementation` (`T-156`, `T-159`) owns motive evidence boards, validation cycles, sealed scientific observations, negative-result reviews, `paper-implementation-trace-debate-semantics.ts` (1-to-1 finding-to-disposition coverage, non-empty evidence refs for `resolved`/`rebutted`, single shared evaluator across runtime and admission), `paper-implementation-debate-policy.ts` (deterministic tier upgrade when skeptic findings exist), and `PaperImplementationWritingDeliveryService` (`ScientificWritingDelivery`), which projects immutable numeric rows without generating prose, LaTeX, figures, or review cycles.
- Local toolchain verified on host (2026-12-11): `codex 0.174.0` (`~/.codex-my-researcher` present), `claude 2.1.289` (`~/.claude` present, supports `--print --output-format json --json-schema --restricted --no-session-persistence --tools --effort`), `gemini 0.70.0` (`~/.gemini` present, supports `-p -o json --approval-mode plan --sandbox`), TeX Live 2024 (`pdflatex`, `bibtex`), `pdfinfo`, `pdftoppm`, `python3 3.12.6`, `node v26.5.0`, `pnpm 9.0.0`.

## Settled design and boundaries

1. **Progressive B-then-A module architecture**:
   - All Phase 1 domain contracts and debate-convergence evaluators live as pure, zero-side-effect TypeScript modules in `packages/shared/src/research-lifecycle/`.
   - All Phase 1 writing/review orchestration services live in `apps/backend/src/services/paper-writing/` and depend strictly on a `PaperWritingWorkspaceRepository` interface—backed by versioned local JSON/artifact files in Phase 1–2 and swapped seamlessly to a Prisma repository in Phase 3 without rewriting orchestration or contracts.
   - A thin CLI entrypoint (`scripts/paper-writing-cli.mjs`) drives the Phase 1–2 services directly from the terminal.
2. **Scope boundary**: Strictly CS top-conference English LaTeX manuscripts (main paper, optional companion proof note, anonymous reproducibility supplement, venue profiles). Chinese papers, degree theses, and opening proposals are excluded.
3. **Debate & convergence semantics (modeled directly on `paper-implementation-trace-debate-semantics.ts` & `T-150`)**:
   - Pure shared module `packages/shared/src/research-lifecycle/research-debate-convergence-primitives.ts` enforces:
     - Unique finding IDs, severity (`P0`–`P3`), exact locator, falsifiable evidence, and reviewer challenge field.
     - Exact 1-to-1 finding-to-disposition coverage (`accepted_fix`, `scoped_clarify`, `rejected_with_evidence`); every disposition cites non-empty verification evidence (file/line, script output, or theorem step).
     - `off_limits_finding_ids` carry-over across delta rounds so rejected/closed findings cannot silently reopen unless invalidated by new evidence.
     - Deterministic convergence evaluator: converges when verified open P0/P1 count = 0 and all deterministic submission gates pass; hard-stops and escalates a concise residual packet to the human PI if verified P0/P1 findings remain at `max_rounds` (default 4) or require a human scope/experiment choice.
   - Existing `M-001` debate services are NOT modified in Phase 1 (zero regression risk).
4. **Cross-model heterogeneous runner layer & read/write sandbox separation**:
   - `HeterogeneousRunnerAdapter` standardizes execution across model families (`codex`, `claude`, `gemini`, plus `mocked` for deterministic unit/integration tests) using non-throwing `RunOutcome` (`succeeded | failed` with full trace events, observed binary version, model ID, reasoning effort, usage, and stderr tail).
   - **Cold-read reviewers run strictly `read-only`**:
     - `codex`: isolated `CODEX_HOME`, `sandbox: read-only`, structured output schema.
     - `claude`: `--print --output-format json --json-schema <schema> --restricted --no-session-persistence --tools Read,Grep,Glob`.
     - `gemini`: `-p <prompt> -o json --approval-mode plan` (read-only mode).
   - **Author / Writer / Typesetter / Packager roles** receive workspace-scoped write access strictly confined to the active manuscript workspace directory, paired with deterministic build/verification tools.
   - Default heterogeneous role mapping (overridable per venue/run config):
     - Theory & Math Referee -> `claude` (read-only, high/xhigh effort)
     - Code-to-Table & Experiment Auditor -> `codex` (read-only, high effort)
     - Venue Area Chair -> `gemini` (read-only, plan mode)
     - Layout, Visual & Double-Blind Inspector -> deterministic gate runner + multimodal visual check (`claude` or `gemini` reading rendered page PNGs)
     - Writer / Triage / Typesetter / Packager -> `codex` (workspace-write scoped to manuscript workspace)
5. **Deterministic submission gates** (`deterministic-latex-gates.ts`):
   - Multi-pass `pdflatex` + `bibtex` compilation (0 errors, 0 Overfull `\hbox` warnings over threshold).
   - Strict venue page-budget verification via `pdfinfo` and `pdftotext` (e.g., SIGIR: strict 9.00 body pages + Page 10 pure `REFERENCES`).
   - High-DPI page rasterization via `pdftoppm` for visual audit artifacts.
   - Double-blind zero-leak scan across `.tex`, compiled PDF text, and supplement files (rejecting configured personal usernames, local host paths, private repo links, non-anonymous emails).
   - Optional clean-`/tmp` reproducibility verification when the manifest declares an offline reproduction command.

## Interfaces and contracts

Phase 1 defines and AJV-validates the following core contracts in `packages/shared/src/research-lifecycle/`:
- **`VenueProfile`**: `venue_id` (`sigir | acl | vldb | www | neurips | custom`), `body_page_limit`, `references_unlimited`, `double_blind`, `latex_class`, `overfull_pt_limit`, `default_max_rounds`.
- **`WritingProjectContext`**: `project_id`, `source_mode` (`my_researcher_upstream | local_import`), `venue_profile`, `workspace_root`, `manuscript_entry_tex`, `proof_note_tex?`, `supplement_root?`, `claim_evidence_ledger[]`, `forbidden_identity_terms[]`, `repro_command?`.
- **`HeterogeneousRunnerOutcome`**: `{ status: 'succeeded' | 'failed', runner_family: 'codex' | 'claude' | 'gemini' | 'mocked', runner_version, model_id, role_slot, sandbox_mode: 'read-only' | 'workspace-write', reasoning_effort, structured_output?, raw_message?, usage?, trace_artifact_ref, error_code?, stderr_tail? }`.
- **`MultiRoundReviewPacket` & `FindingDispositionLedger`**: Per-round panelist outputs (`round_index`, `delta_base_hash`, `findings[]`), author factual triage (`dispositions[]`, `off_limits_ids[]`), `open_p0_p1_count`, `decision` (`converged | continue_delta_round | escalate_to_human`).
- **`DeterministicSubmissionGateReport`**: `compile_ok`, `overfull_count`, `body_page_count`, `references_start_page`, `rendered_page_pngs[]`, `blind_leak_hits[]`, `repro_check_status`.
- **`PaperWritingWorkspaceRepository`**: Async repository interface (`createProject`, `loadProject`, `saveKnowledgeBundle`, `loadKnowledgeBundle`, `saveRoundArtifacts`, `appendLedgerSnapshot`, `recordEscalation`) implemented first on disk (`rounds/r##/...`) and later via Prisma in Phase 3.

### Phase 2 settled design & upstream read seams
6. **Upstream anchor & strictly read-only repository seams**:
   - `PaperWorkspaceRecord` connects all 4 upstream knowledge pillars (`title_card_id`, `literature_topic_id`, `paper_project_id`, `implementation_project_id`).
   - `UpstreamKnowledgeCompilerService` consumes narrow `Pick<..., ...>` read-only interfaces across `PaperWorkspaceRepository`, `LiteratureRepository` (citations, digests, fulltext sections/paragraphs/anchors), `TopicSelectionEvidenceMapRepository` + `TopicSelectionV1bTopicPackageRepository` + `TopicSelectionRecheckRiskMemoryRepository` (evidence conflict sets, accepted risks, decision memories, topic package), and `PaperImplementationMotiveRepository` + `PaperImplementationResultClaimDossierRepository` + `PaperImplementationAuditCheckpointRepository` (motive assertions, `ClaimCandidate`s with scope & `forbidden_overclaims`, `ImplementationDossier`, `PaperImplementationWritingEntryPacket` / sealed `ScientificWritingDelivery` numeric rows, failed/inconclusive/negative result refs, and audit checkpoints).
   - Compiler fails closed on blocked dossiers or hash mismatches between `ImplementationDossier.dossier_hash`, `PaperImplementationWritingEntryPacket.dossier_hash`, and `ScientificWritingDelivery.content_hash`, preventing silent numerical or scope drift.
7. **Unified `CompiledWritingKnowledgeBundle` (`PaperWritingKnowledgeBundle@v1`) & Local-Import Parity**:
   - Both `UpstreamKnowledgeCompilerService` (`source_mode: 'my_researcher_upstream'`) and `LocalDirectoryImportAdapter` (`source_mode: 'local_import'`) compile into identical AJV-validated `WritingProjectContext` + `CompiledWritingKnowledgeBundle` artifacts (`bundle_hash`, `literature_catalog[]`, `compiled_bibtex`, `motivation_and_problem[]`, `prior_risks_and_conflicts[]`, `admitted_claims[]`, `rejected_or_forbidden_overclaims[]`, `sealed_numeric_rows[]`, `negative_results_and_limitations[]`).
8. **On-Demand Knowledge Query Surface & Prompt Grounding**:
   - `KnowledgeQueryService` supports deterministic read-only queries (`literature`, `fulltext_anchors`, `claims`, `numeric_rows`, `risks_conflicts`, `negative_results`, `motives`) via TypeScript API and `scripts/paper-writing-cli.mjs query-knowledge`.
   - `MultiRoundReviewPanelService` injects a bounded Upstream Knowledge & Claim-Ceiling Digest into panelist, triage, and writer prompts when a knowledge bundle is attached to the project.

### Phase 3 settled persistence, API & desktop UI integration boundaries
9. **Prisma persistence (`prisma/schema.prisma` + `PrismaPaperWritingWorkspaceRepository`)**:
   - Five additive normalized tables with pinned short constraint/index names (`<= 63` bytes per `prisma/migrations/AGENTS.md`):
     - `PaperWritingProject` (`pwp_pkey`, optional FK to `PaperWorkspace` `onDelete: SetNull`, stores `WritingProjectContext` metadata + `claimEvidenceLedgerJson`)
     - `PaperWritingKnowledgeBundle` (`pwkb_pkey`, 1-to-1/latest per project, stores compiled `CompiledWritingKnowledgeBundle` JSON + `bundleHash` + `compiledBibtex`)
     - `PaperWritingReviewRound` (`pwrr_pkey`, unique `(projectId, roundIndex)`, stores `MultiRoundReviewRoundRecord` JSON, `decision`, `openP0P1Count`, `allGatesPassed`, `loopTranscriptHash`)
     - `PaperWritingTraceArtifact` (`pwta_pkey`, unique `(projectId, roundIndex, artifactName)`, stores immutable runner trace JSON + `runnerFamily` + `status`)
     - `PaperWritingEscalation` (`pwe_pkey`, stores `HumanEscalationPacket` JSON + human PI resolution fields `resolvedAt`, `resolutionAction`, `resolutionNote`)
   - Binary/generated LaTeX build outputs (`latex-build/*.pdf`, `rendered-pages/page-*.png`) remain on local workspace/data disk referenced by path + SHA-256 rather than stored as Postgres bytea blobs.
10. **Fastify HTTP API (`/paper-writing/**` in `apps/backend/src/app.ts`)**:
    - `PaperWritingController` + `registerPaperWritingRoutes` expose project listing/detail, live upstream compilation (`POST /paper-writing/projects/compile-upstream` consuming the backend's real upstream repositories directly), local directory import, knowledge query, deterministic gate execution, bounded multi-round review execution, trace inspection, human escalation sign-off, and submission package export.
    - Respects `app.ts` repository uniformity: resolves `PrismaPaperWritingWorkspaceRepository` when `PAPER_WORKSPACE_REPOSITORY === 'prisma'`, and `FilePaperWritingWorkspaceRepository` (under isolated `PAPER_ENGINEER_LOCAL_DATA_ROOT`) in memory/test mode.
11. **Desktop UI integration (`docs/context/ui/current-state-alignment.md`)**:
    - Follows the sole-primary-shell `PaperWorkspaceShell` architecture: mounts a calm `PaperWritingEntryCard` inside Paper Workspace whenever Writing is reached or a writing project is linked, adds a quick sidebar menu entry, and opens a full-surface, de-noised 2-column `PaperWritingToolView` registered in `apps/desktop/src/renderer/App.tsx`.
    - Allowlists `/paper-writing/` in Electron main `desktop:governance-request` IPC (`apps/desktop/src/main/main.ts`) and strictly read-only GET patterns in `packages/shared/src/research-lifecycle/loopback-authority.mjs`.
    - Consumes exclusively `ui/styles/ui.css` (`tokens.css`, `contract.css`, `paper-workspace.css` `--pw-*` tokens) with zero inline styles, zero raw hex colors, and zero leaked engineering/runtime jargon on user-facing surfaces.

### Phase 4 Paper 2 evidence boundaries

12. **Scientific authority**. Resolve the project, cycle and experiment branch together. Paper Implementation's scoped `scientific-state` and cycle `available-actions` supply the review state and candidate identity. Use `experiment-lineage` for the admitted revision, run and attempts. A cycle summary alone cannot establish whether execution took place. Only a reviewed `ScientificWritingDelivery` / `WritingEntryPacket` can supply verified numbers to the upstream writing path.
13. **Development evidence**. The local P516 archive at `~/Desktop/phd-compositional-evidence/paper2/development/` separates retrospective scoring (`fact-review/`), preparation snapshots (`foundation-v2/`), the supply pilot (`supply-pilot/`), and matched reader diagnostics (`readout-v2/`). Each has its own inputs and denominators. Keep model judgments, disconnected CPU fits, controlled variants and draft PDFs outside the formal run ledger.
14. **Offline verification**. [The readout guide](../../../workloads/paper2-musique-cycle1-audit/readout-v2/README.md) covers the CPU scorer, fictional bundles and exact certificates. The manifest fixes the denominator. The scorer rejects ambiguous call identities, distinguishes a missing field from explicit `null`, and requires an eligible pair to pass canonical consistency. The verifier uses synthetic fixtures by default. The optional full replay reads the local supply archive.
15. **Execution boundary**. The admitted `paper2-musique-cycle1-audit@v1` work order, the local `@v2` retrospective preparation template (`prepare_only`, `local-cpu`), and the development directory `readout-v2/` have distinct roles. The offline verifier issues no workflow commands and supplies no scientific sign-off. Only the self-contained verification sources belong in the isolated public update.
