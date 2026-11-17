# Roadmap

## Scope and constraints

### In scope
- **Standing budget authorization**: one durable, revocable envelope per user and implementation project inside which EF submits, tracks, recovers and collects automatically, replacing the per-run P5 ceremony.
- **HF Jobs as the real provider**: generalize the provider identity, add an HF Jobs transport (label-based discovery, create, inspect, cancel, exact collection), compose it into the product behind capability flags, and use each user's own HF token and namespace.
- **HF assets in EF**: datasets and base models referenced by HF repo revision.
- **Canary workload**: `ag_news` LoRA fine-tuning on `Qwen2.5-0.5B-Instruct` with a preregistered accuracy protocol.
- One real end-to-end acceptance through the T-136 WorkOrder → Claim/Dossier chain.
- **Convergence**: remove the P5 orphan services (Phase 2) and replace the PAI execution paths with HF in place (Phase 3), keeping historical rows readable.

### Out of scope
- Any second provider; Colab, notebooks, CSV or externally run jobs as evidence (only EF-created, tracked and collected Attempts count).
- Organization namespaces, shared billing and HF Enterprise spend limits.
- Hyperparameter search, multi-node training, desktop UI, paper figures, and the user's real paper experiment (the canary only proves the path).
- Changes to topic-selection or to PI closure/Packet/Claim/Dossier semantics.

### Constraints and dependencies
- The T-136 scientific chain stays the single EF → PI evidence path.
- HF personal accounts have no platform spend limit; the envelope is the only spend guard and must be enforced locally.
- HF Jobs require a positive credit balance; the user tops up only before the first real call.
- Scientific and real-provider capabilities remain default-off; enabling them in named-local is a separate user decision.
- Named-local PostgreSQL must be 17.x before any DB operation.

## Decision alignment

| Decision question | Options / tradeoffs | Current direction | Status | Owner / required confirmation | Closure evidence | Consequences |
|---|---|---|---|---|---|---|
| Provider | PAI-DLC + GPU / HF Jobs | HF Jobs as the only real provider; PAI removed after HF acceptance | decided | User, 2026-10-22 | User replies "将EF转向用HF" and "按建议修改 T-154" | Supersedes the 2026-10-21 A+B1 route; old D2/D5–D8 dissolve into HF facts |
| Identity and billing | per-user namespace / organization | Each user's own HF token and namespace, billed to their own credits; namespace derived from the token owner | decided | User, 2026-10-22 | User reply "每个用户都是独立个人" | No org settings; token stays a per-user secret |
| D1 Envelope | fields and defaults | Per user × implementation project: spend ceiling $20, flavors `t4-small`/`l4x1`/`a10g-small`, max concurrency 2, max timeout 4 h, expiry 30 days, revocable; reservation = hourly price × timeout with the price frozen into the submission | decided | User, 2026-10-22 | User reply "按建议修改 T-154" | Shapes the authorization record and enforcement points |
| D3 Retirement | keep / retire after acceptance / replace in place | Delete P5 orphans in Phase 2 (done); replace PAI with HF in place in Phase 3 (PAI was never composed in the product, so it is no fallback); keep read/validation types for historical T-136 rows; persisted checks admit both identities | decided | User, 2026-10-23 (supersedes 2026-10-22 order) | User reply "选 B，授权做到第四阶段为止" | No dual-provider runtime code; Phase 6 removed |
| D4 First experiment | canary / real paper experiment | Canary: `Qwen2.5-0.5B-Instruct`, `ag_news` (2k train, fixed 1k test), cells zero-shot base vs LoRA, primary metric exact-match accuracy, `t4-small` | decided | User, 2026-10-22 | User reply "按建议修改 T-154" | Fixes workload, protocol and acceptance cost (< $1) |
| Output store | private dataset repo commit / storage bucket | Private dataset repo, one commit per attempt; buckets are mutable and not used for evidence | decided | User, 2026-10-22 | User reply "按建议修改 T-154" | Exact collection reads `result.json` at a commit |
| Phase 5C authorization | retain generic defaults / narrow this acceptance | Real integrated acceptance with cumulative HF $3 / LLM $1; existing Jobs reference retained while rotation is deferred; independent fixed AG News line | decided | User, 2026-11-14 | Explicit real acceptance authorization and the three readiness answers | No envelope issuance or Human acceptance is implied; isolated native-limit follow-up and re-pinning were separately approved. |

