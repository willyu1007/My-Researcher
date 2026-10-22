# Verification

## Evidence

| Claim / reference | Check / procedure | Latest result | Baseline / source | Evidence / limitation |
|---|---|---|---|---|
| Real-provider path has no GPU field | Source read of shared contract and CreateJob payload service | observed | `6b4ac9dc`, source read 2026-10-21 | Repository observation; no runtime check |
| Phase 1 census (`phase1-census-reviewed`) | Two read-only code censuses plus spot-check of key file:line claims | passed | `5c6392bf`, 2026-10-21 | Findings recorded in `02-architecture.md` Context; no runtime check |
| Phase 2 envelope (`auth-envelope-enforced`) | Shared typecheck + 457 shared tests; backend typecheck; focused admission/service/route/cutover/OpenAPI tests; Prisma drift on a shadow DB; relational suites on isolated disposable pgvector-pg18 containers (authorization 1/1 with concurrency, ceiling, idempotency, rollback and FK races; execution-v2 8/8); full backend suite 3110 / 3015 pass / 0 fail / 95 skipped | passed | worktree on `1493e6f7` before the Phase 2 commit, 2026-10-23 | Admission is not yet wired into intake/worker (Phase 3); relational lanes ran on PostgreSQL 18, named-local is 17 |
| HF Jobs API surface (`hf-api-surface-verified`) | Read `huggingface_hub` 2.2.0 `hf_api.py`, `_jobs_api.py`, `_space_api.py`; unauthenticated `GET /api/jobs/hardware` | passed | huggingface_hub 2.2.0 wheel; live hardware call 2026-10-23 | Contract recorded in `02-architecture.md`; authenticated endpoints and server label limits not exercised live |

## Outstanding verification

- `hf-transport-contract` — Intake reserves inside its own transaction and the worker runs `assertExecutionReservationStillAuthorizedV2` before reading the token; label discovery precedes create; at most one create per attempt; lost responses recover by discovery; exact collection from an output repo commit. Evidence: transport tests with fakes and shared schema tests. Condition: Phase 3. Owner: this task.
- `canary-workload-local` — The `ag_news` LoRA workload emits a schema-valid source-bound result at tiny local scale. Evidence: local run plus schema test. Condition: Phase 4. Owner: this task.
- `real-canary-acceptance` — A `cpu-basic` smoke (also confirming authenticated create/list/inspect/cancel and accepted label values) and the two-cell canary reach Claim/Dossier inside the envelope; replay creates zero rows; an out-of-envelope submit is refused. Evidence: named-local acceptance record. Condition: user top-up and capability enablement. Owner: this task.
- `pai-retired` — PAI execution paths, profiles, preflight and workloads are removed; historical T-136 rows read and validate; typecheck and full backend/shared suites pass. Condition: Phase 6 after `real-canary-acceptance`. Owner: this task.
- `named-local-deploy-confirmation` — Deployment changes below are applied to named-local and confirmed. Condition: Phase 5. Owner: this task.

## Deployment changes

- Expected, fixed in Phase 1: an additive Prisma migration for the authorization envelope and reservations plus the adapter-identity check extension; new default-off capability flags for the HF provider; a per-user HF token secret reference. Target environment: named-local.
