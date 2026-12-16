# Roadmap

## Scope and constraints

### In scope
- Typed `ScientificReviewFinding` and obligation dispositions across five dimensions (`proxy_validity`, `baseline_adequacy`, `venue_alignment`, `proof_self_containedness`, `prior_art_coverage`) integrated into existing `topic-selection` and `paper-implementation` review owners.
- Closing silent bypasses in `paper-implementation` P1 runtime review (`claim-boundary` and `dossier-readiness` receipt enforcement and negative/inconclusive result confirmation).
- Upgrading `paper-project` release review into an artifact-bound submission-readiness gate tied to reviewed PDF SHA-256, versioned venue requirements (non-reference page cap, post-limit appendix policy, anonymity), central-theorem self-containedness, and dataset licensing manifests.
- Verifying the hardened review workflow against frozen fixtures `R1`–`R8` derived from Paper 1's real SIGIR review findings.

### Out of scope
- Introducing a new top-level lifecycle module outside `title-card` / `topic-selection`, `paper-implementation`, and `paper-project` (`P-001`).
- Running multi-agent debate on deterministic packaging, PDF format checks, or hash/license validation (`P-002`, `R-002`).
- Modifying Paper 1's external manuscript artifacts inside the `My-Researcher` repository.

### Constraints and dependencies
- All production prompt updates live under `.ai/llm/**` with deliberate prompt-contract version bumps in feature `config.json` and `docs/context/paper-implementation/slot-parameter-manifest.json` where persisted contracts apply (`.ai/llm/AGENTS.md`).
- Typed schemas, deterministic gates, and currentness checks remain in `packages/shared/src/research-lifecycle/**` and `apps/backend/src/services/**`.
- Database schema changes are avoided unless existing versioned governance/dossier payloads prove insufficient; if Prisma changes become necessary, `docs/context/db/schema.json` and `prisma/migrations/AGENTS.md` apply.

## Decision alignment

| Decision question | Options / tradeoffs | Current direction | Status | Owner / required confirmation | Closure evidence | Consequences |
|---|---|---|---|---|---|---|
| Project hub placement | Map task to `F-001 Research Lifecycle Governance Core` vs. create a separate review Feature | Map to `F-001 Research Lifecycle Governance Core`, which owns Stage DAG + Value Gate governance, P1 dossier readiness, and release review gates | decided | User confirmed on task opening (`2026-12-16`) | `ctl-project-governance.mjs map` + `lint` (`beef4a0d`) | Keeps lifecycle review governance unified under `M-001` / `F-001` |
| Persistence strategy for scientific findings and submission readiness | Extend existing versioned JSON contracts on checkpoints, P1 reviews, dossiers, and release-review payloads vs. add new Prisma tables | Reuse existing versioned contract payloads first; introduce schema migration only if relational querying across findings is required | decided | User-aligned four-point review design | Shared & backend tests passing on `b6712236` without new Prisma tables | Minimizes migration risk while preserving full auditability |
| Frozen acceptance suite | Open-ended review tweaking vs. frozen `R1`–`R8` fixture checks | Freeze `R1`–`R8` fixtures (proxy narrowing, metadata control allowance, over-fetching baseline obligation, pure-theory exemption, external-only proof block, motivated certificate allowance, cross-community search obligation, PDF hash/page-limit invalidation) | decided | User-approved alignment | `scientific-review-paper1-retrospective.unit.test.ts` (`R1`–`R8` + P1 checks) passing on `b6712236` | Prevents review scope creep and enforces deterministic pass/fail criteria |

### Assumptions

| Assumption | Risk if wrong | Validation |
|---|---|---|
| Existing `paper-project` release gate and `paper-implementation` P1 dossier payloads can carry typed readiness artifacts and PDF/venue hashes without breaking archived replay fixtures | Historical test fixtures may fail strict schema parsing | Inspect `paper-project-contracts.ts` and `paper-implementation-result-claim-dossier-contracts.ts` in Phase 1 and version new fields cleanly |

## Task relationships

| Task | Relationship from this task | Owned boundary / exchanged contract | Coordination condition |
|---|---|---|---|
| T-150 | follow-up | Reuses `topic-selection` evidence-convergence and retrieval-request contracts when enforcing `prior_art_coverage` | Keep `T-150` evidence-map successor invariants intact |

## Implementation plan

### Phase 1 — Shared contracts, venue profile, and deterministic submission-readiness gates
- Outcome: Typed schemas and deterministic backend validators enforce `ScientificReviewFinding` dispositions, `VenueProfile` compliance, P1 receipt requirements, and artifact-bound `paper-project` submission readiness (`R1`–`R8` deterministic half).
- Approach: Extend shared lifecycle contracts in `packages/shared/src/research-lifecycle/**` and wire deterministic enforcement in `topic-selection`, `paper-implementation`, and `paper-project` services without adding LLM ceremony to mechanical checks.
- Planned changes:
  1. Define `VenueProfile` and `ScientificReviewFinding` (`proxy_validity`, `baseline_adequacy`, `venue_alignment`, `proof_self_containedness`, `prior_art_coverage`) in shared contracts and bind them to question checkpoints, validation cycles, P1 claim/dossier reviews, and release-review payloads.
  2. Enforce non-bypassable P1 review receipts and negative-result human confirmation before `ready_for_writing` in `paper-implementation-result-claim-dossier-service.ts`, and require explicit scientific disposition on central claims in `paper-implementation-domain-gate-assembly.ts`.
  3. Upgrade `research-lifecycle-service.ts` release review so submission-ready approval binds to reviewed PDF SHA-256, non-reference page count, post-limit appendix ban, proof-completeness status, and dataset license compatibility, automatically invalidating readiness on hash or venue-rule mismatch.
