# Roadmap

## Scope and constraints

### In scope
- Reproduce, classify, repair, and verify the 11 concrete Paper Implementation & Writing module defects and checkpoint gaps (`PI-GAP-01` through `PI-GAP-11`, cataloged in `findings.md`) surfaced during Paper 1 (CP-1 through CP-4 on `pw_27b0a6ccbec7410e` / `P513`) and its post-run database audit.
- Close fail-open gate and projection contradictions in backend domain services (`pi_negative_result_review`, cycle-scoped projection rollup, `pi_claim_trace_pack` projection alignment, both zero-USD `local_process` projection predicates, and non-retryable typed asset-family conflict reporting).
- Expose truthful read-only runtime-slot debate/audit coverage alongside the 17 domain milestones (Phase 1), then repair post-closure P1 dossier audit assembly and enforce bounded P1 debate/audit admission on consequential claim/dossier writes without placing model calls on `ExperimentScientificFinalizationService` or replay paths (Phase 2).
- Streamline real-provider (`local_process` / `hf_jobs`) launch preview while keeping `mapping_required` safe, enrich known real-attempt rejections on simulation endpoints, preserve `T-157` Option A's `n7_confirmation_qualification: "not_established"` while exposing `n7_queue_obligation_receipt` separately, and add `ValidationCycle` `supersedes_cycle_id` plus watermark-fenced branch retirement (Phase 2).
- Deliver one unified discriminated `AuditCheckpointRecord` (CP-1 Data/Vocab, optional CP-2 Theory/Proof, CP-4 Writing) with per-leaf evidence promotion and strict-human sign-off (Phase 3).

### Out of scope
- Re-running or altering Paper 1's scientific artifacts, v0 (`evidence/`) or v2 (`evidence-v2/`) sealed numbers, or historical workspaces (`P507`, `P513`).
- Desktop Electron UI redesign or new visual design-system primitives (UI panel integration belongs to a follow-up UI task after backend/API contracts settle).
- Replacing Experiment Foundation v2 architecture, adding new cloud compute providers, modifying topic-selection admission rules (`T-148`/`T-150`/`T-157`), or converting `T-157` Option A's `n7_confirmation_qualification: "not_established"` into positive independent confirmation.
- Dispatching LLM/agent debate calls inside `ExperimentScientificFinalizationService.finalize`, periodic drain loops, projection reads, or exact historical replays.

### Constraints and dependencies
- Canonical backend domain services, typed shared contracts (`packages/shared`), repository interfaces (never raw Prisma error-text parsing), and Prisma schema (`prisma/schema.prisma`) remain sole authorities.
- Every human-gated checkpoint remains strict-human authority; machine verdicts, runtime debates, and cold-read audits provide structured evidence only.
- Existing sealed historical records (`P507`, `P513` v0/v2 cycles, existing `WritingEntryPacket` hashes) must remain readable and exact-replay compatible without retroactive hash mutation.
- Any Prisma schema change requires disposable-shadow-DB migration verification and `pnpm db:context:check` alignment with `docs/context/db/schema.json`.
- Per researcher directive (2026-12-04), every milestone/phase planning and completion node undergoes `gpt-6.2-astra` (`xhigh`) architectural alignment review before committing or advancing.

## Decision alignment

