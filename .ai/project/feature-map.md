# Feature Map

<!-- AUTO-GENERATED:START feature-map -->
## M-000 Inbox / Triage

- Status: in-progress
- Description: Triage queue for new or unplanned work.

### F-000 Inbox / Untriaged

- Status: in-progress
- Description: Untriaged tasks live here until mapped to a real feature.

| Task | Status | Dev Docs |
| --- | --- | --- |
| T-001 unify-ci-verify-entrypoint | archived | dev-docs/archive/unify-ci-verify-entrypoint |
| T-002 paper-assistant-core-modules | archived | dev-docs/archive/paper-assistant-core-modules |
| T-011 literature-management-flow | archived | dev-docs/archive/literature-management-flow |
| T-012 app-tsx-layout-split | archived | dev-docs/archive/app-tsx-layout-split |
| T-013 topic-initial-pull-and-rule-preview | archived | dev-docs/archive/topic-initial-pull-and-rule-preview |
| T-015 maintainability-file-split-governance | archived | dev-docs/archive/maintainability-file-split-governance |
| T-016 backend-service-boundary-split-wave3 | archived | dev-docs/archive/backend-service-boundary-split-wave3 |
| T-017 frontend-normalizers-and-css-split-wave2 | archived | dev-docs/archive/frontend-normalizers-and-css-split-wave2 |
| T-018 literature-container-controller-split-wave1 | archived | dev-docs/archive/literature-container-controller-split-wave1 |
| T-019 shared-contract-decomposition-wave4 | archived | dev-docs/archive/shared-contract-decomposition-wave4 |
| T-020 shared-contract-compat-cleanup-and-consumer-migration | archived | dev-docs/archive/shared-contract-compat-cleanup-and-consumer-migration |
| T-029 literature-collection-content-processing-boundary | archived | dev-docs/archive/literature-collection-content-processing-boundary |
| T-030 literature-content-processing-landing-roadmap | archived | dev-docs/archive/literature-content-processing-landing-roadmap |
| T-031 literature-content-processing-contracts-stage-state | archived | dev-docs/archive/literature-content-processing-contracts-stage-state |
| T-032 literature-settings-provider-storage-roots | archived | dev-docs/archive/literature-settings-provider-storage-roots |
| T-033 literature-content-assets-fulltext-preprocessing | archived | dev-docs/archive/literature-content-assets-fulltext-preprocessing |
| T-034 literature-key-content-extraction-v1 | archived | dev-docs/archive/literature-key-content-extraction-v1 |
| T-035 literature-chunk-embedding-index-pipeline | archived | dev-docs/archive/literature-chunk-embedding-index-pipeline |
| T-036 literature-retrieve-stale-trigger-ui | archived | dev-docs/archive/literature-retrieve-stale-trigger-ui |
| T-037 literature-backfill-operations-workbench | archived | dev-docs/archive/literature-backfill-operations-workbench |
| T-038 literature-content-processing-cutover-verification | archived | dev-docs/archive/literature-content-processing-cutover-verification |
| T-039 literature-citation-abstract-readiness | archived | dev-docs/archive/literature-citation-abstract-readiness |
| T-040 literature-content-processing-closure-fixes | archived | dev-docs/archive/literature-content-processing-closure-fixes |
| T-041 literature-end-to-end-quality-upgrade | archived | dev-docs/archive/literature-end-to-end-quality-upgrade |
| T-083 backend-full-suite-environment-isolation | archived | dev-docs/archive/backend-full-suite-environment-isolation |
| T-084 topic-selection-real-e2e-canary | archived | dev-docs/archive/topic-selection-real-e2e-canary |
| T-085 topic-selection-real-e2e-scale-quality | archived | dev-docs/archive/topic-selection-real-e2e-scale-quality |
| T-111 topic-selection-v1a-production-orchestration | archived | dev-docs/archive/topic-selection-v1a-production-orchestration |
| T-116 adaptive-llm-systems-literature-collection-ingestion | archived | dev-docs/archive/adaptive-llm-systems-literature-collection-ingestion |
| T-117 adaptive-llm-systems-readiness-followup | archived | dev-docs/archive/adaptive-llm-systems-readiness-followup |
| T-119 adaptive-llm-systems-standard-pipeline-expansion | archived | dev-docs/archive/adaptive-llm-systems-standard-pipeline-expansion |
| T-120 adaptive-llm-systems-literature-pipeline-completion | archived | dev-docs/archive/adaptive-llm-systems-literature-pipeline-completion |
| T-121 literature-retrieval-pgvector-index-design | archived | dev-docs/archive/literature-retrieval-pgvector-index-design |
| T-122 literature-scaleout-corpus-strategy | archived | dev-docs/archive/literature-scaleout-corpus-strategy |
| T-125 literature-balanced-corpus-scaleout-v2 | archived | dev-docs/archive/literature-balanced-corpus-scaleout-v2 |
| T-126 literature-rag-frontier-tech-radar | archived | dev-docs/archive/literature-rag-frontier-tech-radar |
| T-133 paper-implementation-debate-disposition-closure | archived | dev-docs/archive/paper-implementation-debate-disposition-closure |
| T-145 repository-governance-convergence | archived | dev-docs/archive/repository-governance-convergence |
| T-146 llm-config-ui-style-conformance | archived | dev-docs/archive/llm-config-ui-style-conformance |
| T-149 literature-embedding-vector-persistence | archived | dev-docs/archive/literature-embedding-vector-persistence |
| T-155 compositional-evidence-first-paper-search | in-progress | dev-docs/active/compositional-evidence-first-paper-search |
| T-162 paper1-v11-prefix-survival-multi-domain-redesign | archived | dev-docs/archive/paper1-v11-prefix-survival-multi-domain-redesign |
| T-163 paper1-v12-mps-layout-and-trec-ps | archived | dev-docs/archive/paper1-v12-mps-layout-and-trec-ps |
| T-165 paper2-adaptive-batched-prefix-survival | in-progress | dev-docs/active/paper2-adaptive-batched-prefix-survival |
| T-166 paper3-saturating-multivector-representation | in-progress | dev-docs/active/paper3-saturating-multivector-representation |

