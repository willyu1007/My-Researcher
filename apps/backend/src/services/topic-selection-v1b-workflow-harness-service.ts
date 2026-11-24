import type { N8ValueAdmissionProjectionV2 } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1b-value-assessment-contracts';
import { stableStringify } from './literature-content-processing-utils.js';
import { defaultLlmConfig } from './llm-config-loader.js';
import { prepareValueAdmissionProjection, readTopicValueAssessmentDraft, readValueAdmissionPreparation,
  readValueAdmissionProjection, issueValueAdmissionProjection, valueAdmissionBinding, assertValueAdmissionActionAvailable, assertValueBodiesMatchDraft } from './topic-selection-value-admission.js';
import { verifyRefinementDeltaCliDerivation } from './topic-selection-v1b-n6-refinement-delta-debate-runtime-service.js';
import type { TopicSelectionAgentOrchestratorService } from './topic-selection-agent-orchestrator-service.js';
import type { TopicSelectionResearchEvidencePacketService } from './topic-selection-research-evidence-packet-service.js';
import { verifyDebateDerivedDraft } from './topic-selection-debate-draft-derivation-service.js';
import { TopicSelectionV1bN8BoundedDebateRuntimeService } from './topic-selection-v1b-n8-bounded-debate-runtime-service.js';
import crypto from 'node:crypto';
import {
  type TopicSelectionAgentRunMode,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-agent-profile-contracts';
import type {
  TopicSelectionAgentExecutionMode,
  TopicSelectionNeedCandidateRecord,
  TopicSelectionV1aToV1bInputBundleRecord,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-need-validation-contracts';
import {
  TOPIC_SELECTION_ACTOR_TYPES,
  topicSelectionRiskFindingRefs,
  type TopicSelectionActorType,
  type TopicSelectionArtifactRefRecord,
  type TopicSelectionFunctionalRef,
  type TopicSelectionGateIssue,
  type TopicSelectionHumanConfirmedDecisionRecord,
  type TopicSelectionInputSnapshotRecord,
  type TopicSelectionReadinessGateResultRecord,
  type TopicSelectionTraceSnapshotRecord,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';
import type {
  TopicSelectionEvidenceFreshnessStatus,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-evidence-map-contracts';
import type {
  TopicSelectionAcceptedRiskRecord,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-recheck-risk-memory-contracts';
import type {
  TopicSelectionSearchPlanRecheckRequestRecord,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-search-resource-contracts';
import type {
  TopicSelectionResearchConstraintProfileRecord,
  TopicSelectionV1bIntakeReadinessAssessmentRecord,
  TopicSelectionV1bIntakeReadinessRecommendation,
  TopicSelectionV1bIntakeSnapshotRecord,
  TopicSelectionV1bN4PlanningLoopbackFeedback,
  TopicSelectionV1bResearchSlicePlanningInput,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1b-intake-contracts';
import type {
  TopicSelectionPlanResearchSliceRunRecord,
  TopicSelectionResearchSliceAssumptionType,
  TopicSelectionResearchSliceAssumptionRecord,
  TopicSelectionResearchSliceBoundaryKind,
  TopicSelectionResearchSliceBoundaryRecord,
  TopicSelectionResearchSliceEvidenceRole,
  TopicSelectionResearchSliceEvidenceRefRecord,
  TopicSelectionResearchSliceOptionRecord,
  TopicSelectionResearchSliceOptionSetLlmOutput,
  TopicSelectionResearchSliceOptionSetRecord,
  TopicSelectionResearchSliceRecord,
  TopicSelectionSliceSelectionDecision,
  TopicSelectionSliceSelectionDecisionRecord,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1b-research-slice-contracts';
import type {
  TopicSelectionTopicQuestionAnswerabilityPlanRecord,
  TopicSelectionTopicQuestionAssumptionRefRecord,
  TopicSelectionTopicQuestionBoundaryRefRecord,
  TopicSelectionFormTopicQuestionRunRecord,
  TopicSelectionQuestionFrameRecord,
  TopicSelectionTopicQuestionCandidateRecord,
  TopicSelectionTopicQuestionCandidateSetRecord,
  TopicSelectionTopicQuestionCandidateDraft,
  TopicSelectionTopicQuestionContractRecord,
  TopicSelectionTopicQuestionEvidenceRefRecord,
  TopicSelectionTopicQuestionFalsificationConditionRecord,
  TopicSelectionTopicQuestionNeedRefRecord,
  TopicSelectionTopicQuestionRecord,
  TopicSelectionTopicQuestionSelectionDecisionRecord,
  TopicSelectionV1bTopicQuestionMaterialization,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1b-topic-question-contracts';
import {
  TOPIC_SELECTION_VALUE_DIMENSIONS,
  TOPIC_SELECTION_VALUE_GATE_KEYS,
  TOPIC_SELECTION_VALUE_DRAFT_V2,
  type TopicSelectionAssessTopicValueLlmOutput,
  type TopicSelectionTopicValueAssessmentInputSnapshotRecord,
  type TopicSelectionTopicValueAssessmentRecord,
  type TopicSelectionTopicValueEvidenceRefRecord,
  type TopicSelectionValueDisposition,
  type TopicSelectionValueDispositionDecisionRecord,
  type TopicSelectionValueReasoningMemoRecord,
  type TopicSelectionV1bPackageDraftInput,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1b-value-assessment-contracts';
import type {
  TopicSelectionPackageTraceBoundaryCheckRecord,
  TopicSelectionTopicPackageReadinessAssessmentRecord,
  TopicSelectionTopicPackageRecord,
  TopicSelectionV1bToV1cInputBundleRecord,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1b-topic-package-contracts';
import {
  TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_NODE_POLICIES,
  TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_PROFILE_IDS,
  TOPIC_SELECTION_V1B_CLI_SUPPORT_SLOTS,
  TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_RUNTIME_PROVENANCE_CLASSES,
  TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_RUN_RESULT_SCHEMA_VERSION,
  TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_RUN_REQUEST_SCHEMA_VERSION,
  TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_SEMANTIC_ALLOWED_EFFECTS,
  TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_SEMANTIC_EXECUTION_MODES,
  TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_SEMANTIC_SLOT_IDS,
  TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_TRACE_PAYLOAD_SCHEMA_VERSION,
  TOPIC_SELECTION_V1B_N6_RUNTIME_CONTEXT_PROJECTION_SCHEMA_VERSION,
  TOPIC_SELECTION_V1B_N7_RUNTIME_CONTEXT_PROJECTION_SCHEMA_VERSION,
  TOPIC_SELECTION_V1B_N6_REFINEMENT_DELTA_DEBATE_ADMISSION_SCHEMA_VERSION,
  type TopicSelectionV1bN6GateFailureRetryContextProjection,
  type TopicSelectionV1bN4HarnessFrozenInputPayload,
  type TopicSelectionV1bN5HarnessFrozenInputPayload,
  type TopicSelectionV1bN5ToN6HandoffPayload,
  type TopicSelectionV1bN6HarnessFrozenInputPayload,
  type TopicSelectionV1bN6LoopbackTriageSupportPayload,
  type TopicSelectionV1bN6RuntimeContextProjection,
  type TopicSelectionV1bN6ToN7HandoffPayload,
  type TopicSelectionV1bN7HarnessFrozenInputPayload,
  type TopicSelectionV1bN7HarnessFeedbackFrozenInputPayload,
  type TopicSelectionV1bN7HarnessRefinementFrozenInputPayload,
  type TopicSelectionV1bN7HarnessReviewedRefinementFrozenInputPayload,
  type TopicSelectionV1bN6RefinementDeltaDebateAdmissionPayload,
  type TopicSelectionV1bN9QuestionRefinementPayload,
  type TopicSelectionV1bN7RuntimeContextProjection,
  type TopicSelectionV1bN7ToN8HandoffPayload,
  type TopicSelectionV1bN7ToN8TopicQuestionContractContextProjection,
  type TopicSelectionV1bN7ToN6FailedTrialLoopbackContextProjection,
  type TopicSelectionV1bCandidateGroupingSupportPayload,
  type TopicSelectionV1bN8DebateAdmissionReviewSupportPayload,
  type TopicSelectionV1bN8DebateTriggerThresholds,
  type TopicSelectionV1bN8FailedTrialSynthesisSupportPayload,
  type TopicSelectionV1bN8HarnessFrozenInputPayload,
  type TopicSelectionV1bN8ToN7FeedbackPayload,
  type TopicSelectionV1bN8ToN9HandoffPayload,
  type TopicSelectionV1bN9HarnessFrozenInputPayload,
  type TopicSelectionV1bN9ToN7RefinementHandoffPayload,
  type TopicSelectionV1bN9ToN10HandoffPayload,
  type TopicSelectionV1bN10HarnessFrozenInputPayload,
  type TopicSelectionV1bN10ToN11HandoffPayload,
  type TopicSelectionV1bN11HarnessFrozenInputPayload,
  type TopicSelectionV1bAcceptedConstraintProfilePayload,
  type TopicSelectionV1bAcceptedSliceSelectionPayload,
  type TopicSelectionV1bResearchSliceOptionSetDraftPayload,
  type TopicSelectionV1bTopicValueAssessmentDraftPayload,
  type TopicSelectionV1bTopicQuestionCandidateSetDraftPayload,
  type TopicSelectionV1bWorkflowHarnessHashes,
  type TopicSelectionV1bWorkflowHarnessHandoff,
  type TopicSelectionV1bWorkflowHarnessHandoffKind,
  type TopicSelectionV1bWorkflowHarnessHandoffPayload,
  type TopicSelectionV1bWorkflowHarnessNodeId,
  type TopicSelectionV1bWorkflowHarnessNodePolicy,
  type TopicSelectionV1bWorkflowHarnessReplayIdentity,
  type TopicSelectionV1bWorkflowHarnessProfileId,
  type TopicSelectionV1bWorkflowHarnessRouteDecision,
  type TopicSelectionV1bWorkflowHarnessGateStatus,
  type TopicSelectionV1bWorkflowHarnessFailureClass,
  type TopicSelectionV1bWorkflowHarnessRunRequest,
  type TopicSelectionV1bWorkflowHarnessRunResult,
  type TopicSelectionV1bWorkflowHarnessSemanticSupportArtifactRef,
  type TopicSelectionV1bWorkflowHarnessSemanticSupportSlotSpec,
  type TopicSelectionV1bWorkflowHarnessTracePayload,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1b-workflow-harness-contracts';
import type { TopicSelectionEvidenceMapRepository } from '../repositories/topic-selection-evidence-map.repository.js';
import type { TopicSelectionNeedValidationRepository } from '../repositories/topic-selection-need-validation.repository.js';
import type { TopicSelectionRecheckRiskMemoryRepository } from '../repositories/topic-selection-recheck-risk-memory.repository.js';
import type { TopicSelectionSearchResourceRepository } from '../repositories/topic-selection-search-resource.repository.js';
import type { TopicSelectionV1bIntakeRepository } from '../repositories/topic-selection-v1b-intake.repository.js';
import type { TopicSelectionV1bResearchSliceRepository } from '../repositories/topic-selection-v1b-research-slice.repository.js';
import type { TopicSelectionV1bTopicQuestionRepository } from '../repositories/topic-selection-v1b-topic-question.repository.js';
import type { TopicSelectionV1bValueAssessmentRepository } from '../repositories/topic-selection-v1b-value-assessment.repository.js';
import type { TopicSelectionV1bTopicPackageRepository } from '../repositories/topic-selection-v1b-topic-package.repository.js';
import { AppError } from '../errors/app-error.js';
import { TopicSelectionControlPlaneService } from './topic-selection-control-plane-service.js';
import type { TopicSelectionResearchCheckpointService } from './topic-selection-research-checkpoint-service.js';
import {
  computeDecisionMemoryDedupWarnings,
  resolveDecisionMemoryPacketFromSourceRefs,
  type ResolvedTopicSelectionDecisionMemoryPacket,
} from './topic-selection-decision-memory-projection-service.js';
import { assertTopicSelectionAcceptedRiskUsableForTarget } from './topic-selection-recheck-risk-memory-service.js';
import {
  type TopicSelectionResolvedModelProfile,
  TopicSelectionModelProfileRegistryService,
} from './topic-selection-model-profile-registry-service.js';
import {
  TopicSelectionV1bN6DraftAdmissionService,
  type TopicSelectionV1bN6DraftAdmissionExpectedIdentity,
} from './topic-selection-v1b-n6-draft-admission-service.js';
import {
  TopicSelectionV1bN6DraftRuntimeService,
  type TopicSelectionV1bN6DraftGenerationMode,
} from './topic-selection-v1b-n6-draft-runtime-service.js';
import {
  TopicSelectionV1bN4ResearchSliceAdmissionService,
  type TopicSelectionV1bN4ResearchSliceAdmissionExpectedIdentity,
} from './topic-selection-v1b-n4-research-slice-admission-service.js';
import { TopicSelectionV1bN4ResearchSliceRuntimeService } from './topic-selection-v1b-n4-research-slice-runtime-service.js';
import type { TopicSelectionCodexAssistedAgentOutput } from './topic-selection-agent-orchestrator-service.js';
import {
  TopicSelectionV1bEarlySemanticSupportAdmissionService,
  type TopicSelectionV1bEarlySemanticSupportSlotId,
} from './topic-selection-v1b-early-semantic-support-admission-service.js';
import {
  TopicSelectionV1bEarlySemanticSupportRuntimeService,
  type TopicSelectionV1bEarlySemanticSupportPayload,
  type TopicSelectionV1bIntakeReadinessClassificationSupportPayload,
} from './topic-selection-v1b-early-semantic-support-runtime-service.js';
import {
  TopicSelectionV1bN6DivergentDebateRuntimeService,
  type GenerateTopicSelectionV1bN6DivergentDebateInput,
} from './topic-selection-v1b-n6-divergent-debate-runtime-service.js';
import { TopicSelectionV1bN6LoopbackTriageAdmissionService } from './topic-selection-v1b-n6-loopback-triage-admission-service.js';
import { TopicSelectionV1bN6LoopbackTriageRuntimeService } from './topic-selection-v1b-n6-loopback-triage-runtime-service.js';
import {
  TopicSelectionV1bN7SupportAdmissionService,
  type TopicSelectionV1bN7SupportSlotId,
} from './topic-selection-v1b-n7-support-admission-service.js';
import { TopicSelectionV1bN7SupportRuntimeService } from './topic-selection-v1b-n7-support-runtime-service.js';
import {
  TopicSelectionV1bN8ValueAssessmentAdmissionService,
  type TopicSelectionV1bN8ValueAssessmentAdmissionExpectedIdentity,
} from './topic-selection-v1b-n8-value-assessment-admission-service.js';
import { TopicSelectionV1bN8ValueAssessmentRuntimeService } from './topic-selection-v1b-n8-value-assessment-runtime-service.js';
import { classifyTopicSelectionV1bRefinementDelta, topicSelectionV1bRefinementBaseline } from './topic-selection-v1b-refinement-delta-service.js';
import { TopicSelectionRiskFindingService } from './topic-selection-risk-finding-service.js';
import {
  canonicalHash,
  hashN5DecisionAuthority,
  hashN5ResearchSliceAuthority,
  hashN6CandidateAuthority,
  hashN7TopicQuestionAuthority,
  hashN7ContractAuthority,
  hashN7AnswerabilityPlanAuthority,
  hashN8ValueAssessmentAuthority,
  hashN8ValueReasoningMemoAuthority,
  hashN9DispositionAuthority,
  hashN10PackageAuthority,
  hashN10V1cInputBundleAuthority,
  hashResearchSliceOptionAuthority as sharedHashResearchSliceOptionAuthority,
  hashV1bFrozenInput,
  hashV1bToV1cBundle,
} from './topic-selection-v1b-harness-authority-hash.js';
import {
  uniqueIssues,
  uniqueRefs,
  uniqueStrings,
} from './topic-selection-v1b-harness-dedup-utils.js';
import {
  bundleRef as buildBundleRef,
  flattenEvidenceRoleBundle,
  n5ArtifactRefs,
  n6CandidateEvidenceRefs,
  n8DraftRefs,
  optionRef as buildOptionRef,
  optionSetRef as buildOptionSetRef,
  profileRef as buildProfileRef,
  readinessRef as buildReadinessRef,
  snapshotRef as buildSnapshotRef,
  v1aBundleSourceRefs,
} from './topic-selection-v1b-harness-ref-builders.js';
import {
  HASH_PATTERN,
  buildRef,
  isRecord,
  recordString,
} from './topic-selection-v1b-harness-pure-utils.js';
import {
  isFunctionalRefArray,
  isHandoffArtifactPayload,
  isHighRiskDraft,
  isHighRiskOption,
  isHumanActor,
  isHumanDecisionRef,
  isN3ReadinessClassificationSupportPayload,
  isN5ToN6HandoffArtifactPayload,
  isN6QuestionFrameDraft,
  isN6ToN7HandoffArtifactPayload,
  isN7CandidateGroupingSupportPayload,
  isN7DebateAdmissionSupportPayload,
  isN7FailedTrialSynthesisSupportPayload,
  isN8ToN7FeedbackPayload,
  isN8ValueDimensionScore,
  isN8ValueGateResult,
  isSpecificQuestion,
  isStringArray,
} from './topic-selection-v1b-harness-predicates.js';
import {
  acceptedConstraintProfilePayloadIsValid,
  acceptedSliceSelectionPayloadIsValid,
  parseN1Payload,
  parseN2Payload,
  parseN3Payload,
  parseN4Payload,
  parseN5Payload,
  parseN6Payload,
  parseN7Payload,
  parseN8Payload,
  parseN9Payload,
  parseN10Payload,
  parseN11Payload,
} from './topic-selection-v1b-harness-parsers.js';
import {
  blocker,
  warning,
  refsEqual,
  refKey,
  versionFromId,
  nodeAttemptRef,
  firstDuplicate,
  effectiveRunMode,
  requiredModelLikeSlot,
} from './topic-selection-v1b-harness-gate-utils.js';
import {
  assertResult,
  assertNonEmpty,
  assertOptionalStringId,
  assertOptionalRunMode,
  assertFunctionalRef,
  assertActorRef,
  assertHash,
  assertOptionalHash,
  assertSourceHashMap,
  assertRuntimeVerifiedSupportArtifact,
} from './topic-selection-v1b-harness-asserts.js';
import {
  buildHandoff,
  routeTargetNode,
} from './topic-selection-v1b-harness-route-handoff.js';
import {
  hashProfileAuthority,
  hashReadinessAuthority,
  hashSnapshotAuthority,
  missingConstraintCodes as buildMissingConstraintCodes,
  profileParkReason,
  readinessBlockers,
  readinessRecommendation,
  riskCoversRecheck,
} from './topic-selection-v1b-harness-intake-readiness.js';
import {
  defaultN5Loopback,
  defaultRejectedReasons,
  humanReviewReason,
  n5CodexDelegationBlocker,
  n5CreatedBy,
  n5NonSelectGateBlocker,
  n5OptionSetLineageHashes,
  n5OptionSetStatusForNonSelectDecision,
  n5SelectedOption,
  valueAssessmentInputs,
} from './topic-selection-v1b-harness-n5.js';
import {
  extractN6DraftPayload,
  isN6CandidateDraft,
  isN6LoopbackTriageSupportPayload,
  missingN6TraceabilityEvidenceRoles,
  n6FalsificationConditionWeak,
  n6HandoffPayloadMatches,
  n6LoopbackReasonCodes,
  n6LoopbackRouteTargetNode,
  n6LoopbackTriagePolicyBlocker,
  n6LoopbackTriageRuntimeAuditDrift,
  n6NonSelectedPortfolioBlocker,
  n6RuntimeAuditDrift,
  n6SelectedPortfolioBlocker,
} from './topic-selection-v1b-harness-n6.js';
import {
  aligns,
  buildN4PlanningInput,
  explicitClaimCeilingViolations,
  extractN4DraftPayload,
  n4DraftGateBlocker,
  n4LineageBlocker,
  n4NonSelectedPortfolioBlocker,
  n4RuntimeAuditDrift,
  n4SelectedPortfolioBlocker,
} from './topic-selection-v1b-harness-n4.js';
import {
  n7CandidateAdmissionBlocker,
  n7FailedCandidateIdsFromCurrentState,
  n7FrameClaimCeiling,
  n7FrameStringArray,
  n7HardGateResults,
  n7PayloadMatchesN6Handoff,
  n7RejectedCandidateReasons,
  n7RequiredEvidenceCategories,
  n7RuntimeAuditDrift,
} from './topic-selection-v1b-harness-n7.js';
import {
  extractN8DraftPayload,
  n8PayloadMatchesN7Handoff,
  n8QualityFlags,
  n8ResearchSliceSnapshot,
  n8RuntimeAuditDrift,
} from './topic-selection-v1b-harness-n8.js';
import {
  earlyRuntimeAuditDrift,
  isRegistryExecutionMode,
  legacyValueVerdict,
  n10CarryForwardCodes,
  n10Narrative,
  n10NarrativeQualityCodes,
  n10Warnings,
  n1MetadataBlocker,
  n2CodexDelegationBlocker,
  n2CreatedBy,
  pushRefMismatchIssue,
} from './topic-selection-v1b-harness-node-misc.js';

const ALLOWED_REQUEST_KEYS = new Set([
  'schema_version',
  'workspace_id',
  'title_card_id',
  'workflow_run_id',
  'node_attempt_id',
  'node_id',
  'attempt_family_key',
  'policy_version',
  'frozen_input',
  'run_mode',
  'profile_id',
  'execution_spec',
  'cli_support_slots',
  'semantic_artifacts',
  'operator_debate_request',
  'actor',
  'created_by',
]);

type HashContext = {
  frozenInputHash: string;
  executionSpecHash: string;
  semanticArtifactHash: string | null;
  runtimeAdmissionHash: string | null;
  attemptFamilyKey: string;
  nodeReplayKey: string;
};

type RuntimeAdmissionResult = {
  runtimeAdmissionHash: string | null;
  blocker: {
    code: string;
    message: string;
  } | null;
};

type ReplayLookup = {
  exact: TopicSelectionV1bWorkflowHarnessRunResult | null;
  driftBlocker: {
    code: string;
    message: string;
  } | null;
};

type ReplayDriftField =
  | 'attempt_family_key'
  | 'execution_spec_hash'
  | 'frozen_input_hash'
  | 'policy_version'
  | 'runtime_admission_hash'
  | 'semantic_artifact_hash';

type IdFactory = (prefix: string) => string;

type HarnessRunnerDependencies = {
  v1bIntakeRepository?: TopicSelectionV1bIntakeRepository;
  needValidationRepository?: TopicSelectionNeedValidationRepository;
  evidenceMapRepository?: TopicSelectionEvidenceMapRepository;
  searchResourceRepository?: TopicSelectionSearchResourceRepository;
  recheckRiskMemoryRepository?: TopicSelectionRecheckRiskMemoryRepository;
  researchSliceRepository?: TopicSelectionV1bResearchSliceRepository;
  topicQuestionRepository?: TopicSelectionV1bTopicQuestionRepository;
  valueAssessmentRepository?: TopicSelectionV1bValueAssessmentRepository;
  topicPackageRepository?: TopicSelectionV1bTopicPackageRepository;
  researchCheckpointService?: TopicSelectionResearchCheckpointService;
};

type RecheckResolution = {
  missing_recheck_refs: TopicSelectionFunctionalRef[];
  open_recheck_requests: TopicSelectionSearchPlanRecheckRequestRecord[];
};

type TraceRefResolution = {
  invalid_trace_refs: TopicSelectionFunctionalRef[];
  missing_trace_refs: TopicSelectionFunctionalRef[];
  trace_snapshots: TopicSelectionTraceSnapshotRecord[];
};

type RunnerPersistInput = {
  valueAdmission?: N8ValueAdmissionProjectionV2;
  valueSourceRequest?: TopicSelectionV1bWorkflowHarnessRunRequest;
  gateStatus: TopicSelectionV1bWorkflowHarnessGateStatus;
  failureClass: TopicSelectionV1bWorkflowHarnessFailureClass | null;
  routeDecision: TopicSelectionV1bWorkflowHarnessRouteDecision;
  authorityRef: TopicSelectionFunctionalRef | null;
  additionalAuthorityRefs?: TopicSelectionFunctionalRef[];
  authorityHash: string | null;
  handoff: TopicSelectionV1bWorkflowHarnessHandoff | null;
  handoffHash: string | null;
  blockers: TopicSelectionGateIssue[];
  warnings: TopicSelectionGateIssue[];
  sourceRef: TopicSelectionFunctionalRef;
  targetRef: TopicSelectionFunctionalRef;
  requiredActions?: string[];
  acceptedRiskRefs?: TopicSelectionFunctionalRef[];
  transitionKey: string;
  tracePhase: string;
  tracePayload?: Record<string, unknown>;
  runtimeContextProjection?: {
    build: (input: {
      handoffRef: TopicSelectionFunctionalRef | null;
      inputSnapshotId: string;
    }) => TopicSelectionV1bN6RuntimeContextProjection | TopicSelectionV1bN7RuntimeContextProjection;
  };
  loopbackTargetCode?: string | null;
  routeTargetNodeId?: TopicSelectionV1bWorkflowHarnessNodeId | null;
  errorCode?: string | null;
  errorMessage?: string | null;
};

type PreparedAdmittedControlPlane = {
  createdBy: TopicSelectionActorType;
  gate: TopicSelectionReadinessGateResultRecord;
  gateResultRef: TopicSelectionFunctionalRef;
  handoffArtifact: TopicSelectionArtifactRefRecord | null;
  handoffRef: TopicSelectionFunctionalRef | null;
  inputSnapshot: TopicSelectionInputSnapshotRecord;
  runtimeContextProjectionArtifact: TopicSelectionArtifactRefRecord | null;
  runtimeContextProjectionHash: string | null;
  runtimeContextProjectionRef: TopicSelectionFunctionalRef | null;
};

type N4ValidatedOptionSet = {
  highRiskOptionCount: number;
  options: TopicSelectionResearchSliceOptionRecord[];
  qualityFlags: string[];
  recommendedOptionId: string | null;
  requiresHumanReview: boolean;
  warnings: TopicSelectionGateIssue[];
};

type N4DraftResolution = {
  artifactRefs: TopicSelectionFunctionalRef[];
  draft: TopicSelectionV1bResearchSliceOptionSetDraftPayload;
  draftHash: string;
  semanticArtifact: TopicSelectionV1bWorkflowHarnessSemanticSupportArtifactRef;
};

type N4PreparedContext = {
  payload: TopicSelectionV1bN4HarnessFrozenInputPayload;
  snapshot: TopicSelectionV1bIntakeSnapshotRecord;
  profile: TopicSelectionResearchConstraintProfileRecord;
  readiness: TopicSelectionV1bIntakeReadinessAssessmentRecord;
  snapshotHash: string;
  profileHash: string;
  readinessHash: string;
  planningInput: TopicSelectionV1bResearchSlicePlanningInput;
};

type N5LoadedOptionSet = {
  optionSet: TopicSelectionResearchSliceOptionSetRecord;
  options: TopicSelectionResearchSliceOptionRecord[];
  planRun: TopicSelectionPlanResearchSliceRunRecord;
};

type N6LoadedContext = {
  assumptions: TopicSelectionResearchSliceAssumptionRecord[];
  boundaries: TopicSelectionResearchSliceBoundaryRecord[];
  evidenceRefs: TopicSelectionResearchSliceEvidenceRefRecord[];
  optionSet: TopicSelectionResearchSliceOptionSetRecord;
  researchSlice: TopicSelectionResearchSliceRecord;
  selectedOption: TopicSelectionResearchSliceOptionRecord;
  selectionDecision: TopicSelectionSliceSelectionDecisionRecord;
};

type N6DraftResolution = {
  artifactRefs: TopicSelectionFunctionalRef[];
  draft: TopicSelectionV1bTopicQuestionCandidateSetDraftPayload;
  draftHash: string;
  semanticArtifact: TopicSelectionV1bWorkflowHarnessSemanticSupportArtifactRef;
};

type N6LoopbackTriageResolution = {
  artifact: TopicSelectionV1bWorkflowHarnessSemanticSupportArtifactRef;
  payload: TopicSelectionV1bN6LoopbackTriageSupportPayload;
  payloadHash: string;
} | null;

type N6LoopbackPlan = {
  affectedRefs: TopicSelectionFunctionalRef[];
  debateEscalation: TopicSelectionV1bN6LoopbackTriageSupportPayload['debate_escalation'];
  failureScope: TopicSelectionV1bN6LoopbackTriageSupportPayload['failure_scope'];
  loopbackTargetCode: TopicSelectionV1bN6LoopbackTriageSupportPayload['loopback_target_code'];
  rationale: string;
  reasonCodes: string[];
  regenerationHints: string[];
  routeTargetNodeId: TopicSelectionV1bWorkflowHarnessNodeId;
  triageArtifact: TopicSelectionV1bWorkflowHarnessSemanticSupportArtifactRef | null;
  triagePayloadHash: string | null;
  upstreamRollback: TopicSelectionV1bN6LoopbackTriageSupportPayload['upstream_rollback'];
};

type N6CandidateValidationResult = {
  admissibleCandidateHashes: string[];
  admissibleCandidateRefs: TopicSelectionFunctionalRef[];
  blockedCandidateContexts: Record<string, unknown>[];
  candidateHashes: string[];
  candidateRefs: TopicSelectionFunctionalRef[];
  candidates: TopicSelectionTopicQuestionCandidateRecord[];
  candidateSet: TopicSelectionTopicQuestionCandidateSetRecord;
  questionFrame: TopicSelectionQuestionFrameRecord;
  qualityFlags: string[];
  recommendedCandidateIds: string[];
  warnings: TopicSelectionGateIssue[];
};

type N7LoadedContext = {
  candidateSet: TopicSelectionTopicQuestionCandidateSetRecord;
  candidates: TopicSelectionTopicQuestionCandidateRecord[];
  frame: TopicSelectionQuestionFrameRecord;
  run: TopicSelectionFormTopicQuestionRunRecord;
  n6Handoff: TopicSelectionV1bWorkflowHarnessHandoff;
  feedback: TopicSelectionV1bN8ToN7FeedbackPayload | null;
  refinement: {
    disposition: TopicSelectionValueDispositionDecisionRecord;
    previousContract: TopicSelectionTopicQuestionContractRecord;
    previousQuestion: TopicSelectionTopicQuestionRecord;
    previousDecision: TopicSelectionTopicQuestionSelectionDecisionRecord;
    previousAnswerabilityPlan: TopicSelectionTopicQuestionAnswerabilityPlanRecord;
  } | null;
  reviewedRefinement: {
    currentContract: TopicSelectionTopicQuestionContractRecord;
    currentQuestion: TopicSelectionTopicQuestionRecord;
    currentAnswerabilityPlan: TopicSelectionTopicQuestionAnswerabilityPlanRecord;
    previousContract: TopicSelectionTopicQuestionContractRecord;
    previousAnswerabilityPlan: TopicSelectionTopicQuestionAnswerabilityPlanRecord;
    currentHandoff: TopicSelectionV1bWorkflowHarnessHandoff;
  } | null;
};

type N7SupportContext = {
  grouping: {
    artifact: TopicSelectionV1bWorkflowHarnessSemanticSupportArtifactRef;
    payload: TopicSelectionV1bCandidateGroupingSupportPayload;
    payloadHash: string;
  } | null;
  debateAdmission: {
    artifact: TopicSelectionV1bWorkflowHarnessSemanticSupportArtifactRef;
    payload: TopicSelectionV1bN8DebateAdmissionReviewSupportPayload;
    payloadHash: string;
  } | null;
  failedTrialSynthesis: {
    artifact: TopicSelectionV1bWorkflowHarnessSemanticSupportArtifactRef;
    payload: TopicSelectionV1bN8FailedTrialSynthesisSupportPayload;
    payloadHash: string;
  } | null;
  deltaAdmission: {
    artifact: TopicSelectionV1bWorkflowHarnessSemanticSupportArtifactRef;
    payload: TopicSelectionV1bN6RefinementDeltaDebateAdmissionPayload;
    payloadHash: string;
  } | null;
};

type N7CandidateChoice = {
  candidate: TopicSelectionTopicQuestionCandidateRecord;
  candidateHash: string;
  priorityOrder: string[];
  failedCandidateIds: string[];
  routeNote: string;
};

type N8LoadedContext = {
  answerabilityPlan: TopicSelectionTopicQuestionAnswerabilityPlanRecord;
  assumptionRefs: TopicSelectionTopicQuestionAssumptionRefRecord[];
  boundaryRefs: TopicSelectionTopicQuestionBoundaryRefRecord[];
  candidate: TopicSelectionTopicQuestionCandidateRecord;
  candidateSet: TopicSelectionTopicQuestionCandidateSetRecord;
  contract: TopicSelectionTopicQuestionContractRecord;
  evidenceRefs: TopicSelectionTopicQuestionEvidenceRefRecord[];
  falsificationConditions: TopicSelectionTopicQuestionFalsificationConditionRecord[];
  needRefs: TopicSelectionTopicQuestionNeedRefRecord[];
  n7Handoff: TopicSelectionV1bWorkflowHarnessHandoff;
  question: TopicSelectionTopicQuestionRecord;
  researchSlice: TopicSelectionResearchSliceRecord;
  selectionDecision: TopicSelectionTopicQuestionSelectionDecisionRecord;
};

/** Database collections are unordered; preserve semantic arrays inside contracts/plans verbatim. */
function n8FrozenDomain(loaded: N8LoadedContext) {
  const { n7Handoff: _handoff, ...domain } = loaded;
  const ordered = <T>(rows: readonly T[]) => [...rows].sort((a, b) => stableStringify(a).localeCompare(stableStringify(b)));
  return { ...domain, assumptionRefs: ordered(domain.assumptionRefs), boundaryRefs: ordered(domain.boundaryRefs),
    evidenceRefs: ordered(domain.evidenceRefs), needRefs: ordered(domain.needRefs), falsificationConditions: ordered(domain.falsificationConditions) };
}

type N8DraftResolution = {
  artifactRefs: TopicSelectionFunctionalRef[];
  draft: TopicSelectionV1bTopicValueAssessmentDraftPayload;
  draftHash: string;
  semanticArtifact: TopicSelectionV1bWorkflowHarnessSemanticSupportArtifactRef;
};

type N9LoadedContext = {
  valueAdmission: N8ValueAdmissionProjectionV2;
  assessment: TopicSelectionTopicValueAssessmentRecord;
  evidenceRefs: TopicSelectionTopicValueEvidenceRefRecord[];
  inputSnapshot: TopicSelectionTopicValueAssessmentInputSnapshotRecord;
  memo: TopicSelectionValueReasoningMemoRecord;
  n8Handoff: TopicSelectionV1bWorkflowHarnessHandoff;
};

type N10LoadedContext = {
  decision: TopicSelectionValueDispositionDecisionRecord;
  n9Handoff: TopicSelectionV1bWorkflowHarnessHandoff;
};

type N11LoadedContext = {
  bundle: TopicSelectionV1bToV1cInputBundleRecord;
  n10Handoff: TopicSelectionV1bWorkflowHarnessHandoff;
  packageRecord: TopicSelectionTopicPackageRecord;
};

type N6KnownContext = {
  assumptionRefKeys: Set<string>;
  boundaryRefKeys: Set<string>;
  claimCeiling: string;
  evidenceRefKeys: Set<string>;
  sourceRefKeys: Set<string>;
  targetCommunity: string;
  validatedNeedRefKey: string;
};

type InheritedConstraints = {
  claim_ceiling: string;
  non_goals: string[];
};

const ACTOR_TYPE_SET = new Set<string>(TOPIC_SELECTION_ACTOR_TYPES);
const SEMANTIC_ARTIFACT_EXECUTION_MODE_SET = new Set<string>(
  TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_SEMANTIC_EXECUTION_MODES.filter((mode) => mode !== 'none'),
);
const SEMANTIC_ALLOWED_EFFECT_SET = new Set<string>(TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_SEMANTIC_ALLOWED_EFFECTS);
const SEMANTIC_SLOT_ID_SET = new Set<string>(TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_SEMANTIC_SLOT_IDS);
const NATIVE_HISTORY_NODE_IDS = new Set<string>([
  'topic-selection.v1b.generate-topic-question-candidates.v1',
  'topic-selection.v1b.assess-topic-value.v1', 'topic-selection.v1b.decide-value-disposition.v1',
  'topic-selection.v1b.create-draft-topic-package.v1', 'topic-selection.v1b.publish-v1c-input-bundle.v1',
]);
const RUNTIME_PROVENANCE_CLASS_SET = new Set<string>(
  TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_RUNTIME_PROVENANCE_CLASSES,
);

/**
 * T-123 Phase 3 (D2) — deterministic T1 borderline / T3 dimension-conflict debate
 * triggers. Pure code over node-policy thresholds (provisional values, DP-3.3); no
 * engine. Exported for direct boundary-value unit testing.
 */
export function computeTopicSelectionV1bN8DebateTriggers(
  draft: {
    total_score: number;
    confidence: number;
    dimension_scores: ReadonlyArray<{ dimension_key: string; score: number }>;
  },
  thresholds: TopicSelectionV1bN8DebateTriggerThresholds | null,
): Array<{ code: string; message: string }> {
  if (!thresholds) {
    return [];
  }
  const issues: Array<{ code: string; message: string }> = [];
  const t1Band = draft.total_score >= thresholds.t1_total_score_min
    && draft.total_score < thresholds.t1_total_score_max_exclusive;
  const t1Confidence = draft.confidence < thresholds.t1_confidence_min;
  if (t1Band || t1Confidence) {
    issues.push({
      code: 'N8_VALUE_BORDERLINE_DEBATE_TRIGGER',
      message: `N8 value signal is borderline (total_score=${draft.total_score}, confidence=${draft.confidence}); bounded debate re-assessment is required (T1).`,
    });
  }
  // T3 keeps its diagnostic routing band. Neither this band nor T1 decides scientific admission.
  const t3Admissible = draft.total_score >= thresholds.t3_total_score_min;
  const scores = draft.dimension_scores.map((score) => score.score);
  const spread = scores.length > 0 ? Math.max(...scores) - Math.min(...scores) : 0;
  const weakDimension = t3Admissible
    ? draft.dimension_scores.find((score) => score.score < thresholds.t3_single_dimension_floor)
    : undefined;
  if (t3Admissible && (spread >= thresholds.t3_dimension_spread_min || weakDimension)) {
    issues.push({
      code: 'N8_DIMENSION_CONFLICT_DEBATE_TRIGGER',
      message: `N8 dimension scores conflict (spread=${spread}${weakDimension ? `, ${weakDimension.dimension_key}=${weakDimension.score}` : ''}); bounded debate re-assessment is required (T3).`,
    });
  }
  return issues;
}

export class TopicSelectionV1bWorkflowHarnessService {
  private readonly idFactory: IdFactory;
  private readonly now: () => string;
  private readonly modelProfileRegistry: TopicSelectionModelProfileRegistryService;
  private readonly n4ResearchSliceAdmission = new TopicSelectionV1bN4ResearchSliceAdmissionService();
  private readonly n4ResearchSliceRuntime: TopicSelectionV1bN4ResearchSliceRuntimeService;
  private readonly earlySemanticSupportAdmission = new TopicSelectionV1bEarlySemanticSupportAdmissionService();
  private readonly earlySemanticSupportRuntime: TopicSelectionV1bEarlySemanticSupportRuntimeService;
  private readonly n6DraftAdmission = new TopicSelectionV1bN6DraftAdmissionService();
  private readonly n6DraftRuntime: TopicSelectionV1bN6DraftRuntimeService;
  private readonly n6DebateRuntime: TopicSelectionV1bN6DivergentDebateRuntimeService;
  private readonly n6LoopbackTriageAdmission = new TopicSelectionV1bN6LoopbackTriageAdmissionService();
  private readonly n6LoopbackTriageRuntime: TopicSelectionV1bN6LoopbackTriageRuntimeService;
  private readonly n7SupportAdmission = new TopicSelectionV1bN7SupportAdmissionService();
  private readonly n7SupportRuntime: TopicSelectionV1bN7SupportRuntimeService;
  private readonly n8ValueAssessmentAdmission = new TopicSelectionV1bN8ValueAssessmentAdmissionService();
  private readonly n8ValueAssessmentRuntime: TopicSelectionV1bN8ValueAssessmentRuntimeService;
  private readonly n8DebateRuntime: TopicSelectionV1bN8BoundedDebateRuntimeService;
  private readonly runnerDependencies: HarnessRunnerDependencies;
  private readonly evidencePacketResolver: Pick<TopicSelectionResearchEvidencePacketService, 'resolve'> | undefined;

  constructor(
    private readonly controlPlane: TopicSelectionControlPlaneService,
    options: {
      idFactory?: IdFactory;
      now?: () => string;
      modelProfileRegistry?: TopicSelectionModelProfileRegistryService;
      agentOrchestrator?: TopicSelectionAgentOrchestratorService;
      runnerDependencies?: HarnessRunnerDependencies;
      evidencePacketResolver?: Pick<TopicSelectionResearchEvidencePacketService, 'resolve'>;
    } = {},
  ) {
    this.idFactory = options.idFactory ?? ((prefix) => `${prefix}_${crypto.randomUUID()}`);
    this.now = options.now ?? (() => new Date().toISOString());
    this.modelProfileRegistry = options.modelProfileRegistry ?? new TopicSelectionModelProfileRegistryService();
    this.n4ResearchSliceRuntime = new TopicSelectionV1bN4ResearchSliceRuntimeService(controlPlane, {
      resolveResearchContext: request => this.resolveCodexResearchContext(request),
      agentOrchestrator: options.agentOrchestrator,
      modelProfileRegistry: this.modelProfileRegistry,
    });
    this.earlySemanticSupportRuntime = new TopicSelectionV1bEarlySemanticSupportRuntimeService(controlPlane, {
      resolveResearchContext: request => this.resolveEarlyCliResearchContext(request),
      agentOrchestrator: options.agentOrchestrator,
      modelProfileRegistry: this.modelProfileRegistry,
    });
    this.n6DraftRuntime = new TopicSelectionV1bN6DraftRuntimeService(controlPlane, {
      agentOrchestrator: options.agentOrchestrator,
      modelProfileRegistry: this.modelProfileRegistry,
    });
    this.n6DebateRuntime = new TopicSelectionV1bN6DivergentDebateRuntimeService(controlPlane, {
      agentOrchestrator: options.agentOrchestrator,
      modelProfileRegistry: this.modelProfileRegistry, singleAgentRuntime: this.n6DraftRuntime,
      resolveResearchContext: request => this.resolveCodexResearchContext(request),
    });
    this.n6LoopbackTriageRuntime = new TopicSelectionV1bN6LoopbackTriageRuntimeService(controlPlane, {
      resolveResearchContext: request => this.resolveCodexResearchContext(request),
      agentOrchestrator: options.agentOrchestrator,
      modelProfileRegistry: this.modelProfileRegistry,
    });
    this.n7SupportRuntime = new TopicSelectionV1bN7SupportRuntimeService(controlPlane, {
      resolveResearchContext: request => this.resolveCodexResearchContext(request),
      agentOrchestrator: options.agentOrchestrator,
      modelProfileRegistry: this.modelProfileRegistry,
    });
    this.n8ValueAssessmentRuntime = new TopicSelectionV1bN8ValueAssessmentRuntimeService(controlPlane, {
      resolveQuestionReview: request => this.resolveN8QuestionReview(request),
      resolveResearchContext: request => this.resolveN8ResearchContext(request),
      agentOrchestrator: options.agentOrchestrator,
      modelProfileRegistry: this.modelProfileRegistry,
    });
    this.n8DebateRuntime = new TopicSelectionV1bN8BoundedDebateRuntimeService(controlPlane, {
      agentOrchestrator: options.agentOrchestrator, modelProfileRegistry: this.modelProfileRegistry,
      singleAgentRuntime: this.n8ValueAssessmentRuntime,
      resolveResearchContext: request => this.resolveCodexResearchContext(request),
    });
    this.runnerDependencies = options.runnerDependencies ?? {};
    this.evidencePacketResolver = options.evidencePacketResolver;
  }

  getNodePolicies(): readonly TopicSelectionV1bWorkflowHarnessNodePolicy[] {
    return TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_NODE_POLICIES;
  }

  getNodePolicy(nodeId: TopicSelectionV1bWorkflowHarnessNodeId): TopicSelectionV1bWorkflowHarnessNodePolicy {
    const policy = TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_NODE_POLICIES.find((item) => item.node_id === nodeId);
    if (!policy) {
      throw new AppError(400, 'INVALID_PAYLOAD', `Unknown v1b workflow harness node_id: ${nodeId}.`);
    }
    return policy;
  }

  /** Unit1 source qualification only: no HTTP writer, value authority, handoff or advancement. */
  async prepareN8ValueAdmissionV2(input: {
    request: TopicSelectionV1bWorkflowHarnessRunRequest; draft_ref: TopicSelectionFunctionalRef;
  }) {
    const { projection, draft } = await this.resolveN8ValueSourceV2(input);
    const projectionHash = canonicalHash(projection);
    const snapshot = await this.controlPlane.compileInputSnapshot({
      input_snapshot_id: `n8_value_source_${projectionHash}`, workspace_id: input.request.workspace_id,
      title_card_id: projection.contract_ref.title_card_id, target_ref: projection.contract_ref,
      source_refs: [projection.contract_ref, projection.draft_ref, projection.n7_review.checkpoint_ref, projection.n7_review.decision_ref],
      policy_version: projection.policy_version_id, created_by: 'system',
      payload: { schema_version: 'n8_value_source_preparation@v2', value_admission: projection, projection_hash: projectionHash },
    });
    return readValueAdmissionPreparation(snapshot, draft);
  }

  /** Reuse requires the same live source; historical readback below never grants reuse. */
  async readN8ValueAdmissionV2(input: { request: TopicSelectionV1bWorkflowHarnessRunRequest; snapshot_id: string }) {
    const recorded = await this.readN8ValueAdmissionHistoryV2(input.snapshot_id);
    const current = await this.resolveN8ValueSourceV2({ request: input.request, draft_ref: recorded.projection.draft_ref });
    if (canonicalHash(current.projection) !== recorded.binding.projection_hash) {
      throw new AppError(409, 'VERSION_CONFLICT', 'Prepared N8 value source no longer matches the current native source.');
    }
    return recorded;
  }

  async readN8ValueAdmissionHistoryV2(snapshotId: string) {
    const snapshot = await this.controlPlane.getInputSnapshot(snapshotId);
    if (!snapshot) throw new AppError(409, 'VERSION_CONFLICT', 'N8 value source snapshot is missing.');
    const projection = readValueAdmissionProjection(snapshot.payload.value_admission);
    const artifact = await this.controlPlane.getArtifactRef(projection.draft_ref.ref_id);
    if (!artifact || artifact.checksum !== canonicalHash(artifact.payload) || artifact.checksum !== projection.draft_hash
      || artifact.title_card_id !== projection.contract_ref.title_card_id) {
      throw new AppError(409, 'VERSION_CONFLICT', 'N8 prepared draft is missing, outside its scope or drifted.');
    }
    return readValueAdmissionPreparation(snapshot, artifact.payload);
  }

  async resolveN8QuestionReview(request: TopicSelectionV1bWorkflowHarnessRunRequest) {
    this.assertRequest(request);
    if (request.node_id !== 'topic-selection.v1b.assess-topic-value.v1') throw new AppError(400, 'INVALID_PAYLOAD', 'N8 review requires N8.');
    const parsed = parseN8Payload(request.frozen_input.payload);
    if (!parsed.ok) throw new AppError(409, 'GATE_CONSTRAINT_FAILED', parsed.message);
    const loaded = await this.loadN8Context(request, parsed.value);
    if (!loaded.ok) throw new AppError(409, 'GATE_CONSTRAINT_FAILED', loaded.message);
    const lineage = this.n8LineageBlocker(parsed.value, loaded.value);
    if (lineage) throw new AppError(409, 'VERSION_CONFLICT', lineage.message);
    await this.assertN8QuestionCheckpoint(loaded.value);
    const review = await this.runnerDependencies.researchCheckpointService!.getQuestionReviewBinding(
      loaded.value.contract.title_card_id, parsed.value.topic_question_contract_ref);
    if (!review) throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'N8 requires exact native N7 v2 Human intent.');
    return review;
  }

  async resolveN8ResearchContext(request: TopicSelectionV1bWorkflowHarnessRunRequest): Promise<Record<string, unknown>> {
    await this.resolveN8QuestionReview(request);
    const parsed = parseN8Payload(request.frozen_input.payload);
    if (!parsed.ok) throw new AppError(409, 'GATE_CONSTRAINT_FAILED', parsed.message);
    const loaded = await this.loadN8Context(request, parsed.value);
    if (!loaded.ok) throw new AppError(409, 'GATE_CONSTRAINT_FAILED', loaded.message);
    const { n7Handoff } = loaded.value;
    const domain = n8FrozenDomain(loaded.value);
    const evidenceRefs = uniqueRefs(domain.evidenceRefs.map(row => row.evidence_ref)).sort((a, b) => refKey(a).localeCompare(refKey(b)));
    const packets = this.evidencePacketResolver ? await this.resolveCodexEvidencePackets(request, evidenceRefs, {
      query: domain.researchSlice.slice_statement, target_claim: domain.researchSlice.expected_claim,
    }) : [];
    return { frozen_domain: { ...domain, n7Handoff: { route_signal: n7Handoff.route_signal,
      warning_codes: n7Handoff.envelope.warning_codes, residual_risk_refs: n7Handoff.envelope.residual_risk_refs } },
      evidence_packets: packets, admissible_citation_refs: this.n8KnownRefs(loaded.value).sort((a, b) => refKey(a).localeCompare(refKey(b))),
      ...(this.evidencePacketResolver ? {} : { unavailable_evidence_body_refs: evidenceRefs }) };
  }

  private async issueN8ValueAdmission(request: TopicSelectionV1bWorkflowHarnessRunRequest, resolved: N8DraftResolution) {
    request = JSON.parse(JSON.stringify(request)) as TopicSelectionV1bWorkflowHarnessRunRequest;
    const artifact = JSON.parse(JSON.stringify(resolved.semanticArtifact)) as TopicSelectionV1bWorkflowHarnessSemanticSupportArtifactRef;
    if (!artifact.normalized_output_ref || !artifact.runtime_audit_ref || !artifact.runtime_audit_hash
      || !artifact.prompt_packet_hash || !['runtime_verified', 'debate_derived'].includes(artifact.runtime_provenance_class ?? '')) {
      throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Fresh value admission requires verified actual generation; preparation or fixture identity is insufficient.');
    }
    if (artifact.runtime_provenance_class === 'debate_derived') {
      const current = await this.n8ValueAssessmentRuntime.resolveSharedN8RuntimeContext(request);
      if (Object.entries(current.sourceHashes).some(([key, value]) => artifact.source_hashes[key] !== value)) {
        throw new AppError(409, 'VERSION_CONFLICT', 'Derived value draft research bodies, Human intent or decision memory drifted.');
      }
    }
    const prepared = await this.resolveN8ValueSourceV2({ request,
      draft_ref: { ...artifact.normalized_output_ref, version_id: TOPIC_SELECTION_VALUE_DRAFT_V2 } });
    const audit = await this.controlPlane.getArtifactRef(artifact.runtime_audit_ref.ref_id);
    const provenance = audit?.payload?.provenance;
    if (!isRecord(provenance) || audit!.checksum !== canonicalHash(audit!.payload)
      || audit!.checksum !== artifact.runtime_audit_hash || typeof provenance.prompt_template_id !== 'string'
      || typeof provenance.prompt_template_version !== 'string'
      || artifact.source_hashes.n7_question_review_hash !== canonicalHash(prepared.projection.n7_review)
      || !artifact.source_hashes.research_context_hash) {
      throw new AppError(409, 'VERSION_CONFLICT', 'Value producer audit or visible N7 Human intent drifted.');
    }
    const expectedTemplate = artifact.runtime_provenance_class === 'debate_derived'
      ? 'topic-selection.v1b.n8.bounded-micro-debate.runtime-role'
      : artifact.source_hashes.decision_memory_packet_hash
        ? 'topic-selection.v1b.n8.topic-value-assessment.runtime-draft.with-decision-memory'
        : 'topic-selection.v1b.n8.topic-value-assessment.runtime-draft';
    const template = defaultLlmConfig().getPrompt('topic-selection', expectedTemplate);
    if (provenance.prompt_template_id !== template.id || provenance.prompt_template_version !== template.version) {
      throw new AppError(409, 'VERSION_CONFLICT', 'Fresh value producer prompt identity is stale or mixed.');
    }
    return issueValueAdmissionProjection({ prepared: prepared.projection,
      prompt_identity: { template_id: template.id, template_version: template.version }, generation: {
        source_request_hash: canonicalHash(request), semantic_artifact_hash: canonicalHash(artifact),
        provenance_class: artifact.runtime_provenance_class as 'runtime_verified' | 'debate_derived',
        prompt_packet_hash: artifact.prompt_packet_hash, runtime_audit_ref: artifact.runtime_audit_ref,
        runtime_audit_hash: artifact.runtime_audit_hash, source_hashes_hash: canonicalHash(artifact.source_hashes),
      } });
  }

  /** Historical source read is immutable. Fresh consumers additionally reconstruct native currentness. */
  private async readN8ValueCompletion(assessment: TopicSelectionTopicValueAssessmentRecord, current: boolean) {
    const valueSnapshot = await this.runnerDependencies.valueAssessmentRepository?.findInputSnapshotById(assessment.topic_value_input_snapshot_id);
    if (!valueSnapshot?.control_plane_input_snapshot_id) throw new AppError(409, 'VERSION_CONFLICT', 'Value completion source is missing.');
    const snapshot = await this.controlPlane.getInputSnapshot(valueSnapshot.control_plane_input_snapshot_id);
    if (!snapshot) throw new AppError(409, 'VERSION_CONFLICT', 'Value completion snapshot is missing.');
    const projection = readValueAdmissionProjection(snapshot.payload.value_admission);
    assertValueAdmissionActionAvailable(valueAdmissionBinding(projection));
    const snapshotHash = canonicalHash({ context_policy_version_id: snapshot.context_policy_version_id ?? null,
      payload: snapshot.payload, permission_refs: snapshot.permission_refs, policy_version: snapshot.policy_version ?? null,
      source_refs: snapshot.source_refs, target_ref: snapshot.target_ref });
    const request = snapshot.payload.value_source_request as TopicSelectionV1bWorkflowHarnessRunRequest;
    this.assertRequest(request);
    if (!projection.generation_qualified || snapshot.snapshot_hash !== snapshotHash
      || snapshot.target_ref.ref_type !== 'topic_value_assessment' || snapshot.target_ref.ref_id !== assessment.topic_value_assessment_id
      || snapshot.title_card_id !== assessment.title_card_id || projection.contract_ref.ref_id !== assessment.topic_question_contract_id
      || canonicalHash(request) !== projection.generation.source_request_hash
      || snapshot.payload.authority_hash !== hashN8ValueAssessmentAuthority(assessment, valueAdmissionBinding(projection))) {
      throw new AppError(409, 'VERSION_CONFLICT', 'Value completion, authority or original source binding drifted.');
    }
    const originalInput = request.frozen_input.payload as unknown as TopicSelectionV1bN8HarnessFrozenInputPayload;
    if (valueSnapshot.snapshot_hash !== canonicalHash({ answerability_plan_hash: originalInput.answerability_plan_hash,
      contract_hash: originalInput.topic_question_contract_hash, evidence_ref_count: valueSnapshot.evidence_refs.length,
      n7_handoff_hash: originalInput.n7_handoff_hash, research_slice_hash: originalInput.selected_research_slice_hash })) {
      throw new AppError(409, 'VERSION_CONFLICT', 'Native value input snapshot identity drifted.');
    }
    const [rawDraft, memo] = await Promise.all([
      this.controlPlane.getArtifactRef(projection.draft_ref.ref_id),
      this.runnerDependencies.valueAssessmentRepository!.findReasoningMemoById(assessment.value_reasoning_memo_id),
    ]);
    const parsedDraft = readTopicValueAssessmentDraft(TOPIC_SELECTION_VALUE_DRAFT_V2, rawDraft?.payload);
    if (!rawDraft || !memo || rawDraft.checksum !== projection.draft_hash || canonicalHash(rawDraft.payload) !== projection.draft_hash
      || parsedDraft.version !== 'v2') throw new AppError(409, 'VERSION_CONFLICT', 'Original value draft or memo is missing or drifted.');
    assertValueBodiesMatchDraft(parsedDraft.draft, assessment, memo);
    const findingRefs = topicSelectionRiskFindingRefs(assessment.artifact_refs);
    const keys = (refs: TopicSelectionFunctionalRef[]) => canonicalHash(refs.map(refKey).sort());
    if (keys(findingRefs) !== keys(assessment.risk_finding_refs ?? []) || keys(findingRefs) !== keys(memo.risk_finding_refs ?? [])) {
      throw new AppError(409, 'VERSION_CONFLICT', 'Native value finding projections are incomplete or mixed.');
    }
    await new TopicSelectionRiskFindingService(this.controlPlane).assertN8FindingsV2({
      workspace_id: assessment.workspace_id, title_card_id: assessment.title_card_id,
      source_snapshot_ref: buildRef('topic_value_input_snapshot', valueSnapshot.topic_value_input_snapshot_id, valueSnapshot.title_card_id),
      source_snapshot_hash: valueSnapshot.snapshot_hash, source_ref: projection.contract_ref,
      draft: parsedDraft.draft, projection, refs: findingRefs,
    });
    const [run, gate] = await Promise.all([
      this.runnerDependencies.valueAssessmentRepository!.findAssessmentRunById(assessment.assess_topic_value_run_id),
      assessment.gate_result_id ? this.controlPlane.getReadinessGateResult(assessment.gate_result_id) : null,
    ]);
    if (!run || run.status !== 'succeeded' || run.topic_value_assessment_id !== assessment.topic_value_assessment_id
      || run.value_reasoning_memo_id !== memo.value_reasoning_memo_id || run.topic_value_input_snapshot_id !== valueSnapshot.topic_value_input_snapshot_id
      || run.input_snapshot_id !== snapshot.input_snapshot_id || run.gate_result_id !== assessment.gate_result_id
      || run.workflow_run_id !== request.workflow_run_id || run.title_card_id !== assessment.title_card_id
      || assessment.workflow_run_id !== request.workflow_run_id || memo.created_by_workflow_run_id !== request.workflow_run_id
      || !gate || gate.input_snapshot_id !== snapshot.input_snapshot_id || !['pass', 'pass_with_risk'].includes(gate.verdict)
      || !refsEqual(gate.target_ref, snapshot.target_ref)) throw new AppError(409, 'VERSION_CONFLICT', 'Native value run/gate/completion lineage drifted.');
    if (current) {
      this.assertRequest(request);
      const parsed = parseN8Payload(request.frozen_input.payload);
      if (!parsed.ok) throw new AppError(409, 'VERSION_CONFLICT', parsed.message);
      const resolved = await this.resolveN8DraftPayload(request, parsed.value);
      if (!resolved.ok) throw new AppError(409, 'VERSION_CONFLICT', resolved.message);
      const expected = await this.issueN8ValueAdmission(request, resolved.value);
      const source = await this.resolveN8ValueSourceV2({ request, draft_ref: projection.draft_ref });
      const domain = source.loaded;
      const scientific = {
        question_contract: domain.contract, answerability_plan: domain.answerabilityPlan,
        evidence_refs: domain.evidenceRefs, need_refs: domain.needRefs, boundary_refs: domain.boundaryRefs,
        assumption_refs: domain.assumptionRefs, falsification_conditions: domain.falsificationConditions,
        research_slice_snapshot: n8ResearchSliceSnapshot(domain.researchSlice),
        accepted_risk_refs: domain.contract.accepted_risk_refs,
        validated_need_refs: domain.needRefs.map(row => row.validated_need_ref),
        memory_suggestion_refs: domain.researchSlice.memory_suggestion_refs, recheck_request_refs: domain.researchSlice.recheck_request_refs,
      };
      const ordered = (value: unknown) => Array.isArray(value)
        ? [...value].sort((a, b) => stableStringify(a).localeCompare(stableStringify(b))) : value;
      for (const [key, expectedBody] of Object.entries(scientific)) {
        if (canonicalHash(ordered(valueSnapshot[key as keyof typeof valueSnapshot])) !== canonicalHash(ordered(expectedBody))) {
          throw new AppError(409, 'VERSION_CONFLICT', `Frozen N8 value source body drifted: ${key}.`);
        }
      }
      if (canonicalHash(expected) !== canonicalHash(projection)) throw new AppError(409, 'VERSION_CONFLICT', 'Current value source or producer changed; regenerate N8.');
    }
    return projection;
  }

  private async historicalN8AssessmentHash(assessment: TopicSelectionTopicValueAssessmentRecord) {
    const valueSnapshot = await this.runnerDependencies.valueAssessmentRepository!.findInputSnapshotById(assessment.topic_value_input_snapshot_id);
    const source = valueSnapshot?.control_plane_input_snapshot_id
      ? await this.controlPlane.getInputSnapshot(valueSnapshot.control_plane_input_snapshot_id) : null;
    if (!source?.payload.value_admission) return hashN8ValueAssessmentAuthority(assessment);
    return hashN8ValueAssessmentAuthority(assessment, valueAdmissionBinding(await this.readN8ValueCompletion(assessment, false)));
  }

  async assertValueAdmissionForPackage(input: TopicSelectionV1bPackageDraftInput): Promise<void> {
    const assessment = await this.runnerDependencies.valueAssessmentRepository?.findAssessmentById(input.topic_value_assessment_ref.ref_id);
    if (!assessment) throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Native value assessment is required.');
    const projection = await this.readN8ValueCompletion(assessment, true);
    const memo = await this.runnerDependencies.valueAssessmentRepository!.findReasoningMemoById(assessment.value_reasoning_memo_id);
    const raw = await this.controlPlane.getArtifactRef(projection.draft_ref.ref_id);
    const draft = readTopicValueAssessmentDraft(TOPIC_SELECTION_VALUE_DRAFT_V2, raw?.payload);
    if (draft.version !== 'v2') throw new AppError(409, 'VERSION_CONFLICT', 'Original value draft is not v2.');
    assertValueBodiesMatchDraft(draft.draft, input.topic_value_assessment, input.value_reasoning_memo);
    const nativeSnapshot = await this.runnerDependencies.valueAssessmentRepository!.findInputSnapshotById(assessment.topic_value_input_snapshot_id);
    const decision = await this.runnerDependencies.valueAssessmentRepository!.findDispositionDecisionById(input.value_disposition_decision_ref.ref_id);
    if (!nativeSnapshot || !decision || !decision.is_current || decision.decision !== 'advance_to_package'
      || assessment.active_disposition_decision_id !== decision.value_disposition_decision_id
      || decision.topic_value_assessment_id !== assessment.topic_value_assessment_id
      || decision.value_reasoning_memo_id !== assessment.value_reasoning_memo_id
      || decision.title_card_id !== assessment.title_card_id) throw new AppError(409, 'VERSION_CONFLICT', 'Package disposition is stale or outside the native value scope.');
    const snapshotKeys = ['topic_question_ref', 'topic_question_contract_ref', 'answerability_plan_ref', 'research_slice_ref',
      'validated_need_refs', 'evidence_refs', 'boundary_refs', 'assumption_refs', 'falsification_conditions',
      'memory_suggestion_refs', 'recheck_request_refs', 'question_contract', 'answerability_plan', 'research_slice_snapshot'] as const;
    for (const key of snapshotKeys) if (canonicalHash(input[key]) !== canonicalHash(nativeSnapshot[key])) {
      throw new AppError(409, 'VERSION_CONFLICT', `Package scientific source body drifted: ${key}.`);
    }
    const decisionKeys = ['value_disposition_decision_id', 'title_card_id', 'topic_value_assessment_id', 'topic_question_contract_id',
      'value_reasoning_memo_id', 'decision', 'decided_by', 'decision_rationale', 'required_actions', 'blocking_contexts',
      'accepted_risk_refs', 'blocker_refs', 'status', 'is_current'] as const;
    if (decisionKeys.some(key => canonicalHash(input.value_disposition_decision[key]) !== canonicalHash(decision[key]))
      || canonicalHash(input.accepted_risk_refs) !== canonicalHash(assessment.accepted_risk_refs)
      || canonicalHash(input.risk_finding_refs ?? []) !== canonicalHash(assessment.risk_finding_refs ?? [])) {
      throw new AppError(409, 'VERSION_CONFLICT', 'Package disposition or complete inherited findings drifted.');
    }
    if (!memo || canonicalHash(input.value_admission) !== canonicalHash(projection)
      || !refsEqual(input.topic_value_assessment_ref, buildRef('topic_value_assessment', assessment.topic_value_assessment_id, assessment.title_card_id))
      || !refsEqual(input.value_reasoning_memo_ref, buildRef('value_reasoning_memo', assessment.value_reasoning_memo_id, assessment.title_card_id))
      || !refsEqual(input.value_disposition_decision_ref, buildRef('value_disposition_decision', decision.value_disposition_decision_id, assessment.title_card_id))
      || hashN8ValueAssessmentAuthority(input.topic_value_assessment, valueAdmissionBinding(projection))
        !== hashN8ValueAssessmentAuthority(assessment, valueAdmissionBinding(projection))
      || hashN8ValueReasoningMemoAuthority(input.value_reasoning_memo, valueAdmissionBinding(projection))
        !== hashN8ValueReasoningMemoAuthority(memo, valueAdmissionBinding(projection))
      || !refsEqual(input.topic_question_contract_ref, projection.contract_ref)) {
      throw new AppError(409, 'VERSION_CONFLICT', 'Package value policy, authority or memo drifted from the native completion.');
    }
  }

  private async resolveN8ValueSourceV2(input: {
    request: TopicSelectionV1bWorkflowHarnessRunRequest; draft_ref: TopicSelectionFunctionalRef;
  }) {
    this.assertRequest(input.request);
    if (input.request.node_id !== 'topic-selection.v1b.assess-topic-value.v1') {
      throw new AppError(400, 'INVALID_PAYLOAD', 'Value source preparation requires N8.');
    }
    const parsed = parseN8Payload(input.request.frozen_input.payload);
    if (!parsed.ok) throw new AppError(409, 'GATE_CONSTRAINT_FAILED', parsed.message);
    const loaded = await this.loadN8Context(input.request, parsed.value);
    if (!loaded.ok) throw new AppError(409, 'GATE_CONSTRAINT_FAILED', loaded.message);
    const lineage = this.n8LineageBlocker(parsed.value, loaded.value);
    if (lineage) throw new AppError(409, 'GATE_CONSTRAINT_FAILED', lineage.message);
    await this.assertN8QuestionCheckpoint(loaded.value);
    const n7Review = await this.runnerDependencies.researchCheckpointService!.getQuestionReviewBinding(
      loaded.value.contract.title_card_id, parsed.value.topic_question_contract_ref);
    if (!n7Review) throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Value v2 preparation requires native v2 Human intent.');
    const artifact = await this.controlPlane.getArtifactRef(input.draft_ref.ref_id);
    if (!artifact || artifact.artifact_kind !== 'structured_output' || artifact.title_card_id !== loaded.value.contract.title_card_id
      || artifact.checksum !== canonicalHash(artifact.payload) || input.draft_ref.version_id !== TOPIC_SELECTION_VALUE_DRAFT_V2) {
      throw new AppError(409, 'VERSION_CONFLICT', 'Value source preparation requires the exact stored v2 draft.');
    }
    const value = readTopicValueAssessmentDraft(TOPIC_SELECTION_VALUE_DRAFT_V2, artifact.payload);
    if (value.version !== 'v2') throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Value source is not v2.');
    const issue = this.n8DraftGateBlocker({ draft: value.draft }, loaded.value);
    if (issue) throw new AppError(409, 'GATE_CONSTRAINT_FAILED', issue.message);
    const prompt = defaultLlmConfig().getPrompt('topic-selection', 'topic-selection.v1b.n8.topic-value-assessment.runtime-draft');
    const refs = this.n8KnownRefs(loaded.value).sort((a, b) => refKey(a).localeCompare(refKey(b)));
    const projection = prepareValueAdmissionProjection({ contract_ref: parsed.value.topic_question_contract_ref,
      draft_ref: input.draft_ref, draft: value.draft, n7_review: n7Review, admissible_refs: refs,
      // Pin today's catalogue, without claiming that its v1 prompt generated this v2 diagnostic draft.
      prompt_identity: { template_id: prompt.id, template_version: prompt.version },
      source_hashes: { frozen_input: canonicalHash(input.request.frozen_input), n7_handoff: parsed.value.n7_handoff_hash,
        domain: canonicalHash(n8FrozenDomain(loaded.value)),
        admissible_refs: canonicalHash(refs) },
    });
    return { projection, draft: value.draft, loaded: loaded.value };
  }

  /**
   * Product HTTP bridge for the N4 non-authority draft. The service rebuilds the planning input from
   * frozen N1/N2/N3 owners, pins product/codex runtime identity, records runtime_verified provenance,
   * then submits the exact Codex response artifact to the deterministic gate.
   */
  async invokeN4CodexAssisted(input: {
    request: TopicSelectionV1bWorkflowHarnessRunRequest;
    codex_response: TopicSelectionCodexAssistedAgentOutput<TopicSelectionV1bResearchSliceOptionSetDraftPayload>;
  }): Promise<TopicSelectionV1bWorkflowHarnessRunResult> {
    const nodeId = 'topic-selection.v1b.generate-research-slice-options.v1' as const;
    const profileId = TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_PROFILE_IDS.research_slice_options_single_agent;
    if (input.request.node_id !== nodeId) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'The Codex-assisted N4 route only accepts the research-slice option node.');
    }
    if (input.request.semantic_artifacts && input.request.semantic_artifacts.length > 0) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'The Codex-assisted N4 route records its own runtime-verified semantic artifact.');
    }
    if (input.request.run_mode && input.request.run_mode !== 'product') {
      throw new AppError(400, 'INVALID_PAYLOAD', 'The Codex-assisted N4 route is product-mode only.');
    }
    if (input.request.profile_id && input.request.profile_id !== profileId) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'The Codex-assisted N4 route pins the configured N4 research-slice profile.');
    }
    if (
      input.request.execution_spec
      && (
        input.request.execution_spec.execution_mode !== 'codex_assisted'
        || input.request.execution_spec.model_option_id != null
      )
    ) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'The Codex-assisted N4 route does not accept provider or mocked execution.');
    }

    const request: TopicSelectionV1bWorkflowHarnessRunRequest = {
      ...input.request,
      execution_spec: { execution_mode: 'codex_assisted', model_option_id: null },
      profile_id: profileId,
      run_mode: 'product',
      semantic_artifacts: [],
    };
    this.assertRequest(request);
    const prepared = await this.prepareN4Context(request);
    if (!prepared.ok) {
      throw new AppError(409, 'GATE_CONSTRAINT_FAILED', prepared.message, {
        blocker_code: prepared.code,
      });
    }
    const generated = await this.n4ResearchSliceRuntime.generateDraftArtifact({
      request,
      planning_input: prepared.value.planningInput,
      execution_mode: 'codex_assisted',
      run_mode: 'product',
      codex_response: input.codex_response,
      created_by: request.created_by ?? 'system',
    });
    if (generated.status !== 'succeeded') {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        'The Codex-assisted N4 runtime did not produce an admissible research-slice draft.',
        {
          blocker_codes: generated.invocation_result.blocker_codes,
          context_packet_ref: generated.context_packet_ref,
          context_packet_hash: generated.context_packet_hash,
          error_code: generated.invocation_result.error_code,
        },
      );
    }
    return this.invokeNode({
      ...request,
      semantic_artifacts: [generated.semantic_artifact],
    });
  }

  /**
   * Product HTTP bridge for the initial N6 bounded Debate. The frozen N5 lineage is checked
   * before runtime artifacts are recorded; the route then pins product/Codex provenance and sends
   * the Arbiter's runtime_verified draft through the existing deterministic N6 gate.
   */
  async invokeN6CodexAssisted(input: {
    request: TopicSelectionV1bWorkflowHarnessRunRequest;
    role_outputs: GenerateTopicSelectionV1bN6DivergentDebateInput['role_outputs'];
  }): Promise<TopicSelectionV1bWorkflowHarnessRunResult> {
    const nodeId = 'topic-selection.v1b.generate-topic-question-candidates.v1' as const;
    const profileId = TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_PROFILE_IDS.topic_question_candidates_single_agent;
    if (input.request.node_id !== nodeId) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'The Codex-assisted N6 route only accepts the topic-question candidate node.');
    }
    if (input.request.semantic_artifacts && input.request.semantic_artifacts.length > 0) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'The Codex-assisted N6 route records its own runtime-verified semantic artifact.');
    }
    if (input.request.run_mode && input.request.run_mode !== 'product') {
      throw new AppError(400, 'INVALID_PAYLOAD', 'The Codex-assisted N6 route is product-mode only.');
    }
    if (input.request.profile_id && input.request.profile_id !== profileId) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'The Codex-assisted N6 route pins the configured topic-question candidate profile.');
    }
    if (
      input.request.execution_spec
      && (
        input.request.execution_spec.execution_mode !== 'codex_assisted'
        || input.request.execution_spec.model_option_id != null
      )
    ) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'The Codex-assisted N6 route does not accept provider or mocked execution.');
    }

    const request: TopicSelectionV1bWorkflowHarnessRunRequest = {
      ...input.request,
      execution_spec: { execution_mode: 'codex_assisted', model_option_id: null },
      profile_id: profileId,
      run_mode: 'product',
      semantic_artifacts: [],
    };
    this.assertRequest(request);
    const prepared = await this.prepareN6Context(request);
    if (!prepared.ok) {
      throw new AppError(409, 'GATE_CONSTRAINT_FAILED', prepared.message, {
        blocker_code: prepared.code,
      });
    }
    const generated = await this.n6DebateRuntime.runDivergentDebate({
      request, generation_mode: 'initial_from_n5', execution_mode: 'codex_assisted', run_mode: 'product',
      role_outputs: input.role_outputs, created_by: request.created_by ?? 'system',
    });
    if (generated.status !== 'completed' || generated.gate_draft.status !== 'succeeded') {
      throw new AppError(409, 'GATE_CONSTRAINT_FAILED',
        'The regular N6 Debate did not produce an admissible topic-question candidate draft.', { debate_status: generated.status });
    }
    return this.invokeNode({
      ...request,
      semantic_artifacts: [generated.gate_draft.semantic_artifact],
    });
  }

  /**
   * Product HTTP bridge for the initial N8 non-authority value draft. The current question
   * checkpoint is rechecked before the runtime records artifacts; the route then pins
   * product/Codex provenance and submits the runtime_verified draft to the existing N8 gate.
   */
  async generateN8AssistedDraft(request: TopicSelectionV1bWorkflowHarnessRunRequest, draft: TopicSelectionV1bTopicValueAssessmentDraftPayload) {
    const result = await this.n8ValueAssessmentRuntime.generateDraftArtifact({ request, execution_mode: 'codex_assisted',
      run_mode: request.run_mode ?? 'acceptance', codex_response: { output: draft, operator_label: 'run-coordinator-N8' }, created_by: 'system' });
    if (result.status !== 'succeeded') throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'N8 assisted producer rejected the supplied draft.',
      { blocker_codes: result.invocation_result.blocker_codes });
    return result.semantic_artifact;
  }

  async invokeN8CodexAssisted(input: {
    request: TopicSelectionV1bWorkflowHarnessRunRequest;
    codex_response: TopicSelectionCodexAssistedAgentOutput<TopicSelectionV1bTopicValueAssessmentDraftPayload>;
  }): Promise<TopicSelectionV1bWorkflowHarnessRunResult> {
    const nodeId = 'topic-selection.v1b.assess-topic-value.v1' as const;
    const profileId = TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_PROFILE_IDS.topic_value_assessment_single_agent;
    if (input.request.node_id !== nodeId) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'The Codex-assisted N8 route only accepts the topic-value assessment node.');
    }
    if (input.request.semantic_artifacts && input.request.semantic_artifacts.length > 0) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'The Codex-assisted N8 route records its own runtime-verified semantic artifact.');
    }
    if (input.request.run_mode && input.request.run_mode !== 'product') {
      throw new AppError(400, 'INVALID_PAYLOAD', 'The Codex-assisted N8 route is product-mode only.');
    }
    if (input.request.profile_id && input.request.profile_id !== profileId) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'The Codex-assisted N8 route pins the configured topic-value assessment profile.');
    }
    if (
      input.request.execution_spec
      && (
        input.request.execution_spec.execution_mode !== 'codex_assisted'
        || input.request.execution_spec.model_option_id != null
      )
    ) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'The Codex-assisted N8 route does not accept provider or mocked execution.');
    }

    const request: TopicSelectionV1bWorkflowHarnessRunRequest = {
      ...input.request,
      execution_spec: { execution_mode: 'codex_assisted', model_option_id: null },
      profile_id: profileId,
      run_mode: 'product',
      semantic_artifacts: [],
    };
    this.assertRequest(request);
    const dependencyBlocker = this.runnerDependencyBlocker(nodeId);
    if (dependencyBlocker) {
      throw new AppError(409, 'GATE_CONSTRAINT_FAILED', dependencyBlocker.message, {
        blocker_code: dependencyBlocker.code,
      });
    }
    const payload = parseN8Payload(request.frozen_input.payload);
    if (!payload.ok) {
      throw new AppError(409, 'GATE_CONSTRAINT_FAILED', payload.message, {
        blocker_code: payload.code,
      });
    }
    const titleCardId = payload.value.topic_question_contract_ref.title_card_id;
    if (!titleCardId) {
      throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'N8 TopicQuestionContract ref must carry its TitleCard owner.', {
        blocker_code: 'N8_TOPIC_QUESTION_CONTRACT_TITLE_CARD_REQUIRED',
      });
    }
    const loaded = await this.loadN8Context(request, payload.value);
    if (!loaded.ok) throw new AppError(409, 'GATE_CONSTRAINT_FAILED', loaded.message);
    const lineage = this.n8LineageBlocker(payload.value, loaded.value);
    if (lineage) throw new AppError(409, 'GATE_CONSTRAINT_FAILED', lineage.message);
    await this.assertN8QuestionCheckpoint(loaded.value);

    const generated = await this.n8ValueAssessmentRuntime.generateDraftArtifact({
      request,
      execution_mode: 'codex_assisted',
      run_mode: 'product',
      codex_response: input.codex_response,
      created_by: request.created_by ?? 'system',
    });
    if (generated.status !== 'succeeded') {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        'The Codex-assisted N8 runtime did not produce an admissible topic-value assessment draft.',
        {
          blocker_codes: generated.invocation_result.blocker_codes,
          context_packet_ref: generated.context_packet_ref,
          context_packet_hash: generated.context_packet_hash,
          error_code: generated.invocation_result.error_code,
        },
      );
    }
    return this.invokeNode({
      ...request,
      semantic_artifacts: [generated.semantic_artifact],
    });
  }

  /** Read the frozen domain bodies through the same lineage checks the product gates use. */
  async resolveCodexResearchContext(input: TopicSelectionV1bWorkflowHarnessRunRequest): Promise<Record<string, unknown>> {
    if (input.node_id === 'topic-selection.v1b.assess-topic-value.v1') return this.resolveN8ResearchContext(input);
    const dependencyBlocker = this.runnerDependencyBlocker(input.node_id);
    if (dependencyBlocker) throw new AppError(409, 'GATE_CONSTRAINT_FAILED', dependencyBlocker.message);
    if (input.node_id === 'topic-selection.v1b.generate-research-slice-options.v1') {
      const prepared = await this.prepareN4Context(input);
      if (!prepared.ok) throw new AppError(409, 'GATE_CONSTRAINT_FAILED', prepared.message);
      const { snapshot, profile, readiness, planningInput } = prepared.value;
      const evidenceRefs = uniqueRefs(Object.values(planningInput.evidence_role_bundle).flat());
      const evidencePackets = await this.resolveCodexEvidencePackets(input, evidenceRefs, {
        query: 'Compare feasible research slices for the frozen validated need and accepted constraints.',
        target_claim: stableStringify(planningInput.claim_ceiling),
        rationale: 'Resolve frozen research evidence without changing its scope.',
      });
      return {
        frozen_domain: { snapshot, profile, readiness },
        evidence_packets: evidencePackets,
        ...(planningInput.n5_loopback_feedback
          ? { prior_slice_review_feedback: planningInput.n5_loopback_feedback }
          : {}),
      };
    }
    let bodies: N6LoadedContext | N8LoadedContext | (N7LoadedContext & Pick<N6LoadedContext, 'researchSlice' | 'evidenceRefs'>);
    let admissibleCitationRefs: TopicSelectionFunctionalRef[] | undefined;
    let regenerationContext: Record<string, unknown> | undefined;
    let trialHistory: Array<Record<string, unknown>> | undefined;
    if (input.node_id === 'topic-selection.v1b.generate-topic-question-candidates.v1') {
      const prepared = await this.prepareN6Context(input);
      if (!prepared.ok) throw new AppError(409, 'GATE_CONSTRAINT_FAILED', prepared.message);
      bodies = prepared.value;
      regenerationContext = await this.resolveN6RegenerationBodies(input);
    } else if (input.node_id === 'topic-selection.v1b.materialize-topic-question-contract.v1') {
      const payload = parseN7Payload(input.frozen_input.payload);
      if (!payload.ok) throw new AppError(400, 'INVALID_PAYLOAD', payload.message);
      const loaded = await this.loadN7Context(input, payload.value);
      if (!loaded.ok) throw new AppError(409, 'GATE_CONSTRAINT_FAILED', loaded.message);
      const blocker = this.n7LineageBlocker(payload.value, loaded.value);
      if (blocker) throw new AppError(409, 'GATE_CONSTRAINT_FAILED', blocker.message);
      const repository = this.runnerDependencies.researchSliceRepository;
      if (!repository) throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'N7 Codex requires a configured researchSliceRepository.');
      const researchSlice = await repository.findResearchSliceById(payload.value.selected_research_slice_ref.ref_id);
      if (!researchSlice || researchSlice.title_card_id !== input.title_card_id || researchSlice.status !== 'selected') {
        throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'N7 Codex requires the exact frozen ResearchSlice.');
      }
      const evidenceRefs = await repository.listEvidenceRefsByResearchSliceId(researchSlice.research_slice_id);
      bodies = { ...loaded.value, researchSlice, evidenceRefs };
      if (loaded.value.feedback) trialHistory = await this.resolveN7TrialHistory(input, payload.value, loaded.value.feedback);
    } else {
      throw new AppError(400, 'INVALID_PAYLOAD', 'Codex research context is currently supported only for N4/N6/N7/N8.');
    }
    const evidenceRefs = uniqueRefs(bodies.evidenceRefs.map(row => row.evidence_ref));
    const evidencePackets = await this.resolveCodexEvidencePackets(input, evidenceRefs, {
      query: bodies.researchSlice.slice_statement, target_claim: bodies.researchSlice.expected_claim,
    });
    if ('reviewedRefinement' in bodies && bodies.reviewedRefinement) {
      const { currentContract, previousContract, currentAnswerabilityPlan, previousAnswerabilityPlan } = bodies.reviewedRefinement;
      // The review concerns this exact delta. Handoffs/formation logs duplicate these bodies and
      // contain unrelated trials; their validated identities are already in the frozen delta packet.
      return { frozen_domain: {
        researchSlice: bodies.researchSlice,
        candidate: bodies.candidates.find(candidate => candidate.topic_question_candidate_id === currentContract.source_candidate_id),
        reviewedRefinement: { currentContract, previousContract, currentAnswerabilityPlan, previousAnswerabilityPlan },
      }, evidence_packets: evidencePackets };
    }
    // N8 already carries every handoff ref/hash in its required projection. Preserve the handoff
    // warnings and route, without repeating the same payload and required-ref arrays in research bodies.
    let frozenDomain: Record<string, unknown> = bodies;
    if ('n6Handoff' in bodies) {
      // N7's frozen input already owns handoff identities; trial_history owns the exact feedback.
      // Formation-run bookkeeping adds no question content beyond the candidate/frame bodies.
      const { n6Handoff, run: _run, feedback, ...domain } = bodies;
      frozenDomain = { ...domain, n6Handoff: { route_signal: n6Handoff.route_signal,
        warning_codes: n6Handoff.envelope.warning_codes, residual_risk_refs: n6Handoff.envelope.residual_risk_refs },
      ...(trialHistory ? {} : { feedback }) };
    }
    return { frozen_domain: frozenDomain, evidence_packets: evidencePackets,
      ...(trialHistory ? { trial_history: trialHistory } : {}),
      ...(regenerationContext ? { regeneration_context: regenerationContext } : {}),
      ...(admissibleCitationRefs ? { admissible_citation_refs: admissibleCitationRefs } : {}) };
  }

  private async resolveN7TrialHistory(input: TopicSelectionV1bWorkflowHarnessRunRequest,
    payload: TopicSelectionV1bN7HarnessFrozenInputPayload, latest: TopicSelectionV1bN8ToN7FeedbackPayload): Promise<Array<Record<string, unknown>>> {
    const fail = (message: string): never => { throw new AppError(409, 'GATE_CONSTRAINT_FAILED', `N7 trial history: ${message}`); };
    const questions = this.runnerDependencies.topicQuestionRepository!;
    const values = this.runnerDependencies.valueAssessmentRepository!;
    const history: Array<Record<string, unknown>> = [];
    const seen = new Set<string>();
    let feedback: TopicSelectionV1bN8ToN7FeedbackPayload | null = latest;
    while (feedback) {
      const current: TopicSelectionV1bN8ToN7FeedbackPayload = feedback;
      if (current.feedback_class === 'technical_failure') return fail('technical feedback is not a candidate failure.');
      if (seen.has(current.previous_n7_handoff_ref.ref_id)) return fail('feedback lineage contains a cycle.');
      seen.add(current.previous_n7_handoff_ref.ref_id);
      const [handoffArtifact, decision, contract] = await Promise.all([
        this.controlPlane.getArtifactRef(current.previous_n7_handoff_ref.ref_id),
        questions.findSelectionDecisionById(current.previous_trial_ledger_ref.ref_id),
        questions.findTopicQuestionContractById(current.failed_topic_question_contract_ref.ref_id),
      ]);
      const handoff = handoffArtifact?.payload as unknown as TopicSelectionV1bWorkflowHarnessHandoff | null;
      const handoffPayload = handoff?.payload as TopicSelectionV1bN7ToN8HandoffPayload | undefined;
      const candidateIndex = payload.admissible_candidate_refs.findIndex(ref => refsEqual(ref, current.failed_candidate_ref));
      if (!handoff || !handoffArtifact || handoff.envelope.handoff_kind !== 'N7ToN8Handoff'
        || handoffArtifact?.title_card_id !== input.title_card_id
        || handoffArtifact.checksum !== canonicalHash(handoff) || canonicalHash(handoff) !== current.previous_n7_handoff_hash
        || !decision || decision.title_card_id !== input.title_card_id || decision.candidate_set_id !== payload.topic_question_candidate_set_ref.ref_id
        || !decision.admitted_candidate_ids.includes(current.failed_candidate_ref.ref_id)
        || !contract || contract.title_card_id !== input.title_card_id || contract.source_candidate_id !== current.failed_candidate_ref.ref_id
        || hashN7ContractAuthority(contract) !== current.failed_topic_question_contract_hash
        || candidateIndex < 0 || payload.admissible_candidate_hashes[candidateIndex] !== current.failed_candidate_hash
        || current.topic_question_candidate_set_hash !== payload.topic_question_candidate_set_hash
        || !refsEqual(current.topic_question_candidate_set_ref, payload.topic_question_candidate_set_ref)
        || !handoffPayload || !refsEqual(handoffPayload.trial_ledger_ref, current.previous_trial_ledger_ref)
        || handoffPayload.trial_ledger_hash !== current.previous_trial_ledger_hash
        || !refsEqual(handoffPayload.topic_question_contract_ref, current.failed_topic_question_contract_ref)
        || handoffPayload.topic_question_contract_hash !== current.failed_topic_question_contract_hash
        || !refsEqual(handoffPayload.active_candidate_ref, current.failed_candidate_ref)
        || handoffPayload.active_candidate_hash !== current.failed_candidate_hash
        || !refsEqual(handoffPayload.selected_research_slice_ref, payload.selected_research_slice_ref)
        || handoffPayload.selected_research_slice_hash !== payload.selected_research_slice_hash) return fail('feedback, handoff, ledger or contract lineage drifted.');
      const answerabilityPlan = await questions.findAnswerabilityPlanByContractId(contract.topic_question_contract_id);
      if (!answerabilityPlan || hashN7AnswerabilityPlanAuthority(answerabilityPlan) !== handoffPayload.answerability_plan_hash) return fail('the original answerability plan is missing or drifted.');
      const assessment = current.value_assessment_ref ? await values.findAssessmentById(current.value_assessment_ref.ref_id) : null;
      let valueContext: Record<string, unknown> | null = null;
      if (current.value_assessment_ref) {
        if (!assessment || assessment.title_card_id !== input.title_card_id
          || assessment.topic_question_contract_id !== contract.topic_question_contract_id
          || await this.historicalN8AssessmentHash(assessment) !== current.value_assessment_hash) return fail('value assessment identity drifted.');
        const [memo, snapshot, evidenceRefs] = await Promise.all([
          values.findReasoningMemoById(assessment.value_reasoning_memo_id),
          values.findInputSnapshotById(assessment.topic_value_input_snapshot_id),
          values.listEvidenceRefsByAssessmentId(assessment.topic_value_assessment_id),
        ]);
        if (!memo || memo.topic_value_assessment_id !== assessment.topic_value_assessment_id
          || memo.title_card_id !== input.title_card_id || memo.topic_question_contract_id !== contract.topic_question_contract_id
          || !snapshot || snapshot.title_card_id !== input.title_card_id
          || !refsEqual(snapshot.topic_question_contract_ref, current.failed_topic_question_contract_ref)
          || canonicalHash(snapshot.question_contract) !== canonicalHash(contract)
          || canonicalHash(snapshot.answerability_plan) !== canonicalHash(answerabilityPlan)
          || evidenceRefs.some(row => row.topic_value_assessment_id !== assessment.topic_value_assessment_id
            || row.title_card_id !== input.title_card_id)) return fail('value assessment bodies are incomplete or drifted.');
        // Keep the original snapshot details, but include its verified contract/plan only once per trial.
        const { question_contract: _contract, answerability_plan: _plan, ...snapshotDetails } = snapshot;
        // Model/audit bookkeeping refs repeat the invocation lineage. Scientific citations and risk refs stay below.
        const { artifact_refs: _assessmentArtifacts, ...assessmentDetails } = assessment;
        const { artifact_refs: _memoArtifacts, risk_finding_refs: memoRiskRefs, ...memoDetails } = memo;
        valueContext = { assessment: assessmentDetails, memo: { ...memoDetails,
          ...(canonicalHash(memoRiskRefs ?? []) === canonicalHash(assessment.risk_finding_refs ?? []) ? {} : { risk_finding_refs: memoRiskRefs }),
        }, snapshot: snapshotDetails, evidence_refs: evidenceRefs };
      } else if (current.value_assessment_hash != null) return fail('assessment hash has no source ref.');
      const { required_refs: _requiredRefs, ...handoffDetails } = handoff;
      // The handoff already carries the verified authority hash. The domain content hash uses
      // a different preimage; repeating it invites a false lineage mismatch in semantic review.
      const { contract_hash: _contentHash, ...contractDetails } = contract;
      history.push({ feedback: current, handoff: handoffDetails, decision, contract: contractDetails, answerability_plan: answerabilityPlan, value_assessment: valueContext });
      // Follow the exact feedback frozen into the prior selection, not all rejected rows or unrelated runs.
      const previousHash = decision.admission_review.previous_feedback_hash;
      feedback = null;
      if (typeof previousHash === 'string') {
        const snapshot = await this.controlPlane.getInputSnapshot(decision.input_snapshot_ref.ref_id);
        if (!snapshot || snapshot.title_card_id !== input.title_card_id) return fail('selection input snapshot is missing.');
        for (const ref of snapshot.source_refs.filter(ref => ref.ref_type === 'artifact_ref')) {
          const artifact = await this.controlPlane.getArtifactRef(ref.ref_id);
          if (artifact && canonicalHash(artifact) === previousHash && isN8ToN7FeedbackPayload(artifact.payload)) {
            feedback = artifact.payload as unknown as TopicSelectionV1bN8ToN7FeedbackPayload;
            break;
          }
        }
        if (!feedback) return fail('the preceding frozen feedback cannot be resolved.');
      }
    }
    return history;
  }

  private async resolveEarlyCliResearchContext(input: TopicSelectionV1bWorkflowHarnessRunRequest): Promise<Record<string, unknown>> {
    const dependency = this.runnerDependencyBlocker(input.node_id);
    if (dependency) throw new AppError(409, 'GATE_CONSTRAINT_FAILED', dependency.message);
    const fail = (message: string): never => { throw new AppError(409, 'GATE_CONSTRAINT_FAILED', message); };
    const intake = this.runnerDependencies.v1bIntakeRepository!;
    let domain: Record<string, unknown>;
    let snapshotForRisks: TopicSelectionV1bIntakeSnapshotRecord;
    let evidenceRefs: TopicSelectionFunctionalRef[];
    let handoffHash: string | null = null;
    if (input.node_id === 'topic-selection.v1b.select-research-slice.v1') {
      const parsed = parseN5Payload(input.frozen_input.payload);
      if (!parsed.ok) return fail(parsed.message);
      const payload = parsed.value;
      if (payload.authority_input_provider !== 'human_delegated'
        || canonicalHash(payload.accepted_selection_payload) !== payload.accepted_selection_payload_hash) {
        return fail('N5 CLI support requires an exact accepted Human selection payload.');
      }
      const loaded = await this.loadN5OptionSet(payload.research_slice_option_set_ref.ref_id);
      if (!loaded.ok) return fail(loaded.message);
      const { optionSet, options, planRun } = loaded.value;
      if (optionSet.title_card_id !== input.title_card_id || !refsEqual(payload.research_slice_option_set_ref, buildOptionSetRef(optionSet))
        || payload.research_slice_option_set_hash !== optionSet.comparison_payload.authority_hash
        || optionSet.status !== 'ready_for_selection') return fail('N5 CLI support requires the exact ready option set.');
      const selected = payload.accepted_selection_payload.decision === 'select'
        ? n5SelectedOption(payload.accepted_selection_payload, options) : null;
      const gate = this.n5SelectionGateBlocker(payload, loaded.value, selected);
      if (gate) return fail(gate.message);
      const snapshot = await intake.findIntakeSnapshotById(planRun.v1b_intake_snapshot_id);
      const profile = await intake.findResearchConstraintProfileById(planRun.research_constraint_profile_id);
      if (!snapshot || !profile || snapshot.title_card_id !== input.title_card_id
        || profile.v1b_intake_snapshot_id !== snapshot.v1b_intake_snapshot_id) return fail('N5 CLI support is missing its original constraint lineage.');
      snapshotForRisks = snapshot;
      evidenceRefs = flattenEvidenceRoleBundle(snapshot.evidence_role_bundle);
      // Materialized options already contain their draft. Keep unique portfolio reasoning/reopening conditions.
      const { options: _cachedOptions, ...portfolioContext } = optionSet.options_payload;
      const optionSetContext = { ...optionSet, options_payload: portfolioContext };
      const selectionRisks = await Promise.all(uniqueRefs([
        ...planRun.accepted_risk_refs, ...payload.accepted_selection_payload.accepted_risk_refs,
      ]).filter(ref => ref.ref_type === 'accepted_risk').map(async ref => {
        const record = await this.runnerDependencies.recheckRiskMemoryRepository!.findAcceptedRiskById(ref.ref_id);
        if (record?.title_card_id != null && record.title_card_id !== input.title_card_id) return fail('N5 selection risk belongs to another title.');
        if (record?.workspace_id != null && record.workspace_id !== (input.workspace_id ?? null)) return fail('N5 selection risk belongs to another workspace.');
        // Retain scope, status and expiry; intake validated-need eligibility is not slice eligibility.
        return { ref, record };
      }));
      domain = { optionSet: optionSetContext, options, planRun, snapshot, profile, selection_risks: selectionRisks };
      handoffHash = payload.n4_handoff_hash;
    } else {
      const n2 = input.node_id === 'topic-selection.v1b.record-research-constraint-profile.v1';
      const parsed = n2 ? parseN2Payload(input.frozen_input.payload) : parseN3Payload(input.frozen_input.payload);
      if (!parsed.ok) return fail(parsed.message);
      const payload = parsed.value;
      const snapshot = await intake.findIntakeSnapshotById(payload.intake_snapshot_ref.ref_id);
      if (!snapshot || snapshot.title_card_id !== input.title_card_id
        || !refsEqual(payload.intake_snapshot_ref, buildSnapshotRef(snapshot))
        || payload.intake_snapshot_hash !== hashSnapshotAuthority(snapshot)) return fail('Early CLI support intake snapshot identity drifted.');
      snapshotForRisks = snapshot;
      evidenceRefs = flattenEvidenceRoleBundle(snapshot.evidence_role_bundle);
      if ('accepted_constraint_profile_payload' in payload) {
        if (payload.authority_input_provider !== 'human_delegated'
          || canonicalHash(payload.accepted_constraint_profile_payload) !== payload.accepted_constraint_profile_payload_hash) {
          return fail('N2 CLI support requires an exact accepted Human constraint payload.');
        }
        const bundle = await this.runnerDependencies.needValidationRepository!.findV1aToV1bInputBundleById(snapshot.v1b_input_bundle_id);
        if (!bundle || !refsEqual(payload.v1a_bundle_ref, snapshot.v1b_input_bundle_ref)
          || payload.v1a_bundle_hash !== canonicalHash(bundle)) return fail('N2 CLI support bundle lineage drifted.');
        const previousProfile = payload.previous_profile_ref ? await intake.findResearchConstraintProfileById(payload.previous_profile_ref.ref_id) : null;
        if (payload.previous_profile_ref && (!previousProfile || !refsEqual(payload.previous_profile_ref, buildProfileRef(previousProfile))
          || previousProfile.v1b_input_bundle_id !== snapshot.v1b_input_bundle_id
          || payload.previous_profile_hash !== hashProfileAuthority(previousProfile))) return fail('N2 CLI support previous profile lineage drifted.');
        domain = { snapshot, bundle, previousProfile };
      } else {
        const profile = await intake.findResearchConstraintProfileById(payload.constraint_profile_ref.ref_id);
        if (!profile || profile.v1b_intake_snapshot_id !== snapshot.v1b_intake_snapshot_id
          || !refsEqual(payload.constraint_profile_ref, buildProfileRef(profile))
          || payload.constraint_profile_hash !== hashProfileAuthority(profile)) return fail('N3 CLI support constraint identity drifted.');
        domain = { snapshot, profile };
        handoffHash = payload.n2_handoff_hash;
      }
    }
    const usableRisks = await this.resolveUsableAcceptedRisks(snapshotForRisks.risk_refs, snapshotForRisks);
    const riskRecords = await Promise.all(snapshotForRisks.risk_refs.filter(ref => ref.ref_type === 'accepted_risk').map(async ref => {
      const record = await this.runnerDependencies.recheckRiskMemoryRepository!.findAcceptedRiskById(ref.ref_id);
      if (record?.title_card_id != null && record.title_card_id !== input.title_card_id) return fail('Early CLI risk context belongs to another title.');
      return { ref, record, usable: usableRisks.some(risk => risk.accepted_risk_id === ref.ref_id) };
    }));
    const recheckRecords = await Promise.all(snapshotForRisks.recheck_request_refs.filter(ref => ref.ref_type === 'search_plan_recheck_request').map(async ref => {
      const record = await this.runnerDependencies.searchResourceRepository!.findSearchPlanRecheckRequestById(ref.ref_id);
      if (record && record.title_card_id !== input.title_card_id) return fail('Early CLI recheck context belongs to another title.');
      return { ref, record };
    }));
    domain.risk_context = { accepted_risks: riskRecords, rechecks: recheckRecords,
      uncovered_open_recheck_refs: recheckRecords.filter(({ record }) => record?.status === 'open'
        && !usableRisks.some(risk => riskCoversRecheck(risk, record, snapshotForRisks))).map(({ ref }) => ref) };
    if (handoffHash) {
      const artifacts = await this.controlPlane.listArtifactRefsByWorkflowRunId(input.workflow_run_id);
      const handoff = artifacts.find(artifact => artifact.title_card_id === input.title_card_id
        && artifact.checksum === handoffHash && canonicalHash(artifact.payload) === handoffHash);
      if (!handoff) return fail('Early CLI support requires its persisted upstream handoff in this workflow.');
      domain.handoff = handoff.payload;
    }
    return { frozen_domain: domain, evidence_packets: await this.resolveCodexEvidencePackets(input, uniqueRefs(evidenceRefs), {
      query: 'Review the frozen accepted constraints, readiness or Human slice choice against its original evidence.',
      target_claim: 'Preserve the accepted Human input and report only grounded support.',
    }) };
  }

  private async resolveCodexEvidencePackets(input: TopicSelectionV1bWorkflowHarnessRunRequest,
    evidenceRefs: TopicSelectionFunctionalRef[], intent: { query: string; target_claim: string; rationale?: string }) {
    if (!input.title_card_id || !this.evidencePacketResolver) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'Codex research context requires a title and configured evidence packet resolver.');
    }
    if (evidenceRefs.some(ref => ref.ref_type !== 'evidence_unit')) {
      throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Frozen research evidence must resolve to scoped EvidenceUnits before Codex execution.');
    }
    const evidencePackets = [];
    for (let offset = 0; offset < evidenceRefs.length; offset += 12) {
      evidencePackets.push(await this.evidencePacketResolver.resolve({
        schema_version: 'TopicSelectionResearchEvidencePacketRequest@v1', title_card_id: input.title_card_id,
        participant_role: 'synthesis_arbiter',
        query_intent: {
          intent_type: 'support', query: intent.query,
          target_claim: intent.target_claim,
          rationale: intent.rationale ?? 'Resolve the frozen question/value review evidence without changing its scope.',
        },
        evidence_unit_refs: evidenceRefs.slice(offset, offset + 12),
      }));
    }
    return evidencePackets;
  }

  /** Resolve failed proposal bodies against the existing, validated regeneration projection. */
  private async resolveN6RegenerationBodies(input: TopicSelectionV1bWorkflowHarnessRunRequest): Promise<Record<string, unknown> | undefined> {
    const n6 = await this.n6InputCarriesN6GateFailureProjection(input);
    const n7 = await this.n6InputCarriesN7LoopbackProjection(input);
    if (!n6.ok || !n7.ok || (n6.value && n7.value)) {
      throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'N6 regeneration requires one unambiguous frozen projection.');
    }
    if (!n6.value && !n7.value) return undefined;
    const { modeContext } = await this.n6DraftRuntime.resolveSharedN6RuntimeContext(input,
      n6.value ? 'regeneration_after_n6_gate_failure' : 'regeneration_after_n7_loopback');
    const artifactBody = async (ref: TopicSelectionFunctionalRef, hash: string, wholeArtifact = false) => {
      const artifact = await this.controlPlane.getArtifactRef(ref.ref_id);
      if (ref.ref_type !== 'artifact_ref' || !artifact?.payload || artifact.title_card_id !== input.title_card_id
        || (ref.title_card_id != null && ref.title_card_id !== input.title_card_id) || ref.version_id != null
        || artifact.checksum !== canonicalHash(artifact.payload)
        || (wholeArtifact ? canonicalHash(artifact) : canonicalHash(artifact.payload)) !== hash) {
        throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'N6 regeneration proposal or feedback body is missing, out of scope, or drifted.');
      }
      return artifact.payload;
    };
    if (modeContext.kind === 'regeneration_after_n6_gate_failure') {
      const projection = modeContext.n6_gate_failure_projection;
      return { failed_draft: await artifactBody(projection.failed_draft_ref, projection.failed_draft_hash) };
    }
    if (modeContext.kind !== 'regeneration_after_n7_loopback') return undefined;
    const projection = modeContext.n7_loopback_projection;
    // Candidate status changes during trials. Resolve the immutable generating draft through its
    // frozen N6 handoff instead of comparing a rejected record with its pre-trial authority hash.
    let generation: TopicSelectionV1bN7HarnessFrozenInputPayload | undefined;
    for (const ref of projection.source_refs.filter(ref => ref.ref_type === 'artifact_ref')) {
      const artifact = await this.controlPlane.getArtifactRef(ref.ref_id);
      if (!isN6ToN7HandoffArtifactPayload(artifact?.payload)
        || canonicalHash(artifact.payload) !== projection.n6_handoff_hash) continue;
      await artifactBody(ref, projection.n6_handoff_hash);
      const parsed = parseN7Payload({ ...artifact.payload.payload, input_mode: 'initial_from_n6', n6_handoff_hash: projection.n6_handoff_hash });
      if (!parsed.ok || generation) throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'N6 regeneration generating handoff is invalid or ambiguous.');
      generation = parsed.value;
    }
    if (!generation || !refsEqual(generation.topic_question_candidate_set_ref, projection.topic_question_candidate_set_ref)
      || generation.topic_question_candidate_set_hash !== projection.topic_question_candidate_set_hash
      || projection.exhausted_candidate_refs.length !== projection.exhausted_candidate_hashes.length
      || projection.exhausted_candidate_refs.some((ref, index) => {
        const sourceIndex = generation!.admissible_candidate_refs.findIndex(item => refsEqual(item, ref));
        return sourceIndex < 0 || generation!.admissible_candidate_hashes[sourceIndex] !== projection.exhausted_candidate_hashes[index];
      })) {
      throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'N6 regeneration exhausted candidates differ from the frozen generating handoff.');
    }
    return { failed_candidate_set_draft: await artifactBody(generation.generation_artifact_ref, generation.generation_artifact_hash),
      failed_trial_synthesis: await artifactBody(projection.failed_trial_synthesis_ref, projection.failed_trial_synthesis_hash),
      n8_feedback: projection.n8_feedback_ref && projection.n8_feedback_hash
        ? await artifactBody(projection.n8_feedback_ref, projection.n8_feedback_hash, true) : null };
  }

  private async prepareN6Context(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
  ): Promise<{ ok: true; value: N6LoadedContext } | { ok: false; code: string; message: string }> {
    const dependencyBlocker = this.runnerDependencyBlocker(input.node_id);
    if (dependencyBlocker) {
      return { ok: false, code: dependencyBlocker.code, message: dependencyBlocker.message };
    }
    const payload = parseN6Payload(input.frozen_input.payload);
    if (!payload.ok) {
      return payload;
    }
    const loaded = await this.loadN6Context(payload.value);
    if (!loaded.ok) {
      return loaded;
    }
    const lineageBlocker = await this.n6LineageBlocker(input, payload.value, loaded.value);
    if (lineageBlocker) {
      return { ok: false, code: lineageBlocker.code, message: lineageBlocker.message };
    }
    return { ok: true, value: loaded.value };
  }

  private async prepareN4Context(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
  ): Promise<
    | { ok: true; value: N4PreparedContext }
    | { ok: false; code: string; message: string }
  > {
    const dependencyBlocker = this.runnerDependencyBlocker(input.node_id);
    if (dependencyBlocker) {
      return { ok: false, code: dependencyBlocker.code, message: dependencyBlocker.message };
    }
    const payload = parseN4Payload(input.frozen_input.payload);
    if (!payload.ok) {
      return payload;
    }

    const v1bRepository = this.runnerDependencies.v1bIntakeRepository!;
    const [snapshot, profile, readiness] = await Promise.all([
      v1bRepository.findIntakeSnapshotById(payload.value.intake_snapshot_ref.ref_id),
      v1bRepository.findResearchConstraintProfileById(payload.value.constraint_profile_ref.ref_id),
      v1bRepository.findReadinessAssessmentById(payload.value.intake_readiness_ref.ref_id),
    ]);
    if (!snapshot || !profile || !readiness) {
      return {
        ok: false,
        code: 'N4_FROZEN_AUTHORITY_NOT_FOUND',
        message: 'N4 requires frozen N1 snapshot, N2 constraint profile, and N3 readiness authorities.',
      };
    }
    const snapshotHash = hashSnapshotAuthority(snapshot);
    const profileHash = hashProfileAuthority(profile);
    const readinessHash = hashReadinessAuthority(readiness, {
      constraintProfileHash: profileHash,
      n2HandoffHash: payload.value.n2_handoff_hash,
      snapshotHash,
    });
    const lineageBlocker = n4LineageBlocker(payload.value, snapshot, profile, readiness, {
      profileHash,
      readinessHash,
      snapshotHash,
    });
    if (lineageBlocker) {
      return { ok: false, code: lineageBlocker.code, message: lineageBlocker.message };
    }
    if (readiness.recommendation !== 'ready_for_slice' || readiness.blockers.length > 0) {
      return {
        ok: false,
        code: 'N4_UPSTREAM_NOT_READY',
        message: 'N4 can only generate ResearchSlice options from an N3 ready_for_slice handoff.',
      };
    }
    let planningFeedback: TopicSelectionV1bN4PlanningLoopbackFeedback | undefined;
    if (payload.value.n5_loopback_feedback) {
      const fb = payload.value.n5_loopback_feedback;
      const researchSliceRepository = this.runnerDependencies.researchSliceRepository!;
      const [priorOptionSet, priorDecision] = await Promise.all([
        researchSliceRepository.findOptionSetById(fb.prior_option_set_ref.ref_id),
        researchSliceRepository.findSelectionDecisionById(fb.prior_selection_decision_ref.ref_id),
      ]);
      if (
        !priorOptionSet
        || priorOptionSet.title_card_id !== snapshot.title_card_id
        || !refsEqual(fb.prior_option_set_ref, buildOptionSetRef(priorOptionSet))
        || priorOptionSet.comparison_payload.authority_hash !== fb.prior_option_set_hash
      ) {
        return {
          ok: false,
          code: 'N4_N5_LOOPBACK_OPTION_SET_MISMATCH',
          message: 'N4 n5_loopback_feedback prior option set ref/hash does not match persisted authority.',
        };
      }
      if (
        !priorDecision
        || priorDecision.title_card_id !== snapshot.title_card_id
        || priorDecision.research_slice_option_set_id !== priorOptionSet.research_slice_option_set_id
        || priorDecision.decision !== 'request_more_options'
        || priorDecision.loopback_target !== 'plan_research_slice_run'
        || priorDecision.selection_rationale !== fb.human_rationale
        || priorDecision.loopback_reason_code !== fb.loopback_reason_code
        || canonicalHash(priorDecision.required_actions) !== canonicalHash(fb.required_actions ?? [])
      ) {
        return {
          ok: false,
          code: 'N4_N5_LOOPBACK_DECISION_MISMATCH',
          message: 'N4 n5_loopback_feedback prior N5 selection decision does not match persisted authority.',
        };
      }
      const runArtifacts = await this.controlPlane.listArtifactRefsByWorkflowRunId(input.workflow_run_id);
      const matchingN5Trace = runArtifacts.find((artifact) => {
        const trace = artifact.payload as unknown as TopicSelectionV1bWorkflowHarnessTracePayload | null;
        return (
          artifact.artifact_kind === 'trace'
          && trace?.payload_schema === TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_TRACE_PAYLOAD_SCHEMA_VERSION
          && trace.node_id === 'topic-selection.v1b.select-research-slice.v1'
          && trace.result?.route_decision === 'loopback'
          && trace.result?.authority_ref?.ref_id === priorDecision.slice_selection_decision_id
          && trace.result?.hashes?.authority_hash === fb.prior_selection_decision_hash
        );
      });
      if (!matchingN5Trace) {
        return {
          ok: false,
          code: 'N4_N5_LOOPBACK_DECISION_HASH_MISMATCH',
          message: 'N4 n5_loopback_feedback prior selection decision hash does not match any admitted N5 loopback trace in this run.',
        };
      }
      const priorOptions = await researchSliceRepository.listOptionsByOptionSetId(
        priorOptionSet.research_slice_option_set_id,
      );
      planningFeedback = {
        prior_selection_decision_ref: fb.prior_selection_decision_ref,
        prior_selection_decision_hash: fb.prior_selection_decision_hash,
        prior_option_set_ref: fb.prior_option_set_ref,
        prior_option_set_hash: fb.prior_option_set_hash,
        loopback_reason_code: fb.loopback_reason_code,
        human_rationale: fb.human_rationale,
        required_actions: fb.required_actions ?? [],
        prior_option_summaries: [...priorOptions]
          .sort((a, b) => a.option_ordinal - b.option_ordinal)
          .map((opt) => ({
            option_key: opt.option_key,
            slice_statement: opt.slice_statement,
            problem_space: opt.problem_space,
            target_setting: opt.target_setting,
            contribution_type_candidate: opt.contribution_type_candidate,
            evaluation_path: opt.evaluation_path,
            expected_claim: opt.expected_claim,
          })),
      };
    }
    return {
      ok: true,
      value: {
        payload: payload.value,
        snapshot,
        profile,
        readiness,
        snapshotHash,
        profileHash,
        readinessHash,
        planningInput: buildN4PlanningInput(snapshot, profile, readiness, planningFeedback),
      },
    };
  }

  async invokeNode(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
  ): Promise<TopicSelectionV1bWorkflowHarnessRunResult> {
    this.assertRequest(input);
    const historical = await this.findExactNativeHistory(input);
    if (historical) return historical;
    if (input.execution_spec?.execution_mode === 'codex_cli' && !input.semantic_artifacts?.length) {
      return this.invokeCliNode(input);
    }
    const policy = this.getNodePolicy(input.node_id);
    const runtimeAdmission = this.runtimeAdmission(policy, input);
    const hashContext = this.hashContext(input, runtimeAdmission.runtimeAdmissionHash);
    const replay = await this.findReplay(input, hashContext.nodeReplayKey);
    if (replay.exact) {
      const replayAuthorityBlocker = await this.replayAuthorityBlocker(replay.exact);
      if (replayAuthorityBlocker) {
        return this.persistBlockedResult(input, hashContext, {
          blockerCode: replayAuthorityBlocker.code,
          message: replayAuthorityBlocker.message,
        });
      }
      return assertResult(replay.exact);
    }

    if (replay.driftBlocker) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: replay.driftBlocker.code,
        message: replay.driftBlocker.message,
      });
    }

    const policyBlocker = this.policyBlocker(policy, input, hashContext);
    if (policyBlocker) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: policyBlocker.code,
        message: policyBlocker.message,
      });
    }
    if (runtimeAdmission.blocker) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: runtimeAdmission.blocker.code,
        message: runtimeAdmission.blocker.message,
      });
    }

    return this.invokeImplementedRunner(policy, input, hashContext);
  }

  private async findExactNativeHistory(input: TopicSelectionV1bWorkflowHarnessRunRequest) {
    if (!NATIVE_HISTORY_NODE_IDS.has(input.node_id)) return null;
    const artifacts = await this.controlPlane.listArtifactRefsByWorkflowRunId(input.workflow_run_id);
    const jsonHash = (value: unknown) => canonicalHash(JSON.parse(JSON.stringify(value)));
    const withoutGeneratedOutput = (request: TopicSelectionV1bWorkflowHarnessRunRequest) => {
      const { semantic_artifacts: _output, ...source } = request;
      return { ...source, run_mode: source.run_mode ?? 'product' };
    };
    for (const artifact of artifacts) {
      const trace = artifact.payload as unknown as TopicSelectionV1bWorkflowHarnessTracePayload | null;
      if (artifact.artifact_kind !== 'trace' || trace?.payload_schema !== TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_TRACE_PAYLOAD_SCHEMA_VERSION
        || trace.node_id !== input.node_id || trace.node_attempt_id !== input.node_attempt_id || trace.workflow_run_id !== input.workflow_run_id
        || !isRecord(trace.request) || !isRecord(trace.result) || !isRecord(trace.result.hashes) || !isRecord(trace.result.replay_identity)) continue;
      const cliKey = this.cliNodeCommitKey(trace.request);
      if (cliKey && artifact.stable_key !== `${cliKey}:result`
        && artifact.stable_key !== `${cliKey}:blocked:${canonicalHash(artifact.payload)}`) continue;
      const exact = input.execution_spec?.execution_mode === 'codex_cli' && !input.semantic_artifacts?.length
        ? trace.request.execution_spec?.execution_mode === 'codex_cli'
          && jsonHash(withoutGeneratedOutput(trace.request)) === jsonHash(withoutGeneratedOutput(input))
        : jsonHash(trace.request) === jsonHash(input);
      if (!exact) continue;
      if (!await this.hasNativeHistoryAnchor(artifact, trace)) continue;
      if (artifact.checksum !== canonicalHash(artifact.payload) || artifact.title_card_id !== (input.title_card_id ?? null)
        || artifact.workflow_run_id !== input.workflow_run_id || trace.result.node_id !== input.node_id
        || trace.result.workflow_run_id !== input.workflow_run_id || trace.result.node_attempt_id !== input.node_attempt_id
        || trace.node_replay_key !== trace.result.replay_identity.node_replay_key
        || trace.input_hash !== trace.result.hashes.frozen_input_hash
        || trace.input_hash !== hashV1bFrozenInput(input.frozen_input)) {
        throw new AppError(409, 'VERSION_CONFLICT', 'Historical node completion identity or checksum drifted.');
      }
      if (input.node_id === 'topic-selection.v1b.assess-topic-value.v1') {
        const artifact = trace.request.semantic_artifacts?.find(item => item.slot_id === 'n8_value_assessment_draft');
        if (artifact?.normalized_output_ref) {
          const output = await this.controlPlane.getArtifactRef(artifact.normalized_output_ref.ref_id);
          if (!output || output.checksum !== canonicalHash(output.payload) || output.checksum !== artifact.normalized_output_hash
            || output.checksum !== artifact.structured_output_hash || output.title_card_id !== (input.title_card_id ?? null)) {
            throw new AppError(409, 'VERSION_CONFLICT', 'Historical value output is missing or drifted.');
          }
          readTopicValueAssessmentDraft(artifact.output_contract, output.payload);
        }
      }
      if (trace.result.handoff_ref) {
        const handoff = await this.controlPlane.getArtifactRef(trace.result.handoff_ref.ref_id);
        if (!handoff || handoff.checksum !== canonicalHash(handoff.payload) || canonicalHash(handoff.payload) !== trace.result.hashes.handoff_hash) {
          throw new AppError(409, 'VERSION_CONFLICT', 'Historical value handoff content drifted.');
        }
      }
      const blocker = await this.replayAuthorityBlocker(trace.result);
      if (blocker) throw new AppError(409, 'VERSION_CONFLICT', blocker.message);
      const ref = buildRef('artifact_ref', artifact.artifact_ref_id, artifact.title_card_id);
      return assertResult({ ...trace.result, harness_trace_artifact_ref: ref, replay_provenance: { replayed: true,
        source_workflow_run_id: trace.workflow_run_id, source_node_attempt_id: trace.node_attempt_id,
        source_trace_artifact_ref: ref, node_replay_key: trace.node_replay_key } });
    }
    return null;
  }

  /** A public trace is diagnostic. Only its original native gate/snapshot can establish completion. */
  private async hasNativeHistoryAnchor(artifact: TopicSelectionArtifactRefRecord,
    trace: TopicSelectionV1bWorkflowHarnessTracePayload): Promise<boolean> {
    const request = trace.request;
    if (!isRecord(request) || !isRecord(trace.result) || !isRecord(trace.result.hashes)
      || !isRecord(trace.result.replay_identity)) return false;
    try { this.assertRequest(request); } catch (error) { if (error instanceof AppError) return false; throw error; }
    try { assertResult(trace.result); } catch (error) { if (error instanceof AppError) return false; throw error; }
    const gateRef = trace.result.gate_result_ref;
    if (!artifact.input_snapshot_id || gateRef?.ref_type !== 'readiness_gate_result') return false;
    const [snapshot, gate] = await Promise.all([this.controlPlane.getInputSnapshot(artifact.input_snapshot_id),
      this.controlPlane.getReadinessGateResult(gateRef.ref_id)]);
    if (!snapshot || !gate) return false;
    const contentHash = canonicalHash({ context_policy_version_id: snapshot.context_policy_version_id ?? null,
      payload: snapshot.payload, permission_refs: snapshot.permission_refs, policy_version: snapshot.policy_version ?? null,
      source_refs: snapshot.source_refs, target_ref: snapshot.target_ref });
    const saved = snapshot.payload;
    if (snapshot.snapshot_hash !== contentHash || gate.input_snapshot_id !== snapshot.input_snapshot_id
      || gate.workflow_run_id !== request.workflow_run_id || gate.title_card_id !== (request.title_card_id ?? null)
      || snapshot.title_card_id !== (request.title_card_id ?? null) || snapshot.created_by !== (request.created_by ?? 'system')
      || (snapshot.workspace_id ?? null) !== (request.workspace_id ?? null) || (gate.workspace_id ?? null) !== (request.workspace_id ?? null)
      || !refsEqual(gate.target_ref, snapshot.target_ref) || saved.node_id !== request.node_id
      || saved.policy_version !== request.policy_version || (saved.profile_id ?? null) !== (request.profile_id ?? null)
      || (saved.run_mode ?? null) !== (request.run_mode ?? null)
      || (saved.runtime_admission_hash != null && typeof saved.runtime_admission_hash !== 'string')) return false;
    // Older unprotected traces cannot authenticate ancillary operator intent absent from the original hash projection.
    if (!this.cliNodeCommitKey(request) && saved.request_identity_hash == null && request.operator_debate_request != null) return false;
    let original: HashContext;
    try { original = this.hashContext(request, saved.runtime_admission_hash as string | null); }
    catch (error) { if (error instanceof AppError) return false; throw error; }
    if (original.nodeReplayKey !== saved.node_replay_key || original.nodeReplayKey !== trace.node_replay_key
      || original.frozenInputHash !== saved.frozen_input_hash || original.executionSpecHash !== saved.execution_spec_hash
      || original.semanticArtifactHash !== saved.semantic_artifact_hash
      || (saved.request_identity_hash != null && saved.request_identity_hash !== canonicalHash(JSON.parse(JSON.stringify(request))))
      || canonicalHash(JSON.parse(JSON.stringify(gate.blockers))) !== canonicalHash(JSON.parse(JSON.stringify(trace.result.blockers)))
      || canonicalHash(JSON.parse(JSON.stringify(gate.warnings))) !== canonicalHash(JSON.parse(JSON.stringify(trace.result.warnings)))) return false;
    const result = trace.result;
    const expectedActor = request.actor ?? { actor_type: request.created_by ?? 'system' };
    const jsonHash = (value: unknown) => canonicalHash(JSON.parse(JSON.stringify(value)));
    if (jsonHash(result.replay_identity) !== jsonHash({ workflow_run_id: request.workflow_run_id,
      node_attempt_id: request.node_attempt_id, attempt_family_key: original.attemptFamilyKey,
      node_replay_key: original.nodeReplayKey }) || result.trace_snapshot_ref?.ref_type !== 'trace_snapshot'
      || result.transition_attempt_ref?.ref_type !== 'chain_transition_attempt') return false;
    const [nativeTrace, transition] = await Promise.all([
      this.controlPlane.getTraceSnapshot(result.trace_snapshot_ref.ref_id),
      this.controlPlane.getChainTransitionAttempt(result.transition_attempt_ref.ref_id),
    ]);
    if (!nativeTrace || !transition || nativeTrace.snapshot_hash !== canonicalHash({
      artifact_refs: nativeTrace.artifact_refs, lineage_link_refs: nativeTrace.lineage_link_refs,
      object_refs: nativeTrace.object_refs, payload: nativeTrace.payload, quality_signal_refs: nativeTrace.quality_signal_refs,
      target_ref: nativeTrace.target_ref, transition_attempt_refs: nativeTrace.transition_attempt_refs,
    }) || nativeTrace.payload.node_id !== request.node_id || nativeTrace.payload.node_replay_key !== original.nodeReplayKey
      || nativeTrace.payload.gate_status !== result.gate_status || !refsEqual(nativeTrace.target_ref, snapshot.target_ref)
      || nativeTrace.created_by !== snapshot.created_by || nativeTrace.title_card_id !== snapshot.title_card_id
      || (nativeTrace.workspace_id ?? null) !== (snapshot.workspace_id ?? null)
      || !nativeTrace.transition_attempt_refs.some(ref => refsEqual(ref, result.transition_attempt_ref!))
      || (result.handoff_ref != null && !nativeTrace.artifact_refs.some(ref => refsEqual(ref, result.handoff_ref!)))
      || transition.gate_result_id !== gate.readiness_gate_result_id || transition.input_snapshot_id !== snapshot.input_snapshot_id
      || transition.workflow_run_id !== request.workflow_run_id || transition.policy_version_id !== request.policy_version
      || transition.title_card_id !== snapshot.title_card_id || (transition.workspace_id ?? null) !== (snapshot.workspace_id ?? null)
      || !transition.target_ref || !refsEqual(transition.target_ref, snapshot.target_ref)
      || transition.actor.actor_type !== expectedActor.actor_type
      || (transition.actor.actor_id ?? null) !== (expectedActor.actor_id ?? null)) return false;
    if (saved.gate_status == null) {
      if (jsonHash(result.hashes) !== jsonHash(this.resultHashes(request, original, gate.blockers[0]?.code ?? ''))
        || result.error_code !== gate.blockers[0]?.code || result.failure_class !== 'policy_block') return false;
      return trace.result.gate_status === 'blocked' && trace.result.route_decision === 'blocked'
        && trace.result.authority_ref == null && trace.result.handoff_ref == null && gate.blockers.length > 0;
    }
    if (saved.gate_status !== trace.result.gate_status || saved.route_decision !== trace.result.route_decision
      || saved.authority_hash !== trace.result.hashes.authority_hash || saved.handoff_hash !== trace.result.hashes.handoff_hash) return false;
    if (nativeTrace.payload.route_decision !== result.route_decision
      || jsonHash(result.hashes) !== jsonHash(this.resultHashesForOutcome(request, original, {
        authorityHash: result.hashes.authority_hash, blockerCodes: gate.blockers.map(issue => issue.code),
        gateStatus: result.gate_status, handoffHash: result.hashes.handoff_hash,
        loopbackTargetCode: typeof saved.loopback_target_code === 'string' ? saved.loopback_target_code : null,
        routeDecision: result.route_decision, routeReasonCode: result.error_code ?? gate.blockers[0]?.code ?? null,
        routeTargetNodeId: saved.route_target_node_id as TopicSelectionV1bWorkflowHarnessNodeId | null,
        warningCodes: gate.warnings.map(issue => issue.code),
      }))) return false;
    if (result.authority_ref && !refsEqual(result.authority_ref, snapshot.target_ref)) return false;
    if (request.node_id === 'topic-selection.v1b.generate-topic-question-candidates.v1'
      && nativeTrace.payload.phase === 'T-147 N6 honest portfolio disposition') {
      const routes: Record<string, string> = { none_viable: 'stop_v1b_complete',
        evidence_expansion_required: 'expand_evidence', reframe_required: 'reframe_scope' };
      const outcome = nativeTrace.payload.portfolio_outcome;
      const output = request.semantic_artifacts?.find(item => item.slot_id === 'n6_question_candidate_draft');
      const outputRef = output?.normalized_output_ref ?? output?.support_artifact_ref;
      if (typeof outcome !== 'string' || routes[outcome] !== result.route_decision || result.gate_status !== 'admitted'
        || result.authority_ref != null || result.handoff_ref != null || gate.blockers.length
        || result.hashes.authority_hash != null || result.hashes.handoff_hash != null
        || !outputRef || !refsEqual(outputRef, snapshot.target_ref)) return false;
      const body = await this.controlPlane.getArtifactRef(outputRef.ref_id);
      const portfolio = body?.payload?.portfolio_disposition;
      return Boolean(body && body.checksum === canonicalHash(body.payload) && body.checksum === output?.structured_output_hash
        && nativeTrace.payload.draft_hash === body.checksum && isRecord(portfolio) && portfolio.outcome === outcome
        && nativeTrace.payload.portfolio_disposition_hash === canonicalHash(portfolio));
    }
    if (['invoke_next', 'stop_v1b_complete'].includes(trace.result.route_decision)) {
      const types: Record<string, string> = { 'topic-selection.v1b.generate-topic-question-candidates.v1': 'topic_question_candidate_set',
        'topic-selection.v1b.assess-topic-value.v1': 'topic_value_assessment',
        'topic-selection.v1b.decide-value-disposition.v1': 'value_disposition_decision',
        'topic-selection.v1b.create-draft-topic-package.v1': 'topic_package',
        'topic-selection.v1b.publish-v1c-input-bundle.v1': 'v1b_to_v1c_input_bundle' };
      if (trace.result.authority_ref?.ref_type !== types[request.node_id]
        || !refsEqual(trace.result.authority_ref, snapshot.target_ref) || gate.blockers.length > 0) return false;
    }
    return true;
  }

  private async invokeCliNode(input: TopicSelectionV1bWorkflowHarnessRunRequest): Promise<TopicSelectionV1bWorkflowHarnessRunResult> {
    const earlySlot = this.getNodePolicy(input.node_id).semantic_support_slots.find(slot =>
      ['n2_constraint_profile_semantic_support', 'n3_readiness_classification', 'n5_slice_selection_review'].includes(slot.slot_id));
    if (earlySlot) return this.invokeCliEarlySupport(input, earlySlot.slot_id as TopicSelectionV1bEarlySemanticSupportSlotId);
    if (input.node_id === 'topic-selection.v1b.materialize-topic-question-contract.v1') return this.invokeCliN7Admission(input);
    if (input.execution_spec?.model_option_id != null || ![
      'topic-selection.v1b.generate-research-slice-options.v1',
      'topic-selection.v1b.generate-topic-question-candidates.v1', 'topic-selection.v1b.assess-topic-value.v1',
    ].includes(input.node_id)) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'Codex CLI execution is supported only for the integrated N4/N6/N8 route, without gateway model options.');
    }
    const request = { ...input, run_mode: input.run_mode ?? 'product' as const };
    const policy = this.getNodePolicy(request.node_id);
    const admission = this.runtimeAdmission(policy, request);
    if (admission.blocker) throw new AppError(409, 'GATE_CONSTRAINT_FAILED', admission.blocker.message);
    // Verify frozen identity before any model work, including requests without a declared hash.
    const hashContext = this.hashContext(request, admission.runtimeAdmissionHash);
    const policyBlocker = this.policyBlocker(policy, request, hashContext);
    if (policyBlocker) throw new AppError(409, 'GATE_CONSTRAINT_FAILED', policyBlocker.message);
    let artifact: TopicSelectionV1bWorkflowHarnessSemanticSupportArtifactRef;
    if (request.node_id === 'topic-selection.v1b.generate-research-slice-options.v1') {
      const prepared = await this.prepareN4Context(request);
      if (!prepared.ok) throw new AppError(409, 'GATE_CONSTRAINT_FAILED', prepared.message);
      const generated = await this.n4ResearchSliceRuntime.generateDraftArtifact({
        request, planning_input: prepared.value.planningInput, execution_mode: 'codex_cli', run_mode: request.run_mode,
      });
      if (generated.status !== 'succeeded') {
        throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'N4 CLI did not produce an admitted draft.', { blocker_codes: generated.invocation_result.blocker_codes });
      }
      artifact = generated.semantic_artifact;
    } else if (request.node_id === 'topic-selection.v1b.generate-topic-question-candidates.v1') {
      const n7 = await this.n6InputCarriesN7LoopbackProjection(request);
      const n6 = await this.n6InputCarriesN6GateFailureProjection(request);
      if (!n7.ok || !n6.ok || (n7.value && n6.value)) {
        throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'N6 CLI requires one unambiguous frozen generation context.');
      }
      const generated = await this.n6DebateRuntime.runDivergentDebate({
        request, execution_mode: 'codex_cli', run_mode: request.run_mode,
        generation_mode: n7.value ? 'regeneration_after_n7_loopback' : n6.value ? 'regeneration_after_n6_gate_failure' : 'initial_from_n5',
      });
      if (generated.status !== 'completed' || generated.gate_draft.status !== 'succeeded') {
        throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'N6 CLI Debate did not produce an admitted draft.', { debate_status: generated.status });
      }
      artifact = generated.gate_draft.semantic_artifact;
    } else {
      const payload = parseN8Payload(request.frozen_input.payload);
      if (!payload.ok) throw new AppError(400, 'INVALID_PAYLOAD', payload.message);
      const debate = await this.resolveN8DebateAdmission(payload.value);
      if (!debate.ok) throw new AppError(409, 'GATE_CONSTRAINT_FAILED', debate.message);
      if (debate.value.input_mode === 'feedback_from_n8') {
        const generated = await this.n8DebateRuntime.runDebate({ request, execution_mode: 'codex_cli', run_mode: request.run_mode });
        if (generated.status !== 'completed' || generated.gate_draft.status !== 'succeeded') {
          throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'N8 CLI Debate did not produce an admitted draft.', { debate_status: generated.status });
        }
        artifact = generated.gate_draft.semantic_artifact;
      } else {
        const generated = await this.n8ValueAssessmentRuntime.generateDraftArtifact({ request, execution_mode: 'codex_cli', run_mode: request.run_mode,
          canReplayCompletedGate: async artifact => {
            const replayInput = { ...request, semantic_artifacts: [artifact] };
            const admission = this.runtimeAdmission(policy, replayInput);
            return Boolean((await this.findReplay(replayInput, this.hashContext(replayInput, admission.runtimeAdmissionHash).nodeReplayKey)).exact);
          } });
        if (generated.status !== 'succeeded') {
          throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'N8 CLI did not produce an admitted draft.', { blocker_codes: generated.invocation_result.blocker_codes });
        }
        artifact = generated.semantic_artifact;
      }
    }
    return this.invokeNode({ ...request, semantic_artifacts: [artifact] });
  }

  private async invokeCliEarlySupport(input: TopicSelectionV1bWorkflowHarnessRunRequest,
    slotId: TopicSelectionV1bEarlySemanticSupportSlotId): Promise<TopicSelectionV1bWorkflowHarnessRunResult> {
    if (input.execution_spec?.model_option_id != null || input.profile_id != null) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'Early CLI support uses the fixed optional slot without gateway options.');
    }
    // CLI selects an optional review; the node still consumes the exact Human/mechanical input.
    const { execution_spec: _execution, ...withoutExecution } = input;
    const request = { ...withoutExecution, run_mode: input.run_mode ?? 'product' as const };
    const { run_mode: _runMode, ...preflight } = request;
    const policy = this.getNodePolicy(request.node_id);
    const blocker = this.policyBlocker(policy, preflight, this.hashContext(preflight, null));
    if (blocker) throw new AppError(409, 'GATE_CONSTRAINT_FAILED', blocker.message);
    const key = `early-cli-input:${canonicalHash([request.workflow_run_id, request.node_attempt_id, slotId])}`;
    const requestHash = canonicalHash({ request, runtime: this.earlySemanticSupportRuntime.cliSupportIdentity(slotId, request.run_mode) });
    const receipt = await this.controlPlane.getArtifactRefByStableKey(key);
    let artifact: TopicSelectionV1bWorkflowHarnessSemanticSupportArtifactRef;
    if (receipt) {
      if (receipt.checksum !== canonicalHash(receipt.payload) || receipt.payload?.request_hash !== requestHash || !isRecord(receipt.payload.artifact)) {
        throw new AppError(409, 'VERSION_CONFLICT', 'Early CLI support request or runtime identity drifted.');
      }
      artifact = receipt.payload.artifact as unknown as TopicSelectionV1bWorkflowHarnessSemanticSupportArtifactRef;
    } else {
      const generated = await this.earlySemanticSupportRuntime.generateSupportArtifact({
        request, slot_id: slotId, execution_mode: 'codex_cli', run_mode: request.run_mode,
      });
      if (generated.status !== 'succeeded') throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Early CLI support did not succeed.', {
        blocker_codes: generated.invocation_result.blocker_codes,
      });
      artifact = generated.semantic_artifact;
      const payload = { request_hash: requestHash, artifact };
      await this.controlPlane.recordArtifactRef({ stable_key: key, workflow_run_id: request.workflow_run_id,
        workspace_id: request.workspace_id ?? null, title_card_id: request.title_card_id ?? null,
        artifact_kind: 'diagnostic', storage_kind: 'inline', payload, checksum: canonicalHash(payload), created_by: 'system' });
    }
    return this.invokeNode({ ...request, semantic_artifacts: [artifact] });
  }

  private async invokeCliN7Admission(input: TopicSelectionV1bWorkflowHarnessRunRequest): Promise<TopicSelectionV1bWorkflowHarnessRunResult> {
    if (input.execution_spec?.model_option_id != null || input.profile_id != null) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'N7 CLI support uses fixed slot profiles without gateway options.');
    }
    const payload = parseN7Payload(input.frozen_input.payload);
    if (!payload.ok || !['initial_from_n6', 'feedback_from_n8'].includes(payload.value.input_mode)) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'N7 CLI support requires an initial or N8 feedback context.');
    }
    const { cli_support_slots: requestedSlots, ...withoutSlots } = input;
    const slots = (requestedSlots ?? ['n7_n8_debate_admission_review']) as TopicSelectionV1bN7SupportSlotId[];
    // Preserve the completed default admission identity; explicit optional slots have their own receipt.
    const request = { ...withoutSlots, execution_spec: undefined, run_mode: input.run_mode ?? 'product' as const };
    const preflight = { ...request, run_mode: undefined };
    const policy = this.getNodePolicy(request.node_id);
    const blocker = this.policyBlocker(policy, preflight, this.hashContext(preflight, null));
    if (blocker) throw new AppError(409, 'GATE_CONSTRAINT_FAILED', blocker.message);
    const attemptKey = canonicalHash([request.workflow_run_id, request.node_attempt_id]);
    const receiptKey = `${requestedSlots ? 'n7-cli-input' : 'n7-cli-admission-input'}:${attemptKey}`;
    const otherReceipt = await this.controlPlane.getArtifactRefByStableKey(`${requestedSlots ? 'n7-cli-admission-input' : 'n7-cli-input'}:${attemptKey}`);
    if (otherReceipt) throw new AppError(409, 'VERSION_CONFLICT', 'N7 CLI support slots changed for an existing attempt.');
    const requestHash = canonicalHash({ request, runtime: requestedSlots
      ? slots.map(slot => this.n7SupportRuntime.cliAdmissionIdentity(request.run_mode, slot))
      : this.n7SupportRuntime.cliAdmissionIdentity(request.run_mode) });
    const receipt = await this.controlPlane.getArtifactRefByStableKey(receiptKey);
    let artifacts: TopicSelectionV1bWorkflowHarnessSemanticSupportArtifactRef[];
    if (receipt) {
      const saved = requestedSlots ? receipt.payload?.artifacts : receipt.payload?.artifact ? [receipt.payload.artifact] : null;
      if (receipt.checksum !== canonicalHash(receipt.payload)
        || !Array.isArray(saved) || saved.length !== slots.length || !saved.every(isRecord)) {
        throw new AppError(409, 'VERSION_CONFLICT', 'N7 CLI support request or runtime identity drifted.');
      }
      artifacts = saved as unknown as TopicSelectionV1bWorkflowHarnessSemanticSupportArtifactRef[];
      if (receipt.payload?.request_hash !== requestHash) {
        // A completed gate can replay its frozen context budget. Uncommitted output must still
        // match today's context policy; request, model, prompt and runner identity never relax.
        const frozenIdentities = slots.map((slot, index) => this.n7SupportRuntime.cliAdmissionIdentity(request.run_mode,
          slot, artifacts[index]?.context_policy_profile_hash ?? undefined));
        const frozenRequestHash = canonicalHash({ request, runtime: requestedSlots ? frozenIdentities : frozenIdentities[0] });
        const replayInput = { ...request, semantic_artifacts: artifacts };
        const admission = this.runtimeAdmission(policy, replayInput);
        const replay = await this.findReplay(replayInput, this.hashContext(replayInput, admission.runtimeAdmissionHash).nodeReplayKey);
        if (receipt.payload?.request_hash !== frozenRequestHash || !replay.exact) {
          throw new AppError(409, 'VERSION_CONFLICT', 'N7 CLI support request or runtime identity drifted before a verified completion.');
        }
      }
    } else {
      const loaded = await this.loadN7Context(request, payload.value);
      if (!loaded.ok) throw new AppError(409, 'GATE_CONSTRAINT_FAILED', loaded.message);
      const lineage = this.n7LineageBlocker(payload.value, loaded.value);
      if (lineage) throw new AppError(409, 'GATE_CONSTRAINT_FAILED', lineage.message);
      const feedbackClass = loaded.value.feedback?.feedback_class;
      if (feedbackClass === 'technical_failure') throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'N7 cannot review a technical N8 failure; retry N8.');
      const choice = this.chooseN7Candidate(payload.value, loaded.value, {
        grouping: null, debateAdmission: null, failedTrialSynthesis: null, deltaAdmission: null,
      });
      const exhausted = !choice.ok && choice.code === 'N7_CANDIDATE_TRIALS_EXHAUSTED';
      if ((feedbackClass === 'gate_rejected' && (slots.length !== 1 || slots[0] !== 'n7_n8_debate_admission_review'))
        || (slots.includes('n7_candidate_grouping') && !choice.ok)
        || (slots.includes('n7_failed_trial_synthesis') && (feedbackClass !== 'semantic_candidate_failure' || !exhausted))) {
        throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Requested N7 support does not apply to this candidate/feedback state.');
      }
      // Both receipt formats share a reservation before model work, including interrupted attempts.
      const claimKey = `n7-cli-support-request:${attemptKey}`;
      const claim = { receipt_key: receiptKey, request_hash: requestHash };
      try {
        await this.controlPlane.recordArtifactRef({ stable_key: claimKey, workflow_run_id: request.workflow_run_id,
          workspace_id: request.workspace_id ?? null, title_card_id: request.title_card_id ?? null,
          artifact_kind: 'diagnostic', storage_kind: 'inline', payload: claim, checksum: canonicalHash(claim), created_by: 'system' });
      } catch (error) {
        const winner = await this.controlPlane.getArtifactRefByStableKey(claimKey);
        if (!winner) throw error;
        if (winner.checksum !== canonicalHash(winner.payload) || canonicalHash(winner.payload) !== canonicalHash(claim)) {
          throw new AppError(409, 'VERSION_CONFLICT', 'N7 CLI support slots or request changed for an existing attempt.');
        }
      }
      artifacts = [];
      for (const slot of slots) {
        const generated = await this.n7SupportRuntime.generateSupportArtifact({
          request, slot_id: slot, execution_mode: 'codex_cli', run_mode: request.run_mode,
        });
        if (generated.status !== 'succeeded') throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'N7 CLI support did not succeed.', {
          blocker_codes: generated.invocation_result.blocker_codes,
          token_budget_gate_result: generated.invocation_result.token_budget_gate_result,
        });
        artifacts.push(generated.semantic_artifact);
      }
      const receiptPayload = requestedSlots ? { request_hash: requestHash, artifacts } : { request_hash: requestHash, artifact: artifacts[0]! };
      await this.controlPlane.recordArtifactRef({ stable_key: receiptKey,
        workspace_id: request.workspace_id ?? null, title_card_id: request.title_card_id ?? null,
        workflow_run_id: request.workflow_run_id, artifact_kind: 'diagnostic', storage_kind: 'inline',
        payload: receiptPayload, checksum: canonicalHash(receiptPayload), created_by: 'system' });
    }
    return this.invokeNode({ ...request, semantic_artifacts: artifacts });
  }

  private assertRequest(input: TopicSelectionV1bWorkflowHarnessRunRequest): void {
    if (!isRecord(input)) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'TopicSelection v1b workflow harness request must be an object.');
    }
    const record = input as unknown as Record<string, unknown>;
    if (input.cli_support_slots != null) {
      const slots = input.cli_support_slots;
      const allowed = this.getNodePolicy(input.node_id).semantic_support_slots.filter(slot => slot.allowed_effect === 'support_only').map(slot => slot.slot_id);
      if (input.execution_spec?.execution_mode !== 'codex_cli' || !Array.isArray(slots) || slots.length === 0
        || new Set(slots).size !== slots.length || slots.some(slot => !allowed.includes(slot) || !TOPIC_SELECTION_V1B_CLI_SUPPORT_SLOTS.includes(slot))
        || !['topic-selection.v1b.generate-topic-question-candidates.v1', 'topic-selection.v1b.materialize-topic-question-contract.v1'].includes(input.node_id)
        || (input.node_id === 'topic-selection.v1b.materialize-topic-question-contract.v1'
          && !['initial_from_n6', 'feedback_from_n8'].includes(String(input.frozen_input?.payload?.input_mode)))
        || (input.semantic_artifacts?.length && (input.node_id !== 'topic-selection.v1b.generate-topic-question-candidates.v1'
          || input.semantic_artifacts.some(artifact => artifact.slot_id !== 'n6_question_candidate_draft')))) {
        throw new AppError(400, 'INVALID_PAYLOAD', 'CLI support slots require an explicit CLI invocation and supported node slots; support answers are generated internally.');
      }
    }
    const unknownKeys = Object.keys(record).filter((key) => !ALLOWED_REQUEST_KEYS.has(key));
    if (unknownKeys.length > 0) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'TopicSelection v1b workflow harness request contains unsupported fields.', {
        unsupported_fields: unknownKeys,
      });
    }
    if (input.schema_version !== TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_RUN_REQUEST_SCHEMA_VERSION) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'schema_version is invalid.');
    }
    assertNonEmpty(input.workflow_run_id, 'workflow_run_id');
    assertNonEmpty(input.node_attempt_id, 'node_attempt_id');
    assertNonEmpty(input.policy_version, 'policy_version');
    assertOptionalStringId(input.workspace_id, 'workspace_id');
    assertOptionalStringId(input.title_card_id, 'title_card_id');
    assertOptionalStringId(input.attempt_family_key, 'attempt_family_key');
    assertOptionalRunMode(input.run_mode, 'run_mode');
    assertOptionalStringId(input.profile_id, 'profile_id');
    // D-30: operator_debate_request is an N8-only, submission-time declaration — fail closed on
    // any other node (there is no post-admission re-entry path; see the contract docblock).
    if (input.operator_debate_request != null) {
      if (input.node_id !== 'topic-selection.v1b.assess-topic-value.v1') {
        throw new AppError(400, 'INVALID_PAYLOAD', 'operator_debate_request is only supported on the N8 assess-topic-value node.');
      }
      const request = input.operator_debate_request;
      if (!isRecord(request)
        || typeof request.reason !== 'string' || request.reason.trim().length === 0
        || typeof request.requested_by !== 'string' || request.requested_by.trim().length === 0) {
        throw new AppError(400, 'INVALID_PAYLOAD', 'operator_debate_request requires non-empty reason and requested_by.');
      }
    }
    this.getNodePolicy(input.node_id);
    if (!input.frozen_input || typeof input.frozen_input !== 'object') {
      throw new AppError(400, 'INVALID_PAYLOAD', 'frozen_input is required.');
    }
    const frozenInputRecord = input.frozen_input as unknown as Record<string, unknown>;
    const unknownFrozenInputKeys = Object.keys(frozenInputRecord)
      .filter((key) => (
        key !== 'input_contract'
        && key !== 'snapshot_kind'
        && key !== 'source_refs'
        && key !== 'payload'
        && key !== 'frozen_input_hash'
      ));
    if (unknownFrozenInputKeys.length > 0) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'frozen_input contains unsupported fields.', {
        unsupported_fields: unknownFrozenInputKeys,
      });
    }
    assertNonEmpty(input.frozen_input.input_contract, 'frozen_input.input_contract');
    assertNonEmpty(input.frozen_input.snapshot_kind, 'frozen_input.snapshot_kind');
    if (!Array.isArray(input.frozen_input.source_refs)) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'frozen_input.source_refs must be an array.');
    }
    if (input.frozen_input.source_refs.length === 0) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'frozen_input.source_refs must include at least one frozen source ref.');
    }
    input.frozen_input.source_refs.forEach((sourceRef, index) => {
      assertFunctionalRef(sourceRef, `frozen_input.source_refs[${index}]`);
    });
    if (!isRecord(input.frozen_input.payload)) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'frozen_input.payload must be an object.');
    }
    const declaredHash = input.frozen_input.frozen_input_hash?.trim() || null;
    if (declaredHash && !HASH_PATTERN.test(declaredHash)) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'frozen_input_hash must be a sha256 hex hash.');
    }
    if (input.execution_spec) {
      if (!isRecord(input.execution_spec)) {
        throw new AppError(400, 'INVALID_PAYLOAD', 'execution_spec must be an object.');
      }
      const specRecord = input.execution_spec as unknown as Record<string, unknown>;
      const specKeys = Object.keys(specRecord);
      const unknownSpecKeys = specKeys.filter((key) => key !== 'execution_mode' && key !== 'model_option_id');
      if (unknownSpecKeys.length > 0) {
        throw new AppError(400, 'INVALID_PAYLOAD', 'execution_spec contains unsupported fields.', {
          unsupported_fields: unknownSpecKeys,
        });
      }
      if (!['codex_cli', 'mocked_llm', 'codex_assisted', 'provider_llm'].includes(input.execution_spec.execution_mode)) {
        throw new AppError(400, 'INVALID_PAYLOAD', 'execution_spec.execution_mode is invalid.');
      }
      assertOptionalStringId(input.execution_spec.model_option_id, 'execution_spec.model_option_id');
      if (input.execution_spec.model_option_id && input.execution_spec.execution_mode !== 'provider_llm') {
        throw new AppError(400, 'INVALID_PAYLOAD', 'model_option_id requires execution_mode=provider_llm.');
      }
    }
    if (input.semantic_artifacts !== undefined && input.semantic_artifacts !== null) {
      if (!Array.isArray(input.semantic_artifacts)) {
        throw new AppError(400, 'INVALID_PAYLOAD', 'semantic_artifacts must be an array or null.');
      }
      input.semantic_artifacts.forEach((artifact, index) => {
        this.assertSemanticSupportArtifact(artifact, `semantic_artifacts[${index}]`);
      });
    }
    if (input.actor !== undefined && input.actor !== null) {
      assertActorRef(input.actor, 'actor');
    }
    if (input.created_by !== undefined && !ACTOR_TYPE_SET.has(input.created_by)) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'created_by is invalid.');
    }
  }

  private assertSemanticSupportArtifact(
    value: unknown,
    fieldName: string,
  ): asserts value is TopicSelectionV1bWorkflowHarnessSemanticSupportArtifactRef {
    if (!isRecord(value)) {
      throw new AppError(400, 'INVALID_PAYLOAD', `${fieldName} must be an object.`);
    }
    const allowedKeys = new Set([
      'slot_id',
      'node_id',
      'execution_mode',
      'run_mode',
      'allowed_effect',
      'support_artifact_ref',
      'support_artifact_hash',
      'normalized_output_ref',
      'normalized_output_hash',
      'output_contract',
      'profile_id',
      'model_option_id',
      'input_hash',
      'prompt_packet_hash',
      'structured_output_hash',
      'adapter_policy_version',
      'slot_spec_hash',
      'provenance_ref',
      'runtime_provenance_class',
      'debate_derivation',
      'context_policy_profile_id',
      'context_policy_profile_version',
      'context_policy_profile_hash',
      'prompt_variant_key',
      'runtime_invocation_context_hash',
      'redaction_policy',
      'source_hashes',
      'runtime_audit_ref',
      'runtime_audit_hash',
      'compression_report_ref',
      'compression_report_hash',
      'compressed_context_hash',
    ]);
    const unknownKeys = Object.keys(value).filter((key) => !allowedKeys.has(key));
    if (unknownKeys.length > 0) {
      throw new AppError(400, 'INVALID_PAYLOAD', `${fieldName} contains unsupported fields.`, {
        unsupported_fields: unknownKeys,
      });
    }
    if (!SEMANTIC_SLOT_ID_SET.has(value.slot_id as string)) {
      throw new AppError(400, 'INVALID_PAYLOAD', `${fieldName}.slot_id is invalid.`);
    }
    this.getNodePolicy(value.node_id as TopicSelectionV1bWorkflowHarnessNodeId);
    if (!SEMANTIC_ARTIFACT_EXECUTION_MODE_SET.has(value.execution_mode as string)) {
      throw new AppError(400, 'INVALID_PAYLOAD', `${fieldName}.execution_mode is invalid.`);
    }
    if (value.run_mode === undefined || value.run_mode === null) {
      throw new AppError(400, 'INVALID_PAYLOAD', `${fieldName}.run_mode is required.`);
    }
    assertOptionalRunMode(value.run_mode as TopicSelectionAgentRunMode | null | undefined, `${fieldName}.run_mode`);
    if (!SEMANTIC_ALLOWED_EFFECT_SET.has(value.allowed_effect as string)) {
      throw new AppError(400, 'INVALID_PAYLOAD', `${fieldName}.allowed_effect is invalid.`);
    }
    assertFunctionalRef(value.support_artifact_ref, `${fieldName}.support_artifact_ref`, { allowLegacyRef: false });
    assertHash(value.support_artifact_hash as string | null | undefined, `${fieldName}.support_artifact_hash`);
    if (value.normalized_output_ref !== null) {
      assertFunctionalRef(value.normalized_output_ref, `${fieldName}.normalized_output_ref`, { allowLegacyRef: false });
    }
    assertHash(value.normalized_output_hash as string | null | undefined, `${fieldName}.normalized_output_hash`);
    assertNonEmpty(value.output_contract as string | null | undefined, `${fieldName}.output_contract`);
    assertNonEmpty(value.profile_id as string | null | undefined, `${fieldName}.profile_id`);
    if (value.model_option_id === undefined) {
      throw new AppError(400, 'INVALID_PAYLOAD', `${fieldName}.model_option_id is required.`);
    }
    assertOptionalStringId(value.model_option_id as string | null | undefined, `${fieldName}.model_option_id`);
    if (value.execution_mode === 'provider_llm' && !value.model_option_id) {
      throw new AppError(400, 'INVALID_PAYLOAD', `${fieldName}.model_option_id is required for provider_llm.`);
    }
    if (value.execution_mode !== 'provider_llm' && value.model_option_id) {
      throw new AppError(400, 'INVALID_PAYLOAD', `${fieldName}.model_option_id requires execution_mode=provider_llm.`);
    }
    assertHash(value.input_hash as string | null | undefined, `${fieldName}.input_hash`);
    assertHash(value.prompt_packet_hash as string | null | undefined, `${fieldName}.prompt_packet_hash`);
    assertHash(value.structured_output_hash as string | null | undefined, `${fieldName}.structured_output_hash`);
    assertNonEmpty(value.adapter_policy_version as string | null | undefined, `${fieldName}.adapter_policy_version`);
    assertHash(value.slot_spec_hash as string | null | undefined, `${fieldName}.slot_spec_hash`);
    assertFunctionalRef(value.provenance_ref, `${fieldName}.provenance_ref`, { allowLegacyRef: false });
    if (!RUNTIME_PROVENANCE_CLASS_SET.has(value.runtime_provenance_class as string)) {
      throw new AppError(400, 'INVALID_PAYLOAD', `${fieldName}.runtime_provenance_class is invalid.`);
    }
    if (value.runtime_provenance_class === 'debate_derived') {
      const derivation = value.debate_derivation;
      const keys = ['parent_output_ref', 'parent_output_hash', 'parent_profile_id', 'parent_slot_id', 'projection_key', 'loop_transcript_hash'];
      if (!isRecord(derivation) || Object.keys(derivation).some(key => !keys.includes(key))
        || !['n6_question_candidate_draft', 'n8_value_assessment_draft'].includes(value.slot_id as string)
        || (value.execution_mode !== 'codex_cli' && (value.slot_id !== 'n8_value_assessment_draft'
          || !['codex_assisted', 'mocked_llm'].includes(value.execution_mode as string)))
        || value.allowed_effect !== 'model_draft_for_gate'
        || !value.runtime_audit_ref || !value.runtime_audit_hash) {
        throw new AppError(400, 'INVALID_PAYLOAD', `${fieldName} has an invalid Debate derivation contract.`);
      }
      assertFunctionalRef(derivation.parent_output_ref, `${fieldName}.debate_derivation.parent_output_ref`, { allowLegacyRef: false });
      for (const key of ['parent_output_hash', 'loop_transcript_hash']) {
        assertHash(derivation[key] as string | undefined, `${fieldName}.debate_derivation.${key}`);
      }
      for (const key of ['parent_profile_id', 'parent_slot_id', 'projection_key']) {
        assertNonEmpty(derivation[key] as string | undefined, `${fieldName}.debate_derivation.${key}`);
      }
    } else if (value.debate_derivation !== undefined) {
      throw new AppError(400, 'INVALID_PAYLOAD', `${fieldName}.debate_derivation requires debate_derived provenance.`);
    }
    assertOptionalStringId(
      value.context_policy_profile_id as string | null | undefined,
      `${fieldName}.context_policy_profile_id`,
    );
    assertOptionalStringId(
      value.context_policy_profile_version as string | null | undefined,
      `${fieldName}.context_policy_profile_version`,
    );
    assertOptionalHash(
      value.context_policy_profile_hash as string | null | undefined,
      `${fieldName}.context_policy_profile_hash`,
    );
    assertOptionalStringId(value.prompt_variant_key as string | null | undefined, `${fieldName}.prompt_variant_key`);
    assertOptionalHash(
      value.runtime_invocation_context_hash as string | null | undefined,
      `${fieldName}.runtime_invocation_context_hash`,
    );
    assertOptionalStringId(value.redaction_policy as string | null | undefined, `${fieldName}.redaction_policy`);
    assertSourceHashMap(value.source_hashes, `${fieldName}.source_hashes`);
    if (value.runtime_audit_ref !== null) {
      assertFunctionalRef(value.runtime_audit_ref, `${fieldName}.runtime_audit_ref`, { allowLegacyRef: false });
    }
    assertOptionalHash(value.runtime_audit_hash as string | null | undefined, `${fieldName}.runtime_audit_hash`);
    if (value.compression_report_ref !== null) {
      assertFunctionalRef(value.compression_report_ref, `${fieldName}.compression_report_ref`, { allowLegacyRef: false });
    }
    assertOptionalHash(
      value.compression_report_hash as string | null | undefined,
      `${fieldName}.compression_report_hash`,
    );
    assertOptionalHash(
      value.compressed_context_hash as string | null | undefined,
      `${fieldName}.compressed_context_hash`,
    );
    if (value.runtime_provenance_class === 'runtime_verified') {
      assertRuntimeVerifiedSupportArtifact(
        value as unknown as TopicSelectionV1bWorkflowHarnessSemanticSupportArtifactRef,
        fieldName,
      );
    }
  }

  private hashContext(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    runtimeAdmissionHash: string | null,
  ): HashContext {
    // Single source of truth (T-115): frozen-input envelope hash shape shared
    // with V1bSliceHumanSelectionService via the harness-authority-hash module.
    const computedFrozenInputHash = hashV1bFrozenInput(input.frozen_input);
    const declaredFrozenInputHash = input.frozen_input.frozen_input_hash?.trim() || null;
    if (declaredFrozenInputHash && declaredFrozenInputHash !== computedFrozenInputHash) {
      throw new AppError(409, 'VERSION_CONFLICT', 'frozen_input_hash does not match frozen_input payload.');
    }
    const frozenInputHash = declaredFrozenInputHash ?? computedFrozenInputHash;
    const executionSpecHash = canonicalHash(input.cli_support_slots ? {
      execution_spec: input.execution_spec, cli_support_slots: input.cli_support_slots,
      runtime: this.n6LoopbackTriageRuntime.cliIdentity(input.run_mode ?? 'product'),
    } : input.execution_spec ?? null);
    const semanticArtifacts = input.semantic_artifacts ?? [];
    const semanticArtifactHash = semanticArtifacts.length > 0 ? canonicalHash(semanticArtifacts) : null;
    const attemptFamilyKey = input.attempt_family_key?.trim() || canonicalHash({
      node_id: input.node_id,
      policy_version: input.policy_version,
      source_refs: input.frozen_input.source_refs,
    });
    const nodeReplayKey = canonicalHash({
      attempt_family_key: attemptFamilyKey,
      execution_spec_hash: executionSpecHash,
      frozen_input_hash: frozenInputHash,
      node_attempt_id: input.node_attempt_id,
      node_id: input.node_id,
      output_schema_version: TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_RUN_RESULT_SCHEMA_VERSION,
      policy_version: input.policy_version,
      runtime_admission_hash: runtimeAdmissionHash,
      semantic_artifact_hash: semanticArtifactHash,
    });
    return {
      frozenInputHash,
      executionSpecHash,
      semanticArtifactHash,
      runtimeAdmissionHash,
      attemptFamilyKey,
      nodeReplayKey,
    };
  }

  private async findReplay(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    nodeReplayKey: string,
  ): Promise<ReplayLookup> {
    const cliCommitKey = this.cliNodeCommitKey(input);
    const artifacts = await this.controlPlane.listArtifactRefsByWorkflowRunId(input.workflow_run_id);
    const candidates = artifacts
      .filter((artifact) => artifact.artifact_kind === 'trace')
      .filter((artifact) => !cliCommitKey || artifact.stable_key === `${cliCommitKey}:result`
        || artifact.stable_key === `${cliCommitKey}:blocked:${canonicalHash(artifact.payload)}`)
      .filter((artifact) => {
        const payload = artifact.payload as Partial<TopicSelectionV1bWorkflowHarnessTracePayload> | null;
        return payload?.payload_schema === TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_TRACE_PAYLOAD_SCHEMA_VERSION
          && payload.node_id === input.node_id
          && payload.node_attempt_id === input.node_attempt_id;
      })
      .sort((left, right) => right.created_at.localeCompare(left.created_at));

    const traceArtifacts: TopicSelectionArtifactRefRecord[] = [];
    for (const artifact of candidates) {
      if (NATIVE_HISTORY_NODE_IDS.has(input.node_id)
        && !await this.hasNativeHistoryAnchor(artifact, artifact.payload as unknown as TopicSelectionV1bWorkflowHarnessTracePayload)) continue;
      traceArtifacts.push(artifact);
    }

    for (const artifact of traceArtifacts) {
      if (cliCommitKey && artifact.checksum !== canonicalHash(artifact.payload)) {
        throw new AppError(409, 'VERSION_CONFLICT', 'CLI node completion checksum differs from its persisted content.');
      }
      const payload = artifact.payload as unknown as TopicSelectionV1bWorkflowHarnessTracePayload;
      if (payload.node_replay_key !== nodeReplayKey) {
        continue;
      }
      const traceArtifactRef = buildRef(
        'artifact_ref',
        artifact.artifact_ref_id,
        artifact.title_card_id ?? input.title_card_id ?? null,
      );
      return {
        exact: {
          ...payload.result,
          harness_trace_artifact_ref: traceArtifactRef,
          replay_provenance: {
            replayed: true,
            source_workflow_run_id: payload.workflow_run_id,
            source_node_attempt_id: payload.node_attempt_id,
            source_trace_artifact_ref: traceArtifactRef,
            node_replay_key: payload.node_replay_key,
          },
        },
        driftBlocker: null,
      };
    }

    const driftBlocker = traceArtifacts.length > 0
      ? this.replayDriftBlocker(traceArtifacts[0]!.payload as unknown as TopicSelectionV1bWorkflowHarnessTracePayload, input)
      : null;
    return {
      exact: null,
      driftBlocker,
    };
  }

  private async replayAuthorityBlocker(
    result: TopicSelectionV1bWorkflowHarnessRunResult,
  ): Promise<{ code: string; message: string } | null> {
    const refsToVerify: TopicSelectionFunctionalRef[] = [];
    if (result.authority_ref) {
      refsToVerify.push(result.authority_ref);
    }
    if (result.handoff_ref?.ref_type === 'artifact_ref') {
      const handoffArtifact = await this.controlPlane.getArtifactRef(result.handoff_ref.ref_id);
      if (!handoffArtifact) {
        return {
          code: 'REPLAY_HANDOFF_ARTIFACT_NOT_FOUND',
          message: 'Replay trace references a handoff artifact that no longer exists.',
        };
      }
      if (isRecord(handoffArtifact.payload) && isFunctionalRefArray(handoffArtifact.payload.required_refs)) {
        refsToVerify.push(...handoffArtifact.payload.required_refs);
      }
    }

    for (const ref of uniqueRefs(refsToVerify)) {
      const exists = await this.authorityRefExists(ref);
      if (exists === false) {
        return {
          code: 'REPLAY_AUTHORITY_REF_NOT_FOUND',
          message: `Replay trace references missing authority ${ref.ref_type}:${ref.ref_id}.`,
        };
      }
    }
    return null;
  }

  private async authorityRefExists(ref: TopicSelectionFunctionalRef): Promise<boolean | null> {
    switch (ref.ref_type) {
      case 'artifact_ref':
        return Boolean(await this.controlPlane.getArtifactRef(ref.ref_id));
      case 'readiness_gate_result':
        return Boolean(await this.controlPlane.getReadinessGateResult(ref.ref_id));
      case 'trace_snapshot':
        return Boolean(await this.controlPlane.getTraceSnapshot(ref.ref_id));
      case 'v1a_to_v1b_input_bundle':
        return this.runnerDependencies.needValidationRepository
          ? Boolean(await this.runnerDependencies.needValidationRepository.findV1aToV1bInputBundleById(ref.ref_id))
          : null;
      case 'v1b_intake_snapshot':
        return this.runnerDependencies.v1bIntakeRepository
          ? Boolean(await this.runnerDependencies.v1bIntakeRepository.findIntakeSnapshotById(ref.ref_id))
          : null;
      case 'research_constraint_profile':
        return this.runnerDependencies.v1bIntakeRepository
          ? Boolean(await this.runnerDependencies.v1bIntakeRepository.findResearchConstraintProfileById(ref.ref_id))
          : null;
      case 'v1b_intake_readiness_assessment':
        return this.runnerDependencies.v1bIntakeRepository
          ? Boolean(await this.runnerDependencies.v1bIntakeRepository.findReadinessAssessmentById(ref.ref_id))
          : null;
      case 'plan_research_slice_run':
        return this.runnerDependencies.researchSliceRepository
          ? Boolean(await this.runnerDependencies.researchSliceRepository.findPlanRunById(ref.ref_id))
          : null;
      case 'research_slice_option_set':
        return this.runnerDependencies.researchSliceRepository
          ? Boolean(await this.runnerDependencies.researchSliceRepository.findOptionSetById(ref.ref_id))
          : null;
      case 'research_slice_option':
        return this.runnerDependencies.researchSliceRepository
          ? Boolean(await this.runnerDependencies.researchSliceRepository.findOptionById(ref.ref_id))
          : null;
      case 'slice_selection_decision':
      case 'research_slice_selection_decision':
        return this.runnerDependencies.researchSliceRepository
          ? Boolean(await this.runnerDependencies.researchSliceRepository.findSelectionDecisionById(ref.ref_id))
          : null;
      case 'research_slice':
        return this.runnerDependencies.researchSliceRepository
          ? Boolean(await this.runnerDependencies.researchSliceRepository.findResearchSliceById(ref.ref_id))
          : null;
      case 'form_topic_question_run':
        return this.runnerDependencies.topicQuestionRepository
          ? Boolean(await this.runnerDependencies.topicQuestionRepository.findFormationRunById(ref.ref_id))
          : null;
      case 'topic_question_frame':
        return this.runnerDependencies.topicQuestionRepository
          ? Boolean(await this.runnerDependencies.topicQuestionRepository.findQuestionFrameById(ref.ref_id))
          : null;
      case 'topic_question_candidate_set':
        return this.runnerDependencies.topicQuestionRepository
          ? Boolean(await this.runnerDependencies.topicQuestionRepository.findCandidateSetById(ref.ref_id))
          : null;
      case 'topic_question_candidate':
        return this.runnerDependencies.topicQuestionRepository
          ? Boolean(await this.runnerDependencies.topicQuestionRepository.findCandidateById(ref.ref_id))
          : null;
      case 'topic_question_selection_decision':
        return this.runnerDependencies.topicQuestionRepository
          ? Boolean(await this.runnerDependencies.topicQuestionRepository.findSelectionDecisionById(ref.ref_id))
          : null;
      case 'topic_question':
        return this.runnerDependencies.topicQuestionRepository
          ? Boolean(await this.runnerDependencies.topicQuestionRepository.findTopicQuestionById(ref.ref_id))
          : null;
      case 'topic_question_contract':
        return this.runnerDependencies.topicQuestionRepository
          ? Boolean(await this.runnerDependencies.topicQuestionRepository.findTopicQuestionContractById(ref.ref_id))
          : null;
      case 'topic_question_answerability_plan':
        return this.runnerDependencies.topicQuestionRepository
          ? Boolean(await this.runnerDependencies.topicQuestionRepository.findAnswerabilityPlanById(ref.ref_id))
          : null;
      case 'assess_topic_value_run':
        return this.runnerDependencies.valueAssessmentRepository
          ? Boolean(await this.runnerDependencies.valueAssessmentRepository.findAssessmentRunById(ref.ref_id))
          : null;
      case 'topic_value_input_snapshot':
        return this.runnerDependencies.valueAssessmentRepository
          ? Boolean(await this.runnerDependencies.valueAssessmentRepository.findInputSnapshotById(ref.ref_id))
          : null;
      case 'topic_value_assessment':
        return this.runnerDependencies.valueAssessmentRepository
          ? Boolean(await this.runnerDependencies.valueAssessmentRepository.findAssessmentById(ref.ref_id))
          : null;
      case 'value_reasoning_memo':
        return this.runnerDependencies.valueAssessmentRepository
          ? Boolean(await this.runnerDependencies.valueAssessmentRepository.findReasoningMemoById(ref.ref_id))
          : null;
      case 'value_disposition_decision':
        return this.runnerDependencies.valueAssessmentRepository
          ? Boolean(await this.runnerDependencies.valueAssessmentRepository.findDispositionDecisionById(ref.ref_id))
          : null;
      case 'topic_package':
        return this.runnerDependencies.topicPackageRepository
          ? Boolean(await this.runnerDependencies.topicPackageRepository.findPackageById(ref.ref_id))
          : null;
      case 'package_trace_boundary_check':
        return this.runnerDependencies.topicPackageRepository
          ? Boolean(await this.runnerDependencies.topicPackageRepository.findTraceBoundaryCheckById(ref.ref_id))
          : null;
      case 'package_readiness_assessment':
      case 'topic_package_readiness_assessment':
        return this.runnerDependencies.topicPackageRepository
          ? Boolean(await this.runnerDependencies.topicPackageRepository.findReadinessAssessmentById(ref.ref_id))
          : null;
      case 'v1b_to_v1c_input_bundle':
        return this.runnerDependencies.topicPackageRepository
          ? Boolean(await this.runnerDependencies.topicPackageRepository.findV1cInputBundleById(ref.ref_id))
          : null;
      default:
        return null;
    }
  }

  private replayDriftBlocker(
    existingPayload: TopicSelectionV1bWorkflowHarnessTracePayload,
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
  ): { code: string; message: string } {
    const policy = this.getNodePolicy(input.node_id);
    const runtimeAdmission = this.runtimeAdmission(policy, input);
    const hashContext = this.hashContext(input, runtimeAdmission.runtimeAdmissionHash);
    const mismatchFields: ReplayDriftField[] = [];
    if (existingPayload.result.hashes.frozen_input_hash !== hashContext.frozenInputHash) {
      mismatchFields.push('frozen_input_hash');
    }
    if (existingPayload.result.hashes.execution_spec_hash !== hashContext.executionSpecHash) {
      mismatchFields.push('execution_spec_hash');
    }
    if ((existingPayload.result.hashes.semantic_artifact_hash ?? null) !== hashContext.semanticArtifactHash) {
      mismatchFields.push('semantic_artifact_hash');
    }
    if ((existingPayload.result.hashes.runtime_admission_hash ?? null) !== hashContext.runtimeAdmissionHash) {
      mismatchFields.push('runtime_admission_hash');
    }
    if (existingPayload.result.replay_identity.attempt_family_key !== hashContext.attemptFamilyKey) {
      mismatchFields.push('attempt_family_key');
    }
    if (existingPayload.request.policy_version !== input.policy_version) {
      mismatchFields.push('policy_version');
    }

    const code = this.replayDriftCode(mismatchFields);
    return {
      code,
      message: `node_attempt_id replay identity does not match the existing attempt: ${mismatchFields.join(', ') || 'node_replay_key'}.`,
    };
  }

  private replayDriftCode(mismatchFields: ReplayDriftField[]): string {
    if (
      mismatchFields.includes('execution_spec_hash')
      && mismatchFields.every((field) => field === 'execution_spec_hash' || field === 'runtime_admission_hash')
    ) {
      return 'REPLAY_EXECUTION_SPEC_HASH_MISMATCH';
    }
    if (mismatchFields.length !== 1) {
      return 'REPLAY_IDENTITY_MISMATCH';
    }
    switch (mismatchFields[0]) {
      case 'frozen_input_hash':
        return 'REPLAY_INPUT_HASH_MISMATCH';
      case 'execution_spec_hash':
        return 'REPLAY_EXECUTION_SPEC_HASH_MISMATCH';
      case 'semantic_artifact_hash':
        return 'REPLAY_SEMANTIC_ARTIFACT_HASH_MISMATCH';
      case 'runtime_admission_hash':
        return 'REPLAY_RUNTIME_ADMISSION_HASH_MISMATCH';
      case 'attempt_family_key':
        return 'REPLAY_ATTEMPT_FAMILY_MISMATCH';
      case 'policy_version':
        return 'REPLAY_POLICY_VERSION_MISMATCH';
    }
  }

  private runtimeAdmission(
    policy: TopicSelectionV1bWorkflowHarnessNodePolicy,
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
  ): RuntimeAdmissionResult {
    const semanticArtifacts = input.semantic_artifacts ?? [];
    const admissionRecords: Record<string, unknown>[] = [];
    const blocker = this.runtimeAdmissionBlocker(policy, input, admissionRecords);
    const runtimeSurfacePresent = policy.execution_kind === 'model_like'
      || input.run_mode != null
      || input.profile_id != null
      || input.execution_spec != null
      || semanticArtifacts.length > 0;

    return {
      runtimeAdmissionHash: runtimeSurfacePresent
        ? canonicalHash({
          node_id: input.node_id,
          policy_version: input.policy_version,
          requested_profile_id: input.profile_id ?? null,
          requested_run_mode: input.run_mode ?? null,
          execution_spec: input.execution_spec ?? null,
          semantic_artifact_count: semanticArtifacts.length,
          admissions: admissionRecords,
          blocker_code: blocker?.code ?? null,
        })
        : null,
      blocker,
    };
  }

  private runtimeAdmissionBlocker(
    policy: TopicSelectionV1bWorkflowHarnessNodePolicy,
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    admissionRecords: Record<string, unknown>[],
  ): { code: string; message: string } | null {
    const semanticArtifacts = input.semantic_artifacts ?? [];
    const deterministicOnlyNode = policy.execution_kind === 'deterministic'
      && policy.semantic_support_slots.length === 0;
    if (deterministicOnlyNode && (input.run_mode != null || input.profile_id != null)) {
      return {
        code: 'INVALID_NODE_RUNTIME_SPEC',
        message: 'Deterministic-only v1b nodes do not accept run_mode or profile_id.',
      };
    }
    if (
      policy.execution_kind !== 'model_like'
      && (input.run_mode != null || input.profile_id != null)
      && semanticArtifacts.length === 0
    ) {
      return {
        code: 'RUNTIME_FIELDS_REQUIRE_SEMANTIC_ARTIFACT',
        message: 'run_mode/profile_id are only meaningful with an admitted semantic support artifact on this node.',
      };
    }

    const artifactBlocker = this.semanticArtifactRuntimeAdmissionBlocker(policy, input, admissionRecords);
    if (artifactBlocker) {
      return artifactBlocker;
    }
    if (policy.execution_kind !== 'model_like') {
      return null;
    }

    const requiredSlot = requiredModelLikeSlot(policy);
    if (!requiredSlot) {
      return {
        code: 'MISSING_INVOCATION_SLOT_POLICY',
        message: 'Model-like node policy does not declare a required model draft slot.',
      };
    }
    const hasRequiredSlotArtifact = semanticArtifacts.some((artifact) => artifact.slot_id === requiredSlot.slot_id);
    if (!input.execution_spec && !hasRequiredSlotArtifact) {
      return {
        code: 'MISSING_INVOCATION_SLOT_INPUT',
        message: 'Model-like v1b nodes require an execution_spec admission or a frozen semantic artifact for the required slot.',
      };
    }
    if (!input.execution_spec) {
      return null;
    }

    const executionMode = input.execution_spec.execution_mode;
    const runMode = effectiveRunMode(input.run_mode ?? null, executionMode);
    const profileId = input.profile_id ?? requiredSlot.default_profile_id;
    return this.resolveSlotProfileAdmission(requiredSlot, {
      executionMode,
      modelOptionId: input.execution_spec.model_option_id ?? null,
      outputContract: requiredSlot.output_contract,
      profileId,
      runMode,
      source: 'execution_spec',
    }, admissionRecords);
  }

  private semanticArtifactRuntimeAdmissionBlocker(
    policy: TopicSelectionV1bWorkflowHarnessNodePolicy,
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    admissionRecords: Record<string, unknown>[],
  ): { code: string; message: string } | null {
    for (const artifact of input.semantic_artifacts ?? []) {
      const slot = policy.semantic_support_slots.find((item) => item.slot_id === artifact.slot_id);
      if (!slot) {
        admissionRecords.push({
          source: 'semantic_artifact',
          slot_id: artifact.slot_id,
          admitted: false,
          blocker_code: 'UNKNOWN_SEMANTIC_SUPPORT_SLOT',
        });
        return {
          code: 'UNKNOWN_SEMANTIC_SUPPORT_SLOT',
          message: 'Semantic support artifact slot_id is not allowed by this node policy.',
        };
      }
      if (input.run_mode != null && artifact.run_mode !== input.run_mode) {
        return {
          code: 'RUNTIME_ADMISSION_ARTIFACT_MISMATCH',
          message: 'Semantic support artifact run_mode does not match the requested runtime admission.',
        };
      }
      if (input.profile_id != null && artifact.profile_id !== input.profile_id) {
        return {
          code: 'RUNTIME_ADMISSION_ARTIFACT_MISMATCH',
          message: 'Semantic support artifact profile_id does not match the requested runtime admission.',
        };
      }
      if (input.execution_spec && artifact.execution_mode !== input.execution_spec.execution_mode) {
        return {
          code: 'RUNTIME_ADMISSION_ARTIFACT_MISMATCH',
          message: 'Semantic support artifact execution_mode does not match execution_spec.',
        };
      }
      if (
        input.execution_spec
        && (artifact.model_option_id ?? null) !== (input.execution_spec.model_option_id ?? null)
      ) {
        return {
          code: 'RUNTIME_ADMISSION_ARTIFACT_MISMATCH',
          message: 'Semantic support artifact model_option_id does not match execution_spec.',
        };
      }

      const blocker = this.resolveSlotProfileAdmission(slot, {
        executionMode: artifact.execution_mode,
        modelOptionId: artifact.model_option_id,
        outputContract: artifact.output_contract,
        profileId: artifact.profile_id,
        runMode: artifact.run_mode,
        source: 'semantic_artifact',
      }, admissionRecords);
      if (blocker) {
        return blocker;
      }
    }
    return null;
  }

  private resolveSlotProfileAdmission(
    slot: TopicSelectionV1bWorkflowHarnessSemanticSupportSlotSpec,
    input: {
      executionMode: TopicSelectionV1bWorkflowHarnessSemanticSupportArtifactRef['execution_mode'];
      modelOptionId: string | null;
      outputContract: string;
      profileId: string;
      runMode: TopicSelectionAgentRunMode;
      source: 'execution_spec' | 'semantic_artifact';
    },
    admissionRecords: Record<string, unknown>[],
  ): { code: string; message: string } | null {
    const baseRecord = {
      source: input.source,
      slot_id: slot.slot_id,
      execution_mode: input.executionMode,
      run_mode: input.runMode,
      profile_id: input.profileId,
      model_option_id: input.modelOptionId,
      output_contract: input.outputContract,
    };
    if (!slot.allowed_profile_ids.includes(input.profileId as TopicSelectionV1bWorkflowHarnessProfileId)) {
      admissionRecords.push({
        ...baseRecord,
        admitted: false,
        blocker_code: 'RUNTIME_PROFILE_NOT_ALLOWED',
      });
      return {
        code: 'RUNTIME_PROFILE_NOT_ALLOWED',
        message: 'Requested profile_id is not allowed by the semantic slot policy.',
      };
    }
    if (!slot.allowed_run_modes.includes(input.runMode)) {
      admissionRecords.push({
        ...baseRecord,
        admitted: false,
        blocker_code: 'RUNTIME_RUN_MODE_NOT_ALLOWED',
      });
      return {
        code: 'RUNTIME_RUN_MODE_NOT_ALLOWED',
        message: 'Requested run_mode is not allowed by the semantic slot policy.',
      };
    }
    if (input.executionMode === 'provider_llm' && !input.modelOptionId) {
      admissionRecords.push({
        ...baseRecord,
        admitted: false,
        blocker_code: 'RUNTIME_MODEL_OPTION_REQUIRED',
      });
      return {
        code: 'RUNTIME_MODEL_OPTION_REQUIRED',
        message: 'provider_llm runtime admission requires model_option_id.',
      };
    }
    if (input.executionMode !== 'provider_llm' && input.modelOptionId) {
      admissionRecords.push({
        ...baseRecord,
        admitted: false,
        blocker_code: 'RUNTIME_MODEL_OPTION_NOT_ALLOWED',
      });
      return {
        code: 'RUNTIME_MODEL_OPTION_NOT_ALLOWED',
        message: 'model_option_id is only valid for provider_llm runtime admission.',
      };
    }
    if (input.executionMode === 'human_delegated') {
      admissionRecords.push({
        ...baseRecord,
        admitted: true,
        profile_hash: null,
        normalized_params_hash: null,
      });
      return null;
    }
    if (!isRegistryExecutionMode(input.executionMode)) {
      admissionRecords.push({
        ...baseRecord,
        admitted: false,
        blocker_code: 'RUNTIME_EXECUTION_MODE_NOT_REGISTRY_BACKED',
      });
      return {
        code: 'RUNTIME_EXECUTION_MODE_NOT_REGISTRY_BACKED',
        message: 'Execution mode is not backed by the model profile registry.',
      };
    }

    const executionMode: TopicSelectionAgentExecutionMode = input.executionMode;
    const resolvedProfile = this.resolveRegistryProfile({
      executionMode,
      modelOptionId: input.modelOptionId,
      profileId: input.profileId,
      runMode: input.runMode,
    }, baseRecord, admissionRecords);
    if (!resolvedProfile) {
      return {
        code: 'RUNTIME_PROFILE_REGISTRY_REJECTED',
        message: 'Requested runtime profile could not be resolved by the model profile registry.',
      };
    }
    if (resolvedProfile.profile.output_contract !== slot.output_contract
      || resolvedProfile.profile.output_contract !== input.outputContract) {
      admissionRecords.push({
        ...baseRecord,
        admitted: false,
        blocker_code: 'RUNTIME_PROFILE_CONTRACT_MISMATCH',
        profile_output_contract: resolvedProfile.profile.output_contract,
      });
      return {
        code: 'RUNTIME_PROFILE_CONTRACT_MISMATCH',
        message: 'Resolved model profile output contract does not match the semantic slot contract.',
      };
    }
    admissionRecords.push({
      ...baseRecord,
      admitted: true,
      profile_hash: resolvedProfile.profile_hash,
      resolved_model_option_id: resolvedProfile.selected_model_option?.option_id ?? null,
      normalized_params_hash: resolvedProfile.normalized_params_hash,
    });
    return null;
  }

  private resolveRegistryProfile(
    input: {
      executionMode: TopicSelectionAgentExecutionMode;
      modelOptionId: string | null;
      profileId: string;
      runMode: TopicSelectionAgentRunMode;
    },
    baseRecord: Record<string, unknown>,
    admissionRecords: Record<string, unknown>[],
  ): TopicSelectionResolvedModelProfile | null {
    try {
      return this.modelProfileRegistry.resolveProfile({
        profile_id: input.profileId,
        execution_mode: input.executionMode,
        run_mode: input.runMode,
        model_option_id: input.modelOptionId,
      });
    } catch (error: unknown) {
      admissionRecords.push({
        ...baseRecord,
        admitted: false,
        blocker_code: 'RUNTIME_PROFILE_REGISTRY_REJECTED',
        registry_error: error instanceof Error ? error.message : 'unknown registry error',
      });
      return null;
    }
  }

  private policyBlocker(
    policy: TopicSelectionV1bWorkflowHarnessNodePolicy,
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    hashContext: HashContext,
  ): { code: string; message: string } | null {
    const allowedInputContracts = policy.allowed_input_contracts ?? [policy.input_contract];
    if (!allowedInputContracts.includes(input.frozen_input.input_contract)) {
      return {
        code: 'FROZEN_INPUT_CONTRACT_MISMATCH',
        message: 'frozen_input.input_contract does not match the invoked node policy.',
      };
    }
    if (input.frozen_input.snapshot_kind !== policy.required_frozen_snapshot_kind) {
      return {
        code: 'FROZEN_INPUT_SNAPSHOT_KIND_MISMATCH',
        message: 'frozen_input.snapshot_kind does not match the invoked node policy.',
      };
    }
    // N6's stable frozen snapshot label differs from N5's persisted ref kind. Accept the exact
    // N5 ref without rewriting the frozen input; retain the old alias for replay.
    // N6's lineage gate still verifies the selection ref, handoff and authority hashes.
    const sourceRefKind = policy.node_id === 'topic-selection.v1b.generate-topic-question-candidates.v1'
      ? 'slice_selection_decision'
      : policy.required_frozen_snapshot_kind;
    if (!input.frozen_input.source_refs.some((sourceRef) => (
      sourceRef.ref_type === sourceRefKind
      || sourceRef.ref_type === policy.required_frozen_snapshot_kind
    ))) {
      return {
        code: 'FROZEN_INPUT_SOURCE_REF_KIND_MISMATCH',
        message: `frozen_input.source_refs must include a ${sourceRefKind} ref for ${policy.node_id}.`,
      };
    }
    if (!policy.execution_spec_allowed && input.execution_spec) {
      return {
        code: 'INVALID_NODE_PROVIDER_SPEC',
        message: 'This v1b node policy does not allow model-like execution_spec or provider configuration.',
      };
    }
    if (input.execution_spec?.model_option_id && input.execution_spec.execution_mode !== 'provider_llm') {
      return {
        code: 'INVALID_NODE_PROVIDER_SPEC',
        message: 'model_option_id is only valid when execution_mode is provider_llm.',
      };
    }
    if (input.execution_spec?.model_option_id && !policy.model_option_id_allowed) {
      return {
        code: 'INVALID_NODE_PROVIDER_SPEC',
        message: 'This v1b node policy does not allow model_option_id.',
      };
    }
    if (
      input.execution_spec
      && !policy.allowed_execution_modes.includes(input.execution_spec.execution_mode)
    ) {
      return {
        code: 'INVALID_NODE_EXECUTION_MODE',
        message: 'This v1b node policy does not allow the requested execution mode.',
      };
    }
    const semanticArtifacts = input.semantic_artifacts ?? [];
    if (semanticArtifacts.length > 0 && policy.semantic_support_slots.length === 0) {
      return {
        code: 'SEMANTIC_ARTIFACT_NOT_ALLOWED',
        message: 'This v1b node policy does not allow semantic support artifacts.',
      };
    }
    for (const artifact of semanticArtifacts) {
      if (artifact.node_id !== input.node_id) {
        return {
          code: 'SEMANTIC_ARTIFACT_NODE_MISMATCH',
          message: 'Semantic support artifact node_id does not match the invoked node.',
        };
      }
      const slot = policy.semantic_support_slots.find((item) => item.slot_id === artifact.slot_id);
      if (!slot) {
        return {
          code: 'UNKNOWN_SEMANTIC_SUPPORT_SLOT',
          message: 'Semantic support artifact slot_id is not allowed by this node policy.',
        };
      }
      if (artifact.allowed_effect !== slot.allowed_effect) {
        return {
          code: 'SEMANTIC_ARTIFACT_EFFECT_NOT_ALLOWED',
          message: 'Semantic support artifact effect does not match the node slot policy.',
        };
      }
      if (!slot.allowed_execution_modes.includes(artifact.execution_mode)) {
        return {
          code: 'SEMANTIC_ARTIFACT_EXECUTION_MODE_NOT_ALLOWED',
          message: 'Semantic support artifact execution mode is not allowed by the node slot policy.',
        };
      }
      if (artifact.output_contract !== slot.output_contract) {
        return {
          code: 'SEMANTIC_ARTIFACT_CONTRACT_MISMATCH',
          message: 'Semantic support artifact output contract does not match the node slot policy.',
        };
      }
      if (artifact.input_hash !== hashContext.frozenInputHash) {
        return {
          code: 'SEMANTIC_ARTIFACT_INPUT_HASH_MISMATCH',
          message: 'Semantic support artifact input_hash does not match frozen input hash.',
        };
      }
    }
    return null;
  }

  private async invokeImplementedRunner(
    policy: TopicSelectionV1bWorkflowHarnessNodePolicy,
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    hashContext: HashContext,
  ): Promise<TopicSelectionV1bWorkflowHarnessRunResult> {
    switch (policy.node_id) {
      case 'topic-selection.v1b.create-intake-snapshot.v1':
        return this.runN1CreateIntakeSnapshot(input, hashContext);
      case 'topic-selection.v1b.record-research-constraint-profile.v1':
        return this.runN2RecordConstraintProfile(input, hashContext);
      case 'topic-selection.v1b.assess-intake-readiness.v1':
        return this.runN3AssessIntakeReadiness(input, hashContext);
      case 'topic-selection.v1b.generate-research-slice-options.v1':
        return this.runN4GenerateResearchSliceOptions(input, hashContext);
      case 'topic-selection.v1b.select-research-slice.v1':
        return this.runN5SelectResearchSlice(input, hashContext);
      case 'topic-selection.v1b.generate-topic-question-candidates.v1':
        return this.runN6GenerateTopicQuestionCandidates(input, hashContext);
      case 'topic-selection.v1b.materialize-topic-question-contract.v1':
        return this.runN7MaterializeTopicQuestionContract(input, hashContext);
      case 'topic-selection.v1b.assess-topic-value.v1':
        return this.runN8AssessTopicValue(input, hashContext);
      case 'topic-selection.v1b.decide-value-disposition.v1':
        return this.runN9DecideValueDisposition(input, hashContext);
      case 'topic-selection.v1b.create-draft-topic-package.v1':
        return this.runN10CreateDraftTopicPackage(input, hashContext);
      case 'topic-selection.v1b.publish-v1c-input-bundle.v1':
        return this.runN11PublishV1cInputBundle(input, hashContext);
      default:
        throw new AppError(500, 'INTERNAL_ERROR', `No v1b workflow harness runner is registered for node ${policy.node_id}.`);
    }
  }

  private runnerDependencyBlocker(
    nodeId: TopicSelectionV1bWorkflowHarnessNodeId,
  ): { code: string; message: string } | null {
    const missing: string[] = [];
    const requireV1bIntake =
      nodeId === 'topic-selection.v1b.create-intake-snapshot.v1'
      || nodeId === 'topic-selection.v1b.record-research-constraint-profile.v1'
      || nodeId === 'topic-selection.v1b.assess-intake-readiness.v1'
      || nodeId === 'topic-selection.v1b.generate-research-slice-options.v1';
    const requireNeedValidation =
      nodeId === 'topic-selection.v1b.create-intake-snapshot.v1'
      || nodeId === 'topic-selection.v1b.record-research-constraint-profile.v1';
    const requireEvidenceMap = nodeId === 'topic-selection.v1b.create-intake-snapshot.v1';
    const requireSearchResource =
      nodeId === 'topic-selection.v1b.create-intake-snapshot.v1'
      || nodeId === 'topic-selection.v1b.assess-intake-readiness.v1';
    const requireRecheckRisk =
      nodeId === 'topic-selection.v1b.create-intake-snapshot.v1'
      || nodeId === 'topic-selection.v1b.assess-intake-readiness.v1';
    const requireResearchSlice =
      nodeId === 'topic-selection.v1b.generate-research-slice-options.v1'
      || nodeId === 'topic-selection.v1b.select-research-slice.v1'
      || nodeId === 'topic-selection.v1b.generate-topic-question-candidates.v1'
      || nodeId === 'topic-selection.v1b.assess-topic-value.v1';
    const requireTopicQuestion =
      nodeId === 'topic-selection.v1b.generate-topic-question-candidates.v1'
      || nodeId === 'topic-selection.v1b.materialize-topic-question-contract.v1'
      || nodeId === 'topic-selection.v1b.assess-topic-value.v1';
    const requireResearchCheckpoint =
      nodeId === 'topic-selection.v1b.materialize-topic-question-contract.v1'
      || nodeId === 'topic-selection.v1b.assess-topic-value.v1';
    const requireValueAssessment =
      nodeId === 'topic-selection.v1b.assess-topic-value.v1'
      || nodeId === 'topic-selection.v1b.decide-value-disposition.v1'
      || nodeId === 'topic-selection.v1b.create-draft-topic-package.v1';
    const requireTopicPackage =
      nodeId === 'topic-selection.v1b.create-draft-topic-package.v1'
      || nodeId === 'topic-selection.v1b.publish-v1c-input-bundle.v1';
    if (requireV1bIntake && !this.runnerDependencies.v1bIntakeRepository) {
      missing.push('v1bIntakeRepository');
    }
    if (requireNeedValidation && !this.runnerDependencies.needValidationRepository) {
      missing.push('needValidationRepository');
    }
    if (requireEvidenceMap && !this.runnerDependencies.evidenceMapRepository) {
      missing.push('evidenceMapRepository');
    }
    if (requireSearchResource && !this.runnerDependencies.searchResourceRepository) {
      missing.push('searchResourceRepository');
    }
    if (requireRecheckRisk && !this.runnerDependencies.recheckRiskMemoryRepository) {
      missing.push('recheckRiskMemoryRepository');
    }
    if (requireResearchSlice && !this.runnerDependencies.researchSliceRepository) {
      missing.push('researchSliceRepository');
    }
    if (requireTopicQuestion && !this.runnerDependencies.topicQuestionRepository) {
      missing.push('topicQuestionRepository');
    }
    if (requireResearchCheckpoint && !this.runnerDependencies.researchCheckpointService) {
      missing.push('researchCheckpointService');
    }
    if (requireValueAssessment && !this.runnerDependencies.valueAssessmentRepository) {
      missing.push('valueAssessmentRepository');
    }
    if (requireTopicPackage && !this.runnerDependencies.topicPackageRepository) {
      missing.push('topicPackageRepository');
    }
    if (missing.length === 0) {
      return null;
    }
    const installedNodeCount = nodeId === 'topic-selection.v1b.publish-v1c-input-bundle.v1'
      ? 'N11'
      : nodeId === 'topic-selection.v1b.create-draft-topic-package.v1'
        ? 'N10'
        : nodeId === 'topic-selection.v1b.decide-value-disposition.v1'
          ? 'N9'
          : nodeId === 'topic-selection.v1b.assess-topic-value.v1'
            ? 'N8'
            : nodeId === 'topic-selection.v1b.materialize-topic-question-contract.v1'
              ? 'N7'
              : nodeId === 'topic-selection.v1b.generate-topic-question-candidates.v1'
                ? 'N6'
                : nodeId === 'topic-selection.v1b.select-research-slice.v1'
                  ? 'N5'
                  : nodeId === 'topic-selection.v1b.generate-research-slice-options.v1'
                    ? 'N4'
                    : 'N1-N3';
    return {
      code: 'NODE_RUNNER_DEPENDENCY_NOT_CONFIGURED',
      message: `The v1b ${installedNodeCount} harness runner is missing repository dependencies: ${missing.join(', ')}.`,
    };
  }

  private async runN1CreateIntakeSnapshot(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    hashContext: HashContext,
  ): Promise<TopicSelectionV1bWorkflowHarnessRunResult> {
    const dependencyBlocker = this.runnerDependencyBlocker(input.node_id);
    if (dependencyBlocker) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: dependencyBlocker.code,
        message: dependencyBlocker.message,
      });
    }
    const payload = parseN1Payload(input.frozen_input.payload);
    if (!payload.ok) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: payload.code,
        message: payload.message,
      });
    }

    const needRepository = this.runnerDependencies.needValidationRepository!;
    const evidenceRepository = this.runnerDependencies.evidenceMapRepository!;
    const searchRepository = this.runnerDependencies.searchResourceRepository!;
    const v1bRepository = this.runnerDependencies.v1bIntakeRepository!;
    const bundle = await needRepository.findV1aToV1bInputBundleById(payload.value.v1b_input_bundle_id);
    if (!bundle) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: 'N1_V1A_BUNDLE_NOT_FOUND',
        message: 'N1 requires an explicit frozen v1a to v1b input bundle.',
      });
    }

    const bundleRef = buildBundleRef(bundle);
    const expectedBundleHash = canonicalHash(bundle);
    const sourceRefs = v1aBundleSourceRefs(bundle, bundleRef);
    const expectedSourceRefsHash = canonicalHash(sourceRefs);
    const metadataBlocker = n1MetadataBlocker(payload.value, bundleRef, expectedBundleHash, expectedSourceRefsHash);
    if (metadataBlocker) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: metadataBlocker.code,
        message: metadataBlocker.message,
      });
    }

    const [
      validatedNeed,
      needCandidate,
      supportPacket,
      adjudication,
      traceResolution,
      evidenceMap,
      searchRun,
      searchPlan,
      literatureSnapshot,
    ] = await Promise.all([
      needRepository.findValidatedNeedById(bundle.validated_need_id),
      needRepository.findNeedCandidateById(bundle.source_need_candidate_id),
      needRepository.findValidationDecisionSupportPacketById(bundle.support_packet_id),
      needRepository.findAdjudicationResultById(bundle.adjudication_result_id),
      this.resolveTraceRefs(bundle.trace_refs),
      evidenceRepository.findEvidenceMapById(bundle.evidence_map_ref.ref_id),
      searchRepository.findSearchRunById(bundle.search_run_ref.ref_id),
      searchRepository.findSearchPlanById(bundle.search_plan_ref.ref_id),
      searchRepository.findLiteratureResourcePoolSnapshotById(bundle.literature_snapshot_ref.ref_id),
    ]);
    const humanDecision = isHumanDecisionRef(bundle.human_decision_ref)
      ? await this.controlPlane.getHumanDecision(bundle.human_decision_ref.ref_id)
      : null;
    const traceIssues = this.intakeTraceIssues({
      bundle,
      validatedNeed,
      needCandidate,
      supportPacket,
      adjudication,
      humanDecision,
      traceRefResolution: traceResolution,
      evidenceMapExists: Boolean(evidenceMap),
      evidenceMapFreshnessStatus: evidenceMap?.freshness_status ?? null,
      searchRunExists: Boolean(searchRun),
      searchPlanExists: Boolean(searchPlan),
      literatureSnapshotExists: Boolean(literatureSnapshot),
    });
    if (traceIssues.length > 0) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: 'N1_STALE_OR_INVALID_V1A_TRACE',
        message: 'N1 intake snapshot requires a current and internally consistent frozen v1a bundle.',
      });
    }

    const createdBy = input.created_by ?? 'system';
    const snapshotId = this.idFactory('v1b_intake_snapshot');
    const snapshotVersion = versionFromId(snapshotId);
    const snapshotRef = buildRef('v1b_intake_snapshot', snapshotId, bundle.title_card_id, snapshotVersion);
    const snapshotAuthoritySeed = {
      bundle_ref: bundleRef,
      evidence_map_freshness_status: evidenceMap?.freshness_status ?? null,
      source_refs_hash: expectedSourceRefsHash,
      trace_issue_codes: [],
      trace_status: 'passed',
    };
    const authorityHash = canonicalHash(snapshotAuthoritySeed);
    const gateResultHash = this.outcomeGateResultHash(input, hashContext, {
      authorityHash,
      blockerCodes: [],
      gateStatus: 'admitted',
      routeDecision: 'invoke_next',
      warningCodes: [],
    });
    const handoffPayload: TopicSelectionV1bWorkflowHarnessHandoffPayload = {
      intake_snapshot_ref: snapshotRef,
      intake_snapshot_hash: authorityHash,
      v1a_bundle_ref: bundleRef,
      v1a_bundle_hash: expectedBundleHash,
    };
    const handoff = buildHandoff(input, {
      handoffKind: 'N1ToN2Handoff',
      payload: handoffPayload,
      requiredRefs: [snapshotRef, bundleRef],
      residualRiskRefs: bundle.risk_refs,
      sourceAuthorityHash: authorityHash,
      sourceAuthorityRef: snapshotRef,
      sourceGateResultHash: gateResultHash,
      upstreamLineageHash: canonicalHash({
        bundle_hash: expectedBundleHash,
        source_refs_hash: expectedSourceRefsHash,
      }),
      warningCodes: [],
    });
    const handoffHash = canonicalHash(handoff);
    const result = await this.persistAdmittedResult(input, hashContext, {
      acceptedRiskRefs: [],
      authorityHash,
      authorityRef: snapshotRef,
      blockers: [],
      errorCode: null,
      errorMessage: null,
      failureClass: null,
      gateStatus: 'admitted',
      handoff,
      handoffHash,
      routeDecision: 'invoke_next',
      sourceRef: bundleRef,
      targetRef: snapshotRef,
      tracePhase: 'T-107 N1 intake snapshot runner',
      tracePayload: {
        v1b_input_bundle_id: bundle.v1b_input_bundle_id,
        trace_status: 'passed',
      },
      transitionKey: 'topic-selection.v1b.harness.n1-intake-snapshot',
      warnings: [],
    }, {
      writeAuthority: async (prepared) => {
        await v1bRepository.createIntakeSnapshot({
          v1b_intake_snapshot_id: snapshotId,
          workspace_id: input.workspace_id ?? bundle.workspace_id ?? null,
          title_card_id: bundle.title_card_id,
          v1b_input_bundle_id: bundle.v1b_input_bundle_id,
          validated_need_id: bundle.validated_need_id,
          snapshot_version: snapshotVersion,
          v1b_input_bundle_ref: bundleRef,
          validated_need_ref: bundle.validated_need_ref,
          source_need_candidate_ref: bundle.source_need_candidate_ref,
          adjudication_result_ref: bundle.adjudication_result_ref,
          support_packet_ref: bundle.support_packet_ref,
          human_decision_ref: bundle.human_decision_ref,
          evidence_map_ref: bundle.evidence_map_ref,
          search_run_ref: bundle.search_run_ref,
          search_plan_ref: bundle.search_plan_ref,
          literature_snapshot_ref: bundle.literature_snapshot_ref,
          evidence_role_bundle: bundle.evidence_role_bundle,
          trace_refs: bundle.trace_refs,
          risk_refs: bundle.risk_refs,
          gap_codes: bundle.gap_codes,
          memory_suggestion_refs: bundle.memory_suggestion_refs,
          recheck_request_refs: bundle.recheck_request_refs,
          handoff_payload: bundle.handoff_payload,
          trace_status: 'passed',
          trace_issues: [],
          evidence_map_freshness_status: evidenceMap?.freshness_status ?? null,
          input_snapshot_id: prepared.inputSnapshot.input_snapshot_id,
          workflow_run_id: input.workflow_run_id,
          gate_result_id: prepared.gateResultRef.ref_id,
          transition_attempt_id: null,
          trace_snapshot_id: null,
          artifact_refs: uniqueRefs([prepared.handoffRef]),
          created_by: createdBy,
          created_at: this.now(),
        });
      },
    });
    return result;
  }

  private async runN2RecordConstraintProfile(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    hashContext: HashContext,
  ): Promise<TopicSelectionV1bWorkflowHarnessRunResult> {
    const dependencyBlocker = this.runnerDependencyBlocker(input.node_id);
    if (dependencyBlocker) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: dependencyBlocker.code,
        message: dependencyBlocker.message,
      });
    }
    const payload = parseN2Payload(input.frozen_input.payload);
    if (!payload.ok) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: payload.code,
        message: payload.message,
      });
    }
    const acceptedPayloadHash = canonicalHash(payload.value.accepted_constraint_profile_payload);
    if (acceptedPayloadHash !== payload.value.accepted_constraint_profile_payload_hash) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: 'N2_ACCEPTED_PROFILE_PAYLOAD_HASH_MISMATCH',
        message: 'N2 accepted constraint profile payload hash does not match the frozen payload.',
      });
    }
    const codexBlocker = n2CodexDelegationBlocker(input, payload.value, acceptedPayloadHash);
    if (codexBlocker) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: codexBlocker.code,
        message: codexBlocker.message,
      });
    }
    const semanticSupport = await this.resolveEarlySemanticSupportPayload<TopicSelectionV1bAcceptedConstraintProfilePayload>(
      input,
      'n2_constraint_profile_semantic_support',
      (value): value is TopicSelectionV1bAcceptedConstraintProfilePayload =>
        isRecord(value) && acceptedConstraintProfilePayloadIsValid(value),
    );
    if (!semanticSupport.ok) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: semanticSupport.code,
        message: semanticSupport.message,
      });
    }

    const v1bRepository = this.runnerDependencies.v1bIntakeRepository!;
    const snapshot = await v1bRepository.findIntakeSnapshotById(payload.value.intake_snapshot_ref.ref_id);
    if (!snapshot) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: 'N2_INTAKE_SNAPSHOT_NOT_FOUND',
        message: 'N2 requires the frozen N1 intake snapshot authority.',
      });
    }
    const expectedSnapshotRef = buildSnapshotRef(snapshot);
    const expectedSnapshotHash = hashSnapshotAuthority(snapshot);
    if (!refsEqual(payload.value.intake_snapshot_ref, expectedSnapshotRef)
      || payload.value.intake_snapshot_hash !== expectedSnapshotHash) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: 'N2_INTAKE_SNAPSHOT_HASH_MISMATCH',
        message: 'N2 frozen intake snapshot ref/hash does not match persisted N1 authority.',
      });
    }
    if (!refsEqual(payload.value.v1a_bundle_ref, snapshot.v1b_input_bundle_ref)
      || payload.value.v1a_bundle_hash !== canonicalHash(await this.runnerDependencies.needValidationRepository!.findV1aToV1bInputBundleById(snapshot.v1b_input_bundle_id))) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: 'N2_V1A_BUNDLE_HASH_MISMATCH',
        message: 'N2 frozen v1a bundle ref/hash does not match the snapshot lineage.',
      });
    }

    const previousProfile = payload.value.previous_profile_ref
      ? await v1bRepository.findResearchConstraintProfileById(payload.value.previous_profile_ref.ref_id)
      : null;
    if (payload.value.previous_profile_ref && !previousProfile) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: 'N2_PREVIOUS_PROFILE_NOT_FOUND',
        message: 'N2 previous profile ref is frozen but the profile cannot be loaded.',
      });
    }
    if (
      previousProfile
      && (
        previousProfile.v1b_input_bundle_id !== snapshot.v1b_input_bundle_id
        || payload.value.previous_profile_hash !== hashProfileAuthority(previousProfile)
      )
    ) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: 'N2_PREVIOUS_PROFILE_HASH_MISMATCH',
        message: 'N2 previous profile ref/hash does not match the snapshot lineage.',
      });
    }

    const profileId = this.idFactory('research_constraint_profile');
    const profileVersion = versionFromId(profileId);
    const profileRef = buildRef('research_constraint_profile', profileId, snapshot.title_card_id, profileVersion);
    const authorityHash = canonicalHash({
      accepted_profile_payload_hash: acceptedPayloadHash,
      intake_snapshot_hash: canonicalHash({
        intake_snapshot_ref: expectedSnapshotRef,
        v1b_input_bundle_ref: snapshot.v1b_input_bundle_ref,
      }),
      previous_profile_ref: previousProfile ? buildProfileRef(previousProfile) : null,
      profile_ref: profileRef,
    });
    const gateResultHash = this.outcomeGateResultHash(input, hashContext, {
      authorityHash,
      blockerCodes: [],
      gateStatus: 'admitted',
      routeDecision: 'invoke_next',
      warningCodes: [],
    });
    const handoffPayload: TopicSelectionV1bWorkflowHarnessHandoffPayload = {
      constraint_profile_ref: profileRef,
      constraint_profile_hash: authorityHash,
      intake_snapshot_ref: expectedSnapshotRef,
      intake_snapshot_hash: expectedSnapshotHash,
    };
    const handoff = buildHandoff(input, {
      handoffKind: 'N2ToN3Handoff',
      payload: handoffPayload,
      requiredRefs: [profileRef, expectedSnapshotRef],
      residualRiskRefs: snapshot.risk_refs,
      sourceAuthorityHash: authorityHash,
      sourceAuthorityRef: profileRef,
      sourceGateResultHash: gateResultHash,
      upstreamLineageHash: canonicalHash({
        accepted_profile_payload_hash: acceptedPayloadHash,
        intake_snapshot_hash: expectedSnapshotHash,
      }),
      warningCodes: [],
    });
    const handoffHash = canonicalHash(handoff);
    const createdBy = n2CreatedBy(input.created_by, payload.value.authority_input_provider);
    const result = await this.persistAdmittedResult(input, hashContext, {
      authorityHash,
      authorityRef: profileRef,
      blockers: [],
      failureClass: null,
      gateStatus: 'admitted',
      handoff,
      handoffHash,
      routeDecision: 'invoke_next',
      sourceRef: expectedSnapshotRef,
      targetRef: profileRef,
      tracePhase: 'T-107 N2 constraint profile runner',
      tracePayload: {
        accepted_profile_payload_hash: acceptedPayloadHash,
        authority_input_provider: payload.value.authority_input_provider,
      },
      transitionKey: 'topic-selection.v1b.harness.n2-constraint-profile',
      warnings: [],
    }, {
      writeAuthority: async (prepared) => {
        const accepted = payload.value.accepted_constraint_profile_payload;
        await v1bRepository.createResearchConstraintProfile({
          research_constraint_profile_id: profileId,
          workspace_id: input.workspace_id ?? snapshot.workspace_id ?? null,
          title_card_id: snapshot.title_card_id,
          v1b_intake_snapshot_id: snapshot.v1b_intake_snapshot_id,
          v1b_input_bundle_id: snapshot.v1b_input_bundle_id,
          validated_need_id: snapshot.validated_need_id,
          profile_version: profileVersion,
          v1b_intake_snapshot_ref: expectedSnapshotRef,
          v1b_input_bundle_ref: snapshot.v1b_input_bundle_ref,
          validated_need_ref: snapshot.validated_need_ref,
          supersedes_profile_ref: previousProfile ? buildProfileRef(previousProfile) : null,
          target_community: accepted.target_community,
          target_venue_class: accepted.target_venue_class,
          intended_contribution_style: accepted.intended_contribution_style,
          method_constraints: accepted.method_constraints,
          resource_constraints: accepted.resource_constraints,
          available_assets: accepted.available_assets,
          feasibility_budget: accepted.feasibility_budget,
          non_goals: accepted.non_goals,
          claim_ceiling: accepted.claim_ceiling,
          human_constraint_notes: accepted.human_constraint_notes,
          constraint_payload: accepted.constraint_payload,
          input_snapshot_id: prepared.inputSnapshot.input_snapshot_id,
          workflow_run_id: input.workflow_run_id,
          gate_result_id: prepared.gateResultRef.ref_id,
          transition_attempt_id: null,
          trace_snapshot_id: null,
          artifact_refs: uniqueRefs([prepared.handoffRef]),
          created_by: createdBy,
          created_at: this.now(),
        });
      },
    });
    return result;
  }

  private async runN3AssessIntakeReadiness(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    hashContext: HashContext,
  ): Promise<TopicSelectionV1bWorkflowHarnessRunResult> {
    const dependencyBlocker = this.runnerDependencyBlocker(input.node_id);
    if (dependencyBlocker) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: dependencyBlocker.code,
        message: dependencyBlocker.message,
      });
    }
    const payload = parseN3Payload(input.frozen_input.payload);
    if (!payload.ok) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: payload.code,
        message: payload.message,
      });
    }
    const semanticSupport = await this.resolveEarlySemanticSupportPayload<TopicSelectionV1bIntakeReadinessClassificationSupportPayload>(
      input,
      'n3_readiness_classification',
      isN3ReadinessClassificationSupportPayload,
    );
    if (!semanticSupport.ok) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: semanticSupport.code,
        message: semanticSupport.message,
      });
    }

    const v1bRepository = this.runnerDependencies.v1bIntakeRepository!;
    const [snapshot, profile] = await Promise.all([
      v1bRepository.findIntakeSnapshotById(payload.value.intake_snapshot_ref.ref_id),
      v1bRepository.findResearchConstraintProfileById(payload.value.constraint_profile_ref.ref_id),
    ]);
    if (!snapshot || !profile) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: 'N3_FROZEN_AUTHORITY_NOT_FOUND',
        message: 'N3 requires frozen N1 snapshot and N2 constraint profile authorities.',
      });
    }
    if (profile.v1b_intake_snapshot_id !== snapshot.v1b_intake_snapshot_id) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: 'N3_PROFILE_SNAPSHOT_MISMATCH',
        message: 'N3 constraint profile belongs to a different intake snapshot.',
      });
    }
    const snapshotHash = hashSnapshotAuthority(snapshot);
    const profileHash = hashProfileAuthority(profile);
    if (!refsEqual(payload.value.intake_snapshot_ref, buildSnapshotRef(snapshot))
      || payload.value.intake_snapshot_hash !== snapshotHash) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: 'N3_INTAKE_SNAPSHOT_HASH_MISMATCH',
        message: 'N3 frozen intake snapshot ref/hash does not match persisted N1 authority.',
      });
    }
    if (!refsEqual(payload.value.constraint_profile_ref, buildProfileRef(profile))
      || payload.value.constraint_profile_hash !== profileHash) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: 'N3_CONSTRAINT_PROFILE_HASH_MISMATCH',
        message: 'N3 frozen constraint profile ref/hash does not match persisted N2 authority.',
      });
    }

    const readiness = await this.computeReadiness(snapshot, profile);
    const readinessId = this.idFactory('v1b_intake_readiness');
    const readinessRef = buildRef('v1b_intake_readiness_assessment', readinessId, snapshot.title_card_id);
    const authorityHash = canonicalHash({
      accepted_risk_refs: readiness.acceptedRiskRefs,
      blocker_codes: readiness.blockers.map((blocker) => blocker.code),
      constraint_profile_hash: profileHash,
      missing_constraint_codes: readiness.missingConstraintCodes,
      n2_handoff_hash: payload.value.n2_handoff_hash,
      recommendation: readiness.recommendation,
      readiness_ref: readinessRef,
      snapshot_hash: snapshotHash,
      stale_ref_codes: readiness.staleRefCodes,
      uncovered_recheck_refs: readiness.uncoveredOpenRechecks.map((request) => request.search_plan_recheck_request_id),
      warning_codes: readiness.warnings.map((warning) => warning.code),
    });
    const ready = readiness.blockers.length === 0 && readiness.recommendation === 'ready_for_slice';
    const gateStatus: TopicSelectionV1bWorkflowHarnessGateStatus = readiness.blockers.length > 0
      ? 'blocked'
      : readiness.warnings.length > 0
        ? 'admitted_with_warnings'
        : 'admitted';
    const routeDecision: TopicSelectionV1bWorkflowHarnessRouteDecision = ready ? 'invoke_next' : 'loopback';
    const gateResultHash = this.outcomeGateResultHash(input, hashContext, {
      authorityHash,
      blockerCodes: readiness.blockers.map((blocker) => blocker.code),
      gateStatus,
      routeDecision,
      warningCodes: readiness.warnings.map((warning) => warning.code),
    });
    const handoff = ready
      ? buildHandoff(input, {
        handoffKind: 'N3ToN4Handoff',
        payload: {
          intake_readiness_ref: readinessRef,
          intake_readiness_hash: authorityHash,
          constraint_profile_ref: buildProfileRef(profile),
          constraint_profile_hash: profileHash,
        },
        requiredRefs: [readinessRef, buildProfileRef(profile), buildSnapshotRef(snapshot)],
        residualRiskRefs: readiness.acceptedRiskRefs,
        sourceAuthorityHash: authorityHash,
        sourceAuthorityRef: readinessRef,
        sourceGateResultHash: gateResultHash,
        upstreamLineageHash: canonicalHash({
          constraint_profile_hash: profileHash,
          n2_handoff_hash: payload.value.n2_handoff_hash,
          snapshot_hash: snapshotHash,
        }),
        warningCodes: readiness.warnings.map((warning) => warning.code),
      })
      : null;
    const handoffHash = handoff ? canonicalHash(handoff) : null;
    const result = await this.persistAdmittedResult(input, hashContext, {
      acceptedRiskRefs: readiness.acceptedRiskRefs,
      authorityHash,
      authorityRef: readinessRef,
      blockers: readiness.blockers,
      errorCode: readiness.blockers[0]?.code ?? null,
      errorMessage: readiness.blockers[0]?.message ?? null,
      failureClass: readiness.blockers.length > 0 ? 'policy_block' : null,
      gateStatus,
      handoff,
      handoffHash,
      requiredActions: readiness.blockers.map((blocker) => blocker.code),
      routeDecision,
      sourceRef: buildProfileRef(profile),
      targetRef: readinessRef,
      tracePhase: 'T-107 N3 intake readiness runner',
      tracePayload: {
        missing_constraint_codes: readiness.missingConstraintCodes,
        recommendation: readiness.recommendation,
        stale_ref_codes: readiness.staleRefCodes,
      },
      transitionKey: 'topic-selection.v1b.harness.n3-intake-readiness',
      warnings: readiness.warnings,
    }, {
      writeAuthority: async (prepared) => {
        await v1bRepository.createReadinessAssessment({
          v1b_intake_readiness_assessment_id: readinessId,
          workspace_id: input.workspace_id ?? snapshot.workspace_id ?? null,
          title_card_id: snapshot.title_card_id,
          v1b_intake_snapshot_id: snapshot.v1b_intake_snapshot_id,
          research_constraint_profile_id: profile.research_constraint_profile_id,
          v1b_input_bundle_id: snapshot.v1b_input_bundle_id,
          validated_need_id: snapshot.validated_need_id,
          profile_version: profile.profile_version,
          recommendation: readiness.recommendation,
          blockers: readiness.blockers,
          warnings: readiness.warnings,
          required_actions: readiness.blockers.map((blocker) => blocker.code),
          v1b_intake_snapshot_ref: buildSnapshotRef(snapshot),
          research_constraint_profile_ref: buildProfileRef(profile),
          v1b_input_bundle_ref: snapshot.v1b_input_bundle_ref,
          validated_need_ref: snapshot.validated_need_ref,
          evidence_map_ref: snapshot.evidence_map_ref,
          search_run_ref: snapshot.search_run_ref,
          search_plan_ref: snapshot.search_plan_ref,
          literature_snapshot_ref: snapshot.literature_snapshot_ref,
          open_recheck_request_refs: readiness.openRechecks.map((request) =>
            buildRef('search_plan_recheck_request', request.search_plan_recheck_request_id, request.title_card_id)
          ),
          accepted_risk_refs: readiness.acceptedRiskRefs,
          uncovered_recheck_request_refs: readiness.uncoveredOpenRechecks.map((request) =>
            buildRef('search_plan_recheck_request', request.search_plan_recheck_request_id, request.title_card_id)
          ),
          stale_ref_codes: readiness.staleRefCodes,
          missing_constraint_codes: readiness.missingConstraintCodes,
          input_snapshot_id: prepared.inputSnapshot.input_snapshot_id,
          workflow_run_id: input.workflow_run_id,
          gate_result_id: prepared.gateResultRef.ref_id,
          transition_attempt_id: null,
          policy_version_id: input.policy_version,
          assessed_by: input.created_by ?? 'system',
          created_at: this.now(),
        });
      },
    });
    return result;
  }

  private async runN4GenerateResearchSliceOptions(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    hashContext: HashContext,
  ): Promise<TopicSelectionV1bWorkflowHarnessRunResult> {
    const prepared = await this.prepareN4Context(input);
    if (!prepared.ok) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: prepared.code,
        message: prepared.message,
      });
    }
    const {
      payload,
      snapshot,
      profile,
      readiness,
      snapshotHash,
      profileHash,
      readinessHash,
      planningInput,
    } = prepared.value;
    const researchSliceRepository = this.runnerDependencies.researchSliceRepository!;
    const draftResolution = await this.resolveN4DraftPayload(input, payload, planningInput);
    if (!draftResolution.ok) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: draftResolution.code,
        message: draftResolution.message,
      });
    }
    const resolvedDraft = draftResolution.value;

    const knownEvidenceIds = new Set(
      flattenEvidenceRoleBundle(planningInput.evidence_role_bundle).map((ref) => ref.ref_id),
    );
    const selectedPortfolioBlocker = n4SelectedPortfolioBlocker(
      resolvedDraft.draft,
      knownEvidenceIds,
    );
    if (selectedPortfolioBlocker) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: selectedPortfolioBlocker.code,
        message: selectedPortfolioBlocker.message,
      });
    }
    const nonSelectedPortfolioBlocker = n4NonSelectedPortfolioBlocker(
      resolvedDraft.draft,
      knownEvidenceIds,
    );
    if (nonSelectedPortfolioBlocker) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: nonSelectedPortfolioBlocker.code,
        message: nonSelectedPortfolioBlocker.message,
      });
    }
    const nonSelectedPortfolio = resolvedDraft.draft.portfolio_disposition?.outcome !== 'selected'
      ? resolvedDraft.draft.portfolio_disposition
      : null;
    if (nonSelectedPortfolio) {
      const portfolio = nonSelectedPortfolio;
      const expandEvidence = portfolio.outcome === 'evidence_expansion_required';
      const reframeScope = portfolio.outcome === 'reframe_required';
      return this.persistAdmittedResult(input, hashContext, {
        acceptedRiskRefs: readiness.accepted_risk_refs,
        authorityHash: null,
        authorityRef: null,
        blockers: [],
        failureClass: null,
        gateStatus: 'admitted',
        handoff: null,
        handoffHash: null,
        loopbackTargetCode: expandEvidence
          ? 'n4_expand_evidence'
          : reframeScope
            ? 'n4_reframe_scope'
            : null,
        requiredActions: portfolio.reopening_conditions,
        routeDecision: expandEvidence
          ? 'expand_evidence'
          : reframeScope
            ? 'reframe_scope'
            : 'stop_v1b_complete',
        routeTargetNodeId: expandEvidence
          ? 'topic-selection.v1b.create-intake-snapshot.v1'
          : reframeScope
            ? 'topic-selection.v1b.record-research-constraint-profile.v1'
            : null,
        sourceRef: buildReadinessRef(readiness),
        targetRef:
          resolvedDraft.semanticArtifact.normalized_output_ref
          ?? resolvedDraft.semanticArtifact.support_artifact_ref,
        tracePhase: 'T-147 N4 honest portfolio disposition',
        tracePayload: {
          draft_hash: resolvedDraft.draftHash,
          portfolio_disposition_hash: canonicalHash(portfolio),
          portfolio_outcome: portfolio.outcome,
          reopening_conditions: portfolio.reopening_conditions,
        },
        transitionKey: 'topic-selection.v1b.harness.n4-honest-portfolio-disposition',
        warnings: [],
      }, {
        writeAuthority: async () => {},
      });
    }

    const planRunId = this.idFactory('plan_research_slice_run');
    const optionSetId = this.idFactory('research_slice_option_set');
    const optionSetRef = buildRef('research_slice_option_set', optionSetId, snapshot.title_card_id);
    const planRunRef = buildRef('plan_research_slice_run', planRunId, snapshot.title_card_id);
    const validation = this.validateAndBuildN4Options({
      draft: resolvedDraft.draft,
      optionSetId,
      planningInput,
      titleCardId: snapshot.title_card_id,
      workspaceId: input.workspace_id ?? snapshot.workspace_id ?? null,
    });
    if (!validation.ok) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: validation.code,
        message: validation.message,
      });
    }

    const authorityHash = canonicalHash({
      draft_hash: resolvedDraft.draftHash,
      intake_readiness_hash: readinessHash,
      n3_handoff_hash: payload.n3_handoff_hash,
      option_keys: validation.value.options.map((option) => option.option_key),
      option_set_ref: optionSetRef,
      plan_run_ref: planRunRef,
      recommended_option_id: validation.value.recommendedOptionId,
      warning_codes: validation.value.warnings.map((warning) => warning.code),
    });
    const gateStatus: TopicSelectionV1bWorkflowHarnessGateStatus = validation.value.warnings.length > 0
      ? 'admitted_with_warnings'
      : 'admitted';
    const gateResultHash = this.outcomeGateResultHash(input, hashContext, {
      authorityHash,
      blockerCodes: [],
      gateStatus,
      routeDecision: 'invoke_next',
      warningCodes: validation.value.warnings.map((warning) => warning.code),
    });
    const handoffPayload: TopicSelectionV1bWorkflowHarnessHandoffPayload = {
      research_slice_option_set_ref: optionSetRef,
      research_slice_option_set_hash: authorityHash,
    };
    const handoff = buildHandoff(input, {
      handoffKind: 'N4ToN5Handoff',
      payload: handoffPayload,
      requiredRefs: [
        optionSetRef,
        planRunRef,
        buildReadinessRef(readiness),
        buildProfileRef(profile),
        buildSnapshotRef(snapshot),
      ],
      residualRiskRefs: readiness.accepted_risk_refs,
      sourceAuthorityHash: authorityHash,
      sourceAuthorityRef: optionSetRef,
      sourceGateResultHash: gateResultHash,
      upstreamLineageHash: canonicalHash({
        constraint_profile_hash: profileHash,
        draft_hash: resolvedDraft.draftHash,
        intake_readiness_hash: readinessHash,
        n3_handoff_hash: payload.n3_handoff_hash,
        snapshot_hash: snapshotHash,
      }),
      warningCodes: validation.value.warnings.map((warning) => warning.code),
    });
    const handoffHash = canonicalHash(handoff);
    const result = await this.persistAdmittedResult(input, hashContext, {
      acceptedRiskRefs: readiness.accepted_risk_refs,
      authorityHash,
      authorityRef: optionSetRef,
      blockers: [],
      failureClass: null,
      gateStatus,
      handoff,
      handoffHash,
      routeDecision: 'invoke_next',
      sourceRef: buildReadinessRef(readiness),
      targetRef: optionSetRef,
      tracePhase: 'T-107 N4 research slice option runner',
      tracePayload: {
        draft_hash: resolvedDraft.draftHash,
        high_risk_option_count: validation.value.highRiskOptionCount,
        option_count: validation.value.options.length,
        recommended_option_id: validation.value.recommendedOptionId,
      },
      transitionKey: 'topic-selection.v1b.harness.n4-research-slice-options',
      warnings: validation.value.warnings,
    }, {
      writeAuthority: async (prepared) => {
        const artifactRefs = uniqueRefs([
          ...resolvedDraft.artifactRefs,
          prepared.handoffRef,
        ]);
        const now = this.now();
        const planRun: TopicSelectionPlanResearchSliceRunRecord = {
          plan_research_slice_run_id: planRunId,
          workspace_id: input.workspace_id ?? snapshot.workspace_id ?? null,
          title_card_id: snapshot.title_card_id,
          v1b_intake_readiness_assessment_id: readiness.v1b_intake_readiness_assessment_id,
          v1b_intake_snapshot_id: snapshot.v1b_intake_snapshot_id,
          research_constraint_profile_id: profile.research_constraint_profile_id,
          v1b_input_bundle_id: snapshot.v1b_input_bundle_id,
          validated_need_id: snapshot.validated_need_id,
          status: 'succeeded',
          triggered_by: input.created_by ?? 'system',
          v1b_input_bundle_ref: snapshot.v1b_input_bundle_ref,
          v1b_intake_snapshot_ref: buildSnapshotRef(snapshot),
          research_constraint_profile_ref: buildProfileRef(profile),
          readiness_assessment_ref: buildReadinessRef(readiness),
          validated_need_ref: snapshot.validated_need_ref,
          evidence_map_ref: snapshot.evidence_map_ref,
          search_run_ref: snapshot.search_run_ref,
          search_plan_ref: snapshot.search_plan_ref,
          literature_snapshot_ref: snapshot.literature_snapshot_ref,
          accepted_risk_refs: readiness.accepted_risk_refs,
          memory_suggestion_refs: snapshot.memory_suggestion_refs,
          recheck_request_refs: snapshot.recheck_request_refs,
          gap_codes: snapshot.gap_codes,
          workflow_profile_key: resolvedDraft.semanticArtifact.profile_id,
          workflow_profile_version: input.policy_version,
          provider_id: null,
          model_id: null,
          prompt_template_id: resolvedDraft.semanticArtifact.output_contract,
          prompt_template_version: resolvedDraft.semanticArtifact.adapter_policy_version,
          input_snapshot_id: prepared.inputSnapshot.input_snapshot_id,
          workflow_run_id: input.workflow_run_id,
          option_set_id: optionSetId,
          artifact_refs: artifactRefs,
          quality_flags: validation.value.qualityFlags,
          failure_reason: null,
          created_at: now,
          updated_at: now,
        };
        const optionSet: TopicSelectionResearchSliceOptionSetRecord = {
          research_slice_option_set_id: optionSetId,
          workspace_id: input.workspace_id ?? snapshot.workspace_id ?? null,
          title_card_id: snapshot.title_card_id,
          plan_research_slice_run_id: planRunId,
          v1b_intake_readiness_assessment_id: readiness.v1b_intake_readiness_assessment_id,
          v1b_intake_snapshot_id: snapshot.v1b_intake_snapshot_id,
          research_constraint_profile_id: profile.research_constraint_profile_id,
          v1b_input_bundle_id: snapshot.v1b_input_bundle_id,
          validated_need_ids: uniqueStrings([
            snapshot.validated_need_id,
            ...validation.value.options.flatMap((option) =>
              option.source_validated_need_refs.map((sourceRef) => sourceRef.ref_id),
            ),
          ]),
          status: 'ready_for_selection',
          recommended_option_id: validation.value.recommendedOptionId,
          selected_option_id: null,
          option_count: validation.value.options.length,
          high_risk_option_count: validation.value.highRiskOptionCount,
          requires_human_review: validation.value.requiresHumanReview,
          comparison_axes: resolvedDraft.draft.comparison_axes,
          comparison_summary: resolvedDraft.draft.comparison_summary,
          missing_option_types: resolvedDraft.draft.missing_option_types,
          unresolved_disagreements: resolvedDraft.draft.unresolved_disagreements,
          human_review_triggers: resolvedDraft.draft.human_review_triggers,
          options_payload: {
            options: resolvedDraft.draft.options,
            ...(resolvedDraft.draft.portfolio_disposition
              ? { portfolio_disposition: resolvedDraft.draft.portfolio_disposition }
              : {}),
          },
          comparison_payload: {
            authority_hash: authorityHash,
            constraint_profile_hash: profileHash,
            draft_hash: resolvedDraft.draftHash,
            intake_readiness_hash: readinessHash,
            n3_handoff_hash: payload.n3_handoff_hash,
            // T-115 Phase 2: persist the N4->N5 handoff hash so a human-driven N5
            // selection can reconstruct a valid frozen_input from persisted state
            // (read by V1bSliceHumanSelectionService). Harness-internal N5 uses
            // the in-memory handoff; this makes it retrievable by option-set id.
            n4_handoff_hash: handoffHash,
            ...(resolvedDraft.draft.portfolio_disposition
              ? { portfolio_outcome: resolvedDraft.draft.portfolio_disposition.outcome }
              : {}),
            recommended_option_key: resolvedDraft.draft.recommended_option_key ?? null,
            semantic_artifact_ref: resolvedDraft.semanticArtifact.normalized_output_ref,
            warning_codes: validation.value.warnings.map((warning) => warning.code),
          },
          input_snapshot_id: prepared.inputSnapshot.input_snapshot_id,
          workflow_run_id: input.workflow_run_id,
          artifact_refs: artifactRefs,
          created_at: now,
          updated_at: now,
        };
        await researchSliceRepository.createPlanRunWithOptionSet({
          plan_run: planRun,
          option_set: optionSet,
          options: validation.value.options,
        });
      },
    });
    return result;
  }

  private async runN5SelectResearchSlice(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    hashContext: HashContext,
  ): Promise<TopicSelectionV1bWorkflowHarnessRunResult> {
    const dependencyBlocker = this.runnerDependencyBlocker(input.node_id);
    if (dependencyBlocker) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: dependencyBlocker.code,
        message: dependencyBlocker.message,
      });
    }
    const payload = parseN5Payload(input.frozen_input.payload);
    if (!payload.ok) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: payload.code,
        message: payload.message,
      });
    }
    const acceptedPayloadHash = canonicalHash(payload.value.accepted_selection_payload);
    if (acceptedPayloadHash !== payload.value.accepted_selection_payload_hash) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: 'N5_ACCEPTED_SELECTION_PAYLOAD_HASH_MISMATCH',
        message: 'N5 accepted selection payload hash does not match the frozen payload.',
      });
    }
    const codexBlocker = n5CodexDelegationBlocker(input, payload.value, acceptedPayloadHash);
    if (codexBlocker) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: codexBlocker.code,
        message: codexBlocker.message,
      });
    }
    const semanticSupport = await this.resolveEarlySemanticSupportPayload<TopicSelectionV1bAcceptedSliceSelectionPayload>(
      input,
      'n5_slice_selection_review',
      (value): value is TopicSelectionV1bAcceptedSliceSelectionPayload =>
        isRecord(value) && acceptedSliceSelectionPayloadIsValid(value),
    );
    if (!semanticSupport.ok) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: semanticSupport.code,
        message: semanticSupport.message,
      });
    }

    const loaded = await this.loadN5OptionSet(payload.value.research_slice_option_set_ref.ref_id);
    if (!loaded.ok) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: loaded.code,
        message: loaded.message,
      });
    }
    const optionSetRef = buildOptionSetRef(loaded.value.optionSet);
    if (!refsEqual(payload.value.research_slice_option_set_ref, optionSetRef)) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: 'N5_OPTION_SET_REF_MISMATCH',
        message: 'N5 frozen ResearchSliceOptionSet ref does not match the persisted option set.',
      });
    }
    const storedOptionSetHash = recordString(loaded.value.optionSet.comparison_payload.authority_hash);
    if (!storedOptionSetHash || storedOptionSetHash !== payload.value.research_slice_option_set_hash) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: 'N5_OPTION_SET_HASH_MISMATCH',
        message: 'N5 frozen ResearchSliceOptionSet hash does not match the persisted N4 authority hash.',
      });
    }
    if (loaded.value.optionSet.status !== 'ready_for_selection') {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: 'N5_OPTION_SET_NOT_READY_FOR_SELECTION',
        message: 'N5 can only select from a ready_for_selection ResearchSliceOptionSet.',
      });
    }

    const accepted = payload.value.accepted_selection_payload;
    const selectedOption = accepted.decision === 'select'
      ? n5SelectedOption(accepted, loaded.value.options)
      : null;
    const selectionBlocker = this.n5SelectionGateBlocker(payload.value, loaded.value, selectedOption);
    if (selectionBlocker) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: selectionBlocker.code,
        message: selectionBlocker.message,
      });
    }
    const lineageHashes = n5OptionSetLineageHashes(loaded.value.optionSet);
    if (!lineageHashes.ok) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: lineageHashes.code,
        message: lineageHashes.message,
      });
    }

    const repository = this.runnerDependencies.researchSliceRepository!;
    const now = this.now();
    const decidedBy = n5CreatedBy(input.created_by, payload.value.authority_input_provider);
    const decisionId = this.idFactory('slice_selection_decision');
    const decisionRef = buildRef('slice_selection_decision', decisionId, loaded.value.optionSet.title_card_id);
    const decisionHash = hashN5DecisionAuthority({
      acceptedPayloadHash,
      decisionRef,
      n4HandoffHash: payload.value.n4_handoff_hash,
      optionSetHash: payload.value.research_slice_option_set_hash,
      selectedOptionHash: accepted.selected_option_hash,
    });
    const warnings = this.n5SelectionWarnings(accepted, loaded.value, selectedOption);
    const artifactRefs = n5ArtifactRefs(input);

    if (accepted.decision !== 'select') {
      const nonSelectDecision: Exclude<TopicSelectionSliceSelectionDecision, 'select'> = accepted.decision;
      const result = await this.persistAdmittedResult(input, hashContext, {
        acceptedRiskRefs: accepted.accepted_risk_refs,
        authorityHash: decisionHash,
        authorityRef: decisionRef,
        blockers: [],
        failureClass: 'terminal_no_advance',
        gateStatus: 'terminal_no_advance',
        handoff: null,
        handoffHash: null,
        routeDecision: nonSelectDecision === 'request_more_options' ? 'loopback' : 'wait',
        sourceRef: optionSetRef,
        targetRef: decisionRef,
        requiredActions: accepted.required_actions,
        tracePhase: 'T-107 N5 research slice selection runner',
        tracePayload: {
          accepted_selection_payload_hash: acceptedPayloadHash,
          authority_input_provider: payload.value.authority_input_provider,
          decision: accepted.decision,
          selected_option_id: null,
        },
        transitionKey: 'topic-selection.v1b.harness.n5-research-slice-selection',
        warnings,
      }, {
        writeAuthority: async (prepared) => {
          await repository.createSelectionDecision(this.buildN5DecisionRecord({
            accepted,
            artifactRefs,
            controlPlaneRefs: prepared,
            decisionId,
            decisionRef,
            decidedBy,
            input,
            loaded: loaded.value,
            now,
            selectedOption: null,
            sliceRef: null,
          }));
          await repository.updateOptionSet(loaded.value.optionSet.research_slice_option_set_id, {
            status: n5OptionSetStatusForNonSelectDecision(nonSelectDecision),
            selected_option_id: null,
            updated_at: now,
          });
        },
      });
      return result;
    }

    if (!selectedOption || !accepted.selected_option_ref || !accepted.selected_option_hash) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: 'N5_SELECTED_OPTION_REQUIRED',
        message: 'N5 select decision requires a frozen selected option ref and hash.',
      });
    }
    const sliceId = this.idFactory('research_slice');
    const sliceVersion = versionFromId(sliceId);
    const sliceRef = buildRef('research_slice', sliceId, loaded.value.optionSet.title_card_id, sliceVersion);
    const researchSliceHash = hashN5ResearchSliceAuthority({
      acceptedPayloadHash,
      decisionHash,
      n4HandoffHash: payload.value.n4_handoff_hash,
      optionSetHash: payload.value.research_slice_option_set_hash,
      researchSliceRef: sliceRef,
      selectedOptionHash: accepted.selected_option_hash,
    });
    const gateStatus: TopicSelectionV1bWorkflowHarnessGateStatus = warnings.length > 0
      ? 'admitted_with_warnings'
      : 'admitted';
    const gateResultHash = this.outcomeGateResultHash(input, hashContext, {
      authorityHash: decisionHash,
      blockerCodes: [],
      gateStatus,
      routeDecision: 'invoke_next',
      warningCodes: warnings.map((warning) => warning.code),
    });
    const handoffPayload: TopicSelectionV1bWorkflowHarnessHandoffPayload = {
      constraint_profile_ref: loaded.value.planRun.research_constraint_profile_ref,
      constraint_profile_hash: lineageHashes.value.constraintProfileHash,
      intake_readiness_ref: loaded.value.planRun.readiness_assessment_ref,
      intake_readiness_hash: lineageHashes.value.readinessHash,
      research_slice_ref: sliceRef,
      research_slice_hash: researchSliceHash,
      research_slice_selection_ref: decisionRef,
      research_slice_selection_hash: decisionHash,
      research_slice_option_set_ref: optionSetRef,
      research_slice_option_set_hash: payload.value.research_slice_option_set_hash,
      selected_slice_option_ref: accepted.selected_option_ref,
      selected_slice_option_hash: accepted.selected_option_hash,
    };
    const handoff = buildHandoff(input, {
      handoffKind: 'N5ToN6Handoff',
      payload: handoffPayload,
      requiredRefs: [
        decisionRef,
        sliceRef,
        optionSetRef,
        accepted.selected_option_ref,
        loaded.value.planRun.research_constraint_profile_ref,
        loaded.value.planRun.readiness_assessment_ref,
      ],
      residualRiskRefs: uniqueRefs([
        ...loaded.value.planRun.accepted_risk_refs,
        ...accepted.accepted_risk_refs,
      ]),
      sourceAuthorityHash: decisionHash,
      sourceAuthorityRef: decisionRef,
      sourceGateResultHash: gateResultHash,
      upstreamLineageHash: canonicalHash({
        accepted_selection_payload_hash: acceptedPayloadHash,
        constraint_profile_hash: lineageHashes.value.constraintProfileHash,
        intake_readiness_hash: lineageHashes.value.readinessHash,
        n4_handoff_hash: payload.value.n4_handoff_hash,
        option_set_hash: payload.value.research_slice_option_set_hash,
        research_slice_hash: researchSliceHash,
        selected_option_hash: accepted.selected_option_hash,
      }),
      warningCodes: warnings.map((warning) => warning.code),
    });
    const handoffHash = canonicalHash(handoff);
    const result = await this.persistAdmittedResult(input, hashContext, {
      acceptedRiskRefs: uniqueRefs([
        ...loaded.value.planRun.accepted_risk_refs,
        ...accepted.accepted_risk_refs,
      ]),
      additionalAuthorityRefs: [sliceRef],
      authorityHash: decisionHash,
      authorityRef: decisionRef,
      blockers: [],
      failureClass: null,
      gateStatus,
      handoff,
      handoffHash,
      routeDecision: 'invoke_next',
      sourceRef: optionSetRef,
      targetRef: sliceRef,
      requiredActions: accepted.required_actions,
      tracePhase: 'T-107 N5 research slice selection runner',
      tracePayload: {
        accepted_selection_payload_hash: acceptedPayloadHash,
        authority_input_provider: payload.value.authority_input_provider,
        decision: accepted.decision,
        research_slice_hash: researchSliceHash,
        selected_option_id: selectedOption.research_slice_option_id,
        selected_option_hash: accepted.selected_option_hash,
      },
      transitionKey: 'topic-selection.v1b.harness.n5-research-slice-selection',
      warnings,
    }, {
      writeAuthority: async (prepared) => {
        const finalArtifactRefs = uniqueRefs([
          ...artifactRefs,
          prepared.handoffRef,
        ]);
        const decision = this.buildN5DecisionRecord({
          accepted,
          artifactRefs: finalArtifactRefs,
          controlPlaneRefs: prepared,
          decisionId,
          decisionRef,
          decidedBy,
          input,
          loaded: loaded.value,
          now,
          selectedOption,
          sliceRef,
        });
        const researchSlice = this.buildN5ResearchSliceRecord({
          accepted,
          artifactRefs: finalArtifactRefs,
          controlPlaneRefs: prepared,
          decisionRef,
          input,
          loaded: loaded.value,
          now,
          selectedOption,
          sliceId,
          sliceRef,
          sliceVersion,
          decidedBy,
        });
        await repository.createSelectionDecisionWithSlice({
          decision,
          research_slice: researchSlice,
          evidence_refs: this.buildN5EvidenceRows(researchSlice, selectedOption),
          boundaries: this.buildN5BoundaryRows(researchSlice, selectedOption, this.inheritedConstraints(selectedOption)),
          assumptions: this.buildN5AssumptionRows(researchSlice, selectedOption),
          option_set_patch: {
            status: 'selected',
            selected_option_id: selectedOption.research_slice_option_id,
            updated_at: now,
          },
        });
      },
    });
    return result;
  }

  private async runN6GenerateTopicQuestionCandidates(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    hashContext: HashContext,
  ): Promise<TopicSelectionV1bWorkflowHarnessRunResult> {
    const dependencyBlocker = this.runnerDependencyBlocker(input.node_id);
    if (dependencyBlocker) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: dependencyBlocker.code,
        message: dependencyBlocker.message,
      });
    }
    const payload = parseN6Payload(input.frozen_input.payload);
    if (!payload.ok) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: payload.code,
        message: payload.message,
      });
    }
    const loaded = await this.loadN6Context(payload.value);
    if (!loaded.ok) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: loaded.code,
        message: loaded.message,
      });
    }
    const lineageBlocker = await this.n6LineageBlocker(input, payload.value, loaded.value);
    if (lineageBlocker) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: lineageBlocker.code,
        message: lineageBlocker.message,
      });
    }
    const draftResolution = await this.resolveN6DraftPayload(input, payload.value);
    if (!draftResolution.ok) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: draftResolution.code,
        message: draftResolution.message,
      });
    }

    const knownEvidenceIds = new Set(
      loaded.value.evidenceRefs.map((row) => row.evidence_ref.ref_id),
    );
    const selectedPortfolioBlocker = n6SelectedPortfolioBlocker(
      draftResolution.draft,
      knownEvidenceIds,
    );
    if (selectedPortfolioBlocker) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: selectedPortfolioBlocker.code,
        message: selectedPortfolioBlocker.message,
      });
    }
    const nonSelectedPortfolioBlocker = n6NonSelectedPortfolioBlocker(
      draftResolution.draft,
      knownEvidenceIds,
    );
    if (nonSelectedPortfolioBlocker) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: nonSelectedPortfolioBlocker.code,
        message: nonSelectedPortfolioBlocker.message,
      });
    }
    const nonSelectedPortfolio = draftResolution.draft.portfolio_disposition?.outcome !== 'selected'
      ? draftResolution.draft.portfolio_disposition
      : null;
    if (nonSelectedPortfolio) {
      const expandEvidence = nonSelectedPortfolio.outcome === 'evidence_expansion_required';
      const reframeScope = nonSelectedPortfolio.outcome === 'reframe_required';
      return this.persistAdmittedResult(input, hashContext, {
        acceptedRiskRefs: loaded.value.researchSlice.accepted_risk_refs,
        authorityHash: null,
        authorityRef: null,
        blockers: [],
        failureClass: null,
        gateStatus: 'admitted',
        handoff: null,
        handoffHash: null,
        requiredActions: nonSelectedPortfolio.reopening_conditions,
        routeDecision: expandEvidence
          ? 'expand_evidence'
          : reframeScope
            ? 'reframe_scope'
            : 'stop_v1b_complete',
        routeTargetNodeId: expandEvidence
          ? 'topic-selection.v1b.create-intake-snapshot.v1'
          : reframeScope
            ? 'topic-selection.v1b.select-research-slice.v1'
            : null,
        sourceRef: payload.value.research_slice_ref,
        targetRef:
          draftResolution.semanticArtifact.normalized_output_ref
          ?? draftResolution.semanticArtifact.support_artifact_ref,
        tracePhase: 'T-147 N6 honest portfolio disposition',
        tracePayload: {
          draft_hash: draftResolution.draftHash,
          portfolio_disposition_hash: canonicalHash(nonSelectedPortfolio),
          portfolio_outcome: nonSelectedPortfolio.outcome,
          reopening_conditions: nonSelectedPortfolio.reopening_conditions,
        },
        transitionKey: 'topic-selection.v1b.harness.n6-honest-portfolio-disposition',
        warnings: [],
      }, {
        writeAuthority: async () => {},
      });
    }

    const runId = this.idFactory('form_topic_question_run');
    const questionFrameId = this.idFactory('topic_question_frame');
    const candidateSetId = this.idFactory('topic_question_candidate_set');
    const candidateSetRef = buildRef('topic_question_candidate_set', candidateSetId, loaded.value.researchSlice.title_card_id);
    const runRef = buildRef('form_topic_question_run', runId, loaded.value.researchSlice.title_card_id);
    const frameRef = buildRef('topic_question_frame', questionFrameId, loaded.value.researchSlice.title_card_id);
    const decisionMemory = await resolveDecisionMemoryPacketFromSourceRefs({
      sourceRefs: input.frozen_input.source_refs,
      getArtifactRef: (refId) => this.controlPlane.getArtifactRef(refId),
      expectedTitleCardId: input.title_card_id ?? null,
      expectedRequest: input,
    });
    const validation = this.validateAndBuildN6Candidates({
      candidateSetId,
      decisionMemory,
      draft: draftResolution.draft,
      draftHash: draftResolution.draftHash,
      input,
      loaded: loaded.value,
      payload: payload.value,
      questionFrameId,
      runId,
    });
    if (!validation.ok) {
      if (validation.routeDecision === 'loopback') {
        const loopbackPlan = await this.resolveN6LoopbackPlan(input, {
          blockedCandidateContexts: validation.blockedCandidateContexts ?? [],
          defaultAffectedRef: payload.value.research_slice_ref,
          draftArtifact: draftResolution.semanticArtifact,
          draftHash: draftResolution.draftHash,
          frozenPayload: payload.value,
        });
        if (!loopbackPlan.ok) {
          return this.persistBlockedResult(input, hashContext, {
            blockerCode: loopbackPlan.code,
            message: loopbackPlan.message,
          });
        }
        return this.persistAdmittedResult(input, hashContext, {
          authorityHash: null,
          authorityRef: null,
          blockers: [blocker(validation.code, validation.message, input.frozen_input.source_refs)],
          errorCode: validation.code,
          failureClass: 'semantic_non_pass',
          gateStatus: 'blocked',
          handoff: null,
          handoffHash: null,
          loopbackTargetCode: loopbackPlan.value.loopbackTargetCode,
          routeDecision: 'loopback',
          routeTargetNodeId: loopbackPlan.value.routeTargetNodeId,
          sourceRef: payload.value.research_slice_ref,
          targetRef: nodeAttemptRef(input),
          tracePhase: 'T-107 N6 topic question candidate runner',
          tracePayload: {
            blocked_candidate_context: validation.blockedCandidateContexts ?? [],
            debate_escalation: loopbackPlan.value.debateEscalation,
            draft_hash: draftResolution.draftHash,
            loopback_affected_refs: loopbackPlan.value.affectedRefs,
            loopback_failure_scope: loopbackPlan.value.failureScope,
            loopback_rationale: loopbackPlan.value.rationale,
            loopback_reason_codes: loopbackPlan.value.reasonCodes,
            loopback_target_code: loopbackPlan.value.loopbackTargetCode,
            regeneration_hints: loopbackPlan.value.regenerationHints,
            route_target_node_id: loopbackPlan.value.routeTargetNodeId,
            triage_artifact_ref: loopbackPlan.value.triageArtifact?.normalized_output_ref ?? null,
            triage_artifact_hash: loopbackPlan.value.triageArtifact?.normalized_output_hash ?? null,
            triage_payload_hash: loopbackPlan.value.triagePayloadHash,
            upstream_rollback: loopbackPlan.value.upstreamRollback,
          },
          // Both the single-agent regeneration loopback AND the divergent-debate escalation re-run
          // candidate generation against the failed-draft context, so both record the gate-failure
          // retry projection (the N6 runtime — single-agent OR debate — requires it for the
          // regeneration_after_n6_gate_failure mode). The N5 slice-rollback loopback does not.
          runtimeContextProjection: (loopbackPlan.value.loopbackTargetCode === 'n6_regenerate_candidates'
            || loopbackPlan.value.loopbackTargetCode === 'n6_debate_escalation')
            ? {
              build: () => this.buildN6GateFailureRetryContextProjection({
                request: input,
                frozenPayload: payload.value,
                blockedCandidateContexts: validation.blockedCandidateContexts ?? [],
                loopbackPlan: loopbackPlan.value,
                draftArtifact: draftResolution.semanticArtifact,
                draftHash: draftResolution.draftHash,
              }),
            }
            : undefined,
          transitionKey: 'topic-selection.v1b.harness.n6-topic-question-candidates',
          warnings: [
            ...(validation.warnings ?? []),
            ...this.n6LoopbackWarnings(loopbackPlan.value),
          ],
        }, {
          writeAuthority: async () => {},
        });
      }
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: validation.code,
        message: validation.message,
      });
    }

    const candidateSetHash = canonicalHash({
      candidate_hashes: validation.value.candidateHashes,
      candidate_set_ref: candidateSetRef,
      draft_hash: draftResolution.draftHash,
      n5_handoff_hash: payload.value.n5_handoff_hash,
      recommended_candidate_ids: validation.value.recommendedCandidateIds,
      research_slice_hash: payload.value.research_slice_hash,
      warning_codes: validation.value.warnings.map((warning) => warning.code),
    });
    const gateStatus: TopicSelectionV1bWorkflowHarnessGateStatus = validation.value.warnings.length > 0
      ? 'admitted_with_warnings'
      : 'admitted';
    const gateResultHash = this.outcomeGateResultHash(input, hashContext, {
      authorityHash: candidateSetHash,
      blockerCodes: [],
      gateStatus,
      routeDecision: 'invoke_next',
      warningCodes: validation.value.warnings.map((warning) => warning.code),
    });
    const handoffPayload: TopicSelectionV1bWorkflowHarnessHandoffPayload = {
      topic_question_candidate_set_ref: candidateSetRef,
      topic_question_candidate_set_hash: candidateSetHash,
      admissible_candidate_refs: validation.value.admissibleCandidateRefs,
      admissible_candidate_hashes: validation.value.admissibleCandidateHashes,
      selected_research_slice_ref: payload.value.research_slice_ref,
      selected_research_slice_hash: payload.value.research_slice_hash,
      generation_artifact_ref: draftResolution.semanticArtifact.normalized_output_ref!,
      generation_artifact_hash: draftResolution.draftHash,
      candidate_gate_hash: gateResultHash,
      candidate_grouping_ref: null,
      candidate_grouping_hash: null,
    };
    const handoff = buildHandoff(input, {
      handoffKind: 'N6ToN7Handoff',
      payload: handoffPayload,
      requiredRefs: [
        candidateSetRef,
        ...validation.value.admissibleCandidateRefs,
        payload.value.research_slice_ref,
        payload.value.research_slice_selection_ref,
        draftResolution.semanticArtifact.normalized_output_ref!,
      ],
      residualRiskRefs: loaded.value.researchSlice.accepted_risk_refs,
      sourceAuthorityHash: candidateSetHash,
      sourceAuthorityRef: candidateSetRef,
      sourceGateResultHash: gateResultHash,
      upstreamLineageHash: canonicalHash({
        candidate_hashes: validation.value.candidateHashes,
        draft_hash: draftResolution.draftHash,
        n5_handoff_hash: payload.value.n5_handoff_hash,
        research_slice_hash: payload.value.research_slice_hash,
        selected_option_hash: payload.value.selected_slice_option_hash,
      }),
      warningCodes: validation.value.warnings.map((warning) => warning.code),
    });
    const handoffHash = canonicalHash(handoff);
    const result = await this.persistAdmittedResult(input, hashContext, {
      acceptedRiskRefs: loaded.value.researchSlice.accepted_risk_refs,
      additionalAuthorityRefs: [
        runRef,
        frameRef,
        ...validation.value.candidateRefs,
      ],
      authorityHash: candidateSetHash,
      authorityRef: candidateSetRef,
      blockers: [],
      failureClass: null,
      gateStatus,
      handoff,
      handoffHash,
      routeDecision: 'invoke_next',
      sourceRef: payload.value.research_slice_ref,
      targetRef: candidateSetRef,
      tracePhase: 'T-107 N6 topic question candidate runner',
      tracePayload: {
        blocked_candidate_context: validation.value.blockedCandidateContexts,
        candidate_count: validation.value.candidates.length,
        candidate_hashes: validation.value.candidateHashes,
        draft_hash: draftResolution.draftHash,
        recommended_candidate_ids: validation.value.recommendedCandidateIds,
      },
      transitionKey: 'topic-selection.v1b.harness.n6-topic-question-candidates',
      warnings: validation.value.warnings,
    }, {
      writeAuthority: async (prepared) => {
        const artifactRefs = uniqueRefs([
          ...draftResolution.artifactRefs,
          prepared.handoffRef,
        ]);
        const now = this.now();
        const run: TopicSelectionFormTopicQuestionRunRecord = {
          form_topic_question_run_id: runId,
          workspace_id: input.workspace_id ?? loaded.value.researchSlice.workspace_id ?? null,
          title_card_id: loaded.value.researchSlice.title_card_id,
          research_slice_id: loaded.value.researchSlice.research_slice_id,
          research_slice_version: loaded.value.researchSlice.slice_version,
          status: 'succeeded',
          triggered_by: input.created_by ?? 'system',
          research_slice_ref: payload.value.research_slice_ref,
          slice_selection_decision_ref: payload.value.research_slice_selection_ref,
          source_option_set_ref: payload.value.research_slice_option_set_ref,
          source_option_ref: payload.value.selected_slice_option_ref,
          validated_need_ref: loaded.value.researchSlice.validated_need_ref,
          v1b_intake_snapshot_ref: loaded.value.researchSlice.v1b_intake_snapshot_ref,
          research_constraint_profile_ref: payload.value.constraint_profile_ref,
          readiness_assessment_ref: payload.value.intake_readiness_ref,
          evidence_map_ref: loaded.value.researchSlice.evidence_map_ref,
          search_run_ref: loaded.value.researchSlice.search_run_ref,
          search_plan_ref: loaded.value.researchSlice.search_plan_ref,
          literature_snapshot_ref: loaded.value.researchSlice.literature_snapshot_ref,
          accepted_risk_refs: loaded.value.researchSlice.accepted_risk_refs,
          memory_suggestion_refs: loaded.value.researchSlice.memory_suggestion_refs,
          recheck_request_refs: loaded.value.researchSlice.recheck_request_refs,
          gap_codes: loaded.value.researchSlice.gap_codes,
          workflow_profile_key: draftResolution.semanticArtifact.profile_id,
          workflow_profile_version: input.policy_version,
          provider_id: null,
          model_id: null,
          prompt_template_id: draftResolution.semanticArtifact.output_contract,
          prompt_template_version: draftResolution.semanticArtifact.adapter_policy_version,
          input_snapshot_id: prepared.inputSnapshot.input_snapshot_id,
          workflow_run_id: input.workflow_run_id,
          question_frame_id: questionFrameId,
          candidate_set_id: candidateSetId,
          artifact_refs: artifactRefs,
          quality_flags: validation.value.qualityFlags,
          failure_reason: null,
          created_at: now,
          updated_at: now,
        };
        await this.runnerDependencies.topicQuestionRepository!.createFormationRunWithCandidates({
          form_topic_question_run: run,
          question_frame: {
            ...validation.value.questionFrame,
            created_at: now,
          },
          candidate_set: {
            ...validation.value.candidateSet,
            artifact_refs: artifactRefs,
            input_snapshot_id: prepared.inputSnapshot.input_snapshot_id,
            workflow_run_id: input.workflow_run_id,
            created_at: now,
            updated_at: now,
          },
          candidates: validation.value.candidates.map((candidate) => ({
            ...candidate,
            created_at: now,
          })),
        });
      },
    });
    return result;
  }

  private async runN7MaterializeTopicQuestionContract(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    hashContext: HashContext,
  ): Promise<TopicSelectionV1bWorkflowHarnessRunResult> {
    const dependencyBlocker = this.runnerDependencyBlocker(input.node_id);
    if (dependencyBlocker) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: dependencyBlocker.code,
        message: dependencyBlocker.message,
      });
    }
    const payload = parseN7Payload(input.frozen_input.payload);
    if (!payload.ok) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: payload.code,
        message: payload.message,
      });
    }
    const loaded = await this.loadN7Context(input, payload.value);
    if (!loaded.ok) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: loaded.code,
        message: loaded.message,
      });
    }
    const support = await this.resolveN7SupportContext(input, payload.value);
    if (!support.ok) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: support.code,
        message: support.message,
      });
    }
    const lineageBlocker = this.n7LineageBlocker(payload.value, loaded.value);
    if (lineageBlocker) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: lineageBlocker.code,
        message: lineageBlocker.message,
      });
    }
    if (payload.value.input_mode === 'reviewed_refinement') {
      return this.runN7ReviewedRefinementReuse(
        input,
        hashContext,
        payload.value,
        loaded.value,
        support.value,
      );
    }
    if (loaded.value.feedback?.feedback_class === 'technical_failure') {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: 'N7_TECHNICAL_FEEDBACK_WRONG_TARGET',
        message: 'N7 does not consume pure N8 technical failures; N8 must retry or block without changing candidate trial state.',
      });
    }
    if (loaded.value.feedback?.feedback_class === 'gate_rejected' && !support.value.debateAdmission) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: 'N7_REQUIRED_SUPPORT_ARTIFACT_MISSING',
        message: 'N7 gate-rejected feedback requires frozen N8 debate-admission support before readmission.',
      });
    }
    if (loaded.value.feedback?.feedback_class === 'gate_rejected') {
      return this.runN7GateReadmission(input, hashContext, payload.value, loaded.value, support.value);
    }

    const choice = this.chooseN7Candidate(payload.value, loaded.value, support.value);
    if (!choice.ok) {
      if (choice.code !== 'N7_CANDIDATE_TRIALS_EXHAUSTED') {
        return this.persistBlockedResult(input, hashContext, {
          blockerCode: choice.code,
          message: choice.message,
        });
      }
      return this.runN7CandidateTrialsExhausted(input, hashContext, payload.value, loaded.value, support.value, choice);
    }
    if (loaded.value.refinement
      && choice.value.candidate.topic_question_candidate_id
        !== loaded.value.refinement.previousContract.source_candidate_id) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: 'N7_REFINEMENT_CANDIDATE_MISMATCH',
        message: 'N9 question refinement must preserve the candidate selected by the previous N7 contract.',
      });
    }
    const admissionBlocker = n7CandidateAdmissionBlocker(choice.value.candidate, loaded.value.frame);
    if (admissionBlocker) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: admissionBlocker.code,
        message: admissionBlocker.message,
      });
    }

    const previous = loaded.value.refinement;
    const previousResolutions = (previous?.previousDecision.admission_review.resolved_review_triggers ?? []) as
      NonNullable<TopicSelectionV1bN9QuestionRefinementPayload['resolved_review_triggers']>;
    const changedFields = previous && payload.value.input_mode === 'refinement_from_n9'
      ? classifyTopicSelectionV1bRefinementDelta(
        topicSelectionV1bRefinementBaseline(previous.previousContract, previous.previousAnswerabilityPlan),
        payload.value.question_refinement,
      ).changed_fields
      : [];
    const invalidatedResolutions = previousResolutions.filter((resolution) =>
      resolution.resolved_by_fields.some((field) => changedFields.includes(field)));
    const inheritedReviewTriggers = uniqueStrings([
      ...(previous?.previousDecision.human_review_triggers ?? choice.value.candidate.human_review_triggers),
      ...invalidatedResolutions.map((resolution) => resolution.trigger),
    ]);
    const triggerResolutions = payload.value.input_mode === 'refinement_from_n9'
      ? payload.value.question_refinement.resolved_review_triggers ?? []
      : [];
    if (triggerResolutions.some((resolution) => !inheritedReviewTriggers.includes(resolution.trigger))) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: 'N7_REFINEMENT_REVIEW_TRIGGER_MISMATCH',
        message: 'A resolved review trigger must exactly identify an unresolved trigger of the previous contract decision.',
      });
    }
    const reviewTriggers = inheritedReviewTriggers.filter((trigger) =>
      !triggerResolutions.some((resolution) => resolution.trigger === trigger));
    const retainedResolutions = [
      ...previousResolutions.filter((resolution) => !invalidatedResolutions.includes(resolution)),
      ...triggerResolutions,
    ];

    const decisionId = this.idFactory('topic_question_selection_decision');
    const decisionRef = buildRef('topic_question_selection_decision', decisionId, loaded.value.candidateSet.title_card_id);
    const materialization = this.materializeN7TopicQuestion({
      acceptedRiskRefs: loaded.value.run.accepted_risk_refs,
      candidate: choice.value.candidate,
      candidateSet: loaded.value.candidateSet,
      decisionId,
      frame: loaded.value.frame,
      run: loaded.value.run,
      previous,
      refinement: payload.value.input_mode === 'refinement_from_n9'
        ? payload.value.question_refinement
        : null,
      workflowRunId: input.workflow_run_id,
    });
    const questionRef = buildRef(
      'topic_question',
      materialization.topic_question.topic_question_id,
      materialization.topic_question.title_card_id,
    );
    const contractRef = buildRef(
      'topic_question_contract',
      materialization.topic_question_contract.topic_question_contract_id,
      materialization.topic_question_contract.title_card_id,
      materialization.topic_question_contract.version,
    );
    const answerabilityPlanRef = buildRef(
      'topic_question_answerability_plan',
      materialization.answerability_plan.topic_question_answerability_plan_id,
      materialization.answerability_plan.title_card_id,
    );
    const questionHash = hashN7TopicQuestionAuthority(materialization.topic_question);
    const contractHash = hashN7ContractAuthority(materialization.topic_question_contract);
    const answerabilityPlanHash = hashN7AnswerabilityPlanAuthority(materialization.answerability_plan);
    const debateAdmission = await this.recordN7DebateAdmissionArtifact(input, payload.value, choice.value, support.value);
    const trialLedgerHash = canonicalHash({
      active_candidate_hash: choice.value.candidateHash,
      candidate_set_hash: payload.value.topic_question_candidate_set_hash,
      decision_id: decisionId,
      failed_candidate_ids: choice.value.failedCandidateIds,
      input_mode: payload.value.input_mode,
      n6_handoff_hash: payload.value.n6_handoff_hash,
      n8_debate_admission_hash: debateAdmission.hash,
      n9_handoff_hash: payload.value.input_mode === 'refinement_from_n9' ? payload.value.n9_handoff_hash : null,
      priority_order: choice.value.priorityOrder,
      topic_question_contract_hash: contractHash,
    });
    const warnings = this.n7Warnings(
      choice.value.candidate,
      support.value,
      materialization.topic_question_contract,
      reviewTriggers,
      loaded.value.refinement,
    );
    const gateStatus: TopicSelectionV1bWorkflowHarnessGateStatus = warnings.length > 0
      ? 'admitted_with_warnings'
      : 'admitted';
    const gateResultHash = this.outcomeGateResultHash(input, hashContext, {
      authorityHash: contractHash,
      blockerCodes: [],
      gateStatus,
      routeDecision: 'invoke_next',
      warningCodes: warnings.map((warning) => warning.code),
    });
    const candidateSetRef = buildRef(
      'topic_question_candidate_set',
      loaded.value.candidateSet.topic_question_candidate_set_id,
      loaded.value.candidateSet.title_card_id,
    );
    const handoffPayload: TopicSelectionV1bWorkflowHarnessHandoffPayload = {
      topic_question_ref: questionRef,
      topic_question_hash: questionHash,
      topic_question_contract_ref: contractRef,
      topic_question_contract_hash: contractHash,
      answerability_plan_ref: answerabilityPlanRef,
      answerability_plan_hash: answerabilityPlanHash,
      trial_ledger_ref: decisionRef,
      trial_ledger_hash: trialLedgerHash,
      topic_question_candidate_set_ref: candidateSetRef,
      topic_question_candidate_set_hash: payload.value.topic_question_candidate_set_hash,
      active_candidate_ref: buildRef(
        'topic_question_candidate',
        choice.value.candidate.topic_question_candidate_id,
        choice.value.candidate.title_card_id,
      ),
      active_candidate_hash: choice.value.candidateHash,
      selected_research_slice_ref: payload.value.selected_research_slice_ref,
      selected_research_slice_hash: payload.value.selected_research_slice_hash,
      n8_debate_admission_ref: debateAdmission.ref,
      n8_debate_admission_hash: debateAdmission.hash,
      candidate_grouping_ref: support.value.grouping?.artifact.normalized_output_ref ?? null,
      candidate_grouping_hash: support.value.grouping?.payloadHash ?? null,
    };
    const handoff = buildHandoff(input, {
      handoffKind: 'N7ToN8Handoff',
      payload: handoffPayload,
      requiredRefs: [
        candidateSetRef,
        buildRef('topic_question_candidate', choice.value.candidate.topic_question_candidate_id, choice.value.candidate.title_card_id),
        questionRef,
        contractRef,
        answerabilityPlanRef,
        decisionRef,
        debateAdmission.ref,
        payload.value.selected_research_slice_ref,
      ],
      residualRiskRefs: loaded.value.run.accepted_risk_refs,
      sourceAuthorityHash: contractHash,
      sourceAuthorityRef: contractRef,
      sourceGateResultHash: gateResultHash,
      upstreamLineageHash: canonicalHash({
        active_candidate_hash: choice.value.candidateHash,
        candidate_set_hash: payload.value.topic_question_candidate_set_hash,
        n6_handoff_hash: payload.value.n6_handoff_hash,
        n8_feedback_hash: payload.value.input_mode === 'feedback_from_n8' ? payload.value.n8_feedback_hash : null,
        n9_handoff_hash: payload.value.input_mode === 'refinement_from_n9' ? payload.value.n9_handoff_hash : null,
        selected_research_slice_hash: payload.value.selected_research_slice_hash,
      }),
      warningCodes: warnings.map((warning) => warning.code),
    });
    const handoffHash = canonicalHash(handoff);
    return this.persistAdmittedResult(input, hashContext, {
      acceptedRiskRefs: loaded.value.run.accepted_risk_refs,
      additionalAuthorityRefs: [
        decisionRef,
        questionRef,
        answerabilityPlanRef,
      ],
      authorityHash: contractHash,
      authorityRef: contractRef,
      blockers: [],
      failureClass: null,
      gateStatus,
      handoff,
      handoffHash,
      routeDecision: 'invoke_next',
      sourceRef: candidateSetRef,
      targetRef: contractRef,
      tracePhase: 'T-107 N7 topic question contract materialization runner',
      tracePayload: {
        active_candidate_hash: choice.value.candidateHash,
        active_candidate_id: choice.value.candidate.topic_question_candidate_id,
        debate_admission_hash: debateAdmission.hash,
        input_mode: payload.value.input_mode,
        refinement_id: payload.value.input_mode === 'refinement_from_n9'
          ? payload.value.question_refinement.refinement_id
          : null,
        priority_order: choice.value.priorityOrder,
        trial_ledger_hash: trialLedgerHash,
      },
      runtimeContextProjection: {
        build: ({ handoffRef }) => {
          if (!handoffRef) {
            throw new AppError(500, 'INTERNAL_ERROR', 'N7-to-N8 projection requires a persisted N7 handoff ref.');
          }
          return this.buildN7ToN8TopicQuestionContractContextProjection({
            request: input,
            frozenPayload: payload.value,
            handoffPayload: handoffPayload as TopicSelectionV1bN7ToN8HandoffPayload,
            handoffRef,
            handoffHash,
            support: support.value,
          });
        },
      },
      transitionKey: 'topic-selection.v1b.harness.n7-topic-question-contract',
      warnings,
    }, {
      writeAuthority: async (prepared) => {
        const now = this.now();
        const decision: TopicSelectionTopicQuestionSelectionDecisionRecord = {
          topic_question_selection_decision_id: decisionId,
          workspace_id: loaded.value.candidateSet.workspace_id ?? null,
          title_card_id: loaded.value.candidateSet.title_card_id,
          candidate_set_id: loaded.value.candidateSet.topic_question_candidate_set_id,
          form_topic_question_run_id: loaded.value.candidateSet.form_topic_question_run_id,
          research_slice_id: loaded.value.candidateSet.research_slice_id,
          research_slice_version: loaded.value.candidateSet.research_slice_version,
          input_snapshot_ref: buildRef('input_snapshot', prepared.inputSnapshot.input_snapshot_id, loaded.value.candidateSet.title_card_id),
          decision: 'admit',
          decided_by: input.created_by ?? 'system',
          selection_policy_version: input.policy_version,
          admitted_candidate_ids: [choice.value.candidate.topic_question_candidate_id],
          created_topic_question_ids: [materialization.topic_question.topic_question_id],
          merged_candidate_groups: support.value.grouping?.payload.duplicate_or_overlap_groups ?? [],
          hard_gate_results: n7HardGateResults(loaded.value.candidates),
          admission_review: {
            answerability: 'passed',
            boundary_fit: 'passed',
            evidence_trace_strength: 'passed',
            claim_fit: 'passed',
            debate_admission_hash: debateAdmission.hash,
            input_mode: payload.value.input_mode,
            previous_feedback_hash: payload.value.input_mode === 'feedback_from_n8' ? payload.value.n8_feedback_hash : null,
            previous_value_disposition_hash: payload.value.input_mode === 'refinement_from_n9'
              ? payload.value.value_disposition_hash
              : null,
            route_note: choice.value.routeNote,
            ...(retainedResolutions.length > 0 ? { resolved_review_triggers: retainedResolutions } : {}),
            ...(payload.value.input_mode === 'refinement_from_n9'
              ? { applied_refinement_hash: canonicalHash(payload.value.question_refinement) } : {}),
          },
          candidate_relationships: support.value.grouping?.payload.candidate_relationships ?? {},
          priority_order: choice.value.priorityOrder,
          rejected_candidate_reasons: n7RejectedCandidateReasons(loaded.value.candidates, [choice.value.candidate], choice.value.failedCandidateIds),
          blocking_contexts: loaded.value.feedback ? [{
            feedback_class: loaded.value.feedback.feedback_class,
            failure_reason_code: loaded.value.feedback.failure_reason_code,
            failed_candidate_ref: loaded.value.feedback.failed_candidate_ref,
          }] : loaded.value.refinement ? [{
            refinement_id: payload.value.input_mode === 'refinement_from_n9'
              ? payload.value.question_refinement.refinement_id
              : null,
            value_disposition_ref: payload.value.input_mode === 'refinement_from_n9'
              ? payload.value.value_disposition_ref
              : null,
          }] : [],
          decision_rationale: loaded.value.refinement && payload.value.input_mode === 'refinement_from_n9'
            ? `N7 applied researcher-approved refinement ${payload.value.question_refinement.refinement_id}: ${payload.value.question_refinement.rationale}`
            : `N7 selected ${choice.value.candidate.candidate_key} for deterministic contract materialization.`,
          requires_human_review: reviewTriggers.length > 0,
          human_review_triggers: reviewTriggers,
          accepted_risk_refs: loaded.value.run.accepted_risk_refs,
          confidence: choice.value.candidate.confidence ?? null,
          input_snapshot_id: prepared.inputSnapshot.input_snapshot_id,
          workflow_run_id: input.workflow_run_id,
          gate_result_id: prepared.gate.readiness_gate_result_id,
          transition_attempt_id: null,
          artifact_refs: uniqueRefs([
            ...loaded.value.run.artifact_refs,
            prepared.handoffRef,
            debateAdmission.ref,
            support.value.grouping?.artifact.normalized_output_ref,
            support.value.debateAdmission?.artifact.normalized_output_ref,
          ]),
          created_at: now,
        };
        await this.runnerDependencies.researchCheckpointService!.materializeQuestionContractCheckpoint({
          contract: materialization.topic_question_contract,
          question: materialization.topic_question,
          candidate: choice.value.candidate,
          human_review_triggers: reviewTriggers,
          question_frame: loaded.value.frame,
          answerability_plan: materialization.answerability_plan,
          evidence_refs: materialization.evidence_refs,
          boundary_refs: materialization.boundary_refs,
          assumption_refs: materialization.assumption_refs,
          falsification_conditions: materialization.falsification_conditions,
          upstream_refs: uniqueRefs([
            loaded.value.run.research_slice_ref,
            loaded.value.run.validated_need_ref,
            loaded.value.run.evidence_map_ref,
            loaded.value.run.search_run_ref,
            loaded.value.run.search_plan_ref,
            loaded.value.run.literature_snapshot_ref,
          ]),
          workflow_policy_version: input.policy_version,
        });
        await this.runnerDependencies.topicQuestionRepository!.createSelectionDecisionWithMaterializations({
          decision,
          candidate_set_patch: {
            status: 'selected',
            updated_at: now,
          },
          candidate_status_patches: [
            ...choice.value.failedCandidateIds.map((candidateId) => ({
              candidate_id: candidateId,
              status: 'rejected' as const,
            })),
            {
              candidate_id: choice.value.candidate.topic_question_candidate_id,
              status: 'admitted' as const,
            },
          ],
          materializations: [materialization],
          ...(loaded.value.refinement ? {
            superseded_materialization: {
              topic_question_id: loaded.value.refinement.previousQuestion.topic_question_id,
              topic_question_contract_id: loaded.value.refinement.previousContract.topic_question_contract_id,
              research_record_id: loaded.value.refinement.previousQuestion.research_record_id,
              superseded_by_research_record_id: materialization.topic_question.research_record_id,
              updated_at: now,
            },
          } : {}),
        });
      },
    });
  }

  private async runN7ReviewedRefinementReuse(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    hashContext: HashContext,
    payload: TopicSelectionV1bN7HarnessReviewedRefinementFrozenInputPayload,
    loaded: N7LoadedContext,
    support: N7SupportContext,
  ): Promise<TopicSelectionV1bWorkflowHarnessRunResult> {
    const reviewed = loaded.reviewedRefinement;
    const deltaAdmission = support.deltaAdmission;
    if (!reviewed) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: 'N7_REVIEWED_REFINEMENT_CONTEXT_MISSING',
        message: 'N7 reviewed refinement requires resolved current authority.',
      });
    }
    const candidate = loaded.candidates.find((item) =>
      item.topic_question_candidate_id === reviewed.currentContract.source_candidate_id);
    if (!candidate) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: 'N7_REVIEWED_REFINEMENT_CANDIDATE_MISMATCH',
        message: 'The current reviewed contract source candidate is absent from the frozen N6 set.',
      });
    }
    const candidateRef = buildRef(
      'topic_question_candidate',
      candidate.topic_question_candidate_id,
      candidate.title_card_id,
    );
    const currentHandoffPayload = reviewed.currentHandoff.payload as TopicSelectionV1bN7ToN8HandoffPayload;
    const candidateHash = currentHandoffPayload.active_candidate_hash;
    const refinementHash = canonicalHash(payload.question_refinement);
    if (canonicalHash(payload.evidence_ceiling_refs) !== payload.evidence_ceiling_hash
      || payload.evidence_ceiling_refs.some((ref) =>
        !input.frozen_input.source_refs.some((sourceRef) => refsEqual(sourceRef, ref)))) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: 'N7_REFINEMENT_DELTA_EVIDENCE_CEILING_MISMATCH',
        message: 'N7 reviewed refinement evidence ceiling must be hash-bound and contained in frozen source_refs.',
      });
    }
    const delta = classifyTopicSelectionV1bRefinementDelta(
      topicSelectionV1bRefinementBaseline(reviewed.previousContract, reviewed.previousAnswerabilityPlan),
      payload.question_refinement,
    );
    if (delta.kind === 'substantive' && !deltaAdmission) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: 'N7_REFINEMENT_DELTA_DEBATE_ADMISSION_REQUIRED',
        message: 'A substantive N7 reviewed refinement requires one runtime-verified delta-Debate admission.',
      });
    }
    if (delta.kind === 'canonical_no_op' && deltaAdmission) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: 'N7_REFINEMENT_DELTA_DEBATE_ADMISSION_NOT_APPLICABLE',
        message: 'A canonicalization-neutral refinement reuses current authority without a Debate admission.',
      });
    }
    const admission = deltaAdmission?.payload ?? null;
    if (delta.kind === 'substantive' && !admission) {
      throw new AppError(500, 'INTERNAL_ERROR', 'Substantive refinement admission narrowing failed.');
    }
    const bindingChecks = {
      workflow_run: admission?.workflow_run_id === input.workflow_run_id,
      policy: admission?.policy_version === input.policy_version,
      source_kind: admission?.source_kind === 'question_checkpoint_loopback',
      source_decision: Boolean(admission)
        && refsEqual(admission!.source_decision_ref, payload.source_checkpoint_decision_ref),
      checkpoint: Boolean(admission?.checkpoint_ref)
        && refsEqual(admission!.checkpoint_ref!, payload.source_checkpoint_ref),
      previous_contract_ref: refsEqual(
        admission?.previous_topic_question_contract_ref ?? payload.previous_topic_question_contract_ref,
        payload.previous_topic_question_contract_ref,
      ),
      previous_contract_hash:
        admission?.previous_topic_question_contract_hash === payload.previous_topic_question_contract_hash,
      current_contract_ref: refsEqual(
        admission?.current_topic_question_contract_ref ?? payload.current_topic_question_contract_ref,
        payload.current_topic_question_contract_ref,
      ),
      current_contract_hash:
        admission?.current_topic_question_contract_hash === payload.current_topic_question_contract_hash,
      proposed_contract_hash:
        admission?.proposed_contract_semantic_hash === payload.current_topic_question_contract_hash,
      refinement_id: admission?.refinement_id === payload.question_refinement.refinement_id,
      refinement_hash: admission?.refinement_hash === refinementHash,
      delta_hash: admission?.delta_hash === delta.delta_hash,
      changed_fields: this.sameStrings(admission?.changed_fields ?? [], delta.changed_fields),
      selected_candidate_ref: Boolean(admission)
        && refsEqual(admission!.selected_candidate_ref, candidateRef),
      selected_candidate_hash: admission?.selected_candidate_hash === candidateHash,
      selected_slice_ref: Boolean(admission)
        && refsEqual(admission!.selected_research_slice_ref, payload.selected_research_slice_ref),
      selected_slice_hash: admission?.selected_research_slice_hash === payload.selected_research_slice_hash,
      evidence_ceiling_hash: admission?.evidence_ceiling_hash === payload.evidence_ceiling_hash,
    };
    const failedBindings = Object.entries(bindingChecks)
      .filter(([, matches]) => !matches)
      .map(([key]) => key);
    const bindingMatches = failedBindings.length === 0;
    if (delta.kind === 'substantive' && (!bindingMatches || admission?.verdict !== 'admit_unchanged')) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: 'N7_REFINEMENT_DELTA_DEBATE_BINDING_MISMATCH',
        message: admission?.verdict === 'block_with_findings'
          ? 'The exact refinement delta is blocked by its one-pass Debate; a new Human refinement hash is required.'
          : `The refinement delta-Debate admission does not bind the exact frozen N7 recovery context (${failedBindings.join(', ')}).`,
      });
    }
    const currentDecision = await this.runnerDependencies.topicQuestionRepository!.findSelectionDecisionById(
      reviewed.currentContract.selection_decision_id,
    );
    if (!currentDecision
      || currentDecision.title_card_id !== reviewed.currentContract.title_card_id
      || !currentDecision.created_topic_question_ids.includes(reviewed.currentQuestion.topic_question_id)
      || (currentDecision.admission_review.applied_refinement_hash
        ? currentDecision.admission_review.applied_refinement_hash !== canonicalHash(payload.question_refinement)
        : (payload.question_refinement.resolved_review_triggers?.length ?? 0) > 0)) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: 'N7_REVIEWED_REFINEMENT_REVIEW_TRIGGERS_MISMATCH',
        message: 'Reviewed refinement must preserve the exact Human trigger resolutions of the current selection decision.',
      });
    }
    if (!this.n7CurrentContractMatchesRefinement(
      reviewed, candidate, payload.question_refinement, Boolean(currentDecision.admission_review.applied_refinement_hash),
    )) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: 'N7_REVIEWED_REFINEMENT_MATERIALIZATION_DRIFT',
        message: 'The current contract is not the deterministic materialization of the exact Human refinement.',
      });
    }
    if (!refsEqual(currentHandoffPayload.active_candidate_ref, candidateRef)
      || currentHandoffPayload.active_candidate_hash !== candidateHash
      || !refsEqual(currentHandoffPayload.selected_research_slice_ref, payload.selected_research_slice_ref)
      || currentHandoffPayload.selected_research_slice_hash !== payload.selected_research_slice_hash) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: 'N7_REVIEWED_REFINEMENT_HANDOFF_MISMATCH',
        message: 'The current N7 handoff does not preserve the frozen candidate and ResearchSlice.',
      });
    }

    const contractRef = payload.current_topic_question_contract_ref;
    const questionRef = currentHandoffPayload.topic_question_ref;
    const answerabilityPlanRef = currentHandoffPayload.answerability_plan_ref;
    const reviewWarnings = deltaAdmission
      ? [warning(
        'refinement_delta_debate_admitted',
        'N7 reused the exact current contract after one bounded support-only refinement delta Debate.',
        [deltaAdmission.artifact.normalized_output_ref!, payload.source_checkpoint_decision_ref],
      )]
      : [warning(
        'refinement_canonical_no_op_reused',
        'N7 reused the exact current contract because the recovered Human refinement is canonicalization-neutral.',
        [payload.source_checkpoint_decision_ref],
      )];
    const warnings = [
      ...reviewWarnings,
      ...this.n7Warnings(candidate, support, reviewed.currentContract, currentDecision.human_review_triggers),
    ];
    const gateResultHash = this.outcomeGateResultHash(input, hashContext, {
      authorityHash: payload.current_topic_question_contract_hash,
      blockerCodes: [],
      gateStatus: 'admitted_with_warnings',
      routeDecision: 'invoke_next',
      warningCodes: warnings.map((item) => item.code),
    });
    const handoff = buildHandoff(input, {
      handoffKind: 'N7ToN8Handoff',
      payload: currentHandoffPayload,
      requiredRefs: uniqueRefs([
        ...reviewed.currentHandoff.required_refs,
        deltaAdmission?.artifact.normalized_output_ref,
        payload.source_checkpoint_ref,
        payload.source_checkpoint_decision_ref,
      ]),
      residualRiskRefs: loaded.run.accepted_risk_refs,
      sourceAuthorityHash: payload.current_topic_question_contract_hash,
      sourceAuthorityRef: contractRef,
      sourceGateResultHash: gateResultHash,
      upstreamLineageHash: canonicalHash({
        current_n7_handoff_hash: payload.current_n7_handoff_hash,
        delta_debate_admission_hash: deltaAdmission?.payloadHash ?? null,
        n6_handoff_hash: payload.n6_handoff_hash,
        n9_handoff_hash: payload.n9_handoff_hash,
        source_checkpoint_decision_ref: payload.source_checkpoint_decision_ref,
      }),
      warningCodes: warnings.map((item) => item.code),
    });
    const handoffHash = canonicalHash(handoff);
    const contractId = reviewed.currentContract.topic_question_contract_id;
    const [evidenceRefs, boundaryRefs, assumptionRefs, falsificationConditions] = await Promise.all([
      this.runnerDependencies.topicQuestionRepository!.listEvidenceRefsByContractId(contractId),
      this.runnerDependencies.topicQuestionRepository!.listBoundaryRefsByContractId(contractId),
      this.runnerDependencies.topicQuestionRepository!.listAssumptionRefsByContractId(contractId),
      this.runnerDependencies.topicQuestionRepository!.listFalsificationConditionsByContractId(contractId),
    ]);
    return this.persistAdmittedResult(input, hashContext, {
      acceptedRiskRefs: loaded.run.accepted_risk_refs,
      additionalAuthorityRefs: [questionRef, answerabilityPlanRef, currentHandoffPayload.trial_ledger_ref],
      authorityHash: payload.current_topic_question_contract_hash,
      authorityRef: contractRef,
      blockers: [],
      failureClass: null,
      gateStatus: 'admitted_with_warnings',
      handoff,
      handoffHash,
      routeDecision: 'invoke_next',
      sourceRef: payload.topic_question_candidate_set_ref,
      targetRef: contractRef,
      tracePhase: 'T-148 N7 reviewed refinement current-contract reuse',
      tracePayload: {
        current_contract_reused: true,
        delta_debate_admission_hash: deltaAdmission?.payloadHash ?? null,
        delta_hash: delta.delta_hash,
        refinement_id: payload.question_refinement.refinement_id,
      },
      runtimeContextProjection: {
        build: ({ handoffRef }) => {
          if (!handoffRef) {
            throw new AppError(500, 'INTERNAL_ERROR', 'N7 reviewed refinement projection requires its persisted handoff.');
          }
          return this.buildN7ToN8TopicQuestionContractContextProjection({
            request: input,
            frozenPayload: payload,
            handoffPayload: currentHandoffPayload,
            handoffRef,
            handoffHash,
            support,
          });
        },
      },
      transitionKey: 'topic-selection.v1b.harness.n7-reviewed-refinement-reuse',
      warnings,
    }, {
      writeAuthority: async () => {
        await this.runnerDependencies.researchCheckpointService!.materializeQuestionContractCheckpoint({
          contract: reviewed.currentContract,
          question: reviewed.currentQuestion,
          candidate,
          human_review_triggers: currentDecision.human_review_triggers,
          question_frame: loaded.frame,
          answerability_plan: reviewed.currentAnswerabilityPlan,
          evidence_refs: evidenceRefs,
          boundary_refs: boundaryRefs,
          assumption_refs: assumptionRefs,
          falsification_conditions: falsificationConditions,
          upstream_refs: uniqueRefs([
            loaded.run.research_slice_ref,
            loaded.run.validated_need_ref,
            loaded.run.evidence_map_ref,
            loaded.run.search_run_ref,
            loaded.run.search_plan_ref,
            loaded.run.literature_snapshot_ref,
            deltaAdmission?.artifact.normalized_output_ref,
            payload.source_checkpoint_ref,
            payload.source_checkpoint_decision_ref,
          ]),
          workflow_policy_version: input.policy_version,
        });
      },
    });
  }

  private n7CurrentContractMatchesRefinement(
    reviewed: NonNullable<N7LoadedContext['reviewedRefinement']>,
    candidate: TopicSelectionTopicQuestionCandidateRecord,
    refinement: TopicSelectionV1bN9QuestionRefinementPayload,
    preservesPreviousFields: boolean,
  ): boolean {
    const updates = refinement.updates;
    // Legacy materializations used candidate defaults; their reviewed reuse must keep those semantics.
    const baselineContract = preservesPreviousFields ? reviewed.previousContract : candidate;
    const baselinePlan = preservesPreviousFields ? reviewed.previousAnswerabilityPlan : candidate.answerability_plan_payload;
    const contract = reviewed.currentContract;
    const question = reviewed.currentQuestion;
    const plan = reviewed.currentAnswerabilityPlan;
    return contract.source_candidate_id === candidate.topic_question_candidate_id
      && contract.source_research_slice_id === candidate.research_slice_id
      && contract.source_research_slice_version === candidate.research_slice_version
      && contract.main_question === (updates.main_question ?? baselineContract.main_question)
      && question.main_question === contract.main_question
      && contract.contribution_hypothesis === (updates.contribution_hypothesis ?? baselineContract.contribution_hypothesis)
      && question.contribution_hypothesis === contract.contribution_hypothesis
      && contract.expected_claim === (updates.expected_claim ?? baselineContract.expected_claim)
      && contract.fallback_claim === (updates.fallback_claim ?? baselineContract.fallback_claim)
      && contract.evaluation_route === (updates.evaluation_setting ?? baselinePlan.evaluation_setting)
      && this.sameStrings(plan.metrics, updates.metrics ?? baselinePlan.metrics)
      && this.sameStrings(plan.baselines, updates.baselines ?? baselinePlan.baselines)
      && this.sameStrings(
        plan.ablations_or_comparisons,
        updates.ablations_or_comparisons ?? baselinePlan.ablations_or_comparisons,
      )
      && plan.evaluation_setting === contract.evaluation_route
      && this.sameStrings(plan.dependency_risks, updates.dependency_risks ?? baselinePlan.dependency_risks)
      && this.sameStrings(plan.open_dependencies, updates.open_dependencies ?? baselinePlan.open_dependencies)
      && this.sameStrings(plan.known_gaps, updates.known_gaps ?? baselinePlan.known_gaps)
      && this.sameStrings(contract.risk_notes, updates.risk_notes ?? baselineContract.risk_notes);
  }

  private sameStrings(left: readonly string[], right: readonly string[]): boolean {
    return left.length === right.length && left.every((value, index) => value === right[index]);
  }

  private async persistAdmittedResult(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    hashContext: HashContext,
    outcome: RunnerPersistInput,
    options: {
      writeAuthority: (prepared: PreparedAdmittedControlPlane) => Promise<void>;
    },
  ): Promise<TopicSelectionV1bWorkflowHarnessRunResult> {
    const commitKey = this.cliNodeCommitKey(input);
    if (commitKey) {
      const owner = crypto.randomUUID();
      const claim = { node_replay_key: hashContext.nodeReplayKey, owner };
      try {
        const recorded = await this.controlPlane.recordArtifactRef({
          stable_key: commitKey, workflow_run_id: input.workflow_run_id,
          workspace_id: input.workspace_id ?? null, title_card_id: input.title_card_id ?? null,
          artifact_kind: 'diagnostic', storage_kind: 'inline', created_by: 'system',
          payload: claim, checksum: canonicalHash(claim),
        });
        if (recorded.payload?.owner !== owner) throw new Error('CLI node commit belongs to another caller.');
      } catch (error) {
        const winner = await this.controlPlane.getArtifactRefByStableKey(commitKey);
        if (!winner) throw error;
        if (winner.artifact_kind !== 'diagnostic' || winner.checksum !== canonicalHash(winner.payload)
          || winner.payload?.node_replay_key !== hashContext.nodeReplayKey) {
          throw new AppError(409, 'VERSION_CONFLICT', 'CLI node commit input or persisted claim differs.');
        }
        const replay = await this.findReplay(input, hashContext.nodeReplayKey);
        if (replay.exact) return this.invokeNode(input);
        // An interrupted writer may already have persisted authority; never repeat that write blindly.
        throw new AppError(409, 'GATE_CONSTRAINT_FAILED',
          'CLI node commit is in progress or interrupted. Retry after completion; if interrupted, inspect persisted authority before recovery.');
      }
    }
    let prepared = await this.prepareAdmittedControlPlane(input, hashContext, outcome);
    await options.writeAuthority(prepared);
    prepared = await this.recordRuntimeContextProjection(input, outcome, prepared);
    return this.finalizeAdmittedResult(input, hashContext, outcome, prepared);
  }

  private cliNodeCommitKey(input: TopicSelectionV1bWorkflowHarnessRunRequest): string | null {
    if (input.execution_spec?.execution_mode !== 'codex_cli'
      && !input.semantic_artifacts?.some(artifact => artifact.execution_mode === 'codex_cli')) return null;
    return `cli-node-commit:${canonicalHash([input.workspace_id ?? null, input.title_card_id ?? null,
      input.workflow_run_id, input.node_id, input.node_attempt_id])}`;
  }

  private async prepareAdmittedControlPlane(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    hashContext: HashContext,
    outcome: RunnerPersistInput,
  ): Promise<PreparedAdmittedControlPlane> {
    const createdBy = input.created_by ?? 'system';
    const inputSnapshot = await this.controlPlane.compileInputSnapshot({
      workspace_id: input.workspace_id ?? null,
      title_card_id: input.title_card_id ?? outcome.targetRef.title_card_id ?? null,
      target_ref: outcome.targetRef,
      source_refs: input.frozen_input.source_refs,
      payload: {
        ...(outcome.valueAdmission ? { value_admission: outcome.valueAdmission, value_source_request: outcome.valueSourceRequest } : {}),
        ...(NATIVE_HISTORY_NODE_IDS.has(input.node_id) ? { request_identity_hash: canonicalHash(JSON.parse(JSON.stringify(input))) } : {}),
        authority_hash: outcome.authorityHash,
        blocker_codes: outcome.blockers.map((blocker) => blocker.code),
        execution_spec_hash: hashContext.executionSpecHash,
        frozen_input_hash: hashContext.frozenInputHash,
        gate_status: outcome.gateStatus,
        handoff_hash: outcome.handoffHash,
        input_contract: input.frozen_input.input_contract,
        ...(outcome.loopbackTargetCode ? { loopback_target_code: outcome.loopbackTargetCode } : {}),
        node_id: input.node_id,
        node_replay_key: hashContext.nodeReplayKey,
        policy_version: input.policy_version,
        profile_id: input.profile_id ?? null,
        route_decision: outcome.routeDecision,
        route_target_node_id: outcome.routeTargetNodeId ?? routeTargetNode(input.node_id, outcome.routeDecision),
        run_mode: input.run_mode ?? null,
        runtime_admission_hash: hashContext.runtimeAdmissionHash,
        semantic_artifact_count: input.semantic_artifacts?.length ?? 0,
        semantic_artifact_hash: hashContext.semanticArtifactHash,
        snapshot_kind: input.frozen_input.snapshot_kind,
        warning_codes: outcome.warnings.map((warning) => warning.code),
      },
      policy_version: input.policy_version,
      created_by: createdBy,
    });
    const handoffArtifact = outcome.handoff
      ? await this.controlPlane.recordArtifactRef({
        workspace_id: input.workspace_id ?? null,
        title_card_id: input.title_card_id ?? outcome.targetRef.title_card_id ?? null,
        artifact_kind: 'structured_output',
        storage_kind: 'inline',
        workflow_run_id: input.workflow_run_id,
        input_snapshot_id: inputSnapshot.input_snapshot_id,
        payload: outcome.handoff as unknown as Record<string, unknown>,
        created_by: createdBy,
      })
      : null;
    const handoffRef = handoffArtifact
      ? buildRef('artifact_ref', handoffArtifact.artifact_ref_id, handoffArtifact.title_card_id ?? input.title_card_id ?? null)
      : null;
    const gate = await this.controlPlane.runDeterministicGate({
      workspace_id: input.workspace_id ?? null,
      title_card_id: input.title_card_id ?? outcome.targetRef.title_card_id ?? null,
      gate_key: `${input.node_id}.phase4a-harness-gate`,
      target_ref: outcome.targetRef,
      input_snapshot_id: inputSnapshot.input_snapshot_id,
      workflow_run_id: input.workflow_run_id,
      policy_version_id: input.policy_version,
      verdict: outcome.blockers.length === 0 && outcome.warnings.length > 0 ? 'pass_with_risk' : undefined,
      blockers: outcome.blockers,
      warnings: outcome.warnings,
      required_actions: outcome.requiredActions ?? outcome.blockers.map((blocker) => blocker.code),
      accepted_risk_refs: outcome.acceptedRiskRefs ?? [],
      created_by: createdBy,
    });
    const gateResultRef = buildRef(
      'readiness_gate_result',
      gate.readiness_gate_result_id,
      gate.title_card_id ?? input.title_card_id ?? null,
    );
    return {
      createdBy,
      gate,
      gateResultRef,
      handoffArtifact,
      handoffRef,
      inputSnapshot,
      runtimeContextProjectionArtifact: null,
      runtimeContextProjectionHash: null,
      runtimeContextProjectionRef: null,
    };
  }

  private async recordRuntimeContextProjection(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    outcome: RunnerPersistInput,
    prepared: PreparedAdmittedControlPlane,
  ): Promise<PreparedAdmittedControlPlane> {
    const runtimeContextProjection = outcome.runtimeContextProjection?.build({
      handoffRef: prepared.handoffRef,
      inputSnapshotId: prepared.inputSnapshot.input_snapshot_id,
    }) ?? null;
    if (!runtimeContextProjection) {
      return prepared;
    }
    const runtimeContextProjectionHash = canonicalHash(runtimeContextProjection);
    const runtimeContextProjectionArtifact = await this.controlPlane.recordArtifactRef({
      workspace_id: input.workspace_id ?? null,
      title_card_id: input.title_card_id ?? outcome.targetRef.title_card_id ?? null,
      artifact_kind: 'diagnostic',
      storage_kind: 'inline',
      workflow_run_id: input.workflow_run_id,
      input_snapshot_id: prepared.inputSnapshot.input_snapshot_id,
      payload: runtimeContextProjection as unknown as Record<string, unknown>,
      checksum: runtimeContextProjectionHash,
      created_by: prepared.createdBy,
    });
    return {
      ...prepared,
      runtimeContextProjectionArtifact,
      runtimeContextProjectionHash,
      runtimeContextProjectionRef: buildRef(
        'artifact_ref',
        runtimeContextProjectionArtifact.artifact_ref_id,
        runtimeContextProjectionArtifact.title_card_id ?? input.title_card_id ?? null,
      ),
    };
  }

  private async finalizeAdmittedResult(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    hashContext: HashContext,
    outcome: RunnerPersistInput,
    prepared: PreparedAdmittedControlPlane,
  ): Promise<TopicSelectionV1bWorkflowHarnessRunResult> {
    const createdBy = prepared.createdBy;
    const createdAuthorityRefs = uniqueRefs([outcome.authorityRef, ...(outcome.additionalAuthorityRefs ?? [])]);
    const transition = await this.controlPlane.attemptTransition({
      workspace_id: input.workspace_id ?? null,
      title_card_id: input.title_card_id ?? outcome.targetRef.title_card_id ?? null,
      transition_key: outcome.transitionKey,
      source_ref: outcome.sourceRef,
      target_ref: outcome.targetRef,
      gate_result_id: prepared.gate.readiness_gate_result_id,
      workflow_run_id: input.workflow_run_id,
      input_snapshot_id: prepared.inputSnapshot.input_snapshot_id,
      policy_version_id: input.policy_version,
      actor: input.actor ?? { actor_type: createdBy },
      accepted_risk_refs: outcome.acceptedRiskRefs ?? [],
      created_authority_refs: createdAuthorityRefs,
      allow_audit_authority_refs_on_blocked: outcome.gateStatus === 'blocked',
    });
    const transitionRef = buildRef(
      'chain_transition_attempt',
      transition.chain_transition_attempt_id,
      transition.title_card_id ?? input.title_card_id ?? null,
    );
    const traceSnapshot = await this.controlPlane.buildTraceSnapshot({
      workspace_id: input.workspace_id ?? null,
      title_card_id: input.title_card_id ?? outcome.targetRef.title_card_id ?? null,
      target_ref: outcome.targetRef,
      object_refs: uniqueRefs([
        outcome.targetRef,
        outcome.sourceRef,
        outcome.authorityRef,
        ...(outcome.additionalAuthorityRefs ?? []),
        ...input.frozen_input.source_refs,
      ]),
      artifact_refs: uniqueRefs([prepared.handoffRef, prepared.runtimeContextProjectionRef]),
      transition_attempt_refs: [transitionRef],
      payload: {
        ...outcome.tracePayload,
        blocker_codes: outcome.blockers.map((blocker) => blocker.code),
        gate_status: outcome.gateStatus,
        runtime_context_projection_hash: prepared.runtimeContextProjectionHash,
        runtime_context_projection_ref: prepared.runtimeContextProjectionRef,
        ...((outcome.loopbackTargetCode ?? outcome.tracePayload?.loopback_target_code)
          ? { loopback_target_code: outcome.loopbackTargetCode ?? outcome.tracePayload?.loopback_target_code }
          : {}),
        node_id: input.node_id,
        node_replay_key: hashContext.nodeReplayKey,
        phase: outcome.tracePhase,
        route_decision: outcome.routeDecision,
        route_target_node_id: outcome.routeTargetNodeId ?? routeTargetNode(input.node_id, outcome.routeDecision),
        warning_codes: outcome.warnings.map((warning) => warning.code),
      },
      created_by: createdBy,
    });
    const traceSnapshotRef = buildRef(
      'trace_snapshot',
      traceSnapshot.trace_snapshot_id,
      traceSnapshot.title_card_id ?? input.title_card_id ?? null,
    );
    const replayIdentity: TopicSelectionV1bWorkflowHarnessReplayIdentity = {
      workflow_run_id: input.workflow_run_id,
      node_attempt_id: input.node_attempt_id,
      attempt_family_key: hashContext.attemptFamilyKey,
      node_replay_key: hashContext.nodeReplayKey,
    };
    const hashes = this.resultHashesForOutcome(input, hashContext, {
      authorityHash: outcome.authorityHash,
      blockerCodes: outcome.blockers.map((blocker) => blocker.code),
      gateStatus: outcome.gateStatus,
      handoffHash: outcome.handoffHash,
      loopbackTargetCode: outcome.loopbackTargetCode ?? null,
      routeDecision: outcome.routeDecision,
      routeReasonCode: outcome.errorCode ?? outcome.blockers[0]?.code ?? null,
      routeTargetNodeId: outcome.routeTargetNodeId ?? null,
      warningCodes: outcome.warnings.map((warning) => warning.code),
    });
    const resultWithoutTraceArtifact: TopicSelectionV1bWorkflowHarnessRunResult = {
      schema_version: TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_RUN_RESULT_SCHEMA_VERSION,
      node_id: input.node_id,
      workflow_run_id: input.workflow_run_id,
      node_attempt_id: input.node_attempt_id,
      gate_status: outcome.gateStatus,
      failure_class: outcome.failureClass,
      route_decision: outcome.routeDecision,
      replay_identity: replayIdentity,
      hashes,
      blockers: outcome.blockers,
      warnings: outcome.warnings,
      authority_ref: outcome.authorityRef,
      handoff_ref: prepared.handoffRef,
      gate_result_ref: prepared.gateResultRef,
      transition_attempt_ref: transitionRef,
      trace_snapshot_ref: traceSnapshotRef,
      harness_trace_artifact_ref: null,
      replay_provenance: null,
      error_code: outcome.errorCode ?? null,
      error_message: outcome.errorMessage ?? null,
    };
    const tracePayload = {
      payload_schema: TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_TRACE_PAYLOAD_SCHEMA_VERSION,
      node_id: input.node_id,
      workflow_run_id: input.workflow_run_id,
      node_attempt_id: input.node_attempt_id,
      node_replay_key: hashContext.nodeReplayKey,
      input_hash: hashContext.frozenInputHash,
      request: input,
      result: resultWithoutTraceArtifact,
      created_at: this.now(),
    } satisfies TopicSelectionV1bWorkflowHarnessTracePayload;
    // CLI receipts hash the JSON value that survives persistence, including optional issue/request fields.
    const persistedTrace = this.cliNodeCommitKey(input)
      ? JSON.parse(JSON.stringify(tracePayload)) as Record<string, unknown>
      : tracePayload as unknown as Record<string, unknown>;
    const cliCommitKey = this.cliNodeCommitKey(input);
    const traceArtifact = await this.controlPlane.recordArtifactRef({
      stable_key: cliCommitKey ? `${cliCommitKey}:result` : undefined,
      workspace_id: input.workspace_id ?? null,
      title_card_id: input.title_card_id ?? outcome.targetRef.title_card_id ?? null,
      artifact_kind: 'trace',
      storage_kind: 'inline',
      workflow_run_id: input.workflow_run_id,
      input_snapshot_id: prepared.inputSnapshot.input_snapshot_id,
      payload: persistedTrace,
      created_by: createdBy,
    });
    const result: TopicSelectionV1bWorkflowHarnessRunResult = {
      ...resultWithoutTraceArtifact,
      harness_trace_artifact_ref: buildRef(
        'artifact_ref',
        traceArtifact.artifact_ref_id,
        traceArtifact.title_card_id ?? input.title_card_id ?? null,
      ),
    };
    return assertResult(result);
  }

  private resultHashesForOutcome(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    hashContext: HashContext,
    outcome: {
      authorityHash: string | null;
      blockerCodes: string[];
      gateStatus: TopicSelectionV1bWorkflowHarnessGateStatus;
      handoffHash: string | null;
      loopbackTargetCode: string | null;
      routeDecision: TopicSelectionV1bWorkflowHarnessRouteDecision;
      routeReasonCode: string | null;
      routeTargetNodeId: TopicSelectionV1bWorkflowHarnessNodeId | null;
      warningCodes: string[];
    },
  ): TopicSelectionV1bWorkflowHarnessHashes {
    const gateResultHash = this.outcomeGateResultHash(input, hashContext, {
      authorityHash: outcome.authorityHash,
      blockerCodes: outcome.blockerCodes,
      gateStatus: outcome.gateStatus,
      loopbackTargetCode: outcome.loopbackTargetCode,
      routeDecision: outcome.routeDecision,
      warningCodes: outcome.warningCodes,
    });
    const routeHash = canonicalHash({
      gate_result_hash: gateResultHash,
      handoff_hash: outcome.handoffHash,
      next_action: outcome.routeDecision,
      node_attempt_id: input.node_attempt_id,
      node_id: input.node_id,
      route_decision: outcome.routeDecision,
      loopback_target_code: outcome.loopbackTargetCode,
      route_policy_version: input.policy_version,
      route_reason_code: outcome.routeReasonCode,
      target_node_id: outcome.routeTargetNodeId ?? routeTargetNode(input.node_id, outcome.routeDecision),
    });
    return {
      frozen_input_hash: hashContext.frozenInputHash,
      execution_spec_hash: hashContext.executionSpecHash,
      semantic_artifact_hash: hashContext.semanticArtifactHash,
      runtime_admission_hash: hashContext.runtimeAdmissionHash,
      gate_result_hash: gateResultHash,
      authority_hash: outcome.authorityHash,
      handoff_hash: outcome.handoffHash,
      route_hash: routeHash,
    };
  }

  private outcomeGateResultHash(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    hashContext: HashContext,
    outcome: {
      authorityHash: string | null;
      blockerCodes: string[];
      gateStatus: TopicSelectionV1bWorkflowHarnessGateStatus;
      loopbackTargetCode?: string | null;
      routeDecision: TopicSelectionV1bWorkflowHarnessRouteDecision;
      warningCodes: string[];
    },
  ): string {
    return canonicalHash({
      authority_hash: outcome.authorityHash,
      authority_kind: this.getNodePolicy(input.node_id).authority_kind,
      blocker_codes: outcome.blockerCodes,
      frozen_input_hash: hashContext.frozenInputHash,
      gate_status: outcome.gateStatus,
      loopback_target_code: outcome.loopbackTargetCode ?? null,
      node_id: input.node_id,
      node_replay_key: hashContext.nodeReplayKey,
      output_schema_version: TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_RUN_RESULT_SCHEMA_VERSION,
      policy_version: input.policy_version,
      route_decision: outcome.routeDecision,
      runtime_admission_hash: hashContext.runtimeAdmissionHash,
      semantic_artifact_hash: hashContext.semanticArtifactHash,
      warning_codes: outcome.warningCodes,
    });
  }

  private async loadN7Context(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    payload: TopicSelectionV1bN7HarnessFrozenInputPayload,
  ): Promise<{ ok: true; value: N7LoadedContext } | { ok: false; code: string; message: string }> {
    const repository = this.runnerDependencies.topicQuestionRepository!;
    const n6Handoff = await this.resolveN7SourceHandoff(input, payload);
    if (!n6Handoff.ok) {
      return n6Handoff;
    }
    const candidateSet = await repository.findCandidateSetById(payload.topic_question_candidate_set_ref.ref_id);
    if (!candidateSet) {
      return {
        ok: false,
        code: 'N7_CANDIDATE_SET_NOT_FOUND',
        message: 'N7 frozen candidate-set ref does not resolve.',
      };
    }
    const [run, frame, candidates, feedback, refinement, reviewedRefinement] = await Promise.all([
      repository.findFormationRunById(candidateSet.form_topic_question_run_id),
      repository.findQuestionFrameById(candidateSet.question_frame_id),
      repository.listCandidatesByCandidateSetId(candidateSet.topic_question_candidate_set_id),
      payload.input_mode === 'feedback_from_n8' ? this.resolveN7FeedbackPayload(payload) : Promise.resolve(null),
      payload.input_mode === 'refinement_from_n9'
        ? this.resolveN7RefinementContext(input, payload)
        : Promise.resolve({ ok: true as const, value: null }),
      payload.input_mode === 'reviewed_refinement'
        ? this.resolveN7ReviewedRefinementContext(payload)
        : Promise.resolve({ ok: true as const, value: null }),
    ]);
    if (!run || !frame) {
      return {
        ok: false,
        code: 'N7_CANDIDATE_SET_CONTEXT_MISSING',
        message: 'N7 candidate set is missing its formation run or question frame.',
      };
    }
    if (!refinement.ok) {
      return refinement;
    }
    if (!reviewedRefinement.ok) {
      return reviewedRefinement;
    }
    if ((payload.input_mode === 'refinement_from_n9' || payload.input_mode === 'reviewed_refinement')
      && input.created_by !== 'human') {
      return {
        ok: false,
        code: 'N7_REFINEMENT_HUMAN_ACTOR_REQUIRED',
        message: 'N7 refinement mode only accepts a harness request attributed to a human actor.',
      };
    }
    if (payload.input_mode === 'initial_from_n6' && candidateSet.status !== 'ready_for_selection') {
      return {
        ok: false,
        code: 'N7_CANDIDATE_SET_NOT_READY',
        message: 'Initial N7 materialization requires a ready_for_selection candidate set.',
      };
    }
    if (payload.input_mode === 'feedback_from_n8' && candidateSet.status !== 'selected') {
      return {
        ok: false,
        code: 'N7_FEEDBACK_CANDIDATE_SET_NOT_SELECTED',
        message: 'N7 feedback mode requires the candidate set selected by a previous N7 trial.',
      };
    }
    if (payload.input_mode === 'refinement_from_n9' && candidateSet.status !== 'selected') {
      return {
        ok: false,
        code: 'N7_REFINEMENT_CANDIDATE_SET_NOT_SELECTED',
        message: 'N7 refinement mode requires the candidate set selected by the previous N7 contract.',
      };
    }
    if (payload.input_mode === 'reviewed_refinement' && candidateSet.status !== 'selected') {
      return {
        ok: false,
        code: 'N7_REVIEWED_REFINEMENT_CANDIDATE_SET_NOT_SELECTED',
        message: 'N7 reviewed refinement requires the candidate set selected by the current contract.',
      };
    }
    if (payload.input_mode === 'feedback_from_n8' && !feedback) {
      return {
        ok: false,
        code: 'N7_FEEDBACK_ARTIFACT_INVALID',
        message: 'N7 could not resolve the frozen N8 feedback payload.',
      };
    }
    return {
      ok: true,
      value: {
        candidateSet,
        candidates,
        feedback,
        frame,
        n6Handoff: n6Handoff.value,
        refinement: refinement.value,
        reviewedRefinement: reviewedRefinement.value,
        run,
      },
    };
  }

  private async resolveN7SourceHandoff(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    payload: TopicSelectionV1bN7HarnessFrozenInputPayload,
  ): Promise<{ ok: true; value: TopicSelectionV1bWorkflowHarnessHandoff } | { ok: false; code: string; message: string }> {
    for (const sourceRef of input.frozen_input.source_refs) {
      if (sourceRef.ref_type !== 'artifact_ref') {
        continue;
      }
      const artifact = await this.controlPlane.getArtifactRef(sourceRef.ref_id);
      const handoff = isN6ToN7HandoffArtifactPayload(artifact?.payload)
        ? artifact.payload as unknown as TopicSelectionV1bWorkflowHarnessHandoff
        : null;
      if (!handoff) {
        continue;
      }
      if (canonicalHash(handoff) !== payload.n6_handoff_hash) {
        return {
          ok: false,
          code: 'N7_N6_HANDOFF_HASH_MISMATCH',
          message: 'N7 n6_handoff_hash does not match the persisted N6-to-N7 handoff artifact.',
        };
      }
      return { ok: true, value: handoff };
    }
    return {
      ok: false,
      code: 'N7_N6_HANDOFF_NOT_FOUND',
      message: 'N7 frozen input source_refs must include the persisted N6-to-N7 handoff artifact.',
    };
  }

  private async resolveN7FeedbackPayload(
    payload: TopicSelectionV1bN7HarnessFeedbackFrozenInputPayload,
  ): Promise<TopicSelectionV1bN8ToN7FeedbackPayload | null> {
    const artifact = await this.controlPlane.getArtifactRef(payload.n8_feedback_ref.ref_id);
    if (!artifact || canonicalHash(artifact) !== payload.n8_feedback_hash || !isN8ToN7FeedbackPayload(artifact.payload)) {
      return null;
    }
    const feedback = artifact.payload as unknown as TopicSelectionV1bN8ToN7FeedbackPayload;
    if (canonicalHash(feedback) !== payload.n8_feedback_payload_hash) {
      return null;
    }
    return feedback;
  }

  private async resolveN7RefinementContext(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    payload: TopicSelectionV1bN7HarnessRefinementFrozenInputPayload,
  ): Promise<{
    ok: true;
    value: NonNullable<N7LoadedContext['refinement']>;
  } | { ok: false; code: string; message: string }> {
    const n9Handoff = await this.resolveSourceHandoff(
      input,
      'N9ToN7RefinementHandoff',
      payload.n9_handoff_hash,
      'N7_REFINEMENT',
    );
    if (!n9Handoff.ok) {
      return n9Handoff;
    }
    const handoffPayload = n9Handoff.value.payload as TopicSelectionV1bN9ToN7RefinementHandoffPayload;
    if (!refsEqual(handoffPayload.value_disposition_ref, payload.value_disposition_ref)
      || handoffPayload.value_disposition_hash !== payload.value_disposition_hash
      || !refsEqual(handoffPayload.topic_value_assessment_ref, payload.topic_value_assessment_ref)
      || handoffPayload.topic_value_assessment_hash !== payload.topic_value_assessment_hash
      || !refsEqual(
        handoffPayload.previous_topic_question_contract_ref,
        payload.previous_topic_question_contract_ref,
      )
      || handoffPayload.previous_topic_question_contract_hash !== payload.previous_topic_question_contract_hash) {
      return {
        ok: false,
        code: 'N7_REFINEMENT_N9_HANDOFF_PAYLOAD_MISMATCH',
        message: 'N7 refinement lineage does not match the persisted N9-to-N7 handoff payload.',
      };
    }
    const repository = this.runnerDependencies.topicQuestionRepository!;
    const [disposition, previousContract] = await Promise.all([
      this.runnerDependencies.valueAssessmentRepository!.findDispositionDecisionById(
        payload.value_disposition_ref.ref_id,
      ),
      repository.findTopicQuestionContractById(payload.previous_topic_question_contract_ref.ref_id),
    ]);
    if (!disposition || !previousContract) {
      return {
        ok: false,
        code: 'N7_REFINEMENT_AUTHORITY_NOT_FOUND',
        message: 'N7 refinement requires persisted N9 disposition and previous question-contract authorities.',
      };
    }
    const [previousQuestion, previousDecision, previousAnswerabilityPlan] = await Promise.all([
      repository.findTopicQuestionById(previousContract.topic_question_id),
      repository.findSelectionDecisionById(previousContract.selection_decision_id),
      repository.findAnswerabilityPlanByContractId(previousContract.topic_question_contract_id),
    ]);
    if (!previousQuestion || !previousDecision || !previousAnswerabilityPlan
      || previousDecision.title_card_id !== previousContract.title_card_id
      || previousAnswerabilityPlan.title_card_id !== previousContract.title_card_id
      || previousAnswerabilityPlan.topic_question_id !== previousContract.topic_question_id
      || previousAnswerabilityPlan.topic_question_answerability_plan_id !== previousContract.answerability_plan_id
      || !previousDecision.created_topic_question_ids.includes(previousContract.topic_question_id)) {
      return {
        ok: false,
        code: 'N7_REFINEMENT_PREVIOUS_QUESTION_NOT_FOUND',
        message: 'N7 refinement previous contract does not resolve to its question, selection decision, and answerability plan.',
      };
    }
    if (hashN9DispositionAuthority(disposition) !== payload.value_disposition_hash
      || disposition.decision !== 'refine_question'
      || disposition.is_current !== true
      || disposition.topic_question_contract_id !== previousContract.topic_question_contract_id
      || disposition.topic_value_assessment_id !== payload.topic_value_assessment_ref.ref_id
      || !disposition.loopback_target_ref
      || !refsEqual(disposition.loopback_target_ref, payload.previous_topic_question_contract_ref)) {
      return {
        ok: false,
        code: 'N7_REFINEMENT_DISPOSITION_MISMATCH',
        message: 'N7 refinement requires the current N9 refine_question disposition targeting the previous contract.',
      };
    }
    if (hashN7ContractAuthority(previousContract) !== payload.previous_topic_question_contract_hash
      || previousContract.status !== 'active'
      || previousQuestion.status !== 'active'
      || previousQuestion.source_candidate_set_id !== payload.topic_question_candidate_set_ref.ref_id
      || previousContract.source_candidate_id !== previousQuestion.source_candidate_id) {
      return {
        ok: false,
        code: 'N7_REFINEMENT_PREVIOUS_CONTRACT_STALE',
        message: 'N7 refinement previous question contract is stale, superseded, or hash-mismatched.',
      };
    }
    return {
      ok: true,
      value: {
        disposition,
        previousContract,
        previousQuestion,
        previousDecision,
        previousAnswerabilityPlan,
      },
    };
  }

  private async resolveN7ReviewedRefinementContext(
    payload: TopicSelectionV1bN7HarnessReviewedRefinementFrozenInputPayload,
  ): Promise<{
    ok: true;
    value: NonNullable<N7LoadedContext['reviewedRefinement']>;
  } | { ok: false; code: string; message: string }> {
    const repository = this.runnerDependencies.topicQuestionRepository!;
    const currentHandoffArtifact = await this.controlPlane.getArtifactRef(payload.current_n7_handoff_ref.ref_id);
    if (!currentHandoffArtifact
      || !isHandoffArtifactPayload(currentHandoffArtifact.payload, 'N7ToN8Handoff')
      || canonicalHash(currentHandoffArtifact.payload) !== payload.current_n7_handoff_hash) {
      return {
        ok: false,
        code: 'N7_REVIEWED_REFINEMENT_HANDOFF_MISMATCH',
        message: 'N7 reviewed refinement requires the exact persisted current N7 handoff.',
      };
    }
    const currentHandoff = currentHandoffArtifact.payload as unknown as TopicSelectionV1bWorkflowHarnessHandoff;
    const handoffPayload = currentHandoff.payload as TopicSelectionV1bN7ToN8HandoffPayload;
    if (!refsEqual(handoffPayload.topic_question_contract_ref, payload.current_topic_question_contract_ref)
      || handoffPayload.topic_question_contract_hash !== payload.current_topic_question_contract_hash) {
      return {
        ok: false,
        code: 'N7_REVIEWED_REFINEMENT_HANDOFF_MISMATCH',
        message: 'Current N7 handoff does not bind the reviewed contract ref and hash.',
      };
    }
    const [currentContract, previousContract] = await Promise.all([
      repository.findTopicQuestionContractById(payload.current_topic_question_contract_ref.ref_id),
      repository.findTopicQuestionContractById(payload.previous_topic_question_contract_ref.ref_id),
    ]);
    if (!currentContract || !previousContract) {
      return {
        ok: false,
        code: 'N7_REVIEWED_REFINEMENT_AUTHORITY_NOT_FOUND',
        message: 'N7 reviewed refinement contract authorities do not resolve.',
      };
    }
    const [currentQuestion, currentAnswerabilityPlan, previousAnswerabilityPlan] = await Promise.all([
      repository.findTopicQuestionById(currentContract.topic_question_id),
      repository.findAnswerabilityPlanByContractId(currentContract.topic_question_contract_id),
      repository.findAnswerabilityPlanByContractId(previousContract.topic_question_contract_id),
    ]);
    if (!currentQuestion || !currentAnswerabilityPlan || !previousAnswerabilityPlan) {
      return {
        ok: false,
        code: 'N7_REVIEWED_REFINEMENT_MATERIALIZATION_INCOMPLETE',
        message: 'N7 reviewed refinement requires current question and current/previous answerability plans.',
      };
    }
    if (hashN7ContractAuthority(currentContract) !== payload.current_topic_question_contract_hash
      || currentContract.status !== 'active'
      || currentQuestion.status !== 'active'
      || previousContract.status !== 'superseded') {
      return {
        ok: false,
        code: 'N7_REVIEWED_REFINEMENT_CONTRACT_STALE',
        message: 'N7 reviewed refinement requires the exact active replacement and its superseded predecessor.',
      };
    }
    try {
      const [checkpoint, packet] = await Promise.all([
        this.runnerDependencies.researchCheckpointService!.getCheckpoint(payload.source_checkpoint_ref.ref_id),
        this.runnerDependencies.researchCheckpointService!.getPacket(payload.source_checkpoint_ref.ref_id),
      ]);
      if (checkpoint.status !== 'decided'
        || checkpoint.checkpoint_kind !== 'question_contract'
        || !refsEqual(checkpoint.target_ref, payload.current_topic_question_contract_ref)
        || !checkpoint.decision_authority_ref
        || !refsEqual(checkpoint.decision_authority_ref, payload.source_checkpoint_decision_ref)
        || packet.decision?.decision !== 'loopback'
        || packet.decision.loopback_target !== 'question_contract') {
        return {
          ok: false,
          code: 'N7_REVIEWED_REFINEMENT_CHECKPOINT_MISMATCH',
          message: 'N7 reviewed refinement requires an exact decided question-contract loopback.',
        };
      }
    } catch (error) {
      if (error instanceof AppError) {
        return {
          ok: false,
          code: 'N7_REVIEWED_REFINEMENT_CHECKPOINT_MISMATCH',
          message: error.message,
        };
      }
      throw error;
    }
    return {
      ok: true,
      value: {
        currentContract,
        currentQuestion,
        currentAnswerabilityPlan,
        previousContract,
        previousAnswerabilityPlan,
        currentHandoff,
      },
    };
  }

  private async resolveEarlySemanticSupportPayload<T extends TopicSelectionV1bEarlySemanticSupportPayload>(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    slotId: TopicSelectionV1bEarlySemanticSupportSlotId,
    guard: (value: unknown) => value is T,
  ): Promise<{
    ok: true;
    value: { artifact: TopicSelectionV1bWorkflowHarnessSemanticSupportArtifactRef; payload: T; payloadHash: string } | null;
  } | { ok: false; code: string; message: string }> {
    const artifact = (input.semantic_artifacts ?? []).find((item) => item.slot_id === slotId);
    if (!artifact) {
      return { ok: true, value: null };
    }
    if (artifact.execution_mode !== 'codex_cli' && artifact.execution_mode !== 'codex_assisted' && artifact.execution_mode !== 'mocked_llm') {
      return {
        ok: false,
        code: 'V1B_EARLY_SUPPORT_ARTIFACT_PROVENANCE_CLASS_INVALID',
        message: 'Promoted v1b N2/N3/N5 semantic support artifacts must be generated by the CLI, codex_assisted or mocked_llm runtime.',
      };
    }
    if (!artifact.normalized_output_ref) {
      return {
        ok: false,
        code: 'V1B_EARLY_SUPPORT_ARTIFACT_NOT_FOUND',
        message: 'v1b N2/N3/N5 semantic support artifact must provide a frozen normalized_output_ref.',
      };
    }
    const normalized = await this.controlPlane.getArtifactRef(artifact.normalized_output_ref.ref_id);
    if (!normalized || !guard(normalized.payload)) {
      return {
        ok: false,
        code: 'V1B_EARLY_SUPPORT_ARTIFACT_INVALID',
        message: 'v1b N2/N3/N5 semantic support artifact normalized payload does not match its output contract.',
      };
    }
    const payloadHash = canonicalHash(normalized.payload);
    if (
      payloadHash !== artifact.normalized_output_hash
      || payloadHash !== artifact.structured_output_hash
      || payloadHash !== artifact.support_artifact_hash
    ) {
      return {
        ok: false,
        code: 'V1B_EARLY_SUPPORT_ARTIFACT_PAYLOAD_HASH_MISMATCH',
        message: 'v1b N2/N3/N5 semantic support artifact payload hash does not match frozen provenance.',
      };
    }
    if (artifact.runtime_provenance_class === 'runtime_verified') {
      const auditVerification = await this.verifyEarlyRuntimeVerifiedSupportAuditArtifact(input, artifact);
      if (!auditVerification.ok) {
        return auditVerification;
      }
    }
    let expectedIdentity;
    try {
      expectedIdentity = await this.earlySemanticSupportRuntime.buildAdmissionExpectedIdentity({
        request: input,
        slotId,
        normalizedPayloadHash: payloadHash,
        executionMode: artifact.execution_mode,
        runMode: artifact.run_mode,
        profileId: artifact.profile_id,
        modelOptionId: artifact.model_option_id,
      });
    } catch (error) {
      if (error instanceof AppError) {
        return {
          ok: false,
          code: 'V1B_EARLY_SUPPORT_ARTIFACT_RUNTIME_CONTEXT_DRIFT',
          message: error.message,
        };
      }
      throw error;
    }
    const admission = this.earlySemanticSupportAdmission.admit({
      artifact,
      expected: expectedIdentity,
      allow_fixture_replay: input.run_mode !== 'product',
    });
    if (!admission.admitted) {
      return {
        ok: false,
        code: admission.blocker.code,
        message: admission.blocker.message,
      };
    }
    return {
      ok: true,
      value: {
        artifact,
        payload: normalized.payload as unknown as T,
        payloadHash,
      },
    };
  }

  private async verifyEarlyRuntimeVerifiedSupportAuditArtifact(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    artifact: TopicSelectionV1bWorkflowHarnessSemanticSupportArtifactRef,
  ): Promise<{ ok: true } | { ok: false; code: string; message: string }> {
    if (
      !artifact.runtime_audit_ref
      || artifact.runtime_audit_ref.ref_type !== 'artifact_ref'
      || !refsEqual(artifact.provenance_ref, artifact.runtime_audit_ref)
    ) {
      return earlyRuntimeAuditDrift('v1b N2/N3/N5 runtime support provenance must point to its audit artifact_ref.');
    }
    if (artifact.execution_mode === 'codex_cli' && !await this.earlySemanticSupportRuntime.hasCliGenerationReceipt(input, artifact)) {
      return earlyRuntimeAuditDrift('Early CLI support is missing its protected generation receipt.');
    }
    const auditArtifact = await this.controlPlane.getArtifactRef(artifact.runtime_audit_ref.ref_id);
    if (
      !auditArtifact
      || auditArtifact.artifact_kind !== 'diagnostic'
      || auditArtifact.checksum !== canonicalHash(auditArtifact.payload)
      || auditArtifact.checksum !== artifact.runtime_audit_hash
      || auditArtifact.workflow_run_id !== input.workflow_run_id
    ) {
      return earlyRuntimeAuditDrift('v1b N2/N3/N5 runtime support audit artifact is missing or checksum-drifted.');
    }
    const auditPayload = auditArtifact.payload;
    if (!isRecord(auditPayload) || !isRecord(auditPayload.provenance)) {
      return earlyRuntimeAuditDrift('v1b N2/N3/N5 runtime support audit payload is not a valid invocation audit snapshot.');
    }
    const provenance = auditPayload.provenance;
    const expectedSourceKind = artifact.execution_mode === 'mocked_llm' ? 'mock_fixture' : artifact.execution_mode === 'codex_cli' ? 'codex_cli_response' : 'codex_response';
    if (
      auditPayload.node_id !== input.node_id
      || auditPayload.workflow_run_id !== input.workflow_run_id
      || auditPayload.node_attempt_id !== input.node_attempt_id
      || auditPayload.status !== 'succeeded'
      || provenance.workflow_run_id !== input.workflow_run_id
      || provenance.node_id !== input.node_id
      || provenance.node_attempt_id !== input.node_attempt_id
      || provenance.execution_mode !== artifact.execution_mode
      || provenance.source_kind !== expectedSourceKind
      || provenance.non_provider !== true
      || provenance.run_mode !== artifact.run_mode
      || provenance.profile_id !== artifact.profile_id
      || provenance.model_option_id !== artifact.model_option_id
      || provenance.output_contract !== artifact.output_contract
      || provenance.prompt_packet_hash !== artifact.prompt_packet_hash
      || provenance.structured_output_hash !== artifact.structured_output_hash
      || provenance.cache_status !== 'not_applicable'
      || provenance.response_reuse_ref !== null
      || provenance.telemetry !== null
    ) {
      return earlyRuntimeAuditDrift('v1b N2/N3/N5 runtime support audit provenance does not match the support artifact identity.');
    }
    return { ok: true };
  }

  private async resolveN7SupportContext(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    payload: TopicSelectionV1bN7HarnessFrozenInputPayload,
  ): Promise<{ ok: true; value: N7SupportContext } | { ok: false; code: string; message: string }> {
    const grouping = await this.resolveN7SemanticPayload<TopicSelectionV1bCandidateGroupingSupportPayload>(
      input,
      payload,
      'n7_candidate_grouping',
      isN7CandidateGroupingSupportPayload,
    );
    if (!grouping.ok) return grouping;
    const debateAdmission = await this.resolveN7SemanticPayload<TopicSelectionV1bN8DebateAdmissionReviewSupportPayload>(
      input,
      payload,
      'n7_n8_debate_admission_review',
      isN7DebateAdmissionSupportPayload,
    );
    if (!debateAdmission.ok) return debateAdmission;
    const failedTrialSynthesis = await this.resolveN7SemanticPayload<TopicSelectionV1bN8FailedTrialSynthesisSupportPayload>(
      input,
      payload,
      'n7_failed_trial_synthesis',
      isN7FailedTrialSynthesisSupportPayload,
    );
    if (!failedTrialSynthesis.ok) return failedTrialSynthesis;
    const deltaAdmission = await this.resolveN7RefinementDeltaAdmission(input);
    if (!deltaAdmission.ok) return deltaAdmission;
    if (payload.input_mode === 'initial_from_n6' && failedTrialSynthesis.value) {
      return {
        ok: false,
        code: 'N7_FAILED_TRIAL_SYNTHESIS_NOT_ALLOWED_FOR_INITIAL_TRIAL',
        message: 'Failed-trial synthesis support is only valid after N8 feedback.',
      };
    }
    if (payload.input_mode !== 'reviewed_refinement' && deltaAdmission.value) {
      return {
        ok: false,
        code: 'N7_REFINEMENT_DELTA_DEBATE_ADMISSION_NOT_APPLICABLE',
        message: 'Refinement delta-Debate admission is valid only for reviewed_refinement input.',
      };
    }
    return {
      ok: true,
      value: {
        debateAdmission: debateAdmission.value,
        deltaAdmission: deltaAdmission.value,
        failedTrialSynthesis: failedTrialSynthesis.value,
        grouping: grouping.value,
      },
    };
  }

  private async resolveN7RefinementDeltaAdmission(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
  ): Promise<{
    ok: true;
    value: N7SupportContext['deltaAdmission'];
  } | { ok: false; code: string; message: string }> {
    const artifact = (input.semantic_artifacts ?? []).find((candidate) =>
      candidate.slot_id === 'n7_n6_refinement_delta_admission');
    if (!artifact) return { ok: true, value: null };
    if (!artifact.normalized_output_ref
      || artifact.output_contract !== TOPIC_SELECTION_V1B_N6_REFINEMENT_DELTA_DEBATE_ADMISSION_SCHEMA_VERSION
      || artifact.profile_id !== TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_PROFILE_IDS.n7_n6_refinement_delta_admission
      || artifact.runtime_provenance_class !== 'runtime_verified'
      || !artifact.runtime_audit_ref
      || (artifact.execution_mode !== 'codex_cli' && !refsEqual(artifact.normalized_output_ref, artifact.runtime_audit_ref))
      || !refsEqual(artifact.provenance_ref, artifact.runtime_audit_ref)) {
      return {
        ok: false,
        code: 'N7_REFINEMENT_DELTA_DEBATE_PROVENANCE_INVALID',
        message: 'N7 refinement delta-Debate admission provenance is incomplete or uses the wrong slot identity.',
      };
    }
    const normalized = await this.controlPlane.getArtifactRef(artifact.normalized_output_ref.ref_id);
    if (!normalized
      || normalized.artifact_kind !== 'structured_output'
      || normalized.workflow_run_id !== input.workflow_run_id
      || !this.isN7RefinementDeltaAdmissionPayload(normalized.payload)) {
      return {
        ok: false,
        code: 'N7_REFINEMENT_DELTA_DEBATE_ADMISSION_INVALID',
        message: 'N7 refinement delta-Debate admission artifact is missing or malformed.',
      };
    }
    const payloadHash = canonicalHash(normalized.payload);
    if (normalized.checksum !== payloadHash
      || artifact.normalized_output_hash !== payloadHash
      || artifact.structured_output_hash !== payloadHash
      || artifact.support_artifact_hash !== payloadHash
      || (artifact.execution_mode !== 'codex_cli' && artifact.runtime_audit_hash !== payloadHash)) {
      return {
        ok: false,
        code: 'N7_REFINEMENT_DELTA_DEBATE_ADMISSION_HASH_MISMATCH',
        message: 'N7 refinement delta-Debate admission hash does not match its persisted support artifact.',
      };
    }
    if (artifact.execution_mode === 'codex_cli') {
      try { await verifyRefinementDeltaCliDerivation(this.controlPlane, input, artifact); }
      catch (error) {
        return { ok: false, code: 'N7_REFINEMENT_DELTA_DEBATE_PROVENANCE_INVALID',
          message: error instanceof Error ? error.message : 'CLI refinement derivation could not be verified.' };
      }
    }
    return {
      ok: true,
      value: {
        artifact,
        payload: normalized.payload as unknown as TopicSelectionV1bN6RefinementDeltaDebateAdmissionPayload,
        payloadHash,
      },
    };
  }

  private isN7RefinementDeltaAdmissionPayload(
    value: unknown,
  ): value is TopicSelectionV1bN6RefinementDeltaDebateAdmissionPayload {
    if (!isRecord(value)) return false;
    return value.schema_version === TOPIC_SELECTION_V1B_N6_REFINEMENT_DELTA_DEBATE_ADMISSION_SCHEMA_VERSION
      && value.node_id === 'topic-selection.v1b.materialize-topic-question-contract.v1'
      && value.allowed_effect === 'support_only'
      && (value.verdict === 'admit_unchanged' || value.verdict === 'block_with_findings')
      && typeof value.workflow_run_id === 'string'
      && typeof value.policy_version === 'string'
      && typeof value.refinement_id === 'string'
      && typeof value.refinement_hash === 'string'
      && typeof value.delta_hash === 'string'
      && Array.isArray(value.changed_fields)
      && Array.isArray(value.role_artifact_hashes)
      && value.role_artifact_hashes.length === 3
      && typeof value.loop_transcript_hash === 'string'
      && Array.isArray(value.findings)
      && typeof value.summary === 'string';
  }

  private async resolveN7SemanticPayload<T>(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    payload: TopicSelectionV1bN7HarnessFrozenInputPayload,
    slotId: TopicSelectionV1bWorkflowHarnessSemanticSupportArtifactRef['slot_id'],
    guard: (value: unknown) => value is T,
  ): Promise<{
    ok: true;
    value: { artifact: TopicSelectionV1bWorkflowHarnessSemanticSupportArtifactRef; payload: T; payloadHash: string } | null;
  } | { ok: false; code: string; message: string }> {
    const artifact = (input.semantic_artifacts ?? []).find((item) => item.slot_id === slotId);
    if (!artifact) {
      return { ok: true, value: null };
    }
    if (!artifact.normalized_output_ref) {
      return {
        ok: false,
        code: 'N7_SEMANTIC_SUPPORT_ARTIFACT_NOT_FOUND',
        message: 'N7 semantic support artifact must provide a frozen normalized_output_ref.',
      };
    }
    const normalized = await this.controlPlane.getArtifactRef(artifact.normalized_output_ref.ref_id);
    if (!normalized || !guard(normalized.payload)) {
      return {
        ok: false,
        code: 'N7_SEMANTIC_SUPPORT_ARTIFACT_INVALID',
        message: 'N7 semantic support artifact normalized payload does not match its output contract.',
      };
    }
    const payloadHash = canonicalHash(normalized.payload);
    if (
      payloadHash !== artifact.normalized_output_hash
      || payloadHash !== artifact.structured_output_hash
      || payloadHash !== artifact.support_artifact_hash
    ) {
      return {
        ok: false,
        code: 'N7_SEMANTIC_SUPPORT_ARTIFACT_HASH_MISMATCH',
        message: 'N7 semantic support artifact payload hash does not match frozen provenance.',
      };
    }
    if (artifact.runtime_provenance_class === 'runtime_verified') {
      const auditVerification = await this.verifyN7RuntimeVerifiedSupportAuditArtifact(input, artifact);
      if (!auditVerification.ok) {
        return auditVerification;
      }
    }
    const admission = this.n7SupportAdmission.admit({
      artifact,
      expected: await this.n7SupportRuntime.buildAdmissionExpectedIdentity({
        request: input,
        frozenPayload: payload,
        slotId: slotId as TopicSelectionV1bN7SupportSlotId,
        normalizedPayloadHash: payloadHash,
        executionMode: artifact.execution_mode as Extract<typeof artifact.execution_mode, 'codex_cli' | 'codex_assisted' | 'mocked_llm'>,
        runMode: artifact.run_mode,
        profileId: artifact.profile_id,
        modelOptionId: artifact.model_option_id,
      }),
      required: false,
      allow_fixture_replay: input.run_mode !== 'product',
    });
    if (!admission.admitted) {
      return {
        ok: false,
        code: admission.blocker.code,
        message: admission.blocker.message,
      };
    }
    return {
      ok: true,
      value: {
        artifact,
        payload: normalized.payload as unknown as T,
        payloadHash,
      },
    };
  }

  private async verifyN7RuntimeVerifiedSupportAuditArtifact(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    artifact: TopicSelectionV1bWorkflowHarnessSemanticSupportArtifactRef,
  ): Promise<{ ok: true } | { ok: false; code: string; message: string }> {
    if (artifact.execution_mode === 'codex_cli' && !await this.n7SupportRuntime.hasCliGenerationReceipt(input, artifact)) {
      return n7RuntimeAuditDrift('CLI support must match its protected runtime generation receipt.');
    }
    if (
      !artifact.runtime_audit_ref
      || artifact.runtime_audit_ref.ref_type !== 'artifact_ref'
      || !refsEqual(artifact.provenance_ref, artifact.runtime_audit_ref)
    ) {
      return n7RuntimeAuditDrift('N7 runtime support provenance must point to its audit artifact_ref.');
    }
    const auditArtifact = await this.controlPlane.getArtifactRef(artifact.runtime_audit_ref.ref_id);
    if (
      !auditArtifact
      || auditArtifact.artifact_kind !== 'diagnostic'
      || auditArtifact.checksum !== artifact.runtime_audit_hash
      || auditArtifact.workflow_run_id !== input.workflow_run_id
    ) {
      return n7RuntimeAuditDrift('N7 runtime support audit artifact is missing or checksum-drifted.');
    }
    const auditPayload = auditArtifact.payload;
    if (!isRecord(auditPayload) || !isRecord(auditPayload.provenance)) {
      return n7RuntimeAuditDrift('N7 runtime support audit payload is not a valid invocation audit snapshot.');
    }
    const provenance = auditPayload.provenance;
    const expectedSourceKind = artifact.execution_mode === 'mocked_llm' ? 'mock_fixture' : artifact.execution_mode === 'codex_cli' ? 'codex_cli_response' : 'codex_response';
    if (
      auditPayload.node_id !== input.node_id
      || auditPayload.workflow_run_id !== input.workflow_run_id
      || auditPayload.node_attempt_id !== input.node_attempt_id
      || auditPayload.status !== 'succeeded'
      || provenance.workflow_run_id !== input.workflow_run_id
      || provenance.node_id !== input.node_id
      || provenance.node_attempt_id !== input.node_attempt_id
      || provenance.execution_mode !== artifact.execution_mode
      || provenance.source_kind !== expectedSourceKind
      || provenance.non_provider !== true
      || provenance.run_mode !== artifact.run_mode
      || provenance.profile_id !== artifact.profile_id
      || provenance.model_option_id !== artifact.model_option_id
      || provenance.output_contract !== artifact.output_contract
      || provenance.prompt_packet_hash !== artifact.prompt_packet_hash
      || provenance.structured_output_hash !== artifact.structured_output_hash
      || provenance.cache_status !== 'not_applicable'
      || provenance.response_reuse_ref !== null
      || provenance.telemetry !== null
    ) {
      return n7RuntimeAuditDrift('N7 runtime support audit provenance does not match the support artifact identity.');
    }
    return { ok: true };
  }

  private n7LineageBlocker(
    payload: TopicSelectionV1bN7HarnessFrozenInputPayload,
    loaded: N7LoadedContext,
  ): { code: string; message: string } | null {
    const handoffPayload = loaded.n6Handoff.payload as TopicSelectionV1bN6ToN7HandoffPayload;
    if (!n7PayloadMatchesN6Handoff(payload, handoffPayload)) {
      return {
        code: 'N7_N6_HANDOFF_PAYLOAD_MISMATCH',
        message: 'N7 frozen payload does not match the persisted N6-to-N7 handoff artifact.',
      };
    }
    if (!refsEqual(payload.topic_question_candidate_set_ref, buildRef(
      'topic_question_candidate_set',
      loaded.candidateSet.topic_question_candidate_set_id,
      loaded.candidateSet.title_card_id,
    ))) {
      return {
        code: 'N7_CANDIDATE_SET_REF_MISMATCH',
        message: 'N7 frozen candidate-set ref does not match the loaded candidate set.',
      };
    }
    const candidateHashByRef = new Map(loaded.candidates.map((candidate) => [
      refKey(buildRef('topic_question_candidate', candidate.topic_question_candidate_id, candidate.title_card_id)),
      hashN6CandidateAuthority(candidate),
    ]));
    for (const [index, candidateRef] of payload.admissible_candidate_refs.entries()) {
      const frozenHash = payload.admissible_candidate_hashes[index];
      const currentHash = candidateHashByRef.get(refKey(candidateRef));
      if (!currentHash) {
        return {
          code: 'N7_ADMISSIBLE_CANDIDATE_NOT_FOUND',
          message: 'N7 admissible candidate ref does not resolve under the frozen candidate set.',
        };
      }
      if (payload.input_mode === 'initial_from_n6' && currentHash !== frozenHash) {
        return {
          code: 'N7_ADMISSIBLE_CANDIDATE_HASH_MISMATCH',
          message: 'N7 admissible candidate hash does not match the current persisted candidate.',
        };
      }
    }
    const feedback = loaded.feedback;
    if (feedback) {
      if (!refsEqual(feedback.topic_question_candidate_set_ref, payload.topic_question_candidate_set_ref)
        || feedback.topic_question_candidate_set_hash !== payload.topic_question_candidate_set_hash) {
        return {
          code: 'N7_FEEDBACK_CANDIDATE_SET_MISMATCH',
          message: 'N8 feedback does not target the frozen N7 candidate set.',
        };
      }
      if (!payload.admissible_candidate_refs.some((candidateRef) =>
        refsEqual(candidateRef, feedback.failed_candidate_ref))) {
        return {
          code: 'N7_FEEDBACK_FAILED_CANDIDATE_NOT_IN_FROZEN_SET',
          message: 'N8 feedback failed_candidate_ref is not in the frozen admissible candidate set.',
        };
      }
    }
    return null;
  }

  // T-127 W-10: N7's MECHANICAL candidate selection — picks the active topic-question candidate
  // algorithmically (admissible set minus failed trials, optional codex/human support grouping, else N6's
  // recommended ordering). This is why N7 is not a required human-review surface (see the node-7 policy
  // note in topic-selection-v1b-workflow-harness-contracts.ts): the initial materialization needs no human
  // input; the support context is an OPTIONAL N8-failure-loopback aid, not a human gate.
  private chooseN7Candidate(
    payload: TopicSelectionV1bN7HarnessFrozenInputPayload,
    loaded: N7LoadedContext,
    support: N7SupportContext,
  ): { ok: true; value: N7CandidateChoice } | {
    ok: false;
    code: string;
    message: string;
    failedCandidateIds: string[];
  } {
    const admissibleById = new Map(payload.admissible_candidate_refs.map((candidateRef, index) => [
      candidateRef.ref_id,
      {
        hash: payload.admissible_candidate_hashes[index]!,
        ref: candidateRef,
      },
    ]));
    const failedCandidateIds = loaded.feedback
      ? uniqueStrings([
        loaded.feedback.failed_candidate_ref.ref_id,
        ...n7FailedCandidateIdsFromCurrentState(loaded.candidates),
      ])
      : [];
    const failedSet = new Set(failedCandidateIds);
    const candidatesById = new Map(loaded.candidates.map((candidate) => [candidate.topic_question_candidate_id, candidate]));
    if (support.grouping) {
      const groupingDuplicate = firstDuplicate(
        support.grouping.payload.priority_order.map((candidateRef) => candidateRef.ref_id),
      );
      if (groupingDuplicate) {
        return {
          ok: false,
          code: 'N7_DUPLICATE_PRIORITY_CANDIDATE',
          failedCandidateIds,
          message: `N7 candidate grouping support repeats candidate ${groupingDuplicate}.`,
        };
      }
    }
    const priorityOrder = this.n7PriorityOrder(payload, loaded, support);
    const duplicate = firstDuplicate(priorityOrder);
    if (duplicate) {
      return {
        ok: false,
        code: 'N7_DUPLICATE_PRIORITY_CANDIDATE',
        failedCandidateIds,
        message: `N7 candidate priority order contains duplicate candidate ${duplicate}.`,
      };
    }
    if (support.grouping) {
      const unknownSelected = !admissibleById.has(support.grouping.payload.selected_candidate_ref.ref_id);
      const unknownPriority = support.grouping.payload.priority_order
        .find((candidateRef) => !admissibleById.has(candidateRef.ref_id));
      if (unknownSelected || unknownPriority) {
        return {
          ok: false,
          code: 'N7_GROUPING_UNKNOWN_CANDIDATE_REF',
          failedCandidateIds,
          message: 'N7 candidate grouping support references a candidate outside the frozen admissible set.',
        };
      }
    }
    for (const candidateId of priorityOrder) {
      const candidate = candidatesById.get(candidateId);
      const frozen = admissibleById.get(candidateId);
      if (!candidate || !frozen || failedSet.has(candidateId)) {
        continue;
      }
      if (support.grouping && support.grouping.payload.selected_candidate_ref.ref_id === candidateId
        && support.grouping.payload.selected_candidate_hash !== frozen.hash) {
        return {
          ok: false,
          code: 'N7_GROUPING_SELECTED_CANDIDATE_HASH_MISMATCH',
          failedCandidateIds,
          message: 'N7 grouping support selected_candidate_hash does not match frozen candidate hash.',
        };
      }
      if (candidate.status === 'blocked' || candidate.status === 'rejected' || candidate.status === 'parked') {
        continue;
      }
      return {
        ok: true,
        value: {
          candidate,
          candidateHash: frozen.hash,
          failedCandidateIds,
          priorityOrder,
          routeNote: loaded.feedback
            ? 'feedback_selected_next_candidate'
            : loaded.refinement
              ? 'n9_refinement_same_candidate'
              : 'initial_candidate_selected',
        },
      };
    }
    return {
      ok: false,
      code: 'N7_CANDIDATE_TRIALS_EXHAUSTED',
      failedCandidateIds,
      message: 'N7 found no remaining admissible candidate after applying frozen feedback and priority order.',
    };
  }

  private n7PriorityOrder(
    payload: TopicSelectionV1bN7HarnessFrozenInputPayload,
    loaded: N7LoadedContext,
    support: N7SupportContext,
  ): string[] {
    if (support.grouping) {
      const groupingIds = support.grouping.payload.priority_order.map((candidateRef) => candidateRef.ref_id);
      const selectedId = support.grouping.payload.selected_candidate_ref.ref_id;
      return uniqueStrings([selectedId, ...groupingIds, ...payload.admissible_candidate_refs.map((ref) => ref.ref_id)]);
    }
    const recommendedIds = loaded.candidateSet.recommended_candidate_ids
      .filter((candidateId) => payload.admissible_candidate_refs.some((candidateRef) => candidateRef.ref_id === candidateId));
    return uniqueStrings([
      ...recommendedIds,
      ...payload.admissible_candidate_refs.map((candidateRef) => candidateRef.ref_id),
    ]);
  }

  private async runN7CandidateTrialsExhausted(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    hashContext: HashContext,
    payload: TopicSelectionV1bN7HarnessFrozenInputPayload,
    loaded: N7LoadedContext,
    support: N7SupportContext,
    choice: { ok: false; code: string; message: string; failedCandidateIds: string[] },
  ): Promise<TopicSelectionV1bWorkflowHarnessRunResult> {
    if (!support.failedTrialSynthesis) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: 'N7_REQUIRED_SUPPORT_ARTIFACT_MISSING',
        message: 'N7 requires frozen failed-trial synthesis support before looping back to N6.',
      });
    }
    const synthesis = support.failedTrialSynthesis;
    const exhaustedRefs = synthesis.payload.exhausted_candidate_refs.map((candidateRef) => candidateRef.ref_id);
    const missingFailedCoverage = choice.failedCandidateIds.filter((candidateId) => !exhaustedRefs.includes(candidateId));
    if (missingFailedCoverage.length > 0) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: 'N7_FAILED_TRIAL_SYNTHESIS_INCOMPLETE',
        message: 'N7 failed-trial synthesis does not cover all failed candidate trials.',
      });
    }
    const admissibleRefKeys = new Set(payload.admissible_candidate_refs.map((candidateRef) => refKey(candidateRef)));
    const unknownExhaustedRef = synthesis.payload.exhausted_candidate_refs
      .find((candidateRef) => !admissibleRefKeys.has(refKey(candidateRef)));
    const knownAffectedRefKeys = new Set(uniqueRefs([
      ...input.frozen_input.source_refs,
      payload.topic_question_candidate_set_ref,
      ...payload.admissible_candidate_refs,
      payload.selected_research_slice_ref,
      payload.generation_artifact_ref,
      payload.candidate_grouping_ref,
      payload.input_mode === 'feedback_from_n8' ? payload.n8_feedback_ref : null,
    ]).map((ref) => refKey(ref)));
    const unknownAffectedRef = synthesis.payload.affected_refs
      .find((affectedRef) => !knownAffectedRefKeys.has(refKey(affectedRef)));
    if (unknownExhaustedRef || unknownAffectedRef) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: 'N7_FAILED_TRIAL_SYNTHESIS_UNKNOWN_REF',
        message: 'N7 failed-trial synthesis references context outside the frozen N7/N8 handoff boundary.',
      });
    }
    const candidateSetRef = buildRef(
      'topic_question_candidate_set',
      loaded.candidateSet.topic_question_candidate_set_id,
      loaded.candidateSet.title_card_id,
    );
    const decisionId = this.idFactory('topic_question_selection_decision');
    const decisionRef = buildRef('topic_question_selection_decision', decisionId, loaded.candidateSet.title_card_id);
    const trialLedgerHash = canonicalHash({
      candidate_set_hash: payload.topic_question_candidate_set_hash,
      decision: 'no_admissible_candidate',
      failed_candidate_ids: choice.failedCandidateIds,
      n6_handoff_hash: payload.n6_handoff_hash,
      n8_feedback_hash: payload.input_mode === 'feedback_from_n8' ? payload.n8_feedback_hash : null,
      synthesis_hash: synthesis.payloadHash,
    });
    const gateBlocker = blocker(choice.code, choice.message, [
      candidateSetRef,
      ...payload.admissible_candidate_refs,
      synthesis.artifact.normalized_output_ref!,
    ]);
    return this.persistAdmittedResult(input, hashContext, {
      additionalAuthorityRefs: [],
      authorityHash: trialLedgerHash,
      authorityRef: decisionRef,
      blockers: [gateBlocker],
      errorCode: choice.code,
      errorMessage: choice.message,
      failureClass: 'semantic_non_pass',
      gateStatus: 'blocked',
      handoff: null,
      handoffHash: null,
      routeDecision: 'loopback',
      sourceRef: candidateSetRef,
      targetRef: decisionRef,
      tracePhase: 'T-107 N7 candidate trial exhaustion',
      tracePayload: {
        failed_candidate_ids: choice.failedCandidateIds,
        loopback_target_code: 'n7_loopback_to_n6',
        synthesis_hash: synthesis.payloadHash,
        trial_ledger_hash: trialLedgerHash,
      },
      runtimeContextProjection: {
        build: () => this.buildN7ToN6FailedTrialLoopbackContextProjection({
          request: input,
          frozenPayload: payload,
          candidateSetRef,
          support,
          choice,
        }),
      },
      transitionKey: 'topic-selection.v1b.harness.n7-topic-question-contract-loopback',
      warnings: [
        warning(
          'N7_FAILED_TRIAL_SYNTHESIS_CARRIED_TO_N6',
          'N7 preserved failed-candidate synthesis for N6 regeneration.',
          [synthesis.artifact.normalized_output_ref!],
        ),
      ],
    }, {
      writeAuthority: async (prepared) => {
        const now = this.now();
        const decision: TopicSelectionTopicQuestionSelectionDecisionRecord = {
          topic_question_selection_decision_id: decisionId,
          workspace_id: loaded.candidateSet.workspace_id ?? null,
          title_card_id: loaded.candidateSet.title_card_id,
          candidate_set_id: loaded.candidateSet.topic_question_candidate_set_id,
          form_topic_question_run_id: loaded.candidateSet.form_topic_question_run_id,
          research_slice_id: loaded.candidateSet.research_slice_id,
          research_slice_version: loaded.candidateSet.research_slice_version,
          input_snapshot_ref: buildRef('input_snapshot', prepared.inputSnapshot.input_snapshot_id, loaded.candidateSet.title_card_id),
          decision: 'no_admissible_candidate',
          decided_by: input.created_by ?? 'system',
          selection_policy_version: input.policy_version,
          admitted_candidate_ids: [],
          created_topic_question_ids: [],
          merged_candidate_groups: [],
          hard_gate_results: n7HardGateResults(loaded.candidates),
          admission_review: {
            failed_trial_synthesis_hash: synthesis.payloadHash,
            input_mode: payload.input_mode,
            loopback_target_code: 'n7_loopback_to_n6',
          },
          candidate_relationships: {},
          priority_order: this.n7PriorityOrder(payload, loaded, support),
          rejected_candidate_reasons: choice.failedCandidateIds.map((candidateId) => ({
            candidate_id: candidateId,
            reason: 'N8 feedback rejected this candidate trial.',
          })),
          blocking_contexts: [{
            failure_reason_codes: synthesis.payload.failure_reason_codes,
            synthesis_summary: synthesis.payload.synthesis_summary,
          }],
          decision_rationale: synthesis.payload.synthesis_summary,
          requires_human_review: false,
          human_review_triggers: [],
          accepted_risk_refs: loaded.run.accepted_risk_refs,
          confidence: null,
          input_snapshot_id: prepared.inputSnapshot.input_snapshot_id,
          workflow_run_id: input.workflow_run_id,
          gate_result_id: prepared.gate.readiness_gate_result_id,
          transition_attempt_id: null,
          artifact_refs: uniqueRefs([
            prepared.handoffRef,
            synthesis.artifact.normalized_output_ref,
          ]),
          created_at: now,
        };
        await this.runnerDependencies.topicQuestionRepository!.createSelectionDecisionWithMaterializations({
          decision,
          candidate_set_patch: {
            status: 'no_admissible_candidate',
            updated_at: now,
          },
          candidate_status_patches: choice.failedCandidateIds.map((candidateId) => ({
            candidate_id: candidateId,
            status: 'rejected' as const,
          })),
          materializations: [],
        });
      },
    });
  }

  private async runN7GateReadmission(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    hashContext: HashContext,
    payload: TopicSelectionV1bN7HarnessFrozenInputPayload,
    loaded: N7LoadedContext,
    support: N7SupportContext,
  ): Promise<TopicSelectionV1bWorkflowHarnessRunResult> {
    const feedback = loaded.feedback!;
    const repository = this.runnerDependencies.topicQuestionRepository!;
    const [contract, decision, previousHandoffArtifact] = await Promise.all([
      repository.findTopicQuestionContractById(feedback.failed_topic_question_contract_ref.ref_id),
      repository.findSelectionDecisionById(feedback.previous_trial_ledger_ref.ref_id),
      this.controlPlane.getArtifactRef(feedback.previous_n7_handoff_ref.ref_id),
    ]);
    const previousHandoff = previousHandoffArtifact?.payload as TopicSelectionV1bWorkflowHarnessHandoff | null;
    if (!contract || !decision || !previousHandoff || canonicalHash(previousHandoff) !== feedback.previous_n7_handoff_hash) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: 'N7_GATE_READMISSION_CONTEXT_MISSING',
        message: 'N7 gate-rejected feedback references missing previous contract, ledger, or handoff context.',
      });
    }
    const question = await repository.findTopicQuestionById(contract.topic_question_id);
    const answerabilityPlan = await repository.findAnswerabilityPlanByContractId(contract.topic_question_contract_id);
    if (!question || !answerabilityPlan) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: 'N7_GATE_READMISSION_MATERIALIZATION_MISSING',
        message: 'N7 cannot re-emit N8 handoff because previous contract materialization is incomplete.',
      });
    }
    const candidate = loaded.candidates.find((item) => item.topic_question_candidate_id === feedback.failed_candidate_ref.ref_id);
    if (!candidate) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: 'N7_GATE_READMISSION_CANDIDATE_MISSING',
        message: 'N7 gate-rejected feedback failed candidate does not resolve.',
      });
    }
    const candidateHash = payload.admissible_candidate_hashes[
      payload.admissible_candidate_refs.findIndex((candidateRef) => candidateRef.ref_id === candidate.topic_question_candidate_id)
    ] ?? feedback.failed_candidate_hash;
    const choice: N7CandidateChoice = {
      candidate,
      candidateHash,
      failedCandidateIds: [],
      priorityOrder: this.n7PriorityOrder(payload, loaded, support),
      routeNote: 'gate_rejected_reemit_same_contract_with_updated_debate_admission',
    };
    const debateAdmission = await this.recordN7DebateAdmissionArtifact(input, payload, choice, support);
    const questionRef = buildRef('topic_question', question.topic_question_id, question.title_card_id);
    const contractRef = buildRef('topic_question_contract', contract.topic_question_contract_id, contract.title_card_id, contract.version);
    const answerabilityPlanRef = buildRef(
      'topic_question_answerability_plan',
      answerabilityPlan.topic_question_answerability_plan_id,
      answerabilityPlan.title_card_id,
    );
    const decisionRef = buildRef('topic_question_selection_decision', decision.topic_question_selection_decision_id, decision.title_card_id);
    const candidateSetRef = buildRef('topic_question_candidate_set', loaded.candidateSet.topic_question_candidate_set_id, loaded.candidateSet.title_card_id);
    const contractHash = hashN7ContractAuthority(contract);
    const warnings = this.n7Warnings(candidate, support, contract, decision.human_review_triggers);
    const gateResultHash = this.outcomeGateResultHash(input, hashContext, {
      authorityHash: contractHash,
      blockerCodes: [],
      gateStatus: 'admitted_with_warnings',
      routeDecision: 'invoke_next',
      warningCodes: warnings.map((warning) => warning.code),
    });
    const handoffPayload: TopicSelectionV1bWorkflowHarnessHandoffPayload = {
      topic_question_ref: questionRef,
      topic_question_hash: hashN7TopicQuestionAuthority(question),
      topic_question_contract_ref: contractRef,
      topic_question_contract_hash: contractHash,
      answerability_plan_ref: answerabilityPlanRef,
      answerability_plan_hash: hashN7AnswerabilityPlanAuthority(answerabilityPlan),
      trial_ledger_ref: decisionRef,
      trial_ledger_hash: feedback.previous_trial_ledger_hash,
      topic_question_candidate_set_ref: candidateSetRef,
      topic_question_candidate_set_hash: payload.topic_question_candidate_set_hash,
      active_candidate_ref: feedback.failed_candidate_ref,
      active_candidate_hash: candidateHash,
      selected_research_slice_ref: payload.selected_research_slice_ref,
      selected_research_slice_hash: payload.selected_research_slice_hash,
      n8_debate_admission_ref: debateAdmission.ref,
      n8_debate_admission_hash: debateAdmission.hash,
      candidate_grouping_ref: support.grouping?.artifact.normalized_output_ref ?? null,
      candidate_grouping_hash: support.grouping?.payloadHash ?? null,
    };
    const handoff = buildHandoff(input, {
      handoffKind: 'N7ToN8Handoff',
      payload: handoffPayload,
      requiredRefs: [
        candidateSetRef,
        feedback.failed_candidate_ref,
        questionRef,
        contractRef,
        answerabilityPlanRef,
        decisionRef,
        debateAdmission.ref,
      ],
      residualRiskRefs: loaded.run.accepted_risk_refs,
      sourceAuthorityHash: contractHash,
      sourceAuthorityRef: contractRef,
      sourceGateResultHash: gateResultHash,
      upstreamLineageHash: canonicalHash({
        n8_feedback_hash: payload.input_mode === 'feedback_from_n8' ? payload.n8_feedback_hash : null,
        previous_n7_handoff_hash: feedback.previous_n7_handoff_hash,
        readmission: true,
      }),
      warningCodes: warnings.map((warning) => warning.code),
    });
    const handoffHash = canonicalHash(handoff);
    return this.persistAdmittedResult(input, hashContext, {
      additionalAuthorityRefs: [decisionRef, questionRef, answerabilityPlanRef],
      authorityHash: contractHash,
      authorityRef: contractRef,
      blockers: [],
      failureClass: null,
      gateStatus: 'admitted_with_warnings',
      handoff,
      handoffHash,
      routeDecision: 'invoke_next',
      sourceRef: candidateSetRef,
      targetRef: contractRef,
      tracePhase: 'T-107 N7 N8 gate readmission',
      tracePayload: {
        debate_admission_hash: debateAdmission.hash,
        feedback_hash: payload.input_mode === 'feedback_from_n8' ? payload.n8_feedback_hash : null,
        previous_n7_handoff_hash: feedback.previous_n7_handoff_hash,
      },
      runtimeContextProjection: {
        build: ({ handoffRef }) => {
          if (!handoffRef) {
            throw new AppError(500, 'INTERNAL_ERROR', 'N7-to-N8 projection requires a persisted N7 handoff ref.');
          }
          return this.buildN7ToN8TopicQuestionContractContextProjection({
            request: input,
            frozenPayload: payload,
            handoffPayload: handoffPayload as TopicSelectionV1bN7ToN8HandoffPayload,
            handoffRef,
            handoffHash,
            support,
          });
        },
      },
      transitionKey: 'topic-selection.v1b.harness.n7-topic-question-contract-readmission',
      warnings,
    }, {
      writeAuthority: async () => {},
    });
  }

  private async assertN8QuestionCheckpoint(loaded: N8LoadedContext) {
    const frame = await this.runnerDependencies.topicQuestionRepository!.findQuestionFrameById(loaded.candidate.question_frame_id);
    if (!frame) throw new AppError(409, 'VERSION_CONFLICT', 'Current N7 question frame is missing.');
    return this.runnerDependencies.researchCheckpointService!.assertQuestionContractTransitionAllowed({
      contract: loaded.contract, question: loaded.question, candidate: loaded.candidate, question_frame: frame,
      human_review_triggers: loaded.selectionDecision.human_review_triggers,
      answerability_plan: loaded.answerabilityPlan, evidence_refs: loaded.evidenceRefs,
      boundary_refs: loaded.boundaryRefs, assumption_refs: loaded.assumptionRefs,
      falsification_conditions: loaded.falsificationConditions,
    });
  }

  private async runN8AssessTopicValue(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    hashContext: HashContext,
  ): Promise<TopicSelectionV1bWorkflowHarnessRunResult> {
    const dependencyBlocker = this.runnerDependencyBlocker(input.node_id);
    if (dependencyBlocker) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: dependencyBlocker.code,
        message: dependencyBlocker.message,
      });
    }
    const payload = parseN8Payload(input.frozen_input.payload);
    if (!payload.ok) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: payload.code,
        message: payload.message,
      });
    }
    const loaded = await this.loadN8Context(input, payload.value);
    if (!loaded.ok) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: loaded.code,
        message: loaded.message,
      });
    }
    const lineageBlocker = this.n8LineageBlocker(payload.value, loaded.value);
    if (lineageBlocker) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: lineageBlocker.code,
        message: lineageBlocker.message,
      });
    }
    const contractRef = buildRef(
      'topic_question_contract',
      loaded.value.contract.topic_question_contract_id,
      loaded.value.contract.title_card_id,
      loaded.value.contract.version,
    );
    try {
      await this.assertN8QuestionCheckpoint(loaded.value);
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: error.errorCode === 'VERSION_CONFLICT'
          ? 'N8_QUESTION_CHECKPOINT_STALE'
          : 'N8_QUESTION_CHECKPOINT_NOT_ADVANCED',
        message: error.message,
      });
    }
    const draftResolution = await this.resolveN8DraftPayload(input, payload.value);
    if (!draftResolution.ok) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: draftResolution.code,
        message: draftResolution.message,
      });
    }
    const draftBlocker = this.n8DraftGateBlocker(draftResolution.value, loaded.value);
    if (draftBlocker) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: draftBlocker.code,
        message: draftBlocker.message,
      });
    }
    let valueAdmission: N8ValueAdmissionProjectionV2;
    try { valueAdmission = await this.issueN8ValueAdmission(input, draftResolution.value); }
    catch (error) {
      if (!(error instanceof AppError)) throw error;
      return this.persistBlockedResult(input, hashContext, { blockerCode: 'N8_VALUE_SOURCE_INVALID', message: error.message });
    }
    // T-123 Phase 3 (D2/DP-3.2): deterministic debate triggers. The harness does trigger
    // DETECTION + the N6-isomorphic loopback gate; the bounded-debate EXECUTION (the 4-role
    // re-assessment that produces a better draft) is caller-side (the v1b N8 debate runtime),
    // exactly as v1c N2 runs its debate caller-side before its gate. On a first pass that hits
    // T1/T3 we loop back to N7 for debate admission; on any non-first-pass the trigger is
    // downgraded to a warning (DP-3.2 anti-oscillation). D-30 (2026-07-07): an explicit
    // operator_debate_request arms the SAME loopback as a third trigger source (T-OP) — same
    // first-pass guard, same downgrade-to-warning on re-entry, so an operator cannot loop either.
    // The thresholds themselves are advisory routing heuristics per D-30 (the former DP-3.3
    // provisional product tripwire + sign-off requirement are retired).
    const debateAdmission = await this.resolveN8DebateAdmission(payload.value);
    if (!debateAdmission.ok) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: debateAdmission.code,
        message: debateAdmission.message,
      });
    }
    const debateThresholds = this.getNodePolicy('topic-selection.v1b.assess-topic-value.v1').debate_trigger_thresholds ?? null;
    const operatorDebateRequest = input.operator_debate_request ?? null;
    const debateTriggers = [
      ...computeTopicSelectionV1bN8DebateTriggers(draftResolution.value.draft, debateThresholds),
      ...(operatorDebateRequest ? [{
        code: 'N8_OPERATOR_FORCED_DEBATE_TRIGGER',
        message: `Operator requested bounded debate re-assessment (requested_by=${operatorDebateRequest.requested_by}): ${operatorDebateRequest.reason}`,
      }] : []),
    ];
    // Anti-loop: only the EXPLICIT first-pass marker arms the loopback. A missing/unknown
    // input_mode (stale/older-schema/hand-built admission) falls through to warnings, never
    // re-arming an N8<->N7 oscillation. The intended feedback re-entry carries 'feedback_from_n8'.
    const firstPass = debateAdmission.value.input_mode === 'initial_from_n6';
    if (debateTriggers.length > 0 && firstPass) {
      return this.persistN8DebateLoopback(input, hashContext, payload.value, draftResolution.value, debateTriggers);
    }
    const postDebateTriggerWarnings = firstPass ? [] : debateTriggers;

    const now = this.now();
    const runId = this.idFactory('assess_topic_value_run');
    const snapshotId = this.idFactory('topic_value_input_snapshot');
    const assessmentId = this.idFactory('topic_value_assessment');
    const memoId = this.idFactory('value_reasoning_memo');
    const titleCardId = loaded.value.contract.title_card_id;
    const questionRef = buildRef('topic_question', loaded.value.question.topic_question_id, titleCardId);
    const answerabilityPlanRef = buildRef(
      'topic_question_answerability_plan',
      loaded.value.answerabilityPlan.topic_question_answerability_plan_id,
      titleCardId,
    );
    const researchSliceRef = buildRef(
      'research_slice',
      loaded.value.researchSlice.research_slice_id,
      titleCardId,
      loaded.value.researchSlice.slice_version,
    );
    const selectionDecisionRef = buildRef(
      'topic_question_selection_decision',
      loaded.value.selectionDecision.topic_question_selection_decision_id,
      titleCardId,
    );
    const assessmentRef = buildRef('topic_value_assessment', assessmentId, titleCardId);
    const memoRef = buildRef('value_reasoning_memo', memoId, titleCardId);
    const baseArtifactRefs = uniqueRefs([
      ...draftResolution.value.artifactRefs,
      payload.value.n8_debate_admission_ref,
      payload.value.candidate_grouping_ref,
    ]);
    const snapshot: TopicSelectionTopicValueAssessmentInputSnapshotRecord = {
      topic_value_input_snapshot_id: snapshotId,
      workspace_id: loaded.value.contract.workspace_id ?? null,
      title_card_id: titleCardId,
      topic_question_contract_id: loaded.value.contract.topic_question_contract_id,
      topic_question_id: loaded.value.question.topic_question_id,
      research_slice_id: loaded.value.researchSlice.research_slice_id,
      research_slice_version: loaded.value.researchSlice.slice_version,
      topic_question_ref: questionRef,
      topic_question_contract_ref: contractRef,
      answerability_plan_ref: answerabilityPlanRef,
      research_slice_ref: researchSliceRef,
      validated_need_refs: loaded.value.needRefs.map((record) => record.validated_need_ref),
      evidence_refs: loaded.value.evidenceRefs,
      need_refs: loaded.value.needRefs,
      boundary_refs: loaded.value.boundaryRefs,
      assumption_refs: loaded.value.assumptionRefs,
      falsification_conditions: loaded.value.falsificationConditions,
      accepted_risk_refs: loaded.value.contract.accepted_risk_refs,
      memory_suggestion_refs: loaded.value.researchSlice.memory_suggestion_refs,
      recheck_request_refs: loaded.value.researchSlice.recheck_request_refs,
      question_contract: loaded.value.contract,
      answerability_plan: loaded.value.answerabilityPlan,
      research_slice_snapshot: n8ResearchSliceSnapshot(loaded.value.researchSlice),
      snapshot_hash: canonicalHash({
        answerability_plan_hash: payload.value.answerability_plan_hash,
        contract_hash: payload.value.topic_question_contract_hash,
        evidence_ref_count: loaded.value.evidenceRefs.length,
        n7_handoff_hash: payload.value.n7_handoff_hash,
        research_slice_hash: payload.value.selected_research_slice_hash,
      }),
      control_plane_input_snapshot_id: null,
      created_at: now,
    };
    const riskFindings = await new TopicSelectionRiskFindingService(this.controlPlane).recordN8FindingsV2({
      workspace_id: loaded.value.contract.workspace_id, title_card_id: titleCardId,
      source_snapshot_ref: buildRef('topic_value_input_snapshot', snapshotId, titleCardId),
      source_snapshot_hash: snapshot.snapshot_hash, source_ref: contractRef,
      draft: draftResolution.value.draft, projection: valueAdmission, created_by: 'system',
    });
    const riskFindingRefs = riskFindings.map((finding) => finding.ref);
    const artifactRefs = uniqueRefs([...baseArtifactRefs, ...riskFindingRefs]);
    const memo: TopicSelectionValueReasoningMemoRecord = {
      ...draftResolution.value.draft.reasoning_memo,
      value_reasoning_memo_id: memoId,
      workspace_id: loaded.value.contract.workspace_id ?? null,
      title_card_id: titleCardId,
      topic_value_assessment_id: assessmentId,
      topic_question_contract_id: loaded.value.contract.topic_question_contract_id,
      created_by_workflow_run_id: input.workflow_run_id,
      artifact_refs: artifactRefs,
      risk_finding_refs: riskFindingRefs,
      created_at: now,
    };
    const assessment: TopicSelectionTopicValueAssessmentRecord = {
      topic_value_assessment_id: assessmentId,
      workspace_id: loaded.value.contract.workspace_id ?? null,
      title_card_id: titleCardId,
      topic_question_id: loaded.value.question.topic_question_id,
      topic_question_contract_id: loaded.value.contract.topic_question_contract_id,
      research_record_id: this.idFactory('topic_value_research_record'),
      source_research_slice_id: loaded.value.researchSlice.research_slice_id,
      source_research_slice_version: loaded.value.researchSlice.slice_version,
      assess_topic_value_run_id: runId,
      topic_value_input_snapshot_id: snapshotId,
      value_reasoning_memo_id: memoId,
      active_disposition_decision_id: null,
      readiness_status: draftResolution.value.draft.readiness_status,
      freshness_status: 'current',
      strongest_claim_if_success: draftResolution.value.draft.strongest_claim_if_success,
      fallback_claim_if_success: draftResolution.value.draft.fallback_claim_if_success ?? null,
      hard_gates: draftResolution.value.draft.hard_gates,
      dimension_scores: draftResolution.value.draft.dimension_scores,
      risk_penalty: draftResolution.value.draft.risk_penalty,
      reviewer_objections: draftResolution.value.draft.reviewer_objections,
      ceiling_case: draftResolution.value.draft.ceiling_case,
      base_case: draftResolution.value.draft.base_case,
      floor_case: draftResolution.value.draft.floor_case,
      legacy_verdict: legacyValueVerdict(draftResolution.value.draft.recommended_disposition),
      total_score: draftResolution.value.draft.total_score,
      value_summary: draftResolution.value.draft.value_summary,
      confidence: draftResolution.value.draft.confidence,
      accepted_risk_refs: draftResolution.value.draft.accepted_risk_refs,
      blocker_refs: draftResolution.value.draft.blocker_refs,
      risk_notes: draftResolution.value.draft.risk_notes,
      trace_snapshot_id: null,
      workflow_run_id: input.workflow_run_id,
      gate_result_id: null,
      transition_attempt_id: null,
      artifact_refs: artifactRefs,
      risk_finding_refs: riskFindingRefs,
      created_at: now,
      updated_at: now,
    };
    const assessmentHash = hashN8ValueAssessmentAuthority(assessment, valueAdmissionBinding(valueAdmission));
    const warnings = uniqueIssues([
      ...this.n8Warnings(
        draftResolution.value.draft,
        loaded.value,
        postDebateTriggerWarnings,
      ),
      ...(riskFindingRefs.length > 0
        ? [warning(
            'N8_MATERIAL_RISK_FINDINGS_RECORDED',
            'N8 recorded advancement-relevant risks as stable findings.',
            riskFindingRefs,
          )]
        : []),
    ]);
    const gateStatus: TopicSelectionV1bWorkflowHarnessGateStatus =
      warnings.length > 0
        ? 'admitted_with_warnings'
        : 'admitted';
    const gateResultHash = this.outcomeGateResultHash(input, hashContext, {
      authorityHash: assessmentHash,
      blockerCodes: [],
      gateStatus,
      routeDecision: 'invoke_next',
      warningCodes: warnings.map((warning) => warning.code),
    });
    const handoffPayload: TopicSelectionV1bWorkflowHarnessHandoffPayload = {
      value_admission: valueAdmissionBinding(valueAdmission),
      topic_value_assessment_ref: assessmentRef,
      topic_value_assessment_hash: assessmentHash,
      topic_question_contract_ref: contractRef,
      topic_question_contract_hash: payload.value.topic_question_contract_hash,
      value_reasoning_memo_ref: memoRef,
      value_reasoning_memo_hash: hashN8ValueReasoningMemoAuthority(memo, valueAdmissionBinding(valueAdmission)),
      recommended_disposition: draftResolution.value.draft.recommended_disposition,
    };
    const handoff = buildHandoff(input, {
      handoffKind: 'N8ToN9Handoff',
      payload: handoffPayload,
      requiredRefs: [assessmentRef, contractRef],
      residualRiskRefs: uniqueRefs([...assessment.accepted_risk_refs, ...riskFindingRefs]),
      sourceAuthorityHash: assessmentHash,
      sourceAuthorityRef: assessmentRef,
      sourceGateResultHash: gateResultHash,
      upstreamLineageHash: canonicalHash({
        draft_hash: draftResolution.value.draftHash,
        n7_handoff_hash: payload.value.n7_handoff_hash,
        topic_question_contract_hash: payload.value.topic_question_contract_hash,
      }),
      warningCodes: warnings.map((warning) => warning.code),
    });
    const handoffHash = canonicalHash(handoff);
    return this.persistAdmittedResult(input, hashContext, {
      valueAdmission, valueSourceRequest: JSON.parse(JSON.stringify(input)) as TopicSelectionV1bWorkflowHarnessRunRequest,
      acceptedRiskRefs: assessment.accepted_risk_refs,
      additionalAuthorityRefs: [
        buildRef('assess_topic_value_run', runId, titleCardId),
        buildRef('topic_value_input_snapshot', snapshotId, titleCardId),
        memoRef,
      ],
      authorityHash: assessmentHash,
      authorityRef: assessmentRef,
      blockers: [],
      failureClass: null,
      gateStatus,
      handoff,
      handoffHash,
      routeDecision: 'invoke_next',
      sourceRef: contractRef,
      targetRef: assessmentRef,
      tracePhase: 'T-107 v1b N8 topic value assessment runner',
      tracePayload: {
        draft_hash: draftResolution.value.draftHash,
        recommended_disposition: draftResolution.value.draft.recommended_disposition,
        topic_value_assessment_hash: assessmentHash,
        value_reasoning_memo_hash: hashN8ValueReasoningMemoAuthority(memo, valueAdmissionBinding(valueAdmission)),
      },
      transitionKey: 'topic-selection.v1b.harness.n8-topic-value-assessment',
      warnings,
    }, {
      writeAuthority: async (prepared) => {
        const persistedArtifactRefs = uniqueRefs([...artifactRefs, prepared.handoffRef]);
        await this.runnerDependencies.valueAssessmentRepository!.createAssessmentWithMemo({
          assess_topic_value_run: {
            assess_topic_value_run_id: runId,
            workspace_id: loaded.value.contract.workspace_id ?? null,
            title_card_id: titleCardId,
            topic_question_contract_id: loaded.value.contract.topic_question_contract_id,
            topic_question_id: loaded.value.question.topic_question_id,
            research_slice_id: loaded.value.researchSlice.research_slice_id,
            research_slice_version: loaded.value.researchSlice.slice_version,
            topic_value_assessment_id: assessmentId,
            value_reasoning_memo_id: memoId,
            status: 'succeeded',
            triggered_by: input.created_by ?? 'system',
            topic_question_ref: questionRef,
            topic_question_contract_ref: contractRef,
            answerability_plan_ref: answerabilityPlanRef,
            research_slice_ref: researchSliceRef,
            selection_decision_ref: selectionDecisionRef,
            validated_need_refs: snapshot.validated_need_refs,
            evidence_refs: loaded.value.evidenceRefs.map((record) => record.evidence_ref),
            accepted_risk_refs: assessment.accepted_risk_refs,
            memory_suggestion_refs: snapshot.memory_suggestion_refs,
            recheck_request_refs: snapshot.recheck_request_refs,
            workflow_profile_key: draftResolution.value.semanticArtifact.profile_id,
            workflow_profile_version: input.policy_version,
            provider_id: null,
            model_id: null,
            prompt_template_id: valueAdmission.prompt_identity.template_id,
            prompt_template_version: valueAdmission.prompt_identity.template_version,
            topic_value_input_snapshot_id: snapshotId,
            input_snapshot_id: prepared.inputSnapshot.input_snapshot_id,
            workflow_run_id: input.workflow_run_id,
            gate_result_id: prepared.gate.readiness_gate_result_id,
            transition_attempt_id: null,
            artifact_refs: persistedArtifactRefs,
            quality_flags: n8QualityFlags(draftResolution.value.draft),
            failure_reason: null,
            created_at: now,
            updated_at: now,
          },
          topic_value_input_snapshot: {
            ...snapshot,
            control_plane_input_snapshot_id: prepared.inputSnapshot.input_snapshot_id,
          },
          topic_value_assessment: {
            ...assessment,
            gate_result_id: prepared.gate.readiness_gate_result_id,
            artifact_refs: persistedArtifactRefs,
          },
          value_reasoning_memo: {
            ...memo,
            artifact_refs: persistedArtifactRefs,
          },
          evidence_refs: this.buildN8ValueEvidenceRefs({
            assessmentId,
            contractId: loaded.value.contract.topic_question_contract_id,
            evidenceRefs: loaded.value.evidenceRefs,
            titleCardId,
            workspaceId: loaded.value.contract.workspace_id ?? null,
          }),
        });
      },
    });
  }

  private async runN9DecideValueDisposition(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    hashContext: HashContext,
  ): Promise<TopicSelectionV1bWorkflowHarnessRunResult> {
    const dependencyBlocker = this.runnerDependencyBlocker(input.node_id);
    if (dependencyBlocker) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: dependencyBlocker.code,
        message: dependencyBlocker.message,
      });
    }
    const payload = parseN9Payload(input.frozen_input.payload);
    if (!payload.ok) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: payload.code,
        message: payload.message,
      });
    }
    const loaded = await this.loadN9Context(input, payload.value);
    if (!loaded.ok) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: loaded.code,
        message: loaded.message,
      });
    }
    const lineageBlocker = this.n9LineageBlocker(payload.value, loaded.value);
    if (lineageBlocker) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: lineageBlocker.code,
        message: lineageBlocker.message,
      });
    }

    const now = this.now();
    const decisionId = this.idFactory('value_disposition_decision');
    const decisionRef = buildRef('value_disposition_decision', decisionId, loaded.value.assessment.title_card_id);
    const assessmentRef = buildRef(
      'topic_value_assessment',
      loaded.value.assessment.topic_value_assessment_id,
      loaded.value.assessment.title_card_id,
    );
    const memoRef = buildRef(
      'value_reasoning_memo',
      loaded.value.memo.value_reasoning_memo_id,
      loaded.value.memo.title_card_id,
    );
    const disposition = payload.value.recommended_disposition;
    const advanceBlocker = disposition === 'advance_to_package'
      ? this.n9AdvanceBlocker(loaded.value)
      : {
        code: 'N9_NON_ADVANCE_DISPOSITION',
        message: `N9 disposition ${disposition} does not advance to package creation.`,
      };
    const decisionWithoutDraft: Omit<TopicSelectionValueDispositionDecisionRecord, 'package_draft_input'> = {
      value_disposition_decision_id: decisionId,
      workspace_id: loaded.value.assessment.workspace_id ?? null,
      title_card_id: loaded.value.assessment.title_card_id,
      topic_value_assessment_id: loaded.value.assessment.topic_value_assessment_id,
      topic_question_contract_id: loaded.value.assessment.topic_question_contract_id,
      value_reasoning_memo_id: loaded.value.memo.value_reasoning_memo_id,
      decision: disposition,
      decided_by: input.created_by ?? 'system',
      decision_rationale: loaded.value.memo.disposition_bridge,
      required_actions: advanceBlocker ? [advanceBlocker.code] : [],
      loopback_target_ref: advanceBlocker ? this.n9LoopbackTargetRef(disposition, loaded.value) : null,
      blocking_contexts: advanceBlocker ? [{
        code: advanceBlocker.code,
        message: advanceBlocker.message,
        recommended_disposition: disposition,
      }] : [],
      accepted_risk_refs: loaded.value.assessment.accepted_risk_refs,
      blocker_refs: loaded.value.assessment.blocker_refs,
      output_topic_package_id: null,
      status: disposition === 'recheck_evidence_or_search' ? 'recheck_required' : 'active',
      is_current: true,
      input_snapshot_id: null,
      workflow_run_id: input.workflow_run_id,
      gate_result_id: null,
      transition_attempt_id: null,
      artifact_refs: uniqueRefs([
        input.frozen_input.source_refs.find((ref) => ref.ref_type === 'artifact_ref'),
        ...topicSelectionRiskFindingRefs(loaded.value.assessment.artifact_refs),
      ]),
      risk_finding_refs: topicSelectionRiskFindingRefs(loaded.value.assessment.artifact_refs),
      created_at: now,
    };
    const packageDraftInput = advanceBlocker ? null : this.buildN9PackageDraftInput({
      decision: decisionWithoutDraft,
      loaded: loaded.value,
      memoRef,
      decisionRef,
    });
    const decision: TopicSelectionValueDispositionDecisionRecord = {
      ...decisionWithoutDraft,
      package_draft_input: packageDraftInput,
    };
    const decisionHash = hashN9DispositionAuthority(decision);
    const warnings = this.n9Warnings(decision, loaded.value);
    if (advanceBlocker && disposition === 'refine_question') {
      const gateBlocker = blocker(advanceBlocker.code, advanceBlocker.message, [assessmentRef, memoRef]);
      const gateResultHash = this.outcomeGateResultHash(input, hashContext, {
        authorityHash: decisionHash,
        blockerCodes: [gateBlocker.code],
        gateStatus: 'terminal_no_advance',
        routeDecision: 'loopback',
        warningCodes: warnings.map((warning) => warning.code),
      });
      const handoffPayload: TopicSelectionV1bWorkflowHarnessHandoffPayload = {
        value_disposition_ref: decisionRef,
        value_disposition_hash: decisionHash,
        topic_value_assessment_ref: assessmentRef,
        topic_value_assessment_hash: payload.value.topic_value_assessment_hash,
        previous_topic_question_contract_ref: payload.value.topic_question_contract_ref,
        previous_topic_question_contract_hash: payload.value.topic_question_contract_hash,
      };
      const handoff = buildHandoff(input, {
        handoffKind: 'N9ToN7RefinementHandoff',
        payload: handoffPayload,
        requiredRefs: [
          decisionRef,
          assessmentRef,
          payload.value.topic_question_contract_ref,
        ],
        residualRiskRefs: uniqueRefs([
          ...decision.accepted_risk_refs,
          ...topicSelectionRiskFindingRefs(decision.artifact_refs),
        ]),
        sourceAuthorityHash: decisionHash,
        sourceAuthorityRef: decisionRef,
        sourceGateResultHash: gateResultHash,
        upstreamLineageHash: canonicalHash({
          n8_handoff_hash: payload.value.n8_handoff_hash,
          topic_question_contract_hash: payload.value.topic_question_contract_hash,
          topic_value_assessment_hash: payload.value.topic_value_assessment_hash,
          value_reasoning_memo_hash: payload.value.value_reasoning_memo_hash,
        }),
        warningCodes: warnings.map((warning) => warning.code),
      });
      return this.persistAdmittedResult(input, hashContext, {
        acceptedRiskRefs: decision.accepted_risk_refs,
        authorityHash: decisionHash,
        authorityRef: decisionRef,
        blockers: [gateBlocker],
        errorCode: advanceBlocker.code,
        errorMessage: advanceBlocker.message,
        failureClass: 'terminal_no_advance',
        gateStatus: 'terminal_no_advance',
        handoff,
        handoffHash: canonicalHash(handoff),
        routeDecision: 'loopback',
        sourceRef: assessmentRef,
        targetRef: decisionRef,
        tracePhase: 'T-148 v1b N9 refine-question recovery decision',
        tracePayload: {
          disposition,
          disposition_hash: decisionHash,
          n8_handoff_hash: payload.value.n8_handoff_hash,
        },
        transitionKey: 'topic-selection.v1b.harness.n9-refine-question-recovery',
        warnings,
      }, {
        writeAuthority: async (prepared) => {
          await this.runnerDependencies.valueAssessmentRepository!.createDispositionDecision({
            decision: {
              ...decision,
              input_snapshot_id: prepared.inputSnapshot.input_snapshot_id,
              gate_result_id: prepared.gate.readiness_gate_result_id,
            },
            topic_value_assessment_patch: {
              active_disposition_decision_id: decisionId,
              updated_at: now,
            },
          });
        },
      });
    }
    if (advanceBlocker) {
      const gateBlocker = blocker(advanceBlocker.code, advanceBlocker.message, [assessmentRef, memoRef]);
      return this.persistAdmittedResult(input, hashContext, {
        acceptedRiskRefs: decision.accepted_risk_refs,
        authorityHash: decisionHash,
        authorityRef: decisionRef,
        blockers: [gateBlocker],
        errorCode: advanceBlocker.code,
        errorMessage: advanceBlocker.message,
        failureClass: 'terminal_no_advance',
        gateStatus: 'terminal_no_advance',
        handoff: null,
        handoffHash: null,
        routeDecision: 'blocked',
        sourceRef: assessmentRef,
        targetRef: decisionRef,
        tracePhase: 'T-107 v1b N9 value disposition terminal decision',
        tracePayload: {
          disposition,
          disposition_hash: decisionHash,
          n8_handoff_hash: payload.value.n8_handoff_hash,
        },
        transitionKey: 'topic-selection.v1b.harness.n9-value-disposition-terminal',
        warnings,
      }, {
        writeAuthority: async (prepared) => {
          await this.runnerDependencies.valueAssessmentRepository!.createDispositionDecision({
            decision: {
              ...decision,
              input_snapshot_id: prepared.inputSnapshot.input_snapshot_id,
              gate_result_id: prepared.gate.readiness_gate_result_id,
            },
            topic_value_assessment_patch: {
              active_disposition_decision_id: decisionId,
              updated_at: now,
            },
          });
        },
      });
    }

    const gateStatus: TopicSelectionV1bWorkflowHarnessGateStatus = warnings.length > 0 ? 'admitted_with_warnings' : 'admitted';
    const gateResultHash = this.outcomeGateResultHash(input, hashContext, {
      authorityHash: decisionHash,
      blockerCodes: [],
      gateStatus,
      routeDecision: 'invoke_next',
      warningCodes: warnings.map((warning) => warning.code),
    });
    const handoffPayload: TopicSelectionV1bWorkflowHarnessHandoffPayload = {
      value_disposition_ref: decisionRef,
      value_disposition_hash: decisionHash,
      advance_disposition: true,
      value_admission: valueAdmissionBinding(loaded.value.valueAdmission),
      topic_value_assessment_ref: assessmentRef,
      topic_value_assessment_hash: payload.value.topic_value_assessment_hash,
    };
    const handoff = buildHandoff(input, {
      handoffKind: 'N9ToN10Handoff',
      payload: handoffPayload,
      requiredRefs: [decisionRef, assessmentRef],
      residualRiskRefs: uniqueRefs([
        ...decision.accepted_risk_refs,
        ...topicSelectionRiskFindingRefs(decision.artifact_refs),
      ]),
      sourceAuthorityHash: decisionHash,
      sourceAuthorityRef: decisionRef,
      sourceGateResultHash: gateResultHash,
      upstreamLineageHash: canonicalHash({
        n8_handoff_hash: payload.value.n8_handoff_hash,
        topic_value_assessment_hash: payload.value.topic_value_assessment_hash,
        value_reasoning_memo_hash: payload.value.value_reasoning_memo_hash,
      }),
      warningCodes: warnings.map((warning) => warning.code),
    });
    return this.persistAdmittedResult(input, hashContext, {
      acceptedRiskRefs: decision.accepted_risk_refs,
      authorityHash: decisionHash,
      authorityRef: decisionRef,
      blockers: [],
      failureClass: null,
      gateStatus,
      handoff,
      handoffHash: canonicalHash(handoff),
      routeDecision: 'invoke_next',
      sourceRef: assessmentRef,
      targetRef: decisionRef,
      tracePhase: 'T-107 v1b N9 value disposition advance decision',
      tracePayload: {
        disposition,
        disposition_hash: decisionHash,
        n8_handoff_hash: payload.value.n8_handoff_hash,
      },
      transitionKey: 'topic-selection.v1b.harness.n9-value-disposition',
      warnings,
    }, {
      writeAuthority: async (prepared) => {
        await this.runnerDependencies.valueAssessmentRepository!.createDispositionDecision({
          decision: {
            ...decision,
            input_snapshot_id: prepared.inputSnapshot.input_snapshot_id,
            gate_result_id: prepared.gate.readiness_gate_result_id,
          },
          topic_value_assessment_patch: {
            active_disposition_decision_id: decisionId,
            updated_at: now,
          },
        });
      },
    });
  }

  private async runN10CreateDraftTopicPackage(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    hashContext: HashContext,
  ): Promise<TopicSelectionV1bWorkflowHarnessRunResult> {
    const dependencyBlocker = this.runnerDependencyBlocker(input.node_id);
    if (dependencyBlocker) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: dependencyBlocker.code,
        message: dependencyBlocker.message,
      });
    }
    const payload = parseN10Payload(input.frozen_input.payload);
    if (!payload.ok) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: payload.code,
        message: payload.message,
      });
    }
    const loaded = await this.loadN10Context(input, payload.value);
    if (!loaded.ok) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: loaded.code,
        message: loaded.message,
      });
    }
    const lineageBlocker = this.n10LineageBlocker(payload.value, loaded.value);
    if (lineageBlocker) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: lineageBlocker.code,
        message: lineageBlocker.message,
      });
    }
    const existing = await this.runnerDependencies.topicPackageRepository!
      .findPackageByValueDispositionDecisionId(loaded.value.decision.value_disposition_decision_id);
    if (existing) {
      const packageRef = buildRef('topic_package', existing.topic_package_id, existing.title_card_id, existing.package_version);
      const packageHash = hashN10PackageAuthority(existing);
      const existingBundle = await this.runnerDependencies.topicPackageRepository!
        .findV1cInputBundleByPackageId(existing.topic_package_id);
      if (!existingBundle) {
        return this.persistBlockedResult(input, hashContext, {
          blockerCode: 'N10_EXISTING_V1C_BUNDLE_MISSING',
          message: 'N10 existing package is missing its v1c input bundle authority.',
        });
      }
      const v1cInputBundleRef = buildRef(
        'v1b_to_v1c_input_bundle',
        existingBundle.v1b_to_v1c_input_bundle_id,
        existingBundle.title_card_id,
      );
      const v1cInputBundleHash = hashN10V1cInputBundleAuthority(existingBundle);
      const gateWarning = warning('N10_PACKAGE_EXISTING_RETURNED', 'N10 returned the existing package for this disposition decision.', [packageRef]);
      const gateResultHash = this.outcomeGateResultHash(input, hashContext, {
        authorityHash: packageHash,
        blockerCodes: [],
        gateStatus: 'admitted_with_warnings',
        routeDecision: 'invoke_next',
        warningCodes: [gateWarning.code],
      });
      const handoffPayload: TopicSelectionV1bWorkflowHarnessHandoffPayload = {
        draft_topic_package_ref: packageRef,
        draft_topic_package_hash: packageHash,
        value_disposition_ref: payload.value.value_disposition_ref,
        value_disposition_hash: payload.value.value_disposition_hash,
        v1c_input_bundle_ref: v1cInputBundleRef,
        v1c_input_bundle_hash: v1cInputBundleHash,
      };
      const handoff = buildHandoff(input, {
        handoffKind: 'N10ToN11Handoff',
        payload: handoffPayload,
        requiredRefs: [packageRef, payload.value.value_disposition_ref],
        residualRiskRefs: uniqueRefs([
          ...existing.accepted_risk_refs,
          ...topicSelectionRiskFindingRefs(existing.artifact_refs),
        ]),
        sourceAuthorityHash: packageHash,
        sourceAuthorityRef: packageRef,
        sourceGateResultHash: gateResultHash,
        upstreamLineageHash: canonicalHash({
          existing_package: true,
          n9_handoff_hash: payload.value.n9_handoff_hash,
          value_disposition_hash: payload.value.value_disposition_hash,
        }),
        warningCodes: [gateWarning.code],
      });
      return this.persistAdmittedResult(input, hashContext, {
        acceptedRiskRefs: existing.accepted_risk_refs,
        authorityHash: packageHash,
        authorityRef: packageRef,
        blockers: [],
        failureClass: null,
        gateStatus: 'admitted_with_warnings',
        handoff,
        handoffHash: canonicalHash(handoff),
        routeDecision: 'invoke_next',
        sourceRef: payload.value.value_disposition_ref,
        targetRef: packageRef,
        tracePhase: 'T-107 v1b N10 existing draft topic package',
        transitionKey: 'topic-selection.v1b.harness.n10-draft-topic-package-existing',
        warnings: [gateWarning],
      }, {
        writeAuthority: async () => {},
      });
    }

    const built = this.buildN10PackagePersistence(input, loaded.value.decision);
    if (!built.ok) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: built.code,
        message: built.message,
      });
    }
    const packageHash = hashN10PackageAuthority(built.value.topicPackage);
    const n10RiskFindingRefs = topicSelectionRiskFindingRefs(built.value.topicPackage.artifact_refs);
    const warnings = uniqueIssues([
      ...n10Warnings(built.value.topicPackage),
      ...(n10RiskFindingRefs.length > 0
        ? [warning(
            'N10_MATERIAL_RISK_FINDINGS_CARRIED_FORWARD',
            'N10 draft package carries material risk findings forward.',
            n10RiskFindingRefs,
          )]
        : []),
    ]);
    const gateStatus: TopicSelectionV1bWorkflowHarnessGateStatus =
      warnings.length > 0 ? 'admitted_with_warnings' : 'admitted';
    const gateResultHash = this.outcomeGateResultHash(input, hashContext, {
      authorityHash: packageHash,
      blockerCodes: [],
      gateStatus,
      routeDecision: 'invoke_next',
      warningCodes: warnings.map((warning) => warning.code),
    });
    const packageRef = built.value.topicPackage.topic_package_ref;
    const v1cInputBundleRef = buildRef(
      'v1b_to_v1c_input_bundle',
      built.value.v1cInputBundle!.v1b_to_v1c_input_bundle_id,
      built.value.topicPackage.title_card_id,
    );
    const v1cInputBundleHash = hashN10V1cInputBundleAuthority(built.value.v1cInputBundle!);
    const handoffPayload: TopicSelectionV1bWorkflowHarnessHandoffPayload = {
      draft_topic_package_ref: packageRef,
      draft_topic_package_hash: packageHash,
      value_disposition_ref: payload.value.value_disposition_ref,
      value_disposition_hash: payload.value.value_disposition_hash,
      v1c_input_bundle_ref: v1cInputBundleRef,
      v1c_input_bundle_hash: v1cInputBundleHash,
    };
    const handoff = buildHandoff(input, {
      handoffKind: 'N10ToN11Handoff',
      payload: handoffPayload,
      requiredRefs: [packageRef, payload.value.value_disposition_ref],
      residualRiskRefs: uniqueRefs([
        ...built.value.topicPackage.accepted_risk_refs,
        ...topicSelectionRiskFindingRefs(built.value.topicPackage.artifact_refs),
      ]),
      sourceAuthorityHash: packageHash,
      sourceAuthorityRef: packageRef,
      sourceGateResultHash: gateResultHash,
      upstreamLineageHash: canonicalHash({
        n9_handoff_hash: payload.value.n9_handoff_hash,
        topic_value_assessment_hash: payload.value.topic_value_assessment_hash,
        value_disposition_hash: payload.value.value_disposition_hash,
      }),
      warningCodes: warnings.map((warning) => warning.code),
    });
    return this.persistAdmittedResult(input, hashContext, {
      acceptedRiskRefs: built.value.topicPackage.accepted_risk_refs,
      additionalAuthorityRefs: uniqueRefs([
        buildRef('package_trace_boundary_check', built.value.traceCheck.package_trace_boundary_check_id, built.value.topicPackage.title_card_id),
        buildRef('topic_package_readiness_assessment', built.value.readiness.package_readiness_assessment_id, built.value.topicPackage.title_card_id),
        built.value.v1cInputBundle
          ? buildRef('v1b_to_v1c_input_bundle', built.value.v1cInputBundle.v1b_to_v1c_input_bundle_id, built.value.topicPackage.title_card_id)
          : null,
      ]),
      authorityHash: packageHash,
      authorityRef: packageRef,
      blockers: [],
      failureClass: null,
      gateStatus,
      handoff,
      handoffHash: canonicalHash(handoff),
      routeDecision: 'invoke_next',
      sourceRef: payload.value.value_disposition_ref,
      targetRef: packageRef,
      tracePhase: 'T-107 v1b N10 draft topic package runner',
      tracePayload: {
        draft_topic_package_hash: packageHash,
        n9_handoff_hash: payload.value.n9_handoff_hash,
        v1c_input_bundle_hash: built.value.v1cInputBundle ? hashN10V1cInputBundleAuthority(built.value.v1cInputBundle) : null,
      },
      transitionKey: 'topic-selection.v1b.harness.n10-draft-topic-package',
      warnings,
    }, {
      writeAuthority: async (prepared) => {
        const artifactRefs = uniqueRefs([
          ...built.value.topicPackage.artifact_refs,
          prepared.handoffRef,
        ]);
        const topicPackage = {
          ...built.value.topicPackage,
          input_snapshot_id: prepared.inputSnapshot.input_snapshot_id,
          gate_result_id: prepared.gate.readiness_gate_result_id,
          artifact_refs: artifactRefs,
        };
        const traceCheck = {
          ...built.value.traceCheck,
          input_snapshot_id: prepared.inputSnapshot.input_snapshot_id,
          gate_result_id: prepared.gate.readiness_gate_result_id,
          artifact_refs: artifactRefs,
        };
        const readiness = {
          ...built.value.readiness,
          input_snapshot_id: prepared.inputSnapshot.input_snapshot_id,
          gate_result_id: prepared.gate.readiness_gate_result_id,
          artifact_refs: artifactRefs,
        };
        const v1cInputBundle = built.value.v1cInputBundle
          ? {
            ...built.value.v1cInputBundle,
            package_snapshot: topicPackage,
            input_snapshot_id: prepared.inputSnapshot.input_snapshot_id,
            gate_result_id: prepared.gate.readiness_gate_result_id,
            artifact_refs: artifactRefs,
          }
          : null;
        await this.runnerDependencies.topicPackageRepository!.createDraftPackageAuthority({
          topic_package: topicPackage,
          package_trace_boundary_check: traceCheck,
          package_readiness_assessment: readiness,
          v1c_input_bundle: v1cInputBundle,
        });
      },
    });
  }

  private async runN11PublishV1cInputBundle(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    hashContext: HashContext,
  ): Promise<TopicSelectionV1bWorkflowHarnessRunResult> {
    const dependencyBlocker = this.runnerDependencyBlocker(input.node_id);
    if (dependencyBlocker) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: dependencyBlocker.code,
        message: dependencyBlocker.message,
      });
    }
    const payload = parseN11Payload(input.frozen_input.payload);
    if (!payload.ok) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: payload.code,
        message: payload.message,
      });
    }
    const loaded = await this.loadN11Context(input, payload.value);
    if (!loaded.ok) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: loaded.code,
        message: loaded.message,
      });
    }
    const lineageBlocker = this.n11LineageBlocker(payload.value, loaded.value);
    if (lineageBlocker) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: lineageBlocker.code,
        message: lineageBlocker.message,
      });
    }
    const bundleRef = buildRef(
      'v1b_to_v1c_input_bundle',
      loaded.value.bundle.v1b_to_v1c_input_bundle_id,
      loaded.value.bundle.title_card_id,
    );
    const packageRef = loaded.value.packageRecord.topic_package_ref;
    const bundleHash = hashN10V1cInputBundleAuthority(loaded.value.bundle);
    const packageHash = hashN10PackageAuthority(loaded.value.packageRecord);
    const riskFindingRefs = topicSelectionRiskFindingRefs(loaded.value.bundle.artifact_refs);
    const warnings = uniqueIssues([
      ...(loaded.value.bundle.accepted_risk_refs.length > 0
        ? [warning('N11_RESIDUAL_RISK_CARRIED_FORWARD', 'N11 v1c input bundle carries residual risk refs.', loaded.value.bundle.accepted_risk_refs)]
        : []),
      ...(loaded.value.bundle.package_snapshot.key_risks.length > 0
        ? [warning('N11_PACKAGE_RISKS_CARRIED_FORWARD', 'N11 v1c input bundle carries package key risks forward.', [loaded.value.bundle.topic_value_assessment_ref])]
        : []),
      ...(riskFindingRefs.length > 0
        ? [warning('N11_MATERIAL_RISK_FINDINGS_CARRIED_FORWARD', 'N11 v1c input bundle carries material risk findings forward.', riskFindingRefs)]
        : []),
    ]);
    const gateStatus: TopicSelectionV1bWorkflowHarnessGateStatus =
      warnings.length > 0 ? 'admitted_with_warnings' : 'admitted';
    const gateResultHash = this.outcomeGateResultHash(input, hashContext, {
      authorityHash: bundleHash,
      blockerCodes: [],
      gateStatus,
      routeDecision: 'stop_v1b_complete',
      warningCodes: warnings.map((warning) => warning.code),
    });
    const handoffPayload: TopicSelectionV1bWorkflowHarnessHandoffPayload = {
      v1c_input_bundle_ref: bundleRef,
      v1c_input_bundle_hash: bundleHash,
      draft_topic_package_ref: packageRef,
      draft_topic_package_hash: packageHash,
    };
    const handoff = buildHandoff(input, {
      handoffKind: 'V1cInputBundle',
      payload: handoffPayload,
      requiredRefs: [bundleRef, packageRef],
      residualRiskRefs: uniqueRefs([...loaded.value.bundle.accepted_risk_refs, ...riskFindingRefs]),
      sourceAuthorityHash: bundleHash,
      sourceAuthorityRef: bundleRef,
      sourceGateResultHash: gateResultHash,
      upstreamLineageHash: canonicalHash({
        draft_topic_package_hash: payload.value.draft_topic_package_hash,
        n10_handoff_hash: payload.value.n10_handoff_hash,
        v1c_input_bundle_hash: payload.value.v1c_input_bundle_hash,
      }),
      warningCodes: warnings.map((warning) => warning.code),
    });
    return this.persistAdmittedResult(input, hashContext, {
      acceptedRiskRefs: loaded.value.bundle.accepted_risk_refs,
      authorityHash: bundleHash,
      authorityRef: bundleRef,
      blockers: [],
      failureClass: null,
      gateStatus,
      handoff,
      handoffHash: canonicalHash(handoff),
      routeDecision: 'stop_v1b_complete',
      sourceRef: packageRef,
      targetRef: bundleRef,
      tracePhase: 'T-107 v1b N11 v1c input bundle publication runner',
      tracePayload: {
        draft_topic_package_hash: packageHash,
        n10_handoff_hash: payload.value.n10_handoff_hash,
        v1c_input_bundle_hash: bundleHash,
      },
      transitionKey: 'topic-selection.v1b.harness.n11-v1c-input-bundle-publication',
      warnings,
    }, {
      writeAuthority: async () => {},
    });
  }

  private async loadN8Context(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    payload: TopicSelectionV1bN8HarnessFrozenInputPayload,
  ): Promise<{ ok: true; value: N8LoadedContext } | { ok: false; code: string; message: string }> {
    const n7Handoff = await this.resolveSourceHandoff(input, 'N7ToN8Handoff', payload.n7_handoff_hash, 'N8');
    if (!n7Handoff.ok) return n7Handoff;
    const topicQuestionRepository = this.runnerDependencies.topicQuestionRepository!;
    const [
      answerabilityPlan,
      assumptionRefs,
      boundaryRefs,
      candidate,
      candidateSet,
      contract,
      evidenceRefs,
      falsificationConditions,
      needRefs,
      question,
      researchSlice,
      selectionDecision,
    ] = await Promise.all([
      topicQuestionRepository.findAnswerabilityPlanById(payload.answerability_plan_ref.ref_id),
      topicQuestionRepository.listAssumptionRefsByContractId(payload.topic_question_contract_ref.ref_id),
      topicQuestionRepository.listBoundaryRefsByContractId(payload.topic_question_contract_ref.ref_id),
      topicQuestionRepository.findCandidateById(payload.active_candidate_ref.ref_id),
      topicQuestionRepository.findCandidateSetById(payload.topic_question_candidate_set_ref.ref_id),
      topicQuestionRepository.findTopicQuestionContractById(payload.topic_question_contract_ref.ref_id),
      topicQuestionRepository.listEvidenceRefsByContractId(payload.topic_question_contract_ref.ref_id),
      topicQuestionRepository.listFalsificationConditionsByContractId(payload.topic_question_contract_ref.ref_id),
      topicQuestionRepository.listNeedRefsByContractId(payload.topic_question_contract_ref.ref_id),
      topicQuestionRepository.findTopicQuestionById(payload.topic_question_ref.ref_id),
      this.runnerDependencies.researchSliceRepository!.findResearchSliceById(payload.selected_research_slice_ref.ref_id),
      topicQuestionRepository.findSelectionDecisionById(payload.trial_ledger_ref.ref_id),
    ]);
    if (
      !answerabilityPlan
      || !candidate
      || !candidateSet
      || !contract
      || !question
      || !researchSlice
      || !selectionDecision
    ) {
      return {
        ok: false,
        code: 'N8_CONTEXT_NOT_FOUND',
        message: 'N8 frozen N7 handoff refs must resolve to persisted TopicQuestionContract context.',
      };
    }
    return {
      ok: true,
      value: {
        answerabilityPlan,
        assumptionRefs,
        boundaryRefs,
        candidate,
        candidateSet,
        contract,
        evidenceRefs,
        falsificationConditions,
        needRefs,
        n7Handoff: n7Handoff.value,
        question,
        researchSlice,
        selectionDecision,
      },
    };
  }

  private n8LineageBlocker(
    payload: TopicSelectionV1bN8HarnessFrozenInputPayload,
    loaded: N8LoadedContext,
  ): { code: string; message: string } | null {
    const handoffPayload = loaded.n7Handoff.payload as TopicSelectionV1bN7ToN8HandoffPayload;
    if (!n8PayloadMatchesN7Handoff(payload, handoffPayload)) {
      return {
        code: 'N8_N7_HANDOFF_PAYLOAD_MISMATCH',
        message: 'N8 frozen payload does not match the persisted N7-to-N8 handoff artifact.',
      };
    }
    if (hashN7TopicQuestionAuthority(loaded.question) !== payload.topic_question_hash) {
      return {
        code: 'N8_TOPIC_QUESTION_HASH_MISMATCH',
        message: 'N8 topic question hash does not match persisted TopicQuestion authority.',
      };
    }
    if (hashN7ContractAuthority(loaded.contract) !== payload.topic_question_contract_hash) {
      return {
        code: 'N8_TOPIC_QUESTION_CONTRACT_HASH_MISMATCH',
        message: 'N8 contract hash does not match persisted TopicQuestionContract authority.',
      };
    }
    if (hashN7AnswerabilityPlanAuthority(loaded.answerabilityPlan) !== payload.answerability_plan_hash) {
      return {
        code: 'N8_ANSWERABILITY_PLAN_HASH_MISMATCH',
        message: 'N8 answerability plan hash does not match persisted plan authority.',
      };
    }
    if (loaded.candidate.topic_question_candidate_id !== payload.active_candidate_ref.ref_id) {
      return {
        code: 'N8_ACTIVE_CANDIDATE_REF_MISMATCH',
        message: 'N8 active candidate ref does not match the persisted candidate authority.',
      };
    }
    if (
      loaded.researchSlice.research_slice_id !== payload.selected_research_slice_ref.ref_id
      || loaded.researchSlice.slice_version !== (payload.selected_research_slice_ref.version_id ?? loaded.researchSlice.slice_version)
    ) {
      return {
        code: 'N8_RESEARCH_SLICE_HASH_MISMATCH',
        message: 'N8 selected ResearchSlice ref does not match persisted slice authority.',
      };
    }
    if (
      loaded.contract.topic_question_id !== loaded.question.topic_question_id
      || loaded.contract.answerability_plan_id !== loaded.answerabilityPlan.topic_question_answerability_plan_id
      || loaded.contract.source_candidate_id !== loaded.candidate.topic_question_candidate_id
      || loaded.contract.selection_decision_id !== loaded.selectionDecision.topic_question_selection_decision_id
    ) {
      return {
        code: 'N8_CONTRACT_LINEAGE_MISMATCH',
        message: 'N8 loaded TopicQuestionContract lineage does not match the frozen N7 materialization.',
      };
    }
    return null;
  }

  private async verifyN8RuntimeVerifiedDraftAuditArtifact(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    artifact: TopicSelectionV1bWorkflowHarnessSemanticSupportArtifactRef,
  ): Promise<{ ok: true } | { ok: false; code: string; message: string }> {
    if (artifact.execution_mode === 'codex_cli' && !await this.n8ValueAssessmentRuntime.hasCliGenerationReceipt(input, artifact)) {
      return n8RuntimeAuditDrift('CLI draft must match its protected runtime generation receipt.');
    }
    if (
      !artifact.runtime_audit_ref
      || artifact.runtime_audit_ref.ref_type !== 'artifact_ref'
      || !refsEqual(artifact.provenance_ref, artifact.runtime_audit_ref)
    ) {
      return n8RuntimeAuditDrift('N8 runtime value draft provenance must point to its audit artifact_ref.');
    }
    const auditArtifact = await this.controlPlane.getArtifactRef(artifact.runtime_audit_ref.ref_id);
    if (
      !auditArtifact
      || auditArtifact.artifact_kind !== 'diagnostic'
      || auditArtifact.checksum !== artifact.runtime_audit_hash
      || auditArtifact.workflow_run_id !== input.workflow_run_id
    ) {
      return n8RuntimeAuditDrift('N8 runtime value draft audit artifact is missing or checksum-drifted.');
    }
    const auditPayload = auditArtifact.payload;
    if (!isRecord(auditPayload) || !isRecord(auditPayload.provenance)) {
      return n8RuntimeAuditDrift('N8 runtime value draft audit payload is not a valid invocation audit snapshot.');
    }
    const provenance = auditPayload.provenance;
    const expectedSourceKind = artifact.execution_mode === 'mocked_llm' ? 'mock_fixture' : artifact.execution_mode === 'codex_cli' ? 'codex_cli_response' : 'codex_response';
    if (
      auditPayload.node_id !== input.node_id
      || auditPayload.workflow_run_id !== input.workflow_run_id
      || auditPayload.node_attempt_id !== input.node_attempt_id
      || auditPayload.status !== 'succeeded'
      || provenance.workflow_run_id !== input.workflow_run_id
      || provenance.node_id !== input.node_id
      || provenance.node_attempt_id !== input.node_attempt_id
      || provenance.execution_mode !== artifact.execution_mode
      || provenance.source_kind !== expectedSourceKind
      || provenance.non_provider !== true
      || provenance.run_mode !== artifact.run_mode
      || provenance.profile_id !== artifact.profile_id
      || provenance.model_option_id !== artifact.model_option_id
      || provenance.output_contract !== artifact.output_contract
      || provenance.prompt_packet_hash !== artifact.prompt_packet_hash
      || provenance.structured_output_hash !== artifact.structured_output_hash
      || provenance.cache_status !== 'not_applicable'
      || provenance.response_reuse_ref !== null
      || provenance.telemetry !== null
    ) {
      return n8RuntimeAuditDrift('N8 runtime value draft audit provenance does not match the draft artifact identity.');
    }
    return { ok: true };
  }

  private async resolveN8ValueAssessmentAdmissionExpectedIdentity(input: {
    input: TopicSelectionV1bWorkflowHarnessRunRequest;
    payload: TopicSelectionV1bN8HarnessFrozenInputPayload;
    draftHash: string;
    semanticArtifact: TopicSelectionV1bWorkflowHarnessSemanticSupportArtifactRef;
    admissionExecutionMode: Extract<TopicSelectionAgentExecutionMode, 'codex_cli' | 'codex_assisted' | 'mocked_llm'>;
  }): Promise<{
    ok: true;
    value: TopicSelectionV1bN8ValueAssessmentAdmissionExpectedIdentity;
  } | { ok: false; code: string; message: string }> {
    try {
      const value = await this.n8ValueAssessmentRuntime.buildAdmissionExpectedIdentity({
        request: input.input,
        frozenPayload: input.payload,
        normalizedPayloadHash: input.draftHash,
        executionMode: input.admissionExecutionMode,
        runMode: input.input.run_mode ?? input.semanticArtifact.run_mode,
        profileId: input.semanticArtifact.profile_id,
        modelOptionId: input.semanticArtifact.model_option_id,
      });
      return { ok: true, value };
    } catch (error) {
      if (error instanceof AppError) {
        return {
          ok: false,
          code: 'N8_DRAFT_ARTIFACT_RUNTIME_CONTEXT_DRIFT',
          message: error.message,
        };
      }
      throw error;
    }
  }

  private async resolveN8DraftPayload(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    payload: TopicSelectionV1bN8HarnessFrozenInputPayload,
  ): Promise<{ ok: true; value: N8DraftResolution } | { ok: false; code: string; message: string }> {
    const semanticArtifact = (input.semantic_artifacts ?? []).find((artifact) =>
      artifact.slot_id === 'n8_value_assessment_draft'
      && artifact.allowed_effect === 'model_draft_for_gate'
    );
    if (!semanticArtifact || !semanticArtifact.normalized_output_ref) {
      return {
        ok: false,
        code: 'N8_FROZEN_VALUE_DRAFT_ARTIFACT_REQUIRED',
        message: 'N8 requires a frozen normalized TopicValueAssessmentDraft semantic artifact.',
      };
    }
    const [supportArtifact, normalizedArtifact, provenanceArtifact] = await Promise.all([
      this.controlPlane.getArtifactRef(semanticArtifact.support_artifact_ref.ref_id),
      this.controlPlane.getArtifactRef(semanticArtifact.normalized_output_ref.ref_id),
      this.controlPlane.getArtifactRef(semanticArtifact.provenance_ref.ref_id),
    ]);
    if (!supportArtifact || !normalizedArtifact || !provenanceArtifact) {
      return {
        ok: false,
        code: 'N8_FROZEN_VALUE_DRAFT_ARTIFACT_NOT_FOUND',
        message: 'N8 semantic artifact refs must resolve to frozen control-plane ArtifactRef records.',
      };
    }
    if (
      supportArtifact.checksum !== semanticArtifact.support_artifact_hash
      || normalizedArtifact.checksum !== semanticArtifact.normalized_output_hash
    ) {
      return {
        ok: false,
        code: 'N8_FROZEN_VALUE_DRAFT_ARTIFACT_HASH_MISMATCH',
        message: 'N8 semantic artifact hashes do not match persisted ArtifactRef checksums.',
      };
    }
    const draftPayload = extractN8DraftPayload(normalizedArtifact.payload);
    if (!draftPayload) {
      return {
        ok: false,
        code: 'N8_TOPIC_VALUE_ASSESSMENT_DRAFT_INVALID',
        message: 'N8 normalized semantic artifact must contain a TopicValueAssessmentDraft payload.',
      };
    }
    const draftHash = canonicalHash(draftPayload);
    if (
      draftHash !== semanticArtifact.normalized_output_hash
      || draftHash !== semanticArtifact.structured_output_hash
    ) {
      return {
        ok: false,
        code: 'N8_FROZEN_VALUE_DRAFT_ARTIFACT_HASH_MISMATCH',
        message: 'N8 TopicValueAssessmentDraft payload hash does not match semantic artifact provenance.',
      };
    }
    if (semanticArtifact.runtime_provenance_class === 'debate_derived') {
      try {
        await verifyDebateDerivedDraft(this.controlPlane, input, semanticArtifact);
      } catch (error) {
        if (!(error instanceof AppError)) throw error;
        return { ok: false, code: 'N8_DRAFT_ARTIFACT_RUNTIME_CONTEXT_DRIFT', message: error.message };
      }
      return { ok: true, value: { artifactRefs: uniqueRefs([semanticArtifact.support_artifact_ref, semanticArtifact.normalized_output_ref, semanticArtifact.provenance_ref]), draft: draftPayload, draftHash, semanticArtifact } };
    }
    if (
      semanticArtifact.runtime_provenance_class === 'runtime_verified'
      && semanticArtifact.execution_mode !== 'codex_assisted'
      && semanticArtifact.execution_mode !== 'mocked_llm'
      && semanticArtifact.execution_mode !== 'codex_cli'
    ) {
      return {
        ok: false,
        code: 'N8_DRAFT_ARTIFACT_PROVENANCE_CLASS_INVALID',
        message: 'runtime_verified v1b N8 value draft artifacts must be generated by the N8 value runtime.',
      };
    }
    if (semanticArtifact.runtime_provenance_class === 'runtime_verified') {
      const auditVerification = await this.verifyN8RuntimeVerifiedDraftAuditArtifact(input, semanticArtifact);
      if (!auditVerification.ok) {
        return auditVerification;
      }
    }
    const admissionExecutionMode = semanticArtifact.execution_mode === 'mocked_llm'
      ? 'mocked_llm'
      : semanticArtifact.execution_mode === 'codex_cli' ? 'codex_cli' : 'codex_assisted';
    const expectedIdentity = await this.resolveN8ValueAssessmentAdmissionExpectedIdentity({
      input,
      payload,
      draftHash,
      semanticArtifact,
      admissionExecutionMode,
    });
    if (!expectedIdentity.ok) {
      return expectedIdentity;
    }
    const admission = this.n8ValueAssessmentAdmission.admit({
      artifact: semanticArtifact,
      expected: expectedIdentity.value,
      allow_fixture_replay: input.run_mode !== 'product',
    });
    if (!admission.admitted) {
      return {
        ok: false,
        code: admission.blocker.code,
        message: admission.blocker.message,
      };
    }
    return {
      ok: true,
      value: {
        artifactRefs: uniqueRefs([
          semanticArtifact.support_artifact_ref,
          semanticArtifact.normalized_output_ref,
          semanticArtifact.provenance_ref,
        ]),
        draft: draftPayload,
        draftHash,
        semanticArtifact,
      },
    };
  }

  private n8DraftGateBlocker(
    draftResolution: Pick<N8DraftResolution, 'draft'>,
    loaded: N8LoadedContext,
  ): { code: string; message: string } | null {
    const draft = draftResolution.draft;
    const gateKeys = draft.hard_gates.map((gate) => gate.gate_key);
    const dimensionKeys = draft.dimension_scores.map((score) => score.dimension_key);
    const missingGate = TOPIC_SELECTION_VALUE_GATE_KEYS.find((key) => !gateKeys.includes(key));
    const missingDimension = TOPIC_SELECTION_VALUE_DIMENSIONS.find((key) => !dimensionKeys.includes(key));
    if (
      gateKeys.length !== TOPIC_SELECTION_VALUE_GATE_KEYS.length
      || missingGate
      || firstDuplicate(gateKeys)
      || draft.hard_gates.some((gate) => !isN8ValueGateResult(gate))
    ) {
      return {
        code: 'N8_VALUE_GATE_COVERAGE_INVALID',
        message: 'N8 TopicValueAssessmentDraft must contain exactly one result for each value gate.',
      };
    }
    if (
      dimensionKeys.length !== TOPIC_SELECTION_VALUE_DIMENSIONS.length
      || missingDimension
      || firstDuplicate(dimensionKeys)
      || draft.dimension_scores.some((score) => !isN8ValueDimensionScore(score))
    ) {
      return {
        code: 'N8_VALUE_DIMENSION_COVERAGE_INVALID',
        message: 'N8 TopicValueAssessmentDraft must contain exactly one score for each value dimension.',
      };
    }
    if (draft.recommended_disposition !== draft.reasoning_memo.recommendation) {
      return {
        code: 'N8_VALUE_MEMO_DISPOSITION_MISMATCH',
        message: 'N8 recommended_disposition must match reasoning_memo.recommendation.',
      };
    }
    const missingAcceptedRisk = loaded.contract.accepted_risk_refs
      .find((riskRef) => !draft.accepted_risk_refs.some((draftRiskRef) => refsEqual(riskRef, draftRiskRef)));
    if (missingAcceptedRisk) {
      return {
        code: 'N8_VALUE_ASSESSMENT_DROPS_RISKS',
        message: 'N8 TopicValueAssessmentDraft dropped an accepted risk inherited from the TopicQuestionContract.',
      };
    }
    const knownRefKeys = new Set(this.n8KnownRefs(loaded).map((ref) => refKey(ref)));
    const unknownRef = n8DraftRefs(draft)
      .find((ref) => !knownRefKeys.has(refKey(ref)));
    if (unknownRef) {
      return {
        code: 'N8_UNKNOWN_VALUE_TRACE_REF',
        message: `N8 TopicValueAssessmentDraft references unknown frozen context ref ${unknownRef.ref_type}:${unknownRef.ref_id}.`,
      };
    }
    const blockingGateOnAdvance = draft.recommended_disposition === 'advance_to_package'
      && draft.hard_gates.some((gate) => gate.verdict === 'fail' && gate.severity === 'blocking');
    if (blockingGateOnAdvance) {
      return {
        code: 'N8_ADVANCE_WITH_BLOCKING_GATE',
        message: 'N8 cannot recommend advance_to_package while a blocking hard gate fails.',
      };
    }
    if (draft.recommended_disposition === 'advance_to_package'
      && !['ready', 'ready_with_accepted_risk'].includes(draft.readiness_status)) {
      return {
        code: 'N8_ADVANCE_WITH_NON_READY_VALUE',
        message: 'N8 cannot recommend advance_to_package unless value readiness is ready or ready_with_accepted_risk.',
      };
    }
    if (draft.reasoning_memo.cited_refs.length === 0) {
      return {
        code: 'N8_VALUE_MEMO_CITATIONS_REQUIRED',
        message: 'N8 value reasoning memo must cite at least one frozen ref.',
      };
    }
    return null;
  }

  /**
   * T-123 Phase 3 (D-T123-02) — resolve the frozen debate-admission artifact the N7
   * handoff pinned. Its `input_mode` is the deterministic first-pass vs post-feedback
   * discriminator (DP-3.2): N7 records it from its own frozen input on both paths.
   */
  private async resolveN8DebateAdmission(
    payload: TopicSelectionV1bN8HarnessFrozenInputPayload,
  ): Promise<
    | { ok: true; value: { input_mode: string; debate_level: string; recommended_profile_id: string } }
    | { ok: false; code: string; message: string }
  > {
    const artifact = await this.controlPlane.getArtifactRef(payload.n8_debate_admission_ref.ref_id);
    const admission = artifact?.payload;
    if (!artifact || !isRecord(admission) || canonicalHash(admission) !== payload.n8_debate_admission_hash) {
      return {
        ok: false,
        code: 'N8_DEBATE_ADMISSION_UNRESOLVED',
        message: 'N8 frozen debate-admission ref does not resolve to the hashed admission artifact.',
      };
    }
    return {
      ok: true,
      value: {
        input_mode: String(admission.input_mode ?? 'initial_from_n6'),
        debate_level: String(admission.debate_level ?? 'compact_assessment_debate'),
        recommended_profile_id: String(admission.recommended_profile_id ?? ''),
      },
    };
  }

  /**
   * T-123 Phase 3 — first-pass T1/T3 hit: persist a loopback result (route RB_N8_N7,
   * declared loopback_target_code n8_feedback_to_n7) and record the N8ToN7Feedback
   * artifact the N7 feedback_from_n8 re-entry consumes. Mirrors the N7→N6 exhaustion
   * loopback form; no authority is written (the feedback packet is this attempt's record).
   */
  private async persistN8DebateLoopback(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    hashContext: HashContext,
    payload: TopicSelectionV1bN8HarnessFrozenInputPayload,
    draftResolution: N8DraftResolution,
    triggers: Array<{ code: string; message: string }>,
  ): Promise<TopicSelectionV1bWorkflowHarnessRunResult> {
    let previousN7HandoffRef: TopicSelectionFunctionalRef | null = null;
    for (const sourceRef of input.frozen_input.source_refs) {
      if (sourceRef.ref_type !== 'artifact_ref') {
        continue;
      }
      const artifact = await this.controlPlane.getArtifactRef(sourceRef.ref_id);
      if (isHandoffArtifactPayload(artifact?.payload, 'N7ToN8Handoff')
        && canonicalHash(artifact!.payload) === payload.n7_handoff_hash) {
        previousN7HandoffRef = sourceRef;
        break;
      }
    }
    if (!previousN7HandoffRef) {
      return this.persistBlockedResult(input, hashContext, {
        blockerCode: 'N8_DEBATE_LOOPBACK_HANDOFF_REF_MISSING',
        message: 'N8 debate loopback requires the persisted N7ToN8 handoff artifact in frozen source_refs.',
      });
    }
    // n8_gate_result_hash is a digest of THIS loopback gate decision (route + trigger codes),
    // so it includes loopback_target_code to match the decision the attempt actually records.
    // It is a triggering-decision digest, not the attempt's final gate_result_hash (that hash
    // takes the feedback artifact as authority, so it can't be embedded in the feedback itself).
    const gateResultHash = this.outcomeGateResultHash(input, hashContext, {
      authorityHash: draftResolution.draftHash,
      blockerCodes: triggers.map((trigger) => trigger.code),
      gateStatus: 'blocked',
      loopbackTargetCode: 'n8_feedback_to_n7',
      routeDecision: 'loopback',
      warningCodes: [],
    });
    const feedbackPayload: TopicSelectionV1bN8ToN7FeedbackPayload = {
      feedback_class: 'gate_rejected',
      failure_reason_code: triggers[0]!.code,
      feedback_summary: triggers.map((trigger) => trigger.message).join(' '),
      affected_refs: uniqueRefs([
        payload.topic_question_contract_ref,
        payload.active_candidate_ref,
        payload.topic_question_candidate_set_ref,
      ]),
      previous_n7_handoff_ref: previousN7HandoffRef,
      previous_n7_handoff_hash: payload.n7_handoff_hash,
      previous_trial_ledger_ref: payload.trial_ledger_ref,
      previous_trial_ledger_hash: payload.trial_ledger_hash,
      failed_topic_question_contract_ref: payload.topic_question_contract_ref,
      failed_topic_question_contract_hash: payload.topic_question_contract_hash,
      failed_candidate_ref: payload.active_candidate_ref,
      failed_candidate_hash: payload.active_candidate_hash,
      topic_question_candidate_set_ref: payload.topic_question_candidate_set_ref,
      topic_question_candidate_set_hash: payload.topic_question_candidate_set_hash,
      n8_gate_result_hash: gateResultHash,
      value_assessment_ref: null,
      value_assessment_hash: null,
    };
    // Validate the producer against the SAME predicate N7's feedback_from_n8 re-entry uses
    // (resolveN7FeedbackPayload -> isN8ToN7FeedbackPayload), so a producer/validator key-set
    // drift fails loudly here at write time instead of silently dead-ending the loopback at N7.
    if (!isN8ToN7FeedbackPayload(feedbackPayload)) {
      throw new AppError(500, 'INTERNAL_ERROR', 'N8 debate loopback feedback payload does not satisfy the N8ToN7Feedback contract.');
    }
    const feedbackPayloadHash = canonicalHash(feedbackPayload);
    const artifact = await this.controlPlane.recordArtifactRef({
      workspace_id: input.workspace_id ?? null,
      title_card_id: input.title_card_id ?? payload.topic_question_contract_ref.title_card_id ?? null,
      artifact_kind: 'structured_output',
      storage_kind: 'inline',
      workflow_run_id: input.workflow_run_id,
      payload: feedbackPayload as unknown as Record<string, unknown>,
      created_by: input.created_by ?? 'system',
    });
    const feedbackRef = buildRef('artifact_ref', artifact.artifact_ref_id, artifact.title_card_id ?? input.title_card_id ?? null);
    return this.persistAdmittedResult(input, hashContext, {
      additionalAuthorityRefs: [],
      authorityHash: feedbackPayloadHash,
      authorityRef: feedbackRef,
      blockers: triggers.map((trigger) => blocker(
        trigger.code,
        trigger.message,
        [payload.topic_question_contract_ref, payload.active_candidate_ref],
      )),
      errorCode: triggers[0]!.code,
      errorMessage: triggers[0]!.message,
      failureClass: 'semantic_non_pass',
      gateStatus: 'blocked',
      handoff: null,
      handoffHash: null,
      loopbackTargetCode: 'n8_feedback_to_n7',
      routeDecision: 'loopback',
      sourceRef: payload.topic_question_contract_ref,
      targetRef: feedbackRef,
      tracePhase: 'T-123 N8 debate trigger loopback',
      tracePayload: {
        loopback_target_code: 'n8_feedback_to_n7',
        n8_feedback_ref: feedbackRef,
        n8_feedback_record_hash: canonicalHash(artifact),
        n8_feedback_payload_hash: feedbackPayloadHash,
        trigger_codes: triggers.map((trigger) => trigger.code),
      },
      transitionKey: 'topic-selection.v1b.harness.n8-debate-trigger-loopback',
      warnings: [],
    }, {
      writeAuthority: async () => {},
    });
  }

  private n8KnownRefs(loaded: N8LoadedContext): TopicSelectionFunctionalRef[] {
    return uniqueRefs([
      buildRef('topic_question', loaded.question.topic_question_id, loaded.question.title_card_id),
      buildRef('topic_question_contract', loaded.contract.topic_question_contract_id, loaded.contract.title_card_id, loaded.contract.version),
      buildRef('topic_question_answerability_plan', loaded.answerabilityPlan.topic_question_answerability_plan_id, loaded.answerabilityPlan.title_card_id),
      buildRef('topic_question_selection_decision', loaded.selectionDecision.topic_question_selection_decision_id, loaded.selectionDecision.title_card_id),
      buildRef('topic_question_candidate_set', loaded.candidateSet.topic_question_candidate_set_id, loaded.candidateSet.title_card_id),
      buildRef('topic_question_candidate', loaded.candidate.topic_question_candidate_id, loaded.candidate.title_card_id),
      buildRef('research_slice', loaded.researchSlice.research_slice_id, loaded.researchSlice.title_card_id, loaded.researchSlice.slice_version),
      ...loaded.needRefs.map((record) => record.validated_need_ref),
      ...loaded.evidenceRefs.map((record) => record.evidence_ref),
      ...loaded.evidenceRefs.map((record) => buildRef('topic_question_evidence_ref', record.topic_question_evidence_ref_id, record.title_card_id)),
      ...loaded.contract.accepted_risk_refs,
      ...loaded.researchSlice.memory_suggestion_refs,
      ...loaded.researchSlice.recheck_request_refs,
    ]);
  }

  /** Maps a debate-trigger code to its post-debate warning code; exhaustive (no catch-all). */
  private static readonly N8_AFTER_DEBATE_WARNING_BY_TRIGGER: Record<string, string> = {
    N8_VALUE_BORDERLINE_DEBATE_TRIGGER: 'N8_VALUE_BORDERLINE_AFTER_DEBATE',
    N8_DIMENSION_CONFLICT_DEBATE_TRIGGER: 'N8_DIMENSION_CONFLICT_AFTER_DEBATE',
    // D-30: an operator request repeated on a post-debate re-entry downgrades identically.
    N8_OPERATOR_FORCED_DEBATE_TRIGGER: 'N8_OPERATOR_FORCED_AFTER_DEBATE',
  };

  private n8Warnings(
    draft: TopicSelectionAssessTopicValueLlmOutput,
    loaded: N8LoadedContext,
    postDebateTriggers: Array<{ code: string; message: string }> = [],
  ): TopicSelectionGateIssue[] {
    const warnings: TopicSelectionGateIssue[] = [];
    // DP-3.2: a non-first-pass re-assessment still inside a trigger band admits with a warning
    // (no further loopback). Exhaustive code map — an unknown trigger throws rather than being
    // silently relabeled as a dimension-conflict warning.
    for (const trigger of postDebateTriggers) {
      const warningCode = TopicSelectionV1bWorkflowHarnessService.N8_AFTER_DEBATE_WARNING_BY_TRIGGER[trigger.code];
      if (!warningCode) {
        throw new AppError(500, 'INTERNAL_ERROR', `N8 has no after-debate warning code for trigger ${trigger.code}.`);
      }
      warnings.push(warning(warningCode, trigger.message));
    }
    if (draft.accepted_risk_refs.length > 0 || loaded.contract.accepted_risk_refs.length > 0) {
      warnings.push(warning('N8_RESIDUAL_RISK_CARRIED_FORWARD', 'N8 value assessment carries accepted risk refs forward.', draft.accepted_risk_refs));
    }
    if (draft.hard_gates.some((gate) => gate.verdict !== 'pass') || !['ready', 'ready_with_accepted_risk'].includes(draft.readiness_status)) {
      warnings.push(warning('N8_VALUE_GAP_CARRIED_FORWARD', 'N8 value assessment carries value gate gaps or non-ready readiness forward.'));
    }
    if (draft.risk_notes.length > 0 || draft.reasoning_memo.reviewer_risks.length > 0) {
      warnings.push(warning('N8_VALUE_RISK_NOTES_CARRIED_FORWARD', 'N8 value assessment carries risk notes forward.', draft.reasoning_memo.cited_refs));
    }
    if (draft.reasoning_memo.requires_critic_review || draft.reasoning_memo.critic_triggers.length > 0) {
      warnings.push(warning('N8_CRITIC_REVIEW_TRIGGERED', 'N8 value memo requested critic review.', draft.reasoning_memo.cited_refs));
    }
    return uniqueIssues(warnings);
  }

  private buildN8ValueEvidenceRefs(input: {
    assessmentId: string;
    contractId: string;
    evidenceRefs: TopicSelectionTopicQuestionEvidenceRefRecord[];
    titleCardId: string;
    workspaceId: string | null;
  }): TopicSelectionTopicValueEvidenceRefRecord[] {
    return input.evidenceRefs.map((evidenceRef) => ({
      topic_value_evidence_ref_id: this.idFactory('topic_value_evidence_ref'),
      workspace_id: input.workspaceId,
      title_card_id: input.titleCardId,
      topic_value_assessment_id: input.assessmentId,
      topic_question_contract_id: input.contractId,
      evidence_ref: evidenceRef.evidence_ref,
      evidence_role: evidenceRef.evidence_role,
      value_use: evidenceRef.mapped_question_part,
      rationale: evidenceRef.rationale,
      created_at: this.now(),
    }));
  }

  private async loadN9Context(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    payload: TopicSelectionV1bN9HarnessFrozenInputPayload,
  ): Promise<{ ok: true; value: N9LoadedContext } | { ok: false; code: string; message: string }> {
    const n8Handoff = await this.resolveSourceHandoff(input, 'N8ToN9Handoff', payload.n8_handoff_hash, 'N9');
    if (!n8Handoff.ok) return n8Handoff;
    const repository = this.runnerDependencies.valueAssessmentRepository!;
    const [assessment, memo] = await Promise.all([
      repository.findAssessmentById(payload.topic_value_assessment_ref.ref_id),
      repository.findReasoningMemoById(payload.value_reasoning_memo_ref.ref_id),
    ]);
    if (!assessment || !memo) {
      return {
        ok: false,
        code: 'N9_VALUE_ASSESSMENT_CONTEXT_NOT_FOUND',
        message: 'N9 frozen assessment or memo refs do not resolve.',
      };
    }
    const [inputSnapshot, evidenceRefs] = await Promise.all([
      repository.findInputSnapshotById(assessment.topic_value_input_snapshot_id),
      repository.listEvidenceRefsByAssessmentId(assessment.topic_value_assessment_id),
    ]);
    if (!inputSnapshot) {
      return {
        ok: false,
        code: 'N9_VALUE_INPUT_SNAPSHOT_NOT_FOUND',
        message: 'N9 value assessment is missing its frozen input snapshot.',
      };
    }
    const riskFindingRefs = topicSelectionRiskFindingRefs(assessment.artifact_refs);
    let valueAdmission: N8ValueAdmissionProjectionV2;
    try {
      valueAdmission = await this.readN8ValueCompletion(assessment, true);
      const binding = valueAdmissionBinding(valueAdmission);
      if (canonicalHash(payload.value_admission) !== canonicalHash(binding)
        || canonicalHash((n8Handoff.value.payload as TopicSelectionV1bN8ToN9HandoffPayload).value_admission) !== canonicalHash(binding)
        || n8Handoff.value.envelope.schema_version !== 'N8ToN9Handoff@v2'
        || input.frozen_input.input_contract !== 'N8ToN9Handoff@v2') {
        throw new AppError(409, 'VERSION_CONFLICT', 'N9 requires the exact native issued v2 handoff.');
      }

    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      return { ok: false, code: 'N9_VALUE_ADMISSION_INVALID', message: error.message };
    }
    try {
      await new TopicSelectionRiskFindingService(this.controlPlane).resolveCurrentFindings({
        refs: riskFindingRefs,
        source_snapshot_ref: buildRef(
          'topic_value_input_snapshot',
          inputSnapshot.topic_value_input_snapshot_id,
          inputSnapshot.title_card_id,
        ),
        source_snapshot_hash: inputSnapshot.snapshot_hash,
      });
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      return {
        ok: false,
        code: 'N9_RISK_FINDING_STALE',
        message: error.message,
      };
    }
    return {
      ok: true,
      value: {
        valueAdmission,
        assessment,
        evidenceRefs,
        inputSnapshot,
        memo,
        n8Handoff: n8Handoff.value,
      },
    };
  }

  private n9LineageBlocker(
    payload: TopicSelectionV1bN9HarnessFrozenInputPayload,
    loaded: N9LoadedContext,
  ): { code: string; message: string } | null {
    const handoffPayload = loaded.n8Handoff.payload as TopicSelectionV1bN8ToN9HandoffPayload;
    if (
      handoffPayload.topic_value_assessment_hash !== payload.topic_value_assessment_hash
      || handoffPayload.topic_question_contract_hash !== payload.topic_question_contract_hash
      || !refsEqual(handoffPayload.topic_value_assessment_ref, payload.topic_value_assessment_ref)
      || !refsEqual(handoffPayload.topic_question_contract_ref, payload.topic_question_contract_ref)
    ) {
      return {
        code: 'N9_N8_HANDOFF_PAYLOAD_MISMATCH',
        message: 'N9 frozen payload does not match the persisted N8-to-N9 handoff artifact.',
      };
    }
    if (hashN8ValueAssessmentAuthority(loaded.assessment, valueAdmissionBinding(loaded.valueAdmission)) !== payload.topic_value_assessment_hash) {
      return {
        code: 'N9_VALUE_ASSESSMENT_HASH_MISMATCH',
        message: 'N9 assessment hash does not match persisted TopicValueAssessment authority.',
      };
    }
    if (hashN8ValueReasoningMemoAuthority(loaded.memo, valueAdmissionBinding(loaded.valueAdmission)) !== payload.value_reasoning_memo_hash) {
      return {
        code: 'N9_VALUE_REASONING_MEMO_HASH_MISMATCH',
        message: 'N9 value memo hash does not match persisted memo authority.',
      };
    }
    if (loaded.memo.recommendation !== payload.recommended_disposition) {
      return {
        code: 'N9_MEMO_RECOMMENDATION_MISMATCH',
        message: 'N9 frozen recommended disposition must match the persisted reasoning memo recommendation.',
      };
    }
    if (loaded.assessment.topic_question_contract_id !== payload.topic_question_contract_ref.ref_id
      || loaded.memo.topic_question_contract_id !== payload.topic_question_contract_ref.ref_id
      || loaded.memo.topic_value_assessment_id !== loaded.assessment.topic_value_assessment_id) {
      return {
        code: 'N9_VALUE_LINEAGE_MISMATCH',
        message: 'N9 assessment, memo, and contract lineage does not match the frozen N8 handoff.',
      };
    }
    return null;
  }

  private n9AdvanceBlocker(
    loaded: N9LoadedContext,
  ): { code: string; message: string } | null {
    if (!['ready', 'ready_with_accepted_risk'].includes(loaded.assessment.readiness_status)) {
      return {
        code: 'N9_VALUE_NOT_READY_FOR_PACKAGE',
        message: 'N9 cannot advance a non-ready TopicValueAssessment to package creation.',
      };
    }
    const blockingGate = loaded.assessment.hard_gates.find((gate) => gate.verdict === 'fail' && gate.severity === 'blocking');
    if (blockingGate) {
      return {
        code: 'N9_BLOCKING_VALUE_GATE',
        message: `N9 cannot advance while value gate ${blockingGate.gate_key} has a blocking failure.`,
      };
    }
    if (loaded.assessment.blocker_refs.length > 0) {
      return {
        code: 'N9_VALUE_BLOCKER_REFS_PRESENT',
        message: 'N9 cannot advance when TopicValueAssessment carries blocker refs.',
      };
    }
    return null;
  }

  private n9LoopbackTargetRef(
    disposition: TopicSelectionValueDisposition,
    loaded: N9LoadedContext,
  ): TopicSelectionFunctionalRef | null {
    switch (disposition) {
      case 'refine_question':
        return loaded.inputSnapshot.topic_question_contract_ref;
      case 'refine_slice':
        return loaded.inputSnapshot.research_slice_ref;
      case 'recheck_evidence_or_search':
        return loaded.inputSnapshot.recheck_request_refs[0] ?? loaded.inputSnapshot.topic_question_contract_ref;
      case 'park':
      case 'drop':
      case 'advance_to_package':
        return null;
    }
  }

  private buildN9PackageDraftInput(input: {
    decision: Omit<TopicSelectionValueDispositionDecisionRecord, 'package_draft_input'>;
    loaded: N9LoadedContext;
    memoRef: TopicSelectionFunctionalRef;
    decisionRef: TopicSelectionFunctionalRef;
  }): TopicSelectionV1bPackageDraftInput {
    const { decision, loaded } = input;
    return {
      value_admission: loaded.valueAdmission,
      topic_value_assessment_ref: buildRef('topic_value_assessment', loaded.assessment.topic_value_assessment_id, loaded.assessment.title_card_id),
      value_reasoning_memo_ref: input.memoRef,
      value_disposition_decision_ref: input.decisionRef,
      topic_question_ref: loaded.inputSnapshot.topic_question_ref,
      topic_question_contract_ref: loaded.inputSnapshot.topic_question_contract_ref,
      answerability_plan_ref: loaded.inputSnapshot.answerability_plan_ref,
      research_slice_ref: loaded.inputSnapshot.research_slice_ref,
      validated_need_refs: loaded.inputSnapshot.validated_need_refs,
      evidence_refs: loaded.inputSnapshot.evidence_refs,
      boundary_refs: loaded.inputSnapshot.boundary_refs,
      assumption_refs: loaded.inputSnapshot.assumption_refs,
      falsification_conditions: loaded.inputSnapshot.falsification_conditions,
      accepted_risk_refs: loaded.assessment.accepted_risk_refs,
      risk_finding_refs: topicSelectionRiskFindingRefs(loaded.assessment.artifact_refs),
      memory_suggestion_refs: loaded.inputSnapshot.memory_suggestion_refs,
      recheck_request_refs: loaded.inputSnapshot.recheck_request_refs,
      topic_value_assessment: loaded.assessment,
      value_reasoning_memo: loaded.memo,
      value_disposition_decision: decision,
      question_contract: loaded.inputSnapshot.question_contract,
      answerability_plan: loaded.inputSnapshot.answerability_plan,
      research_slice_snapshot: loaded.inputSnapshot.research_slice_snapshot,
    };
  }

  private n9Warnings(
    decision: TopicSelectionValueDispositionDecisionRecord,
    loaded: N9LoadedContext,
  ): TopicSelectionGateIssue[] {
    const warnings: TopicSelectionGateIssue[] = [];
    if (decision.accepted_risk_refs.length > 0) {
      warnings.push(warning('N9_ACCEPTED_RISK_CARRIED_FORWARD', 'N9 disposition carries accepted risk refs forward.', decision.accepted_risk_refs));
    }
    if (loaded.assessment.hard_gates.some((gate) => gate.verdict === 'pass_with_risk')) {
      warnings.push(warning('N9_ADVANCE_WITH_VALUE_GATE_RISK', 'N9 disposition advances with pass_with_risk value gates.'));
    }
    if (loaded.assessment.risk_notes.length > 0 || loaded.memo.reviewer_risks.length > 0) {
      warnings.push(warning(
        'N9_VALUE_RISK_NOTES_CARRIED_FORWARD',
        'N9 disposition carries value risk notes forward.',
        topicSelectionRiskFindingRefs(decision.artifact_refs),
      ));
    }
    return warnings;
  }

  private async loadN10Context(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    payload: TopicSelectionV1bN10HarnessFrozenInputPayload,
  ): Promise<{ ok: true; value: N10LoadedContext } | { ok: false; code: string; message: string }> {
    const n9Handoff = await this.resolveSourceHandoff(input, 'N9ToN10Handoff', payload.n9_handoff_hash, 'N10');
    if (!n9Handoff.ok) return n9Handoff;
    const decision = await this.runnerDependencies.valueAssessmentRepository!
      .findDispositionDecisionById(payload.value_disposition_ref.ref_id);
    if (!decision) {
      return {
        ok: false,
        code: 'N10_VALUE_DISPOSITION_NOT_FOUND',
        message: 'N10 frozen value disposition ref does not resolve.',
      };
    }
    try {
      if (!decision.package_draft_input) throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'N10 requires a current package input.');
      await this.assertValueAdmissionForPackage(decision.package_draft_input);
      const binding = valueAdmissionBinding(decision.package_draft_input.value_admission!);
      if (canonicalHash(payload.value_admission) !== canonicalHash(binding)
        || canonicalHash((n9Handoff.value.payload as TopicSelectionV1bN9ToN10HandoffPayload).value_admission) !== canonicalHash(binding)
        || n9Handoff.value.envelope.schema_version !== 'N9ToN10Handoff@v2'
        || input.frozen_input.input_contract !== 'N9ToN10Handoff@v2') {
        throw new AppError(409, 'VERSION_CONFLICT', 'N10 requires the exact current v2 value handoff.');
      }
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      return { ok: false, code: 'N10_VALUE_ADMISSION_INVALID', message: error.message };
    }
    return {
      ok: true,
      value: {
        decision,
        n9Handoff: n9Handoff.value,
      },
    };
  }

  private n10LineageBlocker(
    payload: TopicSelectionV1bN10HarnessFrozenInputPayload,
    loaded: N10LoadedContext,
  ): { code: string; message: string } | null {
    const handoffPayload = loaded.n9Handoff.payload as TopicSelectionV1bN9ToN10HandoffPayload;
    if (
      handoffPayload.value_disposition_hash !== payload.value_disposition_hash
      || handoffPayload.topic_value_assessment_hash !== payload.topic_value_assessment_hash
      || handoffPayload.advance_disposition !== true
      || !refsEqual(handoffPayload.value_disposition_ref, payload.value_disposition_ref)
      || !refsEqual(handoffPayload.topic_value_assessment_ref, payload.topic_value_assessment_ref)
    ) {
      return {
        code: 'N10_N9_HANDOFF_PAYLOAD_MISMATCH',
        message: 'N10 frozen payload does not match the persisted N9-to-N10 handoff artifact.',
      };
    }
    if (loaded.decision.decision !== 'advance_to_package' || !loaded.decision.package_draft_input) {
      return {
        code: 'N10_NON_ADVANCE_DISPOSITION',
        message: 'N10 can only create a draft package from an advance_to_package disposition with package draft input.',
      };
    }
    if (hashN9DispositionAuthority(loaded.decision) !== payload.value_disposition_hash) {
      return {
        code: 'N10_VALUE_DISPOSITION_HASH_MISMATCH',
        message: 'N10 value disposition hash does not match persisted authority.',
      };
    }
    return null;
  }

  private buildN10PackagePersistence(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    decision: TopicSelectionValueDispositionDecisionRecord,
  ): { ok: true; value: {
    readiness: TopicSelectionTopicPackageReadinessAssessmentRecord;
    topicPackage: TopicSelectionTopicPackageRecord;
    traceCheck: TopicSelectionPackageTraceBoundaryCheckRecord;
    v1cInputBundle: TopicSelectionV1bToV1cInputBundleRecord | null;
  } } | { ok: false; code: string; message: string } {
    const packageInput = decision.package_draft_input;
    if (!packageInput) {
      return {
        ok: false,
        code: 'N10_PACKAGE_DRAFT_INPUT_MISSING',
        message: 'N10 advance disposition is missing package_draft_input.',
      };
    }
    const now = this.now();
    const titleCardId = decision.title_card_id;
    const workspaceId = decision.workspace_id ?? null;
    const topicPackageId = this.idFactory('topic_package');
    const researchRecordId = this.idFactory('topic_research_record');
    const traceCheckId = this.idFactory('package_trace_boundary_check');
    const readinessId = this.idFactory('package_readiness_assessment');
    const bundleId = this.idFactory('v1b_to_v1c_input_bundle');
    const packageVersion = 'v1';
    const packageRef = buildRef('topic_package', topicPackageId, titleCardId, packageVersion);
    const selectedEvidenceRefs = uniqueRefs(packageInput.evidence_refs.map((record) => record.evidence_ref));
    const narrative = n10Narrative(packageInput);
    const narrativeQualityCodes = n10NarrativeQualityCodes(packageInput, narrative);
    if (narrativeQualityCodes.length > 0) {
      return {
        ok: false,
        code: 'N10_NARRATIVE_QUALITY_FAILED',
        message: `N10 package narrative failed quality checks: ${narrativeQualityCodes.join(', ')}.`,
      };
    }
    const topicPackage: TopicSelectionTopicPackageRecord = {
      topic_package_id: topicPackageId,
      workspace_id: workspaceId,
      title_card_id: titleCardId,
      research_record_id: researchRecordId,
      topic_question_id: packageInput.topic_question_ref.ref_id,
      topic_question_contract_id: packageInput.topic_question_contract_ref.ref_id,
      topic_value_assessment_id: packageInput.topic_value_assessment_ref.ref_id,
      value_reasoning_memo_id: packageInput.value_reasoning_memo_ref.ref_id,
      value_disposition_decision_id: decision.value_disposition_decision_id,
      research_slice_id: packageInput.research_slice_ref.ref_id,
      research_slice_version: packageInput.research_slice_ref.version_id ?? 'v1',
      package_version: packageVersion,
      package_readiness_status: 'ready_for_promotion_review',
      topic_package_ref: packageRef,
      topic_value_assessment_ref: packageInput.topic_value_assessment_ref,
      value_reasoning_memo_ref: packageInput.value_reasoning_memo_ref,
      value_disposition_decision_ref: packageInput.value_disposition_decision_ref,
      topic_question_ref: packageInput.topic_question_ref,
      topic_question_contract_ref: packageInput.topic_question_contract_ref,
      answerability_plan_ref: packageInput.answerability_plan_ref,
      research_slice_ref: packageInput.research_slice_ref,
      validated_need_refs: packageInput.validated_need_refs,
      evidence_refs: packageInput.evidence_refs,
      selected_evidence_refs: selectedEvidenceRefs,
      accepted_risk_refs: packageInput.accepted_risk_refs,
      blocker_refs: packageInput.topic_value_assessment.blocker_refs,
      memory_suggestion_refs: packageInput.memory_suggestion_refs,
      recheck_request_refs: packageInput.recheck_request_refs,
      title_candidates: narrative.titleCandidates,
      research_background: narrative.researchBackground,
      contribution_summary: narrative.contributionSummary,
      candidate_methods: narrative.candidateMethods,
      evaluation_plan: narrative.evaluationPlan,
      key_risks: narrative.keyRisks,
      non_goals: narrative.nonGoals,
      selected_literature_evidence_ids: selectedEvidenceRefs.map((ref) => ref.ref_id),
      package_payload: {
        deterministic_source: 'topic_selection_v1b_harness_n10',
        package_draft_input: packageInput,
        package_draft_input_hash: canonicalHash(packageInput),
        workflow_run_id: input.workflow_run_id,
      },
      trace_boundary_check_id: traceCheckId,
      readiness_assessment_id: readinessId,
      v1c_input_bundle_id: bundleId,
      trace_snapshot_id: null,
      input_snapshot_id: null,
      workflow_run_id: input.workflow_run_id,
      gate_result_id: null,
      transition_attempt_id: null,
      artifact_refs: topicSelectionRiskFindingRefs(packageInput.risk_finding_refs ?? []),
      risk_finding_refs: topicSelectionRiskFindingRefs(packageInput.risk_finding_refs ?? []),
      created_by: input.created_by ?? 'system',
      created_at: now,
      updated_at: now,
    };
    const packageTraceRef = buildRef('package_trace_boundary_check', traceCheckId, titleCardId);
    const readinessRef = buildRef('topic_package_readiness_assessment', readinessId, titleCardId);
    const traceCheck: TopicSelectionPackageTraceBoundaryCheckRecord = {
      package_trace_boundary_check_id: traceCheckId,
      workspace_id: workspaceId,
      title_card_id: titleCardId,
      topic_package_id: topicPackageId,
      value_disposition_decision_id: decision.value_disposition_decision_id,
      topic_value_assessment_id: packageInput.topic_value_assessment_ref.ref_id,
      topic_question_contract_id: packageInput.topic_question_contract_ref.ref_id,
      research_slice_id: packageInput.research_slice_ref.ref_id,
      check_status: 'passed',
      package_ref: packageRef,
      topic_value_assessment_ref: packageInput.topic_value_assessment_ref,
      value_reasoning_memo_ref: packageInput.value_reasoning_memo_ref,
      value_disposition_decision_ref: packageInput.value_disposition_decision_ref,
      topic_question_ref: packageInput.topic_question_ref,
      topic_question_contract_ref: packageInput.topic_question_contract_ref,
      answerability_plan_ref: packageInput.answerability_plan_ref,
      research_slice_ref: packageInput.research_slice_ref,
      validated_need_refs: packageInput.validated_need_refs,
      evidence_refs: selectedEvidenceRefs,
      accepted_risk_refs: packageInput.accepted_risk_refs,
      blocker_refs: packageInput.topic_value_assessment.blocker_refs,
      recheck_request_refs: packageInput.recheck_request_refs,
      missing_ref_codes: [],
      new_ref_codes: [],
      boundary_conflict_codes: [],
      carry_forward_codes: n10CarryForwardCodes(topicPackage),
      trace_issues: [],
      boundary_issues: [],
      narrative_consistency: {
        deterministic: true,
        evidence_ref_count: selectedEvidenceRefs.length,
      },
      input_snapshot_id: null,
      workflow_run_id: input.workflow_run_id,
      gate_result_id: null,
      transition_attempt_id: null,
      artifact_refs: topicSelectionRiskFindingRefs(packageInput.risk_finding_refs ?? []),
      risk_finding_refs: topicSelectionRiskFindingRefs(packageInput.risk_finding_refs ?? []),
      created_at: now,
    };
    const readiness: TopicSelectionTopicPackageReadinessAssessmentRecord = {
      package_readiness_assessment_id: readinessId,
      workspace_id: workspaceId,
      title_card_id: titleCardId,
      topic_package_id: topicPackageId,
      value_disposition_decision_id: decision.value_disposition_decision_id,
      package_trace_boundary_check_id: traceCheckId,
      package_version: packageVersion,
      package_readiness_status: 'ready_for_promotion_review',
      blockers: [],
      warnings: n10Warnings(topicPackage),
      required_actions: [],
      accepted_risk_refs: topicPackage.accepted_risk_refs,
      blocker_refs: topicPackage.blocker_refs,
      recheck_request_refs: topicPackage.recheck_request_refs,
      input_snapshot_id: null,
      workflow_run_id: input.workflow_run_id,
      gate_result_id: null,
      transition_attempt_id: null,
      artifact_refs: topicSelectionRiskFindingRefs(packageInput.risk_finding_refs ?? []),
      risk_finding_refs: topicSelectionRiskFindingRefs(packageInput.risk_finding_refs ?? []),
      assessed_by: input.created_by ?? 'system',
      created_at: now,
    };
    const v1cInputBundle: TopicSelectionV1bToV1cInputBundleRecord = {
      v1b_to_v1c_input_bundle_id: bundleId,
      workspace_id: workspaceId,
      title_card_id: titleCardId,
      topic_package_id: topicPackageId,
      package_version: packageVersion,
      package_readiness_status: 'ready_for_promotion_review',
      bundle_status: 'ready_for_promotion_review',
      topic_package_ref: packageRef,
      package_trace_boundary_check_ref: packageTraceRef,
      package_readiness_assessment_ref: readinessRef,
      topic_value_assessment_ref: packageInput.topic_value_assessment_ref,
      value_reasoning_memo_ref: packageInput.value_reasoning_memo_ref,
      value_disposition_decision_ref: packageInput.value_disposition_decision_ref,
      topic_question_ref: packageInput.topic_question_ref,
      topic_question_contract_ref: packageInput.topic_question_contract_ref,
      answerability_plan_ref: packageInput.answerability_plan_ref,
      research_slice_ref: packageInput.research_slice_ref,
      validated_need_refs: packageInput.validated_need_refs,
      evidence_refs: packageInput.evidence_refs,
      accepted_risk_refs: packageInput.accepted_risk_refs,
      blocker_refs: packageInput.topic_value_assessment.blocker_refs,
      memory_suggestion_refs: packageInput.memory_suggestion_refs,
      recheck_request_refs: packageInput.recheck_request_refs,
      readiness_check_refs: [packageTraceRef, readinessRef],
      package_snapshot: topicPackage,
      package_draft_input_snapshot: packageInput,
      // D-T128-03: single-source shape shared with the route-path producer and the v1c
      // freshness checker — the old 4-field local variant could never pass the v1c gate.
      bundle_hash: hashV1bToV1cBundle({
        checkRef: packageTraceRef,
        packageRef,
        packageVersion,
        readinessRef,
        valueDispositionDecisionRef: packageInput.value_disposition_decision_ref,
      }),
      input_snapshot_id: null,
      workflow_run_id: input.workflow_run_id,
      gate_result_id: null,
      transition_attempt_id: null,
      artifact_refs: topicSelectionRiskFindingRefs(packageInput.risk_finding_refs ?? []),
      risk_finding_refs: topicSelectionRiskFindingRefs(packageInput.risk_finding_refs ?? []),
      created_at: now,
    };
    return {
      ok: true,
      value: {
        readiness,
        topicPackage,
        traceCheck,
        v1cInputBundle,
      },
    };
  }

  private async loadN11Context(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    payload: TopicSelectionV1bN11HarnessFrozenInputPayload,
  ): Promise<{ ok: true; value: N11LoadedContext } | { ok: false; code: string; message: string }> {
    const n10Handoff = await this.resolveSourceHandoff(input, 'N10ToN11Handoff', payload.n10_handoff_hash, 'N11');
    if (!n10Handoff.ok) return n10Handoff;
    const repository = this.runnerDependencies.topicPackageRepository!;
    const [packageRecord, bundle] = await Promise.all([
      repository.findPackageById(payload.draft_topic_package_ref.ref_id),
      repository.findV1cInputBundleById(payload.v1c_input_bundle_ref.ref_id),
    ]);
    if (!packageRecord || !bundle) {
      return {
        ok: false,
        code: 'N11_PACKAGE_OR_BUNDLE_NOT_FOUND',
        message: 'N11 frozen package or v1c input bundle refs do not resolve.',
      };
    }
    try {
      await this.assertValueAdmissionForPackage(bundle.package_draft_input_snapshot);
      if (canonicalHash(packageRecord.package_payload.package_draft_input) !== canonicalHash(bundle.package_draft_input_snapshot)) {
        throw new AppError(409, 'VERSION_CONFLICT', 'Package and bundle value input snapshots differ.');
      }
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      return { ok: false, code: 'N11_VALUE_ADMISSION_INVALID', message: error.message };
    }
    return {
      ok: true,
      value: {
        bundle,
        n10Handoff: n10Handoff.value,
        packageRecord,
      },
    };
  }

  private n11LineageBlocker(
    payload: TopicSelectionV1bN11HarnessFrozenInputPayload,
    loaded: N11LoadedContext,
  ): { code: string; message: string } | null {
    const handoffPayload = loaded.n10Handoff.payload as TopicSelectionV1bN10ToN11HandoffPayload;
    if (
      handoffPayload.draft_topic_package_hash !== payload.draft_topic_package_hash
      || handoffPayload.value_disposition_hash !== payload.value_disposition_hash
      || !refsEqual(handoffPayload.draft_topic_package_ref, payload.draft_topic_package_ref)
      || !refsEqual(handoffPayload.value_disposition_ref, payload.value_disposition_ref)
    ) {
      return {
        code: 'N11_N10_HANDOFF_PAYLOAD_MISMATCH',
        message: 'N11 frozen payload does not match the persisted N10-to-N11 handoff artifact.',
      };
    }
    if (loaded.packageRecord.package_readiness_status !== 'ready_for_promotion_review'
      || loaded.bundle.bundle_status !== 'ready_for_promotion_review') {
      return {
        code: 'N11_NON_PUBLISHABLE_PACKAGE',
        message: 'N11 can only publish ready draft packages and ready v1c input bundles.',
      };
    }
    if (hashN10PackageAuthority(loaded.packageRecord) !== payload.draft_topic_package_hash) {
      return {
        code: 'N11_DRAFT_TOPIC_PACKAGE_HASH_MISMATCH',
        message: 'N11 draft topic package hash does not match persisted authority.',
      };
    }
    if (hashN10V1cInputBundleAuthority(loaded.bundle) !== payload.v1c_input_bundle_hash) {
      return {
        code: 'N11_V1C_INPUT_BUNDLE_HASH_MISMATCH',
        message: 'N11 v1c input bundle hash does not match persisted authority.',
      };
    }
    if (loaded.bundle.topic_package_id !== loaded.packageRecord.topic_package_id
      || loaded.packageRecord.v1c_input_bundle_id !== loaded.bundle.v1b_to_v1c_input_bundle_id) {
      return {
        code: 'N11_MISSING_PACKAGE_LINEAGE',
        message: 'N11 v1c input bundle does not point back to the frozen draft package.',
      };
    }
    return null;
  }

  private async resolveSourceHandoff(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    handoffKind: TopicSelectionV1bWorkflowHarnessHandoffKind,
    expectedHash: string,
    codePrefix: string,
  ): Promise<{ ok: true; value: TopicSelectionV1bWorkflowHarnessHandoff } | { ok: false; code: string; message: string }> {
    for (const sourceRef of input.frozen_input.source_refs) {
      if (sourceRef.ref_type !== 'artifact_ref') {
        continue;
      }
      const artifact = await this.controlPlane.getArtifactRef(sourceRef.ref_id);
      if (!isHandoffArtifactPayload(artifact?.payload, handoffKind)) {
        continue;
      }
      const handoff = artifact.payload as unknown as TopicSelectionV1bWorkflowHarnessHandoff;
      if (canonicalHash(handoff) !== expectedHash) {
        return {
          ok: false,
          code: `${codePrefix}_${handoffKind.toUpperCase()}_HASH_MISMATCH`,
          message: `${codePrefix} source handoff hash does not match the persisted ${handoffKind} artifact.`,
        };
      }
      return { ok: true, value: handoff };
    }
    return {
      ok: false,
      code: `${codePrefix}_${handoffKind.toUpperCase()}_NOT_FOUND`,
      message: `${codePrefix} frozen input source_refs must include the persisted ${handoffKind} artifact.`,
    };
  }

  private materializeN7TopicQuestion(input: {
    acceptedRiskRefs: TopicSelectionFunctionalRef[];
    candidate: TopicSelectionTopicQuestionCandidateRecord;
    candidateSet: TopicSelectionTopicQuestionCandidateSetRecord;
    decisionId: string;
    frame: TopicSelectionQuestionFrameRecord;
    refinement: TopicSelectionV1bN9QuestionRefinementPayload | null;
    previous: N7LoadedContext['refinement'];
    run: TopicSelectionFormTopicQuestionRunRecord;
    workflowRunId: string | null;
  }): TopicSelectionV1bTopicQuestionMaterialization {
    const { acceptedRiskRefs, candidate, candidateSet, decisionId, frame, refinement, run } = input;
    const baselineContract = input.previous?.previousContract ?? candidate;
    const baselinePlan = input.previous?.previousAnswerabilityPlan ?? candidate.answerability_plan_payload;
    const updates = refinement?.updates;
    const mainQuestion = updates?.main_question ?? baselineContract.main_question;
    const contributionHypothesis = updates?.contribution_hypothesis ?? baselineContract.contribution_hypothesis;
    const evaluationSetting = updates?.evaluation_setting ?? baselinePlan.evaluation_setting;
    const now = this.now();
    const questionId = this.idFactory('topic_question');
    const researchRecordId = this.idFactory('topic_record');
    const contractId = this.idFactory('topic_question_contract');
    const answerabilityPlanId = this.idFactory('topic_question_answerability_plan');
    const contractVersion = versionFromId(contractId);
    const question: TopicSelectionTopicQuestionRecord = {
      topic_question_id: questionId,
      workspace_id: candidate.workspace_id ?? null,
      title_card_id: candidate.title_card_id,
      research_record_id: researchRecordId,
      research_slice_id: candidate.research_slice_id,
      research_slice_version: candidate.research_slice_version,
      source_validated_need_ids: candidate.source_validated_need_refs.map((ref) => ref.ref_id),
      source_candidate_set_id: candidateSet.topic_question_candidate_set_id,
      source_candidate_id: candidate.topic_question_candidate_id,
      selection_decision_id: decisionId,
      active_question_contract_id: contractId,
      main_question: mainQuestion,
      sub_questions: candidate.sub_questions,
      question_type: candidate.question_type,
      contribution_hypothesis: contributionHypothesis,
      status: 'active',
      created_at: now,
      updated_at: now,
    };
    const evidenceRefs = this.n7BuildEvidenceRefs({
      candidate,
      contractId,
      mappedQuestion: mainQuestion,
      questionId,
      titleCardId: candidate.title_card_id,
      workspaceId: candidate.workspace_id ?? null,
    });
    const contractPayload = {
      accepted_risk_refs: acceptedRiskRefs,
      answerability_plan_id: answerabilityPlanId,
      candidate_hash: hashN6CandidateAuthority(candidate),
      contract_id: contractId,
      frame_hash: canonicalHash(frame),
      refinement_hash: refinement ? canonicalHash(refinement) : null,
      ...(input.previous ? { previous_contract_hash: hashN7ContractAuthority(input.previous.previousContract) } : {}),
      selection_decision_id: decisionId,
    };
    const contract: TopicSelectionTopicQuestionContractRecord = {
      topic_question_contract_id: contractId,
      workspace_id: candidate.workspace_id ?? null,
      title_card_id: candidate.title_card_id,
      topic_question_id: questionId,
      version: contractVersion,
      answerability_plan_id: answerabilityPlanId,
      source_research_slice_id: candidate.research_slice_id,
      source_research_slice_version: candidate.research_slice_version,
      source_candidate_id: candidate.topic_question_candidate_id,
      selection_decision_id: decisionId,
      input_snapshot_ref: buildRef('input_snapshot', run.input_snapshot_id ?? run.form_topic_question_run_id, candidate.title_card_id),
      contract_hash: canonicalHash(contractPayload),
      main_question: mainQuestion,
      question_type: candidate.question_type,
      contribution_hypothesis: contributionHypothesis,
      target_setting: frame.target_setting,
      target_community: frame.target_community,
      expected_claim: updates?.expected_claim ?? baselineContract.expected_claim,
      fallback_claim: updates?.fallback_claim ?? baselineContract.fallback_claim,
      max_claim_strength: candidate.max_claim_strength,
      evaluation_route: evaluationSetting,
      claim_ceiling: n7FrameClaimCeiling(frame),
      prohibited_claims: uniqueStrings([
        ...candidate.boundary_check_payload.prohibited_claims,
        ...n7FrameStringArray(frame, 'inherited_non_goals'),
      ]),
      required_evidence_categories: n7RequiredEvidenceCategories(evidenceRefs),
      allowed_refinements: candidate.boundary_check_payload.allowed_refinements,
      stop_reopen_conditions: candidate.falsification_conditions_payload.map((condition) => condition.statement),
      accepted_risk_refs: acceptedRiskRefs,
      risk_notes: updates?.risk_notes ?? baselineContract.risk_notes,
      status: 'active',
      created_by_workflow_run_id: input.workflowRunId,
      artifact_refs: run.artifact_refs,
      created_at: now,
      updated_at: now,
    };
    const answerabilityPlan: TopicSelectionTopicQuestionAnswerabilityPlanRecord = {
      topic_question_answerability_plan_id: answerabilityPlanId,
      workspace_id: candidate.workspace_id ?? null,
      title_card_id: candidate.title_card_id,
      topic_question_id: questionId,
      topic_question_contract_id: contractId,
      answerability_verdict: candidate.answerability_verdict,
      datasets_or_resources: candidate.answerability_plan_payload.datasets_or_resources,
      metrics: updates?.metrics ?? baselinePlan.metrics,
      baselines: updates?.baselines ?? baselinePlan.baselines,
      ablations_or_comparisons: updates?.ablations_or_comparisons
        ?? baselinePlan.ablations_or_comparisons,
      evaluation_setting: evaluationSetting,
      dependency_risks: updates?.dependency_risks ?? baselinePlan.dependency_risks,
      open_dependencies: updates?.open_dependencies ?? baselinePlan.open_dependencies,
      known_gaps: updates?.known_gaps ?? baselinePlan.known_gaps,
      required_evidence_refs: candidate.answerability_plan_payload.required_evidence_refs,
      created_at: now,
    };
    return {
      answerability_plan: answerabilityPlan,
      assumption_refs: this.n7BuildAssumptionRefs({
        candidate,
        contractId,
        frame,
        questionId,
        titleCardId: candidate.title_card_id,
        workspaceId: candidate.workspace_id ?? null,
      }),
      boundary_refs: this.n7BuildBoundaryRefs({
        candidate,
        contractId,
        mappedQuestion: mainQuestion,
        questionId,
        titleCardId: candidate.title_card_id,
        workspaceId: candidate.workspace_id ?? null,
      }),
      evidence_refs: evidenceRefs,
      falsification_conditions: candidate.falsification_conditions_payload.map((condition) => ({
        topic_question_falsification_condition_id: this.idFactory('topic_question_falsification_condition'),
        workspace_id: candidate.workspace_id ?? null,
        title_card_id: candidate.title_card_id,
        topic_question_contract_id: contractId,
        condition_type: condition.condition_type,
        severity: condition.severity,
        statement: condition.statement,
        trigger_evidence_refs: condition.trigger_evidence_refs,
        trigger_source_refs: condition.trigger_source_refs,
        related_contract_fields: condition.related_contract_fields,
        expected_action: condition.expected_action,
        check_timing: condition.check_timing,
        confidence: condition.confidence,
        status: 'active',
        created_at: now,
      })),
      need_refs: candidate.source_validated_need_refs.map((needRef) => ({
        topic_question_need_ref_id: this.idFactory('topic_question_need_ref'),
        workspace_id: candidate.workspace_id ?? null,
        title_card_id: candidate.title_card_id,
        topic_question_id: questionId,
        topic_question_contract_id: contractId,
        validated_need_ref: needRef,
        source_need_candidate_ref: null,
        role: needRef.ref_id === run.validated_need_ref.ref_id ? 'primary' : 'supporting',
        inherited_from_research_slice_id: candidate.research_slice_id,
        coverage_note: 'Inherited through selected ResearchSlice; N7 does not revalidate mutable need state.',
        created_at: now,
      })),
      topic_question: question,
      topic_question_contract: contract,
    };
  }

  private n7BuildEvidenceRefs(input: {
    candidate: TopicSelectionTopicQuestionCandidateRecord;
    mappedQuestion: string;
    questionId: string;
    contractId: string;
    titleCardId: string;
    workspaceId: string | null;
  }): TopicSelectionTopicQuestionEvidenceRefRecord[] {
    const now = this.now();
    const byRole = [
      ['support', input.candidate.traceability_check_payload.support_evidence_refs],
      ['challenge', input.candidate.traceability_check_payload.challenge_evidence_refs],
      ['claim', uniqueRefs([
        ...input.candidate.answerability_plan_payload.required_evidence_refs,
        ...input.candidate.traceability_check_payload.mapped_evidence_refs,
      ])],
      ['baseline', input.candidate.traceability_check_payload.baseline_evidence_refs],
      ['context', input.candidate.traceability_check_payload.context_evidence_refs],
    ] as const;
    return byRole.flatMap(([role, refs]) => refs.map((evidenceRef) => ({
      topic_question_evidence_ref_id: this.idFactory('topic_question_evidence_ref'),
      workspace_id: input.workspaceId,
      title_card_id: input.titleCardId,
      topic_question_id: input.questionId,
      topic_question_contract_id: input.contractId,
      evidence_ref: evidenceRef,
      evidence_role: role,
      mapped_question_part: input.mappedQuestion,
      rationale: `Mapped as ${role} evidence for the N7 materialized TopicQuestionContract.`,
      source_locator_snapshot: {},
      created_at: now,
    } satisfies TopicSelectionTopicQuestionEvidenceRefRecord)));
  }

  private n7BuildBoundaryRefs(input: {
    candidate: TopicSelectionTopicQuestionCandidateRecord;
    mappedQuestion: string;
    questionId: string;
    contractId: string;
    titleCardId: string;
    workspaceId: string | null;
  }): TopicSelectionTopicQuestionBoundaryRefRecord[] {
    const now = this.now();
    const preserved = input.candidate.boundary_check_payload.preserved_boundary_refs.map((ref) => ({
      ref,
      kind: 'preserved' as const,
    }));
    const excluded = input.candidate.boundary_check_payload.excluded_boundary_refs.map((ref) => ({
      ref,
      kind: 'excluded' as const,
    }));
    return [...preserved, ...excluded].map(({ ref, kind }) => ({
      topic_question_boundary_ref_id: this.idFactory('topic_question_boundary_ref'),
      workspace_id: input.workspaceId,
      title_card_id: input.titleCardId,
      topic_question_id: input.questionId,
      topic_question_contract_id: input.contractId,
      research_slice_boundary_id: ref.ref_id,
      boundary_kind: kind,
      question_part: input.mappedQuestion,
      note: kind === 'excluded'
        ? 'Excluded boundary preserved by the TopicQuestionContract.'
        : 'Included boundary preserved by the TopicQuestionContract.',
      created_at: now,
    }));
  }

  private n7BuildAssumptionRefs(input: {
    candidate: TopicSelectionTopicQuestionCandidateRecord;
    frame: TopicSelectionQuestionFrameRecord;
    questionId: string;
    contractId: string;
    titleCardId: string;
    workspaceId: string | null;
  }): TopicSelectionTopicQuestionAssumptionRefRecord[] {
    const now = this.now();
    const selectedAssumptionKeys = new Set(input.frame.assumption_refs.map((ref) => refKey(ref)));
    const inheritedAssumptions = Array.isArray(input.frame.frame_payload.inherited_assumptions)
      ? input.frame.frame_payload.inherited_assumptions
      : [];
    const inheritedRefs = inheritedAssumptions
      .filter((value): value is TopicSelectionResearchSliceAssumptionRecord => isRecord(value)
        && typeof value.research_slice_assumption_id === 'string')
      .filter((assumption) => selectedAssumptionKeys.has(refKey(
        buildRef('research_slice_assumption', assumption.research_slice_assumption_id, assumption.title_card_id),
      )))
      .map((assumption) => ({
        topic_question_assumption_ref_id: this.idFactory('topic_question_assumption_ref'),
        workspace_id: input.workspaceId,
        title_card_id: input.titleCardId,
        topic_question_id: input.questionId,
        topic_question_contract_id: input.contractId,
        assumption_type: assumption.assumption_type,
        statement: assumption.statement,
        source_assumption_id: assumption.research_slice_assumption_id,
        evidence_refs: assumption.evidence_refs,
        risk_level: assumption.risk_level,
        status: assumption.status,
        created_at: now,
      } satisfies TopicSelectionTopicQuestionAssumptionRefRecord));
    const unmapped = input.candidate.traceability_check_payload.unmapped_assumptions.map((statement) => ({
      topic_question_assumption_ref_id: this.idFactory('topic_question_assumption_ref'),
      workspace_id: input.workspaceId,
      title_card_id: input.titleCardId,
      topic_question_id: input.questionId,
      topic_question_contract_id: input.contractId,
      assumption_type: 'dependency',
      statement,
      source_assumption_id: null,
      evidence_refs: [],
      risk_level: 'unknown',
      status: 'open',
      created_at: now,
    } satisfies TopicSelectionTopicQuestionAssumptionRefRecord));
    return [...inheritedRefs, ...unmapped];
  }

  private async recordN7DebateAdmissionArtifact(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    payload: TopicSelectionV1bN7HarnessFrozenInputPayload,
    choice: N7CandidateChoice,
    support: N7SupportContext,
  ): Promise<{ ref: TopicSelectionFunctionalRef; hash: string; payload: Record<string, unknown> }> {
    const review = support.debateAdmission?.payload;
    const admissionPayload = {
      active_candidate_hash: choice.candidateHash,
      active_candidate_ref: buildRef('topic_question_candidate', choice.candidate.topic_question_candidate_id, choice.candidate.title_card_id),
      debate_level: review?.debate_level ?? 'compact_assessment_debate',
      high_value_signal_codes: review?.high_value_signal_codes ?? [],
      input_mode: payload.input_mode,
      n6_handoff_hash: payload.n6_handoff_hash,
      recommended_profile_id: review?.recommended_profile_id
        ?? TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_PROFILE_IDS.topic_value_assessment_single_agent,
      risk_signal_codes: review?.risk_signal_codes ?? [],
      source_support_hash: support.debateAdmission?.payloadHash ?? null,
    };
    const hash = canonicalHash(admissionPayload);
    const artifact = await this.controlPlane.recordArtifactRef({
      workspace_id: input.workspace_id ?? null,
      title_card_id: input.title_card_id ?? choice.candidate.title_card_id,
      artifact_kind: 'structured_output',
      storage_kind: 'inline',
      workflow_run_id: input.workflow_run_id,
      payload: admissionPayload,
      created_by: input.created_by ?? 'system',
    });
    return {
      hash,
      payload: admissionPayload,
      ref: buildRef('artifact_ref', artifact.artifact_ref_id, artifact.title_card_id ?? input.title_card_id ?? null),
    };
  }

  private buildN7ToN8TopicQuestionContractContextProjection(input: {
    request: TopicSelectionV1bWorkflowHarnessRunRequest;
    frozenPayload: TopicSelectionV1bN7HarnessFrozenInputPayload;
    handoffPayload: TopicSelectionV1bN7ToN8HandoffPayload;
    handoffRef: TopicSelectionFunctionalRef;
    handoffHash: string;
    support: N7SupportContext;
  }): TopicSelectionV1bN7ToN8TopicQuestionContractContextProjection {
    const supportRefs = this.n7SupportRefs(input.support);
    return {
      schema_version: TOPIC_SELECTION_V1B_N7_RUNTIME_CONTEXT_PROJECTION_SCHEMA_VERSION,
      projection_kind: 'v1b_n7_to_n8_topic_question_contract_context',
      node_id: 'topic-selection.v1b.materialize-topic-question-contract.v1',
      workflow_run_id: input.request.workflow_run_id,
      node_attempt_id: input.request.node_attempt_id,
      route_decision: 'invoke_next',
      non_authority: true,
      context_cache_scope: 'process_local_runtime_only',
      context_authority: 'non_authority_runtime_context',
      source_refs: uniqueRefs([
        ...input.request.frozen_input.source_refs,
        input.handoffRef,
        input.handoffPayload.topic_question_ref,
        input.handoffPayload.topic_question_contract_ref,
        input.handoffPayload.answerability_plan_ref,
        input.handoffPayload.trial_ledger_ref,
        input.handoffPayload.topic_question_candidate_set_ref,
        input.handoffPayload.active_candidate_ref,
        input.handoffPayload.selected_research_slice_ref,
        input.handoffPayload.n8_debate_admission_ref,
        input.handoffPayload.candidate_grouping_ref,
      ]),
      source_hashes: {
        frozen_input_hash: input.request.frozen_input.frozen_input_hash ?? canonicalHash(input.request.frozen_input),
        n6_handoff_hash: input.frozenPayload.n6_handoff_hash,
        n7_handoff_hash: input.handoffHash,
        topic_question_hash: input.handoffPayload.topic_question_hash,
        topic_question_contract_hash: input.handoffPayload.topic_question_contract_hash,
        answerability_plan_hash: input.handoffPayload.answerability_plan_hash,
        trial_ledger_hash: input.handoffPayload.trial_ledger_hash,
        topic_question_candidate_set_hash: input.handoffPayload.topic_question_candidate_set_hash,
        active_candidate_hash: input.handoffPayload.active_candidate_hash,
        selected_research_slice_hash: input.handoffPayload.selected_research_slice_hash,
        n8_debate_admission_hash: input.handoffPayload.n8_debate_admission_hash,
        ...((input.frozenPayload.input_mode === 'refinement_from_n9'
          || input.frozenPayload.input_mode === 'reviewed_refinement') ? {
          n9_handoff_hash: input.frozenPayload.n9_handoff_hash,
          previous_topic_question_contract_hash:
            input.frozenPayload.previous_topic_question_contract_hash,
          question_refinement_hash: canonicalHash(input.frozenPayload.question_refinement),
          value_disposition_hash: input.frozenPayload.value_disposition_hash,
        } : {}),
        ...(input.frozenPayload.input_mode === 'reviewed_refinement' ? {
          previous_n7_handoff_hash: input.frozenPayload.current_n7_handoff_hash,
          refinement_evidence_ceiling_hash: input.frozenPayload.evidence_ceiling_hash,
          source_checkpoint_decision_ref_hash:
            canonicalHash(input.frozenPayload.source_checkpoint_decision_ref),
        } : {}),
        ...(input.handoffPayload.candidate_grouping_hash
          ? { candidate_grouping_hash: input.handoffPayload.candidate_grouping_hash }
          : {}),
      },
      support_refs: supportRefs,
      support_hashes: this.n7SupportHashes(input.support),
      preserved_fact_kinds: [
        'topic_question_contract',
        'answerability_plan',
        'active_candidate_identity',
        'candidate_set_identity',
        'trial_ledger',
        'n8_debate_admission',
        'candidate_grouping',
        'accepted_risk_refs',
        'risk_gap_recheck_hints',
        ...((input.frozenPayload.input_mode === 'refinement_from_n9'
          || input.frozenPayload.input_mode === 'reviewed_refinement')
          ? ['n9_question_refinement_lineage']
          : []),
        ...(input.frozenPayload.input_mode === 'reviewed_refinement'
          ? ['refinement_delta_debate_admission', 'question_checkpoint_loopback']
          : []),
      ],
      n7_handoff_ref: input.handoffRef,
      n7_handoff_hash: input.handoffHash,
      topic_question_ref: input.handoffPayload.topic_question_ref,
      topic_question_hash: input.handoffPayload.topic_question_hash,
      topic_question_contract_ref: input.handoffPayload.topic_question_contract_ref,
      topic_question_contract_hash: input.handoffPayload.topic_question_contract_hash,
      answerability_plan_ref: input.handoffPayload.answerability_plan_ref,
      answerability_plan_hash: input.handoffPayload.answerability_plan_hash,
      trial_ledger_ref: input.handoffPayload.trial_ledger_ref,
      trial_ledger_hash: input.handoffPayload.trial_ledger_hash,
      topic_question_candidate_set_ref: input.handoffPayload.topic_question_candidate_set_ref,
      topic_question_candidate_set_hash: input.handoffPayload.topic_question_candidate_set_hash,
      active_candidate_ref: input.handoffPayload.active_candidate_ref,
      active_candidate_hash: input.handoffPayload.active_candidate_hash,
      selected_research_slice_ref: input.handoffPayload.selected_research_slice_ref,
      selected_research_slice_hash: input.handoffPayload.selected_research_slice_hash,
      n8_debate_admission_ref: input.handoffPayload.n8_debate_admission_ref,
      n8_debate_admission_hash: input.handoffPayload.n8_debate_admission_hash,
      candidate_grouping_ref: input.handoffPayload.candidate_grouping_ref,
      candidate_grouping_hash: input.handoffPayload.candidate_grouping_hash,
    };
  }

  private buildN7ToN6FailedTrialLoopbackContextProjection(input: {
    request: TopicSelectionV1bWorkflowHarnessRunRequest;
    frozenPayload: TopicSelectionV1bN7HarnessFrozenInputPayload;
    candidateSetRef: TopicSelectionFunctionalRef;
    support: N7SupportContext;
    choice: { failedCandidateIds: string[] };
  }): TopicSelectionV1bN7ToN6FailedTrialLoopbackContextProjection {
    const synthesis = input.support.failedTrialSynthesis;
    if (!synthesis?.artifact.normalized_output_ref) {
      throw new AppError(500, 'INTERNAL_ERROR', 'N7 loopback projection requires failed-trial synthesis support.');
    }
    const exhaustedCandidateHashes = synthesis.payload.exhausted_candidate_refs.map((candidateRef) => {
      const index = input.frozenPayload.admissible_candidate_refs.findIndex((ref) =>
        refsEqual(ref, candidateRef));
      const candidateHash = input.frozenPayload.admissible_candidate_hashes[index];
      if (!candidateHash) {
        throw new AppError(500, 'INTERNAL_ERROR', 'N7 loopback projection cannot hash an unknown exhausted candidate ref.');
      }
      return candidateHash;
    });
    const sourceHashes: Record<string, string> = {
      frozen_input_hash: input.request.frozen_input.frozen_input_hash ?? canonicalHash(input.request.frozen_input),
      n6_handoff_hash: input.frozenPayload.n6_handoff_hash,
      topic_question_candidate_set_hash: input.frozenPayload.topic_question_candidate_set_hash,
      failed_trial_synthesis_hash: synthesis.payloadHash,
      selected_research_slice_hash: input.frozenPayload.selected_research_slice_hash,
    };
    if (input.frozenPayload.input_mode === 'feedback_from_n8') {
      sourceHashes.n8_feedback_hash = input.frozenPayload.n8_feedback_hash;
      sourceHashes.n8_feedback_payload_hash = input.frozenPayload.n8_feedback_payload_hash;
    }
    return {
      schema_version: TOPIC_SELECTION_V1B_N7_RUNTIME_CONTEXT_PROJECTION_SCHEMA_VERSION,
      projection_kind: 'v1b_n7_to_n6_failed_trial_loopback_context',
      node_id: 'topic-selection.v1b.materialize-topic-question-contract.v1',
      workflow_run_id: input.request.workflow_run_id,
      node_attempt_id: input.request.node_attempt_id,
      route_decision: 'loopback',
      non_authority: true,
      context_cache_scope: 'process_local_runtime_only',
      context_authority: 'non_authority_runtime_context',
      source_refs: uniqueRefs([
        ...input.request.frozen_input.source_refs,
        input.candidateSetRef,
        input.frozenPayload.selected_research_slice_ref,
        input.frozenPayload.input_mode === 'feedback_from_n8' ? input.frozenPayload.n8_feedback_ref : null,
        synthesis.artifact.normalized_output_ref,
        ...synthesis.payload.exhausted_candidate_refs,
        ...synthesis.payload.affected_refs,
      ]),
      source_hashes: sourceHashes,
      support_refs: this.n7SupportRefs(input.support),
      support_hashes: this.n7SupportHashes(input.support),
      preserved_fact_kinds: [
        'failure_reason_codes',
        'failed_candidate_identity',
        'failed_candidate_hashes',
        'n8_feedback',
        'previous_n7_handoff',
        'regeneration_hints',
        'loopback_target',
        'risk_gap_recheck_hints',
      ],
      loopback_target_code: 'n7_loopback_to_n6',
      topic_question_candidate_set_ref: input.candidateSetRef,
      topic_question_candidate_set_hash: input.frozenPayload.topic_question_candidate_set_hash,
      n6_handoff_hash: input.frozenPayload.n6_handoff_hash,
      n8_feedback_ref: input.frozenPayload.input_mode === 'feedback_from_n8' ? input.frozenPayload.n8_feedback_ref : null,
      n8_feedback_hash: input.frozenPayload.input_mode === 'feedback_from_n8' ? input.frozenPayload.n8_feedback_hash : null,
      failed_trial_synthesis_ref: synthesis.artifact.normalized_output_ref,
      failed_trial_synthesis_hash: synthesis.payloadHash,
      exhausted_candidate_refs: synthesis.payload.exhausted_candidate_refs,
      exhausted_candidate_hashes: exhaustedCandidateHashes,
      failure_reason_codes: synthesis.payload.failure_reason_codes,
      n6_regeneration_hints: synthesis.payload.n6_regeneration_hints,
      synthesis_summary: synthesis.payload.synthesis_summary,
    };
  }

  private buildN6GateFailureRetryContextProjection(input: {
    request: TopicSelectionV1bWorkflowHarnessRunRequest;
    frozenPayload: TopicSelectionV1bN6HarnessFrozenInputPayload;
    blockedCandidateContexts: Record<string, unknown>[];
    loopbackPlan: N6LoopbackPlan;
    draftArtifact: TopicSelectionV1bWorkflowHarnessSemanticSupportArtifactRef;
    draftHash: string;
  }): TopicSelectionV1bN6GateFailureRetryContextProjection {
    const loopbackTargetCode = input.loopbackPlan.loopbackTargetCode;
    if (loopbackTargetCode !== 'n6_regenerate_candidates' && loopbackTargetCode !== 'n6_debate_escalation') {
      // The gate-failure retry projection is only built for the two candidate-regeneration loopbacks
      // (regenerate / debate-escalation), never the N5 slice rollback — guarded so the projection's
      // loopback_target_code stays within its 2-value contract union.
      throw new AppError(500, 'INTERNAL_ERROR', `N6 gate-failure retry projection cannot be built for loopback target ${loopbackTargetCode}.`);
    }
    if (!input.draftArtifact.normalized_output_ref) {
      throw new AppError(500, 'INTERNAL_ERROR', 'N6 gate-failure retry projection requires a failed draft output ref.');
    }
    const blockedCandidateContextHash = canonicalHash(input.blockedCandidateContexts);
    const failedDraftSourceHashesHash = canonicalHash(input.draftArtifact.source_hashes);
    const triageArtifactRef = input.loopbackPlan.triageArtifact?.normalized_output_ref ?? null;
    const triageArtifactHash = input.loopbackPlan.triageArtifact?.normalized_output_hash ?? null;
    const sourceHashes: Record<string, string> = {
      frozen_input_hash: input.request.frozen_input.frozen_input_hash ?? canonicalHash(input.request.frozen_input),
      n5_handoff_hash: input.frozenPayload.n5_handoff_hash,
      selected_research_slice_hash: input.frozenPayload.research_slice_hash,
      failed_draft_hash: input.draftHash,
      failed_draft_prompt_packet_hash: input.draftArtifact.prompt_packet_hash,
      failed_draft_source_hashes_hash: failedDraftSourceHashesHash,
      blocked_candidate_context_hash: blockedCandidateContextHash,
      failure_reason_codes_hash: canonicalHash(input.loopbackPlan.reasonCodes),
      regeneration_hints_hash: canonicalHash(input.loopbackPlan.regenerationHints),
    };
    if (input.loopbackPlan.triagePayloadHash) {
      sourceHashes.triage_payload_hash = input.loopbackPlan.triagePayloadHash;
    }
    return {
      schema_version: TOPIC_SELECTION_V1B_N6_RUNTIME_CONTEXT_PROJECTION_SCHEMA_VERSION,
      projection_kind: 'v1b_n6_gate_failure_retry_context',
      node_id: 'topic-selection.v1b.generate-topic-question-candidates.v1',
      workflow_run_id: input.request.workflow_run_id,
      node_attempt_id: input.request.node_attempt_id,
      route_decision: 'loopback',
      // byte-identical to the prior hardcoded value on the regenerate route (loopbackTargetCode is
      // 'n6_regenerate_candidates' there); carries 'n6_debate_escalation' on the escalation route.
      loopback_target_code: loopbackTargetCode,
      non_authority: true,
      context_cache_scope: 'process_local_runtime_only',
      context_authority: 'non_authority_runtime_context',
      source_refs: uniqueRefs([
        ...input.request.frozen_input.source_refs,
        input.frozenPayload.research_slice_ref,
        input.frozenPayload.research_slice_selection_ref,
        input.frozenPayload.research_slice_option_set_ref,
        input.frozenPayload.selected_slice_option_ref,
        input.draftArtifact.normalized_output_ref,
        triageArtifactRef,
        ...input.loopbackPlan.affectedRefs,
      ]),
      source_hashes: sourceHashes,
      support_refs: uniqueRefs([
        input.draftArtifact.normalized_output_ref,
        triageArtifactRef,
      ]),
      support_hashes: {
        failed_draft_hash: input.draftHash,
        failed_draft_prompt_packet_hash: input.draftArtifact.prompt_packet_hash,
        failed_draft_source_hashes_hash: failedDraftSourceHashesHash,
        blocked_candidate_context_hash: blockedCandidateContextHash,
        ...(triageArtifactHash ? { triage_artifact_hash: triageArtifactHash } : {}),
        ...(input.loopbackPlan.triagePayloadHash ? { triage_payload_hash: input.loopbackPlan.triagePayloadHash } : {}),
      },
      preserved_fact_kinds: [
        'failed_draft_identity',
        'blocked_candidate_context',
        'failure_reason_code',
        'regeneration_hint',
        'selected_slice_identity',
        'n5_handoff',
        'loopback_target',
        'risk_gap_recheck_hints',
      ],
      selected_research_slice_ref: input.frozenPayload.research_slice_ref,
      selected_research_slice_hash: input.frozenPayload.research_slice_hash,
      n5_handoff_hash: input.frozenPayload.n5_handoff_hash,
      failed_draft_ref: input.draftArtifact.normalized_output_ref,
      failed_draft_hash: input.draftHash,
      failed_draft_prompt_packet_hash: input.draftArtifact.prompt_packet_hash,
      failed_draft_source_hashes_hash: failedDraftSourceHashesHash,
      blocked_candidate_context: input.blockedCandidateContexts,
      blocked_candidate_context_hash: blockedCandidateContextHash,
      failure_reason_codes: input.loopbackPlan.reasonCodes,
      regeneration_hints: input.loopbackPlan.regenerationHints,
      triage_artifact_ref: triageArtifactRef,
      triage_artifact_hash: triageArtifactHash,
      triage_payload_hash: input.loopbackPlan.triagePayloadHash,
    };
  }

  private n7SupportRefs(support: N7SupportContext): TopicSelectionFunctionalRef[] {
    return uniqueRefs([
      support.grouping?.artifact.normalized_output_ref,
      support.debateAdmission?.artifact.normalized_output_ref,
      support.failedTrialSynthesis?.artifact.normalized_output_ref,
      support.deltaAdmission?.artifact.normalized_output_ref,
    ]);
  }

  private n7SupportHashes(support: N7SupportContext): Record<string, string> {
    return {
      ...(support.grouping ? { n7_candidate_grouping: support.grouping.payloadHash } : {}),
      ...(support.debateAdmission ? { n7_n8_debate_admission_review: support.debateAdmission.payloadHash } : {}),
      ...(support.failedTrialSynthesis ? { n7_failed_trial_synthesis: support.failedTrialSynthesis.payloadHash } : {}),
      ...(support.deltaAdmission ? { n7_n6_refinement_delta_admission: support.deltaAdmission.payloadHash } : {}),
    };
  }

  private n7Warnings(
    candidate: TopicSelectionTopicQuestionCandidateRecord,
    support: N7SupportContext,
    contract: TopicSelectionTopicQuestionContractRecord,
    reviewTriggers: string[],
    refinement: N7LoadedContext['refinement'] = null,
  ): TopicSelectionGateIssue[] {
    const warnings: TopicSelectionGateIssue[] = [];
    if (refinement) {
      warnings.push(warning(
        'N7_N9_REFINEMENT_APPLIED',
        'N7 materialized a new question contract from a current N9 refine_question disposition.',
        [
          buildRef(
            'value_disposition_decision',
            refinement.disposition.value_disposition_decision_id,
            refinement.disposition.title_card_id,
          ),
          buildRef(
            'topic_question_contract',
            refinement.previousContract.topic_question_contract_id,
            refinement.previousContract.title_card_id,
            refinement.previousContract.version,
          ),
        ],
      ));
    }
    if (support.grouping) {
      warnings.push(warning(
        'candidate_grouping_preserved',
        'N7 consumed frozen candidate grouping support before deterministic selection.',
        [support.grouping.artifact.normalized_output_ref!],
      ));
    }
    if (support.debateAdmission) {
      warnings.push(warning(
        'n8_debate_level_selected',
        'N7 consumed frozen N8 debate-admission support.',
        [support.debateAdmission.artifact.normalized_output_ref!],
      ));
    }
    for (const trigger of reviewTriggers) {
      warnings.push(warning(
        trigger,
        `N7 active candidate carries human review trigger ${trigger}.`,
        [buildRef('topic_question_candidate', candidate.topic_question_candidate_id, candidate.title_card_id)],
      ));
    }
    // Replacing contract notes does not resolve independent candidate risks.
    for (const risk of candidate.risk_notes) {
      if (contract.risk_notes.includes(risk)) continue;
      warnings.push(warning(
        'N7_ACTIVE_CANDIDATE_RISK_NOTE',
        risk,
        [buildRef('topic_question_candidate', candidate.topic_question_candidate_id, candidate.title_card_id)],
      ));
    }
    for (const risk of contract.risk_notes) {
      warnings.push(warning(
        'N7_ACTIVE_CONTRACT_RISK_NOTE',
        risk,
        [buildRef('topic_question_contract', contract.topic_question_contract_id, contract.title_card_id, contract.version)],
      ));
    }
    return warnings;
  }

  private async loadN5OptionSet(
    optionSetId: string,
  ): Promise<{ ok: true; value: N5LoadedOptionSet } | { ok: false; code: string; message: string }> {
    const repository = this.runnerDependencies.researchSliceRepository!;
    const optionSet = await repository.findOptionSetById(optionSetId);
    if (!optionSet) {
      return {
        ok: false,
        code: 'N5_OPTION_SET_NOT_FOUND',
        message: 'N5 requires the frozen N4 ResearchSliceOptionSet authority.',
      };
    }
    const [options, planRun] = await Promise.all([
      repository.listOptionsByOptionSetId(optionSet.research_slice_option_set_id),
      repository.findPlanRunById(optionSet.plan_research_slice_run_id),
    ]);
    if (!planRun) {
      return {
        ok: false,
        code: 'N5_PLAN_RUN_NOT_FOUND',
        message: 'N5 requires the N4 PlanResearchSliceRun lineage for selected-slice handoff.',
      };
    }
    if (options.length !== optionSet.option_count) {
      return {
        ok: false,
        code: 'N5_OPTION_SET_OPTION_COUNT_MISMATCH',
        message: 'N5 persisted ResearchSliceOption count does not match the option set authority.',
      };
    }
    return {
      ok: true,
      value: {
        optionSet,
        options,
        planRun,
      },
    };
  }

  private n5SelectionGateBlocker(
    payload: TopicSelectionV1bN5HarnessFrozenInputPayload,
    loaded: N5LoadedOptionSet,
    selectedOption: TopicSelectionResearchSliceOptionRecord | null,
  ): { code: string; message: string } | null {
    const accepted = payload.accepted_selection_payload;
    if (accepted.decision !== 'select') {
      return n5NonSelectGateBlocker(accepted);
    }
    if (!accepted.selected_option_ref || !accepted.selected_option_hash || !selectedOption) {
      return {
        code: 'N5_SELECTED_OPTION_NOT_FOUND',
        message: 'N5 selected option ref must resolve inside the frozen ResearchSliceOptionSet.',
      };
    }
    if (selectedOption.research_slice_option_set_id !== loaded.optionSet.research_slice_option_set_id) {
      return {
        code: 'N5_SELECTED_OPTION_SET_MISMATCH',
        message: 'N5 selected option belongs to a different ResearchSliceOptionSet.',
      };
    }
    if (!refsEqual(accepted.selected_option_ref, buildOptionRef(selectedOption))) {
      return {
        code: 'N5_SELECTED_OPTION_REF_MISMATCH',
        message: 'N5 selected_option_ref does not match the persisted ResearchSliceOption.',
      };
    }
    const selectedOptionHash = sharedHashResearchSliceOptionAuthority(selectedOption);
    if (accepted.selected_option_hash !== selectedOptionHash) {
      return {
        code: 'N5_SELECTED_OPTION_HASH_MISMATCH',
        message: 'N5 selected option hash does not match the persisted ResearchSliceOption authority.',
      };
    }
    if (selectedOption.status === 'blocked' || selectedOption.hard_blockers.length > 0) {
      return {
        code: 'N5_SELECTED_OPTION_BLOCKED',
        message: 'N5 cannot select a hard-blocked ResearchSlice option.',
      };
    }
    if (selectedOption.status === 'deferred' || selectedOption.status === 'rejected') {
      return {
        code: 'N5_SELECTED_OPTION_NON_SELECTABLE',
        message: 'N5 cannot select an option parked or dropped by the current N4 portfolio disposition.',
      };
    }
    if (
      (isHighRiskOption(selectedOption) || selectedOption.requires_human_review)
      && payload.authority_input_provider !== 'human_delegated'
      && accepted.accepted_risk_refs.length === 0
    ) {
      return {
        code: 'N5_HIGH_RISK_SELECTION_REQUIRES_ACCEPTED_RISK',
        message: 'N5 high-risk or human-review selections require human delegation or frozen accepted risk refs.',
      };
    }
    return null;
  }

  private n5SelectionWarnings(
    accepted: TopicSelectionV1bAcceptedSliceSelectionPayload,
    loaded: N5LoadedOptionSet,
    selectedOption: TopicSelectionResearchSliceOptionRecord | null,
  ): TopicSelectionGateIssue[] {
    const warnings: TopicSelectionGateIssue[] = [];
    if (accepted.accepted_risk_refs.length > 0) {
      warnings.push(warning(
        'SELECTION_RISK_ACCEPTED',
        'N5 selection carries accepted risk refs forward.',
        accepted.accepted_risk_refs,
      ));
    }
    if (selectedOption?.requires_human_review) {
      warnings.push(warning(
        'SELECTION_HUMAN_REVIEW_CONTEXT_CARRIED_FORWARD',
        'N5 selected option carries human-review context into downstream generation.',
        [buildOptionRef(selectedOption)],
      ));
    }
    if (accepted.decision === 'select' && loaded.options.some((option) => option.research_slice_option_id !== selectedOption?.research_slice_option_id)) {
      warnings.push(warning(
        'DEFERRED_CANDIDATE_PRESERVED',
        'N5 leaves non-selected ResearchSlice options preserved for explicit loopback instead of mutating them.',
        [buildOptionSetRef(loaded.optionSet)],
      ));
    }
    return uniqueIssues(warnings);
  }

  private buildN5DecisionRecord(input: {
    accepted: TopicSelectionV1bAcceptedSliceSelectionPayload;
    artifactRefs: TopicSelectionFunctionalRef[];
    controlPlaneRefs: PreparedAdmittedControlPlane;
    decisionId: string;
    decisionRef: TopicSelectionFunctionalRef;
    decidedBy: TopicSelectionActorType;
    input: TopicSelectionV1bWorkflowHarnessRunRequest;
    loaded: N5LoadedOptionSet;
    now: string;
    selectedOption: TopicSelectionResearchSliceOptionRecord | null;
    sliceRef: TopicSelectionFunctionalRef | null;
  }): TopicSelectionSliceSelectionDecisionRecord {
    const { accepted, loaded, selectedOption } = input;
    return {
      slice_selection_decision_id: input.decisionId,
      workspace_id: input.input.workspace_id ?? loaded.optionSet.workspace_id ?? null,
      title_card_id: loaded.optionSet.title_card_id,
      research_slice_option_set_id: loaded.optionSet.research_slice_option_set_id,
      selected_option_id: selectedOption?.research_slice_option_id ?? null,
      decision: accepted.decision,
      decided_by: input.decidedBy,
      selection_policy_version: input.input.policy_version,
      decision_basis: {
        ...accepted.decision_basis,
        option_count: loaded.options.length,
        option_set_ref: buildOptionSetRef(loaded.optionSet),
      },
      selection_rationale: accepted.selection_rationale,
      rejected_option_reasons: accepted.rejected_option_reasons.length > 0
        ? accepted.rejected_option_reasons
        : selectedOption
          ? defaultRejectedReasons(loaded.options, selectedOption)
          : [],
      hard_blockers: selectedOption?.hard_blockers ?? [],
      open_risks: selectedOption?.main_risks ?? [],
      unresolved_disagreements: loaded.optionSet.unresolved_disagreements,
      loopback_target: accepted.decision === 'select'
        ? null
        : accepted.loopback_target ?? defaultN5Loopback(accepted.decision),
      loopback_target_ref: accepted.loopback_target_ref,
      required_actions: accepted.required_actions,
      loopback_reason_code: accepted.decision === 'select'
        ? null
        : accepted.loopback_reason_code ?? accepted.decision,
      source_downstream_object_ref: null,
      creates_new_run_or_version: accepted.decision === 'request_more_options',
      confidence: accepted.confidence ?? selectedOption?.confidence ?? null,
      requires_human_review: accepted.requires_human_review || (selectedOption?.requires_human_review ?? false),
      human_review_reason: accepted.human_review_reason ?? (selectedOption ? humanReviewReason(selectedOption) : null),
      output_research_slice_ref: input.sliceRef,
      input_snapshot_id: input.controlPlaneRefs.inputSnapshot.input_snapshot_id,
      workflow_run_id: input.input.workflow_run_id,
      gate_result_id: input.controlPlaneRefs.gateResultRef.ref_id,
      transition_attempt_id: null,
      artifact_refs: input.artifactRefs,
      created_at: input.now,
    };
  }

  private buildN5ResearchSliceRecord(input: {
    accepted: TopicSelectionV1bAcceptedSliceSelectionPayload;
    artifactRefs: TopicSelectionFunctionalRef[];
    controlPlaneRefs: PreparedAdmittedControlPlane;
    decisionRef: TopicSelectionFunctionalRef;
    decidedBy: TopicSelectionActorType;
    input: TopicSelectionV1bWorkflowHarnessRunRequest;
    loaded: N5LoadedOptionSet;
    now: string;
    selectedOption: TopicSelectionResearchSliceOptionRecord;
    sliceId: string;
    sliceRef: TopicSelectionFunctionalRef;
    sliceVersion: string;
  }): TopicSelectionResearchSliceRecord {
    const inherited = this.inheritedConstraints(input.selectedOption);
    return {
      research_slice_id: input.sliceId,
      workspace_id: input.input.workspace_id ?? input.loaded.optionSet.workspace_id ?? null,
      title_card_id: input.loaded.optionSet.title_card_id,
      v1b_intake_snapshot_id: input.loaded.planRun.v1b_intake_snapshot_id,
      research_constraint_profile_id: input.loaded.planRun.research_constraint_profile_id,
      v1b_input_bundle_id: input.loaded.planRun.v1b_input_bundle_id,
      validated_need_id: input.loaded.planRun.validated_need_id,
      slice_version: input.sliceVersion,
      status: 'selected',
      v1b_intake_snapshot_ref: input.loaded.planRun.v1b_intake_snapshot_ref,
      research_constraint_profile_ref: input.loaded.planRun.research_constraint_profile_ref,
      readiness_assessment_ref: input.loaded.planRun.readiness_assessment_ref,
      v1b_input_bundle_ref: input.loaded.planRun.v1b_input_bundle_ref,
      validated_need_ref: input.loaded.planRun.validated_need_ref,
      evidence_map_ref: input.loaded.planRun.evidence_map_ref,
      search_run_ref: input.loaded.planRun.search_run_ref,
      search_plan_ref: input.loaded.planRun.search_plan_ref,
      literature_snapshot_ref: input.loaded.planRun.literature_snapshot_ref,
      source_option_set_ref: buildOptionSetRef(input.loaded.optionSet),
      source_option_ref: buildOptionRef(input.selectedOption),
      slice_selection_decision_ref: input.decisionRef,
      problem_space: input.selectedOption.problem_space,
      slice_statement: input.selectedOption.slice_statement,
      target_setting: input.selectedOption.target_setting,
      target_community: input.selectedOption.target_community,
      included_boundaries: input.selectedOption.included_boundaries,
      excluded_boundaries: input.selectedOption.excluded_boundaries,
      candidate_contribution_types: [input.selectedOption.contribution_type_candidate],
      preferred_contribution_type: input.selectedOption.contribution_type_candidate,
      contribution_rationale: input.accepted.selection_rationale,
      expected_claim: input.selectedOption.expected_claim,
      fallback_claim: input.selectedOption.fallback_claim,
      observable_success_criteria: input.selectedOption.observable_success_criteria,
      resource_assumptions: input.selectedOption.resource_assumptions,
      data_assumptions: input.selectedOption.data_assumptions,
      evaluation_path: input.selectedOption.evaluation_path,
      baseline_assumptions: input.selectedOption.baseline_assumptions,
      dependency_risks: input.selectedOption.dependency_risks,
      slice_budget: input.selectedOption.slice_budget,
      topic_question_guardrails: this.topicQuestionGuardrails(input.selectedOption, inherited),
      value_assessment_inputs: valueAssessmentInputs(input.selectedOption),
      must_preserve_boundaries: this.mustPreserveBoundaries(input.selectedOption, inherited),
      accepted_risk_refs: uniqueRefs([
        ...input.loaded.planRun.accepted_risk_refs,
        ...input.accepted.accepted_risk_refs,
      ]),
      memory_suggestion_refs: input.loaded.planRun.memory_suggestion_refs,
      recheck_request_refs: input.loaded.planRun.recheck_request_refs,
      gap_codes: input.loaded.planRun.gap_codes,
      non_goals: inherited.non_goals,
      claim_ceiling: inherited.claim_ceiling,
      decision_reason: input.accepted.selection_rationale,
      supersedes_research_slice_ref: null,
      superseded_by_research_slice_ref: null,
      input_snapshot_id: input.controlPlaneRefs.inputSnapshot.input_snapshot_id,
      workflow_run_id: input.input.workflow_run_id,
      gate_result_id: input.controlPlaneRefs.gateResultRef.ref_id,
      transition_attempt_id: null,
      trace_snapshot_id: null,
      artifact_refs: input.artifactRefs,
      created_by: input.decidedBy,
      created_at: input.now,
      updated_at: input.now,
    };
  }

  private buildN5EvidenceRows(
    researchSlice: TopicSelectionResearchSliceRecord,
    option: TopicSelectionResearchSliceOptionRecord,
  ): TopicSelectionResearchSliceEvidenceRefRecord[] {
    const rows: TopicSelectionResearchSliceEvidenceRefRecord[] = [];
    const push = (
      evidenceRefs: TopicSelectionFunctionalRef[],
      evidenceRole: TopicSelectionResearchSliceEvidenceRole,
      rationale: string,
    ) => {
      for (const evidenceRef of evidenceRefs) {
        rows.push({
          research_slice_evidence_ref_id: this.idFactory('research_slice_evidence_ref'),
          workspace_id: researchSlice.workspace_id ?? null,
          title_card_id: researchSlice.title_card_id,
          research_slice_id: researchSlice.research_slice_id,
          evidence_ref: evidenceRef,
          evidence_role: evidenceRole,
          rationale,
          evidence_strength_snapshot: {},
          source_locator_snapshot: {},
          created_at: this.now(),
        });
      }
    };
    push(option.support_evidence_refs, 'support', 'Selected option support evidence.');
    push(option.challenge_evidence_refs, 'challenge', 'Selected option challenge evidence.');
    push(option.baseline_evidence_refs, 'baseline', 'Selected option baseline evidence.');
    push(option.context_evidence_refs, 'context', 'Selected option context evidence.');
    return rows;
  }

  private buildN5BoundaryRows(
    researchSlice: TopicSelectionResearchSliceRecord,
    option: TopicSelectionResearchSliceOptionRecord,
    inherited: InheritedConstraints,
  ): TopicSelectionResearchSliceBoundaryRecord[] {
    return [
      ...option.included_boundaries.map((boundary) =>
        this.n5BoundaryRow(researchSlice, 'included', 'selected_option', boundary, 'Included by selected ResearchSlice option.', option.support_evidence_refs)
      ),
      ...option.excluded_boundaries.map((boundary) =>
        this.n5BoundaryRow(researchSlice, 'excluded', 'selected_option', boundary, 'Excluded by selected ResearchSlice option.', option.challenge_evidence_refs)
      ),
      ...inherited.non_goals.map((nonGoal) =>
        this.n5BoundaryRow(researchSlice, 'excluded', 'constraint_non_goal', nonGoal, 'Inherited ResearchConstraintProfile non-goal.', [])
      ),
    ];
  }

  private buildN5AssumptionRows(
    researchSlice: TopicSelectionResearchSliceRecord,
    option: TopicSelectionResearchSliceOptionRecord,
  ): TopicSelectionResearchSliceAssumptionRecord[] {
    return [
      ...option.resource_assumptions.map((assumption) =>
        this.n5AssumptionRow(researchSlice, 'resource', assumption, option.execution_risk)
      ),
      ...option.data_assumptions.map((assumption) =>
        this.n5AssumptionRow(researchSlice, 'data', assumption, option.execution_risk)
      ),
      ...option.baseline_assumptions.map((assumption) =>
        this.n5AssumptionRow(researchSlice, 'baseline', assumption, option.baseline_risk)
      ),
      this.n5AssumptionRow(researchSlice, 'evaluation', option.evaluation_path, option.scope_risk),
      ...option.dependency_risks.map((risk) =>
        this.n5AssumptionRow(researchSlice, 'dependency', risk, option.execution_risk)
      ),
    ];
  }

  private n5BoundaryRow(
    researchSlice: TopicSelectionResearchSliceRecord,
    boundaryKind: TopicSelectionResearchSliceBoundaryKind,
    boundaryType: string,
    statement: string,
    reason: string,
    evidenceRefs: TopicSelectionFunctionalRef[],
  ): TopicSelectionResearchSliceBoundaryRecord {
    return {
      research_slice_boundary_id: this.idFactory('research_slice_boundary'),
      workspace_id: researchSlice.workspace_id ?? null,
      title_card_id: researchSlice.title_card_id,
      research_slice_id: researchSlice.research_slice_id,
      boundary_kind: boundaryKind,
      boundary_type: boundaryType,
      statement,
      reason,
      evidence_refs: evidenceRefs,
      created_at: this.now(),
    };
  }

  private n5AssumptionRow(
    researchSlice: TopicSelectionResearchSliceRecord,
    assumptionType: TopicSelectionResearchSliceAssumptionType,
    statement: string,
    riskLevel: TopicSelectionResearchSliceOptionRecord['execution_risk'],
  ): TopicSelectionResearchSliceAssumptionRecord {
    return {
      research_slice_assumption_id: this.idFactory('research_slice_assumption'),
      workspace_id: researchSlice.workspace_id ?? null,
      title_card_id: researchSlice.title_card_id,
      research_slice_id: researchSlice.research_slice_id,
      assumption_type: assumptionType,
      statement,
      status: 'active',
      evidence_refs: [],
      risk_level: riskLevel,
      created_at: this.now(),
    };
  }

  private async loadN6Context(
    payload: TopicSelectionV1bN6HarnessFrozenInputPayload,
  ): Promise<{ ok: true; value: N6LoadedContext } | { ok: false; code: string; message: string }> {
    const repository = this.runnerDependencies.researchSliceRepository!;
    const [
      researchSlice,
      selectionDecision,
      optionSet,
      selectedOption,
      evidenceRefs,
      boundaries,
      assumptions,
    ] = await Promise.all([
      repository.findResearchSliceById(payload.research_slice_ref.ref_id),
      repository.findSelectionDecisionById(payload.research_slice_selection_ref.ref_id),
      repository.findOptionSetById(payload.research_slice_option_set_ref.ref_id),
      repository.findOptionById(payload.selected_slice_option_ref.ref_id),
      repository.listEvidenceRefsByResearchSliceId(payload.research_slice_ref.ref_id),
      repository.listBoundariesByResearchSliceId(payload.research_slice_ref.ref_id),
      repository.listAssumptionsByResearchSliceId(payload.research_slice_ref.ref_id),
    ]);
    if (!researchSlice || !selectionDecision || !optionSet || !selectedOption) {
      return {
        ok: false,
        code: 'N6_FROZEN_AUTHORITY_NOT_FOUND',
        message: 'N6 requires frozen ResearchSlice, selection decision, option set, and selected option authorities.',
      };
    }
    return {
      ok: true,
      value: {
        assumptions,
        boundaries,
        evidenceRefs,
        optionSet,
        researchSlice,
        selectedOption,
        selectionDecision,
      },
    };
  }

  private async n6LineageBlocker(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    payload: TopicSelectionV1bN6HarnessFrozenInputPayload,
    loaded: N6LoadedContext,
  ): Promise<{ code: string; message: string } | null> {
    const handoff = await this.resolveN6SourceHandoff(input, payload);
    if (!handoff.ok) {
      return {
        code: handoff.code,
        message: handoff.message,
      };
    }
    const researchSliceRef = buildRef(
      'research_slice',
      loaded.researchSlice.research_slice_id,
      loaded.researchSlice.title_card_id,
      loaded.researchSlice.slice_version,
    );
    const optionSetRef = buildOptionSetRef(loaded.optionSet);
    const selectedOptionRef = buildOptionRef(loaded.selectedOption);
    const selectionRef = buildRef(
      'slice_selection_decision',
      loaded.selectionDecision.slice_selection_decision_id,
      loaded.selectionDecision.title_card_id,
    );
    if (!refsEqual(payload.research_slice_ref, researchSliceRef)) {
      return {
        code: 'N6_RESEARCH_SLICE_REF_MISMATCH',
        message: 'N6 frozen ResearchSlice ref does not match the persisted selected ResearchSlice.',
      };
    }
    if (!refsEqual(payload.research_slice_option_set_ref, optionSetRef)) {
      return {
        code: 'N6_OPTION_SET_REF_MISMATCH',
        message: 'N6 frozen option-set ref does not match the persisted option set.',
      };
    }
    if (!refsEqual(payload.selected_slice_option_ref, selectedOptionRef)) {
      return {
        code: 'N6_SELECTED_OPTION_REF_MISMATCH',
        message: 'N6 frozen selected option ref does not match the persisted selected option.',
      };
    }
    if (!refsEqual(payload.research_slice_selection_ref, selectionRef)) {
      return {
        code: 'N6_SELECTION_DECISION_REF_MISMATCH',
        message: 'N6 frozen selection decision ref does not match the persisted selection decision.',
      };
    }
    if (!input.frozen_input.source_refs.some((sourceRef) => (
      refsEqual(sourceRef, selectionRef)
      || (sourceRef.ref_type === 'research_slice_selection_decision'
        && refsEqual({ ...sourceRef, ref_type: 'slice_selection_decision' }, selectionRef))
    ))) {
      return {
        code: 'N6_SELECTION_DECISION_SOURCE_REF_MISMATCH',
        message: 'N6 source_refs must include the exact persisted N5 selection decision (canonical ref or legacy alias).',
      };
    }
    const handoffPayload = handoff.value.payload as TopicSelectionV1bN5ToN6HandoffPayload;
    if (!n6HandoffPayloadMatches(payload, handoffPayload)) {
      return {
        code: 'N6_N5_HANDOFF_PAYLOAD_MISMATCH',
        message: 'N6 frozen payload does not match the persisted N5-to-N6 handoff artifact.',
      };
    }
    if (handoff.value.envelope.source_authority_hash !== payload.research_slice_selection_hash) {
      return {
        code: 'N6_SELECTION_DECISION_HASH_MISMATCH',
        message: 'N6 selection decision hash does not match the N5 handoff source authority hash.',
      };
    }
    if (loaded.researchSlice.status !== 'selected' || loaded.optionSet.status !== 'selected') {
      return {
        code: 'N6_SELECTED_SLICE_NOT_CURRENT_IN_FROZEN_LINEAGE',
        message: 'N6 requires a selected ResearchSlice and selected source option set in the frozen N5 lineage.',
      };
    }
    if (!refsEqual(loaded.researchSlice.source_option_set_ref, optionSetRef)
      || !refsEqual(loaded.researchSlice.source_option_ref, selectedOptionRef)
      || loaded.optionSet.selected_option_id !== loaded.selectedOption.research_slice_option_id
      || loaded.selectionDecision.selected_option_id !== loaded.selectedOption.research_slice_option_id
      || !loaded.selectionDecision.output_research_slice_ref
      || !refsEqual(loaded.selectionDecision.output_research_slice_ref, researchSliceRef)) {
      return {
        code: 'N6_SELECTED_SLICE_LINEAGE_MISMATCH',
        message: 'N6 ResearchSlice, selected option, option set, and selection decision lineage do not match.',
      };
    }
    const storedOptionSetHash = recordString(loaded.optionSet.comparison_payload.authority_hash);
    if (storedOptionSetHash !== payload.research_slice_option_set_hash) {
      return {
        code: 'N6_OPTION_SET_HASH_MISMATCH',
        message: 'N6 option-set hash does not match the persisted N4 option-set authority hash.',
      };
    }
    const selectedOptionHash = sharedHashResearchSliceOptionAuthority({
      ...loaded.selectedOption,
      status: loaded.optionSet.recommended_option_id === loaded.selectedOption.research_slice_option_id
        ? 'recommended'
        : 'candidate',
    });
    if (selectedOptionHash !== payload.selected_slice_option_hash) {
      return {
        code: 'N6_SELECTED_OPTION_HASH_MISMATCH',
        message: 'N6 selected option hash does not match the frozen N5 selected-option authority.',
      };
    }
    if (!refsEqual(loaded.researchSlice.research_constraint_profile_ref, payload.constraint_profile_ref)
      || !refsEqual(loaded.researchSlice.readiness_assessment_ref, payload.intake_readiness_ref)) {
      return {
        code: 'N6_UPSTREAM_REF_MISMATCH',
        message: 'N6 ResearchSlice upstream profile/readiness refs do not match the frozen N5 handoff.',
      };
    }
    if (
      recordString(loaded.optionSet.comparison_payload.constraint_profile_hash) !== payload.constraint_profile_hash
      || recordString(loaded.optionSet.comparison_payload.intake_readiness_hash) !== payload.intake_readiness_hash
    ) {
      return {
        code: 'N6_UPSTREAM_HASH_MISMATCH',
        message: 'N6 profile/readiness hashes do not match the persisted option-set lineage.',
      };
    }
    return null;
  }

  private async resolveN6SourceHandoff(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    payload: TopicSelectionV1bN6HarnessFrozenInputPayload,
  ): Promise<{ ok: true; value: TopicSelectionV1bWorkflowHarnessHandoff } | { ok: false; code: string; message: string }> {
    for (const sourceRef of input.frozen_input.source_refs) {
      if (sourceRef.ref_type !== 'artifact_ref') {
        continue;
      }
      const artifact = await this.controlPlane.getArtifactRef(sourceRef.ref_id);
      const handoff = isN5ToN6HandoffArtifactPayload(artifact?.payload)
        ? artifact!.payload as unknown as TopicSelectionV1bWorkflowHarnessHandoff
        : null;
      if (!handoff) {
        continue;
      }
      if (canonicalHash(handoff) !== payload.n5_handoff_hash) {
        return {
          ok: false,
          code: 'N6_N5_HANDOFF_HASH_MISMATCH',
          message: 'N6 n5_handoff_hash does not match the persisted N5 handoff artifact.',
        };
      }
      return {
        ok: true,
        value: handoff,
      };
    }
    return {
      ok: false,
      code: 'N6_N5_HANDOFF_ARTIFACT_REQUIRED',
      message: 'N6 frozen input source_refs must include the persisted N5-to-N6 handoff artifact.',
    };
  }

  private async verifyN6RuntimeVerifiedDraftAuditArtifact(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    artifact: TopicSelectionV1bWorkflowHarnessSemanticSupportArtifactRef,
  ): Promise<{ ok: true } | { ok: false; code: string; message: string }> {
    if (
      !artifact.runtime_audit_ref
      || artifact.runtime_audit_ref.ref_type !== 'artifact_ref'
      || !refsEqual(artifact.provenance_ref, artifact.runtime_audit_ref)
    ) {
      return n6RuntimeAuditDrift('N6 runtime draft provenance must point to its audit artifact_ref.');
    }
    const auditArtifact = await this.controlPlane.getArtifactRef(artifact.runtime_audit_ref.ref_id);
    if (
      !auditArtifact
      || auditArtifact.artifact_kind !== 'diagnostic'
      || auditArtifact.checksum !== artifact.runtime_audit_hash
      || auditArtifact.workflow_run_id !== input.workflow_run_id
    ) {
      return n6RuntimeAuditDrift('N6 runtime draft audit artifact is missing or checksum-drifted.');
    }
    const auditPayload = auditArtifact.payload;
    if (!isRecord(auditPayload) || !isRecord(auditPayload.provenance)) {
      return n6RuntimeAuditDrift('N6 runtime draft audit payload is not a valid invocation audit snapshot.');
    }
    const provenance = auditPayload.provenance;
    const expectedSourceKind = artifact.execution_mode === 'mocked_llm' ? 'mock_fixture' : 'codex_response';
    if (
      auditPayload.node_id !== input.node_id
      || auditPayload.workflow_run_id !== input.workflow_run_id
      || auditPayload.node_attempt_id !== input.node_attempt_id
      || auditPayload.status !== 'succeeded'
      || provenance.workflow_run_id !== input.workflow_run_id
      || provenance.node_id !== input.node_id
      || provenance.node_attempt_id !== input.node_attempt_id
      || provenance.execution_mode !== artifact.execution_mode
      || provenance.source_kind !== expectedSourceKind
      || provenance.non_provider !== true
      || provenance.run_mode !== artifact.run_mode
      || provenance.profile_id !== artifact.profile_id
      || provenance.model_option_id !== artifact.model_option_id
      || provenance.output_contract !== artifact.output_contract
      || provenance.prompt_packet_hash !== artifact.prompt_packet_hash
      || provenance.structured_output_hash !== artifact.structured_output_hash
      || provenance.cache_status !== 'not_applicable'
      || provenance.response_reuse_ref !== null
      || provenance.telemetry !== null
    ) {
      return n6RuntimeAuditDrift('N6 runtime draft audit provenance does not match the draft artifact identity.');
    }
    return { ok: true };
  }

  private async resolveN6DraftPayload(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    payload: TopicSelectionV1bN6HarnessFrozenInputPayload,
  ): Promise<{ ok: true } & N6DraftResolution | { ok: false; code: string; message: string }> {
    const semanticArtifact = (input.semantic_artifacts ?? []).find((artifact) =>
      artifact.slot_id === 'n6_question_candidate_draft'
      && artifact.allowed_effect === 'model_draft_for_gate'
    );
    if (!semanticArtifact || !semanticArtifact.normalized_output_ref) {
      return {
        ok: false,
        code: 'N6_FROZEN_DRAFT_ARTIFACT_REQUIRED',
        message: 'N6 requires a frozen normalized TopicQuestionCandidateSetDraft semantic artifact.',
      };
    }
    const [supportArtifact, normalizedArtifact, provenanceArtifact] = await Promise.all([
      this.controlPlane.getArtifactRef(semanticArtifact.support_artifact_ref.ref_id),
      this.controlPlane.getArtifactRef(semanticArtifact.normalized_output_ref.ref_id),
      this.controlPlane.getArtifactRef(semanticArtifact.provenance_ref.ref_id),
    ]);
    if (!supportArtifact || !normalizedArtifact || !provenanceArtifact) {
      return {
        ok: false,
        code: 'N6_FROZEN_DRAFT_ARTIFACT_NOT_FOUND',
        message: 'N6 semantic artifact refs must resolve to frozen control-plane ArtifactRef records.',
      };
    }
    if (
      supportArtifact.checksum !== semanticArtifact.support_artifact_hash
      || normalizedArtifact.checksum !== semanticArtifact.normalized_output_hash
    ) {
      return {
        ok: false,
        code: 'N6_FROZEN_DRAFT_ARTIFACT_HASH_MISMATCH',
        message: 'N6 semantic artifact hashes do not match persisted ArtifactRef checksums.',
      };
    }
    const draftPayload = extractN6DraftPayload(normalizedArtifact.payload);
    if (!draftPayload) {
      return {
        ok: false,
        code: 'N6_TOPIC_QUESTION_CANDIDATE_DRAFT_INVALID',
        message: 'N6 normalized semantic artifact must contain a TopicQuestionCandidateSetDraft payload.',
      };
    }
    const draftHash = canonicalHash(draftPayload);
    if (
      draftHash !== semanticArtifact.normalized_output_hash
      || draftHash !== semanticArtifact.structured_output_hash
    ) {
      return {
        ok: false,
        code: 'N6_FROZEN_DRAFT_ARTIFACT_HASH_MISMATCH',
        message: 'N6 TopicQuestionCandidateSetDraft payload hash does not match semantic artifact provenance.',
      };
    }
    if (semanticArtifact.runtime_provenance_class === 'debate_derived') {
      try {
        await verifyDebateDerivedDraft(this.controlPlane, input, semanticArtifact);
      } catch (error) {
        if (!(error instanceof AppError)) throw error;
        return { ok: false, code: 'N6_DRAFT_ARTIFACT_RUNTIME_CONTEXT_DRIFT', message: error.message };
      }
      return { ok: true, artifactRefs: uniqueRefs([semanticArtifact.support_artifact_ref, semanticArtifact.normalized_output_ref, semanticArtifact.provenance_ref]), draft: draftPayload, draftHash, semanticArtifact };
    }
    if (
      semanticArtifact.runtime_provenance_class === 'runtime_verified'
      && semanticArtifact.execution_mode !== 'codex_assisted'
      && semanticArtifact.execution_mode !== 'mocked_llm'
    ) {
      return {
        ok: false,
        code: 'N6_DRAFT_ARTIFACT_PROVENANCE_CLASS_INVALID',
        message: 'runtime_verified v1b N6 draft artifacts must be generated by the N6 draft runtime.',
      };
    }
    if (semanticArtifact.runtime_provenance_class === 'runtime_verified') {
      const auditVerification = await this.verifyN6RuntimeVerifiedDraftAuditArtifact(input, semanticArtifact);
      if (!auditVerification.ok) {
        return auditVerification;
      }
    }
    const admissionExecutionMode = semanticArtifact.execution_mode === 'mocked_llm'
      ? 'mocked_llm'
      : 'codex_assisted';
    const generationMode = await this.resolveN6DraftGenerationMode(input, semanticArtifact);
    if (!generationMode.ok) {
      return generationMode;
    }
    const expectedIdentity = await this.resolveN6DraftAdmissionExpectedIdentity({
      input,
      payload,
      draftHash,
      semanticArtifact,
      admissionExecutionMode,
      generationMode: generationMode.value,
    });
    if (!expectedIdentity.ok) {
      return expectedIdentity;
    }
    const admission = this.n6DraftAdmission.admit({
      artifact: semanticArtifact,
      expected: expectedIdentity.value,
      allow_fixture_replay: input.run_mode !== 'product',
    });
    if (!admission.admitted) {
      return {
        ok: false,
        code: admission.blocker.code,
        message: admission.blocker.message,
      };
    }
    if (semanticArtifact.run_mode === 'product' && generationMode.value === 'initial_from_n5'
      && !await this.n6DebateRuntime.hasInitialDebateDraft(input, semanticArtifact)) {
      return { ok: false, code: 'N6_REGULAR_DEBATE_REQUIRED',
        message: 'Initial product N6 candidates require the exact draft from a completed bounded Debate.' };
    }
    return {
      ok: true,
      artifactRefs: uniqueRefs([
        semanticArtifact.support_artifact_ref,
        semanticArtifact.normalized_output_ref,
        semanticArtifact.provenance_ref,
      ]),
      draft: draftPayload,
      draftHash,
      semanticArtifact,
    };
  }

  private async resolveN6DraftAdmissionExpectedIdentity(input: {
    input: TopicSelectionV1bWorkflowHarnessRunRequest;
    payload: TopicSelectionV1bN6HarnessFrozenInputPayload;
    draftHash: string;
    semanticArtifact: TopicSelectionV1bWorkflowHarnessSemanticSupportArtifactRef;
    admissionExecutionMode: Extract<TopicSelectionAgentExecutionMode, 'codex_assisted' | 'mocked_llm'>;
    generationMode: TopicSelectionV1bN6DraftGenerationMode;
  }): Promise<{
    ok: true;
    value: TopicSelectionV1bN6DraftAdmissionExpectedIdentity;
  } | { ok: false; code: string; message: string }> {
    try {
      const value = await this.n6DraftRuntime.buildAdmissionExpectedIdentity({
        request: input.input,
        frozenPayload: input.payload,
        generationMode: input.generationMode,
        normalizedPayloadHash: input.draftHash,
        executionMode: input.admissionExecutionMode,
        runMode: input.semanticArtifact.run_mode,
        profileId: input.semanticArtifact.profile_id,
        modelOptionId: input.semanticArtifact.model_option_id,
      });
      return { ok: true, value };
    } catch (error) {
      if (error instanceof AppError) {
        return {
          ok: false,
          code: 'N6_DRAFT_ARTIFACT_RUNTIME_CONTEXT_DRIFT',
          message: error.message,
        };
      }
      throw error;
    }
  }

  private async resolveN6DraftGenerationMode(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    artifact: TopicSelectionV1bWorkflowHarnessSemanticSupportArtifactRef,
  ): Promise<{ ok: true; value: TopicSelectionV1bN6DraftGenerationMode } | {
    ok: false;
    code: string;
    message: string;
  }> {
    const carriesN7LoopbackProjection = await this.n6InputCarriesN7LoopbackProjection(input);
    if (!carriesN7LoopbackProjection.ok) {
      return carriesN7LoopbackProjection;
    }
    const carriesN6GateFailureProjection = await this.n6InputCarriesN6GateFailureProjection(input);
    if (!carriesN6GateFailureProjection.ok) {
      return carriesN6GateFailureProjection;
    }
    if (artifact.prompt_variant_key === 'n6_question_candidate_draft.regeneration_after_n7_loopback') {
      if (!carriesN7LoopbackProjection.value || carriesN6GateFailureProjection.value) {
        return {
          ok: false,
          code: 'N6_N7_LOOPBACK_PROJECTION_REQUIRED',
          message: 'N6 regeneration_after_n7_loopback requires exactly one N7 failed-trial loopback projection source artifact and no N6 gate-failure retry projection.',
        };
      }
      return { ok: true, value: 'regeneration_after_n7_loopback' };
    }
    if (artifact.prompt_variant_key === 'n6_question_candidate_draft.regeneration_after_n6_gate_failure') {
      if (!carriesN6GateFailureProjection.value || carriesN7LoopbackProjection.value) {
        return {
          ok: false,
          code: 'N6_GATE_FAILURE_RETRY_PROJECTION_REQUIRED',
          message: 'N6 regeneration_after_n6_gate_failure requires exactly one N6 gate-failure retry projection source artifact and no N7 failed-trial loopback projection.',
        };
      }
      return { ok: true, value: 'regeneration_after_n6_gate_failure' };
    }
    if (carriesN7LoopbackProjection.value || carriesN6GateFailureProjection.value) {
      return {
        ok: false,
        code: 'N6_DRAFT_ARTIFACT_PROMPT_IDENTITY_DRIFT',
        message: 'N6 input carries loopback/retry projection context, but the draft prompt identity does not match that projection mode.',
      };
    }
    return { ok: true, value: 'initial_from_n5' };
  }

  private async n6InputCarriesN7LoopbackProjection(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
  ): Promise<{ ok: true; value: boolean } | { ok: false; code: string; message: string }> {
    let projectionCount = 0;
    for (const sourceRef of input.frozen_input.source_refs) {
      if (sourceRef.ref_type !== 'artifact_ref') {
        continue;
      }
      const artifact = await this.controlPlane.getArtifactRef(sourceRef.ref_id);
      if (
        !isRecord(artifact?.payload)
        || artifact.payload.projection_kind !== 'v1b_n7_to_n6_failed_trial_loopback_context'
      ) {
        continue;
      }
      projectionCount += 1;
      if (!artifact.checksum || artifact.checksum !== canonicalHash(artifact.payload)) {
        return {
          ok: false,
          code: 'N6_N7_LOOPBACK_PROJECTION_HASH_MISMATCH',
          message: 'N6 N7 loopback projection source artifact checksum is missing or drifted.',
        };
      }
    }
    if (projectionCount > 1) {
      return {
        ok: false,
        code: 'N6_N7_LOOPBACK_PROJECTION_AMBIGUOUS',
        message: 'N6 regeneration accepts exactly one N7 failed-trial loopback projection source artifact.',
      };
    }
    return { ok: true, value: projectionCount === 1 };
  }

  private async n6InputCarriesN6GateFailureProjection(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
  ): Promise<{ ok: true; value: boolean } | { ok: false; code: string; message: string }> {
    let projectionCount = 0;
    for (const sourceRef of input.frozen_input.source_refs) {
      if (sourceRef.ref_type !== 'artifact_ref') {
        continue;
      }
      const artifact = await this.controlPlane.getArtifactRef(sourceRef.ref_id);
      if (
        !isRecord(artifact?.payload)
        || artifact.payload.projection_kind !== 'v1b_n6_gate_failure_retry_context'
      ) {
        continue;
      }
      projectionCount += 1;
      if (!artifact.checksum || artifact.checksum !== canonicalHash(artifact.payload)) {
        return {
          ok: false,
          code: 'N6_GATE_FAILURE_RETRY_PROJECTION_HASH_MISMATCH',
          message: 'N6 gate-failure retry projection source artifact checksum is missing or drifted.',
        };
      }
    }
    if (projectionCount > 1) {
      return {
        ok: false,
        code: 'N6_GATE_FAILURE_RETRY_PROJECTION_AMBIGUOUS',
        message: 'N6 regeneration accepts exactly one N6 gate-failure retry projection source artifact.',
      };
    }
    return { ok: true, value: projectionCount === 1 };
  }

  private async resolveN6LoopbackPlan(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    context: {
      blockedCandidateContexts: Record<string, unknown>[];
      defaultAffectedRef: TopicSelectionFunctionalRef;
      draftArtifact: TopicSelectionV1bWorkflowHarnessSemanticSupportArtifactRef;
      draftHash: string;
      frozenPayload: TopicSelectionV1bN6HarnessFrozenInputPayload;
    },
  ): Promise<{ ok: true; value: N6LoopbackPlan } | { ok: false; code: string; message: string }> {
    let generatedArtifact: TopicSelectionV1bWorkflowHarnessSemanticSupportArtifactRef | undefined;
    if (input.cli_support_slots?.includes('n6_loopback_triage')) {
      const generated = await this.n6LoopbackTriageRuntime.generateSupportArtifact({
        request: input, failed_draft_artifact: context.draftArtifact, failed_draft_hash: context.draftHash,
        blocked_candidate_contexts: context.blockedCandidateContexts, execution_mode: 'codex_cli', run_mode: input.run_mode ?? 'product',
      });
      if (generated.status !== 'succeeded') return { ok: false, code: 'N6_LOOPBACK_TRIAGE_RUNTIME_BLOCKED',
        message: `N6 CLI triage did not succeed: ${generated.invocation_result.blocker_codes.join(', ')}.` };
      generatedArtifact = generated.semantic_artifact;
    }
    const triage = await this.resolveN6LoopbackTriage(input, {
      draftArtifact: context.draftArtifact,
      draftHash: context.draftHash,
      frozenPayload: context.frozenPayload,
      blockedCandidateContexts: context.blockedCandidateContexts,
      generatedArtifact,
    });
    if (!triage.ok) {
      return triage;
    }
    if (!triage.value) {
      return {
        ok: true,
        value: {
          affectedRefs: [context.defaultAffectedRef],
          debateEscalation: null,
          failureScope: 'candidate_level',
          loopbackTargetCode: 'n6_regenerate_candidates',
          rationale: 'N6 deterministic gate found no admissible candidates, so the harness requests candidate regeneration.',
          reasonCodes: n6LoopbackReasonCodes(context.blockedCandidateContexts),
          regenerationHints: [],
          routeTargetNodeId: 'topic-selection.v1b.generate-topic-question-candidates.v1',
          triageArtifact: null,
          triagePayloadHash: null,
          upstreamRollback: null,
        },
      };
    }

    const policyBlocker = n6LoopbackTriagePolicyBlocker(triage.value.payload, context.frozenPayload);
    if (policyBlocker) {
      return policyBlocker;
    }
    return {
      ok: true,
      value: {
        affectedRefs: triage.value.payload.affected_refs,
        debateEscalation: triage.value.payload.debate_escalation,
        failureScope: triage.value.payload.failure_scope,
        loopbackTargetCode: triage.value.payload.loopback_target_code,
        rationale: triage.value.payload.rationale,
        reasonCodes: triage.value.payload.dominant_reason_codes,
        regenerationHints: triage.value.payload.regeneration_hints,
        routeTargetNodeId: n6LoopbackRouteTargetNode(triage.value.payload.loopback_target_code),
        triageArtifact: triage.value.artifact,
        triagePayloadHash: triage.value.payloadHash,
        upstreamRollback: triage.value.payload.upstream_rollback,
      },
    };
  }

  private async resolveN6LoopbackTriage(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    context: {
      draftArtifact: TopicSelectionV1bWorkflowHarnessSemanticSupportArtifactRef;
      draftHash: string;
      frozenPayload: TopicSelectionV1bN6HarnessFrozenInputPayload;
      blockedCandidateContexts?: Record<string, unknown>[];
      generatedArtifact?: TopicSelectionV1bWorkflowHarnessSemanticSupportArtifactRef;
    },
  ): Promise<{ ok: true; value: N6LoopbackTriageResolution } | { ok: false; code: string; message: string }> {
    const artifact = context.generatedArtifact ?? (input.semantic_artifacts ?? []).find((item) => item.slot_id === 'n6_loopback_triage');
    if (!artifact) {
      return { ok: true, value: null };
    }
    if (!artifact.normalized_output_ref) {
      return {
        ok: false,
        code: 'N6_LOOPBACK_TRIAGE_ARTIFACT_NOT_FOUND',
        message: 'N6 loopback triage support artifact must provide a frozen normalized_output_ref.',
      };
    }
    const [support, normalized, provenance] = await Promise.all([
      this.controlPlane.getArtifactRef(artifact.support_artifact_ref.ref_id),
      this.controlPlane.getArtifactRef(artifact.normalized_output_ref.ref_id),
      this.controlPlane.getArtifactRef(artifact.provenance_ref.ref_id),
    ]);
    if (!support || !normalized || !provenance) {
      return {
        ok: false,
        code: 'N6_LOOPBACK_TRIAGE_ARTIFACT_NOT_FOUND',
        message: 'N6 loopback triage artifact refs must resolve to frozen control-plane ArtifactRef records.',
      };
    }
    if (
      support.checksum !== artifact.support_artifact_hash
      || normalized.checksum !== artifact.normalized_output_hash
    ) {
      return {
        ok: false,
        code: 'N6_LOOPBACK_TRIAGE_ARTIFACT_HASH_MISMATCH',
        message: 'N6 loopback triage artifact hashes do not match persisted ArtifactRef checksums.',
      };
    }
    if (!isN6LoopbackTriageSupportPayload(normalized.payload)) {
      return {
        ok: false,
        code: 'N6_LOOPBACK_TRIAGE_ARTIFACT_INVALID',
        message: 'N6 loopback triage normalized payload does not match N6LoopbackTriageSupport@v1.',
      };
    }
    const payloadHash = canonicalHash(normalized.payload);
    if (
      payloadHash !== artifact.normalized_output_hash
      || payloadHash !== artifact.structured_output_hash
      || payloadHash !== artifact.support_artifact_hash
    ) {
      return {
        ok: false,
        code: 'N6_LOOPBACK_TRIAGE_ARTIFACT_HASH_MISMATCH',
        message: 'N6 loopback triage payload hash does not match frozen provenance.',
      };
    }
    if (artifact.runtime_provenance_class === 'runtime_verified') {
      const auditVerification = await this.verifyN6RuntimeVerifiedLoopbackTriageAuditArtifact(input, artifact);
      if (!auditVerification.ok) {
        return auditVerification;
      }
    }
    const admissionExecutionMode = artifact.execution_mode === 'codex_cli' ? 'codex_cli'
      : artifact.execution_mode === 'mocked_llm' ? 'mocked_llm' : 'codex_assisted';
    let expectedIdentity;
    try {
      expectedIdentity = await this.n6LoopbackTriageRuntime.buildAdmissionExpectedIdentity({
        request: input,
        frozenPayload: context.frozenPayload,
        failedDraftArtifact: context.draftArtifact,
        failedDraftHash: context.draftHash,
        blockedCandidateContexts: context.blockedCandidateContexts,
        normalizedPayloadHash: payloadHash,
        executionMode: admissionExecutionMode,
        runMode: artifact.run_mode,
        profileId: artifact.profile_id,
        modelOptionId: artifact.model_option_id,
      });
    } catch (error) {
      if (error instanceof AppError) {
        return {
          ok: false,
          code: 'N6_LOOPBACK_TRIAGE_ARTIFACT_RUNTIME_CONTEXT_DRIFT',
          message: error.message,
        };
      }
      throw error;
    }
    const admission = this.n6LoopbackTriageAdmission.admit({
      artifact,
      expected: expectedIdentity,
      allow_fixture_replay: input.run_mode !== 'product',
    });
    if (!admission.admitted) {
      return {
        ok: false,
        code: admission.blocker.code,
        message: admission.blocker.message,
      };
    }
    return {
      ok: true,
      value: {
        artifact,
        payload: normalized.payload as unknown as TopicSelectionV1bN6LoopbackTriageSupportPayload,
        payloadHash,
      },
    };
  }

  private async verifyN6RuntimeVerifiedLoopbackTriageAuditArtifact(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    artifact: TopicSelectionV1bWorkflowHarnessSemanticSupportArtifactRef,
  ): Promise<{ ok: true } | { ok: false; code: string; message: string }> {
    if (
      !artifact.runtime_audit_ref
      || artifact.runtime_audit_ref.ref_type !== 'artifact_ref'
      || !refsEqual(artifact.provenance_ref, artifact.runtime_audit_ref)
    ) {
      return n6LoopbackTriageRuntimeAuditDrift(
        'N6 loopback triage runtime provenance must point to its audit artifact_ref.',
      );
    }
    if (artifact.execution_mode === 'codex_cli' && !await this.n6LoopbackTriageRuntime.hasCliGenerationReceipt(input, artifact)) {
      return n6LoopbackTriageRuntimeAuditDrift('CLI triage requires its protected generation receipt.');
    }
    const auditArtifact = await this.controlPlane.getArtifactRef(artifact.runtime_audit_ref.ref_id);
    if (
      !auditArtifact
      || auditArtifact.artifact_kind !== 'diagnostic'
      || auditArtifact.checksum !== canonicalHash(auditArtifact.payload)
      || auditArtifact.checksum !== artifact.runtime_audit_hash
      || auditArtifact.workflow_run_id !== input.workflow_run_id
    ) {
      return n6LoopbackTriageRuntimeAuditDrift(
        'N6 loopback triage runtime audit artifact is missing or checksum-drifted.',
      );
    }
    const auditPayload = auditArtifact.payload;
    if (!isRecord(auditPayload) || !isRecord(auditPayload.provenance)) {
      return n6LoopbackTriageRuntimeAuditDrift(
        'N6 loopback triage runtime audit payload is not a valid invocation audit snapshot.',
      );
    }
    const provenance = auditPayload.provenance;
    const expectedSourceKind = artifact.execution_mode === 'codex_cli' ? 'codex_cli_response' : artifact.execution_mode === 'mocked_llm' ? 'mock_fixture' : 'codex_response';
    if (
      auditPayload.node_id !== input.node_id
      || auditPayload.workflow_run_id !== input.workflow_run_id
      || auditPayload.node_attempt_id !== input.node_attempt_id
      || auditPayload.status !== 'succeeded'
      || provenance.workflow_run_id !== input.workflow_run_id
      || provenance.node_id !== input.node_id
      || provenance.node_attempt_id !== input.node_attempt_id
      || provenance.execution_mode !== artifact.execution_mode
      || provenance.source_kind !== expectedSourceKind
      || provenance.non_provider !== true
      || provenance.run_mode !== artifact.run_mode
      || provenance.profile_id !== artifact.profile_id
      || provenance.model_option_id !== artifact.model_option_id
      || provenance.output_contract !== artifact.output_contract
      || provenance.prompt_packet_hash !== artifact.prompt_packet_hash
      || provenance.structured_output_hash !== artifact.structured_output_hash
      || provenance.cache_status !== 'not_applicable'
      || provenance.response_reuse_ref !== null
      || provenance.telemetry !== null
    ) {
      return n6LoopbackTriageRuntimeAuditDrift(
        'N6 loopback triage runtime audit provenance does not match the support artifact identity.',
      );
    }
    return { ok: true };
  }

  private n6LoopbackWarnings(plan: N6LoopbackPlan): TopicSelectionGateIssue[] {
    if (plan.loopbackTargetCode !== 'n6_debate_escalation') {
      return [];
    }
    // D-30 (2026-07-07): the former W-07 step-f6 provisional product tripwire is retired — the
    // escalation thresholds are advisory routing heuristics (they only inform the caller-supplied
    // triage judgment; the debate stays caller-driven). Only the routing recommendation remains.
    return [
      warning(
        'N6_DEBATE_ESCALATION_RECOMMENDED',
        'N6 loopback triage recommends debate escalation before retrying candidate generation.',
        plan.affectedRefs,
      ),
    ];
  }

  private validateAndBuildN6Candidates(input: {
    decisionMemory: ResolvedTopicSelectionDecisionMemoryPacket | null;
    candidateSetId: string;
    draft: TopicSelectionV1bTopicQuestionCandidateSetDraftPayload;
    draftHash: string;
    input: TopicSelectionV1bWorkflowHarnessRunRequest;
    loaded: N6LoadedContext;
    payload: TopicSelectionV1bN6HarnessFrozenInputPayload;
    questionFrameId: string;
    runId: string;
  }): { ok: true; value: N6CandidateValidationResult } | {
    ok: false;
    blockedCandidateContexts?: Record<string, unknown>[];
    code: string;
    message: string;
    routeDecision: 'blocked' | 'loopback';
    warnings?: TopicSelectionGateIssue[];
  } {
    const { draft, loaded, payload } = input;
    if (draft.candidates.length === 0) {
      return {
        ok: false,
        code: 'N6_NO_TOPIC_QUESTION_CANDIDATES',
        message: 'N6 TopicQuestionCandidateSetDraft must include at least one candidate.',
        routeDecision: 'blocked',
      };
    }
    if (draft.candidates.length > 5) {
      return {
        ok: false,
        code: 'N6_TOO_MANY_TOPIC_QUESTION_CANDIDATES',
        message: 'N6 TopicQuestionCandidateSetDraft must contain no more than five candidates.',
        routeDecision: 'blocked',
      };
    }
    const duplicateKey = firstDuplicate(draft.candidates.map((candidate) => candidate.candidate_key));
    if (duplicateKey) {
      return {
        ok: false,
        code: 'N6_DUPLICATE_TOPIC_QUESTION_CANDIDATE_KEY',
        message: `N6 TopicQuestionCandidateSetDraft contains duplicate candidate_key ${duplicateKey}.`,
        routeDecision: 'blocked',
      };
    }
    const malformedIndex = draft.candidates.findIndex((candidate) => !isN6CandidateDraft(candidate));
    if (malformedIndex >= 0 || !isN6QuestionFrameDraft(draft.question_frame)) {
      return {
        ok: false,
        code: 'N6_TOPIC_QUESTION_CANDIDATE_DRAFT_INVALID',
        message: 'N6 TopicQuestionCandidateSetDraft contains malformed question frame or candidate payload.',
        routeDecision: 'blocked',
      };
    }
    const context = this.n6KnownContext(loaded, payload);
    const frameBlocker = this.n6FrameBlocker(draft, context);
    if (frameBlocker) {
      return {
        ok: false,
        code: frameBlocker.code,
        message: frameBlocker.message,
        routeDecision: 'blocked',
      };
    }

    const now = this.now();
    const titleCardId = loaded.researchSlice.title_card_id;
    const workspaceId = input.input.workspace_id ?? loaded.researchSlice.workspace_id ?? null;
    const questionFrame: TopicSelectionQuestionFrameRecord = {
      question_frame_id: input.questionFrameId,
      workspace_id: workspaceId,
      title_card_id: titleCardId,
      form_topic_question_run_id: input.runId,
      research_slice_id: loaded.researchSlice.research_slice_id,
      research_slice_version: loaded.researchSlice.slice_version,
      source_validated_need_refs: [loaded.researchSlice.validated_need_ref],
      target_setting: draft.question_frame.target_setting,
      target_community: draft.question_frame.target_community,
      object_scope: draft.question_frame.object_scope,
      task_scope: draft.question_frame.task_scope,
      intervention_or_approach: draft.question_frame.intervention_or_approach,
      comparison_baseline: draft.question_frame.comparison_baseline,
      observable_outcome: draft.question_frame.observable_outcome,
      assumption_refs: draft.question_frame.assumption_refs,
      evidence_refs: draft.question_frame.evidence_refs,
      frame_payload: {
        ...draft.question_frame.frame_payload,
        inherited_claim_ceiling: loaded.researchSlice.claim_ceiling,
        inherited_non_goals: loaded.researchSlice.non_goals,
        n5_handoff_hash: payload.n5_handoff_hash,
        value_assessment_inputs: loaded.researchSlice.value_assessment_inputs,
      },
      checksum: canonicalHash(draft.question_frame),
      created_at: now,
    };
    const blockedCandidateContexts: Record<string, unknown>[] = [];
    const candidates: TopicSelectionTopicQuestionCandidateRecord[] = [];
    for (const [index, candidate] of draft.candidates.entries()) {
      const portfolioDisposition = draft.portfolio_disposition?.candidate_dispositions.find(
        (disposition) => disposition.candidate_key === candidate.candidate_key,
      );
      const structuralBlocker = this.n6CandidateStructuralBlocker(candidate, context, index);
      if (structuralBlocker) {
        return {
          ok: false,
          code: structuralBlocker.code,
          message: structuralBlocker.message,
          routeDecision: 'blocked',
        };
      }
      const semanticBlocker = this.n6CandidateSemanticBlocker(candidate, context);
      if (semanticBlocker) {
        blockedCandidateContexts.push({
          affected_refs: [payload.research_slice_ref],
          candidate_key: candidate.candidate_key,
          dominant_reason: semanticBlocker.reason,
          message: semanticBlocker.message,
          scope: 'candidate_level',
        });
        if (!portfolioDisposition || portfolioDisposition.disposition === 'selected') {
          continue;
        }
      }
      const candidateId = this.idFactory('topic_question_candidate');
      candidates.push({
        topic_question_candidate_id: candidateId,
        workspace_id: workspaceId,
        title_card_id: titleCardId,
        candidate_set_id: input.candidateSetId,
        question_frame_id: input.questionFrameId,
        research_slice_id: loaded.researchSlice.research_slice_id,
        research_slice_version: loaded.researchSlice.slice_version,
        candidate_ordinal: index + 1,
        candidate_key: candidate.candidate_key,
        status: portfolioDisposition?.disposition === 'dropped'
          ? 'rejected'
          : portfolioDisposition?.disposition === 'parked'
            ? 'parked'
            : draft.recommended_candidate_keys.includes(candidate.candidate_key)
              ? 'recommended'
              : 'candidate',
        main_question: candidate.main_question,
        sub_questions: candidate.sub_questions,
        question_type: candidate.question_type,
        contribution_hypothesis: candidate.contribution_hypothesis,
        source_validated_need_refs: candidate.source_validated_need_refs,
        answerability_verdict: candidate.answerability_verdict,
        answerability_plan_payload: candidate.answerability_plan,
        boundary_check_payload: candidate.boundary_check,
        traceability_check_payload: candidate.traceability_check,
        expected_claim: candidate.expected_claim,
        fallback_claim: candidate.fallback_claim,
        max_claim_strength: candidate.max_claim_strength,
        observable_success_criteria: candidate.observable_success_criteria,
        falsification_conditions_payload: candidate.falsification_conditions,
        risk_notes: candidate.risk_notes,
        blockers: candidate.blockers,
        objections: candidate.objections,
        human_review_triggers: candidate.human_review_triggers,
        confidence: candidate.confidence ?? null,
        created_at: now,
      });
    }
    const candidateRefs = candidates.map((candidate) =>
      buildRef('topic_question_candidate', candidate.topic_question_candidate_id, candidate.title_card_id),
    );
    const candidateHashes = candidates.map((candidate) => hashN6CandidateAuthority(candidate));
    const admissibleCandidateIndexes = candidates
      .map((candidate, index) => ({ candidate, index }))
      .filter(({ candidate }) =>
        candidate.status !== 'parked'
        && candidate.status !== 'rejected'
        && candidate.status !== 'blocked'
      )
      .map(({ index }) => index);
    if (admissibleCandidateIndexes.length === 0) {
      return {
        ok: false,
        blockedCandidateContexts,
        code: 'N6_NO_ADMISSIBLE_TOPIC_QUESTION_CANDIDATE',
        message: 'N6 deterministic gate found no admissible TopicQuestion candidates.',
        routeDecision: 'loopback',
        warnings: [
          warning(
            'N6_BLOCKED_CANDIDATES_PRESERVED_FOR_LOOPBACK',
            'N6 preserved compact blocked-candidate context for loopback routing.',
            [payload.research_slice_ref],
          ),
        ],
      };
    }
    const admissibleCandidateRefs = admissibleCandidateIndexes.map((index) => candidateRefs[index]!);
    const admissibleCandidateHashes = admissibleCandidateIndexes.map((index) => candidateHashes[index]!);
    const recommendedCandidateIds = draft.recommended_candidate_keys
      .map((key) => candidates.find((candidate) => candidate.candidate_key === key)?.topic_question_candidate_id)
      .filter((candidateId): candidateId is string => Boolean(candidateId));
    const qualityFlags = uniqueStrings([
      ...(blockedCandidateContexts.length > 0 ? ['BLOCKED_CANDIDATES_PRESENT'] : []),
      ...(recommendedCandidateIds.length === 0 ? ['NO_RECOMMENDED_TOPIC_QUESTION_CANDIDATE'] : []),
      ...(draft.human_review_triggers.length > 0 || candidates.some((candidate) => candidate.human_review_triggers.length > 0)
        ? ['HUMAN_REVIEW_TRIGGERED']
        : []),
      ...(candidates.some((candidate) => candidate.risk_notes.length > 0) ? ['CANDIDATE_RISK_NOTE_PRESENT'] : []),
      ...(candidates.some((candidate) => (candidate.confidence ?? 1) < 0.6) ? ['LOW_CONFIDENCE_CANDIDATE_PRESENT'] : []),
    ]);
    const warnings = qualityFlags.map((flag) =>
      warning(flag, `N6 TopicQuestion candidate generation emitted ${flag}.`, [payload.research_slice_ref]),
    );
    if (input.decisionMemory) {
      for (const dedup of computeDecisionMemoryDedupWarnings(input.decisionMemory.packet, candidates)) {
        warnings.push(warning(dedup.code, dedup.message, dedup.refs));
      }
    }
    const candidateSet: TopicSelectionTopicQuestionCandidateSetRecord = {
      topic_question_candidate_set_id: input.candidateSetId,
      workspace_id: workspaceId,
      title_card_id: titleCardId,
      form_topic_question_run_id: input.runId,
      question_frame_id: input.questionFrameId,
      research_slice_id: loaded.researchSlice.research_slice_id,
      research_slice_version: loaded.researchSlice.slice_version,
      status: 'ready_for_selection',
      candidate_count: candidates.length,
      recommended_candidate_ids: recommendedCandidateIds,
      admission_readiness: {
        blocked_candidate_context: blockedCandidateContexts,
        candidate_hashes: candidateHashes,
        draft_hash: input.draftHash,
        n5_handoff_hash: payload.n5_handoff_hash,
        ...(draft.portfolio_disposition
          ? { portfolio_disposition: draft.portfolio_disposition }
          : {}),
        selected_research_slice_hash: payload.research_slice_hash,
      },
      hard_blockers: [],
      human_review_triggers: uniqueStrings([
        ...draft.human_review_triggers,
        ...candidates.flatMap((candidate) => candidate.human_review_triggers),
      ]),
      generation_notes: draft.generation_notes,
      input_snapshot_id: null,
      workflow_run_id: null,
      artifact_refs: [],
      created_at: now,
      updated_at: now,
    };
    return {
      ok: true,
      value: {
        admissibleCandidateHashes,
        admissibleCandidateRefs,
        blockedCandidateContexts,
        candidateHashes,
        candidateRefs,
        candidates,
        candidateSet,
        questionFrame,
        qualityFlags,
        recommendedCandidateIds,
        warnings,
      },
    };
  }

  private n6KnownContext(
    loaded: N6LoadedContext,
    payload: TopicSelectionV1bN6HarnessFrozenInputPayload,
  ): N6KnownContext {
    const boundaryRefs = loaded.boundaries.map((boundary) =>
      buildRef('research_slice_boundary', boundary.research_slice_boundary_id, boundary.title_card_id),
    );
    const assumptionRefs = loaded.assumptions.map((assumption) =>
      buildRef('research_slice_assumption', assumption.research_slice_assumption_id, assumption.title_card_id),
    );
    const evidenceRefs = loaded.evidenceRefs.map((evidenceRef) => evidenceRef.evidence_ref);
    const sourceRefs = uniqueRefs([
      payload.research_slice_ref,
      payload.research_slice_selection_ref,
      payload.research_slice_option_set_ref,
      payload.selected_slice_option_ref,
      loaded.researchSlice.validated_need_ref,
      loaded.researchSlice.evidence_map_ref,
      loaded.researchSlice.search_run_ref,
      loaded.researchSlice.search_plan_ref,
      loaded.researchSlice.literature_snapshot_ref,
      ...evidenceRefs,
      ...boundaryRefs,
      ...assumptionRefs,
    ]);
    return {
      assumptionRefKeys: new Set(assumptionRefs.map((ref) => refKey(ref))),
      boundaryRefKeys: new Set(boundaryRefs.map((ref) => refKey(ref))),
      claimCeiling: loaded.researchSlice.claim_ceiling,
      evidenceRefKeys: new Set(evidenceRefs.map((ref) => refKey(ref))),
      sourceRefKeys: new Set(sourceRefs.map((ref) => refKey(ref))),
      targetCommunity: loaded.researchSlice.target_community,
      validatedNeedRefKey: refKey(loaded.researchSlice.validated_need_ref),
    };
  }

  private n6FrameBlocker(
    draft: TopicSelectionV1bTopicQuestionCandidateSetDraftPayload,
    context: N6KnownContext,
  ): { code: string; message: string } | null {
    if (!aligns(draft.question_frame.target_community, context.targetCommunity)) {
      return {
        code: 'N6_QUESTION_FRAME_TARGET_COMMUNITY_DRIFT',
        message: 'N6 QuestionFrame target community drifts from the frozen selected ResearchSlice.',
      };
    }
    const unknownEvidence = draft.question_frame.evidence_refs.find((ref) => !context.evidenceRefKeys.has(refKey(ref)));
    if (unknownEvidence) {
      return {
        code: 'N6_UNKNOWN_EVIDENCE_REF',
        message: `N6 QuestionFrame cites unknown evidence ref ${unknownEvidence.ref_id}.`,
      };
    }
    const unknownAssumption = draft.question_frame.assumption_refs.find((ref) => !context.assumptionRefKeys.has(refKey(ref)));
    if (unknownAssumption) {
      return {
        code: 'N6_UNKNOWN_ASSUMPTION_REF',
        message: `N6 QuestionFrame cites unknown assumption ref ${unknownAssumption.ref_id}.`,
      };
    }
    return null;
  }

  private n6CandidateStructuralBlocker(
    candidate: TopicSelectionTopicQuestionCandidateDraft,
    context: N6KnownContext,
    index: number,
  ): { code: string; message: string } | null {
    const ordinal = index + 1;
    if (candidate.source_validated_need_refs.length === 0
      || candidate.source_validated_need_refs.some((ref) => refKey(ref) !== context.validatedNeedRefKey)) {
      return {
        code: 'N6_VALIDATED_NEED_REF_MISMATCH',
        message: `N6 TopicQuestion candidate ${ordinal} must inherit only the frozen selected ResearchSlice ValidatedNeed ref.`,
      };
    }
    const unknownBoundary = [
      ...candidate.boundary_check.preserved_boundary_refs,
      ...candidate.boundary_check.excluded_boundary_refs,
    ].find((ref) => !context.boundaryRefKeys.has(refKey(ref)));
    if (unknownBoundary) {
      return {
        code: 'N6_UNKNOWN_BOUNDARY_REF',
        message: `N6 TopicQuestion candidate ${ordinal} cites unknown boundary ref ${unknownBoundary.ref_id}.`,
      };
    }
    const unknownEvidence = n6CandidateEvidenceRefs(candidate)
      .find((ref) => !context.evidenceRefKeys.has(refKey(ref)));
    if (unknownEvidence) {
      return {
        code: 'N6_UNKNOWN_EVIDENCE_REF',
        message: `N6 TopicQuestion candidate ${ordinal} cites unknown evidence ref ${unknownEvidence.ref_id}.`,
      };
    }
    const unknownSource = candidate.falsification_conditions
      .flatMap((condition) => condition.trigger_source_refs)
      .find((ref) => !context.sourceRefKeys.has(refKey(ref)));
    if (unknownSource) {
      return {
        code: 'N6_UNKNOWN_SOURCE_REF',
        message: `N6 TopicQuestion candidate ${ordinal} cites unknown source ref ${unknownSource.ref_id}.`,
      };
    }
    return null;
  }

  private n6CandidateSemanticBlocker(
    candidate: TopicSelectionTopicQuestionCandidateDraft,
    context: N6KnownContext,
  ): { reason: string; message: string } | null {
    if (candidate.answerability_verdict !== 'answerable' && candidate.answerability_verdict !== 'answerable_with_risk') {
      return {
        reason: 'answerability_weak',
        message: `Candidate ${candidate.candidate_key} is not answerable.`,
      };
    }
    if (candidate.blockers.length > 0) {
      return {
        reason: 'schema_or_format',
        message: `Candidate ${candidate.candidate_key} carries hard blockers.`,
      };
    }
    if (candidate.boundary_check.boundary_violations.length > 0) {
      return {
        reason: 'boundary_violation',
        message: `Candidate ${candidate.candidate_key} violates ResearchSlice boundaries.`,
      };
    }
    if (!isSpecificQuestion(candidate.main_question)) {
      return {
        reason: 'answerability_weak',
        message: `Candidate ${candidate.candidate_key} is too broad or underspecified.`,
      };
    }
    if (missingN6TraceabilityEvidenceRoles(candidate).length > 0) {
      return {
        reason: 'evidence_relevance_weak',
        message: `Candidate ${candidate.candidate_key} is missing required traceability evidence roles.`,
      };
    }
    if (
      candidate.answerability_plan.datasets_or_resources.length === 0
      || candidate.answerability_plan.metrics.length === 0
      || candidate.answerability_plan.baselines.length === 0
      || candidate.answerability_plan.evaluation_setting.trim().length === 0
    ) {
      return {
        reason: 'answerability_weak',
        message: `Candidate ${candidate.candidate_key} has an incomplete method or evaluation path.`,
      };
    }
    if (explicitClaimCeilingViolations(context.claimCeiling, [
      candidate.expected_claim,
      candidate.fallback_claim,
      candidate.max_claim_strength,
    ]).length > 0) {
      return {
        reason: 'claim_ceiling_mismatch',
        message: `Candidate ${candidate.candidate_key} exceeds the selected ResearchSlice claim ceiling.`,
      };
    }
    if (candidate.observable_success_criteria.length === 0) {
      return {
        reason: 'answerability_weak',
        message: `Candidate ${candidate.candidate_key} does not define observable success criteria.`,
      };
    }
    if (candidate.falsification_conditions.length === 0
      || candidate.falsification_conditions.some((condition) => n6FalsificationConditionWeak(condition))) {
      return {
        reason: 'falsification_weak',
        message: `Candidate ${candidate.candidate_key} has weak falsification conditions.`,
      };
    }
    return null;
  }

  private async resolveN4DraftPayload(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    payload: TopicSelectionV1bN4HarnessFrozenInputPayload,
    planningInput: TopicSelectionV1bResearchSlicePlanningInput,
  ): Promise<{ ok: true; value: N4DraftResolution } | { ok: false; code: string; message: string }> {
    const semanticArtifact = (input.semantic_artifacts ?? []).find((artifact) =>
      artifact.slot_id === 'n4_research_slice_option_draft'
      && artifact.allowed_effect === 'model_draft_for_gate'
    );
    if (!semanticArtifact || !semanticArtifact.normalized_output_ref) {
      return {
        ok: false,
        code: 'N4_FROZEN_DRAFT_ARTIFACT_REQUIRED',
        message: 'N4 requires a frozen normalized ResearchSliceOptionSetDraft semantic artifact.',
      };
    }
    const [supportArtifact, normalizedArtifact, provenanceArtifact] = await Promise.all([
      this.controlPlane.getArtifactRef(semanticArtifact.support_artifact_ref.ref_id),
      this.controlPlane.getArtifactRef(semanticArtifact.normalized_output_ref.ref_id),
      this.controlPlane.getArtifactRef(semanticArtifact.provenance_ref.ref_id),
    ]);
    if (!supportArtifact || !normalizedArtifact || !provenanceArtifact) {
      return {
        ok: false,
        code: 'N4_FROZEN_DRAFT_ARTIFACT_NOT_FOUND',
        message: 'N4 semantic artifact refs must resolve to frozen control-plane ArtifactRef records.',
      };
    }
    if (
      supportArtifact.checksum !== semanticArtifact.support_artifact_hash
      || normalizedArtifact.checksum !== semanticArtifact.normalized_output_hash
    ) {
      return {
        ok: false,
        code: 'N4_FROZEN_DRAFT_ARTIFACT_HASH_MISMATCH',
        message: 'N4 semantic artifact hashes do not match persisted ArtifactRef checksums.',
      };
    }
    const draftPayload = extractN4DraftPayload(normalizedArtifact.payload);
    if (!draftPayload) {
      return {
        ok: false,
        code: 'N4_RESEARCH_SLICE_OPTION_DRAFT_INVALID',
        message: 'N4 normalized semantic artifact must contain a ResearchSliceOptionSetDraft payload.',
      };
    }
    const draftHash = canonicalHash(draftPayload);
    if (
      draftHash !== semanticArtifact.normalized_output_hash
      || draftHash !== semanticArtifact.structured_output_hash
      || draftHash !== semanticArtifact.support_artifact_hash
    ) {
      return {
        ok: false,
        code: 'N4_FROZEN_DRAFT_ARTIFACT_HASH_MISMATCH',
        message: 'N4 ResearchSliceOptionSetDraft payload hash does not match semantic artifact provenance.',
      };
    }
    if (
      semanticArtifact.runtime_provenance_class === 'runtime_verified'
      && semanticArtifact.execution_mode !== 'codex_cli'
      && semanticArtifact.execution_mode !== 'codex_assisted'
      && semanticArtifact.execution_mode !== 'mocked_llm'
    ) {
      return {
        ok: false,
        code: 'N4_DRAFT_ARTIFACT_PROVENANCE_CLASS_INVALID',
        message: 'runtime_verified v1b N4 research-slice draft artifacts must be generated by the N4 runtime.',
      };
    }
    if (semanticArtifact.runtime_provenance_class === 'runtime_verified') {
      const auditVerification = await this.verifyN4RuntimeVerifiedDraftAuditArtifact(input, semanticArtifact);
      if (!auditVerification.ok) {
        return auditVerification;
      }
    }
    const admissionExecutionMode = semanticArtifact.execution_mode === 'mocked_llm'
      ? 'mocked_llm'
      : semanticArtifact.execution_mode === 'codex_cli' ? 'codex_cli' : 'codex_assisted';
    const expectedIdentity = await this.resolveN4ResearchSliceAdmissionExpectedIdentity({
      input,
      payload,
      planningInput,
      draftHash,
      semanticArtifact,
      admissionExecutionMode,
    });
    if (!expectedIdentity.ok) {
      return expectedIdentity;
    }
    const admission = this.n4ResearchSliceAdmission.admit({
      artifact: semanticArtifact,
      expected: expectedIdentity.value,
      allow_fixture_replay: input.run_mode !== 'product',
    });
    if (!admission.admitted) {
      return {
        ok: false,
        code: admission.blocker.code,
        message: admission.blocker.message,
      };
    }
    return {
      ok: true,
      value: {
        artifactRefs: uniqueRefs([
          semanticArtifact.support_artifact_ref,
          semanticArtifact.normalized_output_ref,
          semanticArtifact.provenance_ref,
        ]),
        draft: draftPayload,
        draftHash,
        semanticArtifact,
      },
    };
  }

  private async verifyN4RuntimeVerifiedDraftAuditArtifact(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    artifact: TopicSelectionV1bWorkflowHarnessSemanticSupportArtifactRef,
  ): Promise<{ ok: true } | { ok: false; code: string; message: string }> {
    if (
      !artifact.runtime_audit_ref
      || artifact.runtime_audit_ref.ref_type !== 'artifact_ref'
      || !refsEqual(artifact.provenance_ref, artifact.runtime_audit_ref)
    ) {
      return n4RuntimeAuditDrift('N4 runtime research-slice draft provenance must point to its audit artifact_ref.');
    }
    if (artifact.execution_mode === 'codex_cli' && !await this.n4ResearchSliceRuntime.hasCliGenerationReceipt(input, artifact)) {
      return n4RuntimeAuditDrift('N4 CLI draft is missing its protected generation receipt.');
    }
    const auditArtifact = await this.controlPlane.getArtifactRef(artifact.runtime_audit_ref.ref_id);
    if (
      !auditArtifact
      || auditArtifact.artifact_kind !== 'diagnostic'
      || auditArtifact.checksum !== canonicalHash(auditArtifact.payload)
      || auditArtifact.checksum !== artifact.runtime_audit_hash
      || auditArtifact.workflow_run_id !== input.workflow_run_id
    ) {
      return n4RuntimeAuditDrift('N4 runtime research-slice draft audit artifact is missing or checksum-drifted.');
    }
    const auditPayload = auditArtifact.payload;
    if (!isRecord(auditPayload) || !isRecord(auditPayload.provenance)) {
      return n4RuntimeAuditDrift('N4 runtime research-slice draft audit payload is not a valid invocation audit snapshot.');
    }
    const provenance = auditPayload.provenance;
    const expectedSourceKind = artifact.execution_mode === 'mocked_llm' ? 'mock_fixture' : artifact.execution_mode === 'codex_cli' ? 'codex_cli_response' : 'codex_response';
    if (
      auditPayload.node_id !== input.node_id
      || auditPayload.workflow_run_id !== input.workflow_run_id
      || auditPayload.node_attempt_id !== input.node_attempt_id
      || auditPayload.status !== 'succeeded'
      || provenance.workflow_run_id !== input.workflow_run_id
      || provenance.node_id !== input.node_id
      || provenance.node_attempt_id !== input.node_attempt_id
      || provenance.execution_mode !== artifact.execution_mode
      || provenance.source_kind !== expectedSourceKind
      || provenance.non_provider !== true
      || provenance.run_mode !== artifact.run_mode
      || provenance.profile_id !== artifact.profile_id
      || provenance.model_option_id !== artifact.model_option_id
      || provenance.output_contract !== artifact.output_contract
      || provenance.prompt_packet_hash !== artifact.prompt_packet_hash
      || provenance.structured_output_hash !== artifact.structured_output_hash
      || provenance.cache_status !== 'not_applicable'
      || provenance.response_reuse_ref !== null
      || provenance.telemetry !== null
    ) {
      return n4RuntimeAuditDrift('N4 runtime research-slice draft audit provenance does not match the draft artifact identity.');
    }
    return { ok: true };
  }

  private async resolveN4ResearchSliceAdmissionExpectedIdentity(input: {
    input: TopicSelectionV1bWorkflowHarnessRunRequest;
    payload: TopicSelectionV1bN4HarnessFrozenInputPayload;
    planningInput: TopicSelectionV1bResearchSlicePlanningInput;
    draftHash: string;
    semanticArtifact: TopicSelectionV1bWorkflowHarnessSemanticSupportArtifactRef;
    admissionExecutionMode: Extract<TopicSelectionAgentExecutionMode, 'codex_cli' | 'codex_assisted' | 'mocked_llm'>;
  }): Promise<{ ok: true; value: TopicSelectionV1bN4ResearchSliceAdmissionExpectedIdentity } | {
    ok: false;
    code: string;
    message: string;
  }> {
    try {
      const value = await this.n4ResearchSliceRuntime.buildAdmissionExpectedIdentity({
        request: input.input,
        frozenPayload: input.payload,
        planningInput: input.planningInput,
        normalizedPayloadHash: input.draftHash,
        executionMode: input.admissionExecutionMode,
        runMode: input.input.run_mode ?? input.semanticArtifact.run_mode,
        profileId: input.semanticArtifact.profile_id,
        modelOptionId: input.semanticArtifact.model_option_id,
      });
      return { ok: true, value };
    } catch (error) {
      if (error instanceof AppError) {
        return {
          ok: false,
          code: 'N4_DRAFT_ARTIFACT_RUNTIME_CONTEXT_DRIFT',
          message: error.message,
        };
      }
      throw error;
    }
  }

  private validateAndBuildN4Options(input: {
    draft: TopicSelectionResearchSliceOptionSetLlmOutput;
    optionSetId: string;
    planningInput: TopicSelectionV1bResearchSlicePlanningInput;
    titleCardId: string;
    workspaceId: string | null;
  }): { ok: true; value: N4ValidatedOptionSet } | { ok: false; code: string; message: string } {
    const optionKeys = input.draft.options.map((option) => option.option_key);
    if (new Set(optionKeys).size !== optionKeys.length) {
      return {
        ok: false,
        code: 'N4_DUPLICATE_RESEARCH_SLICE_OPTION_KEY',
        message: 'N4 ResearchSliceOptionSetDraft contains duplicate option_key values.',
      };
    }
    if (input.draft.comparison_axes.length === 0) {
      return {
        ok: false,
        code: 'N4_MISSING_COMPARISON_AXIS',
        message: 'N4 ResearchSliceOptionSetDraft must include comparison axes for downstream selection.',
      };
    }

    const knownEvidenceRefs = flattenEvidenceRoleBundle(input.planningInput.evidence_role_bundle);
    const knownEvidenceIds = new Set(knownEvidenceRefs.map((ref) => ref.ref_id));
    const qualityFlags: string[] = [];
    const warnings: TopicSelectionGateIssue[] = [];
    let highRiskOptionCount = 0;
    const now = this.now();
    const options: TopicSelectionResearchSliceOptionRecord[] = [];

    for (let index = 0; index < input.draft.options.length; index += 1) {
      const draft = input.draft.options[index]!;
      const blocker = n4DraftGateBlocker(draft, input.planningInput, knownEvidenceIds, index);
      if (blocker) {
        return blocker;
      }
      const optionId = this.idFactory('research_slice_option');
      const portfolioDisposition = input.draft.portfolio_disposition?.candidate_dispositions.find(
        (candidate) => candidate.candidate_key === draft.option_key,
      ) ?? null;
      const hasHardBlocker = draft.hard_blockers.length > 0;
      const isHighRisk = isHighRiskDraft(draft);
      const uncertainClaimAlignment =
        draft.claim_ceiling_alignment.status === 'uncertain'
        || draft.claim_ceiling_alignment.confidence === null
        || draft.claim_ceiling_alignment.confidence === undefined
        || draft.claim_ceiling_alignment.confidence < 0.6;
      const lowConfidence = draft.confidence === null
        || draft.confidence === undefined
        || draft.confidence < 0.6;
      const requiresHumanReview =
        draft.requires_human_review
        || isHighRisk
        || uncertainClaimAlignment
        || lowConfidence;
      if (hasHardBlocker) {
        qualityFlags.push('HARD_BLOCKED_OPTIONS_PRESENT');
      }
      if (isHighRisk) {
        highRiskOptionCount += 1;
        qualityFlags.push('HIGH_RISK_OPTION_PRESENT');
      }
      if (requiresHumanReview) {
        qualityFlags.push('HUMAN_REVIEW_REQUIRED');
      }
      options.push({
        research_slice_option_id: optionId,
        workspace_id: input.workspaceId,
        title_card_id: input.titleCardId,
        research_slice_option_set_id: input.optionSetId,
        option_ordinal: index + 1,
        option_key: draft.option_key,
        status: hasHardBlocker
          ? 'blocked'
          : portfolioDisposition?.disposition === 'dropped'
            ? 'rejected'
            : portfolioDisposition?.disposition === 'parked'
              ? 'deferred'
              : draft.option_key === input.draft.recommended_option_key
                ? 'recommended'
                : 'candidate',
        source_validated_need_refs: draft.source_validated_need_refs,
        slice_statement: draft.slice_statement,
        problem_space: draft.problem_space,
        target_setting: draft.target_setting,
        target_community: draft.target_community,
        included_boundaries: draft.included_boundaries,
        excluded_boundaries: draft.excluded_boundaries,
        contribution_type_candidate: draft.contribution_type_candidate,
        support_evidence_refs: draft.support_evidence_refs,
        challenge_evidence_refs: draft.challenge_evidence_refs,
        baseline_evidence_refs: draft.baseline_evidence_refs,
        context_evidence_refs: draft.context_evidence_refs,
        resource_assumptions: draft.resource_assumptions,
        data_assumptions: draft.data_assumptions,
        evaluation_path: draft.evaluation_path,
        baseline_assumptions: draft.baseline_assumptions,
        hard_blockers: draft.hard_blockers,
        dependency_risks: draft.dependency_risks,
        slice_budget: draft.slice_budget,
        expected_claim: draft.expected_claim,
        fallback_claim: draft.fallback_claim,
        observable_success_criteria: draft.observable_success_criteria,
        main_risks: draft.main_risks,
        baseline_risk: draft.baseline_risk,
        execution_risk: draft.execution_risk,
        scope_risk: draft.scope_risk,
        claim_ceiling_alignment: draft.claim_ceiling_alignment,
        confidence: draft.confidence ?? null,
        requires_human_review: requiresHumanReview,
        human_review_triggers: uniqueStrings([
          ...draft.human_review_triggers,
          ...(isHighRisk ? ['high_risk_option'] : []),
          ...(uncertainClaimAlignment ? ['uncertain_claim_ceiling_alignment'] : []),
          ...(lowConfidence ? ['low_option_confidence'] : []),
        ]),
        details_payload: {
          ...draft.details_payload,
          ...(portfolioDisposition ? { portfolio_disposition: portfolioDisposition } : {}),
          inherited_constraints: {
            available_assets: input.planningInput.available_assets,
            claim_ceiling: input.planningInput.claim_ceiling,
            feasibility_budget: input.planningInput.feasibility_budget,
            method_constraints: input.planningInput.method_constraints,
            non_goals: input.planningInput.non_goals,
            resource_constraints: input.planningInput.resource_constraints,
          },
        },
        created_at: now,
      });
    }

    const selectableOptions = options.filter((option) =>
      option.status === 'candidate' || option.status === 'recommended'
    );
    if (selectableOptions.length === 0) {
      return {
        ok: false,
        code: 'N4_NO_SELECTABLE_RESEARCH_SLICE_OPTION',
        message: 'N4 ResearchSliceOptionSetDraft must contain at least one selectable option.',
      };
    }
    const recommendedOption = input.draft.recommended_option_key
      ? options.find((option) => option.option_key === input.draft.recommended_option_key)
      : null;
    if (input.draft.recommended_option_key && !recommendedOption) {
      return {
        ok: false,
        code: 'N4_RECOMMENDED_OPTION_NOT_FOUND',
        message: 'N4 recommended_option_key must reference a generated option.',
      };
    }
    if (recommendedOption?.status === 'blocked') {
      return {
        ok: false,
        code: 'N4_RECOMMENDED_OPTION_BLOCKED',
        message: 'N4 recommended_option_key must not reference a hard-blocked option.',
      };
    }
    if (input.draft.missing_option_types.length > 0) {
      warnings.push(warning(
        'MISSING_OPTION_TYPE_CARRIED_FORWARD',
        'N4 ResearchSliceOptionSetDraft carries missing option type notes for N5.',
      ));
      qualityFlags.push('MISSING_OPTION_TYPE_CARRIED_FORWARD');
    }
    if (input.draft.unresolved_disagreements.length > 0) {
      warnings.push(warning(
        'UNRESOLVED_OPTION_DISAGREEMENT_CARRIED_FORWARD',
        'N4 ResearchSliceOptionSetDraft carries unresolved disagreements for N5.',
      ));
      qualityFlags.push('UNRESOLVED_OPTION_DISAGREEMENT_CARRIED_FORWARD');
    }
    if (highRiskOptionCount > 0) {
      warnings.push(warning(
        'HIGH_RISK_OPTION_PRESENT',
        'N4 generated at least one high-risk ResearchSlice option.',
      ));
    }
    if (options.some((option) => option.requires_human_review)) {
      warnings.push(warning(
        'HUMAN_REVIEW_REQUIRED',
        'N4 generated ResearchSlice options that require downstream review before selection.',
      ));
    }
    return {
      ok: true,
      value: {
        highRiskOptionCount,
        options,
        qualityFlags: uniqueStrings(qualityFlags),
        recommendedOptionId: recommendedOption?.research_slice_option_id ?? null,
        requiresHumanReview: options.some((option) => option.requires_human_review),
        warnings: uniqueIssues(warnings),
      },
    };
  }

  private async computeReadiness(
    snapshot: TopicSelectionV1bIntakeSnapshotRecord,
    profile: TopicSelectionResearchConstraintProfileRecord,
  ): Promise<{
    acceptedRiskRefs: TopicSelectionFunctionalRef[];
    blockers: TopicSelectionGateIssue[];
    missingConstraintCodes: string[];
    openRechecks: TopicSelectionSearchPlanRecheckRequestRecord[];
    recommendation: TopicSelectionV1bIntakeReadinessRecommendation;
    staleRefCodes: string[];
    uncoveredOpenRechecks: TopicSelectionSearchPlanRecheckRequestRecord[];
    warnings: TopicSelectionGateIssue[];
  }> {
    const rechecks = await this.resolveOpenRechecks(snapshot.recheck_request_refs);
    const acceptedRisks = await this.resolveUsableAcceptedRisks(snapshot.risk_refs, snapshot);
    const coveredOpenRechecks = rechecks.open_recheck_requests.filter((request) =>
      acceptedRisks.some((risk) => riskCoversRecheck(risk, request, snapshot))
    );
    const uncoveredOpenRechecks = rechecks.open_recheck_requests.filter((request) =>
      !coveredOpenRechecks.some((covered) =>
        covered.search_plan_recheck_request_id === request.search_plan_recheck_request_id
      )
    );
    const staleRefCodes = uniqueStrings([
      ...snapshot.trace_issues.map((issue) => issue.code),
      ...rechecks.missing_recheck_refs.map((ref) => `MISSING_RECHECK_REF:${ref.ref_id}`),
      ...(snapshot.evidence_map_freshness_status && snapshot.evidence_map_freshness_status !== 'current'
        ? ['EVIDENCE_MAP_CURRENT_REQUIRED']
        : []),
    ]);
    const missingConstraintCodes = buildMissingConstraintCodes(profile);
    const parkReason = profileParkReason(profile);
    const blockers = readinessBlockers(snapshot, staleRefCodes, missingConstraintCodes, uncoveredOpenRechecks, parkReason);
    const acceptedRiskRefs = acceptedRisks.map((risk) =>
      buildRef('accepted_risk', risk.accepted_risk_id, risk.title_card_id ?? snapshot.title_card_id)
    );
    const warnings = acceptedRiskRefs.length > 0
      ? [warning('ACCEPTED_RISK_CARRIED_FORWARD', 'v1b intake carries active accepted risk refs.', acceptedRiskRefs)]
      : [];
    return {
      acceptedRiskRefs,
      blockers,
      missingConstraintCodes,
      openRechecks: rechecks.open_recheck_requests,
      recommendation: readinessRecommendation(
        snapshot.trace_status,
        staleRefCodes,
        uncoveredOpenRechecks,
        missingConstraintCodes,
        parkReason,
      ),
      staleRefCodes,
      uncoveredOpenRechecks,
      warnings,
    };
  }

  private intakeTraceIssues(input: {
    bundle: TopicSelectionV1aToV1bInputBundleRecord;
    validatedNeed: Awaited<ReturnType<TopicSelectionNeedValidationRepository['findValidatedNeedById']>>;
    needCandidate: TopicSelectionNeedCandidateRecord | null;
    supportPacket: Awaited<ReturnType<TopicSelectionNeedValidationRepository['findValidationDecisionSupportPacketById']>>;
    adjudication: Awaited<ReturnType<TopicSelectionNeedValidationRepository['findAdjudicationResultById']>>;
    humanDecision: TopicSelectionHumanConfirmedDecisionRecord | null;
    traceRefResolution: TraceRefResolution;
    evidenceMapExists: boolean;
    evidenceMapFreshnessStatus: TopicSelectionEvidenceFreshnessStatus | null;
    searchRunExists: boolean;
    searchPlanExists: boolean;
    literatureSnapshotExists: boolean;
  }): TopicSelectionGateIssue[] {
    const issues: TopicSelectionGateIssue[] = [];
    const { bundle, validatedNeed, needCandidate, supportPacket, adjudication, humanDecision, traceRefResolution } = input;
    if (!needCandidate) {
      issues.push(blocker('SOURCE_NEED_CANDIDATE_NOT_FOUND', 'v1b intake requires the source NeedCandidate.', [bundle.source_need_candidate_ref]));
    } else {
      pushRefMismatchIssue(issues, 'SOURCE_NEED_CANDIDATE_REF_MISMATCH', bundle.source_need_candidate_ref, buildRef('need_candidate', needCandidate.need_candidate_id, needCandidate.title_card_id, needCandidate.candidate_version));
      pushRefMismatchIssue(issues, 'SOURCE_CANDIDATE_EVIDENCE_MAP_REF_MISMATCH', bundle.evidence_map_ref, needCandidate.evidence_map_ref);
      pushRefMismatchIssue(issues, 'SOURCE_CANDIDATE_SEARCH_RUN_REF_MISMATCH', bundle.search_run_ref, needCandidate.search_run_ref);
      pushRefMismatchIssue(issues, 'SOURCE_CANDIDATE_SEARCH_PLAN_REF_MISMATCH', bundle.search_plan_ref, needCandidate.search_plan_ref);
      pushRefMismatchIssue(issues, 'SOURCE_CANDIDATE_LITERATURE_SNAPSHOT_REF_MISMATCH', bundle.literature_snapshot_ref, needCandidate.literature_snapshot_ref);
    }
    if (!validatedNeed) {
      issues.push(blocker('VALIDATED_NEED_NOT_FOUND', 'v1b intake requires a persisted ValidatedNeed.', [bundle.validated_need_ref]));
    } else {
      pushRefMismatchIssue(issues, 'VALIDATED_NEED_REF_MISMATCH', bundle.validated_need_ref, buildRef('validated_need', validatedNeed.validated_need_id, validatedNeed.title_card_id));
      pushRefMismatchIssue(issues, 'HUMAN_DECISION_REF_MISMATCH', bundle.human_decision_ref, validatedNeed.human_decision_ref);
      pushRefMismatchIssue(issues, 'SUPPORT_PACKET_REF_MISMATCH', bundle.support_packet_ref, validatedNeed.support_packet_ref);
      pushRefMismatchIssue(issues, 'ADJUDICATION_RESULT_REF_MISMATCH', bundle.adjudication_result_ref, validatedNeed.adjudication_result_ref);
      pushRefMismatchIssue(issues, 'EVIDENCE_MAP_REF_MISMATCH', bundle.evidence_map_ref, validatedNeed.evidence_map_ref);
      pushRefMismatchIssue(issues, 'SEARCH_RUN_REF_MISMATCH', bundle.search_run_ref, validatedNeed.search_run_ref);
      pushRefMismatchIssue(issues, 'SEARCH_PLAN_REF_MISMATCH', bundle.search_plan_ref, validatedNeed.search_plan_ref);
      pushRefMismatchIssue(issues, 'LITERATURE_SNAPSHOT_REF_MISMATCH', bundle.literature_snapshot_ref, validatedNeed.literature_snapshot_ref);
    }
    if (!isHumanDecisionRef(bundle.human_decision_ref)) {
      issues.push(blocker('HUMAN_DECISION_REF_TYPE_INVALID', 'v1b intake requires a human confirmed decision ref.', [bundle.human_decision_ref]));
    } else if (!humanDecision) {
      issues.push(blocker('HUMAN_DECISION_NOT_FOUND', 'v1b intake requires the persisted human confirmed decision.', [bundle.human_decision_ref]));
    } else {
      pushRefMismatchIssue(issues, 'HUMAN_DECISION_TARGET_MISMATCH', humanDecision.target_ref, bundle.validated_need_ref);
      if (humanDecision.decision_type !== 'confirm') {
        issues.push(blocker('HUMAN_DECISION_CONFIRM_REQUIRED', 'v1b intake requires a confirming human decision.', [bundle.human_decision_ref]));
      }
      if (!isHumanActor(humanDecision.actor.actor_type)) {
        issues.push(blocker('HUMAN_DECISION_HUMAN_ACTOR_REQUIRED', 'v1b intake requires a human or hybrid decision actor.', [bundle.human_decision_ref]));
      }
    }
    if (!supportPacket) {
      issues.push(blocker('SUPPORT_PACKET_NOT_FOUND', 'v1b intake requires the v1a validation support packet.', [bundle.support_packet_ref]));
    } else {
      pushRefMismatchIssue(issues, 'SUPPORT_PACKET_REF_MISMATCH', bundle.support_packet_ref, buildRef('validation_decision_support_packet', supportPacket.validation_support_packet_id, supportPacket.title_card_id));
      pushRefMismatchIssue(issues, 'SUPPORT_PACKET_EVIDENCE_MAP_REF_MISMATCH', bundle.evidence_map_ref, supportPacket.evidence_map_ref);
      pushRefMismatchIssue(issues, 'SUPPORT_PACKET_SEARCH_RUN_REF_MISMATCH', bundle.search_run_ref, supportPacket.search_run_ref);
      pushRefMismatchIssue(issues, 'SUPPORT_PACKET_SEARCH_PLAN_REF_MISMATCH', bundle.search_plan_ref, supportPacket.search_plan_ref);
      pushRefMismatchIssue(issues, 'SUPPORT_PACKET_LITERATURE_SNAPSHOT_REF_MISMATCH', bundle.literature_snapshot_ref, supportPacket.literature_snapshot_ref);
    }
    if (!adjudication) {
      issues.push(blocker('ADJUDICATION_RESULT_NOT_FOUND', 'v1b intake requires the v1a adjudication result.', [bundle.adjudication_result_ref]));
    } else {
      pushRefMismatchIssue(issues, 'ADJUDICATION_RESULT_REF_MISMATCH', bundle.adjudication_result_ref, buildRef('validate_need_adjudication_result', adjudication.adjudication_result_id, adjudication.title_card_id));
      if (adjudication.final_decision !== 'validate') {
        issues.push(blocker('ADJUDICATION_NOT_VALIDATED', 'v1b only accepts validated need adjudications.', [bundle.adjudication_result_ref]));
      }
      if (adjudication.output_validated_need_id !== bundle.validated_need_id) {
        issues.push(blocker('ADJUDICATION_OUTPUT_MISMATCH', 'Adjudication output does not match the bundle ValidatedNeed.', [bundle.adjudication_result_ref, bundle.validated_need_ref]));
      }
    }
    if (!input.evidenceMapExists) {
      issues.push(blocker('EVIDENCE_MAP_NOT_FOUND', 'v1b intake requires a traceable EvidenceMap.', [bundle.evidence_map_ref]));
    }
    if (input.evidenceMapFreshnessStatus && input.evidenceMapFreshnessStatus !== 'current') {
      issues.push(blocker('EVIDENCE_MAP_CURRENT_REQUIRED', 'v1b intake requires a current EvidenceMap.', [bundle.evidence_map_ref]));
    }
    if (!input.searchRunExists) {
      issues.push(blocker('SEARCH_RUN_NOT_FOUND', 'v1b intake requires a traceable SearchRun.', [bundle.search_run_ref]));
    }
    if (!input.searchPlanExists) {
      issues.push(blocker('SEARCH_PLAN_NOT_FOUND', 'v1b intake requires a traceable SearchPlan.', [bundle.search_plan_ref]));
    }
    if (!input.literatureSnapshotExists) {
      issues.push(blocker('LITERATURE_SNAPSHOT_NOT_FOUND', 'v1b intake requires a traceable literature resource pool snapshot.', [bundle.literature_snapshot_ref]));
    }
    if (bundle.trace_refs.length === 0) {
      issues.push(blocker('TRACE_REFS_REQUIRED', 'v1b intake requires inherited v1a trace refs.', [bundle.validated_need_ref]));
    }
    if (traceRefResolution.invalid_trace_refs.length > 0) {
      issues.push(blocker('TRACE_REF_TYPE_INVALID', 'v1b intake trace refs must reference trace snapshots.', traceRefResolution.invalid_trace_refs));
    }
    if (traceRefResolution.missing_trace_refs.length > 0) {
      issues.push(blocker('TRACE_REF_NOT_FOUND', 'v1b intake requires persisted inherited trace snapshots.', traceRefResolution.missing_trace_refs));
    }
    return issues;
  }

  private async resolveTraceRefs(traceRefs: TopicSelectionFunctionalRef[]): Promise<TraceRefResolution> {
    const invalid: TopicSelectionFunctionalRef[] = [];
    const missing: TopicSelectionFunctionalRef[] = [];
    const snapshots: TopicSelectionTraceSnapshotRecord[] = [];
    for (const traceRef of traceRefs) {
      if (traceRef.ref_type !== 'trace_snapshot') {
        invalid.push(traceRef);
        continue;
      }
      const traceSnapshot = await this.controlPlane.getTraceSnapshot(traceRef.ref_id);
      if (!traceSnapshot) {
        missing.push(traceRef);
        continue;
      }
      snapshots.push(traceSnapshot);
    }
    return {
      invalid_trace_refs: invalid,
      missing_trace_refs: missing,
      trace_snapshots: snapshots,
    };
  }

  private async resolveOpenRechecks(recheckRefs: TopicSelectionFunctionalRef[]): Promise<RecheckResolution> {
    const missing: TopicSelectionFunctionalRef[] = [];
    const open: TopicSelectionSearchPlanRecheckRequestRecord[] = [];
    for (const recheckRef of recheckRefs) {
      if (recheckRef.ref_type !== 'search_plan_recheck_request') {
        continue;
      }
      const request = await this.runnerDependencies.searchResourceRepository!.findSearchPlanRecheckRequestById(recheckRef.ref_id);
      if (!request) {
        missing.push(recheckRef);
        continue;
      }
      if (request.status === 'open') {
        open.push(request);
      }
    }
    return {
      missing_recheck_refs: missing,
      open_recheck_requests: open,
    };
  }

  private async resolveUsableAcceptedRisks(
    riskRefs: TopicSelectionFunctionalRef[],
    snapshot: TopicSelectionV1bIntakeSnapshotRecord,
  ): Promise<TopicSelectionAcceptedRiskRecord[]> {
    const usableRisks: TopicSelectionAcceptedRiskRecord[] = [];
    for (const riskRef of riskRefs) {
      if (riskRef.ref_type !== 'accepted_risk') {
        continue;
      }
      const risk = await this.runnerDependencies.recheckRiskMemoryRepository!.findAcceptedRiskById(riskRef.ref_id);
      if (!risk) {
        continue;
      }
      try {
        assertTopicSelectionAcceptedRiskUsableForTarget(risk, snapshot.validated_need_ref, {
          now: this.now(),
          workspace_id: snapshot.workspace_id ?? null,
          title_card_id: snapshot.title_card_id,
        });
        usableRisks.push(risk);
      } catch (error: unknown) {
        if (!(error instanceof AppError)) {
          throw error;
        }
      }
    }
    return usableRisks;
  }

  /**
   * T-115 — public accessors for the human N2 path (V1bConstraintProfileHumanService).
   * Reusing these (Option B) lets the human service reproduce the EXACT intake-snapshot
   * authority ref + (uniqueRefs-nested) hash this harness re-derives, and read the same
   * lineage records, with ZERO duplication of the hash shape.
   */
  computeIntakeSnapshotAuthority(
    snapshot: TopicSelectionV1bIntakeSnapshotRecord,
  ): { ref: TopicSelectionFunctionalRef; hash: string } {
    return { ref: buildSnapshotRef(snapshot), hash: hashSnapshotAuthority(snapshot) };
  }

  async findIntakeSnapshotById(
    intakeSnapshotId: string,
  ): Promise<TopicSelectionV1bIntakeSnapshotRecord | null> {
    return this.runnerDependencies.v1bIntakeRepository?.findIntakeSnapshotById(intakeSnapshotId) ?? null;
  }

  async findV1aToV1bInputBundleById(
    bundleId: string,
  ): Promise<TopicSelectionV1aToV1bInputBundleRecord | null> {
    return this.runnerDependencies.needValidationRepository?.findV1aToV1bInputBundleById(bundleId) ?? null;
  }

  async listIntakeSnapshotsByTitleCardId(
    titleCardId: string,
  ): Promise<TopicSelectionV1bIntakeSnapshotRecord[]> {
    return this.runnerDependencies.v1bIntakeRepository?.listIntakeSnapshotsByTitleCardId(titleCardId) ?? [];
  }

  private async persistBlockedResult(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    hashContext: HashContext,
    blockerInput: { blockerCode: string; message: string },
  ): Promise<TopicSelectionV1bWorkflowHarnessRunResult> {
    const createdBy = input.created_by ?? 'system';
    const targetRef = nodeAttemptRef(input);
    const sourceRef = input.frozen_input.source_refs[0] ?? targetRef;
    const blockerIssue = blocker(blockerInput.blockerCode, blockerInput.message, input.frozen_input.source_refs);
    const inputSnapshot = await this.controlPlane.compileInputSnapshot({
      workspace_id: input.workspace_id ?? null,
      title_card_id: input.title_card_id ?? null,
      target_ref: targetRef,
      source_refs: input.frozen_input.source_refs,
      payload: {
        ...(NATIVE_HISTORY_NODE_IDS.has(input.node_id) ? { request_identity_hash: canonicalHash(JSON.parse(JSON.stringify(input))) } : {}),
        execution_spec_hash: hashContext.executionSpecHash,
        frozen_input_hash: hashContext.frozenInputHash,
        input_contract: input.frozen_input.input_contract,
        node_id: input.node_id,
        node_replay_key: hashContext.nodeReplayKey,
        policy_version: input.policy_version,
        profile_id: input.profile_id ?? null,
        run_mode: input.run_mode ?? null,
        runtime_admission_hash: hashContext.runtimeAdmissionHash,
        semantic_artifact_count: input.semantic_artifacts?.length ?? 0,
        semantic_artifact_hash: hashContext.semanticArtifactHash,
        snapshot_kind: input.frozen_input.snapshot_kind,
      },
      policy_version: input.policy_version,
      created_by: createdBy,
    });
    const gate = await this.controlPlane.runDeterministicGate({
      workspace_id: input.workspace_id ?? null,
      title_card_id: input.title_card_id ?? null,
      gate_key: `${input.node_id}.phase3-harness-gate`,
      target_ref: targetRef,
      input_snapshot_id: inputSnapshot.input_snapshot_id,
      workflow_run_id: input.workflow_run_id,
      policy_version_id: input.policy_version,
      blockers: [blockerIssue],
      required_actions: [blockerInput.blockerCode],
      created_by: createdBy,
    });
    const transition = await this.controlPlane.attemptTransition({
      workspace_id: input.workspace_id ?? null,
      title_card_id: input.title_card_id ?? null,
      transition_key: `${input.node_id}.phase3-harness-transition`,
      source_ref: sourceRef,
      target_ref: targetRef,
      gate_result_id: gate.readiness_gate_result_id,
      workflow_run_id: input.workflow_run_id,
      input_snapshot_id: inputSnapshot.input_snapshot_id,
      policy_version_id: input.policy_version,
      actor: input.actor ?? { actor_type: createdBy },
      created_authority_refs: [],
    });
    const gateResultRef = buildRef('readiness_gate_result', gate.readiness_gate_result_id, gate.title_card_id ?? input.title_card_id ?? null);
    const transitionRef = buildRef(
      'chain_transition_attempt',
      transition.chain_transition_attempt_id,
      transition.title_card_id ?? input.title_card_id ?? null,
    );
    const traceSnapshot = await this.controlPlane.buildTraceSnapshot({
      workspace_id: input.workspace_id ?? null,
      title_card_id: input.title_card_id ?? null,
      target_ref: targetRef,
      object_refs: [targetRef, ...input.frozen_input.source_refs],
      transition_attempt_refs: [transitionRef],
      payload: {
        blocker_codes: [blockerInput.blockerCode],
        gate_status: 'blocked',
        node_id: input.node_id,
        node_replay_key: hashContext.nodeReplayKey,
        phase: 'T-107 v1b workflow harness blocked result',
      },
      created_by: createdBy,
    });
    const traceSnapshotRef = buildRef(
      'trace_snapshot',
      traceSnapshot.trace_snapshot_id,
      traceSnapshot.title_card_id ?? input.title_card_id ?? null,
    );
    const replayIdentity: TopicSelectionV1bWorkflowHarnessReplayIdentity = {
      workflow_run_id: input.workflow_run_id,
      node_attempt_id: input.node_attempt_id,
      attempt_family_key: hashContext.attemptFamilyKey,
      node_replay_key: hashContext.nodeReplayKey,
    };
    const hashes = this.resultHashes(input, hashContext, blockerInput.blockerCode);
    const resultWithoutTraceArtifact: TopicSelectionV1bWorkflowHarnessRunResult = {
      schema_version: TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_RUN_RESULT_SCHEMA_VERSION,
      node_id: input.node_id,
      workflow_run_id: input.workflow_run_id,
      node_attempt_id: input.node_attempt_id,
      gate_status: 'blocked',
      failure_class: 'policy_block',
      route_decision: 'blocked',
      replay_identity: replayIdentity,
      hashes,
      blockers: [blockerIssue],
      warnings: [],
      authority_ref: null,
      handoff_ref: null,
      gate_result_ref: gateResultRef,
      transition_attempt_ref: transitionRef,
      trace_snapshot_ref: traceSnapshotRef,
      harness_trace_artifact_ref: null,
      replay_provenance: null,
      error_code: blockerInput.blockerCode,
      error_message: blockerInput.message,
    };
    const tracePayload = {
      payload_schema: TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_TRACE_PAYLOAD_SCHEMA_VERSION,
      node_id: input.node_id,
      workflow_run_id: input.workflow_run_id,
      node_attempt_id: input.node_attempt_id,
      node_replay_key: hashContext.nodeReplayKey,
      input_hash: hashContext.frozenInputHash,
      request: input,
      result: resultWithoutTraceArtifact,
      created_at: this.now(),
    } satisfies TopicSelectionV1bWorkflowHarnessTracePayload;
    // CLI receipts hash the JSON value that survives persistence, including optional issue/request fields.
    const persistedTrace = this.cliNodeCommitKey(input)
      ? JSON.parse(JSON.stringify(tracePayload)) as Record<string, unknown>
      : tracePayload as unknown as Record<string, unknown>;
    const traceArtifact = await this.controlPlane.recordArtifactRef({
      stable_key: this.cliNodeCommitKey(input) ? `${this.cliNodeCommitKey(input)}:blocked:${canonicalHash(persistedTrace)}` : undefined,
      workspace_id: input.workspace_id ?? null,
      title_card_id: input.title_card_id ?? null,
      artifact_kind: 'trace',
      storage_kind: 'inline',
      workflow_run_id: input.workflow_run_id,
      input_snapshot_id: inputSnapshot.input_snapshot_id,
      payload: persistedTrace,
      created_by: createdBy,
    });
    const result: TopicSelectionV1bWorkflowHarnessRunResult = {
      ...resultWithoutTraceArtifact,
      harness_trace_artifact_ref: buildRef(
        'artifact_ref',
        traceArtifact.artifact_ref_id,
        traceArtifact.title_card_id ?? input.title_card_id ?? null,
      ),
    };
    return assertResult(result);
  }

  private resultHashes(
    input: TopicSelectionV1bWorkflowHarnessRunRequest,
    hashContext: HashContext,
    blockerCode: string,
  ): TopicSelectionV1bWorkflowHarnessHashes {
    const gateResultHash = canonicalHash({
      authority_kind: null,
      blocker_codes: [blockerCode],
      frozen_input_hash: hashContext.frozenInputHash,
      gate_status: 'blocked',
      node_id: input.node_id,
      node_replay_key: hashContext.nodeReplayKey,
      output_schema_version: TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_RUN_RESULT_SCHEMA_VERSION,
      policy_version: input.policy_version,
      route_decision: 'blocked',
      runtime_admission_hash: hashContext.runtimeAdmissionHash,
      semantic_artifact_hash: hashContext.semanticArtifactHash,
      warning_codes: [],
    });
    const routeHash = canonicalHash({
      gate_result_hash: gateResultHash,
      handoff_hash: null,
      next_action: 'blocked',
      node_attempt_id: input.node_attempt_id,
      node_id: input.node_id,
      route_decision: 'blocked',
      route_policy_version: input.policy_version,
      route_reason_code: blockerCode,
      target_node_id: null,
    });
    return {
      frozen_input_hash: hashContext.frozenInputHash,
      execution_spec_hash: hashContext.executionSpecHash,
      semantic_artifact_hash: hashContext.semanticArtifactHash,
      runtime_admission_hash: hashContext.runtimeAdmissionHash,
      gate_result_hash: gateResultHash,
      authority_hash: null,
      handoff_hash: null,
      route_hash: routeHash,
    };
  }

  private inheritedConstraints(option: TopicSelectionResearchSliceOptionRecord): InheritedConstraints {
    const inherited = isRecord(option.details_payload.inherited_constraints)
      ? option.details_payload.inherited_constraints
      : {};
    const claimCeiling = typeof inherited.claim_ceiling === 'string'
      ? inherited.claim_ceiling
      : 'No claim beyond the selected ResearchSlice option.';
    const nonGoals = isStringArray(inherited.non_goals) ? inherited.non_goals : [];
    return {
      claim_ceiling: claimCeiling,
      non_goals: nonGoals,
    };
  }

  private topicQuestionGuardrails(
    option: TopicSelectionResearchSliceOptionRecord,
    inherited: InheritedConstraints,
  ): string[] {
    return uniqueStrings([
      `Do not exceed claim ceiling: ${inherited.claim_ceiling}`,
      ...option.excluded_boundaries.map((boundary) => `Exclude: ${boundary}`),
      ...inherited.non_goals.map((nonGoal) => `Non-goal: ${nonGoal}`),
    ]);
  }

  private mustPreserveBoundaries(
    option: TopicSelectionResearchSliceOptionRecord,
    inherited: InheritedConstraints,
  ): string[] {
    return uniqueStrings([
      inherited.claim_ceiling,
      ...option.included_boundaries,
      ...option.excluded_boundaries,
      ...inherited.non_goals,
    ]);
  }

  // uniqueRefs / uniqueStrings / uniqueIssues relocated to topic-selection-v1b-harness-dedup-utils.ts
  // (Phase 5.1 split, D-T123-03) — imported above; call sites unchanged except dropping `this.`.
  // blocker / warning / refsEqual / nullableRefsEqual / refArraysEqual / stringArraysEqual / refKey /
  // normalize / versionFromId / nodeAttemptRef relocated to topic-selection-v1b-harness-gate-utils.ts
  // (W-12 slice 10) — imported above; behavior identical.

}