| Decision question | Options / tradeoffs | Current direction | Status | Owner / required confirmation | Closure evidence | Consequences |
|---|---|---|---|---|---|---|
| Which Feature owns this task? | Map to existing `F-001 Research Lifecycle Governance Core` vs. `F-000` vs. new Feature. | Map to `F-001 Research Lifecycle Governance Core` under `M-001 LLM Research Lifecycle v1`. | decided | User | User confirmation on 2026-12-04; mapped and committed at `9227e139` | All lifecycle governance hardening stays under one coherent Feature. |
| Should implementation stay strictly backend/API first, deferring desktop UI panels? | Backend/API first matches `T-156`/`T-157` and avoids premature HTML-mock UI churn. | Backend/shared/API contracts and projections first; desktop UI deferred to follow-up. | decided | User | User confirmation on 2026-12-04 (`9227e139`) | Clean backend-only delivery boundary without UI prerequisites. |
| Unified `AuditCheckpointRecord` vs. three separate checkpoint tables for CP-1/CP-2/CP-4? | One discriminated record with per-kind check arrays minimizes schema surface while preserving strict per-leaf evidence. | One unified discriminated `AuditCheckpointRecord` paired with existing project-scoped `HumanConfirmationRecord` as decision authority; only leaves with matching verified evidence promote. | decided | User + `gpt-6.2-astra` | User confirmed unified model on 2026-12-04; `gpt-6.2-astra` confirmed per-leaf evidence design on 2026-12-04 | Prevents bulk-greening all 6 Writing leaves from a partial audit and avoids a second confirmation authority. |
| Require `gpt-6.2-astra` (`xhigh`) discussion alignment at every node? | Whole-system cross-model check catches `T-156`/`T-157` boundary traps early. | Every planning/architecture and closeout node undergoes `gpt-6.2-astra` alignment review before committing or advancing. | decided | User | User explicit instruction on 2026-12-04 | First full-system `gpt-6.2-astra` alignment completed on 2026-12-04 (14 findings reconciled). |
| How to handle `n7_confirmation_qualification: "not_established"` (`PI-GAP-09`) vs. `T-157` Option A? | Flipping it breaks `T-157` Phase 8/14 invariants (`closure-v2-service.ts:384`, `materializer-v2.ts:208–211`); keeping it opaque leaves launch approval invisible. | Preserve `n7_confirmation_qualification: "not_established"` unchanged through closure/packet/CSV; expose existing run/manifest-bound `n7_queue_obligation_receipt` separately as launch-approval proof. | decided | User (`gpt-6.2-astra` verified) | User approved planning checkpoint on 2026-12-05 | Respects `T-157` Option A 100% while surfacing real-provider queue approval transparently. |
| Exact risky-result trigger for `pi_negative_result_review` (`PI-GAP-01`)? | Option A: gate whenever any included packet has `interpretation_gate_status === 'passed_with_risk'` OR its closure disposition is `negative`/`inconclusive` (primary comparison); Option B: also gate on any secondary `indeterminate`/`contradicts` comparison fact in the pinned `ScientificValidationReportV2`. | Option A: gate once on fresh `ready_for_writing` dossier whenever any included packet has `interpretation_gate_status === 'passed_with_risk'` or its closure disposition is `negative`/`inconclusive`, consuming an active, unconsumed `dossier_export` Human confirmation bound to the risky packet/closure hashes. | decided | User (`gpt-6.2-astra` verified) | User approved planning checkpoint on 2026-12-05 | Keeps gate purely typed (never parsing packet prose) and binds review proof directly into the hashed readiness JSON. |
| Enforcement boundary for built-in PI debate/audit slots (`PI-GAP-11`)? | Option A: Phase 1 read-only slot coverage alongside 17 leaves + Phase 2 enforcement on consequential P1 writes (`claim_boundary_review.boundary_debate` for strong/expanded claims, `dossier_readiness_prep.readiness_audit` with server-resolved post-closure refs for consequential ready dossiers, bound Human override, low-risk fast path; zero model calls in finalizer/replay). Option B: read-only coverage only. | Option A: Phase 1 read-only slot coverage alongside the 17 domain leaves; Phase 2 enforcement at consequential P1 claim/dossier writes (zero model calls on finalizer/projection/replay). | decided | User (`gpt-6.2-astra` verified) | User approved planning checkpoint on 2026-12-05 | Closes silent bypass of built-in multi-agent review without breaking `T-156` finalization or deterministic fixtures. |

### Assumptions