| Complete-flow organization | Keep native owners / add a separate workflow engine | User-confirmed eight stages and three operational modes; independent Human bindings, exact recovery and minimum evidence set | decided | User, 2026-11-16 | T-156 c0db044c, [workflow design](../experiment-preparation-pi-ef-continuity/artifacts/phase5c-workflow-design.md); explicit “确认方案” | Planning checkpoint only. Original provider/deployment/backup ownership and open acceptance items stay here; no preparation/native-write/provider authorization is inferred. |
| Native CPU diagnostic preparation gap | Separate fixed template / general custom-workload surface | Use one fixed CPU diagnostic template through existing preparation/source guards; preserve science template hashes and original owners | decided | User, 2026-11-16 | [Concrete review proposal](artifacts/phase5c-diagnostic-template-proposal.md); user explicitly confirmed the exact proposal; implementation plan is artifacts/phase5c-diagnostic-implementation-plan.md | Original implementation authorization stopped after isolated offline implementation/review/commit/re-pin; its later candidate pairing/fixed upload authorization and result are separate below. Exact diagnostic Human acceptance and real execution readiness remain separate. |

### Assumptions

| Assumption | Risk if wrong | Validation |
|---|---|---|
| Authenticated HF Jobs endpoints behave as the 2.2.0 client source shows | Transport shapes need adjustment | Phase 5 `cpu-basic` smoke |
| Two cells are enough for the canary | Executable WorkOrder two-cell rule must change | D4 already fits two cells |

## Task relationships

| Task | Relationship from this task | Owned boundary / exchanged contract | Coordination condition |
|---|---|---|---|
| T-043 | derived-from (child of parent backlog) | Parent keeps the EF boundary; this task owns the selected slice | Update T-043 when this task completes or changes the EF boundary |
| T-132 | derived-from (archived) | PAI transport, exact collection, recovery semantics | Prior evidence; its execution paths are replaced in Phase 3 |
| T-136 | derived-from (archived) | Scientific result → REU → closure → Packet → Claim/Dossier chain; P5 authorization | Prior evidence; its historical rows stay readable |
| T-156 | sibling; supplies provider evidence and consumes prepared source | T-154 retains HF execution-core ownership and its original `real-canary-acceptance` / `named-local-deploy-confirmation`; T-156 owns accepted preparation, continuation, LLM cost qualification and fixed writing delivery | At a3d17f16 hosted real intake requires continuity plus a completed preparation bound to a confirmed N7 source. Establish that input first, qualify T-154’s original provider/Claim-Dossier check, then qualify T-156’s fixed delivery using the same eligible lineage where all criteria hold. Acceptance ownership stays separate; no duplicate paid run is required merely for task separation. A changed candidate requires applicability review. |

## Implementation plan

### Phase 1 — Discovery and alignment
- Outcome: Transport, envelope, credential and provider-identity design settled; kickoff ready.
- Approach: Read-only work; only free HF calls (`/api/jobs/hardware`, whoami) with the user's token if available.
- Planned changes:
  1. Census of P5, real-provider gates and GPU/workload touchpoints (done, recorded in `02-architecture.md`).
  2. Verify the HF Jobs HTTP contract from `huggingface_hub` 2.2.0 source and the free hardware call (done; volumes pin `revision`).
  3. Settle envelope enforcement order, token resolution, reservation arithmetic and result location in `02-architecture.md` (done).
- Affected boundaries / entry points: none changed.
- Dependencies: none for items 1–3; a user HF token only for the free whoami call.
- Exit criteria: Architecture settled; Phases 2–5 replanned; kickoff gate checked.
- Verification: `phase1-census-reviewed`, `hf-api-surface-verified` (both passed).
- Recovery: No product change; leave kickoff `pending`.