### F-003 Agent Execution Lines & Tool Surface

- Status: planned
- Description: Own how research-lifecycle agent invocations are executed: the execution lines (provider LLM, operator-assisted Codex, product-driven Codex CLI, mocked fixtures), the product-owned tool surfaces they may use, and the provenance, budget and isolation guarantees each line carries.

| Task | Status | Dev Docs |
| --- | --- | --- |
| T-151 codex-cli-execution-line | archived | dev-docs/archive/codex-cli-execution-line |
| T-152 codex-app-server-transport | archived | dev-docs/archive/codex-app-server-transport |
| T-153 topic-selection-codex-product-workflow | done | dev-docs/active/topic-selection-codex-product-workflow |

### F-004 Paper Writing & Multi-Round Review Panel

- Status: planned
- Description: Own CS top-conference English LaTeX paper writing management, upstream knowledge compilation, specialized CLI-first writing/verification agents, cross-model heterogeneous multi-round review panels, and desktop Paper Writing Workbench integration.

| Task | Status | Dev Docs |
| --- | --- | --- |
| T-160 paper-writing-management-and-review-panel | in-progress | dev-docs/active/paper-writing-management-and-review-panel |

## M-001 LLM Research Lifecycle v1

- Status: in-progress
- Description: Establish governance contracts and an executable baseline for LLM-driven research lifecycle workflows.

### F-001 Research Lifecycle Governance Core

- Status: in-progress
- Description: Deliver Stage DAG + Value Gate governance with versioned lifecycle execution for M1-M8 modules.

