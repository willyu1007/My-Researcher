# Verification

## Evidence

| Claim / reference | Check / procedure | Latest result | Baseline / source | Evidence / limitation |
|---|---|---|---|---|
| Repository governance healthy before opening | `node .ai/scripts/ctl-project-governance.mjs lint` | passed | `main @ 107a441a`, clean worktree | Command output `[ok] Lint passed.` (2026-12-11) |
| No duplicate active writing/review-panel task exists | `ctl-project-governance.mjs query --text "writing" / "review panel" / "manuscript"` | passed | `main @ 107a441a` across linked worktrees | Prior tasks (`T-086`, `T-156`, `T-159`) stop at writing handoff / entry packet |
| Existing debate & `F-003` Codex CLI reuse surfaces verified | Code read of `paper-implementation-trace-debate-semantics.ts`, `paper-implementation-p1-runtime-review-service.ts`, `paper-implementation-writing-delivery-service.ts`, and `docs/context/process/codex-cli-execution-line.md` | passed | `main @ 107a441a` | Confirmed `skeptic -> reconcile -> arbiter` disposition invariants and `F-003` App Server / MCP handle provenance |

## Outstanding verification

- **Label:** `phase1-shared-debate-contracts`
  - **Behavior to prove & qualification:** Shared finding-disposition, off-limits tracking, and delta-round convergence validators enforce 1-to-1 disposition coverage, non-empty evidence refs for resolved/rebutted findings, and zero regression on existing `paper-implementation` and `topic-selection` debate unit suites (local workspace test run).
  - **Condition to run:** Phase 1 shared-debate contracts and adapters implemented.
  - **Owner:** This task (`My-Researcher`).
- **Label:** `phase1-heterogeneous-panel-convergence`
  - **Behavior to prove & qualification:** Cross-model heterogeneous review panel executes distinct model families in read-only sandboxes across multiple delta rounds, applies author triage + off-limits closed findings, and terminates autonomously on convergence or escalates cleanly at hard round cap with full trace provenance (local controlled + live CLI verification).
  - **Condition to run:** Phase 1 runner adapters and multi-round orchestrator implemented; at least two distinct model families authenticated locally.
  - **Owner:** This task (`My-Researcher`).
- **Label:** `phase1-latex-blind-repro-gates`
  - **Behavior to prove & qualification:** Deterministic submission gates catch compilation errors, Overfull hboxes, venue page-budget violations, double-blind identity leaks, and clean-environment reproduction failures on real CS LaTeX manuscript fixtures (local macOS LaTeX + Python toolchain).
  - **Condition to run:** Phase 1 writing/typesetting/packaging tool surface implemented.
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
  - **Behavior to prove & qualification:** Prisma schema/migration (`pnpm db:context:check`), repository layer, and backend HTTP endpoints persist and recover multi-round writing/review state cleanly (`pnpm typecheck`, `pnpm lint`, backend tests).
  - **Condition to run:** Phase 2 closed; Phase 3 persistence and API implemented.
  - **Owner:** This task (`My-Researcher`).
- **Label:** `phase3-desktop-workbench-e2e`
  - **Behavior to prove & qualification:** Approved HTML mock implemented in `apps/desktop/` cleanly renders manuscript rounds, claim-evidence ledger, heterogeneous review panel dispositions, escalation prompts, and submission export with passing frontend/E2E checks.
  - **Condition to run:** Phase 3 HTML mock approved and desktop workbench implemented.
  - **Owner:** This task (`My-Researcher`).
- **Label:** `phase4-paper2-full-lifecycle-dogfood`
  - **Behavior to prove & qualification:** Paper 2 runs end-to-end starting from `topic-selection` through `paper-implementation` into `paper-writing` and completes a verified multi-round heterogeneous review cycle with upstream knowledge reuse and zero blind-review leaks.
  - **Condition to run:** Paper 2 enters `topic-selection` and reaches writing handoff; Phase 2/3 writing core available.
  - **Owner:** This task (`My-Researcher`).

## Deployment changes

None