### Phase 2 — Standing authorization and P5 retirement
- Outcome: A typed, revocable envelope with an integer micro-USD reservation ledger admits or refuses submissions before any token read; the P5 orphan services are gone.
- Approach: Additive persistence and one admission service; no provider call in this phase.
- Planned changes:
  1. Locate the exact admission hook between the real-provider execution start route and the command worker's first transport call.
  2. Shared contracts and an additive Prisma migration for the envelope (namespace, implementation project, ceiling, allowed flavors, max concurrency, max timeout, expiry, revocation) and per-attempt reservations (frozen unit cost, timeout, reserved amount, state).
  3. Admission service: in one serializable transaction check expiry/revocation, flavor, timeout, concurrency and reserved + consumed ≤ ceiling, then create the reservation; release on terminal.
  4. Issue/revoke/read endpoints behind a new default-off capability flag; OpenAPI updated.
  5. Delete the 14 `scientific-evidence-p5-*` services and their tests after confirming no surviving importer.
- Affected boundaries / entry points: shared EF contracts, `prisma/schema.prisma` + new migration, EF real-provider intake/worker, new EF routes, `apps/backend/src/app.ts` composition.
- Dependencies: none external.
- Exit criteria: admission refuses every out-of-envelope case before token access; reservations reconcile; P5 services removed; shared/backend typecheck and targeted suites green.
- Verification: `auth-envelope-enforced`.
- Recovery: capability flag stays off; the migration is additive and can be left unused.
- Result: done. Admission core is a transaction-client function so Phase 3 can reserve inside the intake transaction; the hook is intake (`startRealProviderExecution`) for reservation and the worker before its first transport call for the still-authorized check.

### Phase 3 — HF Jobs provider in place of PAI
- Outcome: The real-provider seam runs HF Jobs only: HF bundle bindings, HF profile, payload materializer, transport and exact reader; intake reserves inside its transaction and the worker re-checks the reservation and the token owner before any HF call; the backend composes the live transport from the user's token when the existing intake/drain flags are on; all PAI execution code is gone while historical T-136 rows still read and validate.
- Approach: Two Codex runs, each reviewed and verified before the next.
- Planned changes:
  1. **3a — additive HF provider pieces (no rewiring).**
     - ExecutionBundle content v3: code artifact and inputs as HF repo pins `{repo_type, repo_id, revision (40-hex commit), path?}` with a sha256 pin digest; container image pinned `name@sha256:<digest>`; permitted scope `hf_jobs_diagnostic | hf_jobs_scientific` tied to the scientific schema binding exactly as v2 does.
     - Optional `execution_flavor` on the executable WorkOrder/TaskSpec resource snapshot (absent keeps hashes byte-identical; absent means `cpu-basic`).
     - Profile `HfJobsRealProviderProfile@v1`: namespace (from the authorization), flavor, timeout seconds, output dataset repo, mount paths, token secret name, pinned hub client requirement.
     - Payload materializer `HfJobsCreateJobPayload@v1` + adapter identity `hf_jobs_http@v1`: labels carry an attempt label derived from the provider idempotency key; read-only revision-pinned volumes for code and inputs; unchanged `EXPERIMENT_FOUNDATION_*` env contract; command runs the entrypoint then uploads `OUTPUT_DIR/result.json` to `attempts/<attempt-key>/result.json` in the output repo; `attempts: 1`; `timeoutSeconds` from the task spec bounded by the envelope.
     - HF transport (fetch-based, injected base URL/token provider/clock): submit = list-by-label then create at most once; sync/reconcile = inspect with exact spec match; cancel; collect = require `COMPLETED`, pin the output repo commit, read the result file at that commit, enforce size/canonical bytes/source binding; external ref `hf_jobs_job` with a namespace hash.
     - Token provider: `HF_TOKEN` env, else the standard token file; whoami check against the authorization namespace.
     - One additive migration widening the payload tuple check and external-ref type for HF while keeping the historical Aliyun values valid.
  2. **3b — rewire and remove PAI.**
     - Intake/worker/app options typed on the HF profile, payload and transport; intake reserves via `admitAndReserveExecutionAuthorizationV2` in the same transaction that creates attempts (price from `GET /api/jobs/hardware`, frozen into the reservation); the worker runs `assertExecutionReservationStillAuthorizedV2` and the namespace check before reading the token; terminal states settle the reservation.
     - Product composition builds the HF transport when intake/drain flags are on; the 60-minute cap is replaced by the envelope bound.
     - Delete Aliyun transport, OSS reader, Aliyun payload/create-job/preflight services and contracts, M7 observation services, `workloads/ragperf-canary`, `workloads/scifact-recall-p5`, `@alicloud/*` dependencies, the Aliyun preflight flag and docs; keep only types/schemas needed to read and re-validate stored historical rows.
