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
| D1 Budget envelope fields and scope | per project vs per WorkOrder; spend ceiling; GPU class ceiling; max concurrent jobs; expiry | Per project: spend ceiling, GPU class ceiling, max concurrency, expiry, revocable | proposed | User | User confirmation after Phase 1 census | Shapes the authorization record and enforcement points |
| D2 Credential model under standing authorization | backend auto-issues per-submission STS from a stored RAM identity / manual STS per window | Backend auto-issues short-lived STS per submission from a secret-store identity; no secret in repo or DB | open | User (security) | User decision on Phase 1 options | Determines secret references and whether the window ceremony disappears |
| D3 Fate of P5-specific authorization services | generalize into the standing path / retire after migration / keep as historical | Retire P5-only gates once the standing path covers them; keep T-136 evidence | open | Evidence (Phase 1 census) then user | Census of P5 services and their live consumers | Avoids two competing authorization authorities |
| D4 First target fine-tuning experiment | base model, dataset, metric, comparison factor | — | open | User | User choice | Fixes GPU class, image, workload and protocol shape |
| D5 GPU spec and resource binding | pay-as-you-go public resource / exact quota; GPU family | Pay-as-you-go public resource, smallest GPU class that fits D4 | proposed | Evidence (read-only preflight) | Preflight shows spec visible and priced | Sets the GPU ceiling vocabulary |
| D6 Spend accounting | reserve upper bound (price × timeout) at submit / read actual billing | Reserve upper bound at submit, release at terminal; no billing read | proposed | User | User confirmation | Keeps enforcement local and deterministic |

### Assumptions

| Assumption | Risk if wrong | Validation |
|---|---|---|
| PAI-DLC `CreateJob` accepts GPU resource config for the job type and PAI official PyTorch images used in T-132/T-136 | B1 needs a different job type or image route | Phase 1 read-only preflight and API doc check |
| The T-136 chain needs no semantic change for a fine-tuning metric | Validation/closure contracts need extension | Phase 1 protocol dry-run against the D4 metric |
| The per-run ceremony lives mostly in `scientific-evidence-p5-*` services, not in the generic real-provider worker | A touches the generic worker more deeply | Phase 1 census |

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
  3. Read-only PAI preflight for GPU spec and PyTorch image visibility (inside a user-issued read-only window).
  4. Draft the authorization envelope record, enforcement points and credential lifecycle into `02-architecture.md`.
- Affected boundaries / entry points: `apps/backend/src/services/scientific-evidence-p5-*`, `experiment-foundation-real-provider-*`, `experiment-foundation-v2-aliyun-*`, shared `experiment-foundation-real-provider-v2-contracts.ts`.
- Dependencies: User answers for D1, D2, D4, D6; read-only cloud window for D5.
- Exit criteria: Every decision row `decided`; kickoff gate items checked.
- Verification: `phase1-census-reviewed`, `phase1-gpu-preflight`.
- Recovery: No product change is made; leave the task `pending`.

### Phase 2 — Standing budget authorization (provisional)
- Outcome: A typed, revocable authorization envelope admits or refuses real submissions before credential access; spend is reserved and released deterministically.
- Verification: `auth-envelope-enforced`.

### Phase 3 — GPU on the PAI-DLC path (provisional)
- Outcome: GPU fields flow TaskSpec → payload → preflight with exact hashing preserved.
- Verification: `gpu-payload-contract`.

### Phase 4 — Fine-tuning workload template (provisional)
- Outcome: A LoRA/PEFT train+eval workload emits source-bound scientific results accepted by EF validation, verified locally at tiny scale.
- Verification: `finetune-workload-local`.

### Phase 5 — Real GPU acceptance (provisional)
- Outcome: One real GPU Run reaches Claim/Dossier inside the standing authorization; replay creates zero duplicates; an out-of-envelope submission is refused.
- Verification: `real-gpu-acceptance`, `named-local-deploy-confirmation`.

## Kickoff gate

- Status: pending
- Authorized boundary: none
- [ ] Decisions: D1, D2, D4 and D6 are decided by the user; D3 and D5 are closed by evidence.
- [ ] Design: the authorization envelope, credential lifecycle and GPU contract are reflected in `02-architecture.md`.
- [ ] Route: Phases 2–5 are replanned from Phase 1 evidence and Phase 2 is executable with exit, verification and recovery criteria.
- [ ] Verification: checks for the route are identified in `verification.md`.

## Risks and recovery

| Risk | Detection | Mitigation | Recovery / rollback |
|---|---|---|---|
| Standing authorization lets spend escape the envelope | Reservation ledger exceeds ceiling or a submit happens without reservation | Enforce before credential access; reserve price × timeout upper bound | Revoke the envelope; capability flag off |
| Two authorization authorities coexist (P5 package + envelope) | Census or review finds both admitting submissions | D3 retires P5-only gates in the same phase | Keep envelope default-off until retirement lands |
| GPU stock or price unavailable in region | Preflight shows spec invisible or sold out | Choose fallback class within the ceiling | Defer Phase 5; keep Phases 2–4 |
| Fine-tuning metric does not fit existing protocol semantics | Phase 1 protocol dry-run fails | Pick a D4 metric expressible in the current protocol | Replan Phase 4 |

## Phase closeout

- Review: Each phase reviews enforcement-before-credential ordering, exact hashing and replay idempotency.
- Record update: Status, decision rows, architecture and verification evidence.
- Checkpoint: A task-linked commit after the phase's checks pass.
