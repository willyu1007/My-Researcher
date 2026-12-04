# Roadmap

## Scope and constraints

### In scope
- Reproduce, classify, repair, and verify the 10 concrete Paper Implementation & Writing module defects and checkpoint gaps (`PI-GAP-01` through `PI-GAP-10`, cataloged in `findings.md`) surfaced during real end-to-end execution of Paper 1 (CP-1 through CP-4 on `pw_27b0a6ccbec7410e` / `P513`).
- Close fail-open gate and projection contradictions in backend domain services (`pi_negative_result_review`, `pi_claim_trace_pack`, `local_process` zero-USD spend projection, `ExperimentPreparationMaterializer` asset conflict reporting).
- Streamline real-provider (`local_process` / `hf_jobs`) N7 queue-review admission, fix simulation-vs-real endpoint error guidance, and repair `n7_confirmation_qualification` propagation into `ResultInterpretationPacket` and `WritingEntryDelivery`.
- Introduce explicit `ValidationCycle` iteration lineage (`supersedes_cycle_id`) and branch retirement semantics for prototype-to-audited multi-cycle research workflows.
- Design and deliver durable, hash-anchored research audit checkpoints for the currently missing/unmanaged gates exposed by real CS paper execution: Pre-Run Data/Vocab Audit (CP-1), optional Theory/Proof Cold-Read Audit (CP-2), and Writing Manuscript/Numeric/Blind-Review Audit (CP-4).

### Out of scope
- Re-running or altering Paper 1's scientific artifacts, v0 (`evidence/`) or v2 (`evidence-v2/`) sealed numbers, or historical workspaces (`P507`, `P513`).
- Full desktop Electron UI redesign or new visual design-system primitives (UI panel integration belongs to a follow-up UI task or a separately approved UI phase after backend contracts settle).
- Replacing Experiment Foundation v2 architecture, adding new cloud compute providers, or modifying topic-selection admission rules (owned by `T-148`, `T-150`, `T-157`).
- Automatic scientific decision-making or waiving strict-human confirmation gates.

### Constraints and dependencies
- Canonical backend domain services, typed shared contracts (`packages/shared`), and Prisma schema (`prisma/schema.prisma`) remain sole authorities; no parallel state stores or competing projections.
- Every human-gated checkpoint remains strict-human authority; automated checks and cold-read reviews provide structured evidence only.
- Existing sealed historical records (`P507`, `P513` v0 and v2 cycles, `WritingEntryPacket` hashes) must remain readable and replay-compatible without retroactive hash mutation.
- Any Prisma schema change requires disposable-shadow-DB migration verification and `pnpm db:context:check` alignment with `docs/context/db/schema.json`.

## Decision alignment

