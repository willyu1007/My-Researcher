# Status

## Goal
Make the Paper Implementation (`paper_implementation`) and Writing handoff stages trustworthy, fail-closed, and fully traceable in real research execution by closing the gate-bypass, projection-drift, real-provider/asset ergonomics, and missing audit-checkpoint gaps exposed during the Paper 1 (CP-1 through CP-4) end-to-end run, while preserving strict-human authority and historical immutability.

## Progress
- State: planned
- Current phase: Opening approved (`F-001` mapped); entering Phase 1 detailed planning with `gpt-6.2-astra` alignment
- Next step: Inspect Phase 1 backend owners and `PI-GAP-11` (agent debate/runtime-slot triggering), align the Phase 1 plan with `gpt-6.2-astra`, and present the Phase 1 planning checkpoint for user authorization.
- Blocker: none

## Done when
- [ ] PIRF-01: Negative/indeterminate results or `passed_with_risk` interpretation packets cannot bypass `pi_negative_result_review`; the projection exposes an explicit blocking `active_gate`, and `ImplementationDossier` (`ready_for_writing`) / `WritingEntryPacket` admission fails closed until a bound `HumanConfirmationRecord` closes that gate (`PI-GAP-01`).
- [ ] PIRF-02: `pi_claim_trace_pack` projection rules, `TraceGate`, and `ImplementationDossier` readiness agree on `CitationCandidate` requirements so a workspace cannot emit an authoritative `WritingEntryPacket` while leaving `pi_claim_trace_pack` incomplete (`PI-GAP-02`).
- [ ] PIRF-03: Zero-USD controlled local execution (`local_process` with `spend_ceiling_micro_usd = 0`) is projected as a valid zero-spend quota rather than `SPEND_CEILING_PERMANENTLY_EXHAUSTED` / `single_invalid_replace` (`PI-GAP-03`).
- [ ] PIRF-04: Asset reuse conflicts in `ExperimentPreparationMaterializer` return a typed conflict error identifying the colliding `asset_kind`, `asset_key`, and existing version instead of misreporting `PREPARATION_ASSET_MISSING`, and support explicit reuse/version-bump semantics (`PI-GAP-07`).
- [ ] PIRF-05: Real-provider execution (`real-provider-executions`) provides a clean `preview -> confirm -> launch` workflow without multi-pass manual payload stitching, misdirected simulation-endpoint calls return actionable guidance, and bound N7 `work_order_admission` confirmations propagate accurately into `n7_confirmation_qualification` on `ResultInterpretationPacket` and `WritingEntryDelivery` (`PI-GAP-08`, `PI-GAP-09`).
- [ ] PIRF-06: `ValidationCycle` supports explicit iteration lineage (`supersedes_cycle_id`) and non-destructive archival/retirement of superseded exploratory branches without breaking historical replay or single-branch closure invariants (`PI-GAP-05`).
- [ ] PIRF-07: Within the confirmed checkpoint scope, Paper Implementation and Writing expose durable, hash-anchored audit records and gates covering pre-run Data/Vocabulary Audit (CP-1), optional Theory/Proof Cold-Read Audit (CP-2 for theory-bearing papers), and Writing Manuscript/Numeric/Blind-Review Audit (CP-4, closing the 6 currently `local_unmanaged` Writing leaves) (`PI-GAP-04`, `PI-GAP-06`, `PI-GAP-10`).
- [ ] PIRF-08: Backend/shared typecheck, targeted red/green regression tests for each repaired boundary, real-flow replay checks preserving historical `P507`/`P513` artifacts, and independent code review pass cleanly without breaking existing contracts.
