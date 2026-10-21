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

### GPU and workload touchpoints
- Resources are `{cpu_cores, memory_mb}` only: WorkOrder snapshot (RPC:305, schema :1221), TaskSpec (RPC:343, schema :1334), materialization default `{1, 512}` (`svc/experiment-foundation-v2-materialization-service.ts:562`), fake payload keys (`svc/experiment-foundation-v2-provider-payload-service.ts`).
- Real profile `public_resource` = `{ecs_spec, cpu_cores, memory_mb}` (RPC:49-67); the payload sends `EcsSpec` and no `ResourceConfig` (oneOf RPC:711). GPU spec names such as `ecs.gn7i-c16g1.4xlarge` already match the `ecs_spec` pattern, so a public-resource GPU job is selected by `EcsSpec` alone. `ResourceConfig` (quota path) has no GPU field.
- Read-only preflight lists only `acceleratorType: 'CPU'` specs and never checks that the configured `ecs_spec` is visible (`svc/experiment-foundation-v2-aliyun-read-only-preflight-service.ts:629-683, 314-320`).
- Image scopes: `['m7_l1_diagnostic_only','m0_sci_p5_scientific_only']` (RPC:27); `image_ref` must start with `dsw-registry-vpc.<region>.cr.aliyuncs.com/` (`svc/experiment-foundation-execution-bundle-v2-service.ts:300-323`); scope is coupled to the scientific result schema (RPC:940-985).
- Workload limits a fine-tuning job hits: single-file stdlib-only code digest profile; `JobMaxRunningTimeMinutes` ≤ 60 (RPC:718, payload service :44); `Envs` admit only `EXPERIMENT_FOUNDATION_*` keys (RPC:755-772); inputs must be content-addressed OSS objects in the output bucket/region; collection reads only `result.json` ≤ 4 MiB (transport :134); executable WorkOrders require exactly two cells (materialization :433).
- Making GPU fields optional and omitted when unused keeps existing `task_spec_hash`, payload hashes and stored-snapshot re-validation byte-identical.

### PAI facts (official docs, 2026-10-21)
- DLC public resources are pay-as-you-go per minute and list GPU specs (T4 `ecs.gn6i-*`, A10 `ecs.gn7i-*`, V100 `ecs.gn6v-*`, L20, H20); availability varies by region, the console is authoritative, and the doc gives no GPU prices.
- PAI official PyTorch GPU images cover PyTorch ≥ 2.4; whether transformers/peft are preinstalled is not documented.

## Settled design and boundaries
- EF remains the only creator, tracker and collector of evidence-bearing Attempts.
- The EF → PI evidence path and PI conclusion authority are unchanged.
- One provider (PAI-DLC); no provider abstraction in this task.
- Discover-before-create idempotency and at-most-one CreateJob per attempt are preserved unchanged.
- GPU fields are additive and optional so existing hashes and stored rows stay valid.
- Authorization envelope, credential lifecycle, dependency delivery and running-time limits are unsettled until D1, D2, D6, D7, D8 are decided.
