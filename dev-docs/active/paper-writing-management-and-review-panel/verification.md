# Verification

## Evidence

| Claim / reference | Check / procedure | Latest result | Baseline / source | Evidence / limitation |
|---|---|---|---|---|
| Repository governance healthy before opening | `node .ai/scripts/ctl-project-governance.mjs lint` | passed | `main @ 107a441a`, clean worktree | `[ok] Lint passed.` (2026-12-11) |
| Opening checkpoint cleanly synced & linted | `ctl-project-governance.mjs sync --task T-160 --apply` & `lint --strict` | passed | `main @ 1d9d612e`, `F-004` mapped | Committed `1d9d612e` (`T-160` allocated and mapped to `F-004`) |
| Existing debate & `F-003` Codex CLI seams verified | Code read of `paper-implementation-trace-debate-semantics.ts`, `topic-selection-bounded-debate-core-service.ts`, `topic-selection-codex-cli-runner-service.ts`, `paper-implementation-debate-policy.ts`, `paper-implementation-writing-delivery-service.ts` | passed | `main @ 1d9d612e` | Confirmed 1-to-1 disposition invariants, `DivergentDebateLoopResult` fan-out hash, non-throwing `RunOutcome` trace model |
| Local 3-family CLI + TeX Live toolchain available | `which` + `--version` + `--help` + home directory existence check for `codex`, `claude`, `gemini`, `pdflatex`, `bibtex`, `pdfinfo`, `pdftoppm`, `python3`, `node`, `pnpm` | passed | macOS host (2026-12-11) | `codex 0.174.0` (`~/.codex-my-researcher`), `claude 2.1.289` (`~/.claude`), `gemini 0.70.0` (`~/.gemini`), TeX Live 2024; live auth/quota not yet invoked |

## Outstanding verification

- **Label:** `phase1-shared-debate-contracts`
  - **Behavior to prove & qualification:** Shared finding-disposition, `off-limits` carry-over, `loop_transcript_hash`, and hard-cap escalation evaluators pass strict AJV schema and unit tests (including negative cases: missing disposition, ungrounded rebuttal, reopened off-limits finding, P0/P1 cap escalation) with zero regression on existing `packages/shared` and `apps/backend` debate unit suites (`pnpm typecheck`, `pnpm lint`, Vitest unit run on local workspace).
  - **Condition to run:** Phase 1 shared contracts and primitives implemented.
  - **Owner:** This task (`My-Researcher`).
- **Label:** `phase1-heterogeneous-panel-convergence`
  - **Behavior to prove & qualification:** (a) Deterministic multi-round convergence, delta re-review, off-limits enforcement, and round-cap escalation pass with `Mocked` runners in CI integration tests; (b) Live preflight & 1-round heterogeneous cold-read smoke check succeeds across authenticated local CLI runners (`codex`, `claude`, `gemini`, with verified read-only sandbox flags and preserved trace provenance on both success and failure).
  - **Condition to run:** Phase 1 runner adapters and multi-round orchestrator implemented; at least two distinct CLI families authenticated locally.
  - **Owner:** This task (`My-Researcher`).
- **Label:** `phase1-latex-blind-repro-gates`
  - **Behavior to prove & qualification:** Deterministic submission gates accurately pass clean CS LaTeX manuscripts and reject injected defects (LaTeX syntax error, Overfull `\hbox`, body page overflow onto reference page, personal username/path identity leak, failing clean-`/tmp` repro command) on macOS TeX Live 2024 + Python toolchain, plus end-to-end CLI dry run on a real scratch copy of a CS conference manuscript.
  - **Condition to run:** Phase 1 deterministic gates and CLI entrypoint implemented.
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