| Decision question | Options / tradeoffs | Current direction | Status | Owner / required confirmation | Closure evidence | Consequences |
|---|---|---|---|---|---|---|
| Which Feature owns this task? | Map to existing `F-001 Research Lifecycle Governance Core` (same owner as `T-148`, `T-156`, `T-157` and all prior `paper-implementation-*` tasks) vs. keep on `F-000` vs. open a new Feature. | Map to `F-001 Research Lifecycle Governance Core` under `M-001 LLM Research Lifecycle v1`. | decided | User | User explicit confirmation on 2026-12-04 | Keeps all lifecycle governance hardening under one coherent Feature without fragmenting the hub. |
| Should Phase 1–2 (fail-closed gate/projection & real-provider repairs) stay strictly backend/API first, deferring desktop UI panels? | Backend/API first matches `T-156`/`T-157` and lands trustworthy contracts fast; coupling desktop UI upfront requires HTML mock approval and widens scope. | Deliver backend/shared/API contracts and projections first; keep desktop UI panel exposure out of initial implementation boundary until backend contracts settle. | decided | User | User explicit confirmation on 2026-12-04 | Avoids premature UI churn and matches prior `T-156`/`T-157` discipline. |
| Should the three missing audit checkpoints (CP-1 Data/Vocab Audit, CP-2 Proof Audit, CP-4 Writing Audit) use one unified lightweight `ResearchAuditRecord` / stage-checkpoint contract or three separate domain entities? | One unified typed `AuditCheckpointRecord` with discriminated `audit_kind` (`data_vocab`, `theory_proof`, `manuscript_cold_read`) minimizes schema surface while supporting strict per-kind fields; three bespoke tables add heavy boilerplate. | Use one unified typed `AuditCheckpointRecord` (with discriminated kind payloads, artifact SHA-256 bindings, and explicit `HumanConfirmationRecord` linkage), detailed in Phase 3 planning. | decided | User | User explicit confirmation on 2026-12-04 | Minimizes Prisma/contract complexity while turning all 6 `local_unmanaged` Writing leaves and CP-1/CP-2 gates into durable, queryable authorities. |
| Should every planning/architecture node in `T-159` require `gpt-6.2-astra` cross-model discussion alignment? | Single-agent planning risks missing cross-service invariants (`T-156`/`T-157`/coordinator slots); `gpt-6.2-astra` holds whole-system architectural context. | Require `gpt-6.2-astra` (`xhigh`) review and alignment at every milestone/phase planning node before committing or entering implementation. | decided | User | User explicit instruction on 2026-12-04 | Enforces cross-model architectural verification at each node. |
| Should `n7_confirmation_qualification` propagation (`PI-GAP-09`) preserve `T-157` Option A's intentional refusal of PI independent-confirmation upgrade? | `T-157` Phase 8 intentionally kept `not_established` for exploratory PI confirmation conversion; blindly flipping it to `established` could break `T-157`'s accepted A-scope invariant. | Audit `T-157` Phase 8/14 invariants first in Phase 2: distinguish exploratory N7 admission from real-provider `work_order_admission` qualification without violating `T-157` A-scope tests. | proposed | User + Phase 2 owner inspection | Verified inspection of `T-157` invariants and user sign-off | Prevents regressing `T-157` while making real-provider N7 qualification status truthful and non-misleading. |

### Assumptions

| Assumption | Risk if wrong | Validation |
|---|---|---|
| `PI-GAP-01`, `PI-GAP-02`, `PI-GAP-03`, and `PI-GAP-07` can be repaired inside existing backend services and shared contracts with zero Prisma schema migrations. | A gate check might require a new persisted column or status enum. | Inspect `paper-workspace-projection-service.ts`, `paper-workspace-experiment-projection.ts`, `paper-implementation-result-claim-dossier-service.ts`, and `experiment-preparation-materializer.ts` before Phase 1 kickoff. |
| `T-157`'s `not_established` invariant on `n7_confirmation_qualification` was scoped to exploratory PI confirmation adoption and can coexist with truthful reporting of bound real-provider `work_order_admission` receipts. | Fixing `PI-GAP-09` could collide with existing `T-157` regression assertions. | Inspect `T-157` verification and `paper-implementation-scientific-handoff` tests in Phase 2 before editing any qualification enum. |

## Task relationships

| Task | Relationship from this task | Owned boundary / exchanged contract | Coordination condition |
|---|---|---|---|
| T-155 | derived-from | `T-155` owns Paper 1's scientific research artifacts and `P513` evidence; this task consumes the 10 operational/governance lessons (`PI-GAP-01`..`PI-GAP-10`) without altering Paper 1's scientific data. | Keep `P513` historical v0/v2 records readable and unchanged. |
| T-156 | follow-up | `T-156` delivered the `ExperimentPreparation -> EF v2 -> WritingEntryPacket` continuity spine; this task hardens its real-provider ergonomics, asset conflict handling, and fail-closed gates. | Preserve `T-156`'s existing continuity tests and two-cell HF template behavior. |
| T-157 | sibling | `T-157` owns topic-selection staged admission and its accepted Option A `n7_confirmation_qualification` non-upgrade invariant. | Reconcile `PI-GAP-09` against `T-157` Phase 8/14 invariants before altering any N7 qualification propagation rule. |

## Implementation plan

