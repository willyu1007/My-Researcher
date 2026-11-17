# Architecture

## Context and current state

- Phase 1 found that the product composed no live provider (the T-132/T-136 runners were deleted in `7cd0cddd`), that the `scientific-evidence-p5-*` authorization services were test-only orphans, and that real-provider resources were CPU/memory only. Phases 2–4 replaced that state; the sections below describe the current design. The pre-change census is recoverable from git history at `ecc5137d`.
- The pre-existing submit idempotency is kept: discover before create, `create_permitted` only on the first claim of a submit command, no SDK/platform auto-retry, lost create responses recovered by discovery only.
- The v1 legacy pipeline no longer has an `aliyun_pai_dlc` adapter (the fake-only client and its mirror gate were removed); the enum value stays in the v1 contracts so historical v1 records remain readable, and submitting such a TaskSpec is refused with `No adapter registered`.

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
- Each user supplies two HF credentials through separate secret references. Credential values stay out of the repo, DB, task records and logs. The Jobs credential owner determines the namespace.
- Standing authorization (per user × implementation project): USD spend ceiling, allowed flavors, max concurrency, max timeout, expiry, revocation. Enforcement happens before the token is read. Each submission reserves hourly price × timeout with the price frozen into the submission record; the reservation is released to actual-bounded at terminal.
- Idempotency: each attempt gets a deterministic label; the transport lists by that label before creating, creates at most once per attempt, sets platform `attempts` to 1, and recovers a lost create response by discovery only.
- Inputs are HF repo revisions (commit sha). Results are collected exactly from `result.json` at a commit in the user's private output dataset repo; storage buckets are not used for evidence.
- GPU is selected by `flavor`; GPU fields stay optional so existing hashes and stored rows remain valid.
- Credential routing. The backend resolves the Jobs token from the existing `HF_TOKEN` / `HF_TOKEN_PATH` / HF cache path. It uses that token for identity, Jobs control and create-time authorization of the pinned read-only code volume. The file reference `EXPERIMENT_FOUNDATION_V2_HF_JOBS_WRITER_TOKEN_PATH` has no fallback to the Jobs credential and serves private Dataset metadata and exact result reads. Only the writer replaces the canonical `secrets.HF_TOKEN` placeholder at create send time. The existing upload command, payload bytes and hashes, label and result path stay stable across rotation.
- Credential recovery. After admission and discovery, a first submit checks the writer reference and private Dataset before sending. A local missing/unreadable writer error proves no create was sent. Releasing that command under its live lease atomically restores its first dispatch eligibility. A crash or lease loss before that release commits retains the conservative discovery-only fence. Restore the reference and resume under current reservation authorization, preserving Attempt identity and the one-create fence. Discovery-only recovery after a possibly sent request never regains create permission. Inspect, reconcile discovery and cancel use only Jobs access. Collection can resume after writer restoration against the same result locator and keeps the existing canonical and source-binding checks.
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
- Product profile: namespace from the authorization, flavor from the TaskSpec (`cpu-basic` default), timeout from the TaskSpec retry snapshot, output repo from `EXPERIMENT_FOUNDATION_V2_HF_JOBS_OUTPUT_REPO`, fixed mount paths, `HF_TOKEN` secret, `huggingface_hub==2.2.0`. The profile is resolved per cell. A WorkOrder v2 `resource_snapshot.cell_execution_flavors` map (keys must be exact cell keys, checked at admission and again at materialization) overrides `execution_flavor` per cell; materialization writes the result into each TaskSpec, so intake prices and reserves each cell at its own flavor.
- The worker checks the reservation and authorization before a submit reaches the transport; sync/reconcile/collect/cancel stay allowed after revocation. Terminal transitions settle the reservation: billable minutes conservatively from HF `createdAt`/`finishedAt` when known (Starting can precede startedAt), zero for refusals before the first HF call, otherwise the reserved amount.
- Operator cancel (Quality review follow-up 1): `POST /experiment-foundation/v2/execution-attempts/{attempt_id}/real-provider-cancel`, gated by the control drain capability (durable composition + `EXPERIMENT_FOUNDATION_V2_REAL_PROVIDER_CONTROL_DRAIN_ENABLED`), not by intake, so running jobs stay stoppable while intake is off; no new flag. Idempotent per business key. A pending submit cancels atomically with no HF call and settles the reservation at zero; a leased submit, or a submitted/running job, gets a durable cancel command the worker sends to HF, and the Attempt becomes cancelled with billable settlement once HF reports `CANCELED`. Revocation does not block it. The simulation and real-provider routes share one cancel core (`enqueueExecutionAttemptCancelV2`); the ungated Pack B cancel/reconcile routes now refuse real-provider Attempts before any write (previously they enqueued the command, then returned 422), and PI available-actions points real Attempts at the gated cancel and no longer offers them manual reconcile (the worker owns reconcile).
- Composition is lazy: app startup builds the HF transport and price source only when intake or drain flags are on, and no token is read until an HF call needs it.
- Hosted source gate at deployed `a3d17f16`: intake and a submit command’s first claim require continuity enabled and `verifyHostedPreparationSource`, including a completed bound preparation and `requireN7Source: true`. A raw legacy WorkOrder cannot start a new hosted HF execution. Original acceptance ownership remains T-154; T-156 preparation is an input dependency. Cancel/reconcile/discovery after dispatch retain their original recovery boundary.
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
- Authenticated list returned HTTP 200 with zero Jobs on 2026-11-14. Subsequent fixed CPU revalidation and original science execution qualified create/inspect/cancel, the private code mount and exact Dataset upload/collection; verification owns the identities and bounded acceptance result.

