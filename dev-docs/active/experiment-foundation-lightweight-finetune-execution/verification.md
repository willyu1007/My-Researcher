# Verification

## Evidence

| Claim / reference | Check / procedure | Latest result | Baseline / source | Evidence / limitation |
|---|---|---|---|---|
| Real-provider path has no GPU field | Source read of shared contract and CreateJob payload service | observed | `6b4ac9dc`, source read 2026-10-21 | Repository observation; no runtime check |
| Phase 1 census (`phase1-census-reviewed`) | Two read-only code censuses plus spot-check of key file:line claims | passed | `5c6392bf`, 2026-10-21 | Findings recorded in `02-architecture.md` Context; no runtime check |
| HF Jobs API surface (`hf-api-surface-verified`) | Read `huggingface_hub` 2.2.0 `hf_api.py`, `_jobs_api.py`, `_space_api.py`; unauthenticated `GET /api/jobs/hardware` | passed | huggingface_hub 2.2.0 wheel; live hardware call 2026-10-23 | Contract recorded in `02-architecture.md`; authenticated endpoints and server label limits not exercised live |

## Outstanding verification

- `auth-envelope-enforced` — Inside-envelope submissions are admitted; ceiling, flavor, concurrency, timeout, expiry and revocation violations are refused before the token is read; reservations are created and released. Evidence: focused backend tests plus disposable PostgreSQL lane. Condition: Phase 2. Owner: this task.
- `hf-transport-contract` — Label discovery precedes create; at most one create per attempt; lost responses recover by discovery; exact collection from an output repo commit. Evidence: transport tests with fakes and shared schema tests. Condition: Phase 3. Owner: this task.
- `canary-workload-local` — The `ag_news` LoRA workload emits a schema-valid source-bound result at tiny local scale. Evidence: local run plus schema test. Condition: Phase 4. Owner: this task.
- `real-canary-acceptance` — A `cpu-basic` smoke (also confirming authenticated create/list/inspect/cancel and accepted label values) and the two-cell canary reach Claim/Dossier inside the envelope; replay creates zero rows; an out-of-envelope submit is refused. Evidence: named-local acceptance record. Condition: user top-up and capability enablement. Owner: this task.
- `pai-retired` — PAI execution paths, profiles, preflight and workloads are removed; historical T-136 rows read and validate; typecheck and full backend/shared suites pass. Condition: Phase 6 after `real-canary-acceptance`. Owner: this task.
- `named-local-deploy-confirmation` — Deployment changes below are applied to named-local and confirmed. Condition: Phase 5. Owner: this task.

## Deployment changes

- Expected, fixed in Phase 1: an additive Prisma migration for the authorization envelope and reservations plus the adapter-identity check extension; new default-off capability flags for the HF provider; a per-user HF token secret reference. Target environment: named-local.