### Phase 1 — Fail-closed gates, projection truth, and asset conflict diagnostics (`PI-GAP-01`, `PI-GAP-02`, `PI-GAP-03`, `PI-GAP-07`)
- Outcome: Paper Implementation gates and workspace projections cannot contradict each other (`pi_negative_result_review` and `pi_claim_trace_pack` align end-to-end), zero-USD `local_process` authorizations project cleanly without false budget-exhausted warnings, and `ExperimentPreparationMaterializer` surfaces exact asset-identity conflict diagnostics.
- Approach: Repair existing service-layer admission checks, projection predicates, and error mapping with zero database schema changes; add focused red/green unit and HTTP integration tests.
- Planned changes:
  1. Enforce `pi_negative_result_review` fail-closed admission on `ImplementationDossier (ready_for_writing)` / `WritingEntryPacket` whenever `ResultInterpretationPacket` carries `passed_with_risk`, negative, or `indeterminate` comparisons, and project that pending review as an explicit `active_gate`.
  2. Align `TraceGate`, `ImplementationDossier` readiness, and `paper-workspace-projection-service.ts` on `CitationCandidate` presence so `pi_claim_trace_pack` cannot remain `todo` after writing handoff.
  3. Update `paper-workspace-experiment-projection.ts` so `local_process` authorizations with `spend_ceiling_micro_usd = 0` project as valid zero-spend local quota rather than `SPEND_CEILING_PERMANENTLY_EXHAUSTED`.
  4. Update `ExperimentPreparationMaterializer.ensureAsset` to distinguish `ASSET_IDENTITY_CONFLICT` from missing assets, reporting the colliding `asset_kind`, `asset_key`, and existing version (with explicit read-only reuse / version-bump guidance).
- Affected boundaries / entry points: `paper-workspace-projection-service.ts`, `paper-workspace-experiment-projection.ts`, `paper-implementation-trace-kernel-service.ts`, result/claim/dossier services, `experiment-preparation-materializer.ts`.
- Dependencies: Confirmed opening scope and zero-schema-change owner verification.
- Exit criteria: `PIRF-01`, `PIRF-02`, `PIRF-03`, `PIRF-04` hold; `V-pirf-gate-truth` and `V-pirf-budget-asset-contracts` pass.
- Verification: `V-pirf-gate-truth`, `V-pirf-budget-asset-contracts`.
- Recovery: Pure backend/shared contract edits; revert cleanly per commit while keeping all historical DB records untouched.

### Phase 2 (provisional) — Real-provider N7 orchestration, qualification truth, and cycle iteration lineage (`PI-GAP-05`, `PI-GAP-08`, `PI-GAP-09`)
- Outcome: Real-provider execution (`local_process` / `hf_jobs`) offers a clean `preview -> confirm -> launch` flow with actionable errors when simulation endpoints are called on real runs, reconciles `n7_confirmation_qualification` truthfully with `T-157`, and gives `ValidationCycle` first-class iteration lineage (`supersedes_cycle_id`) and non-destructive branch retirement.
- Approach: Replan concrete contract/schema deltas after Phase 1 owner inspection and `T-157` invariant audit; keep Prisma changes minimal and migration-verified if `supersedes_cycle_id` requires a column.
- Affected boundaries / entry points: EF v2 real-provider intake & queue review routes, scientific handoff reader, `ValidationCycle` & branch lifecycle contracts/repository.
- Dependencies: Phase 1 closure and `T-157` N7 qualification invariant audit.
- Exit criteria: `PIRF-05` and `PIRF-06` hold; `V-pirf-n7-real-provider` passes.
- Verification: `V-pirf-n7-real-provider`.
- Recovery: Additive optional fields (`supersedes_cycle_id`) and backward-compatible API wrappers; historical cycles remain immutable.

### Phase 3 (provisional) — Durable research audit checkpoints for Data/Vocab, Theory/Proof, and Writing (`PI-GAP-04`, `PI-GAP-06`, `PI-GAP-10`)
- Outcome: Introduce durable, hash-anchored audit checkpoint persistence covering pre-run Data/Vocab Audit (CP-1), optional Theory/Proof Cold-Read Audit (CP-2), and Writing Manuscript/Numeric/Blind-Review Audit (CP-4), upgrading the 6 currently `local_unmanaged` Writing leaves into backend-verifiable authorities.
- Approach: Replan concrete Prisma/shared schema and API shape once the unified `AuditCheckpointRecord` vs. split-entity choice is settled; bind audit artifacts by SHA-256 digest and preserve opt-in activation for theory-bearing vs. purely empirical papers.
- Affected boundaries / entry points: `prisma/schema.prisma`, `packages/shared/src/research-lifecycle/`, `paper-implementation` & `writing` routes/services, `paper-workspace-projection-service.ts`.
- Dependencies: Phase 2 closure and user confirmation of audit checkpoint contract shape.
- Exit criteria: `PIRF-07` holds; `V-pirf-audit-checkpoints` passes.
- Verification: `V-pirf-audit-checkpoints`.
- Recovery: Additive schema migration with backward-compatible workspace projection defaults for legacy workspaces (`P507`, `P513`).

