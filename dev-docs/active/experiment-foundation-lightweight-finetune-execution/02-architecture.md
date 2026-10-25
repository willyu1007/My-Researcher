# Architecture

## Context and current state

Phase 1 census at `5c6392bf` (paths relative to repo root; `svc/` = `apps/backend/src/services/`, RPC = `packages/shared/src/research-lifecycle/experiment-foundation-real-provider-v2-contracts.ts`).

### Product composition has no live provider
- `apps/backend/src/server.ts` calls `buildApp()` with no transport. `app.ts:841-849` throws when `EXPERIMENT_FOUNDATION_V2_REAL_PROVIDER_CONTROL_DRAIN_ENABLED` is set without an injected `experimentFoundationV2AliyunRealProviderTransport`; the real scheduler is built only when one is injected (`app.ts:900-928`).
- `ExperimentFoundationAliyunRealProviderTransportV2` is constructed only in `apps/backend/src/test-support/`. No product or script code builds a live PAI-DLC client.
- Every runner that read credentials or called CreateJob for T-132/T-136 (live windows, credential qualification, cloud preflight, P5 package/recovery scripts) was deleted in `7cd0cddd`.
- Product routes for the loop exist: PI WorkOrder admission (`/paper-implementation/projects/:id/validation-cycles/:id/experiment-work-orders/v2/admissions`), EF real-provider execution start (`/experiment-foundation/v2/runs/:run_id/real-provider-executions`), PI closure (`/paper-implementation/validation-cycles/:id/closure/v2`).

### Authorization today
- The `svc/scientific-evidence-p5-*` services (14 files, ~6.0k lines) are imported only by their own tests and each other. They are bound to the T-136 SciFact run (fixed role/session names, Sids, image scope, timeline offsets, hashes).
- Reusable pieces inside them: STS tuple integrity/zeroization (`credential-integrity-service`), workload entrypoint preflight, live-source completeness gate, no-retry workspace client.
- AssumeRole was never called by repo code; the operator injected STS env vars.
- No product code enforces spend. The CNY 50 window ceiling was declarative only.

### Submit idempotency (keep as is)
- `svc/experiment-foundation-aliyun-real-provider-v2-transport.ts:166-203`: discover before create; CreateJob only when `create_permitted`; no SDK auto-retry; lost responses recover by discovery only.
- `create_permitted` is true only for `operation==='submit' && attempt_count===1` (`svc/experiment-foundation-real-provider-command-v2-worker.ts:214`); worker retries are discovery/sync only.

### GPU and workload touchpoints (PAI path, replaced in Phase 3)
- Resources are `{cpu_cores, memory_mb}` only: WorkOrder snapshot (RPC:305, schema :1221), TaskSpec (RPC:343, schema :1334), materialization default `{1, 512}` (`svc/experiment-foundation-v2-materialization-service.ts:562`), fake payload keys (`svc/experiment-foundation-v2-provider-payload-service.ts`).
- Real profile `public_resource` = `{ecs_spec, cpu_cores, memory_mb}` (RPC:49-67); the payload sends `EcsSpec` and no `ResourceConfig` (oneOf RPC:711). GPU spec names such as `ecs.gn7i-c16g1.4xlarge` already match the `ecs_spec` pattern, so a public-resource GPU job is selected by `EcsSpec` alone. `ResourceConfig` (quota path) has no GPU field.
- Read-only preflight lists only `acceleratorType: 'CPU'` specs and never checks that the configured `ecs_spec` is visible (`svc/experiment-foundation-v2-aliyun-read-only-preflight-service.ts:629-683, 314-320`).
- Image scopes: `['m7_l1_diagnostic_only','m0_sci_p5_scientific_only']` (RPC:27); `image_ref` must start with `dsw-registry-vpc.<region>.cr.aliyuncs.com/` (`svc/experiment-foundation-execution-bundle-v2-service.ts:300-323`); scope is coupled to the scientific result schema (RPC:940-985).
- Workload limits a fine-tuning job hits: single-file stdlib-only code digest profile; `JobMaxRunningTimeMinutes` ≤ 60 (RPC:718, payload service :44); `Envs` admit only `EXPERIMENT_FOUNDATION_*` keys (RPC:755-772); inputs must be content-addressed OSS objects in the output bucket/region; collection reads only `result.json` ≤ 4 MiB (transport :134); executable WorkOrders require exactly two cells (materialization :433).
- Making GPU fields optional and omitted when unused keeps existing `task_spec_hash`, payload hashes and stored-snapshot re-validation byte-identical.