- Affected boundaries / entry points: shared real-provider and bundle contracts, materialization, intake, worker, scientific source record kind, repositories and one migration, `app.ts`/`server.ts`, env contract, backend dependencies.
- Dependencies: Phase 2 ledger.
- Exit criteria: no runtime import of Aliyun code; HF transport tests (fakes) cover lost create response, duplicate-label refusal, spec mismatch, non-completed collect, missing/oversized/non-canonical result, binding mismatch, namespace mismatch, revoked/expired reservation before token read; historical rows still validate; drift, typechecks, relational lanes and the full suites green.
- Verification: `hf-transport-contract`.
- Recovery: flags stay off; each sub-run is a separate commit; revert the commit.
- Result: done (3a `fb5e37fa`, 3b this checkpoint). Review fixes on top of Codex: flattened external-ref `anyOf` for fastify serializers; write-time manifest validation by tuple; scientific-validation provenance and lineage checks admitted the HF tuple/ref (HF results could not have become evidence otherwise); refusals before the first HF call settle at zero.

### Phase 4 — Asset authoring routes, fine-tuning benchmark roles and canary workload
- Outcome: The product can author every EF v2 asset and HF execution bundle through default-off routes; benchmarks accept a training/evaluation dataset pair; the `ag_news` LoRA canary workload and its authority templates exist and are verified locally without HF compute or named-local writes.
- Approach: One Codex run for routes/roles/templates, then the Python workload; local tiny-model run by Claude.
- Planned changes:
  1. Asset authoring routes behind a new flag: create/update draft, freeze, append lifecycle event, create readiness attestation (wrapping `ExperimentFoundationV2Service`), and ExecutionBundle draft/freeze (wrapping `ExperimentFoundationExecutionBundleV2Service`); OpenAPI and cutover-guard coverage.
  2. Dataset roles `training_examples` and `evaluation_examples`; Benchmark accepts either `corpus` + `query_workload` or `training_examples` + `evaluation_examples` (additive).
  3. Workload `workloads/hf-ag-news-lora-canary/`: reads the source binding and mounted inputs (public `ag_news` and `Qwen/Qwen2.5-0.5B-Instruct` pinned by commit), selects deterministic 2k/1k subsets, runs zero-shot or LoRA per cell parameter, emits `result.json` with one integer `exact_match_accuracy_ppm` observation in canonical JSON (integers avoid Python/JS float formatting drift).
  4. Authority templates for the canary (data policies, datasets with `hf://` source identities, metric, benchmark, preregistered protocol: LoRA cell vs base cell, support ≥ +20,000 ppm, contradiction ≤ −20,000 ppm, three decisions, bundle v3) with commit placeholders filled in Phase 5; a test that the templates freeze cleanly through the in-memory services.
- Affected boundaries / entry points: new EF routes and flag, dataset role enum and benchmark binding check, `workloads/`, OpenAPI, env contract.
- Dependencies: Phase 3.
- Exit criteria: routes covered by integration tests; templates freeze in-memory; workload unit tests pass and a tiny-model local run emits a result accepted by the scientific-source verification.
- Verification: `canary-workload-local`.
- Recovery: flag stays off; revert the commit.
- Result: done. Review fixes on top of Codex: the materializer's fixed D-19 dependency counts (23 assets / 17 metrics) were replaced by exact protocol-readiness parity, without which no non-D-19 protocol could reach a Run; the orphan Qwen DataPolicy was dropped (EF v2 has no base-model asset); the lock became the full hashed Linux closure minus the image's torch stack, installed with `--no-deps --require-hashes` over `--system-site-packages`; both cells load fp32 (fp16 LoRA weights cannot be unscaled), determinism is warn-only, and evaluation inputs follow `model.device`.