### Phase 4 (provisional) — Real-flow replay verification and task convergence
- Outcome: One end-to-end replay against an isolated fixture verifies the complete hardened CP-1 -> CP-4 Paper Implementation & Writing chain without mutating `P513` or `P507`, and independent code review confirms semantic convergence across code, docs, and project hub.
- Approach: Run full workspace typechecks, targeted and broad backend/shared test suites, `pnpm db:context:check` (if schema touched), and independent read-only review.
- Dependencies: Phases 1 through 3.
- Exit criteria: `PIRF-08` holds; `V-pirf-regression` passes.
- Verification: `V-pirf-regression`.
- Recovery: Stop at the last green phase checkpoint; never commit unverified work.

## Kickoff gate

- Status: pending
- Authorized boundary: none
- [ ] Decisions: Feature placement (`F-001`), backend-first boundary, `AuditCheckpointRecord` shape, and `T-157` N7 qualification coordination are confirmed by the user.
- [ ] Design: Phase 1 settled interfaces and fail-closed invariants are verified against current source files and reflected in `02-architecture.md`.
- [ ] Route: Phase 1 changes, exit criteria, and recovery steps are confirmed and authorized.
- [ ] Verification: Phase 1 red/green test matrix and replay checks are confirmed in `verification.md`.

## Risks and recovery

| Risk | Detection | Mitigation | Recovery / rollback |
|---|---|---|---|
| Strengthening `pi_negative_result_review` or `pi_claim_trace_pack` breaks existing historical workspaces (`P507`, `P513`) or legacy tests. | Replay/projection tests fail on existing sealed `WritingEntryPacket` rows. | Gate strictly on new writes/promotions while preserving read-only projection compatibility for already-sealed historical dossiers. | Restrict new fail-closed enforcement to newly created/promoted dossiers and keep legacy reader fallbacks explicit. |
| Repairing `n7_confirmation_qualification` (`PI-GAP-09`) violates `T-157`'s accepted Option A non-upgrade invariant. | `T-157` Phase 8/14 tests fail after qualification changes. | Audit `T-157` tests before writing code; distinguish real-provider `work_order_admission` receipts from exploratory PI independent confirmation. | Revert qualification change and expose a distinct real-provider admission qualification field instead of mutating Option A semantics. |
| Adding CP-1/CP-2/CP-4 checkpoints creates rigid ceremony for purely empirical or quick-iteration papers. | Empirical-only papers get blocked on a missing theory-proof gate. | Make Theory/Proof Cold-Read Audit explicitly opt-in/applicable by paper track (e.g. `has_formal_theory: boolean`) while keeping Data/Vocab and Manuscript audits lightweight and hash-anchored. | Default optional gates to `not_applicable` unless declared in the study/protocol profile. |
| Scope creep into desktop Electron UI redesign or EF v2 engine rewrites. | Planned edits touch `apps/desktop/src/renderer/**` or EF v2 worker architecture. | Keep this task bounded to backend/shared governance contracts, projections, and APIs; hand UI panels to a dedicated follow-up task. | Park UI requests in follow-up scope rather than expanding this task's kickoff boundary. |

## Phase closeout

- Review: Confirm each `PI-GAP-*` finding's disposition, fail-closed gate behavior, and backward compatibility with `P507`/`P513` and `T-156`/`T-157`.
- Record update: Keep `01-status.md`, `00-roadmap.md`, `02-architecture.md`, `findings.md`, and `verification.md` synchronized at every phase checkpoint.
- Checkpoint: Commit one verified phase at a time with explicit paths and a single `Task: T-###` trailer.
