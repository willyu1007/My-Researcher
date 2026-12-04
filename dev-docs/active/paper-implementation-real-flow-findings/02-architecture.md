# Architecture

## Context and current state

Real end-to-end execution of Paper 1 (CP-1 through CP-4 on `pw_27b0a6ccbec7410e` / `P513`, baseline commit `c31b13c3`) exercised the full `PaperWorkspace` -> `ExperimentPreparation` -> `EF v2 (local_process)` -> `ScientificValidationReportV2` -> `ResultInterpretationPacket` -> `ClaimCandidate` -> `ImplementationDossier` -> `WritingEntryPacket` pipeline and exposed 10 concrete structural gaps (`PI-GAP-01` through `PI-GAP-10`, detailed in `findings.md`):

1. **Gate vs. Projection Drift (`PI-GAP-01`, `PI-GAP-02`)**:
   - `apps/backend/src/services/paper-workspace-projection-service.ts` marks `pi_negative_result_review` (`human_gate: true`) complete only when an active `HumanConfirmationRecord` (`motive_evolution_decision` or `strong_claim_acceptance`) exists, and marks `pi_claim_trace_pack` complete only when both `claimTracePackets.length > 0` and `citationCandidates.length > 0`.
   - However, downstream admission endpoints (`ClaimCandidate`, `ImplementationDossier` with `ready_for_writing`, `WritingEntryPacket`) do not fail closed when those two prerequisites are missing, allowing a workspace to project `paper_implementation` as `done` (`已收口`) with `active_gate: none` while both leaves remain `todo`.
2. **Zero-USD Local Authorization Projection Bug (`PI-GAP-03`)**:
   - `apps/backend/src/services/paper-workspace-experiment-projection.ts` flags `local_process` authorizations configured with `spend_ceiling_micro_usd = 0` as `SPEND_CEILING_PERMANENTLY_EXHAUSTED` / `single_invalid_replace`, even though zero USD is the normal permanent ceiling for local execution.
3. **Asset Reuse Conflict Masking (`PI-GAP-07`)**:
   - `apps/backend/src/services/experiment-preparation-materializer.ts` (`ensureAsset`) catches `ASSET_IDENTITY_CONFLICT` when a reused `policy_key`/`dataset_key` has slightly different draft metadata, then falls back to `findAssetIdentity` returning `null` and raises an opaque `PREPARATION_ASSET_MISSING` without naming the colliding key or version.
4. **Real-Provider N7 Orchestration & Qualification Propagation (`PI-GAP-08`, `PI-GAP-09`)**:
   - Launching a real-provider run requires a manual 4-step `native-queue-review-preview` -> `n7_deferred_mapping@v1` -> preview -> `work_order_admission` confirmation dance; calling simulation endpoints (`/execution-attempts/:id`, `/reconcile`) on real-provider runs emits generic `422 EXECUTION_SCOPE_DRIFT` / `400 PROVIDER_PAYLOAD_INVALID` errors instead of directing callers to live worker/projection status.
   - Even after binding `work_order_admission` (`n7_deferred_review`) and `motive_evolution_decision`, `n7_confirmation_qualification` remains `"not_established"` in `ResultInterpretationPacket` and `writing_entry_delivery.csv`.
5. **Iteration Lineage & Missing Audit Checkpoints (`PI-GAP-04`, `PI-GAP-05`, `PI-GAP-06`, `PI-GAP-10`)**:
   - `ValidationCycle` lacks `supersedes_cycle_id` and non-destructive exploratory branch retirement (`PaperImplementationScientificHandoffReader` requires every active branch in a cycle to hold a passing `ScientificValidationReportV2`).
   - Three high-leverage human-audited checkpoints that caught major defects in Paper 1 currently have no native persisted authority: Pre-Run Data/Vocabulary Audit (CP-1, caught 34 cross-specialty acronym false positives), Theory/Proof Cold-Read Audit (CP-2, caught 7 blocking mathematical defects), and Writing Manuscript/Numeric/Blind-Review Audit (CP-4, caught 7 blocking submission defects across the 6 currently `local_unmanaged` Writing leaves).

## Settled design and boundaries

- **Single authority rule**: Backend domain services (`apps/backend/src/services/`), shared TypeScript contracts (`packages/shared/src/research-lifecycle/`), and Prisma schema (`prisma/schema.prisma`) remain the sole truth sources; workspace projections must derive deterministically from those owners without inventing a second authority.
- **Historical immutability**: Sealed artifacts from prior runs (`P507`, `P513` v0 and v2 cycles, existing `WritingEntryPacket` hashes) must remain readable and untouched; new fail-closed enforcement applies to fresh admissions/promotions.
- **No `any` & strict contract pairing**: Shared JSON schemas, TypeScript types, backend validators, and OpenAPI/route contracts evolve together in lockstep.

## Interfaces and contracts

Unsettled design items to confirm before Phase 1–3 implementation begins:
1. **Phase 1 exact gate trigger condition (`PI-GAP-01`)**: Confirm whether `pi_negative_result_review` hard-blocks `ready_for_writing` on any `ResultInterpretationPacket` with `passed_with_risk`, any `indeterminate`/`negative` comparison fact, or both.
2. **Phase 2 N7 qualification boundary (`PI-GAP-09`)**: Audit `T-157` Phase 8/14 invariants to determine whether real-provider `work_order_admission` qualification updates `n7_confirmation_qualification` directly or surfaces via a distinct real-provider admission qualification field without regressing `T-157` Option A.
3. **Phase 3 audit checkpoint contract (`PI-GAP-04`, `PI-GAP-06`, `PI-GAP-10`)**: Decide between one unified typed `AuditCheckpointRecord` (discriminated by `audit_kind: 'data_vocab' | 'theory_proof' | 'manuscript_cold_read'`, carrying artifact SHA-256 manifests, structured findings/verdict, and optional `HumanConfirmationRecord` ref) versus separate per-stage tables.
4. **ValidationCycle lineage (`PI-GAP-05`)**: Confirm minimal additive persistence (`supersedes_cycle_id` + branch `lifecycle_status: 'retired' | 'archived'`) compatible with `PaperImplementationScientificHandoffReader`.