### Phase 5 — Dual-token readiness and real acceptance (complete)
- Outcome: The existing HF adapter uses separate Jobs and private Dataset credentials. A `cpu-basic` smoke proves the private code mount and exact result round trip, then the two-cell canary reaches Claim/Dossier inside the envelope.
- 5A — Implement and verify credential routing offline. Keep the current Jobs credential lookup and add a separate, explicit named-local writer secret reference. Reuse the existing payload, volume pins and result paths. `hf-dual-token-offline` passed at `7c5fbcd5` before deployment.
- 5B — Candidate `a3d17f16` was deployed under the user's explicit authorization for four migrations, dual token references, backend startup and historical reads. `named-local-deploy-confirmation` passed on 2026-11-14 with HF capabilities and background work off. The deployed source is isolated from the newer development checkout.
- Candidate follow-up — User-approved native output constraint passed offline at isolated `ffb4d4b4` (a3d17f16 + five config/type/test files; no HF/provider/workload/migration changes). Named-local still runs a3d17f16. Requalify the paired backend deployment before using the new default ResultAnalysis wire; the actual-input $1 qualification remains T-156-owned.
- 5B prerequisite result — `named-local-backup-restore` passed for the pre-deployment 82-migration schema. Deployment then verified all 86 migrations, preserved historical domain data, and survived a graceful backend restart. The rollback archive remains available.
- N7 candidate follow-up — User-authorized HTTP bridge is offline-qualified at `adcdb4b5512feab8d160bf36c135fba7b6bda4d1`, only five N7 service/controller/route/test/OpenAPI files above ffb4d4b4. No HF transport/workload/config/schema change. Named-local remains a3d17f16; requalify paired deployment before native feedback recovery. This does not transfer either original T-154 acceptance item.
- Candidate deployment closeout — The user explicitly authorized the exact a3d17f16 → adcdb4b5 capability-off switch. Source export/client generation, unchanged 86 migrations, startup and graceful restart, 30 historical HTTP contracts and four unchanged research projections passed. N7 subsequently halted at QUALITY_NOT_ACTIVE with no new workflow effect. This closes the candidate deployment item only; no provider/source-quality acceptance is inferred.
- Source-quality deployment follow-up — The user confirmed T-156’s minimal standalone quality read/Human API through pre-Human capability-off deployment. 72dfaa7c is the re-pinned candidate above adcdb4b5, with unchanged HF transport/workload/.ai/llm/schema. Its target pairing/startup/restart/history/read-only quality context passed. The subsequent exact Human packet 6ae91455 has now been accepted and recorded for all three sources with null scores. The unchanged original N7 retry hit the separate quote-integrity guard; T-156 owns repaired-source acceptance and binding through new Need/slice/N7 before native value preparation; the literal technical repair and new Need/slice/N7 Human decisions are now recorded. Original T-154 acceptance ownership is unchanged.
- 5C success criterion — The user explicitly clarified stable EF-related workflow as the primary outcome, with training accuracy improvement secondary. Keep the fixed two-cell payload and truthful protocol classification; positive gain is not an engineering pass requirement and does not justify extra tuning or paid runs. T-156 supplies the repaired accepted source chain; this task still owns original provider/Claim-Dossier and deployment checks.
- Value recovery dependency — T-156 new-source T1/T3→N7 readmission→one bounded N8 now passed with residual risks. N9 refused an exact-score read/hash mismatch; isolated successor 8b47c17c fixes only the existing repository mapper plus its test and was offline-qualified and is now paired capability-off. That exact successor switch is now explicitly authorized and paired; T-156 value-review-recovery passed through native N9/package/bundle. This task consumes its completed result and subsequent exact promotion/PI preparation; no HF transport, credential, schema, workload or runtime configuration change is included. Original provider/deployment/backup ownership stays here.
- Prepared-source dependency — T-156 **5d427dce** records the independently accepted repaired-source/Cycle/preparation chain for P512/PI d075de1a. Exact preparation **6a6d78d9** is locally complete as receipt **0a6962d4**, branch **a24df6e9**, two-cell revision **8744a51d** (hash 831c9c79…), with consumed Human confirmation, restart/disabled replay and original configuration restoration. T-154 consumes this actual prepared input; no source/WorkOrder re-admission is needed. EF Run still awaits the existing relay. Current-source recovery, diagnostic design/envelope and controlled global drain remain prerequisites; provider/backup/cost acceptance ownership is unchanged.
- Current-source recovery — `named-local-backup-restore` passed on 2026-11-16 for the accepted prepared scope: full schema archive plus exact external source files and paired configuration, isolated full restore, all 272 row-count/sample checks and preparation/revision readback. The archive retains all 86 applied migrations; the old 82-migration backup is preserved separately. This closes current-source recovery for this baseline, not recovery of future Jobs/results.
- Diagnostic route discovery — On fixed 8b47c17c, `ExperimentPreparationIntent` and the only mapper are `hf-ag-news-lora@v1` with GPU flavors and the full scientific bundle. Hosted intake/first submit require an exact completed preparation bound to the current N7 source. The planned CPU upload/cancel checks therefore cannot use an ad-hoc WorkOrder, the scientific binding, or a silent CPU override. User subsequently confirmed the bounded template/candidate proposal. Its isolated offline successor is now 6770c412; no source exception is introduced, the code-only successor is now deployed under the later continuation scope, without changing source gates.
- Offline diagnostic successor — **6770c412** implements the user-confirmed fixed CPU template; `diagnostic-preparation-offline` passes within its recorded baseline exclusions. [Qualification](artifacts/phase5c-diagnostic-offline-qualification.md) pins tests, files and limits. That offline/re-pin checkpoint had no deployment/upload effect. Its separately continued target pairing and fixed upload are now qualified below; no flag/envelope/Job/LLM effect and original ownership remains T-154.
- Diagnostic successor target/materials — user “继续” carries the preceding explicit next steps: 6770c412 capability-off pairing, fixed three-file private upload and independent diagnostic review preparation. [Actual evidence](artifacts/phase5c-diagnostic-deployment-and-materials.md): restart and 51 unchanged reads, stable census/config, exact private code commit 5b18ba61, $10 credit / zero Jobs. No native business write, flag/background or provider/LLM effect. User subsequently confirmed and authorized frame packet d8f2e2cf: native Cycle c0405643 is now admitted/human_confirmed, and the three-flag read-only preview/restart/restore window passed. Native preview 916d8225 / source 4e5a3d9c / plan 03ebf0c6 are frozen in [preparation packet c711a151](artifacts/phase5c-diagnostic-preparation-human-review.md), now accepted under the subsequent task-closure authorization and natively complete as receipt 073cf13c / revision cb9eee4f, with restart/disabled replay proof in [native landing](artifacts/phase5c-diagnostic-native-landing.md).
- Live HF compatibility correction — First CPU Run 3f63c7b4 created exactly two Jobs but the old raw JobInfo matcher rejected timeout/server attribution. Original native terminal failures are preserved; wait Job safely contained, no science submit. [Evidence](artifacts/phase5c-hf-jobinfo-incident.md) records conservative 6680microUSD usage, original static restoration and offline-qualified code-only successor adab0086. Pairing/restart/55-readback is now qualified; one independent fixed two-cell CPU software-verification branch has now passed native control/collection/replay and concurrency refusal ([proof](artifacts/phase5c-cpu-native-acceptance.md)); continue the original science Run within the same $3 envelope under current task-closure delegation. Native one-Attempt/cell and no automatic runtime retries remain; no terminal-history rewrite or scientific resampling.
- 5C — Real integrated acceptance is authorized with cumulative HF ≤$3 / application LLM ≤$1; Jobs rotation is explicitly deferred. Current-scope recovery, paired adab0086, native envelope 38be4cfc and controlled global drain are qualified. One fixed software revalidation Run has passed CPU submit/collection/cancel/restart/replay/concurrency refusal; original failures stay failed. The original materialized AG News Run 0d908e99 remains the scientific subject, source/design/code pin unchanged. T-156 qualifies actual-input LLM cost after qualified EF results, immediately before interpretation; it does not gate the first HF Job. Full scientific/PI/writing acceptance is still open.
  1. Recoverability for the accepted current source passed on 2026-11-16 (`named-local-backup-restore`); preserve the archive and account for subsequent scope changes. Independent source/product Human decisions and the exact scientific preparation are complete. Existing hosted source guards remain enabled; the fixed diagnostic code is now offline-qualified, and target pairing/upload are qualified; the independent frame/read-only preview are complete, exact preparation is complete with original-owner recovery, while the scoped execution gates still precede dependent execution.
  2. Issue one namespace/project HF envelope covering diagnostic and scientific Cycles: `cpu-basic` / `t4-small`, concurrency ≤ 2, timeout ≤ 3,600 s, expiry ≤ 24 h, cumulative ceiling $3. Resolve the concrete project and smoke payload before issuance; envelope 38be4cfc is now issued and retains conservative initial usage; reuse it.
  3. Scope smoke to at most two CPU Attempts (≤ 1,200 s each): a completed exact-upload/readback case and an authenticated cancel case. Their precise accepted WorkOrder/bundle remains to be prepared; do not submit the full scientific workload to CPU merely to test access. Two T4 cells at ≤ 3,600 s then reserve $0.80004; the proposed CPU allowance adds $0.00668 at the observed quote. Reprice at admission and stop instead of adding unplanned retries.
  4. Immediately before enabling background work, repeat both outbox, command and literature recovery censuses and the preparation/finalization scope checks. Keep auto-pull and workflow simulation off; drain remains global, so use a controlled operator window, not a fictitious per-Run filter.
  5. Preserve Job/Attempt identity across a restart after external IDs persist; discovery-only recovery must not create again. Complete original scientific/PI acceptance and replay checks. T-156 consumes the result for its fixed writing delivery. One explicit ResultAnalysis is planned only after `llm-acceptance-cost-bound` passes; the preliminary embedding request already counts toward $1.