- Affected boundaries / entry points: `packages/shared/src/research-lifecycle/**`, `apps/backend/src/services/research-lifecycle-service.ts`, `apps/backend/src/services/paper-implementation-result-claim-dossier-service.ts`, `apps/backend/src/services/paper-implementation-domain-gate-assembly.ts`, `apps/backend/src/services/paper-implementation-validation-cycle-planning-service.ts`, `apps/backend/src/services/topic-selection-research-checkpoint-service.ts`.
- Dependencies: Kickoff approval.
- Exit criteria: Shared and backend typechecks pass and deterministic gate unit tests for `R1`–`R8` pass.
- Verification: `V-CONTRACTS`, `V-GATES`.
- Recovery: Revert new contract fields or gate checks behind versioned schema tags if existing replay fixtures regress.

### Phase 2 — LLM review prompt upgrades and contract-version synchronization
- Outcome: Shipped prompts in `.ai/llm/topic-selection/**` and `.ai/llm/paper-implementation/**` elicit concrete findings across the five scientific review obligations with synchronized prompt-contract versions.
- Approach: Update critic, value-assessment, experiment-critique, and P1 claim/dossier prompts (plus conditional proof-exposition audit guidance) and synchronize `config.json` and `slot-parameter-manifest.json`.
- Planned changes:
  1. Upgrade `topic-selection` search-plan, `prior-art-topic-killer`, `n6-debate-critic`, and `n8-topic-value-assessment` prompts for cross-community formulation-equivalence search, proxy validity, cheap baseline challenge, and venue-genre fit.
  2. Upgrade `paper-implementation` `route-planning`, `experiment-planning/critique`, and `p1-review/{claim-boundary,dossier-readiness}` prompts (and version metadata) for proxy bounding, cheap engineering workarounds, and conditional proof self-containedness / ansatz motivation checks.
- Affected boundaries / entry points: `.ai/llm/topic-selection/**`, `.ai/llm/paper-implementation/**`, `docs/context/paper-implementation/slot-parameter-manifest.json`, `docs/context/process/**`.
- Dependencies: Phase 1 contracts settled.
- Exit criteria: `pnpm llm:config:check` and P1/topic-selection prompt-contract tests pass.
- Verification: `V-LLM-CONFIG`, `V-FIXTURES-R1-R8`.
- Recovery: Restore prior prompt version IDs and manifests as one atomic revert if runtime schema validation fails.

### Phase 3 — End-to-end Paper 1 pilot replay and documentation convergence
- Outcome: Paper 1's retrospective review scenarios (`R1`–`R8`) pass end-to-end through the hardened review pipeline and maintained process docs reflect the two-level (scientific vs. submission) readiness boundary.
- Approach: Run the full `R1`–`R8` fixture suite and reconcile `docs/context/process/**` and task records.
- Planned changes:
  1. Add and run the `R1`–`R8` retrospective Paper 1 test suite across topic-selection, paper-implementation, and paper-project services.
  2. Reconcile `docs/context/process/codex-assisted-operator.md` and related context notes with the landed contracts.
- Affected boundaries / entry points: `apps/backend/src/services/*.test.ts`, `docs/context/process/**`.
- Dependencies: Phases 1–2 complete.
- Exit criteria: All frozen checks `V-CONTRACTS`, `V-GATES`, `V-LLM-CONFIG`, and `V-FIXTURES-R1-R8` pass on the current commit.
- Verification: `V-FIXTURES-R1-R8`.
- Recovery: Scope back any flaky non-deterministic prompt check to fixture-backed contract tests while keeping deterministic gates hard.

## Kickoff gate

- Status: ready
- Authorized boundary: complete task
- [x] Decisions: user confirmed `F-001` project placement and implementation kickoff (`2026-12-16`).
- [x] Design: settled design and interfaces are reflected in `02-architecture.md`.
- [x] Route: the major route connects the current Goal to the completion contract, and the first implementation phase is executable with exit, verification, and recovery criteria.
- [x] Verification: verification needed for the proposed route is identified in `verification.md`.

## Risks and recovery

| Risk | Detection | Mitigation | Recovery / rollback |
|---|---|---|---|
| Bumping P1 prompt contract versions (`v4` -> `v5`) breaks persisted fixture tests expecting `v4` | `pnpm llm:config:check` or P1 unit tests fail | Inspect all `v4` references in `slot-parameter-manifest.json` and test fixtures before bumping | Keep backward-compatible reader for historical `v4` snapshots while emitting `v5` on new runs |
| Over-strict deterministic gates block pure-theory papers that legitimately have no empirical deployment baseline | Fixture `R4` fails | Support explicit `not_applicable` with evidence-backed rationale for pure mathematical claims | Narrow trigger condition to claims carrying operational or comparative empirical scope |

## Phase closeout

- Review: Verify diff against `P-001`, `P-002`, `R-002`, and `.ai/llm/AGENTS.md` authorities; run `codex-review` on substantive service/contract diffs.
- Record update: Synchronize `01-status.md`, `00-roadmap.md`, `02-architecture.md`, and `verification.md` via `ctl-project-governance.mjs sync`.
- Checkpoint: Commit verified implementation units with `Task: T-###` trailer after kickoff is `ready`.