| Assumption | Risk if wrong | Validation |
|---|---|---|
| Phase 1 (`PI-GAP-01`, `PI-GAP-02`, `PI-GAP-03`, `PI-GAP-07`, and `PI-GAP-11` read-only coverage) requires zero Prisma schema migrations, persisting pinned confirmation refs inside existing hashed dossier readiness JSON. | A required query index or audit link might need a new DB column. | Confirmed by `gpt-6.2-astra` inspection of `paper-implementation-result-claim-dossier-service.ts`, `paper-workspace-projection-service.ts`, and `paper-workspace-experiment-projection.ts`; re-verify during Phase 1 implementation. |
| Existing negative-dossier unit test (`paper-implementation-result-claim-dossier-service.unit.test.ts:788–808`) and `T-156` integration test (`experiment-preparation-relational.integration.test.ts:1037–1047`) must be updated in lockstep to test both denial-without-confirmation and approval-with-confirmation. | Updating tests carelessly could mask an accidental relaxation of existing fact-ref accounting. | Preserve existing missing-fact assertions verbatim while adding explicit denial and confirmation-bound success assertions. |

## Task relationships

| Task | Relationship from this task | Owned boundary / exchanged contract | Coordination condition |
|---|---|---|---|
| T-155 | derived-from | `T-155` owns Paper 1's scientific research artifacts and `P513` evidence; this task consumes the 11 operational/governance lessons (`PI-GAP-01`..`PI-GAP-11`) without mutating Paper 1's scientific data. | Keep `P513` and `P507` historical v0/v2 records readable and exact-replay compatible. |
| T-156 | follow-up | `T-156` owns the `ExperimentPreparation -> EF v2 -> ScientificFinalization -> WritingEntryPacket` continuity spine and forbids LLM dispatch inside periodic finalization/replay. | Preserve `T-156` finalizer purity (no model calls on `finalize`/`drain`/replay); update `experiment-preparation-relational.integration.test.ts` cleanly for `PI-GAP-01` risky-dossier confirmation. |
| T-157 | sibling | `T-157` owns topic-selection staged admission and its accepted Option A `n7_confirmation_qualification: "not_established"` invariant for PI scientific delivery. | Preserve `not_established` strictly; expose `n7_queue_obligation_receipt` separately without mutating Option A semantics. |

## Implementation plan