- Recovery: A missing writer pauses a fresh submission before the durable create opportunity is consumed. Restoring the reference resumes the same intent under current authorization. An ambiguous send remains discovery-only. Existing Jobs controls remain available with the Jobs credential.
- Dependency: T-156 consumes the applicable real acceptance and deployment evidence from this task. Its additional preparation-to-writing path has its own acceptance.

### Quality review (Phases 2–4)
- Claude primary review plus a supplemental Codex review of `1493e6f7..9378d9e3`; every finding verified against the code and fixed with a test: billing counts from HF `createdAt` (Starting is billed before `startedAt`); the output repo must already exist as a private dataset before any create; revocation blocks only a submit that can still create, so discovery-only recovery adopts an already-accepted job; exact job matching rejects HF `retry` > 0; authorization issuance requires the verified HF token owner; results pin the commit that last changed the result path; inputs mount by ordinal; never-dispatched cancellations settle at zero; orphaned Aliyun submission contracts removed.
- Follow-ups outside this task's authorized scope: (1) ~~the product has no cancel entry point for real-provider attempts, so a running HF job stops only at its timeout~~ — done as a T-154 follow-up: `POST /experiment-foundation/v2/execution-attempts/{attempt_id}/real-provider-cancel` (see `02-architecture.md` and `verification.md`); (2) ~~the profile is resolved once per run, so both cells share one flavor~~ — done: per-cell `cell_execution_flavors` on WorkOrder v2; (3) ~~the v1 legacy pipeline keeps a fake-only `aliyun_pai_dlc` adapter behind the cutover~~ — done: adapter, fake client and mirror gate removed; the enum value stays for historical v1 records.

