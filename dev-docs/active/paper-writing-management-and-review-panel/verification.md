# Verification

## Evidence

| Claim / reference | Check / procedure | Latest result | Baseline / source | Evidence / limitation |
|---|---|---|---|---|
| Repository governance healthy before opening | `node .ai/scripts/ctl-project-governance.mjs lint` | passed | `main @ 107a441a`, clean worktree | `[ok] Lint passed.` (2026-12-11) |
| Opening & planning checkpoints cleanly synced & linted | `ctl-project-governance.mjs sync --task T-160 --apply` & `lint --strict` | passed | `main @ 9c838f59`, `F-004` mapped | Committed opening (`1d9d612e`) & planning (`9c838f59`) checkpoints |
| `phase1-shared-debate-contracts` + `M-001` non-regression | `pnpm typecheck`, `pnpm lint`, `pnpm --filter @paper-engineering-assistant/shared test`, plus backend `M-001` debate/Codex runner unit suites | passed | Phase 1 worktree (2026-12-11) | 10/10 shared schema & primitive tests passed (`paper-writing-contracts.schema.test.ts`, `research-debate-convergence-primitives.unit.test.ts`, plus 3 existing `M-001` tests); 13/13 existing `M-001` debate/Codex CLI backend unit tests passed; full shared+backend+desktop typecheck & strict governance lint passed |
| `phase1-latex-blind-repro-gates` + real SIGIR manuscript dry run | `deterministic-latex-gates.unit.test.ts` + CLI `init`/`gates`/`review --mode mocked`/`status` on scratch copy of real SIGIR `paper1_sigir.tex` | passed | macOS TeX Live 2024 + Poppler + Python 3.12 (2026-12-11) | 4/4 deterministic gate unit tests passed (clean compile, injected LaTeX error, Overfull `\hbox`, page spillover, blind leak, clean-`/tmp` repro pass/fail); real Paper 1 SIGIR `acmart` scratch copy passed all gates (`compile_ok: true`, `overfull_hbox_count: 0`, `body_page_count: 9/9`, `references_start_page: 10`, 10 rendered PNGs, 0 blind leaks, `decision: converged`) |
| `phase1-heterogeneous-panel-convergence` (deterministic/mocked + live 3-family CLI flags + live authenticated Codex CLI end-to-end review/triage convergence) | `heterogeneous-cli-runner.unit.test.ts`, `paper-writing-orchestrator-service.unit.test.ts`, CLI `preflight`, live 3-family CLI smoke run, and live authenticated Codex CLI review+triage smoke run (`codex-cli 0.174.0`, `gpt-6.2-sol`, isolated `~/.codex-my-researcher`, strict `read-only`) | passed | macOS host (`main @ af33a976`, 2026-12-11) | 7/7 runner & orchestrator integration tests passed (2-round autonomous convergence, off-limits graduation, round-4 cap escalation, Gemini->Claude quota fallback); live 3-family CLI invocation verified all 3 binaries & read-only flags with 6 failure traces + escalation; live authenticated Codex CLI smoke executed `code_table_auditor` + `author_triage` end-to-end with 100% AJV-valid JSON, real Python negative control, SHA-256 evidence refs, and autonomous `converged` evaluation (`loop_transcript_hash: sha256:2af780ce...`). Limitation: simultaneous >=2-family authenticated live run deferred by user until later Gemini/Claude OAuth login (tracked as `phase4-live-multi-family-authenticated-smoke`) |
| Phase 2 upstream repository read-surface audit | Code inspection of `paper-workspace-repository.ts`, `literature-repository.ts`, `topic-selection-evidence-map.repository.ts`, `topic-selection-v1b-topic-package.repository.ts`, `topic-selection-recheck-risk-memory.repository.ts`, `paper-implementation-motive.repository.ts`, `paper-implementation-result-claim-dossier.repository.ts`, `paper-implementation-audit-checkpoint.repository.ts`, and `paper-implementation-writing-delivery-service.ts` | passed | `main @ af33a976` (2026-12-11) | Confirmed `PaperWorkspaceRecord` links all 4 upstream IDs and all read-only projection methods exist without mutating upstream stores |
| `phase2-upstream-knowledge-projection` + `M-001` non-regression | `pnpm typecheck`, `pnpm lint`, `paper-writing-knowledge-contracts.schema.test.ts`, `upstream-knowledge-compiler.unit.test.ts`, `knowledge-query-service.unit.test.ts`, CLI `compile-upstream` + `query-knowledge`, plus 13 existing `M-001` debate/Codex CLI unit tests | passed | Phase 2 worktree (2026-12-11) | 11/11 shared tests + 29/29 backend tests passed; full shared+backend+desktop typecheck & strict governance lint passed; verified 4-pillar upstream projection (literature+fulltext+BibTeX, topic package+conflicts+risks+memory, core motives, claims+dossier+audit checkpoints), fail-closed blocked-dossier / `dossier_hash` drift / `ScientificWritingDelivery` tamper rejection, and automatic prompt grounding of forbidden overclaims, sealed numeric rows, negative results, and BibTeX keys |
| `phase2-local-import-parity` + real Paper 1 SIGIR CLI parity walk | `local-directory-import-adapter.unit.test.ts` + CLI `import-local` → `query-knowledge` → `review --mode mocked` → `status` on real Paper 1 SIGIR scratch copy (`paper1_sigir.tex` + `paper1_refs.bib` + `theorem31_proof_note.tex`) | passed | macOS TeX Live 2024 + Poppler + Node 26 (2026-12-11) | Local directory compiled into AJV-valid `WritingProjectContext` + `CompiledWritingKnowledgeBundle` (`source_mode: local_import`), balanced-brace BibTeX parser extracted all 31 citations (incl. `Cormack2009RRF` nested accents), 12 theorem/proposition/corollary/table claims, and proof note; passed `query-knowledge`, deterministic SIGIR gates (`all_gates_passed: true`), and mocked review (`decision: converged`) |

