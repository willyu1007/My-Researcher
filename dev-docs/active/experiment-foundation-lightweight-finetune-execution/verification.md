# Verification

## Evidence

| Claim / reference | Check / procedure | Latest result | Baseline / source | Evidence / limitation |
|---|---|---|---|---|
| Real-provider path has no GPU field | Source read of shared contract and CreateJob payload service | observed | `6b4ac9dc`, source read 2026-10-21 | Repository observation; no runtime check |
| Phase 1 census (`phase1-census-reviewed`) | Two read-only code censuses plus spot-check of key file:line claims | passed | `5c6392bf`, 2026-10-21 | Findings recorded in `02-architecture.md` Context; no runtime check |

## Outstanding verification

- `phase3-gpu-preflight` — Read-only PAI preflight shows the configured GPU spec and PyTorch image visible in the workspace region. Evidence: preflight record with no create/write calls. Condition: Phase 3 runner exists and a user-issued read-only credential. Owner: this task.
- `auth-envelope-enforced` — Submissions inside the envelope are admitted; outside it (ceiling, GPU class, expiry, revoked) are refused before credential access; reservations release on terminal. Evidence: focused backend tests plus disposable PostgreSQL lane. Condition: Phase 2. Owner: this task.
- `gpu-payload-contract` — GPU fields flow TaskSpec → payload with exact canonical hashing and payload size limits. Evidence: shared/backend contract tests and typechecks. Condition: Phase 3. Owner: this task.
- `finetune-workload-local` — The fine-tuning workload emits a schema-valid source-bound result envelope at tiny local scale. Evidence: local run plus schema test. Condition: Phase 4 and D4. Owner: this task.
- `real-gpu-acceptance` — One real GPU Run reaches Claim/Dossier inside the envelope; replay creates zero rows; an out-of-envelope submit is refused. Evidence: named-local acceptance record. Condition: user-issued standing authorization and capability enablement. Owner: this task.
- `named-local-deploy-confirmation` — Deployment changes below are applied to named-local and confirmed. Condition: Phase 5. Owner: this task.

## Deployment changes

- To be fixed in Phase 1. Expected: an additive Prisma migration for the authorization envelope and reservations, a new default-off capability flag, and a secret reference for the credential identity (D2). Target environment: named-local.
