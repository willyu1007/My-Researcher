# Verification

## Evidence

| Claim / reference | Check / procedure | Latest result | Baseline / source | Evidence / limitation |
|---|---|---|---|---|
| Exact `HEAD` vs. `origin/main` divergence and 16 Git conflict paths | `git merge-tree --write-tree --name-only --messages HEAD origin/main` and static read-only audit (`gpt-6.3-astra` `xhigh`) | passed (discovery baseline recorded) | Local `main` `230ca552` (superseded only by doc-only `T-163` commits `532d2eaf`, `4585452e`) vs. `origin/main` `58964e22`, merge base `667887c7`, macOS, 2026-12-19 | Static read-only inspection only; no merge executed, no `pnpm typecheck` or unit tests run yet (`/tmp/astra_final_review_and_t161.md`) |
| Pre-integration remote backups preserve both branch heads without touching `origin/main` | `git push` (non-force) + `git ls-remote --heads origin` | passed | `backup/local-main-20261219` `4585452e`, `backup/origin-main-t161-20261216` `58964e22`, `origin/main` `58964e22`, 2026-12-19 | Covers committed Git history only; 50 dirty `workloads/` files remain local and untracked/uncommitted |

## Outstanding verification

- **`integrated-typecheck-lint`**: Prove clean TypeScript compilation (confirming `VenueProfile` / `venueProfileSchema` export resolution and contract compatibility) and linting via `pnpm typecheck` and `pnpm lint` in the isolated integration worktree. Condition to run: after Phase 1 merge and contract reconciliation (scheduled post-`2027-01-14 AoE`). Owner: `T-164`.
- **`llm-config-and-slot-manifest`**: Prove `.ai/llm/**` config/prompt validity, slot-parameter manifest parity (`paper-implementation-slot-parameter-manifest-export.mjs`), and OpenAPI contract consistency via `pnpm llm:config:check` and manifest checks in the isolated integration worktree. Condition to run: after Phase 1 prompt reconciliation. Owner: `T-164`.
- **`shared-and-backend-suites`**: Prove shared contract schemas, reconciled P1 approval-hash canonicalization, non-bypassable receipt enforcement, unified negative-result confirmation, production prior-art caller wiring, submission evidence checks, and migrated assertions from the 2 `f03be5c4` deleted test files pass without regressing `T-159`/`T-160` or pinned `N8 v7` workflow-harness tests. Condition to run: after Phase 1 service/test reconciliation. Owner: `T-164`.
- **`scientific-review-retrospective-r1-r8`**: Prove `scientific-review-paper1-retrospective.unit.test.ts` (`R1`–`R8`) passes on the integrated codebase and that documentation accurately reflects synthetic vs. real PDF-hash evidence for `R8`. Condition to run: after Phase 1 closure in Phase 2. Owner: `T-164`.
- **`governance-and-origin-main-sync`**: Prove `node .ai/scripts/ctl-project-governance.mjs lint` passes after regenerating `.ai/project/*`, advancing `origin/main` via history-preserving merge, and archiving `T-161` cleanly via `project-hub-maintain`. Condition to run: after Phase 2 verification and explicit user push/archive authorization. Owner: `T-164`.

## Deployment changes

- None. (Local-first repository integration only; advancing `origin/main` is tracked under `governance-and-origin-main-sync`.)