### HF Jobs facts (official docs, 2026-10-22)
- Jobs run a Docker image and command on a `flavor` (`t4-small` $0.40/h, `l4x1` $0.80/h, `a10g-small` $1.00/h, `cpu-basic` $0.01/h); hardware and prices are available at `GET /api/jobs/hardware`.
- Billing is per minute while Starting or Running; a positive credit balance is required; personal accounts have no platform spend limit.
- `timeout` is enforced by the platform (default 30 min); billing stops at timeout.
- Jobs carry `labels`; `list_jobs` filters by status and labels; `inspect_job`, `cancel_job`, logs and metrics exist; terminal stages are `COMPLETED`, `CANCELED`, `ERROR`, `DELETED`.
- Model/dataset repos and storage buckets can be mounted as volumes; `env` and server-side encrypted `secrets` are supported; `attempts` enables platform retries (EF must keep it at 1).
- Jobs run under the caller's namespace by default and bill that user's credits.

## Settled design and boundaries
- EF remains the only creator, tracker and collector of evidence-bearing Attempts; the EF → PI evidence path and PI conclusion authority are unchanged.
- HF Jobs is the only real provider; Phase 3 replaces the PAI execution code in place. Historical T-136 rows keep their read and validation types permanently; persisted checks admit both identities.
- Each user supplies their own HF token through a secret reference; it is never written to the repo, DB, task records or logs. The namespace is the token owner.
- Standing authorization (per user × implementation project): USD spend ceiling, allowed flavors, max concurrency, max timeout, expiry, revocation. Enforcement happens before the token is read. Each submission reserves hourly price × timeout with the price frozen into the submission record; the reservation is released to actual-bounded at terminal.
- Idempotency: each attempt gets a deterministic label; the transport lists by that label before creating, creates at most once per attempt, sets platform `attempts` to 1, and recovers a lost create response by discovery only.
- Inputs are HF repo revisions (commit sha). Results are collected exactly from `result.json` at a commit in the user's private output dataset repo; storage buckets are not used for evidence.
- GPU is selected by `flavor`; GPU fields stay optional so existing hashes and stored rows remain valid.
- Token resolution (one user per desktop install): the backend reads `HF_TOKEN` from its environment, else the standard token file written by `hf auth login`; the token is read only after envelope admission. The same fine-grained token (Jobs manage, read public repos, write the output repo only) is passed to the job as an encrypted `secrets.HF_TOKEN` so the workload can commit its result.
- The envelope binds the namespace at issuance (whoami); after reading the token and before create, the token owner must equal that namespace.
- Reservation arithmetic is integer micro-USD: `unitCostMicroUSD × ceil(timeoutSeconds / 60)`, with `unitCostMicroUSD` read from `GET /api/jobs/hardware` at admission and frozen into the reservation.
- Each attempt writes `attempts/<attempt-key>/result.json` to the output dataset repo; after `COMPLETED`, EF pins the commit that last touched that path and reads the file at that commit.

## Authorization persistence (Phase 2, landed)
- Tables `ExperimentFoundationExecutionAuthorizationV2`, `ExperimentFoundationExecutionReservationV2` (unique FK to the execution attempt) and an issue/revoke command-receipt table; amounts are `BIGINT` micro-USD mapped to safe integers; CHECK constraints pin provider `hf_jobs`, ranges and the reserved/settled state shape.
- All writes run in Serializable transactions with retry; one non-revoked authorization per provider × namespace × implementation project is enforced in that transaction (expired ones must be revoked before re-issue).
- `admitAndReserveExecutionAuthorizationV2(transaction, input)` is the reusable core; admission order is revoked → expired → flavor → timeout → concurrency → ceiling.
- Routes (flag `EXPERIMENT_FOUNDATION_V2_EXECUTION_AUTHORIZATION_ENABLED`, default off): issue, revoke, read, list by implementation project. No reservation endpoint.

