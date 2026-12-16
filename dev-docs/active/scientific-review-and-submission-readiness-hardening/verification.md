# Verification

## Evidence

| Claim / reference | Check / procedure | Latest result | Baseline / source | Evidence / limitation |
|---|---|---|---|---|
| Repository governance baseline clean before opening task | `git status --short` and `node .ai/scripts/ctl-project-governance.mjs lint` | passed | `main` working tree on macOS (`2026-12-16`) | Clean worktree and `[ok] Lint passed.` prior to task allocation |
| `V-CONTRACTS`: Shared, backend, desktop, and DB-context TypeScript / schema contracts compile and validate cleanly | `pnpm typecheck` and `pnpm --filter @paper-engineering-assistant/shared test` | passed | `main` commit `b6712236` (`2026-12-16`) | `shared`, `backend`, `db-context-constraints.mjs check`, and `desktop` typechecks exited `0`; `457/457` shared contract tests passed (including `scientific-review-obligations-contracts.schema.test.ts`) |
| `V-GATES`: Deterministic P1 receipt, negative-result confirmation, proxy/baseline/proof dossier gates, and `paper-project` submission-readiness invalidation | `tsx --test` across `paper-implementation-result-claim-dossier-service.unit.test.ts`, `paper-implementation-p1-runtime-review-service.unit.test.ts`, `paper-implementation-domain-gate-assembly.unit.test.ts`, `research-lifecycle-service.unit.test.ts`, and `topic-selection-research-checkpoint-service.unit.test.ts` | passed | `main` commit `b6712236` (`2026-12-16`) | `142/142` tests across the 9 affected backend unit suites passed; `ReleaseReviewRecord` persistence remains process-memory scoped on `PrismaResearchLifecycleRepository` by design (no Prisma migration added) |
| `V-LLM-CONFIG`: Shipped prompt templates, `config.json` version bumps, and persisted slot-parameter manifests stay synchronized | `pnpm llm:config:check`, `node apps/backend/scripts/paper-implementation-slot-parameter-manifest-export.mjs --check`, and `node apps/backend/scripts/topic-selection-workflow-matrix-consistency.mjs` | passed | `main` commit `384095e5` (`2026-12-16`) | `5/5` LLM config tests passed; `slot-parameter-manifest.json` (`claim-boundary.v5`, `dossier-readiness.v5`, `experiment-planning-critique.v2`) and topic-selection workflow matrix consistency checks passed |
| `V-FIXTURES-R1-R8`: End-to-end retrospective Paper 1 scenarios `R1`–`R8` plus P1 receipt and negative-closure human confirmation checks | `pnpm --filter @paper-engineering-assistant/backend exec tsx --test src/services/scientific-review-paper1-retrospective.unit.test.ts` | passed | `main` commit `384095e5` (`2026-12-16`) | `10/10` retrospective tests (`R1`–`R8`, non-bypassable P1 receipts, and `negative_result_confirmation` scope validation) passed, including Paper 1 V10 SHA-256 (`891ce055...`) and `review_url` invalidation on post-approval drift |

## Outstanding verification

- None

## Deployment changes

- None
