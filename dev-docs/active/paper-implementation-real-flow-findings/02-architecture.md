# Architecture

## Context and current state

Real end-to-end execution of Paper 1 (CP-1 through CP-4 on `pw_27b0a6ccbec7410e` / `P513`, baseline commit `c31b13c3`), post-run database inspection of `my_researcher_dev`, and a full-system `gpt-6.2-astra` (`xhigh`) architectural review established the exact code-level root causes behind `PI-GAP-01` through `PI-GAP-11`:

1. **Risky-Result Dossier Gate, Fresh Export & Cycle-Scoped Projection (`PI-GAP-01`)**:
   - `apps/backend/src/services/paper-implementation-result-claim-dossier-service.ts:442–465` already loads exact closed packet views (`resultPacketViews`), where closure dispositions (`negative` / `inconclusive`) are the typed outcomes of contradictory or indeterminate primary comparisons (`paper-implementation-validation-cycle-closure-v2-service.ts:500–521`). Currently, `assertDossierGate` does not require a `dossier_export` `HumanConfirmationRecord` for `passed_with_risk` packets or `negative`/`inconclusive` closures.
   - `createWritingEntryPacket` (`L535–563`) returns early on exact scientific command replay, but on a command miss checks only stored ready status and gate ID—allowing a fresh writing packet to be exported from an old unreviewed risky dossier.
   - `apps/backend/src/services/paper-workspace-projection-service.ts:1568–1578,1588–1624` uses project-wide existence checks across cycles, `:1801–1808` lets `piPhaseDone` override incomplete leaves, and `paper-workspace-contracts.ts:307–318` defines no typed PI review `active_gate`.
2. **Claim Trace Pack Projection Misalignment (`PI-GAP-02`)**:
   - `paper-implementation-trace-kernel-service.ts:53–79,809–819` intentionally permits empirical-only claims without `CitationCandidate` records (asserted by `paper-implementation-trace-kernel-service.unit.test.ts:332–363` and `paper-implementation-result-claim-dossier-service.unit.test.ts:676–736`), while `paper-workspace-projection-service.ts:1577–1579` requires project-wide `citationCandidates.length > 0`.
3. **Zero-USD Local Authorization Projection (`PI-GAP-03`)**:
   - EF v2 admission (`experiment-foundation-execution-authorization-v2-admission.ts:47–62`) already treats local unit cost as zero and rejects only when `committed + requested > ceiling`.
   - `apps/backend/src/services/paper-workspace-experiment-projection.ts` fails in **two** places for `local_process` with `spend_ceiling_micro_usd = 0`: `L574` (`settledMicroUsd >= auth.spend_ceiling_micro_usd` → `SPEND_CEILING_PERMANENTLY_EXHAUSTED` / `single_invalid_replace`) and `L609` (`sole.remaining_micro_usd <= 0` → `single_wait_in_flight` even when spare concurrency exists).
4. **Permanent Asset Family-Key Conflicts (`PI-GAP-07`)**:
   - `experiment-preparation-materializer.ts:89–97` catches `ASSET_IDENTITY_CONFLICT`, looks up only the requested `logical_id`, gets `null`, and throws `PREPARATION_ASSET_MISSING`.
   - Even rethrowing `ASSET_IDENTITY_CONFLICT` loses details because `experiment-preparation-service.ts:118–122` strips blockers to `{ code, retryable }`, the response schema rejects extra fields, and `experiment-preparation.repository.ts:25–28` / `prisma-experiment-preparation-repository.ts:262–267` treats it as retryable. The adjacent D-19 importer (`experiment-foundation-d19-fixture-import-service.ts:249–255,327–332`) has the same masked-conflict pattern.
5. **Built-In Runtime Debate/Audit Slots vs. v2 Continuity Spine (`PI-GAP-11`)**:
   - `ExperimentScientificFinalizationService.finalize` (`L30–60`) is strictly deterministic (generating/reusing results/reports and recovering a closed packet); explicit runtime commands call `runInterpretationScenarios` (`paper-implementation-controller.ts:1823–1835`). Per `T-156` (`00-roadmap.md:121–128`), model dispatch must NEVER enter `finalize`, drain loops, projection, or replay.
   - `paper-implementation-domain-gate-assembly.ts:545–548` deliberately emits `closed_validation_cycle_snapshot_refs: []`, preventing the existing `dossier_readiness_prep.readiness_audit` slot from materializing a post-closure ready dossier (`result-claim-dossier-service.ts:1298–1313`).
   - `paper-implementation-runtime-admission-service.ts:142–149,201–214` can admit role or blocked artifacts, whereas `paper-implementation-runtime-domain-gate-service.ts:208–237` requires an admitted **final** and **passed** artifact. `paper-workspace-projection-service.ts` never queries `PaperImplementationRuntimeAdmissionRecord` or `paper-implementation-slot-parameter-manifest.ts`.