| Task | Status | Dev Docs |
| --- | --- | --- |
| T-003 llm-research-lifecycle-governance-v1 | archived | dev-docs/archive/llm-research-lifecycle-governance-v1 |
| T-005 analemma-borrowing-governance-v1 | archived | dev-docs/archive/analemma-borrowing-governance-v1 |
| T-007 governance-read-api-and-release-review-gate | archived | dev-docs/archive/governance-read-api-and-release-review-gate |
| T-008 governance-event-delivery-mechanism-v1 | archived | dev-docs/archive/governance-event-delivery-mechanism-v1 |
| T-009 governance-event-delivery-backend-implementation-v1 | archived | dev-docs/archive/governance-event-delivery-backend-implementation-v1 |
| T-010 governance-event-delivery-observability-ops-v1 | archived | dev-docs/archive/governance-event-delivery-observability-ops-v1 |
| T-014 automated-topic-management | archived | dev-docs/archive/automated-topic-management |
| T-021 topic-management-workbench-ui | archived | dev-docs/archive/topic-management-workbench-ui |
| T-023 research-argument-control-plane-v1 | archived | dev-docs/archive/research-argument-control-plane-v1 |
| T-024 research-argument-contracts-and-ssot | archived | dev-docs/archive/research-argument-contracts-and-ssot |
| T-025 research-argument-graph-and-state-v1 | archived | dev-docs/archive/research-argument-graph-and-state-v1 |
| T-026 research-argument-titlecard-paper-bridge | archived | dev-docs/archive/research-argument-titlecard-paper-bridge |
| T-027 research-argument-control-plane-ui-v1 | archived | dev-docs/archive/research-argument-control-plane-ui-v1 |
| T-028 research-argument-planner-critic-v15 | archived | dev-docs/archive/research-argument-planner-critic-v15 |
| T-042 topic-selection-decision-chain-redesign | archived | dev-docs/archive/topic-selection-decision-chain-redesign |
| T-043 experiment-foundation-v1 | planned | dev-docs/active/experiment-foundation-v1 |
| T-044 topic-selection-v1a-evidence-to-need | archived | dev-docs/archive/topic-selection-v1a-evidence-to-need |
| T-045 topic-selection-v1b-need-to-draft-topic | archived | dev-docs/archive/topic-selection-v1b-need-to-draft-topic |
| T-046 topic-selection-v1c-promotion-bridge | archived | dev-docs/archive/topic-selection-v1c-promotion-bridge |
| T-047 topic-selection-v1a-evidence-map-strength | archived | dev-docs/archive/topic-selection-v1a-evidence-map-strength |
| T-048 topic-selection-v1a-foundation-control-plane | archived | dev-docs/archive/topic-selection-v1a-foundation-control-plane |
| T-049 topic-selection-v1a-need-validation | archived | dev-docs/archive/topic-selection-v1a-need-validation |
| T-050 topic-selection-v1a-offline-evaluation-replay | archived | dev-docs/archive/topic-selection-v1a-offline-evaluation-replay |
| T-051 topic-selection-v1a-recheck-risk-memory | archived | dev-docs/archive/topic-selection-v1a-recheck-risk-memory |
| T-052 topic-selection-v1a-search-resource-evidence-inputs | archived | dev-docs/archive/topic-selection-v1a-search-resource-evidence-inputs |
| T-053 topic-selection-v1a-http-api-closure | archived | dev-docs/archive/topic-selection-v1a-http-api-closure |
| T-054 topic-selection-v1b-http-api-closure | archived | dev-docs/archive/topic-selection-v1b-http-api-closure |
| T-055 topic-selection-v1b-intake-constraint-profile | archived | dev-docs/archive/topic-selection-v1b-intake-constraint-profile |
| T-056 topic-selection-v1b-offline-evaluation-replay | archived | dev-docs/archive/topic-selection-v1b-offline-evaluation-replay |
| T-057 topic-selection-v1b-research-slice | archived | dev-docs/archive/topic-selection-v1b-research-slice |
| T-058 topic-selection-v1b-topic-package-draft | archived | dev-docs/archive/topic-selection-v1b-topic-package-draft |
| T-059 topic-selection-v1b-topic-question-contract | archived | dev-docs/archive/topic-selection-v1b-topic-question-contract |
| T-060 topic-selection-v1b-value-assessment | archived | dev-docs/archive/topic-selection-v1b-value-assessment |
| T-061 topic-selection-v1c-promotion-input-snapshot | archived | dev-docs/archive/topic-selection-v1c-promotion-input-snapshot |
| T-062 topic-selection-v1c-promotion-gate-support | archived | dev-docs/archive/topic-selection-v1c-promotion-gate-support |
| T-063 topic-selection-v1c-human-promotion-decision-profile | archived | dev-docs/archive/topic-selection-v1c-human-promotion-decision-profile |
| T-064 topic-selection-v1c-paper-project-bridge | archived | dev-docs/archive/topic-selection-v1c-paper-project-bridge |
| T-065 topic-selection-v1c-downstream-feedback-recheck | archived | dev-docs/archive/topic-selection-v1c-downstream-feedback-recheck |
| T-066 topic-selection-v1c-offline-evaluation-replay | archived | dev-docs/archive/topic-selection-v1c-offline-evaluation-replay |
| T-067 topic-selection-v1c-http-api-closure | archived | dev-docs/archive/topic-selection-v1c-http-api-closure |
| T-068 topic-selection-backend-decision-chain-acceptance | archived | dev-docs/archive/topic-selection-backend-decision-chain-acceptance |
| T-069 experiment-foundation-design-review-sync | archived | dev-docs/archive/experiment-foundation-design-review-sync |
| T-070 experiment-foundation-dataset-registry-contracts | archived | dev-docs/archive/experiment-foundation-dataset-registry-contracts |
| T-071 experiment-foundation-benchmark-protocol-contracts | archived | dev-docs/archive/experiment-foundation-benchmark-protocol-contracts |
| T-072 experiment-foundation-version-lock-recipe-contracts | archived | dev-docs/archive/experiment-foundation-version-lock-recipe-contracts |
| T-073 experiment-foundation-materialization-adapter-contracts | archived | dev-docs/archive/experiment-foundation-materialization-adapter-contracts |
| T-074 experiment-foundation-result-evidence-sidecar-contracts | archived | dev-docs/archive/experiment-foundation-result-evidence-sidecar-contracts |
| T-075 experiment-foundation-candidate-promotion-contracts | archived | dev-docs/archive/experiment-foundation-candidate-promotion-contracts |
| T-076 experiment-foundation-persistence-api-readiness | archived | dev-docs/archive/experiment-foundation-persistence-api-readiness |
| T-077 experiment-foundation-execution-adapters | archived | dev-docs/archive/experiment-foundation-execution-adapters |
| T-078 experiment-foundation-desktop-workbench | archived | dev-docs/archive/experiment-foundation-desktop-workbench |
| T-079 topic-selection-resource-sampling-policy | archived | dev-docs/archive/topic-selection-resource-sampling-policy |
| T-080 topic-selection-v1b-quality-deep-acceptance | archived | dev-docs/archive/topic-selection-v1b-quality-deep-acceptance |
| T-081 topic-selection-v1b-quality-loopback-acceptance | archived | dev-docs/archive/topic-selection-v1b-quality-loopback-acceptance |
| T-082 topic-selection-paper-project-bridge-downstream-acceptance | archived | dev-docs/archive/topic-selection-paper-project-bridge-downstream-acceptance |
| T-086 research-argument-writing-entry-bridge-acceptance | archived | dev-docs/archive/research-argument-writing-entry-bridge-acceptance |
| T-087 topic-selection-desktop-workbench-v1abc | archived | dev-docs/archive/topic-selection-desktop-workbench-v1abc |
| T-088 topic-selection-workflow-runtime-foundation | archived | dev-docs/archive/topic-selection-workflow-runtime-foundation |
| T-089 topic-selection-agent-workflow-review | archived | dev-docs/archive/topic-selection-agent-workflow-review |
| T-090 experiment-foundation-capability-validation | archived | dev-docs/archive/experiment-foundation-capability-validation |
| T-091 paper-implementation-full-landing | archived | dev-docs/archive/paper-implementation-full-landing |
| T-092 paper-implementation-contracts-and-gap-map | archived | dev-docs/archive/paper-implementation-contracts-and-gap-map |
| T-093 paper-implementation-intake-bootstrap | archived | dev-docs/archive/paper-implementation-intake-bootstrap |
| T-094 paper-implementation-motive-evidence-board | archived | dev-docs/archive/paper-implementation-motive-evidence-board |
| T-095 paper-implementation-validation-cycle-planning | archived | dev-docs/archive/paper-implementation-validation-cycle-planning |
| T-096 paper-implementation-workorder-experiment-bridge | archived | dev-docs/archive/paper-implementation-workorder-experiment-bridge |
| T-097 paper-implementation-trace-kernel | archived | dev-docs/archive/paper-implementation-trace-kernel |
| T-098 paper-implementation-result-claim-dossier | archived | dev-docs/archive/paper-implementation-result-claim-dossier |
| T-099 paper-implementation-ai-workflow-harness | archived | dev-docs/archive/paper-implementation-ai-workflow-harness |
| T-100 paper-implementation-desktop-workbench | archived | dev-docs/archive/paper-implementation-desktop-workbench |
| T-101 paper-implementation-contract-evaluation-suite | archived | dev-docs/archive/paper-implementation-contract-evaluation-suite |
| T-102 paper-implementation-v1-hardening | archived | dev-docs/archive/paper-implementation-v1-hardening |
| T-103 experiment-foundation-full-flow-validation-runner | archived | dev-docs/archive/experiment-foundation-full-flow-validation-runner |
| T-104 paper-implementation-live-experiment-adapter | archived | dev-docs/archive/paper-implementation-live-experiment-adapter |
| T-105 paper-implementation-provider-variance-evaluation | archived | dev-docs/archive/paper-implementation-provider-variance-evaluation |
| T-106 experiment-foundation-real-interaction-hardening | archived | dev-docs/archive/experiment-foundation-real-interaction-hardening |
| T-107 topic-selection-v1b-workflow-hardening | archived | dev-docs/archive/topic-selection-v1b-workflow-hardening |
| T-108 topic-selection-v1c-workflow-hardening | archived | dev-docs/archive/topic-selection-v1c-workflow-hardening |
| T-109 paper-implementation-v1-runnable-closure | archived | dev-docs/archive/paper-implementation-v1-runnable-closure |
| T-110 experiment-foundation-research-workbench | archived | dev-docs/archive/experiment-foundation-research-workbench |
| T-112 topic-selection-llm-context-cache-runtime | archived | dev-docs/archive/topic-selection-llm-context-cache-runtime |
| T-113 paper-implementation-legacy-authority-cleanup | archived | dev-docs/archive/paper-implementation-legacy-authority-cleanup |
| T-114 paper-implementation-runtime-orchestration-hardening | archived | dev-docs/archive/paper-implementation-runtime-orchestration-hardening |
| T-115 topic-selection-v1b-human-review-path | archived | dev-docs/archive/topic-selection-v1b-human-review-path |
| T-118 adaptive-llm-systems-experiment-foundation-promotion | archived | dev-docs/archive/adaptive-llm-systems-experiment-foundation-promotion |
| T-123 topic-selection-productization-hardening | archived | dev-docs/archive/topic-selection-productization-hardening |
| T-124 paper-implementation-productization-hardening | archived | dev-docs/archive/paper-implementation-productization-hardening |
| T-127 topic-selection-backend-hardening-and-expansion | archived | dev-docs/archive/topic-selection-backend-hardening-and-expansion |
| T-128 topic-selection-product-readiness-closure | archived | dev-docs/archive/topic-selection-product-readiness-closure |
| T-129 topic-selection-calibration-release | blocked | dev-docs/active/topic-selection-calibration-release |
| T-130 literature-productization-hardening | archived | dev-docs/archive/literature-productization-hardening |
| T-131 experiment-foundation-first-promotion-closure | archived | dev-docs/archive/experiment-foundation-first-promotion-closure |
| T-132 experiment-foundation-productization-closure | archived | dev-docs/archive/experiment-foundation-productization-closure |
| T-134 experiment-foundation-audit-remainders-closure | archived | dev-docs/archive/experiment-foundation-audit-remainders-closure |
| T-135 experiment-foundation-v2-semantic-api-activation | archived | dev-docs/archive/experiment-foundation-v2-semantic-api-activation |
| T-136 scientific-evidence-to-paper-closure | archived | dev-docs/archive/scientific-evidence-to-paper-closure |
| T-137 promoted-topic-to-scientific-dossier-canary | archived | dev-docs/archive/promoted-topic-to-scientific-dossier-canary |
| T-138 topic-to-paper-implementation-semantic-handoff | archived | dev-docs/archive/topic-to-paper-implementation-semantic-handoff |
| T-139 paper-implementation-to-scientific-dossier-semantic-continuation | archived | dev-docs/archive/paper-implementation-to-scientific-dossier-semantic-continuation |
| T-140 topic-semantics-to-core-motive-bootstrap | archived | dev-docs/archive/topic-semantics-to-core-motive-bootstrap |
| T-141 core-motive-to-evidence-board-semantic-handoff | archived | dev-docs/archive/core-motive-to-evidence-board-semantic-handoff |
| T-142 evidence-board-to-validation-cycle-semantic-handoff | archived | dev-docs/archive/evidence-board-to-validation-cycle-semantic-handoff |
| T-143 validation-cycle-handoff-authority-recovery-hardening | archived | dev-docs/archive/validation-cycle-handoff-authority-recovery-hardening |
| T-144 validation-cycle-handoff-deep-cleanup | archived | dev-docs/archive/validation-cycle-handoff-deep-cleanup |
| T-147 topic-selection-research-checkpoint-control-plane | archived | dev-docs/archive/topic-selection-research-checkpoint-control-plane |
| T-148 topic-selection-real-flow-findings | done | dev-docs/active/topic-selection-real-flow-findings |
| T-150 topic-selection-evidence-convergence-core | done | dev-docs/active/topic-selection-evidence-convergence-core |
| T-154 experiment-foundation-lightweight-finetune-execution | done | dev-docs/active/experiment-foundation-lightweight-finetune-execution |
| T-156 experiment-preparation-pi-ef-continuity | done | dev-docs/active/experiment-preparation-pi-ef-continuity |
| T-157 topic-selection-stage-admission-refinement | done | dev-docs/active/topic-selection-stage-admission-refinement |
| T-159 paper-implementation-real-flow-findings | done | dev-docs/active/paper-implementation-real-flow-findings |
| T-164 t161-scientific-review-integration | planned | dev-docs/active/t161-scientific-review-integration |

### F-002 Desktop Frontend Foundation

- Status: in-progress
- Description: Build Electron desktop shell with React/Vite renderer and brand-aligned UI theme system.

| Task | Status | Dev Docs |
| --- | --- | --- |
| T-004 desktop-app-electron-ui-v1 | archived | dev-docs/archive/desktop-app-electron-ui-v1 |
| T-006 desktop-governance-observability-panels | archived | dev-docs/archive/desktop-governance-observability-panels |
| T-022 desktop-legacy-css-retirement | archived | dev-docs/archive/desktop-legacy-css-retirement |
| T-158 paper-workspace-agent-uiux-redesign | done | dev-docs/active/paper-workspace-agent-uiux-redesign |

<!-- AUTO-GENERATED:END feature-map -->