### Quality review (follow-ups)
- Codex reviewed `13396977..` (cancel route, follow-ups 2–3) twice; every finding verified and fixed with a test that fails on the prior code: an operator cancel settles at zero only for a never-dispatched submit (a submit released after a lost create response may already own an HF job, so its cancel stays a durable intent); a non-cancel command whose outcome commit loses to a later cancel (command-sequence collision or the collection fence) is released for retry while its Attempt is live, so submit re-adopts the job by discovery and reconcile collects a job the cancel found COMPLETED; per-cell flavor overrides read own properties only.

## Kickoff gate

- Status: ready
- Authorized boundary: complete task under the user’s delegated mechanical closure authority and exact accepted source/design/preparation decisions, cumulative HF $3 / application LLM $1. The concrete scientific interpretation/tentative Claim packet410e9cac is now separately accepted. Original workload/material scope and science hashes remain fixed. The requested quality repair and cleanup land as capability-off candidate edb71bee over356b27c2; they preserve the original acceptance and budget boundaries. No extra paid tuning, UI or widened scientific claim. Jobs rotation remains explicitly deferred.
- The 2026-11-14 authorization includes real acceptance and a fresh AG News line, with Jobs token rotation deferred. It does not waive exact Human source acceptance, source guards or the spending ceilings. Readiness findings below prevent the next real submission; The user subsequently approved T-156’s minimal native output-limit/cost preflight on an isolated a3d17f16 base and re-pinning after offline verification; no unrelated development change is included.
- [x] Decisions: provider, identity/billing, D1, D3, D4 and output store are decided.
- [x] Design: user confirmed the separate fixed CPU diagnostic template and its isolated offline stopping boundary; artifacts/phase5c-diagnostic-implementation-plan.md maps the first implementation unit. Existing science hashes/source guards remain fixed. Exact diagnostic Human/materials/envelope, target successor deployment and controlled window/current credit/fresh queue checks are later business-time gates, not prerequisites to this offline unit. Actual-input LLM cost follows qualified results.
- [x] Route: Hosted source/preparation dependency is reconciled by T-156 5d427dce actual preparation/WorkOrder; T-154 now qualifies its original provider path, then T-156 consumes the same eligible science lineage for fixed delivery. Original ownership and no-source-bypass boundary remain.
- [x] Verification: checks for the route are identified in `verification.md`.

