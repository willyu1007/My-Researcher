# Roadmap

## Scope and constraints

### In scope
- **A — standing budget authorization**: replace the per-run exact-package authorization (package hash, user-text hash, STS window, exactly two no-retry `CreateJob`) with one durable, revocable authorization envelope inside which EF submits, tracks, recovers and collects automatically.
- **B1 — GPU on PAI-DLC**: GPU resource fields in the real-provider TaskSpec/RunRecipe contracts, GPU spec mapping in the `CreateJob` payload, a PAI official PyTorch image scope, and GPU visibility in the read-only preflight.
- A reusable LoRA/PEFT fine-tuning workload template that emits protocol-shaped scientific results.
- One real end-to-end GPU acceptance through the existing T-136 WorkOrder → Claim/Dossier chain.

### Out of scope
- A second execution provider (HF Jobs, Cloud Run Jobs, Colab); deferred as B2 until PAI operation itself proves to be the remaining pain.
- Evidence from notebooks, Colab sessions, CSV or externally run jobs; only EF-created, tracked and collected Attempts count (T-136 principle).
- Hyperparameter search, multi-node/distributed training, desktop UI, and paper-figure generation.
- Changes to topic-selection or to the PI closure/Packet/Claim/Dossier semantics.

### Constraints and dependencies
- The T-136 scientific chain stays the single EF → PI evidence path; this task changes how runs are authorized and resourced, not how evidence is judged.
- Scientific capabilities remain default-off; enabling them in named-local is a separate user decision.
- Paid cloud calls happen only inside a standing authorization the user has issued in chat.
- Named-local PostgreSQL must be 17.x before any DB operation.

## Decision alignment

| Decision question | Options / tradeoffs | Current direction | Status | Owner / required confirmation | Closure evidence | Consequences |
|---|---|---|---|---|---|---|
| Route | A+B1 / B2 HF Jobs adapter / standalone ft-lab | A+B1; B2 deferred | decided | User, 2026-10-21 | User reply "按 A + B1 开子任务" | Single provider; PAI chain reused |
| D1 Budget envelope fields and scope | per project vs per WorkOrder; spend ceiling; GPU class ceiling; max concurrent jobs; expiry | Per project: spend ceiling, allowed GPU spec list, max concurrency, max running minutes, expiry, revocable | proposed | User | User confirmation | Shapes the authorization record and enforcement points |
| D2 Credential model under standing authorization | (i) backend calls STS AssumeRole per submission from a least-privilege RAM identity held in an external secret store; (ii) operator injects STS per session | (i): RAM identity allowed only `sts:AssumeRole` on the controller role; secret referenced, never stored in repo/DB; existing STS integrity/zeroization reused | proposed | User (security) | User decision | Determines whether runs can start without a manual credential step |
| D3 Fate of P5-specific services | generalize / retire / keep | Retire the 14 orphan `scientific-evidence-p5-*` services after salvaging credential integrity, workload preflight and live-source gate into the standing path; T-136 evidence stays in git history | proposed | Census (done) then user | User confirmation of the deletion | Avoids two authorization authorities and ~6k lines of dead code |
| D4 First target fine-tuning experiment | base model, dataset, metric, two-cell comparison factor | — | open | User | User choice | Fixes GPU spec, image, workload, protocol and running-time need |
| D5 GPU spec | T4 / A10 / L20 / V100 public resource; exact quota | Pay-as-you-go public resource; smallest spec that fits D4 | proposed | User console check now; read-only preflight in Phase 3 | Spec visible and priced in the workspace region | Sets the GPU vocabulary of the envelope |
| D6 Spend accounting | reserve upper bound (unit price × max running minutes) at submit / read actual billing | Reserve upper bound at submit, release at terminal; unit prices declared in the envelope; no billing read | proposed | User | User confirmation | Keeps enforcement local and deterministic |
| D7 Dependency and base-model delivery | (a) PAI official PyTorch image + pip wheels and base-model weights pre-staged as content-addressed OSS inputs, offline install; (b) custom image in ACR; (c) online pip/HF download at job start | (a): fits exact content addressing, needs no ACR, no egress assumption | proposed | User | User confirmation | Requires a multi-file code digest profile and an input-staging step |
| D8 Running-time limit | keep 60 min / raise schema max / envelope-bounded | Raise the schema max (e.g. 720 min) and bound each run by the envelope's max running minutes | proposed | User | User confirmation | Changes a contract limit; payload hashes unaffected for existing rows |

### Assumptions

| Assumption | Risk if wrong | Validation |
|---|---|---|
| A public-resource GPU job is selected by `EcsSpec` alone with a PAI official PyTorch GPU image | B1 needs `ResourceConfig` GPU fields or a quota | Phase 3 read-only preflight |
| The T-136 chain needs no semantic change for a fine-tuning metric | Validation/closure contracts need extension | Phase 1 protocol dry-run against the D4 metric |
| A two-cell comparison is enough for the first fine-tuning experiment | The executable WorkOrder two-cell rule must be relaxed | D4 confirmation |

