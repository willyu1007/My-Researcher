# Verification

## Evidence

| Claim / reference | Check / procedure | Latest result | Baseline / source | Evidence / limitation |
|---|---|---|---|---|
| Reproducible evidence of `PI-GAP-01`..`PI-GAP-10` | Live end-to-end execution of Paper 1 (CP-1 -> CP-4) against `pw_27b0a6ccbec7410e` (`P513`) using `paper1-clef-tar-order-preservation@v1` and `@v2` on `my_researcher_dev` | observed | Commit `c31b13c3` (`main`), local macOS runtime, `local_process_runner@v1`, `P513` v0 & v2 runs | Detailed catalog in `findings.md`; reproduces all 10 gaps directly from real HTTP responses, projections, and exported `WritingEntryPacket` artifacts. No product fixes landed yet. |
| Governance lint clean before opening | `node .ai/scripts/ctl-project-governance.mjs lint` | passed | Working tree at `c31b13c3` prior to task opening | Clean repository governance baseline. |

## Outstanding verification

- **V-pirf-gate-truth**: Prove fail-closed enforcement and projection alignment for `pi_negative_result_review` (`PI-GAP-01`) and `pi_claim_trace_pack` (`PI-GAP-02`), including `active_gate` surfacing and non-breaking reads of legacy sealed dossiers. Condition: Phase 1 implementation complete. Owner: this task.
- **V-pirf-budget-asset-contracts**: Prove `local_process` with `spend_ceiling_micro_usd = 0` projects as healthy zero-spend quota (`PI-GAP-03`) and `ExperimentPreparationMaterializer` surfaces exact `ASSET_IDENTITY_CONFLICT` diagnostics (`PI-GAP-07`) via shared/backend unit and HTTP tests. Condition: Phase 1 implementation complete. Owner: this task.
- **V-pirf-n7-real-provider**: Prove streamlined real-provider `preview -> confirm -> launch` flow, actionable simulation-endpoint errors (`PI-GAP-08`), truthful N7 qualification propagation compatible with `T-157` Option A (`PI-GAP-09`), and `ValidationCycle` `supersedes_cycle_id` / branch retirement (`PI-GAP-05`). Condition: Phase 2 implementation complete and `T-157` invariant audit done. Owner: this task.
- **V-pirf-audit-checkpoints**: Prove durable persistence, SHA-256 artifact binding, opt-in theory-track gating, and `PaperWorkspace` projection rollup (closing all 6 `local_unmanaged` Writing leaves) for CP-1 Data/Vocab, CP-2 Theory/Proof, and CP-4 Manuscript audits (`PI-GAP-04`, `PI-GAP-06`, `PI-GAP-10`), plus `pnpm db:context:check` if Prisma schema changes. Condition: Phase 3 implementation complete. Owner: this task.
- **V-pirf-regression**: Prove workspace `pnpm typecheck`, affected and full backend/shared test suites, isolated end-to-end replay preserving `P507`/`P513` readability, and independent read-only code review pass with zero unresolved material findings. Condition: Phases 1–3 complete. Owner: this task.

## Deployment changes

- None (opening checkpoint only; any Prisma migration introduced in Phases 2–3 will be registered here before implementation).
