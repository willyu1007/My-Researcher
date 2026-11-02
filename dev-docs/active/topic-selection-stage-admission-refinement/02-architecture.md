# Architecture

## Context and current state

Current runtime remains defined by `docs/context/process/topic-selection-workflow-matrix.md` and typed owners. The sole target-process draft is `docs/context/process/topic-selection-research-stages.md`; this task maintains it, with scientific case provenance from T-155.

Current HumanConfirmNeed verifies the frozen candidate-pool hash, reviews every candidate, selects exactly one machine-eligible candidate, reviews direct prior/disconfirming evidence and rejects open blocking objections. It additionally requires a machine-viable alternative from a distinct semantic group. That last requirement is still active.

Current N7 completeness checks require an approach/comparison/expected claim, outcome/metrics/success criteria, confound/challenge material, resource/baseline/comparison/setting, pre-value falsification, claim bounds and an answerable verdict. They do not themselves require fixed model identity, sample size or power analysis. The Human review uses six booleans including `mechanism_identifiable`; these are not proof of a neural mechanism. Strings meeting completeness checks are not scientific evidence by themselves.

## Settled design and boundaries

- The researcher has accepted staged judgement, reasoned exploration priority and reason/evidence-led admission in place of a score floor.
- The researcher accepted the cardinality/N7 recommendations and F-001 placement. The sole maintained target document owns those rules; acceptance does not alter native runtime behavior or grant production implementation permission.
- Production prompt bodies, model routes, typed schemas, gate owners and Human decision provenance are unchanged.
- Retain one TopicQuestionContract authority, existing frozen identities and explicit successor/review paths; no parallel exploratory record authority is introduced by this documentation.
- This task does not adjudicate current N2-R/Q-F scientific truth or alter six researcher-owned promotion conditions.

## Interfaces and contracts

- Need admission owner: `apps/backend/src/services/topic-selection-research-checkpoint-service.ts`, `assertGapSelectionConfirmation`.
- Need review fields: `packages/shared/src/research-lifecycle/topic-selection-need-validation-contracts.ts`, `TopicSelectionGapSelectionReview` and `HumanConfirmationInput`.
- N7 owner: `materializeQuestionContractCheckpoint` and question-review validation in the checkpoint service.
- N7 data: `packages/shared/src/research-lifecycle/topic-selection-v1b-topic-question-contracts.ts` and `topic-selection-research-checkpoint-contracts.ts`.
- Existing free-text known gaps can describe a proposed completion boundary; they do not establish an enforced typed execution gate. Any missing consumer enforcement must be identified in a later paired implementation plan.
- The accepted target document contains the source map, five reviewed engineering batches, version/replay rules, verification plan and limited readiness review. Its section8 is the sole engineering sequence; this bundle records decisions and progress. Acceptance does not authorize production execution.
- Source inspection additionally found candidate_reviews minItems:2 in shared/OpenAPI and both pre-confirmation pool checks, plus the final alternative assertion. N8 total_score<60 and N9 dimension_score<70→RiskFinding requirements are separate direct/indirect score qualifications.
- Promotion snapshots retain answerability_plan; the bridge's evaluation_plan and early_check_obligations are text. Current topic-context resolution restores prohibited claims only. Existing EF preparation qualifies exact assets and protocol, but this review has not established source/deadline qualification for every N7 deferred obligation. Full N7 migration readiness is therefore not asserted.

## Migration and operation

Documentation only. No provider/backend start, native HTTP write, DB mutation or deployment. Current cardinality and six-check review rules remain active. No old decision or record is reinterpreted in place. Future migration depends on reviewed semantics and separately authorized paired implementation.