## Task relationships

| Task | Relationship from this task | Owned boundary / exchanged contract | Coordination condition |
|---|---|---|---|
| T-043 | derived-from (child of parent backlog) | Parent keeps the EF boundary; this task owns the selected slice | Update T-043 relationship when this task opens |
| T-132 | derived-from (archived) | Real PAI-DLC transport, exact OSS collection, recovery | Prior evidence only |
| T-136 | derived-from (archived) | Scientific result → REU → closure → Packet → Claim/Dossier chain and P5 authorization | Prior evidence only; P5 services may be retired per D3 |

## Implementation plan

### Phase 1 — Discovery and alignment
- Outcome: D1–D6 decided, architecture settled, kickoff ready.
- Approach: Read-only census of current code and provider capability; no paid calls, no DB writes.
- Planned changes:
  1. Census the P5 authorization/qualification/preflight services and the real-provider intake/control-drain gates: what each enforces, who consumes it, what a standing envelope must preserve.
  2. Confirm D4 with the user and derive the GPU class, image and protocol shape.
  3. User checks the PAI console for GPU spec stock and price in the workspace region (the repo has no preflight runner since `7cd0cddd`; the automated read-only check moves to Phase 3).
  4. Draft the authorization envelope record, enforcement points and credential lifecycle into `02-architecture.md`.
- Progress: census done (item 1); PAI doc facts recorded; items 2–4 await D1, D2, D4–D8.
- Affected boundaries / entry points: `apps/backend/src/services/scientific-evidence-p5-*`, `experiment-foundation-real-provider-*`, `experiment-foundation-v2-aliyun-*`, shared `experiment-foundation-real-provider-v2-contracts.ts`.
- Dependencies: User answers for D1–D8.
- Exit criteria: Every decision row `decided`; kickoff gate items checked.
- Verification: `phase1-census-reviewed`.
- Recovery: No product change is made; leave the task `pending`.

### Phase 2 — Standing authorization and live composition (provisional)
- Outcome: A typed, revocable authorization envelope admits or refuses real submissions before credential access; spend is reserved and released deterministically; the backend composes a live PAI-DLC transport from the D2 credential path when the envelope and capability flags allow it; P5 orphan services are retired per D3.
- Verification: `auth-envelope-enforced`.

### Phase 3 — GPU on the PAI-DLC path (provisional)
- Outcome: Optional GPU fields flow WorkOrder → TaskSpec → profile → payload with exact hashing preserved; a GPU image scope is admitted; the read-only preflight checks the configured spec and image are visible.
- Verification: `gpu-payload-contract`, `phase3-gpu-preflight`.

### Phase 4 — Fine-tuning workload template (provisional)
- Outcome: A multi-file LoRA/PEFT train+eval workload with D7 offline dependencies emits source-bound scientific results accepted by EF validation, verified locally at tiny scale; running-time limit follows D8.
- Verification: `finetune-workload-local`.

### Phase 5 — Real GPU acceptance (provisional)
- Outcome: One real GPU Run reaches Claim/Dossier inside the standing authorization; replay creates zero duplicates; an out-of-envelope submission is refused.
- Verification: `real-gpu-acceptance`, `named-local-deploy-confirmation`.

## Kickoff gate

- Status: pending
- Authorized boundary: none
- [ ] Decisions: D1–D8 are decided.
- [ ] Design: the authorization envelope, credential lifecycle, live composition, GPU contract and dependency delivery are reflected in `02-architecture.md`.
- [ ] Route: Phases 2–5 are replanned from Phase 1 evidence and Phase 2 is executable with exit, verification and recovery criteria.
- [ ] Verification: checks for the route are identified in `verification.md`.

## Risks and recovery

| Risk | Detection | Mitigation | Recovery / rollback |
|---|---|---|---|
| Standing authorization lets spend escape the envelope | Reservation ledger exceeds ceiling or a submit happens without reservation | Enforce before credential access; reserve price × timeout upper bound | Revoke the envelope; capability flag off |
| Two authorization authorities coexist (P5 package + envelope) | Review finds both admitting submissions | D3 retires P5 orphans in Phase 2 | Keep envelope default-off until retirement lands |
| A long-lived RAM identity widens the blast radius | Policy review shows more than `sts:AssumeRole` on the controller role | Least-privilege identity, external secret store, envelope expiry | Revoke the identity key; disable capability flags |
| GPU stock or price unavailable in region | Console check or preflight shows spec invisible or sold out | Choose fallback class within the ceiling | Defer Phase 5; keep Phases 2–4 |
| Fine-tuning metric does not fit existing protocol semantics | Protocol dry-run against the D4 metric fails | Pick a D4 metric expressible in the current protocol | Replan Phase 4 |

## Phase closeout

- Review: Each phase reviews enforcement-before-credential ordering, exact hashing and replay idempotency.
- Record update: Status, decision rows, architecture and verification evidence.
- Checkpoint: A task-linked commit after the phase's checks pass.
