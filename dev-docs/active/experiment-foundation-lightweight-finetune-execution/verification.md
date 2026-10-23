# Verification

## Evidence

| Claim / reference | Check / procedure | Latest result | Baseline / source | Evidence / limitation |
|---|---|---|---|---|
| Real-provider path has no GPU field | Source read of shared contract and CreateJob payload service | observed | `6b4ac9dc`, source read 2026-10-21 | Repository observation; no runtime check |
| Phase 1 census (`phase1-census-reviewed`) | Two read-only code censuses plus spot-check of key file:line claims | passed | `5c6392bf`, 2026-10-21 | Findings recorded in `02-architecture.md` Context; no runtime check |
| Phase 2 envelope (`auth-envelope-enforced`) | Shared typecheck + 457 shared tests; backend typecheck; focused admission/service/route/cutover/OpenAPI tests; Prisma drift on a shadow DB; relational suites on isolated disposable pgvector-pg18 containers (authorization 1/1 with concurrency, ceiling, idempotency, rollback and FK races; execution-v2 8/8); full backend suite 3110 / 3015 pass / 0 fail / 95 skipped | passed | worktree on `1493e6f7` before the Phase 2 commit, 2026-10-23 | Admission is not yet wired into intake/worker (Phase 3); relational lanes ran on PostgreSQL 18, named-local is 17 |
| Phase 3 HF provider (`hf-transport-contract`) | Shared typecheck + 459 tests; backend typecheck; Prisma drift; relational lanes on isolated pgvector-pg18 containers (execution-v2 9/9, bundle 2/2, authorization 1/1, scientific validation 5/5, PI evidence closure 8/8, lineage 1/1, v2 assets 4/4, exploration spec 1/1, promotion 1/1, exploration attachment 1/1); full backend suite 3123 / 3024 pass / 0 fail / 99 skipped on the run before the final worker fix, then 3023 / 1 fail on the rerun, the failure being the timing-sensitive `topic-selection-codex-app-server-client` timeout test which passed 3/3 in isolation; baseline worktree at `fb5e37fa` passed the scientific and closure lanes | passed | worktree on `fb5e37fa` before the Phase 3b commit, 2026-10-23 | Authenticated HF endpoints are exercised only with fakes until Phase 5; both cells of a run must share one flavor because the profile is resolved once per run |
| HF Jobs API surface (`hf-api-surface-verified`) | Read `huggingface_hub` 2.2.0 `hf_api.py`, `_jobs_api.py`, `_space_api.py`; unauthenticated `GET /api/jobs/hardware` | passed | huggingface_hub 2.2.0 wheel; live hardware call 2026-10-23 | Contract recorded in `02-architecture.md`; authenticated endpoints and server label limits not exercised live |

## Outstanding verification

- `canary-workload-local` — The `ag_news` LoRA workload emits a schema-valid source-bound result at tiny local scale. Evidence: local run plus schema test. Condition: Phase 4. Owner: this task.
- `real-canary-acceptance` — A `cpu-basic` smoke (also confirming authenticated create/list/inspect/cancel and accepted label values) and the two-cell canary reach Claim/Dossier inside the envelope; replay creates zero rows; an out-of-envelope submit is refused. Evidence: named-local acceptance record. Condition: user top-up and capability enablement. Owner: this task.
- `named-local-deploy-confirmation` — Deployment changes below are applied to named-local and confirmed. Condition: Phase 5. Owner: this task.

## Deployment changes

- Expected, fixed in Phase 1: an additive Prisma migration for the authorization envelope and reservations plus the adapter-identity check extension; new default-off capability flags for the HF provider; a per-user HF token secret reference. Target environment: named-local.