### Phase 1 — Fail-closed dossier gate, cycle-scoped projection truth, zero-USD & asset-conflict fixes, and read-only runtime-review coverage (`PI-GAP-01`, `PI-GAP-02`, `PI-GAP-03`, `PI-GAP-07`, `PI-GAP-11` visibility)
- Status: **Closed** on 2026-12-05 (`94e74320`, `d5c06cf2`, `f81f1d48`, `dd3739eb`, `0efff30f`); `V-pirf-gate-truth`, `V-pirf-budget-asset-contracts`, and `V-pirf-slot-visibility` passed with zero unresolved P1 findings after three `gpt-6.2-astra` (`xhigh`) review passes.
- Outcome: Risky results (`passed_with_risk` packet or `negative`/`inconclusive` closure disposition) cannot enter `ready_for_writing` or mint a fresh `WritingEntryPacket` without a bound `dossier_export` `HumanConfirmationRecord`; workspace projections scope gates and leaf rollups to the active cycle, align `pi_claim_trace_pack` with exact claim trace packets without dummy citations, project zero-USD `local_process` authorizations accurately across idle and in-flight states, surface permanent asset family-key conflicts as typed non-retryable blockers, and display truthful read-only runtime-slot review coverage alongside the 17 domain milestones.
- Approach: Pure backend/shared service, repository-interface, and contract edits with zero Prisma schema migrations; preserve GET and exact scientific command replay for historical dossiers (`P507`, `P513`).
- Planned changes:
  1. **`PI-GAP-01` (Dossier & fresh WritingEntryPacket gate + cycle-scoped projection)**:
     - In `paper-implementation-result-claim-dossier-service.ts` (`createImplementationDossier` / `assertDossierGate`), inspect the already-loaded closed packet views (`L442–465`); when any included packet has `interpretation_gate_status === 'passed_with_risk'` or its closure disposition is `negative`/`inconclusive` (plus optional pinned secondary comparison check if selected), require and consume one active, unconsumed `dossier_export` `HumanConfirmationRecord` targeting the dossier whose `reviewed_sources` cover the risky packet/closure hashes, pinning its ref in the hashed readiness JSON.
     - In `createWritingEntryPacket` (`L535–563`), keep GET and exact command replay unchanged; on a fresh export (command miss) from an older ready dossier containing risky sources, require the frozen readiness confirmation proof (or a newly reviewed dossier) without consuming a confirmation twice or mutating historical hashes.
     - In `paper-workspace-projection-service.ts` (`L1568–1624`, `L1801–1808`) and `paper-workspace-contracts.ts` (`L307–318`), scope `pi_negative_result_review`, ready-dossier rollup, and a new typed PI review `active_gate` to the selected cycle's closure/packet/dossier lineage; stop `piPhaseDone` from overriding incomplete cycle leaves while preserving ambiguous-command precedence.
  2. **`PI-GAP-02` (`pi_claim_trace_pack` projection alignment)**:
     - In `paper-workspace-projection-service.ts`, derive `pi_claim_trace_pack` from the selected cycle/dossier claims' exact `ClaimTracePacket`s (matching `result-claim-dossier-service.ts:1048–1064`), resolving/displaying linked `CitationCandidate`s when referenced without requiring padding citations on valid empirical-only claims.
  3. **`PI-GAP-03` (Zero-USD `local_process` authorization projection)**:
     - In `paper-workspace-experiment-projection.ts`, apply the zero-unit-cost local distinction (matching `experiment-foundation-execution-authorization-v2-admission.ts:47–62`) to **both** `L574` (`settledMicroUsd >= spend_ceiling_micro_usd`) and `L609` (`remaining_micro_usd <= 0`) while keeping paid `hf_jobs` exhaustion checks strict.
  4. **`PI-GAP-07` (Non-retryable typed asset family-key conflict)**:
     - In `experiment-preparation-materializer.ts` (`L89–97`), `experiment-preparation-service.ts` (`L118–122`), `experiment-preparation.repository.ts` / `prisma-experiment-preparation-repository.ts`, and shared preparation contracts, distinguish same-ID races/exact-content reuse from permanent family-key collisions; look up existing identity metadata via the repository interface (never parsing Prisma error text), return a typed non-retryable blocker with `asset_type`, family key, existing `logical_id`, and draft/current revision, and align the adjacent D-19 importer diagnostic (`experiment-foundation-d19-fixture-import-service.ts:249–255,327–332`).
  5. **`PI-GAP-11` Phase 1 visibility (Read-only runtime-slot coverage)**:
     - Using the existing `paper-implementation-slot-parameter-manifest.ts` (no second registry), expose read-only review coverage alongside (not inside) the 17 domain leaves in `paper-workspace-projection-service.ts`, distinguishing `not_run`, `blocked_or_rejected`, `passed_for_exact_target_hash` (requiring admitted **final** and **passed** artifact per `runtime-domain-gate-service.ts:208–237`), explicit Human/low-risk disposition, and fixture vs. provider execution—with zero model calls on projection.
- Affected boundaries / entry points: `packages/shared/src/research-lifecycle/` (workspace & preparation contracts), `paper-implementation-result-claim-dossier-service.ts`, `paper-workspace-projection-service.ts`, `paper-workspace-experiment-projection.ts`, `experiment-preparation-materializer.ts`, `experiment-preparation-service.ts`, `experiment-preparation.repository.ts`, `prisma-experiment-preparation-repository.ts`, `experiment-foundation-d19-fixture-import-service.ts`.
- Dependencies: User confirmation of this planning checkpoint (including the 3 `proposed` decisions above) and Phase 1 execution authorization.
- Exit criteria: `PIRF-01`, `PIRF-02`, `PIRF-03`, `PIRF-04`, and `PIRF-09` (read-only visibility slice) hold; `V-pirf-gate-truth`, `V-pirf-budget-asset-contracts`, and `V-pirf-slot-visibility` pass; `gpt-6.2-astra` code review passes cleanly.
- Verification: `V-pirf-gate-truth`, `V-pirf-budget-asset-contracts`, `V-pirf-slot-visibility`.
- Recovery: Pure backend/shared contract commits on top of `9227e139`; zero DB migrations; revertible per slice while leaving all historical `P507`/`P513` rows untouched.