6. **Real-Provider N7 Queue vs. Scientific Qualification & Branch Retirement (`PI-GAP-05`, `PI-GAP-08`, `PI-GAP-09`)**:
   - `n7_confirmation_qualification: 'not_established'` (`closure-v2-service.ts:380–385`, `result-packet-v2-materializer.ts:208–211`) is **intentional** under `T-157` Option A (`00-roadmap.md:107–110`). Launch-approval proof already exists separately as `n7_queue_obligation_receipt` (`n7-queue-receipt-snapshot.ts:72–86`).
   - Two-stage real-provider intake (`experiment-foundation-real-provider-intake-v2-service.ts:181–187,277–297,348–369`) intentionally separates ref discovery from evidence validation; wrong-endpoint guidance belongs specifically on the known real-attempt rejection (`experiment-foundation-execution-v2-service.ts:451–465`), not generic `PROVIDER_PAYLOAD_INVALID` (`L371–380`).
   - Branch retirement cannot live only in `PaperImplementationScientificHandoffReader`: `paper-implementation-cycle-readiness-v2-service.ts:190–193,284–294` hashes admitted branches and active real attempts into the closure watermark, `scientific-closure-context-service.ts:103–109` requires one primary fact, and `writing-delivery-service.ts:55–58` requires one frozen branch.
7. **Unified Research Audit Checkpoints (`PI-GAP-04`, `PI-GAP-06`, `PI-GAP-10`)**:
   - `paper-workspace-contracts.ts:776–801` defines 6 distinct `local_unmanaged` Writing leaves forced to `todo` by `paper-workspace-projection-service.ts:1734–1749`.

## Settled design and boundaries

### Phase 1 settled design (zero Prisma migrations)
- **Single-authority risky-result gate (`PI-GAP-01`)**:
  - Gate once on fresh `ready_for_writing` `ImplementationDossier` admission (`result-claim-dossier-service.ts:442–465`) using already-loaded closed packet views: require an active, unconsumed `dossier_export` `HumanConfirmationRecord` targeting the dossier with `reviewed_sources` covering all risky packet/closure hashes, and pin its ref into the hashed dossier readiness JSON.
  - Keep `WritingEntryPacket` GET and exact scientific command replay unchanged; on a fresh export (command miss) from a historical risky dossier, require the frozen readiness confirmation proof or a newly reviewed dossier without double-consuming confirmations or mutating historical hashes.
  - Scope `paper-workspace-projection-service.ts` (`pi_negative_result_review`, ready-dossier rollup, typed PI review `active_gate`) to the active cycle's closure/packet/dossier lineage; prevent `piPhaseDone` from overriding incomplete cycle leaves while preserving ambiguous-command precedence.
- **Claim trace pack projection (`PI-GAP-02`)**:
  - Keep `TraceGate` and ready-dossier contracts intact (valid empirical-only claims need no dummy `CitationCandidate`s).
  - Derive `pi_claim_trace_pack` in `paper-workspace-projection-service.ts` from the selected claims' exact `ClaimTracePacket`s (`result-claim-dossier-service.ts:1048–1064`) and display linked `CitationCandidate`s when referenced.
- **Zero-USD local authorization projection (`PI-GAP-03`)**:
  - Apply zero-unit-cost local semantics in **both** `paper-workspace-experiment-projection.ts:574` and `:609`, preserving strict paid-spend exhaustion checks for `hf_jobs`.
- **Typed non-retryable asset family-key conflict (`PI-GAP-07`)**:
  - Distinguish same-ID races/exact-content reuse from permanent family-key collisions through repository interfaces (`AGENTS.md`), carry structured `{ asset_type, family_key, existing_logical_id, existing_revision_or_draft }` through `ExperimentPreparationService` as a non-retryable blocker, and align the D-19 importer diagnostic.
- **Read-only runtime-slot review coverage (`PI-GAP-11`, Phase 1 slice)**:
  - Derive read-only review coverage from `paper-implementation-slot-parameter-manifest.ts` alongside (not inside) the 17 domain leaves, checking admitted **final** + **passed** artifacts against exact target/source hashes, distinguishing `not_run`, `blocked_or_rejected`, `passed`, explicit Human/low-risk disposition, and fixture vs. provider execution.

### Provisional Phase 2–3 boundaries (settled at their respective planning nodes)
- **Phase 2**: Server-resolved post-closure refs in `paper-implementation-domain-gate-assembly.ts` + P1 admission enforcement at claim/dossier write endpoints (with bound Human override and server-determined low-risk fast path, zero model calls on finalizer/projection/replay); read-only handoff advertises next review command; safe `preview -> confirm -> launch` preserving `mapping_required`; separate `n7_queue_obligation_receipt` surfacing while keeping `n7_confirmation_qualification: "not_established"`; separate `supersedes_cycle_id` and watermark-fenced branch retirement verified through writing delivery.
- **Phase 3**: One immutable discriminated `AuditCheckpointRecord` (`data_vocab` bound to accepted preparation/material hashes, optional `theory_proof` bound to proof digest, `manuscript_cold_read` bound to manuscript digest + fixed writing delivery) paired with existing project-scoped `HumanConfirmationRecord` (`prisma/schema.prisma:7791–7803`) as decision authority, promoting only the specific Writing leaves whose evidence holds.

## Interfaces and contracts

Confirmed Phase 1 policy contracts (decided 2026-12-05):
1. `PI-GAP-01` risky-result trigger uses Option A (`interpretation_gate_status === 'passed_with_risk'` or closure disposition `negative`/`inconclusive` on any included closed packet view), consuming an active, unconsumed `dossier_export` `HumanConfirmationRecord` bound to the risky packet/closure hashes.
2. `PI-GAP-09` preserves `T-157` Option A's `n7_confirmation_qualification: "not_established"` and surfaces `n7_queue_obligation_receipt` separately (Phase 2).
3. `PI-GAP-11` delivers read-only runtime-slot review coverage alongside the 17 domain leaves in Phase 1 and consequential P1 admission enforcement in Phase 2 (zero model calls on finalization/projection/replay).