## Outstanding verification

- **Label:** `phase3-persistence-and-api-closure`
  - **Behavior to prove & qualification:** Prisma schema/migration (`pnpm db:context:check`), Prisma `PaperWritingWorkspaceRepository`, and backend HTTP endpoints persist and recover multi-round writing/review state cleanly (`pnpm typecheck`, `pnpm lint`, backend integration tests).
  - **Condition to run:** Phase 2 closed; Phase 3 persistence and API implemented.
  - **Owner:** This task (`My-Researcher`).
- **Label:** `phase3-desktop-ui-mock-conformance`
  - **Behavior to prove & qualification:** Implemented Paper Writing & Multi-Round Review Workbench in `apps/desktop/` matches the user-approved standalone HTML mock and `docs/context/ui/current-state-alignment.md` token/component contracts (authoritative interface artifact to be recorded upon mock approval).
  - **Condition to run:** Phase 3 standalone HTML mock approved and desktop UI implemented.
  - **Owner:** This task (`My-Researcher`).
- **Label:** `phase3-desktop-workbench-e2e`
  - **Behavior to prove & qualification:** End-to-end user-path walk on a shipping-configuration Electron client build covering manuscript project creation/import, multi-round heterogeneous review execution trace view, escalation/sign-off checkpoint, and submission package export.
  - **Condition to run:** Phase 3 desktop workbench implemented and `phase3-persistence-and-api-closure` passed.
  - **Owner:** This task (`My-Researcher`).
- **Label:** `phase4-paper2-full-lifecycle-dogfood`
  - **Behavior to prove & qualification:** Paper 2 runs end-to-end starting from `topic-selection` through `paper-implementation` into `paper-writing` and completes a verified multi-round heterogeneous review cycle with upstream knowledge reuse and zero blind-review leaks.
  - **Condition to run:** Paper 2 enters `topic-selection` and reaches writing handoff; Phase 2/3 writing core available.
  - **Owner:** This task (`My-Researcher`).
- **Label:** `phase4-live-multi-family-authenticated-smoke`
  - **Behavior to prove & qualification:** After the user later completes local OAuth/auth login for a second CLI family (`gemini` and/or `claude` alongside already-verified `codex`), a live 1-round `--mode live --review-only` CLI run succeeds simultaneously with real schema-valid structured JSON `PanelistReviewOutput` responses and persisted trace artifacts across >=2 distinct authenticated model families.
  - **Condition to run:** Human PI completes local login for `gemini` and/or `claude` on the macOS host.
  - **Owner:** This task (`My-Researcher`).

## Deployment changes

None
