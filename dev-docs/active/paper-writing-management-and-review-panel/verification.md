# Verification

## Evidence

| Claim / reference | Check / procedure | Latest result | Baseline / source | Evidence / limitation |
|---|---|---|---|---|
| Repository governance healthy before opening | `node .ai/scripts/ctl-project-governance.mjs lint` | passed | `main @ 107a441a`, clean worktree | `[ok] Lint passed.` (2026-12-11) |
| Opening & planning checkpoints cleanly synced & linted | `ctl-project-governance.mjs sync --task T-160 --apply` & `lint --strict` | passed | `main @ 9c838f59`, `F-004` mapped | Committed opening (`1d9d612e`) & planning (`9c838f59`) checkpoints |
| `phase1-shared-debate-contracts` + `M-001` non-regression | `pnpm typecheck`, `pnpm lint`, `pnpm --filter @paper-engineering-assistant/shared test`, plus backend `M-001` debate/Codex runner unit suites | passed | Phase 1 worktree (2026-12-11) | 10/10 shared schema & primitive tests passed (`paper-writing-contracts.schema.test.ts`, `research-debate-convergence-primitives.unit.test.ts`, plus 3 existing `M-001` tests); 13/13 existing `M-001` debate/Codex CLI backend unit tests passed; full shared+backend+desktop typecheck & strict governance lint passed |
| `phase1-latex-blind-repro-gates` + real SIGIR manuscript dry run | `deterministic-latex-gates.unit.test.ts` + CLI `init`/`gates`/`review --mode mocked`/`status` on scratch copy of real SIGIR `paper1_sigir.tex` | passed | macOS TeX Live 2024 + Poppler + Python 3.12 (2026-12-11) | 4/4 deterministic gate unit tests passed (clean compile, injected LaTeX error, Overfull `\hbox`, page spillover, blind leak, clean-`/tmp` repro pass/fail); real Paper 1 SIGIR `acmart` scratch copy passed all gates (`compile_ok: true`, `overfull_hbox_count: 0`, `body_page_count: 9/9`, `references_start_page: 10`, 10 rendered PNGs, 0 blind leaks, `decision: converged`) |
| `phase1-heterogeneous-panel-convergence` (deterministic/mocked + live binary/flag/trace provenance) | `heterogeneous-cli-runner.unit.test.ts`, `paper-writing-orchestrator-service.unit.test.ts`, CLI `preflight`, and live 3-family CLI smoke run (`--mode live --review-only`) | passed (deterministic & live CLI invocation/trace); live authenticated responses deferred to `phase1-live-authenticated-cli-smoke` | macOS host (`codex 0.174.0`, `claude 2.1.289`, `gemini 0.70.0`, 2026-12-11) | 7/7 runner & orchestrator integration tests passed (2-round autonomous convergence, off-limits graduation, round-4 cap escalation, Gemini->Claude quota fallback); live `preflight` reported all 3 CLIs + 6 deterministic tools ready; live 3-family smoke run spawned all 3 CLIs with verified read-only flags, zero flag errors, exact `CLI_AUTH_OR_QUOTA_ERROR` classification across 6 traces, and clean `HumanEscalationPacket` persistence. Limitation: all 3 local CLI homes (`~/.codex-my-researcher`, `~/.claude`, `~/.gemini`) currently have expired/unconfigured OAuth/auth sessions on host, so authenticated live LLM responses remain open under `phase1-live-authenticated-cli-smoke` |

## Outstanding verification

- **Label:** `phase1-live-authenticated-cli-smoke`
  - **Behavior to prove & qualification:** After refreshing local CLI authentication for at least two model families (e.g., `CODEX_HOME=~/.codex-my-researcher codex login`, `claude auth login`, and/or configuring `~/.gemini/settings.json`), a live 1-round `--mode live --review-only` CLI run on a CS English LaTeX fixture succeeds with real schema-valid structured JSON `PanelistReviewOutput` responses and persisted trace artifacts across >=2 distinct model families.
  - **Condition to run:** Human PI refreshes OAuth/API authentication for at least 2 of `{codex, claude, gemini}` on the local macOS host.
  - **Owner:** This task (`My-Researcher`).
- **Label:** `phase2-upstream-knowledge-projection`
  - **Behavior to prove & qualification:** Upstream Knowledge Compiler projects verified `literature-processing`, `topic-selection`, `experiment-foundation`, and `paper-implementation` records into `WritingProjectContext` with intact provenance hashes and zero numeric drift (backend integration test).
  - **Condition to run:** Phase 1 closed; Phase 2 compiler implemented.
  - **Owner:** This task (`My-Researcher`).
- **Label:** `phase2-local-import-parity`
  - **Behavior to prove & qualification:** External local-directory import produces a schema-valid `WritingProjectContext` accepted identically by the writing and multi-round review orchestrator (unit + integration test).
  - **Condition to run:** Phase 1 closed; Phase 2 import adapter implemented.
  - **Owner:** This task (`My-Researcher`).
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

## Deployment changes

None