## HF provider composition (Phase 3, landed)
- Intake finds the single non-revoked authorization for the implementation project (none / more than one → refusal), prices the flavor from `GET /api/jobs/hardware`, and reserves per attempt inside the attempt-insert transaction.
- Product profile: namespace from the authorization, flavor from the TaskSpec (`cpu-basic` default), timeout from the TaskSpec retry snapshot, output repo from `EXPERIMENT_FOUNDATION_V2_HF_JOBS_OUTPUT_REPO`, fixed mount paths, `HF_TOKEN` secret, `huggingface_hub==2.2.0`. The profile is resolved once per run, so both cells share one flavor.
- The worker checks the reservation and authorization before a submit reaches the transport; sync/reconcile/collect/cancel stay allowed after revocation. Terminal transitions settle the reservation: billable minutes from HF `startedAt`/`finishedAt` when known, zero for refusals before the first HF call, otherwise the reserved amount.
- Composition is lazy: app startup builds the HF transport and price source only when intake or drain flags are on, and no token is read until an HF call needs it.
- Historical PAI rows keep read/validation support; the simulation provider keeps its `FakeAliyun*` identities; the collected-handoff record kind string stays `AliyunPaiDlcCollectedResultEnvelope` because it is part of stored hashes.

## Authoring and canary (Phase 4, landed)
- Default-off flag `EXPERIMENT_FOUNDATION_V2_ASSET_AUTHORING_ENABLED` exposes create/update/freeze, lifecycle events and readiness for the five EF v2 asset types plus ExecutionBundle draft/freeze, as thin wrappers over the existing services with a strict validator.
- Dataset roles `training_examples` / `evaluation_examples`; a Benchmark binds either `corpus` + `query_workload` or that training/evaluation pair.
- Materialization accepts any protocol whose WorkOrder dependencies equal the protocol target plus its readiness closure (the D-19 fixed counts are gone).
- `workloads/hf-ag-news-lora-canary/` holds the workload, its hashed lock and the authority templates; `README.md` there is the Phase 5 filling guide.

## HF Jobs HTTP contract (huggingface_hub 2.2.0 source, 2026-10-23)

| Operation | Request | Notes |
|---|---|---|
| Who am I | `GET /api/whoami-v2` | Bearer token; returns `name` = namespace |
| Hardware and price | `GET /api/jobs/hardware` | No token needed; items carry `name`, `accelerator`, integer `unitCostMicroUSD`, `unitLabel: "minute"` (t4-small 6667, l4x1 13333, a10g-small 16667, cpu-basic 167) |
| Create | `POST /api/jobs/{namespace}` | JSON `command`, `arguments`, `environment`, `secrets`, `flavor`, `timeoutSeconds`, `attempts`, `labels`, `volumes`, `dockerImage` or `spaceId`; returns JobInfo |
| List by label | `GET /api/jobs/{namespace}?label=k=v&stage=S` | Repeated `label` params are ANDed; paginated through the `Link` header |
| Inspect | `GET /api/jobs/{namespace}/{job_id}` | JobInfo: `id`, `createdAt`, `startedAt`, `finishedAt`, `flavor`, `labels`, `volumes`, `status.stage`, `status.message`, `owner`, `retry` |
| Cancel | `POST /api/jobs/{namespace}/{job_id}/cancel` | |
| Stages | `SCHEDULING`, `RUNNING`, terminal `COMPLETED`, `CANCELED`, `ERROR`, `DELETED` | |
| Volume | `{type: model\|dataset\|bucket\|space, source, mountPath, revision, readOnly, path}` | `revision` pins a repo mount; repo mounts are forced read-only |

- The client performs no label validation; server-side label key/value limits are unknown, so EF labels use short lowercase hex/kebab values and the Phase 5 smoke confirms them.
- Create, list, inspect and cancel are authenticated and were not exercised live; `real-canary-acceptance` covers them.