### Phase 2 (provisional) — Post-closure P1 debate gate, real-provider launch & receipt truth, and watermark-fenced cycle lineage (`PI-GAP-05`, `PI-GAP-08`, `PI-GAP-09`, `PI-GAP-11` enforcement)
- Outcome: Post-closure P1 readiness audit (`paper-implementation-domain-gate-assembly.ts:545–548`) receives server-resolved closed-cycle refs and gates consequential claim/dossier writes (with bound Human override and low-risk fast path, zero model calls in `ExperimentScientificFinalizationService` or replay); real-provider launch offers a safe `preview -> confirm -> launch` shortcut preserving `mapping_required` and actionable real-attempt error guidance (`execution-v2-service.ts:451–465`); `n7_confirmation_qualification: "not_established"` stays preserved alongside exposed `n7_queue_obligation_receipt`; `ValidationCycle` gains `supersedes_cycle_id` plus watermark-fenced branch retirement (`cycle-readiness-v2-service.ts:190–193,284–294`) verified through actual writing delivery.
- Approach: Replan concrete contract/migration deltas with `gpt-6.2-astra` alignment after Phase 1 closes.
- Affected boundaries / entry points: `paper-implementation-domain-gate-assembly.ts`, `paper-implementation-p1-runtime-review-service.ts`, `paper-implementation-runtime-domain-gate-service.ts`, `paper-implementation-result-claim-dossier-service.ts`, `experiment-foundation-real-provider-intake-v2-service.ts`, `experiment-foundation-execution-v2-service.ts`, `n7-queue-receipt-snapshot.ts`, `paper-implementation-cycle-readiness-v2-service.ts`, `paper-implementation-scientific-closure-context-service.ts`, `paper-implementation-writing-delivery-service.ts`, and minimal Prisma migration for `supersedes_cycle_id`/branch retirement.
- Dependencies: Phase 1 closure and Phase 2 `gpt-6.2-astra` planning alignment.
- Exit criteria: `PIRF-05`, `PIRF-06`, and `PIRF-09` (enforcement slice) hold; `V-pirf-n7-real-provider` and `V-pirf-runtime-debate-gate` pass.
- Verification: `V-pirf-n7-real-provider`, `V-pirf-runtime-debate-gate`.
- Recovery: Additive schema fields and backward-compatible API wrappers; historical closed cycles remain immutable.

### Phase 3 (provisional) — Unified durable research audit checkpoints (`AuditCheckpointRecord` for CP-1, optional CP-2, and CP-4 Writing) (`PI-GAP-04`, `PI-GAP-06`, `PI-GAP-10`)
- Outcome: Persist one immutable discriminated `AuditCheckpointRecord` with per-kind structured check entries (CP-1 bound to accepted preparation/material hashes, optional CP-2 bound to proof artifact digest, CP-4 bound to manuscript digest and fixed writing delivery), using existing project-scoped `HumanConfirmationRecord` as decision authority and promoting only the specific Writing leaves whose evidence holds.
- Approach: Replan concrete Prisma/shared schema, API routes, and projection promotion rules with `gpt-6.2-astra` alignment after Phase 2 closes.
- Affected boundaries / entry points: `prisma/schema.prisma`, `docs/context/db/schema.json`, `packages/shared/src/research-lifecycle/`, `paper-implementation` & `writing` routes/services, `paper-workspace-projection-service.ts`.
- Dependencies: Phase 2 closure and Phase 3 `gpt-6.2-astra` planning alignment.
- Exit criteria: `PIRF-07` holds; `V-pirf-audit-checkpoints` passes.
- Verification: `V-pirf-audit-checkpoints`.
- Recovery: Additive Prisma migration; legacy workspaces (`P507`, `P513`) keep clean backward-compatible defaults.