## Risks and recovery

| Risk | Detection | Mitigation | Recovery / rollback |
|---|---|---|---|
| Spend escapes the envelope (no platform limit on personal accounts) | Ledger exceeds ceiling or a submit lacks a reservation | Enforce before token read; always pass `timeout`; reserve price × timeout | Revoke the envelope; flags off; cancel running jobs |
| HF Jobs API changes or is not stable for direct HTTP use | Contract tests or live smoke fail | Pin request/response shapes in schemas; fail closed | Pause Phase 5; keep Phases 2–4 |
| Lost create response causes a duplicate job | Two jobs share one idempotency label | Discover by label before create; at most one create per attempt | Cancel the duplicate; record it as failed |
| Historical T-136 rows stop validating after PAI removal | Stored-snapshot integrity or relational lanes fail | Keep read/validation types for stored rows | Restore the needed schema types from git |
| A user's HF token leaks | Token appears in logs, DB or task records | Secret reference only; redact; fine-grained token | User revokes the token on HF |

## Phase closeout

- Review: enforcement-before-token ordering, discover-before-create, exact collection and replay idempotency.
- Record update: status, decision rows, architecture and verification evidence.
- Checkpoint: Phase5 closed with original real-canary-acceptance, applicable named-local pairing/controlled recovery and actual Claim/Dossier endpoint qualified. Final backup includes paid results through fixed writing delivery;119-table bounded restore and9 native immutable reads pass. Current edb71bee repairs collection source sealing independently of later validation intake, with output-identical template cleanup; candidate506/427pass/79skip/0fail,62 exact reads/restart and completed replays pass. Main ac410399 shared3/3,backend608/536pass/72skip/0fail,official PostgreSQL64/64 and workspace types pass;the matrix includes fixed-writing12/12. Post-review evidence and cleanup disposition are recorded in verification. Six terminal HF reservations total$0.110192; no new HF/LLM effect in accepted closure/delivery. See verification and T-156 fixed-writing evidence; ownership remains separate.