## Named-local drain boundary

- `buildApp({ backgroundWorkEnabled: false })` currently keeps every scheduler/resume path paused. Enabling normal background work starts PI/EF relay, simulation-command scheduler (also hosting preparation recovery/scientific finalization), real-provider command drain, and literature recovery; auto-pull has its own flag. These are global scans, not per-Run workers.
- Before changing the launcher, require no unrelated runnable literature work, pending PI/EF outbox, nonterminal provider command, or foreign preparation. Scientific finalization scans completed preparations only. The final 2026-11-16 census has PI outbox43/EF21 delivered, provider commands47 succeeded/19 terminal, all six reservations settled and no recovery-eligible literature work. Background and relevant capabilities are off on edb71bee. Any future enablement needs a fresh census; a dated census is not isolation.
- Keep `AUTO_PULL_SCHEDULER_ENABLED` and workflow simulation false. Enable only the existing paired cutover/admission/asset-authoring/authorization/continuity/scientific/closure and HF intake/control capabilities needed by the accepted scope; record effective flags and launcher hash.
- Close new intake first on stop. Turning continuity off also makes a first, undispatched submit fail its source gate; it is not a resumable pause for that command. Drain/adopt already-dispatched jobs, cancel when requested, collect and settle while background work, control drain, required readers and both references remain available. Retain scientific handling until outputs are sealed and validation/relay have drained. Do not kill the only drain worker while live Jobs remain.
- Stopping or rotating a credential changes no canonical payload/Attempt identity. The user deferred Jobs rotation for this acceptance; retain the existing reference. Whenever rotation occurs, verify the new owner/scopes before switching, preserve the writer reference and recover existing jobs by label/ID rather than new create.

## Current-source recovery and diagnostic separation

- Recovery binds a read-only exported current-schema snapshot, external source artifacts and secret-safe configuration references. Preserve the schema/owner pairing and verify a disposable restore before irreplaceable provider work; a later bounded PI/EF restore does not imply another full-table/post-data restore. Exact archive identity, current scope and target baseline belong to verification.
- The existing preparation/service/materializer accepts two strict discriminants: original `hf-ag-news-lora@v1` and fixed `hf-jobs-roundtrip-diagnostic@v1`. Diagnostic resources are cpu-basic /60–1200 seconds, fixed upload/cancel cells, its own assets/receipt and a unique synthetic fixture input. Science mapper/hash and existing receipt content remain unchanged. Template hashes select by the receipt's own template and include diagnostic workload bytes; no generic script/fixture override or source bypass.
- Diagnostic bundle scope is `hf_jobs_diagnostic`, without scientific-result binding or scientific_contract. The existing source layer returns `not_scientific` before sealing, so no qualified REU/AG News comparison follows. The workload bounds each read to35 bytes, uses standard-library runtime and no credential lookup; the existing provider uploads. The cancellation cell waits boundedly and never emits successful output. Historical failed terminal Attempts stay terminal; independent software revalidation never rewrites them or samples for scientific gain.
- HF JobInfo matching accepts the observed `timeout` echo or request-style `timeoutSeconds`, rejecting conflicting dual values. Volume comparison removes only known `configuredByUserId` attribution; authority-bearing fields and unknown extras remain exact. A successful create response is marked accepted before JSON decoding; consuming its body unsuccessfully uses existing exact label/spec discovery and retains the create fence. No second POST is authorized by a decode error. Runtime per-cell Attempt limits, budget settlement and terminal rules are unchanged.

## Accepted endpoint and resting operation

The original science Run reaches the native positive Closure, ResultPacket, tentative Claim and ready Dossier after the separate exact410e9cac Human decision. T-156 owns its fixed WritingEntryPacket/numeric trace acceptance; the same lineage supplies this task’s original Claim/Dossier endpoint. Initial diagnostic failures and the canceled diagnostic cell remain engineering history, separate from scientific direction and unchanged model-accounting warnings.

Current named-local edb71bee inherits the actual execution/interpretation lineage and snapshot pairing from356b27c2. Collection always has the original structural source sealer, independent of the flag controlling later scientific Result/validation intake;missing sealer fails worker construction before provider dispatch. Diagnostic protocols still cannot seal scientific evidence. Template cleanup preserves both complete semantic graphs/hashes. No migration,secret,workload/source/claim or budget change. Current backup captures paid evidence through writing. Retain additive schema/immutable owners and paired readers on code-only rollback; do not restore the old82-migration/pre-HF database over accepted results. Authorization GET remains flag-gated409 in static mode.