### Phase 4 (provisional) — Isolated end-to-end replay, regression verification, and task convergence
- Outcome: One isolated end-to-end replay verifies the complete hardened CP-1 -> CP-4 Paper Implementation & Writing flow (including two-cycle rollover, risky-dossier confirmation, P1 review coverage/enforcement, branch retirement, and partial vs. complete Writing audit promotion) without mutating `P507`/`P513`, followed by full workspace checks and final `gpt-6.2-astra` closeout review.
- Dependencies: Phases 1 through 3.
- Exit criteria: `PIRF-08` holds; `V-pirf-regression` passes.
- Verification: `V-pirf-regression`.
- Recovery: Stop at last green phase checkpoint; never commit unverified work.

## Kickoff gate

- Status: ready
- Authorized boundary: through Phase 1
- [x] Decisions: User approved the planning checkpoint and confirmed the three `gpt-6.2-astra`-aligned policy choices (`PI-GAP-09` Option A preservation + separate receipt, `PI-GAP-01` Option A risky-result trigger, `PI-GAP-11` two-phase coverage + enforcement split) on 2026-12-05, authorizing implementation through Phase 1.
- [x] Design: Phase 1 settled interfaces, exact file/line boundaries, and `T-156`/`T-157` invariants are verified against source code and `gpt-6.2-astra` review, and reflected in `02-architecture.md`.
- [x] Route: Four-phase route connects the Goal to the completion contract, with Phase 1 concrete and Phases 2–4 marked provisional.
- [x] Verification: Named Outstanding verification items (including Phase 1 visibility and Phase 2 debate-gate enforcement) are scheduled in `verification.md`.

## Risks and recovery

| Risk | Detection | Mitigation | Recovery / rollback |
|---|---|---|---|
| Grandfathering old ready dossiers lets a fresh `WritingEntryPacket` bypass risky-result review, while rechecking live confirmations breaks exact replay. | Replay or fresh-export test on an old risky dossier fails either invariant. | Separate GET/exact-command replay (unchanged) from fresh export (requires frozen readiness proof or a newly reviewed dossier). | Revert fresh-export check without mutating historical dossier/packet hashes. |
| Fixing only `paper-workspace-experiment-projection.ts:574` leaves zero-USD in-flight local runs misclassified as `single_wait_in_flight`. | In-flight local reservation with spare concurrency projects `single_wait_in_flight`. | Fix both `L574` and `L609` using the zero-unit-cost local rule from `experiment-foundation-execution-authorization-v2-admission.ts:47–62` while keeping paid HF `>=` checks intact. | Revert projection predicate and restore exact test matrix. |
| Putting debate/audit LLM calls into `ExperimentScientificFinalizationService.finalize` or drain loops violates `T-156` and causes unintended spend on replay. | Model calls fire during projection, drain, or replay. | Keep finalizer strictly deterministic; advertise next review command from read-only handoff and trigger debates only on explicit execution. | Remove any implicit dispatch from finalization/drain immediately. |
| Updating `n7_confirmation_qualification` breaks `T-157` Option A tests. | `T-157` Phase 8/14 tests fail. | Preserve `n7_confirmation_qualification: "not_established"` verbatim and surface `n7_queue_obligation_receipt` separately. | Never alter `not_established` literal in closure or packet materializer. |
| Retiring a branch only in `PaperImplementationScientificHandoffReader` leaves readiness watermark or writing delivery inconsistent. | Cycle appears runnable in handoff but fails closure or writing delivery. | Enforce branch retirement at the readiness watermark boundary (`cycle-readiness-v2-service.ts`), fencing active execution and verifying through actual writing delivery. | Keep retired branches immutable in history with explicit reason and revert watermark filter if needed. |

## Phase closeout

- Review: Confirm each `PI-GAP-*` finding's disposition, `gpt-6.2-astra` alignment sign-off, and backward compatibility with `P507`/`P513` and `T-156`/`T-157`.
- Record update: Keep `01-status.md`, `00-roadmap.md`, `02-architecture.md`, `findings.md`, and `verification.md` synchronized at every checkpoint.
- Checkpoint: Commit one verified phase at a time with explicit paths and a single `Task: T-###` trailer.
