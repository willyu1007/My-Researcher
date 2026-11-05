# Architecture

## Context and current state

Current runtime remains defined by `docs/context/process/topic-selection-workflow-matrix.md` and typed owners. The sole target-process draft is `docs/context/process/topic-selection-research-stages.md`; this task maintains it, with scientific case provenance from T-155.

Current HumanConfirmNeed verifies the frozen candidate-pool hash, reviews every candidate, selects exactly one machine-eligible candidate, reviews direct prior/disconfirming evidence and rejects open blocking objections. New gap packets use owner-selected topic-selection-gap-selection@v2 and require at least one eligible candidate, without a second candidate or semantic-group quota. The old alternative assertion is retained only for replay of completed known-legacy decisions (null, v1, topic-selection-gap-selection@v1). Pending legacy and unknown policies cannot advance; fresh materialization requires exact new-hash Human review.

Current N7 completeness checks require an approach/comparison/expected claim, outcome/metrics/success criteria, confound/challenge material, resource/baseline/comparison/setting, pre-value falsification, claim bounds and an answerable verdict. They do not themselves require fixed model identity, sample size or power analysis. The Human review uses six booleans including `mechanism_identifiable`; these are not proof of a neural mechanism. Strings meeting completeness checks are not scientific evidence by themselves.

## Settled design and boundaries

- The researcher has accepted staged judgement, reasoned exploration priority and reason/evidence-led admission in place of a score floor.
- The researcher accepted the cardinality/N7 recommendations and F-001 placement, then explicitly started implementation. Batches 1–2 are qualified at the backend/API boundary. Batch3 source-bound owner receipts are partially implemented; paired N7 admission and batches 4–5 remain targets.
- Batch1 updates six production prompt versions and the shared/API review cardinality together with gap materialization/confirmation. Model routes, provider parameters, Human provenance and other stage gates are unchanged.
- Retain one TopicQuestionContract authority, existing frozen identities and explicit successor/review paths; no parallel exploratory record authority is introduced by this documentation.
- This task does not adjudicate current N2-R/Q-F scientific truth or alter six researcher-owned promotion conditions.

## Interfaces and contracts

- Need admission owner: `apps/backend/src/services/topic-selection-research-checkpoint-service.ts`, `assertGapSelectionConfirmation`.
- Need review fields: `packages/shared/src/research-lifecycle/topic-selection-need-validation-contracts.ts`, `TopicSelectionGapSelectionReview` and `HumanConfirmationInput`.
- N7 owner: `materializeQuestionContractCheckpoint` and question-review validation in the checkpoint service.
- N7 data: `packages/shared/src/research-lifecycle/topic-selection-v1b-topic-question-contracts.ts` and `topic-selection-research-checkpoint-contracts.ts`.
- Existing free-text known gaps can describe a proposed completion boundary; they do not establish an enforced typed execution gate. Any missing consumer enforcement must be identified in a later paired implementation plan.
- The accepted target document contains the source map, five reviewed engineering batches, version/replay rules, verification plan and limited readiness review. Its section8 is the sole engineering sequence; this bundle records decisions and progress. Planning acceptance alone did not authorize execution; explicit instructions authorized batch1 and then the scoped batch2 backend work.
- Batch1 replaces the prior shared/OpenAPI minItems:2 and two pre-confirmation count checks with minItems:1 and at least one viable candidate. Final confirmation retains full-pool/selected/currentness/objection checks; completed known-legacy replay retains its alternative requirement. N8 total_score<60 and N9 dimension_score<70→RiskFinding requirements are separate direct/indirect score qualifications.
- Promotion snapshots retain answerability_plan; the bridge's evaluation_plan and early_check_obligations are text. Topic context restores prohibited claims and reads back the common N7 receipt source (contract ID/version and confirmed snapshot hash). Missing or invalid N7 packet/source yields null with a stable reason while leaving independent frozen context readable; actions requiring a confirmed source use the strict reader. Existing owner receipts retain their exact Run, Claim or managed protocol scope. Common source identity does not authenticate an arbitrary receipt or authorize an action. Historical receipt retrieval and per-item source/deadline mapping remain open, so full N7 migration readiness is not asserted.
- Managed confirmation-result reads, including the compatibility read method and CLI, return D5/D6 access receipts only after exact partition/input-pin release and result-after-data ordering. Result adoption separately checks the actual D3 ledger and result Human review. Queue preparation and D7 claim write recheck their common N7 source before committing; legacy Boolean-only queue composition does not produce a fresh accepted N7 receipt.

## Migration and operation

Batch1 source changes are qualified through in-memory services and retained HTTP/controlled CLI consumers, without actual providers, DB writes or scientific Human decisions. Existing completed Need retries skip gap rematerialization so their policy, packet and intent remain stable; changed actors/rationales remain conflicts. New inputs cannot downgrade the gap owner policy. The N7 six-check review remains unchanged. Batch2 keeps the Boolean Need shape and historical values: speculative means the unmet need lacks evidence and blocks both readiness and gap selection. N6 uses admissible indexes for handoff and checks draft identity against the actual ordinary or memory template selected at generation.

Desktop source inspection found a pre-existing gap: AdjudicationConfirmForm posts only human_actor/human_rationale and its API request type has no confirmation_input; it cannot submit the already-required frozen-pool review. No running 3310/5173 application or built desktop artifact was available, so shipping-configuration UI execution is not qualified. The researcher explicitly accepted backend/API-only qualification after this finding. Desktop design/repair/acceptance is outside the completed outcome; it is not a new prerequisite. The static mock request is withdrawn and its artifact is not a pending approval or specification authority. Future desktop work must address the actual omission before claiming that path works; this closeout does not bypass the existing backend guard or create an owner task for that work.
