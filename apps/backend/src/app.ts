import { LlmConfigLoader } from './services/llm-config-loader.js';
import { resolveRuntimeDir } from '@paper-engineering-assistant/shared/research-lifecycle/loopback-authority';
import {
  assertPathNotN7Protected,
  N7ProtectedAccessError,
  readUnprotectedFile,
  reconcileStorePathReservations,
  releasePathReservation,
  reservePathInProtocol,
  withOsFileLock,
} from '@paper-engineering-assistant/shared/research-lifecycle/n7-protected-access-guard';
import { NATIVE_CODEX_CLAIM_DISPOSITIONS } from '@paper-engineering-assistant/shared/research-lifecycle/paper-workspace-contracts';
import {
  TOPIC_SELECTION_QUESTION_CONTRACT_POLICY_V2,
  type TopicSelectionResearchContinuationEffectClass,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-research-checkpoint-contracts';
import {
  TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_TRACE_PAYLOAD_SCHEMA_VERSION,
  type TopicSelectionV1bWorkflowHarnessTracePayload,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1b-workflow-harness-contracts';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PaperWorkspaceController } from './controllers/paper-workspace-controller.js';
import { PaperWritingController } from './controllers/paper-writing-controller.js';
import { InMemoryPaperWorkspaceRepository } from './repositories/in-memory-paper-workspace-repository.js';
import type { PaperWorkspaceRepository } from './repositories/paper-workspace-repository.js';
import { PrismaPaperWorkspaceRepository } from './repositories/prisma/prisma-paper-workspace-repository.js';
import { PrismaPaperWritingWorkspaceRepository } from './repositories/prisma/prisma-paper-writing-workspace-repository.js';
import {
  InMemoryWriterLeaseManager,
  PostgresWriterLeaseManager,
  type WriterLeaseManager,
} from './repositories/prisma/writer-lease.js';
import { registerPaperWorkspaceRoutes } from './routes/paper-workspace-routes.js';
import { registerPaperWritingRoutes } from './routes/paper-writing-routes.js';
import {
  FilePaperWritingWorkspaceRepository,
  UpstreamKnowledgeCompilerService,
  type DeterministicGateRunner,
  type HeterogeneousRunnerRegistry,
  type PaperWritingWorkspaceRepository,
} from './services/paper-writing/index.js';
import {
  createLoopbackSecurityGuardHook,
  DesktopPrivilegedAuthManager,
} from './services/desktop-privileged-auth.js';
import {
  PaperWorkspaceBrokerService,
  type ContinuationEnvelopeCheckResult,
} from './services/paper-workspace-broker-service.js';
import {
  CodexWorkspaceOperatorAdapter,
  OperatorAdapterRegistry,
  type OperatorProviderAdapter,
} from './services/paper-workspace-operator-adapter.js';
import { PaperWorkspaceWorkflowOrchestratorService } from './services/paper-workspace-workflow-orchestrator.js';
import { canonicalHash } from './services/topic-selection-v1b-harness-authority-hash.js';
import { sha256Text, stableStringify } from './services/literature-content-processing-utils.js';
import { PaperWorkspaceProjectionService } from './services/paper-workspace-projection-service.js';
import { PaperWorkspaceService } from './services/paper-workspace-service.js';
import { TopicSelectionDecisionMemoryProjectionService } from './services/topic-selection-decision-memory-projection-service.js';
import { PaperImplementationWritingDeliveryService } from './services/paper-implementation-writing-delivery-service.js';
import { resolveVerifiedRunN7QueueReceipts } from './services/n7-queue-receipt-snapshot.js';
import { ExperimentPreparationService, verifyHostedPreparationSource } from './services/experiment-preparation-service.js';
import { ExperimentScientificFinalizationService } from './services/experiment-scientific-finalization-service.js';
import { PrismaExperimentScientificFinalizationReader } from './repositories/prisma/prisma-experiment-scientific-finalization-reader.js';
import { PrismaScientificInterpretationInvocationRepository } from './repositories/prisma/prisma-scientific-interpretation-invocation-repository.js';
import { PaperImplementationScientificHandoffReader } from './services/paper-implementation-scientific-handoff-reader.js';
import { ExperimentPreparationMaterializer } from './services/experiment-preparation-materializer.js';
import {
  composeLocalProcessRealProviderV1,
  createLocalProcessIdentityResolverV1,
  type LocalProcessProfileResolverV1,
} from './services/experiment-foundation-local-process-composition-v1.js';
import type { LocalProcessTransportV1 } from './services/experiment-foundation-local-process-transport-v1.js';
import { PrismaExperimentPreparationRepository } from './repositories/prisma/prisma-experiment-preparation-repository.js';
import { registerExperimentPreparationRoutes } from './routes/experiment-preparation-routes.js';
import { AppError } from './errors/app-error.js';
import { readN7ManagedReceiptByReference } from './services/n7-offline-access-service.js';
import { InMemoryExperimentFoundationExecutionBundleV2Repository } from './repositories/in-memory-experiment-foundation-execution-bundle-v2-repository.js';
import { ExperimentFoundationAssetAuthoringV2Controller } from './controllers/experiment-foundation-asset-authoring-v2-controller.js';
import { registerExperimentFoundationAssetAuthoringV2Routes } from './routes/experiment-foundation-asset-authoring-v2-routes.js';
import { createTopicSelectionCodexCliRunnerFromEnv } from './services/topic-selection-codex-cli-runner-service.js';
import Fastify, { type FastifyInstance } from 'fastify';
import { AutoPullController } from './controllers/auto-pull-controller.js';
import { ExperimentFoundationExecutionController } from './controllers/experiment-foundation-execution-controller.js';
import { ExperimentFoundationExecutionV2Controller } from './controllers/experiment-foundation-execution-v2-controller.js';
import { ExperimentFoundationRealProviderV2Controller } from './controllers/experiment-foundation-real-provider-v2-controller.js';
import { ExperimentFoundationScientificValidationV2Controller } from './controllers/experiment-foundation-scientific-validation-v2-controller.js';
import { ExperimentFoundationPromotionV2Controller } from './controllers/experiment-foundation-promotion-v2-controller.js';
import { ExperimentFoundationExplorationSpecV2Controller } from './controllers/experiment-foundation-exploration-spec-v2-controller.js';
import { ExperimentFoundationExecutionAuthorizationV2Controller } from './controllers/experiment-foundation-execution-authorization-v2-controller.js';
import { PaperImplementationExplorationAttachmentV2Controller } from './controllers/paper-implementation-exploration-attachment-v2-controller.js';
import { ExperimentFoundationController } from './controllers/experiment-foundation-controller.js';
import { LiteratureAcquisitionSettingsController } from './controllers/literature-acquisition-settings-controller.js';
import { LiteratureBackfillController } from './controllers/literature-backfill-controller.js';
import { LiteratureContentProcessingSettingsController } from './controllers/literature-content-processing-settings-controller.js';
import { LiteratureFulltextAcquisitionController } from './controllers/literature-fulltext-acquisition-controller.js';
import { LiteratureController } from './controllers/literature-controller.js';
import { PaperImplementationAgentActionsV2Controller } from './controllers/paper-implementation-agent-actions-v2-controller.js';
import { PaperImplementationExperimentLineageV2Controller } from './controllers/paper-implementation-experiment-lineage-v2-controller.js';
import { PaperImplementationSemanticV2Controller } from './controllers/paper-implementation-semantic-v2-controller.js';
import { PaperImplementationExperimentV2Controller } from './controllers/paper-implementation-experiment-v2-controller.js';
import { PaperImplementationController } from './controllers/paper-implementation-controller.js';
import { TopicSettingsController } from './controllers/topic-settings-controller.js';
import { TopicSelectionResourceSamplingController } from './controllers/topic-selection-resource-sampling-controller.js';
import { TopicSelectionV1aController } from './controllers/topic-selection-v1a-controller.js';
import { TopicSelectionV1bController } from './controllers/topic-selection-v1b-controller.js';
import { TopicSelectionV1cController } from './controllers/topic-selection-v1c-controller.js';
import { InMemoryApplicationSettingsRepository } from './repositories/in-memory-application-settings-repository.js';
import { InMemoryAutoPullRepository } from './repositories/in-memory-auto-pull-repository.js';
import { InMemoryExperimentFoundationExecutionRepository } from './repositories/in-memory-experiment-foundation-execution-repository.js';
import { InMemoryExperimentFoundationExecutionV2Repository } from './repositories/in-memory-experiment-foundation-execution-v2-repository.js';
import { InMemoryExperimentFoundationRepository } from './repositories/in-memory-experiment-foundation-repository.js';
import { InMemoryExperimentFoundationV2Repository } from './repositories/in-memory-experiment-foundation-v2-repository.js';
import { InMemoryExperimentFoundationExplorationSpecV2Repository } from './repositories/in-memory-experiment-foundation-exploration-spec-v2-repository.js';
import { InMemoryExperimentFoundationExecutionAuthorizationV2Repository } from './repositories/in-memory-experiment-foundation-execution-authorization-v2-repository.js';
import { InMemoryExperimentFoundationScientificValidationV2Repository } from './repositories/in-memory-experiment-foundation-scientific-validation-v2-repository.js';
import {
  InMemoryExperimentFoundationExperimentSpineV2Repository,
  InMemoryPaperImplementationExperimentSpineV2Repository,
} from './repositories/in-memory-experiment-spine-v2-repository.js';
import { InMemoryLiteratureRepository } from './repositories/in-memory-literature-repository.js';
import { InMemoryPaperImplementationRepository } from './repositories/in-memory-paper-implementation-repository.js';
import { InMemoryPaperImplementationEvidenceV2Repository } from './repositories/in-memory-paper-implementation-evidence-v2-repository.js';
import { InMemoryPaperImplementationAiWorkflowHarnessRepository } from './repositories/in-memory-paper-implementation-ai-workflow-harness-repository.js';
import { InMemoryPaperImplementationMotiveRepository } from './repositories/in-memory-paper-implementation-motive-repository.js';
import { InMemoryPaperImplementationResultClaimDossierRepository } from './repositories/in-memory-paper-implementation-result-claim-dossier-repository.js';
import { InMemoryPaperImplementationRuntimeRepository } from './repositories/in-memory-paper-implementation-runtime-repository.js';
import { InMemoryPaperImplementationCoordinatorRepository } from './repositories/in-memory-paper-implementation-coordinator-repository.js';
import { InMemoryPaperImplementationRuntimeTelemetryRepository } from './repositories/in-memory-paper-implementation-runtime-telemetry-repository.js';
import { InMemoryPaperImplementationHumanConfirmationRepository } from './repositories/in-memory-paper-implementation-human-confirmation-repository.js';
import { InMemoryPaperImplementationAuditCheckpointRepository } from './repositories/in-memory-paper-implementation-audit-checkpoint-repository.js';
import { InMemoryPaperImplementationExperimentLineageV2Repository } from './repositories/in-memory-paper-implementation-experiment-lineage-v2-repository.js';
import { InMemoryPaperImplementationSemanticProjectionV2Repository } from './repositories/in-memory-paper-implementation-semantic-projection-v2-repository.js';
import { InMemoryPaperImplementationTraceRepository } from './repositories/in-memory-paper-implementation-trace-repository.js';
import { InMemoryPaperImplementationValidationRepository } from './repositories/in-memory-paper-implementation-validation-repository.js';
import { InMemoryPaperImplementationWorkOrderRepository } from './repositories/in-memory-paper-implementation-workorder-repository.js';
import { InMemoryPaperImplementationCycleReadinessV2Repository } from './repositories/paper-implementation-cycle-readiness-v2.repository.js';
import { InMemoryPaperImplementationValidationCycleClosureV2Repository } from './repositories/paper-implementation-validation-cycle-closure-v2.repository.js';
import { ResearchLifecycleController } from './controllers/research-lifecycle-controller.js';
import { InMemoryResearchLifecycleRepository } from './repositories/in-memory-research-lifecycle-repository.js';
import { InMemoryTopicSelectionControlPlaneRepository } from './repositories/in-memory-topic-selection-control-plane-repository.js';
import { InMemoryTopicSelectionResearchCheckpointRepository } from './repositories/in-memory-topic-selection-research-checkpoint-repository.js';
import { InMemoryTopicSelectionResearchArenaRepository } from './repositories/in-memory-topic-selection-research-arena-repository.js';
import { InMemoryTopicSelectionEvidenceMapRepository } from './repositories/in-memory-topic-selection-evidence-map-repository.js';
import { InMemoryTopicSelectionNeedValidationRepository } from './repositories/in-memory-topic-selection-need-validation-repository.js';
import { InMemoryTopicSelectionOfflineEvaluationReplayRepository } from './repositories/in-memory-topic-selection-offline-evaluation-replay-repository.js';
import { InMemoryTopicSelectionRecheckRiskMemoryRepository } from './repositories/in-memory-topic-selection-recheck-risk-memory-repository.js';
import { InMemoryTopicSelectionResourceSamplingRepository } from './repositories/in-memory-topic-selection-resource-sampling-repository.js';
import { InMemoryTopicSelectionSearchResourceRepository } from './repositories/in-memory-topic-selection-search-resource-repository.js';
import { InMemoryTopicSelectionV1bIntakeRepository } from './repositories/in-memory-topic-selection-v1b-intake-repository.js';
import { InMemoryTopicSelectionV1bResearchSliceRepository } from './repositories/in-memory-topic-selection-v1b-research-slice-repository.js';
import { InMemoryTopicSelectionV1bTopicPackageRepository } from './repositories/in-memory-topic-selection-v1b-topic-package-repository.js';
import { InMemoryTopicSelectionV1bTopicQuestionRepository } from './repositories/in-memory-topic-selection-v1b-topic-question-repository.js';
import { InMemoryTopicSelectionV1bValueAssessmentRepository } from './repositories/in-memory-topic-selection-v1b-value-assessment-repository.js';
import { InMemoryTopicSelectionV1cDownstreamFeedbackRecheckRepository } from './repositories/in-memory-topic-selection-v1c-downstream-feedback-recheck-repository.js';
import { InMemoryTopicSelectionV1cHumanPromotionDecisionRepository } from './repositories/in-memory-topic-selection-v1c-human-promotion-decision-repository.js';
import { InMemoryTopicSelectionV1cPaperProjectBridgeRepository } from './repositories/in-memory-topic-selection-v1c-paper-project-bridge-repository.js';
import { InMemoryTopicSelectionV1cPromotionGateRepository } from './repositories/in-memory-topic-selection-v1c-promotion-gate-repository.js';
import { InMemoryTopicSelectionV1cPromotionInputRepository } from './repositories/in-memory-topic-selection-v1c-promotion-input-repository.js';
import { getPrismaClient } from './repositories/prisma/prisma-client.js';
import { PrismaApplicationSettingsRepository } from './repositories/prisma/prisma-application-settings-repository.js';
import { PrismaAutoPullRepository } from './repositories/prisma/prisma-auto-pull-repository.js';
import { PrismaExperimentFoundationExecutionRepository } from './repositories/prisma/prisma-experiment-foundation-execution-repository.js';
import { PrismaExperimentFoundationExecutionV2Repository } from './repositories/prisma/prisma-experiment-foundation-execution-v2-repository.js';
import { PrismaExperimentFoundationExecutionBundleV2Repository } from './repositories/prisma/prisma-experiment-foundation-execution-bundle-v2-repository.js';
import { PrismaExperimentFoundationRepository } from './repositories/prisma/prisma-experiment-foundation-repository.js';
import { PrismaExperimentFoundationSpineV2Repository } from './repositories/prisma/prisma-experiment-foundation-spine-v2-repository.js';
import { PrismaExperimentFoundationV2Repository } from './repositories/prisma/prisma-experiment-foundation-v2-repository.js';
import { PrismaExperimentFoundationExplorationSpecV2Repository } from './repositories/prisma/prisma-experiment-foundation-exploration-spec-v2-repository.js';
import { PrismaExperimentFoundationExecutionAuthorizationV2Repository } from './repositories/prisma/prisma-experiment-foundation-execution-authorization-v2-repository.js';
import { PrismaExperimentFoundationScientificValidationV2Repository } from './repositories/prisma/prisma-experiment-foundation-scientific-validation-v2-repository.js';
import { PrismaLiteratureRepository } from './repositories/prisma/prisma-literature-repository.js';
import { PrismaPaperImplementationRepository } from './repositories/prisma/prisma-paper-implementation-repository.js';
import { PrismaPaperImplementationEvidenceV2Repository } from './repositories/prisma/prisma-paper-implementation-evidence-v2-repository.js';
import { PrismaPaperImplementationAiWorkflowHarnessRepository } from './repositories/prisma/prisma-paper-implementation-ai-workflow-harness-repository.js';
import { PrismaPaperImplementationMotiveRepository } from './repositories/prisma/prisma-paper-implementation-motive-repository.js';
import { PrismaPaperImplementationResultClaimDossierRepository } from './repositories/prisma/prisma-paper-implementation-result-claim-dossier-repository.js';
import { PrismaPaperImplementationRuntimeRepository } from './repositories/prisma/prisma-paper-implementation-runtime-repository.js';
import { PrismaPaperImplementationCoordinatorRepository } from './repositories/prisma/prisma-paper-implementation-coordinator-repository.js';
import { PrismaPaperImplementationRuntimeTelemetryRepository } from './repositories/prisma/prisma-paper-implementation-runtime-telemetry-repository.js';
import { PrismaPaperImplementationHumanConfirmationRepository } from './repositories/prisma/prisma-paper-implementation-human-confirmation-repository.js';
import { PrismaPaperImplementationAuditCheckpointRepository } from './repositories/prisma/prisma-paper-implementation-audit-checkpoint-repository.js';
import { PrismaPaperImplementationExperimentLineageV2Repository } from './repositories/prisma/prisma-paper-implementation-experiment-lineage-v2-repository.js';
import { PrismaPaperImplementationSemanticProjectionV2Repository } from './repositories/prisma/prisma-paper-implementation-semantic-projection-v2-repository.js';
import { PrismaPaperImplementationExperimentSpineV2Repository } from './repositories/prisma/prisma-paper-implementation-experiment-spine-v2-repository.js';
import { PrismaPaperImplementationTraceRepository } from './repositories/prisma/prisma-paper-implementation-trace-repository.js';
import { PrismaPaperImplementationValidationRepository } from './repositories/prisma/prisma-paper-implementation-validation-repository.js';
import { PrismaPaperImplementationWorkOrderRepository } from './repositories/prisma/prisma-paper-implementation-workorder-repository.js';
import { PrismaPaperImplementationValidationCycleClosureV2Repository } from './repositories/prisma/prisma-paper-implementation-validation-cycle-closure-v2-repository.js';
import { PrismaPaperImplementationCycleReadinessV2Repository } from './repositories/prisma/prisma-paper-implementation-cycle-readiness-v2-repository.js';
import { PrismaResearchLifecycleRepository } from './repositories/prisma/prisma-research-lifecycle-repository.js';
import { InMemoryTitleCardManagementRepository } from './repositories/title-card-management.repository.js';
import { PrismaTitleCardManagementRepository } from './repositories/prisma/prisma-title-card-management-repository.js';
import { PrismaTopicSelectionControlPlaneRepository } from './repositories/prisma/prisma-topic-selection-control-plane-repository.js';
import { PrismaTopicSelectionResearchCheckpointRepository } from './repositories/prisma/prisma-topic-selection-research-checkpoint-repository.js';
import { PrismaTopicSelectionResearchArenaRepository } from './repositories/prisma/prisma-topic-selection-research-arena-repository.js';
import { PrismaTopicSelectionEvidenceMapRepository } from './repositories/prisma/prisma-topic-selection-evidence-map-repository.js';
import { PrismaTopicSelectionNeedValidationRepository } from './repositories/prisma/prisma-topic-selection-need-validation-repository.js';
import { PrismaTopicSelectionOfflineEvaluationReplayRepository } from './repositories/prisma/prisma-topic-selection-offline-evaluation-replay-repository.js';
import { PrismaTopicSelectionPromptPacketCacheStore } from './repositories/prisma/prisma-topic-selection-prompt-packet-cache-store.js';
import { PrismaTopicSelectionRecheckRiskMemoryRepository } from './repositories/prisma/prisma-topic-selection-recheck-risk-memory-repository.js';
import { PrismaTopicSelectionResourceSamplingRepository } from './repositories/prisma/prisma-topic-selection-resource-sampling-repository.js';
import { PrismaTopicSelectionSearchResourceRepository } from './repositories/prisma/prisma-topic-selection-search-resource-repository.js';
import { PrismaTopicSelectionV1bIntakeRepository } from './repositories/prisma/prisma-topic-selection-v1b-intake-repository.js';
import { PrismaTopicSelectionV1bResearchSliceRepository } from './repositories/prisma/prisma-topic-selection-v1b-research-slice-repository.js';
import { PrismaTopicSelectionV1bTopicPackageRepository } from './repositories/prisma/prisma-topic-selection-v1b-topic-package-repository.js';
import { PrismaTopicSelectionV1bTopicQuestionRepository } from './repositories/prisma/prisma-topic-selection-v1b-topic-question-repository.js';
import { PrismaTopicSelectionV1bValueAssessmentRepository } from './repositories/prisma/prisma-topic-selection-v1b-value-assessment-repository.js';
import { PrismaTopicSelectionV1cDownstreamFeedbackRecheckRepository } from './repositories/prisma/prisma-topic-selection-v1c-downstream-feedback-recheck-repository.js';
import { PrismaTopicSelectionV1cHumanPromotionDecisionRepository } from './repositories/prisma/prisma-topic-selection-v1c-human-promotion-decision-repository.js';
import { PrismaTopicSelectionV1cPaperProjectBridgeRepository } from './repositories/prisma/prisma-topic-selection-v1c-paper-project-bridge-repository.js';
import { PrismaTopicSelectionV1cPromotionGateRepository } from './repositories/prisma/prisma-topic-selection-v1c-promotion-gate-repository.js';
import { PrismaTopicSelectionV1cPromotionInputRepository } from './repositories/prisma/prisma-topic-selection-v1c-promotion-input-repository.js';
import { registerAutoPullRoutes } from './routes/auto-pull-routes.js';
import { registerExperimentFoundationExecutionRoutes } from './routes/experiment-foundation-execution-routes.js';
import { registerExperimentFoundationExecutionV2Routes } from './routes/experiment-foundation-execution-v2-routes.js';
import { registerExperimentFoundationRealProviderV2Routes } from './routes/experiment-foundation-real-provider-v2-routes.js';
import { registerExperimentFoundationScientificValidationV2Routes } from './routes/experiment-foundation-scientific-validation-v2-routes.js';
import { registerExperimentFoundationPromotionV2Routes } from './routes/experiment-foundation-promotion-v2-routes.js';
import { registerExperimentFoundationExplorationSpecV2Routes } from './routes/experiment-foundation-exploration-spec-v2-routes.js';
import { registerExperimentFoundationExecutionAuthorizationV2Routes } from './routes/experiment-foundation-execution-authorization-v2-routes.js';
import { registerExperimentFoundationRoutes } from './routes/experiment-foundation-routes.js';
import { registerLiteratureAcquisitionSettingsRoutes } from './routes/literature-acquisition-settings-routes.js';
import { registerLiteratureBackfillRoutes } from './routes/literature-backfill-routes.js';
import { registerLiteratureContentProcessingSettingsRoutes } from './routes/literature-content-processing-settings-routes.js';
import { registerLiteratureFulltextAcquisitionRoutes } from './routes/literature-fulltext-acquisition-routes.js';
import { registerLiteratureRoutes } from './routes/literature-routes.js';
import { registerPaperImplementationAgentActionsV2Routes } from './routes/paper-implementation-agent-actions-v2-routes.js';
import { registerPaperImplementationExperimentLineageV2Routes } from './routes/paper-implementation-experiment-lineage-v2-routes.js';
import { registerPaperImplementationSemanticV2Routes } from './routes/paper-implementation-semantic-v2-routes.js';
import { registerPaperImplementationExperimentV2Routes } from './routes/paper-implementation-experiment-v2-routes.js';
import { registerPaperImplementationExplorationAttachmentV2Routes } from './routes/paper-implementation-exploration-attachment-v2-routes.js';
import { registerPaperImplementationRoutes } from './routes/paper-implementation-routes.js';
import { registerResearchLifecycleRoutes } from './routes/research-lifecycle-routes.js';
import { registerTitleCardManagementRoutes } from './routes/title-card-management.js';
import { registerTopicSettingsRoutes } from './routes/topic-settings-routes.js';
import { registerTopicSelectionV1aRoutes } from './routes/topic-selection-v1a-routes.js';
import { registerTopicSelectionV1bRoutes } from './routes/topic-selection-v1b-routes.js';
import { registerTopicSelectionV1cRoutes } from './routes/topic-selection-v1c-routes.js';
import { registerTopicSelectionMcpRoutes, TOPIC_SELECTION_MCP_ENDPOINT_PATH } from './routes/topic-selection-mcp-routes.js';
import { TopicSelectionMcpProtocolService } from './services/topic-selection-mcp-protocol-service.js';
import {
  TopicSelectionMcpScopeStore,
  TopicSelectionMcpToolSurfaceService,
  createTopicSelectionResearchRoleTools,
} from './services/topic-selection-mcp-tool-surface-service.js';
import { registerTopicSelectionResearchCheckpointRoutes } from './routes/topic-selection-research-checkpoint-routes.js';
import { registerTopicSelectionResearchEvidencePacketRoutes } from './routes/topic-selection-research-evidence-packet-routes.js';
import { registerTopicSelectionResearchArenaRetrievalRoutes } from './routes/topic-selection-research-arena-retrieval-routes.js';
import { registerTopicSelectionEvidenceConvergenceRoutes } from './routes/topic-selection-evidence-convergence-routes.js';
import { registerTopicSelectionResearchArenaRetrySnapshotRoutes } from './routes/topic-selection-research-arena-retry-snapshot-routes.js';
import { registerTopicSelectionResearchArenaShadowRoutes } from './routes/topic-selection-research-arena-shadow-routes.js';
import { registerTopicSelectionResearchArenaRoutes } from './routes/topic-selection-research-arena-routes.js';
import { registerTopicSelectionResearchArenaCalibrationRoutes } from './routes/topic-selection-research-arena-calibration-routes.js';
import type { ApplicationSettingsRepository } from './repositories/application-settings-repository.js';
import type { AutoPullRepository } from './repositories/auto-pull-repository.js';
import type { ExperimentFoundationExecutionRepository } from './repositories/experiment-foundation-execution.repository.js';
import type { ExperimentFoundationExecutionV2Repository } from './repositories/experiment-foundation-execution-v2.repository.js';
import type { ExperimentFoundationRepository } from './repositories/experiment-foundation.repository.js';
import type { ExperimentFoundationV2Repository } from './repositories/experiment-foundation-v2.repository.js';
import type { ExperimentFoundationPromotionV2Repository } from './repositories/experiment-foundation-promotion-v2.repository.js';
import type { ExperimentFoundationExplorationSpecV2Repository } from './repositories/experiment-foundation-exploration-spec-v2.repository.js';
import type { ExperimentFoundationExecutionAuthorizationV2Repository } from './repositories/experiment-foundation-execution-authorization-v2.repository.js';
import type { ExperimentFoundationScientificValidationV2Repository } from './repositories/experiment-foundation-scientific-validation-v2.repository.js';
import type { LiteratureRepository } from './repositories/literature-repository.js';
import type { PaperImplementationRepository } from './repositories/paper-implementation.repository.js';
import type { PaperImplementationEvidenceV2Repository } from './repositories/paper-implementation-evidence-v2.repository.js';
import type { PaperImplementationExperimentLineageV2Repository } from './repositories/paper-implementation-experiment-lineage-v2.repository.js';
import type { PaperImplementationSemanticProjectionV2Repository } from './repositories/paper-implementation-semantic-projection-v2.repository.js';
import type { PaperImplementationAiWorkflowHarnessRepository } from './repositories/paper-implementation-ai-workflow-harness.repository.js';
import type { PaperImplementationMotiveRepository } from './repositories/paper-implementation-motive.repository.js';
import type {
  PaperImplementationExactClosureReader,
  PaperImplementationResultClaimDossierRepository,
} from './repositories/paper-implementation-result-claim-dossier.repository.js';
import type { PaperImplementationRuntimeRepository } from './repositories/paper-implementation-runtime.repository.js';
import type { PaperImplementationCoordinatorRepository } from './repositories/paper-implementation-coordinator.repository.js';
import type { PaperImplementationRuntimeTelemetryRepository } from './repositories/paper-implementation-runtime-telemetry.repository.js';
import { PaperImplementationRuntimeTelemetryService } from './services/paper-implementation-runtime-telemetry-service.js';
import type { PaperImplementationHumanConfirmationRepository } from './repositories/paper-implementation-human-confirmation.repository.js';
import type { PaperImplementationAuditCheckpointRepository } from './repositories/paper-implementation-audit-checkpoint.repository.js';
import type {
  ExperimentFoundationExperimentSpineV2Repository,
  PaperImplementationExperimentSpineV2Repository,
  PaperImplementationExplorationAttachmentV2Repository,
} from './repositories/experiment-spine-v2.repository.js';
import type { PaperImplementationValidationCycleClosureV2Repository } from './repositories/paper-implementation-validation-cycle-closure-v2.repository.js';
import type { PaperImplementationCycleReadinessV2Repository } from './repositories/paper-implementation-cycle-readiness-v2.repository.js';
import type { PaperImplementationTraceRepository } from './repositories/paper-implementation-trace.repository.js';
import type { PaperImplementationValidationRepository } from './repositories/paper-implementation-validation.repository.js';
import type { PaperImplementationWorkOrderRepository } from './repositories/paper-implementation-workorder.repository.js';
import type { ResearchLifecycleRepository } from './repositories/research-lifecycle-repository.js';
import type { TitleCardManagementRepository } from './repositories/title-card-management.repository.js';
import type { TopicSelectionControlPlaneRepository } from './repositories/topic-selection-control-plane.repository.js';
import type { TopicSelectionResearchCheckpointRepository } from './repositories/topic-selection-research-checkpoint.repository.js';
import type { TopicSelectionResearchArenaRepository } from './repositories/topic-selection-research-arena.repository.js';
import type { TopicSelectionEvidenceMapRepository } from './repositories/topic-selection-evidence-map.repository.js';
import type { TopicSelectionNeedValidationRepository } from './repositories/topic-selection-need-validation.repository.js';
import type { TopicSelectionOfflineEvaluationReplayRepository } from './repositories/topic-selection-offline-evaluation-replay.repository.js';
import type { TopicSelectionPromptPacketCacheStore } from './repositories/topic-selection-prompt-packet-cache-store.repository.js';
import type { TopicSelectionRecheckRiskMemoryRepository } from './repositories/topic-selection-recheck-risk-memory.repository.js';
import type { TopicSelectionResourceSamplingRepository } from './repositories/topic-selection-resource-sampling.repository.js';
import type { TopicSelectionSearchResourceRepository } from './repositories/topic-selection-search-resource.repository.js';
import type { TopicSelectionV1bIntakeRepository } from './repositories/topic-selection-v1b-intake.repository.js';
import type { TopicSelectionV1bResearchSliceRepository } from './repositories/topic-selection-v1b-research-slice.repository.js';
import type { TopicSelectionV1bTopicPackageRepository } from './repositories/topic-selection-v1b-topic-package.repository.js';
import type { TopicSelectionV1bTopicQuestionRepository } from './repositories/topic-selection-v1b-topic-question.repository.js';
import type { TopicSelectionV1bValueAssessmentRepository } from './repositories/topic-selection-v1b-value-assessment.repository.js';
import type { TopicSelectionV1cDownstreamFeedbackRecheckRepository } from './repositories/topic-selection-v1c-downstream-feedback-recheck.repository.js';
import type { TopicSelectionV1cHumanPromotionDecisionRepository } from './repositories/topic-selection-v1c-human-promotion-decision.repository.js';
import type { TopicSelectionV1cPaperProjectBridgeRepository } from './repositories/topic-selection-v1c-paper-project-bridge.repository.js';
import type { TopicSelectionV1cPromotionGateRepository } from './repositories/topic-selection-v1c-promotion-gate.repository.js';
import type { TopicSelectionV1cPromotionInputRepository } from './repositories/topic-selection-v1c-promotion-input.repository.js';
import { AutoPullScheduler } from './services/auto-pull-scheduler.js';
import { AutoPullService } from './services/auto-pull-service.js';
import { ExperimentFoundationExecutionService } from './services/experiment-foundation-execution-service.js';
import { ExperimentFoundationExecutionV2Service } from './services/experiment-foundation-execution-v2-service.js';
import { ExperimentFoundationExecutionBundleV2Service } from './services/experiment-foundation-execution-bundle-v2-service.js';
import { ExperimentFoundationProviderCommandV2Scheduler } from './services/experiment-foundation-provider-command-v2-scheduler.js';
import { ExperimentFoundationProviderCommandV2Worker } from './services/experiment-foundation-provider-command-v2-worker.js';
import { ExperimentFoundationRealProviderCommandV2Worker } from './services/experiment-foundation-real-provider-command-v2-worker.js';
import {
  ExperimentFoundationScientificSourcePreparationServiceV1,
} from './services/experiment-foundation-scientific-source-v1-service.js';
import {
  ExperimentFoundationRealProviderIntakeV2Service,
  type ExperimentFoundationRealProviderIntakeV2ServiceOptions,
} from './services/experiment-foundation-real-provider-intake-v2-service.js';
import type { HfJobsTransportV1 } from './services/experiment-foundation-hf-jobs-transport-v1.js';
import { composeHfJobsRealProviderV1, createHfJobsIdentityResolverV1 } from './services/experiment-foundation-hf-jobs-composition-v1.js';
import { DeterministicFakeAliyunPaiDlcTransport } from './services/experiment-foundation-v2-deterministic-fake-provider.js';
import { ExperimentFoundationService } from './services/experiment-foundation-service.js';
import { ExperimentFoundationV2AcknowledgementService } from './services/experiment-foundation-v2-acknowledgement-service.js';
import {
  ExperimentFoundationV2MaterializationService,
  type ExperimentFoundationV2ExecutionBundleResolver,
  type ExperimentFoundationV2ReadinessResolver,
} from './services/experiment-foundation-v2-materialization-service.js';
import { ExperimentFoundationV2Service } from './services/experiment-foundation-v2-service.js';
import { ExperimentFoundationPromotionV2Service } from './services/experiment-foundation-promotion-v2-service.js';
import { ExperimentFoundationExplorationSpecV2Service } from './services/experiment-foundation-exploration-spec-v2-service.js';
import { ExperimentFoundationExecutionAuthorizationV2Service } from './services/experiment-foundation-execution-authorization-v2-service.js';
import { PaperImplementationExplorationAttachmentV2Service } from './services/paper-implementation-exploration-attachment-v2-service.js';
import { ExperimentFoundationV2ScientificValidationService } from './services/experiment-foundation-v2-scientific-validation-service.js';
import { ExperimentV2IntegrationRelayScheduler } from './services/experiment-v2-integration-relay-scheduler.js';
import { ExperimentV2IntegrationRelayService } from './services/experiment-v2-integration-relay-service.js';
import { LiteratureAutoAdvanceService } from './services/literature-auto-advance-service.js';
import { LiteratureEvidenceActivationService } from './services/literature-evidence-activation-service.js';
import { LiteratureBackfillService } from './services/literature-backfill-service.js';
import { LiteratureAcquisitionSettingsService } from './services/literature-acquisition-settings-service.js';
import { LiteratureClusterService } from './services/literature-cluster-service.js';
import { LiteratureFlowService } from './services/literature-flow-service.js';
import { LiteratureFulltextAcquisitionService } from './services/literature-fulltext-acquisition-service.js';
import { LiteratureRetrievalService } from './services/literature-retrieval-service.js';
import { LiteratureService } from './services/literature-service.js';
import { LiteratureContentProcessingSettingsService } from './services/literature-content-processing-settings-service.js';
import { defaultLlmConfig } from './services/llm-config-loader.js';
import { BackendLlmGateway } from './services/llm-gateway.js';
import {
  PaperImplementationIntakeBootstrapService,
  type PaperImplementationDownstreamFeedbackService,
} from './services/paper-implementation-intake-bootstrap-service.js';
import { PaperImplementationTopicHandoffService } from './services/paper-implementation-topic-handoff-service.js';
import { PaperImplementationAiWorkflowHarnessService } from './services/paper-implementation-ai-workflow-harness-service.js';
import {
  PaperImplementationExperimentV2AdmissionService,
  type PaperImplementationExperimentV2ScopeReader,
} from './services/paper-implementation-experiment-v2-admission-service.js';
import { PaperImplementationExperimentV2HeadService } from './services/paper-implementation-experiment-v2-head-service.js';
import { PaperImplementationAgentActionsV2Service } from './services/paper-implementation-agent-actions-v2-service.js';
import { PaperImplementationCycleReadinessV2Service } from './services/paper-implementation-cycle-readiness-v2-service.js';
import { PaperImplementationExperimentLineageV2Service, isEffectiveHead } from './services/paper-implementation-experiment-lineage-v2-service.js';
import { PaperImplementationSemanticCandidateV2Service } from './services/paper-implementation-semantic-candidate-v2-service.js';
import { PaperImplementationSemanticEmbeddingV2Adapter } from './services/paper-implementation-semantic-embedding-v2-adapter.js';
import { PaperImplementationSemanticV2Service } from './services/paper-implementation-semantic-v2-service.js';
import { PaperImplementationEvidenceTrustGatewayService } from './services/paper-implementation-evidence-trust-gateway-service.js';
import { PaperImplementationProjectionFeedV2Consumer } from './services/paper-implementation-projection-feed-v2-consumer.js';
import {
  PaperImplementationResultPacketV2Materializer,
  PaperImplementationValidationCycleClosedCompositeConsumer,
} from './services/paper-implementation-result-packet-v2-materializer.js';
import { PaperImplementationValidationCycleClosureV2Service } from './services/paper-implementation-validation-cycle-closure-v2-service.js';
import { PaperImplementationMotiveEvidenceBoardService } from './services/paper-implementation-motive-evidence-board-service.js';
import { PaperImplementationResultClaimDossierService } from './services/paper-implementation-result-claim-dossier-service.js';
import { PaperImplementationTraceKernelService } from './services/paper-implementation-trace-kernel-service.js';
import { PaperImplementationValidationCyclePlanningService } from './services/paper-implementation-validation-cycle-planning-service.js';
import { PaperImplementationWorkOrderExperimentBridgeService } from './services/paper-implementation-workorder-experiment-bridge-service.js';
import { PaperImplementationLiveExperimentAdapterService } from './services/paper-implementation-live-experiment-adapter-service.js';
import { PaperImplementationProviderVarianceEvaluationService } from './services/paper-implementation-provider-variance-evaluation-service.js';
import { PaperImplementationRuntimeAdmissionService } from './services/paper-implementation-runtime-admission-service.js';
import { PaperImplementationHumanConfirmationService } from './services/paper-implementation-human-confirmation-service.js';
import {
  evaluateCp1AuditGate,
  PaperImplementationAuditCheckpointService,
} from './services/paper-implementation-audit-checkpoint-service.js';
import { PaperImplementationTraceIntegrityDebateRuntimeService } from './services/paper-implementation-trace-integrity-debate-runtime-service.js';
import { PaperImplementationTraceIntegrityRetrievalService } from './services/paper-implementation-trace-integrity-retrieval-service.js';
import { PaperImplementationP1RuntimeReviewService } from './services/paper-implementation-p1-runtime-review-service.js';
import { PaperImplementationResultAnalysisRuntimeService } from './services/paper-implementation-result-analysis-runtime-service.js';
import { PaperImplementationScientificClosureContextService } from './services/paper-implementation-scientific-closure-context-service.js';
import { PaperImplementationExperimentPlanningRuntimeService } from './services/paper-implementation-experiment-planning-runtime-service.js';
import { PaperImplementationRoutePlanningRuntimeService } from './services/paper-implementation-route-planning-runtime-service.js';
import { PaperImplementationRunCoordinatorService } from './services/paper-implementation-run-coordinator-service.js';
import { PaperImplementationScientificContinuationOwnerStateReader } from './services/paper-implementation-scientific-continuation-owner-state-reader.js';
import { PaperImplementationScientificContinuationService } from './services/paper-implementation-scientific-continuation-service.js';
import { PaperImplementationCoreMotiveBootstrapProposalService } from './services/paper-implementation-core-motive-bootstrap-proposal-service.js';
import { PaperImplementationCoreMotiveHandoffService } from './services/paper-implementation-core-motive-handoff-service.js';
import { PaperImplementationTopicContextService, type PaperImplementationTopicScopeReader } from './services/paper-implementation-topic-context-service.js';
import { PaperImplementationEvidenceBoardHandoffService } from './services/paper-implementation-evidence-board-handoff-service.js';
import { PaperImplementationValidationCycleHandoffService } from './services/paper-implementation-validation-cycle-handoff-service.js';
import { PaperImplementationValidationCyclePlanningRuntimeService } from './services/paper-implementation-validation-cycle-planning-runtime-service.js';
import { PaperImplementationFeasibilityPlanningRuntimeService } from './services/paper-implementation-feasibility-planning-runtime-service.js';
import { PaperImplementationCrossBoardSynthesisRuntimeService } from './services/paper-implementation-cross-board-synthesis-runtime-service.js';
import { PaperImplementationEvidenceBoardCurationRuntimeService } from './services/paper-implementation-evidence-board-curation-runtime-service.js';
import { PaperImplementationMotiveDecompositionRuntimeService } from './services/paper-implementation-motive-decomposition-runtime-service.js';
import { PaperImplementationMotiveEvolutionRuntimeService } from './services/paper-implementation-motive-evolution-runtime-service.js';
import { PaperImplementationRuntimeDomainGateService } from './services/paper-implementation-runtime-domain-gate-service.js';
import { ResearchLifecycleService } from './services/research-lifecycle-service.js';
import {
  TitleCardManagementService,
  type PaperProjectGateway,
} from './services/title-card-management.service.js';
import { TitleCardManagementController } from './controllers/title-card-management.controller.js';
import { TopicSelectionControlPlaneService } from './services/topic-selection-control-plane-service.js';
import { TopicSelectionResearchCheckpointService } from './services/topic-selection-research-checkpoint-service.js';
import { TopicSelectionResearchCheckpointController } from './controllers/topic-selection-research-checkpoint-controller.js';
import { TopicSelectionResearchEvidencePacketService } from './services/topic-selection-research-evidence-packet-service.js';
import { TopicSelectionV1aCodexContextService } from './services/topic-selection-v1a-codex-context-service.js';
import { TopicSelectionResearchEvidencePacketController } from './controllers/topic-selection-research-evidence-packet-controller.js';
import {
  filterLocalSnapshotLexicalMatches,
  TopicSelectionResearchArenaRetrievalService,
} from './services/topic-selection-research-arena-retrieval-service.js';
import { TopicSelectionResearchArenaRetrievalController } from './controllers/topic-selection-research-arena-retrieval-controller.js';
import { TopicSelectionEvidenceConvergenceController } from './controllers/topic-selection-evidence-convergence-controller.js';
import { TopicSelectionResearchArenaService } from './services/topic-selection-research-arena-service.js';
import { TopicSelectionResearchGapProjectionService } from './services/topic-selection-research-gap-projection-service.js';
import { TopicSelectionResearchArenaRetrySnapshotService } from './services/topic-selection-research-arena-retry-snapshot-service.js';
import { TopicSelectionResearchArenaShadowRunnerService } from './services/topic-selection-research-arena-shadow-runner-service.js';
import { TopicSelectionRiskFindingService } from './services/topic-selection-risk-finding-service.js';
import { TopicSelectionResearchArenaShadowController } from './controllers/topic-selection-research-arena-shadow-controller.js';
import { TopicSelectionResearchArenaController } from './controllers/topic-selection-research-arena-controller.js';
import { TopicSelectionResearchArenaCalibrationController } from './controllers/topic-selection-research-arena-calibration-controller.js';
import { TopicSelectionResearchArenaRetrySnapshotController } from './controllers/topic-selection-research-arena-retry-snapshot-controller.js';
import { TopicSelectionEvidenceMapService } from './services/topic-selection-evidence-map-service.js';
import { TopicSelectionEvidenceMapMaterializationService } from './services/topic-selection-evidence-map-materialization-service.js';
import { TopicSelectionAgentOrchestratorService } from './services/topic-selection-agent-orchestrator-service.js';
import { TopicSelectionGenerateNeedCandidateOrchestratorAdapterService } from './services/topic-selection-generate-need-candidate-orchestrator-adapter-service.js';
import { TopicSelectionNeedValidationService } from './services/topic-selection-need-validation-service.js';
import { TopicSelectionNeedDiscoveryArtifactBoundaryService } from './services/topic-selection-need-discovery-artifact-boundary-service.js';
import { TopicSelectionNeedDiscoveryContextCompilerService } from './services/topic-selection-need-discovery-context-compiler-service.js';
import { TopicSelectionOfflineEvaluationReplayService } from './services/topic-selection-offline-evaluation-replay-service.js';
import { TopicSelectionResearchArenaCalibrationService } from './services/topic-selection-research-arena-calibration-service.js';
import { TopicSelectionPersistNeedCandidateBatchService } from './services/topic-selection-persist-need-candidate-batch-service.js';
import {
  InMemoryTopicSelectionPromptPacketCacheStore,
  TopicSelectionPromptPacketCacheService,
} from './services/topic-selection-prompt-packet-cache-service.js';
import { TopicSelectionContextPacketCacheService } from './services/topic-selection-context-packet-cache-service.js';
import { TopicSelectionContextPolicyProfileRegistryService } from './services/topic-selection-context-policy-profile-registry-service.js';
import { TopicSelectionRankedCandidateDraftBatchValidatorService } from './services/topic-selection-ranked-candidate-draft-batch-validator-service.js';
import { TopicSelectionRecheckRiskMemoryService } from './services/topic-selection-recheck-risk-memory-service.js';
import { TopicSelectionResourceSamplingService } from './services/topic-selection-resource-sampling-service.js';
import { TopicSelectionSearchResourceService } from './services/topic-selection-search-resource-service.js';
import { TopicSelectionEvidenceConvergenceCoordinatorService } from './services/topic-selection-evidence-convergence-coordinator-service.js';
import { TopicSelectionEvidenceConvergenceRoundService } from './services/topic-selection-evidence-convergence-round-service.js';
import { TopicSelectionBoundedDebateCoreService } from './services/topic-selection-bounded-debate-core-service.js';
import { TopicSelectionWorkflowHarnessService } from './services/topic-selection-workflow-harness-service.js';
import { TopicSelectionV1bResearchSliceService } from './services/topic-selection-v1b-research-slice-service.js';
import { TopicSelectionV1bTopicPackageService } from './services/topic-selection-v1b-topic-package-service.js';
import { TopicSelectionV1bTopicQuestionService } from './services/topic-selection-v1b-topic-question-service.js';
import { TopicSelectionV1bValueAssessmentService } from './services/topic-selection-v1b-value-assessment-service.js';
import { TopicSelectionV1bWorkflowHarnessService } from './services/topic-selection-v1b-workflow-harness-service.js';
import { TopicSelectionV1bRunCoordinatorService } from './services/topic-selection-v1b-run-coordinator-service.js';
import { TopicSelectionV1bN6DivergentDebateRuntimeService } from './services/topic-selection-v1b-n6-divergent-debate-runtime-service.js';
import { TopicSelectionV1bN6RefinementDeltaDebateRuntimeService } from './services/topic-selection-v1b-n6-refinement-delta-debate-runtime-service.js';
import { TopicSelectionV1bN8BoundedDebateRuntimeService } from './services/topic-selection-v1b-n8-bounded-debate-runtime-service.js';
import {
  TopicSelectionV1cDownstreamFeedbackRecheckService,
  type TopicSelectionPaperProjectBridgeHandoffProvider,
} from './services/topic-selection-v1c-downstream-feedback-recheck-service.js';
import { TopicSelectionV1cHumanPromotionDecisionService } from './services/topic-selection-v1c-human-promotion-decision-service.js';
import { TopicSelectionV1cPaperProjectBridgeService } from './services/topic-selection-v1c-paper-project-bridge-service.js';
import { TopicSelectionV1cPromotionGateService } from './services/topic-selection-v1c-promotion-gate-service.js';
import { TopicSelectionV1cN2BoundedDebateRuntimeService } from './services/topic-selection-v1c-n2-bounded-debate-runtime-service.js';
import { TopicSelectionV1cN6FeedbackNormalizationRuntimeService } from './services/topic-selection-v1c-n6-feedback-normalization-runtime-service.js';
import { TopicSelectionV1cCodexContextService } from './services/topic-selection-v1c-codex-context-service.js';
import { TopicSelectionV1cN2BoundedDebateAdmissionService } from './services/topic-selection-v1c-n2-bounded-debate-admission-service.js';
import { TopicSelectionV1cN2BoundedDebateCoordinatorService } from './services/topic-selection-v1c-n2-bounded-debate-coordinator-service.js';
import { TopicSelectionV1cN4DelegatedPromotionDecisionRuntimeService } from './services/topic-selection-v1c-n4-delegated-promotion-decision-runtime-service.js';
import { TopicSelectionV1cN4DelegatedPromotionDecisionAdmissionService } from './services/topic-selection-v1c-n4-delegated-promotion-decision-admission-service.js';
import { TopicSelectionV1cN4DelegatedPromotionDecisionService } from './services/topic-selection-v1c-n4-delegated-promotion-decision-service.js';
import { TopicSelectionV1cPromotionInputService } from './services/topic-selection-v1c-promotion-input-service.js';
import { FileGovernanceDeliveryAuditStore } from './services/event-delivery/governance-delivery-audit-store.js';
import { FileGovernanceDeliveryOutboxStore } from './services/event-delivery/governance-delivery-outbox-store.js';
import { InProcessGovernanceEventDeliveryAdapter } from './services/event-delivery/governance-event-delivery-adapter.js';
import { DurableOutboxGovernanceEventDeliveryAdapter } from './services/event-delivery/governance-event-delivery-outbox-adapter.js';

type RepositoryStrategy = 'memory' | 'prisma';

export type BuildAppOptions = {
  topicSelectionCodexCli?: ReturnType<typeof createTopicSelectionCodexCliRunnerFromEnv>;
  topicSelectionV1aLlmGateway?: Pick<BackendLlmGateway, 'createStructuredOutput'>;
  topicSelectionV1cPromotionGateLlmGateway?: Pick<BackendLlmGateway, 'createStructuredOutput'>;
  topicSelectionControlPlaneRepository?: ReturnType<typeof createTopicSelectionControlPlaneRepository>;
  topicSelectionEvidenceMapRepository?: ReturnType<typeof createTopicSelectionEvidenceMapRepository>;
  topicSelectionV1cPromotionGateRepository?: ReturnType<typeof createTopicSelectionV1cPromotionGateRepository>;
  paperImplementationTraceIntegrityDebateLlmGateway?: Pick<BackendLlmGateway, 'createStructuredOutput'>;
  paperImplementationP1RuntimeReviewLlmGateway?: Pick<BackendLlmGateway, 'createStructuredOutput'>;
  paperImplementationResultAnalysisLlmGateway?: Pick<BackendLlmGateway, 'createStructuredOutput'>;
  paperImplementationRoutePlanningLlmGateway?: Pick<BackendLlmGateway, 'createStructuredOutput'>;
  paperImplementationValidationCyclePlanningLlmGateway?: Pick<BackendLlmGateway, 'createStructuredOutput'>;
  paperImplementationFeasibilityPlanningLlmGateway?: Pick<BackendLlmGateway, 'createStructuredOutput'>;
  paperImplementationCrossBoardSynthesisLlmGateway?: Pick<BackendLlmGateway, 'createStructuredOutput'>;
  paperImplementationEvidenceBoardCurationLlmGateway?: Pick<BackendLlmGateway, 'createStructuredOutput'>;
  paperImplementationMotiveDecompositionLlmGateway?: Pick<BackendLlmGateway, 'createStructuredOutput'>;
  paperImplementationCoreMotiveBootstrapLlmGateway?: Pick<BackendLlmGateway, 'createStructuredOutput'>;
  paperImplementationMotiveEvolutionLlmGateway?: Pick<BackendLlmGateway, 'createStructuredOutput'>;
  paperImplementationExperimentPlanningLlmGateway?: Pick<BackendLlmGateway, 'createStructuredOutput'>;
  paperImplementationSemanticEmbeddingGateway?: Pick<BackendLlmGateway, 'createEmbeddings'>;
  topicSelectionPromptPacketCacheStore?: TopicSelectionPromptPacketCacheStore;
  paperImplementationRepository?: PaperImplementationRepository;
  paperImplementationMotiveRepository?: PaperImplementationMotiveRepository;
  paperImplementationTraceRepository?: PaperImplementationTraceRepository;
  paperImplementationValidationRepository?: PaperImplementationValidationRepository;
  paperImplementationWorkOrderRepository?: PaperImplementationWorkOrderRepository;
  paperImplementationResultClaimDossierRepository?: PaperImplementationResultClaimDossierRepository;
  paperImplementationAiWorkflowHarnessRepository?: PaperImplementationAiWorkflowHarnessRepository;
  paperImplementationRuntimeRepository?: PaperImplementationRuntimeRepository;
  paperImplementationCoordinatorRepository?: PaperImplementationCoordinatorRepository;
  paperImplementationRuntimeTelemetryRepository?: PaperImplementationRuntimeTelemetryRepository;
  paperImplementationHumanConfirmationRepository?: PaperImplementationHumanConfirmationRepository;
  paperImplementationAuditCheckpointRepository?: PaperImplementationAuditCheckpointRepository;
  paperImplementationExperimentSpineV2Repository?: PaperImplementationExperimentSpineV2Repository;
  paperImplementationValidationCycleClosureV2Repository?: PaperImplementationValidationCycleClosureV2Repository;
  paperImplementationCycleReadinessV2Repository?: PaperImplementationCycleReadinessV2Repository;
  paperImplementationExperimentLineageV2Repository?: PaperImplementationExperimentLineageV2Repository;
  paperImplementationSemanticProjectionV2Repository?: PaperImplementationSemanticProjectionV2Repository;
  paperImplementationEvidenceV2Repository?: PaperImplementationEvidenceV2Repository;
  experimentFoundationV2AssetAuthoringEnabled?: () => boolean;
  experimentFoundationV2Repository?: ExperimentFoundationV2Repository;
  experimentFoundationPromotionV2Repository?: ExperimentFoundationPromotionV2Repository;
  experimentFoundationExplorationSpecV2Repository?: ExperimentFoundationExplorationSpecV2Repository;
  experimentFoundationExecutionAuthorizationV2Repository?: ExperimentFoundationExecutionAuthorizationV2Repository;
  experimentFoundationExperimentSpineV2Repository?: ExperimentFoundationExperimentSpineV2Repository;
  experimentFoundationExecutionV2Repository?: ExperimentFoundationExecutionV2Repository;
  experimentFoundationV2ExecutionBundleResolver?: ExperimentFoundationV2ExecutionBundleResolver;
  experimentFoundationScientificValidationV2Repository?: ExperimentFoundationScientificValidationV2Repository;
  paperImplementationExperimentV2ScopeReader?: PaperImplementationExperimentV2ScopeReader;
  paperImplementationExperimentV2AdmissionEnabled?: () => boolean;
  paperImplementationExperimentV2ExplorationAttachmentEnabled?: () => boolean;
  paperImplementationValidationCycleClosureV2Enabled?: () => boolean;
  paperImplementationExperimentV2CutoverCommitted?: () => boolean;
  paperImplementationSemanticRetrievalV2Enabled?: () => boolean;
  experimentFoundationV2WorkflowSimulationEnabled?: () => boolean;
  experimentFoundationV2RealProviderIntakeEnabled?: () => boolean;
  experimentFoundationV2RealProviderControlDrainEnabled?: () => boolean;
  experimentFoundationV2RealProviderProfileResolver?:
    ExperimentFoundationRealProviderIntakeV2ServiceOptions['profileResolver'];
  experimentFoundationV2HfJobsTransport?:
    HfJobsTransportV1;
  experimentFoundationV2HfJobsIdentityResolver?: () => Promise<{ name: string }>;
  experimentFoundationV2HfJobsPriceSource?: ExperimentFoundationRealProviderIntakeV2ServiceOptions['priceSource'];
  experimentFoundationV2LocalProcessEnabled?: () => boolean;
  experimentFoundationV2LocalProcessTransport?: LocalProcessTransportV1;
  experimentFoundationV2LocalProcessProfileResolver?: LocalProcessProfileResolverV1;
  experimentFoundationV2LocalProcessIdentityResolver?: () => Promise<{ name: string }>;
  experimentFoundationV2ScientificValidationEnabled?: () => boolean;
  experimentFoundationV2PromotionEnabled?: () => boolean;
  experimentFoundationV2ExplorationSpecEnabled?: () => boolean;
  experimentFoundationV2ExecutionAuthorizationEnabled?: () => boolean;
  paperImplementationExperimentContinuityEnabled?: () => boolean;
  backgroundWorkEnabled?: boolean;
  autoStartBackgroundWork?: boolean;
  loopbackSecurityGuardEnabled?: boolean;
  loopbackBoundPort?: number | null;
  devServerPort?: number;
  repoRoot?: string;
  runtimeDir?: string;
  workspaceStoreId?: string;
  applicationSettingsRepository?: ApplicationSettingsRepository;
  literatureRepository?: LiteratureRepository;
  paperWorkspaceRepository?: PaperWorkspaceRepository;
  paperWorkspaceOperatorAdapter?: OperatorProviderAdapter;
  paperWritingWorkspaceRepository?: PaperWritingWorkspaceRepository;
  paperWritingArtifactRoot?: string;
  paperWritingRunnerRegistry?: HeterogeneousRunnerRegistry;
  paperWritingGateRunner?: DeterministicGateRunner;
  onBeforeWorkspaceWritePublish?: (ctx: {
    commandId: string;
    targetPath: string;
    phase: 'before_lock' | 'before_rename' | 'after_rename' | 'after_link';
  }) => Promise<void>;
  literatureIdentifierFetchImpl?: typeof fetch;
  writerLeaseManager?: WriterLeaseManager;
  privilegedAuthManager?: DesktopPrivilegedAuthManager;
  evaluateContinuationEnvelope?: (input: {
    workspaceId: string;
    actionScope: string;
    sourceHash: string;
    proposedEffects?: TopicSelectionResearchContinuationEffectClass[];
    attempt: number;
  }) => Promise<ContinuationEnvelopeCheckResult>;
  paperImplementationBridgeService?: TopicSelectionPaperProjectBridgeHandoffProvider;
  paperImplementationPromotionInputReader?: PaperImplementationTopicScopeReader;
  paperImplementationDownstreamFeedbackService?: PaperImplementationDownstreamFeedbackService;
};

export type BackendAppControl = {
  startBackgroundWork: () => Promise<void>;
  stopBackgroundWork: () => Promise<void>;
  setBoundPort: (port: number) => void;
  paperWorkspaceService: PaperWorkspaceService;
  paperWorkspaceBroker: PaperWorkspaceBrokerService;
  writerLeaseManager: WriterLeaseManager;
  privilegedAuth: DesktopPrivilegedAuthManager;
  storeConfig: ReturnType<typeof resolveTitleCardManagementStoreConfig>;
};

const backendAppControls = new WeakMap<FastifyInstance, BackendAppControl>();

export function getBackendAppControl(app: FastifyInstance): BackendAppControl {
  const control = backendAppControls.get(app);
  if (!control) {
    throw new Error('BackendAppControl is not registered for this FastifyInstance.');
  }
  return control;
}

export function resolveTitleCardManagementStoreConfig(): {
  researchLifecycleStrategy: RepositoryStrategy;
  literatureStrategy: RepositoryStrategy;
  autoPullStrategy: RepositoryStrategy;
  titleCardStrategy: RepositoryStrategy;
  applicationSettingsStrategy: RepositoryStrategy;
  experimentFoundationStrategy: RepositoryStrategy;
  paperImplementationStrategy: RepositoryStrategy;
  paperWorkspaceStrategy: RepositoryStrategy;
} {
  const titleCardStrategy = resolveRepositoryStrategy(
    process.env.TITLE_CARD_REPOSITORY,
    process.env.RESEARCH_LIFECYCLE_REPOSITORY,
  );
  const researchLifecycleStrategy = resolveRepositoryStrategy(
    process.env.RESEARCH_LIFECYCLE_REPOSITORY,
    process.env.TITLE_CARD_REPOSITORY,
  );
  const literatureStrategy = resolveRepositoryStrategy(
    process.env.RESEARCH_LIFECYCLE_REPOSITORY,
    process.env.TITLE_CARD_REPOSITORY,
  );
  const autoPullStrategy = resolveRepositoryStrategy(
    process.env.AUTO_PULL_REPOSITORY,
    process.env.TITLE_CARD_REPOSITORY,
    process.env.RESEARCH_LIFECYCLE_REPOSITORY,
  );
  const applicationSettingsStrategy = resolveRepositoryStrategy(
    process.env.APPLICATION_SETTINGS_REPOSITORY,
    process.env.TITLE_CARD_REPOSITORY,
    process.env.RESEARCH_LIFECYCLE_REPOSITORY,
  );
  const experimentFoundationStrategy = resolveRepositoryStrategy(
    process.env.EXPERIMENT_FOUNDATION_REPOSITORY,
    process.env.RESEARCH_LIFECYCLE_REPOSITORY,
    process.env.TITLE_CARD_REPOSITORY,
  );
  const paperImplementationStrategy = resolveRepositoryStrategy(
    process.env.PAPER_IMPLEMENTATION_REPOSITORY,
    process.env.TITLE_CARD_REPOSITORY,
    process.env.RESEARCH_LIFECYCLE_REPOSITORY,
  );
  const paperWorkspaceStrategy = resolveRepositoryStrategy(
    process.env.PAPER_WORKSPACE_REPOSITORY,
    process.env.TITLE_CARD_REPOSITORY,
    process.env.RESEARCH_LIFECYCLE_REPOSITORY,
  );

  return {
    researchLifecycleStrategy,
    literatureStrategy,
    autoPullStrategy,
    titleCardStrategy,
    applicationSettingsStrategy,
    experimentFoundationStrategy,
    paperImplementationStrategy,
    paperWorkspaceStrategy,
  };
}

export function buildApp(options: BuildAppOptions = {}): FastifyInstance {
  const backgroundWorkEnabled = options.backgroundWorkEnabled ?? true;
  const autoStartBackgroundWork = options.autoStartBackgroundWork ?? true;
  const experimentContinuityEnabled = options.paperImplementationExperimentContinuityEnabled?.()
    ?? parseExperimentV2BooleanEnvironmentVariable('PAPER_IMPLEMENTATION_EXPERIMENT_CONTINUITY_ENABLED');
  const experimentV2AdmissionEnabled =
    options.paperImplementationExperimentV2AdmissionEnabled?.()
    ?? isPaperImplementationExperimentV2AdmissionEnabled();
  const experimentV2ExplorationAttachmentEnabled =
    options.paperImplementationExperimentV2ExplorationAttachmentEnabled?.()
    ?? isPaperImplementationExperimentV2ExplorationAttachmentEnabled();
  const experimentV2CutoverCommitted =
    options.paperImplementationExperimentV2CutoverCommitted?.()
    ?? isPaperImplementationExperimentV2CutoverCommitted();
  const experimentV2WorkflowSimulationEnabled =
    options.experimentFoundationV2WorkflowSimulationEnabled?.()
    ?? isExperimentFoundationV2WorkflowSimulationEnabled();
  const experimentV2RealProviderIntakeEnabled =
    options.experimentFoundationV2RealProviderIntakeEnabled?.()
    ?? isExperimentFoundationV2RealProviderIntakeEnabled();
  const experimentV2RealProviderControlDrainEnabled =
    options.experimentFoundationV2RealProviderControlDrainEnabled?.()
    ?? isExperimentFoundationV2RealProviderControlDrainEnabled();
  const experimentV2LocalProcessEnabled =
    options.experimentFoundationV2LocalProcessEnabled?.()
    ?? isExperimentFoundationV2LocalProcessEnabled();
  const experimentV2ScientificValidationEnabled =
    options.experimentFoundationV2ScientificValidationEnabled?.()
    ?? isExperimentFoundationV2ScientificValidationEnabled();
  const experimentV2PromotionEnabled =
    options.experimentFoundationV2PromotionEnabled?.()
    ?? isExperimentFoundationV2PromotionEnabled();
  const experimentV2ExplorationSpecEnabled =
    options.experimentFoundationV2ExplorationSpecEnabled?.()
    ?? isExperimentFoundationV2ExplorationSpecEnabled();
  const experimentV2AssetAuthoringEnabled = options.experimentFoundationV2AssetAuthoringEnabled?.()
    ?? parseExperimentV2BooleanEnvironmentVariable('EXPERIMENT_FOUNDATION_V2_ASSET_AUTHORING_ENABLED');
  const experimentV2ExecutionAuthorizationEnabled =
    options.experimentFoundationV2ExecutionAuthorizationEnabled?.()
    ?? isExperimentFoundationV2ExecutionAuthorizationEnabled();
  const validationCycleClosureV2Enabled =
    options.paperImplementationValidationCycleClosureV2Enabled?.()
    ?? isPaperImplementationExperimentV2CycleClosureEnabled();
  const semanticRetrievalV2Enabled =
    options.paperImplementationSemanticRetrievalV2Enabled?.()
    ?? isPaperImplementationSemanticRetrievalV2Enabled();
  assertPaperImplementationExperimentV2CutoverConfig({
    admissionEnabled: experimentV2AdmissionEnabled,
    explorationAttachmentEnabled: experimentV2ExplorationAttachmentEnabled,
    cutoverCommitted: experimentV2CutoverCommitted,
    workflowSimulationEnabled: experimentV2WorkflowSimulationEnabled,
    realProviderIntakeEnabled: experimentV2RealProviderIntakeEnabled,
    realProviderControlDrainEnabled: experimentV2RealProviderControlDrainEnabled,
    scientificValidationEnabled: experimentV2ScientificValidationEnabled,
    promotionEnabled: experimentV2PromotionEnabled,
    explorationSpecEnabled: experimentV2ExplorationSpecEnabled,
    executionAuthorizationEnabled: experimentV2ExecutionAuthorizationEnabled,
    assetAuthoringEnabled: experimentV2AssetAuthoringEnabled,
    cycleClosureEnabled: validationCycleClosureV2Enabled,
    semanticRetrievalEnabled: semanticRetrievalV2Enabled,
  });

  const app = Fastify({
    logger: false,
  });

  const storeConfig = resolveTitleCardManagementStoreConfig();
  assertTitleCardManagementStoreCompatibility(storeConfig);

  const writerLeaseManager: WriterLeaseManager =
    options.writerLeaseManager
    ?? (storeConfig.paperWorkspaceStrategy === 'prisma' && process.env.DATABASE_URL
      ? new PostgresWriterLeaseManager({
          connectionString: process.env.DATABASE_URL,
          prisma: getPrismaClient(),
        })
      : new InMemoryWriterLeaseManager());

  const paperWorkspaceRepository: PaperWorkspaceRepository =
    options.paperWorkspaceRepository
    ?? (storeConfig.paperWorkspaceStrategy === 'prisma'
      ? new PrismaPaperWorkspaceRepository(getPrismaClient(), writerLeaseManager)
      : new InMemoryPaperWorkspaceRepository());

  const repository = createRepository(storeConfig.researchLifecycleStrategy);
  const literatureRepository =
    options.literatureRepository ?? createLiteratureRepository(storeConfig.literatureStrategy);
  const autoPullRepository = createAutoPullRepository(storeConfig.autoPullStrategy);
  const applicationSettingsRepository =
    options.applicationSettingsRepository
    ?? createApplicationSettingsRepository(storeConfig.applicationSettingsStrategy);
  const titleCardManagementRepository = createTitleCardManagementRepository(storeConfig.titleCardStrategy);
  const experimentFoundationRepository = createExperimentFoundationRepository(
    storeConfig.experimentFoundationStrategy,
  );
  const experimentFoundationExecutionRepository = createExperimentFoundationExecutionRepository(
    storeConfig.experimentFoundationStrategy,
  );
  const experimentFoundationV2Repository = options.experimentFoundationV2Repository
    ?? createExperimentFoundationV2Repository(storeConfig.experimentFoundationStrategy);
  const experimentFoundationPromotionV2Repository =
    options.experimentFoundationPromotionV2Repository
    ?? createExperimentFoundationPromotionV2Repository(
      storeConfig.experimentFoundationStrategy,
    );
  const experimentFoundationExplorationSpecV2Repository =
    options.experimentFoundationExplorationSpecV2Repository
    ?? createExperimentFoundationExplorationSpecV2Repository(
      storeConfig.experimentFoundationStrategy,
    );
  const experimentFoundationExecutionAuthorizationV2Repository =
    options.experimentFoundationExecutionAuthorizationV2Repository
    ?? createExperimentFoundationExecutionAuthorizationV2Repository(
      storeConfig.experimentFoundationStrategy,
    );
  const experimentFoundationExperimentSpineV2Repository =
    options.experimentFoundationExperimentSpineV2Repository
    ?? createExperimentFoundationExperimentSpineV2Repository(
      storeConfig.experimentFoundationStrategy,
    );
  const experimentFoundationExecutionV2Repository: ExperimentFoundationExecutionV2Repository =
    options.experimentFoundationExecutionV2Repository
    ?? createExperimentFoundationExecutionV2Repository(
      storeConfig.experimentFoundationStrategy,
      experimentFoundationExecutionAuthorizationV2Repository,
      {
        isBranchRetired: async (branchId) => Boolean(
          (await paperImplementationExperimentSpineV2Repository.findBranchById(branchId))?.retired_at,
        ),
        isBranchRetiredSync: (branchId) => (
          paperImplementationExperimentSpineV2Repository instanceof InMemoryPaperImplementationExperimentSpineV2Repository
            ? paperImplementationExperimentSpineV2Repository.isBranchRetiredSync(branchId)
            : false
        ),
        isCycleSuperseded: async (implementationProjectId, validationCycleId) => (
          (await paperImplementationValidationRepository.findValidationCycleById(
            implementationProjectId,
            validationCycleId,
          ))?.lifecycle_status === 'superseded'
        ),
        isCycleSupersededSync: (implementationProjectId, validationCycleId) => (
          paperImplementationValidationRepository instanceof InMemoryPaperImplementationValidationRepository
            ? paperImplementationValidationRepository.isValidationCycleSupersededSync(
              implementationProjectId,
              validationCycleId,
            )
            : false
        ),
        checkCp1AuditFence: async (input) => {
          const bundle = await paperImplementationExperimentSpineV2Repository.findRevisionBundle(
            input.branch_id,
            input.work_order_revision_id,
          );
          const snapshot = bundle?.revision.work_order_revision;
          const binding = snapshot?.work_order_schema_version === 'v2' ? snapshot.preparation_binding : undefined;
          const derivedPrepId = binding?.preparation_id?.trim() || null;
          const hintedPrepId = input.preparation_id?.trim() || null;
          if (hintedPrepId && hintedPrepId !== derivedPrepId) {
            return {
              allowed: false as const,
              reason_code: 'EXECUTION_SCOPE_DRIFT' as const,
              message: `Supplied CP-1 preparation_id ${hintedPrepId} does not match the committed revision preparation ${derivedPrepId ?? 'none'}.`,
            };
          }
          const latest = derivedPrepId
            ? await paperImplementationAuditCheckpointRepository.findLatestCp1AuditForPreparation(
              input.implementation_project_id,
              derivedPrepId,
            )
            : null;
          const evaluated = evaluateCp1AuditGate(latest, {
            preparationId: derivedPrepId,
            requireCp1DataVocabAudit: input.require_cp1_data_vocab_audit,
          });
          return evaluated.allowed
            ? { allowed: true as const }
            : { allowed: false as const, reason_code: evaluated.reason_code, message: evaluated.message };
        },
        checkCp1AuditFenceSync: (input) => {
          const derivedPrepId =
            paperImplementationExperimentSpineV2Repository instanceof InMemoryPaperImplementationExperimentSpineV2Repository
              ? paperImplementationExperimentSpineV2Repository.findPreparationIdForRevisionSync(
                input.branch_id,
                input.work_order_revision_id,
              )
              : null;
          const hintedPrepId = input.preparation_id?.trim() || null;
          if (hintedPrepId && hintedPrepId !== derivedPrepId) {
            return {
              allowed: false as const,
              reason_code: 'EXECUTION_SCOPE_DRIFT' as const,
              message: `Supplied CP-1 preparation_id ${hintedPrepId} does not match the committed revision preparation ${derivedPrepId ?? 'none'}.`,
            };
          }
          const latest = derivedPrepId
            && paperImplementationAuditCheckpointRepository instanceof InMemoryPaperImplementationAuditCheckpointRepository
            ? paperImplementationAuditCheckpointRepository.findLatestCp1AuditForPreparationSync(
              input.implementation_project_id,
              derivedPrepId,
            )
            : null;
          const evaluated = evaluateCp1AuditGate(latest, {
            preparationId: derivedPrepId,
            requireCp1DataVocabAudit: input.require_cp1_data_vocab_audit,
          });
          return evaluated.allowed
            ? { allowed: true as const }
            : { allowed: false as const, reason_code: evaluated.reason_code, message: evaluated.message };
        },
      },
    );
  const topicSelectionControlPlaneRepository = options.topicSelectionControlPlaneRepository
    ?? createTopicSelectionControlPlaneRepository(storeConfig.titleCardStrategy);
  const topicSelectionResearchCheckpointRepository = createTopicSelectionResearchCheckpointRepository(
    storeConfig.titleCardStrategy,
  );
  const topicSelectionResearchArenaRepository = createTopicSelectionResearchArenaRepository(
    storeConfig.titleCardStrategy,
  );
  const topicSelectionResourceSamplingRepository = createTopicSelectionResourceSamplingRepository(storeConfig.titleCardStrategy);
  const topicSelectionSearchResourceRepository = createTopicSelectionSearchResourceRepository(storeConfig.titleCardStrategy);
  const topicSelectionEvidenceMapRepository = options.topicSelectionEvidenceMapRepository
    ?? createTopicSelectionEvidenceMapRepository(storeConfig.titleCardStrategy);
  const topicSelectionNeedValidationRepository = createTopicSelectionNeedValidationRepository(storeConfig.titleCardStrategy);
  const topicSelectionRecheckRiskMemoryRepository = createTopicSelectionRecheckRiskMemoryRepository(storeConfig.titleCardStrategy);
  const topicSelectionOfflineEvaluationReplayRepository = createTopicSelectionOfflineEvaluationReplayRepository(
    storeConfig.titleCardStrategy,
  );
  const topicSelectionPromptPacketCacheStore = options.topicSelectionPromptPacketCacheStore
    ?? createTopicSelectionPromptPacketCacheStore(storeConfig.titleCardStrategy);
  const topicSelectionV1bIntakeRepository = createTopicSelectionV1bIntakeRepository(storeConfig.titleCardStrategy);
  const topicSelectionV1bResearchSliceRepository = createTopicSelectionV1bResearchSliceRepository(storeConfig.titleCardStrategy);
  const topicSelectionV1bTopicQuestionRepository = createTopicSelectionV1bTopicQuestionRepository(storeConfig.titleCardStrategy);
  const topicSelectionV1bValueAssessmentRepository = createTopicSelectionV1bValueAssessmentRepository(storeConfig.titleCardStrategy);
  const topicSelectionV1bTopicPackageRepository = createTopicSelectionV1bTopicPackageRepository(
    storeConfig.titleCardStrategy,
    topicSelectionV1bValueAssessmentRepository,
  );
  const topicSelectionV1cPromotionInputRepository = createTopicSelectionV1cPromotionInputRepository(
    storeConfig.titleCardStrategy,
  );
  const topicSelectionV1cPromotionGateRepository = options.topicSelectionV1cPromotionGateRepository
    ?? createTopicSelectionV1cPromotionGateRepository(
      storeConfig.titleCardStrategy,
    );
  const topicSelectionV1cHumanPromotionDecisionRepository = createTopicSelectionV1cHumanPromotionDecisionRepository(
    storeConfig.titleCardStrategy,
  );
  const topicSelectionV1cPaperProjectBridgeRepository = createTopicSelectionV1cPaperProjectBridgeRepository(
    storeConfig.titleCardStrategy,
  );
  const topicSelectionV1cDownstreamFeedbackRecheckRepository = createTopicSelectionV1cDownstreamFeedbackRecheckRepository(
    storeConfig.titleCardStrategy,
  );
  const paperImplementationRepository = options.paperImplementationRepository
    ?? createPaperImplementationRepository(storeConfig.paperImplementationStrategy);
  const paperImplementationMotiveRepository = options.paperImplementationMotiveRepository
    ?? createPaperImplementationMotiveRepository(storeConfig.paperImplementationStrategy);
  const paperImplementationTraceRepository = options.paperImplementationTraceRepository
    ?? createPaperImplementationTraceRepository(storeConfig.paperImplementationStrategy);
  const paperImplementationValidationRepository: PaperImplementationValidationRepository =
    options.paperImplementationValidationRepository
    ?? createPaperImplementationValidationRepository(
      storeConfig.paperImplementationStrategy,
      {
        hasActiveRealAttemptsForCycleSync: (implementationProjectId, validationCycleId): boolean => (
          experimentFoundationExecutionV2Repository instanceof InMemoryExperimentFoundationExecutionV2Repository
            ? experimentFoundationExecutionV2Repository.hasActiveRealAttemptsForCycleSync(
              implementationProjectId,
              validationCycleId,
            )
            : false
        ),
      },
    );
  const paperImplementationExperimentSpineV2Repository: PaperImplementationExperimentSpineV2Repository =
    options.paperImplementationExperimentSpineV2Repository
    ?? createPaperImplementationExperimentSpineV2Repository(
      storeConfig.paperImplementationStrategy,
      {
        isCycleClosed: async (validationCycleId) => Boolean(
          await paperImplementationValidationCycleClosureV2Repository.withTransaction((transaction) => (
            transaction.findStoredClosureByCycle(validationCycleId)
          )),
        ),
        hasActiveRealAttemptsForBranch: (branchId): boolean => (
          experimentFoundationExecutionV2Repository instanceof InMemoryExperimentFoundationExecutionV2Repository
            ? experimentFoundationExecutionV2Repository.hasActiveRealAttemptsForBranchSync(branchId)
            : false
        ),
        hasActiveRealAttemptsForBranchSync: (branchId): boolean => (
          experimentFoundationExecutionV2Repository instanceof InMemoryExperimentFoundationExecutionV2Repository
            ? experimentFoundationExecutionV2Repository.hasActiveRealAttemptsForBranchSync(branchId)
            : false
        ),
      },
    );
  const paperImplementationCycleReadinessV2Repository =
    options.paperImplementationCycleReadinessV2Repository
    ?? createPaperImplementationCycleReadinessV2Repository(
      storeConfig.paperImplementationStrategy,
    );
  const paperImplementationExperimentLineageV2Repository =
    options.paperImplementationExperimentLineageV2Repository
    ?? createPaperImplementationExperimentLineageV2Repository(
      storeConfig.paperImplementationStrategy,
      storeConfig.experimentFoundationStrategy,
    );
  const paperImplementationSemanticProjectionV2Repository =
    options.paperImplementationSemanticProjectionV2Repository
    ?? createPaperImplementationSemanticProjectionV2Repository(
      storeConfig.paperImplementationStrategy,
    );
  const paperImplementationValidationCycleClosureV2Repository =
    options.paperImplementationValidationCycleClosureV2Repository
    ?? createPaperImplementationValidationCycleClosureV2Repository(
      storeConfig.paperImplementationStrategy,
      paperImplementationCycleReadinessV2Repository,
    );
  const paperImplementationEvidenceV2Repository =
    options.paperImplementationEvidenceV2Repository
    ?? createPaperImplementationEvidenceV2Repository(storeConfig.paperImplementationStrategy);
  const experimentFoundationScientificValidationV2Repository =
    options.experimentFoundationScientificValidationV2Repository
    ?? createExperimentFoundationScientificValidationV2Repository(
      storeConfig.experimentFoundationStrategy,
    );
  const hasDefaultDurableExperimentV2Composition =
    storeConfig.paperImplementationStrategy === 'prisma'
    && storeConfig.experimentFoundationStrategy === 'prisma'
    && options.paperImplementationExperimentSpineV2Repository === undefined
    && options.experimentFoundationV2Repository === undefined
    && options.experimentFoundationPromotionV2Repository === undefined
    && options.experimentFoundationExplorationSpecV2Repository === undefined
    && options.experimentFoundationExecutionAuthorizationV2Repository === undefined
    && options.experimentFoundationExperimentSpineV2Repository === undefined
    && options.experimentFoundationExecutionV2Repository === undefined
    && options.paperImplementationCycleReadinessV2Repository === undefined
    && options.paperImplementationEvidenceV2Repository === undefined
    && options.experimentFoundationScientificValidationV2Repository === undefined;
  if (experimentContinuityEnabled && (!hasDefaultDurableExperimentV2Composition || !experimentV2AdmissionEnabled || !experimentV2AssetAuthoringEnabled)) {
    throw new Error('Experiment continuity requires durable PI/EF repositories and v2 admission/asset authoring capabilities.');
  }
  const paperImplementationWorkOrderRepository = options.paperImplementationWorkOrderRepository
    ?? createPaperImplementationWorkOrderRepository(storeConfig.paperImplementationStrategy);
  const closedCycleSnapshotReader = {
    findStoredClosureByCycle: (validationCycleId: string) => (
      paperImplementationValidationCycleClosureV2Repository.withTransaction((transaction) => (
        transaction.findStoredClosureByCycle(validationCycleId)
      ))
    ),
  };
  const paperImplementationResultClaimDossierRepository = options.paperImplementationResultClaimDossierRepository
    ?? createPaperImplementationResultClaimDossierRepository(
      storeConfig.paperImplementationStrategy,
      closedCycleSnapshotReader,
    );
  const paperImplementationAiWorkflowHarnessRepository = options.paperImplementationAiWorkflowHarnessRepository
    ?? createPaperImplementationAiWorkflowHarnessRepository(storeConfig.paperImplementationStrategy);
  const paperImplementationRuntimeRepository = options.paperImplementationRuntimeRepository
    ?? createPaperImplementationRuntimeRepository(storeConfig.paperImplementationStrategy);
  const paperImplementationHumanConfirmationRepository: PaperImplementationHumanConfirmationRepository =
    options.paperImplementationHumanConfirmationRepository
    ?? createPaperImplementationHumanConfirmationRepository(storeConfig.paperImplementationStrategy);
  const paperImplementationAuditCheckpointRepository: PaperImplementationAuditCheckpointRepository =
    options.paperImplementationAuditCheckpointRepository
    ?? createPaperImplementationAuditCheckpointRepository(
      storeConfig.paperImplementationStrategy,
      paperImplementationHumanConfirmationRepository,
    );
  const paperImplementationCoordinatorRepository = options.paperImplementationCoordinatorRepository
    ?? createPaperImplementationCoordinatorRepository(storeConfig.paperImplementationStrategy);
  const paperImplementationRuntimeTelemetryRepository = options.paperImplementationRuntimeTelemetryRepository
    ?? createPaperImplementationRuntimeTelemetryRepository(storeConfig.paperImplementationStrategy);
  // S4-A: single write-side collector + read-model service. Injected as the
  // narrow `telemetryCollector` handle into every runtime slot service and as
  // the query service into the controller.
  const paperImplementationRuntimeTelemetryService = new PaperImplementationRuntimeTelemetryService({
    repository: paperImplementationRuntimeTelemetryRepository,
  });
  const auditStore = new FileGovernanceDeliveryAuditStore({
    filePath: process.env.GOVERNANCE_DELIVERY_AUDIT_LOG_PATH,
  });
  const deliveryAdapter = createDeliveryAdapter();
  const researchLifecycleService = new ResearchLifecycleService(repository, {
    deliveryAdapter,
    deliveryAuditStore: auditStore,
  });
  const researchLifecycleController = new ResearchLifecycleController(researchLifecycleService);
  const paperProjectGateway: PaperProjectGateway = {
    createPaperProject: (input) => researchLifecycleService.createPaperProject(input),
    deletePaperProject: (paperId) => researchLifecycleService.deletePaperProject(paperId),
  };
  const titleCardManagementService = new TitleCardManagementService(titleCardManagementRepository, paperProjectGateway, {
    findLiteratureById: (literatureId) => literatureRepository.findLiteratureById(literatureId),
    listLiteratures: () => literatureRepository.listLiteratures(),
    listSourcesByLiteratureId: (literatureId) => literatureRepository.listSourcesByLiteratureId(literatureId),
    listPipelineStatesByLiteratureIds: (literatureIds) => literatureRepository.listPipelineStatesByLiteratureIds(literatureIds),
  }, {
    getResearchRejection: (titleCardId) => topicSelectionResearchCheckpointService.getResearchRejection(titleCardId),
  });
  const titleCardManagementController = new TitleCardManagementController(titleCardManagementService);
  const experimentFoundationService = new ExperimentFoundationService(experimentFoundationRepository);
  const experimentFoundationController = new ExperimentFoundationController(experimentFoundationService);
  const experimentFoundationExecutionService = new ExperimentFoundationExecutionService(
    experimentFoundationExecutionRepository,
    experimentFoundationService,
  );
  const experimentFoundationExecutionController = new ExperimentFoundationExecutionController(
    experimentFoundationExecutionService,
  );
  const experimentFoundationV2Service = new ExperimentFoundationV2Service(
    experimentFoundationV2Repository,
  );
  const experimentFoundationPromotionV2Service = new ExperimentFoundationPromotionV2Service(
    experimentFoundationPromotionV2Repository,
    {
      enabled: () => (
        hasDefaultDurableExperimentV2Composition
        && experimentV2PromotionEnabled
      ),
    },
  );
  const experimentFoundationPromotionV2Controller =
    new ExperimentFoundationPromotionV2Controller(
      experimentFoundationPromotionV2Service,
    );
  const experimentFoundationExplorationSpecV2Service =
    new ExperimentFoundationExplorationSpecV2Service(
      experimentFoundationExplorationSpecV2Repository,
      {
        enabled: () => (
          hasDefaultDurableExperimentV2Composition
          && experimentV2ExplorationSpecEnabled
        ),
      },
    );
  const experimentFoundationExplorationSpecV2Controller =
    new ExperimentFoundationExplorationSpecV2Controller(
      experimentFoundationExplorationSpecV2Service,
    );
  const experimentFoundationExecutionAuthorizationV2Service =
    new ExperimentFoundationExecutionAuthorizationV2Service(
      experimentFoundationExecutionAuthorizationV2Repository,
      {
        identityResolver: options.experimentFoundationV2HfJobsIdentityResolver ?? createHfJobsIdentityResolverV1(),
        localIdentityResolver:
          options.experimentFoundationV2LocalProcessIdentityResolver ?? createLocalProcessIdentityResolverV1(),
        enabled: () => (
          hasDefaultDurableExperimentV2Composition
          && experimentV2ExecutionAuthorizationEnabled
        ),
      },
    );
  const experimentFoundationExecutionAuthorizationV2Controller =
    new ExperimentFoundationExecutionAuthorizationV2Controller(
      experimentFoundationExecutionAuthorizationV2Service,
    );
  const experimentFoundationV2ReadinessResolver: ExperimentFoundationV2ReadinessResolver = {
    async resolvePassedExactReadiness(input) {
      const result = await experimentFoundationV2Service.revalidateReadiness({
        target: input.target,
        readiness_attestation_id: input.readiness_attestation_id,
        expected_dependencies: input.ordered_dependencies,
      });
      if (
        result.attestation.status !== 'passed'
        || result.attestation.attestation_hash !== input.readiness_attestation_hash
      ) {
        return null;
      }
      return {
        attestation: result.attestation,
        ordered_dependencies: result.dependencies.map((row) => row.dependency),
      };
    },
  };
  const experimentFoundationAssetAuthoringV2BundleService = new ExperimentFoundationExecutionBundleV2Service({
    repository: storeConfig.experimentFoundationStrategy === 'prisma'
      ? new PrismaExperimentFoundationExecutionBundleV2Repository(getPrismaClient())
      : new InMemoryExperimentFoundationExecutionBundleV2Repository(),
  });
  const experimentFoundationAssetAuthoringV2Controller = new ExperimentFoundationAssetAuthoringV2Controller(
    experimentFoundationV2Service, experimentFoundationAssetAuthoringV2BundleService,
  );
  const experimentFoundationV2ExecutionBundleResolver =
    options.experimentFoundationV2ExecutionBundleResolver
    ?? (storeConfig.experimentFoundationStrategy === 'prisma'
      ? experimentFoundationAssetAuthoringV2BundleService
      : undefined);
  const localProcess = composeLocalProcessRealProviderV1({
    enabled:
      experimentV2LocalProcessEnabled
      && (experimentV2RealProviderIntakeEnabled || experimentV2RealProviderControlDrainEnabled),
    workspaceRoot: options.repoRoot,
    transport: options.experimentFoundationV2LocalProcessTransport,
    profileResolver: options.experimentFoundationV2LocalProcessProfileResolver,
  });
  const shouldComposeHfJobs =
    !localProcess
    || Boolean(options.experimentFoundationV2HfJobsTransport)
    || Boolean(options.experimentFoundationV2RealProviderProfileResolver)
    || Boolean(process.env.EXPERIMENT_FOUNDATION_V2_HF_JOBS_OUTPUT_REPO?.trim());
  const hfJobs = shouldComposeHfJobs
    ? composeHfJobsRealProviderV1({
      intakeEnabled: experimentV2RealProviderIntakeEnabled,
      drainEnabled: experimentV2RealProviderControlDrainEnabled,
      transport: options.experimentFoundationV2HfJobsTransport,
      profileResolver: options.experimentFoundationV2RealProviderProfileResolver,
      priceSource: options.experimentFoundationV2HfJobsPriceSource,
    })
    : {};
  if ((experimentV2RealProviderIntakeEnabled || experimentV2RealProviderControlDrainEnabled)
    && (!experimentFoundationV2ExecutionBundleResolver || (!hfJobs.profileResolver && !localProcess?.profileResolver))) {
    throw new Error('Real-provider intake/drain requires exact ExecutionBundle and provider profile resolvers.');
  }
  if (experimentV2RealProviderControlDrainEnabled && !hfJobs.transport && !localProcess?.transport) {
    throw new Error('Real-provider drain requires an HF Jobs or local-process transport.');
  }
  const experimentFoundationExecutionV2Service =
    new ExperimentFoundationExecutionV2Service({
      repository: experimentFoundationExecutionV2Repository,
      readinessRevalidator: experimentFoundationV2Service,
      intakeEnabled: () => (
        hasDefaultDurableExperimentV2Composition
        && experimentV2WorkflowSimulationEnabled
      ),
      cycleClosureLookup: paperImplementationValidationCycleClosureV2Repository,
    });
  const experimentFoundationExecutionV2Controller =
    new ExperimentFoundationExecutionV2Controller(
      experimentFoundationExecutionV2Service,
    );
  const unavailableRealProviderDependency = async (): Promise<never> => {
    throw new Error('M7 real-provider dependency is not configured.');
  };
  // The local N7 access journal cannot attest to reads from a hosted repository.
  const hasHostedConfirmatoryPlan = async (projectId: string, cycleId: string) => Boolean(
    await getPrismaClient().paperImplementationExperimentPlanLight.findFirst({
      where: { implementationProjectId: projectId, validationCycleId: cycleId,
        OR: [{ confirmatoryMarker: true }, { runMode: 'confirmatory' }] },
      select: { id: true },
    }),
  );
  const resolvePreparationSource = async (
    input: Parameters<NonNullable<ConstructorParameters<typeof ExperimentFoundationRealProviderIntakeV2Service>[0]['canStartSource']>>[0],
    sourceOptions?: { allowPendingN7Action?: boolean },
  ) => {
    const bundle = await paperImplementationExperimentSpineV2Repository.findRevisionBundle(input.branch_id, input.work_order_revision_id);
    const snapshot = bundle?.revision.work_order_revision;
    const binding = snapshot?.work_order_schema_version === 'v2' ? snapshot.preparation_binding : undefined;
    const preparation = experimentPreparationService;
    if (!experimentContinuityEnabled || !preparation) return false;
    let isLocalProcessTemplate = false;
    if (binding?.preparation_id) {
      const receipt = await preparation.get(input.implementation_project_id, input.validation_cycle_id, binding.preparation_id).catch(() => null);
      isLocalProcessTemplate =
        receipt?.preview.intent.template_id === 'paper1-clef-tar-order-preservation@v1'
        || receipt?.preview.intent.template_id === 'paper1-clef-tar-order-preservation@v2'
        || receipt?.preview.intent.template_id === 'wing2-pmc-gate1ab@v1'
        || receipt?.preview.intent.template_id === 'paper2-musique-cycle1-audit@v1';
    }
    if (!isLocalProcessTemplate && await hasHostedConfirmatoryPlan(input.implementation_project_id, input.validation_cycle_id)) return false;
    return verifyHostedPreparationSource(
      { branchId: input.branch_id, revisionId: input.work_order_revision_id, binding },
      (id) => preparation.get(input.implementation_project_id, input.validation_cycle_id, id),
      async (receipt) => {
        await preparation.assertExecutionSource(receipt, {
          requireN7Source: true,
          allowPendingN7Action: sourceOptions?.allowPendingN7Action,
        });
        return experimentPreparationRepository?.readAcceptedN7Source(receipt, {
          allowPendingN7Action: sourceOptions?.allowPendingN7Action,
        });
      },
      async (branchKey) => {
        const branch = await paperImplementationExperimentSpineV2Repository
          .findBranch(input.implementation_project_id, input.validation_cycle_id, branchKey);
        return branch && !branch.retired_at ? branch.current_admitted_revision_id : null;
      },
    );
  };
  const canStartPreparationSource: NonNullable<ConstructorParameters<typeof ExperimentFoundationRealProviderIntakeV2Service>[0]['canStartSource']> =
    (input) => resolvePreparationSource(input);
  const inspectPreparationSource: NonNullable<ConstructorParameters<typeof ExperimentFoundationRealProviderIntakeV2Service>[0]['inspectStartSource']> =
    (input) => resolvePreparationSource(input, { allowPendingN7Action: true });
  const experimentFoundationRealProviderIntakeV2Service =
    new ExperimentFoundationRealProviderIntakeV2Service({
      repository: experimentFoundationExecutionV2Repository,
      isBranchRetired: async (branchId) => Boolean(
        (await paperImplementationExperimentSpineV2Repository.findBranchById(branchId))?.retired_at,
      ),
      checkCp1Audit: async (input) => {
        const bundle = await paperImplementationExperimentSpineV2Repository.findRevisionBundle(
          input.branch_id,
          input.work_order_revision_id,
        );
        const snapshot = bundle?.revision.work_order_revision;
        const binding = snapshot?.work_order_schema_version === 'v2' ? snapshot.preparation_binding : undefined;
        const preparationId = binding?.preparation_id?.trim() || null;
        const latest = preparationId
          ? await paperImplementationAuditCheckpointRepository.findLatestCp1AuditForPreparation(
            input.implementation_project_id,
            preparationId,
          )
          : null;
        const evaluated = evaluateCp1AuditGate(latest, {
          preparationId,
          requireCp1DataVocabAudit: Boolean(input.require_cp1_data_vocab_audit),
        });
        return evaluated.allowed
          ? { allowed: true as const, preparation_id: preparationId }
          : {
            allowed: false as const,
            preparation_id: preparationId,
            reason_code: evaluated.reason_code,
            message: evaluated.message,
          };
      },
      canStartSource: canStartPreparationSource,
      inspectStartSource: inspectPreparationSource,
      n7QueueReview: { confirmations: paperImplementationHumanConfirmationRepository,
        readManagedReceipt: async (ref) => {
          const journal = process.env.N7_MANAGED_ACCESS_JOURNAL;
          if (!journal) throw new AppError(422, 'GATE_CONSTRAINT_FAILED', 'Managed N7 evidence owner is unavailable.',
            { reason_code: 'N7_DEFERRED_EVIDENCE_UNVERIFIED' });
          return readN7ManagedReceiptByReference(journal, ref);
        } },
      cycleClosureLookup: paperImplementationValidationCycleClosureV2Repository,
      executionBundleResolver: experimentFoundationV2ExecutionBundleResolver ?? {
        resolveActiveReadyExact: unavailableRealProviderDependency,
      },
      authorizationRepository: experimentFoundationExecutionAuthorizationV2Repository,
      priceSource: hfJobs.priceSource ?? unavailableRealProviderDependency,
      profileResolver: hfJobs.profileResolver ?? unavailableRealProviderDependency,
      ...(localProcess ? {
        localProcess: {
          enabled: () => experimentV2LocalProcessEnabled,
          profileResolver: localProcess.profileResolver,
          priceSource: localProcess.priceSource,
          payloadService: localProcess.payloadService,
        },
      } : {}),
      intakeEnabled: () => (
        hasDefaultDurableExperimentV2Composition
        && experimentV2RealProviderIntakeEnabled
      ),
      // Cancel is useful only where the drain worker can stop the job.
      controlEnabled: () => (
        hasDefaultDurableExperimentV2Composition
        && experimentV2RealProviderControlDrainEnabled
      ),
    });
  const experimentFoundationRealProviderV2Controller =
    new ExperimentFoundationRealProviderV2Controller(
      experimentFoundationRealProviderIntakeV2Service,
    );
  const experimentFoundationProviderCommandV2Worker = new ExperimentFoundationProviderCommandV2Worker({
    repository: experimentFoundationExecutionV2Repository,
    transport: new DeterministicFakeAliyunPaiDlcTransport(),
  });
  const experimentFoundationProviderCommandV2Scheduler =
    hasDefaultDurableExperimentV2Composition
      ? new ExperimentFoundationProviderCommandV2Scheduler(
        { async drainUntilIdle(options) {
          try { await experimentPreparationService?.drainPending(); }
          catch (error) { app.log.error({ err: error }, 'experiment preparation local recovery failed'); }
          try { await experimentScientificFinalizationService?.drain(); }
          catch (error) { app.log.error({ err: error }, 'experiment scientific finalization failed'); }
          return experimentFoundationProviderCommandV2Worker.drainUntilIdle(options);
        } },
        {
          onError: (error) => app.log.error(
            { err: error },
            'experiment foundation v2 provider-command tick failed',
          ),
        },
      )
      : null;
  const experimentFoundationRealProviderCommandV2Scheduler =
    hasDefaultDurableExperimentV2Composition
      && experimentFoundationV2ExecutionBundleResolver
      && ((hfJobs.profileResolver && hfJobs.transport) || localProcess)
      ? new ExperimentFoundationProviderCommandV2Scheduler(
        new ExperimentFoundationRealProviderCommandV2Worker({
          repository: experimentFoundationExecutionV2Repository,
          transport: hfJobs.transport,
          authorizationRepository: experimentFoundationExecutionAuthorizationV2Repository,
          executionBundleResolver: experimentFoundationV2ExecutionBundleResolver,
          profileResolver: hfJobs.profileResolver,
          ...(localProcess ? {
            localProcess: {
              transport: localProcess.transport,
              profileResolver: localProcess.profileResolver,
              payloadService: localProcess.payloadService,
            },
          } : {}),
          controlDrainEnabled: () => experimentV2RealProviderControlDrainEnabled,
          canCollectResult: async (attempt) => (
            attempt.external_job_ref_type === 'local_process_job'
            || !await hasHostedConfirmatoryPlan(
              attempt.implementation_project_id, attempt.validation_cycle_id,
            )
          ),
          canSubmitSource: async (attempt) => canStartPreparationSource({ implementation_project_id: attempt.implementation_project_id,
            validation_cycle_id: attempt.validation_cycle_id, branch_id: attempt.external_pi_branch_id,
            work_order_revision_id: attempt.external_pi_work_order_revision_id }),
          verifyWriterLeaseBeforeCreate: () => writerLeaseManager.verifyHeldOrThrow(),
          // Sealing belongs to collection; later Result/validation intake keeps its own flag.
          scientificSourcePreparationService: new ExperimentFoundationScientificSourcePreparationServiceV1({
            protocolResolver: (runId) => (
              experimentFoundationScientificValidationV2Repository
                .resolveEvaluationProtocol(runId)
            ),
          }),
        }),
        {
          onError: (error) => app.log.error(
            { err: error },
            'experiment foundation v2 real-provider command tick failed',
          ),
        },
      )
      : null;
  const paperImplementationExperimentV2ScopeReader =
    options.paperImplementationExperimentV2ScopeReader
    ?? createPaperImplementationExperimentV2ScopeReader(
      paperImplementationRepository,
      paperImplementationValidationRepository,
    );
  const paperImplementationExperimentV2AdmissionService =
    new PaperImplementationExperimentV2AdmissionService({
      repository: paperImplementationExperimentSpineV2Repository,
      explorationAttachmentRepository: isExplorationAttachmentRepository(
        paperImplementationExperimentSpineV2Repository,
      )
        ? paperImplementationExperimentSpineV2Repository
        : undefined,
      scopeReader: paperImplementationExperimentV2ScopeReader,
      admissionEnabled: () => (
        hasDefaultDurableExperimentV2Composition
        && experimentV2AdmissionEnabled
      ),
      cycleClosureLookup: paperImplementationValidationCycleClosureV2Repository,
    });
  const experimentPreparationRepository = hasDefaultDurableExperimentV2Composition ? new PrismaExperimentPreparationRepository(getPrismaClient()) : null;
  const experimentPreparationService = experimentPreparationRepository
    ? new ExperimentPreparationService({
      repository: experimentPreparationRepository,
      materializer: new ExperimentPreparationMaterializer({ assets: experimentFoundationV2Service,
        assetRepository: experimentFoundationV2Repository, bundles: experimentFoundationAssetAuthoringV2BundleService }),
      admission: paperImplementationExperimentV2AdmissionService,
      enabled: () => experimentContinuityEnabled,
      async startWhenReady(receipt) {
        const lineage = await paperImplementationExperimentLineageV2Repository.findProjectSemanticLineageSnapshot(receipt.implementation_project_id);
        const cycle = lineage?.cycle_lineages.find((item) => item.validation_cycle_id === receipt.validation_cycle_id);
        if (cycle?.closure.closed) return;
        const branch = cycle?.branches.find((candidate) => candidate.branch_id === receipt.completed_branch_id);
        if (!branch || branch.current_admitted_revision_id !== receipt.completed_revision_id) throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Preparation is no longer the branch head.', { reason_code: 'PREPARATION_HEAD_DRIFT' });
        const run = branch.head_run;
        if (!isEffectiveHead(branch, run)) throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Waiting for the existing materialization relay.', { reason_code: 'EXPERIMENT_MATERIALIZATION_PENDING' });
        // Accepted intent covers the initial batch only; failures/cancellation never cause automatic retries.
        if (run.attempts.length) return;
        try { await experimentFoundationRealProviderIntakeV2Service.start(run.run_id, `preparation:${receipt.preparation_id}:initial`); }
        catch (error) {
          if (error && typeof error === 'object' && 'reasonCode' in error) throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'HF execution is blocked.', { reason_code: String(error.reasonCode) });
          throw error;
        }
      },
    }) : null;
  const paperImplementationExplorationAttachmentV2Service =
    new PaperImplementationExplorationAttachmentV2Service({
      specReader: experimentFoundationExplorationSpecV2Repository,
      readinessRevalidator: {
        async revalidate(input) {
          const result = await experimentFoundationV2Service.revalidateReadiness({
            target: input.target,
            readiness_attestation_id: input.readiness_attestation_id,
            expected_dependencies: input.ordered_dependencies,
          });
          return result.attestation.status === 'passed'
            && result.attestation.attestation_hash === input.readiness_attestation_hash;
        },
      },
      admission: paperImplementationExperimentV2AdmissionService,
      enabled: () => (
        hasDefaultDurableExperimentV2Composition
        && experimentV2ExplorationAttachmentEnabled
      ),
    });
  const paperImplementationExplorationAttachmentV2Controller =
    new PaperImplementationExplorationAttachmentV2Controller(
      paperImplementationExplorationAttachmentV2Service,
    );
  const paperImplementationValidationCycleClosureV2Service =
    new PaperImplementationValidationCycleClosureV2Service({
      repository: paperImplementationValidationCycleClosureV2Repository,
      enabled: () => (
        validationCycleClosureV2Enabled
        && (
          hasDefaultDurableExperimentV2Composition
          || options.paperImplementationValidationCycleClosureV2Repository !== undefined
        )
      ),
    });
  const paperImplementationCycleReadinessV2Service =
    new PaperImplementationCycleReadinessV2Service({
      repository: paperImplementationCycleReadinessV2Repository,
    });
  const scientificInvocationRepository = hasDefaultDurableExperimentV2Composition
    ? new PrismaScientificInterpretationInvocationRepository(getPrismaClient()) : null;
  const scientificHandoffReader = scientificInvocationRepository ? new PaperImplementationScientificHandoffReader({
    invocations: scientificInvocationRepository, readiness: paperImplementationCycleReadinessV2Service,
    context: new PaperImplementationScientificClosureContextService(paperImplementationValidationCycleClosureV2Repository),
    lineage: paperImplementationExperimentLineageV2Repository, scientific: experimentFoundationScientificValidationV2Repository,
    closure: closedCycleSnapshotReader, packets: paperImplementationResultClaimDossierRepository, enabled: () => experimentContinuityEnabled,
  }) : null;
  const paperImplementationExperimentLineageV2Service =
    new PaperImplementationExperimentLineageV2Service({
      repository: paperImplementationExperimentLineageV2Repository,
      readRunQueueReceipts: (runId, options) =>
        resolveVerifiedRunN7QueueReceipts(runId, experimentFoundationExecutionV2Repository, options),
    });
  const paperImplementationExperimentLineageV2Controller =
    new PaperImplementationExperimentLineageV2Controller(
      paperImplementationExperimentLineageV2Service,
    );
  const paperImplementationAgentActionsV2Controller =
    new PaperImplementationAgentActionsV2Controller(
      new PaperImplementationAgentActionsV2Service({
        scientificHandoff: scientificHandoffReader,
        readiness: paperImplementationCycleReadinessV2Service,
        lineage: paperImplementationExperimentLineageV2Service,
        executionCapability: (runId) => experimentFoundationRealProviderIntakeV2Service.inspectStart(runId),
        simulationEnabled: () => hasDefaultDurableExperimentV2Composition && experimentV2WorkflowSimulationEnabled,
      }),
    );
  const paperImplementationExperimentV2Controller =
    new PaperImplementationExperimentV2Controller(
      paperImplementationExperimentV2AdmissionService,
      paperImplementationValidationCycleClosureV2Service,
      paperImplementationCycleReadinessV2Service,
    );
  const experimentFoundationScientificValidationV2Service =
    new ExperimentFoundationV2ScientificValidationService({
      repository: experimentFoundationScientificValidationV2Repository,
      enabled: () => (
        (
          hasDefaultDurableExperimentV2Composition
          || options.experimentFoundationScientificValidationV2Repository !== undefined
        )
        && experimentV2ScientificValidationEnabled
      ),
    });
  const experimentScientificFinalizationService = hasDefaultDurableExperimentV2Composition
    ? new ExperimentScientificFinalizationService({
      reader: new PrismaExperimentScientificFinalizationReader(getPrismaClient(), paperImplementationExperimentLineageV2Repository,
        paperImplementationExperimentSpineV2Repository),
      repository: experimentFoundationScientificValidationV2Repository,
      scientific: experimentFoundationScientificValidationV2Service,
      recoverClosedPacket: (scope) => paperImplementationResultPacketV2Materializer.recoverClosedCycle(scope.implementation_project_id, scope.validation_cycle_id),
      enabled: () => experimentContinuityEnabled && experimentV2ScientificValidationEnabled,
    }) : null;
  const experimentFoundationScientificValidationV2Controller =
    new ExperimentFoundationScientificValidationV2Controller(
      experimentFoundationScientificValidationV2Service,
    );
  const paperImplementationEvidenceTrustGatewayService =
    new PaperImplementationEvidenceTrustGatewayService({
      repository: paperImplementationEvidenceV2Repository,
      scientificValidationReadRepository:
        experimentFoundationScientificValidationV2Repository,
    });
  const paperImplementationProjectionFeedV2Consumer =
    new PaperImplementationProjectionFeedV2Consumer({
      repository: paperImplementationExperimentSpineV2Repository,
    });
  const paperImplementationResultPacketV2Materializer =
    new PaperImplementationResultPacketV2Materializer(
      paperImplementationValidationCycleClosureV2Repository,
      paperImplementationResultClaimDossierRepository,
    );
  const validationCycleClosedConsumer =
    new PaperImplementationValidationCycleClosedCompositeConsumer(
      paperImplementationProjectionFeedV2Consumer,
      paperImplementationResultPacketV2Materializer,
    );
  const experimentFoundationV2MaterializationService =
    new ExperimentFoundationV2MaterializationService({
      repository: experimentFoundationExperimentSpineV2Repository,
      readinessResolver: experimentFoundationV2ReadinessResolver,
      cycleClosureLookup: paperImplementationValidationCycleClosureV2Repository,
      executionBundleResolver: experimentFoundationV2ExecutionBundleResolver,
    });
  const paperImplementationExperimentV2HeadService =
    new PaperImplementationExperimentV2HeadService({
      repository: paperImplementationExperimentSpineV2Repository,
      cycleClosureLookup: paperImplementationValidationCycleClosureV2Repository,
    });
  const experimentFoundationV2AcknowledgementService =
    new ExperimentFoundationV2AcknowledgementService({
      repository: experimentFoundationExperimentSpineV2Repository,
    });
  const experimentV2IntegrationRelayService = new ExperimentV2IntegrationRelayService({
    paperImplementationRepository: paperImplementationExperimentSpineV2Repository,
    experimentFoundationRepository: experimentFoundationExperimentSpineV2Repository,
    promotionRepository: experimentFoundationPromotionV2Repository,
    materializationConsumer: experimentFoundationV2MaterializationService,
    headConsumer: paperImplementationExperimentV2HeadService,
    acknowledgementConsumer: experimentFoundationV2AcknowledgementService,
    evidenceTrustGatewayConsumer: paperImplementationEvidenceTrustGatewayService,
    runEvidenceProjectionConsumer: paperImplementationProjectionFeedV2Consumer,
    validationCycleClosedProjectionConsumer: validationCycleClosedConsumer,
  });
  app.decorate(
    'experimentFoundationScientificValidationV2Service',
    experimentFoundationScientificValidationV2Service,
  );
  app.decorate(
    'paperImplementationEvidenceTrustGatewayService',
    paperImplementationEvidenceTrustGatewayService,
  );
  app.decorate('experimentV2IntegrationRelayService', experimentV2IntegrationRelayService);
  const experimentV2IntegrationRelayScheduler = hasDefaultDurableExperimentV2Composition
    ? new ExperimentV2IntegrationRelayScheduler(experimentV2IntegrationRelayService, {
      onError: (error) => app.log.error(
        { err: error },
        'experiment v2 integration relay tick failed',
      ),
    })
    : null;
  const topicSelectionControlPlaneService = new TopicSelectionControlPlaneService(topicSelectionControlPlaneRepository);
  const resolvedRepoRoot =
    options.repoRoot ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  // R11-P2-5 & R37-P1-2: Derive a stable per-store identity before constructing services that
  // register shared workspace_dir and literature_storage_root N7 reservations.
  const resolveWorkspaceStoreId = (): string => {
    if (options.workspaceStoreId?.trim()) {
      return options.workspaceStoreId.trim();
    }
    if (storeConfig.paperWorkspaceStrategy === 'prisma' && process.env.DATABASE_URL) {
      try {
        const parsed = new URL(process.env.DATABASE_URL);
        const schema = parsed.searchParams.get('schema') ?? 'public';
        const canonical = `${parsed.protocol}//${parsed.hostname}:${parsed.port || '5432'}${parsed.pathname}?schema=${schema}`;
        return `prisma:${crypto.createHash('sha256').update(canonical).digest('hex').slice(0, 24)}`;
      } catch {
        return `prisma:${crypto.createHash('sha256').update(process.env.DATABASE_URL).digest('hex').slice(0, 24)}`;
      }
    }
    return `memory:${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  };
  const workspaceStoreId = resolveWorkspaceStoreId();
  const isEphemeralWorkspaceStore = workspaceStoreId.startsWith('memory:');
  const llmConfig = defaultLlmConfig();
  const literatureContentProcessingSettingsService = new LiteratureContentProcessingSettingsService(
    applicationSettingsRepository,
    llmConfig,
    {
      storageReservationOwnerPrefix: `literature_storage:${workspaceStoreId}`,
      ephemeralReservation: isEphemeralWorkspaceStore,
      guardOptions: {
        repoRoot: resolvedRepoRoot,
        ...(options.runtimeDir ? { runtimeDir: options.runtimeDir } : {}),
      },
    },
  );
  const llmGateway = new BackendLlmGateway({
    settingsService: literatureContentProcessingSettingsService,
    llmConfig,
  });
  const literatureEvidenceActivationService = new LiteratureEvidenceActivationService(literatureRepository);
  const literatureRetrievalService = new LiteratureRetrievalService(
    literatureRepository,
    literatureContentProcessingSettingsService,
    llmGateway,
    literatureEvidenceActivationService,
  );
  const topicSelectionResearchArenaService = new TopicSelectionResearchArenaService({
    arenaRepository: topicSelectionResearchArenaRepository,
    controlPlaneRepository: topicSelectionControlPlaneRepository,
  });
  const topicSelectionResearchArenaRetrySnapshotController =
    new TopicSelectionResearchArenaRetrySnapshotController(
      new TopicSelectionResearchArenaRetrySnapshotService({
        arenaRepository: topicSelectionResearchArenaRepository,
        evidenceMapRepository: topicSelectionEvidenceMapRepository,
        controlPlane: topicSelectionControlPlaneService,
      }),
    );
  const topicSelectionResearchCheckpointService = new TopicSelectionResearchCheckpointService(
    topicSelectionResearchCheckpointRepository,
    topicSelectionControlPlaneService,
    {
      arenaRepository: topicSelectionResearchArenaRepository,
      evidenceMapRepository: topicSelectionEvidenceMapRepository,
      stageProjectionSources: {
        questionRepository: topicSelectionV1bTopicQuestionRepository,
        topicPackageRepository: topicSelectionV1bTopicPackageRepository,
        valueAssessmentRepository: topicSelectionV1bValueAssessmentRepository,
      },
    },
  );
  const topicSelectionResearchGapProjectionService = new TopicSelectionResearchGapProjectionService({
    arenaRepository: topicSelectionResearchArenaRepository,
    candidateRepository: topicSelectionNeedValidationRepository,
    checkpointService: topicSelectionResearchCheckpointService,
    controlPlane: topicSelectionControlPlaneService,
  });
  const topicSelectionResearchArenaController = new TopicSelectionResearchArenaController(
    topicSelectionResearchArenaService,
    topicSelectionResearchGapProjectionService,
  );
  const topicSelectionResearchCheckpointController = new TopicSelectionResearchCheckpointController(
    topicSelectionResearchCheckpointService,
  );
  const topicSelectionResearchEvidencePacketService = new TopicSelectionResearchEvidencePacketService({
    evidenceMapRepository: topicSelectionEvidenceMapRepository,
    literatureRepository,
    directEvidenceReadinessResolver: (literatureIds) =>
      literatureEvidenceActivationService.resolveDirectEvidenceReadiness(literatureIds),
  });
  const topicSelectionResearchEvidencePacketController =
    new TopicSelectionResearchEvidencePacketController(topicSelectionResearchEvidencePacketService);
  const topicSelectionSearchResourceService = new TopicSelectionSearchResourceService(
    topicSelectionSearchResourceRepository,
    topicSelectionControlPlaneService,
    titleCardManagementRepository,
    literatureRepository,
    { managedLibraryEligibilityResolver: literatureRetrievalService },
  );
  const topicSelectionEvidenceMapService = new TopicSelectionEvidenceMapService(
    topicSelectionEvidenceMapRepository,
    topicSelectionControlPlaneService,
    topicSelectionSearchResourceRepository,
    literatureRepository,
    { checkpointControl: topicSelectionResearchCheckpointService },
  );
  const topicSelectionNeedValidationService = new TopicSelectionNeedValidationService(
    topicSelectionNeedValidationRepository,
    topicSelectionControlPlaneService,
    topicSelectionEvidenceMapService,
    topicSelectionSearchResourceService,
    {
      checkpointGuard: topicSelectionResearchCheckpointService,
      gapCheckpointProjector: topicSelectionResearchGapProjectionService,
    },
  );
  const topicSelectionRecheckRiskMemoryService = new TopicSelectionRecheckRiskMemoryService(
    topicSelectionRecheckRiskMemoryRepository,
    topicSelectionControlPlaneService,
    topicSelectionSearchResourceRepository,
    topicSelectionNeedValidationRepository,
  );
  const topicSelectionOfflineEvaluationReplayService = new TopicSelectionOfflineEvaluationReplayService(
    topicSelectionOfflineEvaluationReplayRepository,
  );
  const topicSelectionResearchArenaCalibrationController =
    new TopicSelectionResearchArenaCalibrationController(
      new TopicSelectionResearchArenaCalibrationService({
        offlineRepository: topicSelectionOfflineEvaluationReplayRepository,
        offlineService: topicSelectionOfflineEvaluationReplayService,
        arenaRepository: topicSelectionResearchArenaRepository,
        controlPlaneRepository: topicSelectionControlPlaneRepository,
        advisoryReviewHistoryReader: topicSelectionResearchCheckpointService,
      }),
    );
  const hasSemanticV2Composition = (
    hasDefaultDurableExperimentV2Composition
    && options.paperImplementationExperimentLineageV2Repository === undefined
    && options.paperImplementationSemanticProjectionV2Repository === undefined
  ) || (
    options.paperImplementationExperimentLineageV2Repository !== undefined
    && options.paperImplementationSemanticProjectionV2Repository !== undefined
  );
  const paperImplementationSemanticCandidateV2Service =
    new PaperImplementationSemanticCandidateV2Service({
      structuredLineageReader: paperImplementationExperimentLineageV2Service,
    });
  const paperImplementationSemanticV2Controller =
    new PaperImplementationSemanticV2Controller(
      new PaperImplementationSemanticV2Service({
        candidateReader: paperImplementationSemanticCandidateV2Service,
        embeddingAdapter: new PaperImplementationSemanticEmbeddingV2Adapter({
          gateway: options.paperImplementationSemanticEmbeddingGateway ?? llmGateway,
        }),
        projectionRepository: paperImplementationSemanticProjectionV2Repository,
        embeddingProfileResolver: () => (
          literatureContentProcessingSettingsService.resolveActiveEmbeddingProfile()
        ),
        enabled: () => (
          semanticRetrievalV2Enabled
          && hasSemanticV2Composition
        ),
      }),
    );
  const topicSelectionV1aArtifactBoundaryService = new TopicSelectionNeedDiscoveryArtifactBoundaryService(
    topicSelectionControlPlaneService,
  );
  const topicSelectionV1aContextCompilerService = new TopicSelectionNeedDiscoveryContextCompilerService(
    topicSelectionV1aArtifactBoundaryService,
  );
  const topicSelectionV1aLlmGateway = options.topicSelectionV1aLlmGateway ?? llmGateway;
  const topicSelectionPromptPacketCacheService = new TopicSelectionPromptPacketCacheService({
    store: topicSelectionPromptPacketCacheStore,
  });
  const topicSelectionContextPacketCacheService = new TopicSelectionContextPacketCacheService();
  const topicSelectionMcpScopeStore = new TopicSelectionMcpScopeStore();
  const topicSelectionMcpToolSurface = new TopicSelectionMcpToolSurfaceService(
    createTopicSelectionResearchRoleTools(),
    topicSelectionMcpScopeStore,
  );
  const topicSelectionCodexCli = options.topicSelectionCodexCli === undefined
    ? createTopicSelectionCodexCliRunnerFromEnv() : options.topicSelectionCodexCli;
  let topicSelectionMcpEndpoint: string | null = null;
  app.addHook('onListen', async () => {
    const address = app.server.address();
    if (address && typeof address !== 'string') {
      const host = address.family === 'IPv6' ? '[::1]' : '127.0.0.1';
      topicSelectionMcpEndpoint = `http://${host}:${address.port}${TOPIC_SELECTION_MCP_ENDPOINT_PATH}`;
    }
  });
  app.addHook('onClose', async () => { await topicSelectionCodexCli?.runner.shutdown(); });
  const topicSelectionV1bAgentOrchestratorService = new TopicSelectionAgentOrchestratorService({
    controlPlane: topicSelectionControlPlaneService, llmGateway,
    promptPacketCache: topicSelectionPromptPacketCacheService,
    codexCliRunner: topicSelectionCodexCli?.runner, codexCliModelId: topicSelectionCodexCli?.model_id,
    mcpScopeStore: topicSelectionMcpScopeStore, mcpEndpointUrl: () => topicSelectionMcpEndpoint,
  });
  const topicSelectionContextPolicyProfileRegistryService =
    new TopicSelectionContextPolicyProfileRegistryService();
  const topicSelectionV1aAgentOrchestratorService = new TopicSelectionAgentOrchestratorService({
    controlPlane: topicSelectionControlPlaneService,
    llmGateway: topicSelectionV1aLlmGateway,
    promptPacketCache: topicSelectionPromptPacketCacheService,
    codexCliRunner: topicSelectionCodexCli?.runner, codexCliModelId: topicSelectionCodexCli?.model_id,
    mcpScopeStore: topicSelectionMcpScopeStore, mcpEndpointUrl: () => topicSelectionMcpEndpoint,
  });
  const topicSelectionResearchArenaShadowRunnerService =
    new TopicSelectionResearchArenaShadowRunnerService({
      arenaRepository: topicSelectionResearchArenaRepository,
      snapshotReader: topicSelectionControlPlaneService,
      candidateReader: topicSelectionNeedValidationRepository,
      artifactStore: topicSelectionControlPlaneService,
      agentInvoker: topicSelectionV1aAgentOrchestratorService,
      evidencePacketResolver: topicSelectionResearchEvidencePacketService,
      arenaService: topicSelectionResearchArenaService,
      riskFindingRecorder: new TopicSelectionRiskFindingService(topicSelectionControlPlaneService),
      gapCheckpointProjector: topicSelectionResearchGapProjectionService,
    });
  const topicSelectionResearchArenaShadowController =
    new TopicSelectionResearchArenaShadowController(topicSelectionResearchArenaShadowRunnerService);
  const topicSelectionV1aNeedCandidateBatchPersistenceService = new TopicSelectionPersistNeedCandidateBatchService(
    topicSelectionNeedValidationRepository,
    { checkpointGuard: topicSelectionResearchCheckpointService },
  );
  const topicSelectionV1aGenerateNeedCandidateAdapterService =
    new TopicSelectionGenerateNeedCandidateOrchestratorAdapterService({
      contextCompiler: topicSelectionV1aContextCompilerService,
      agentOrchestrator: topicSelectionV1aAgentOrchestratorService,
      artifactBoundary: topicSelectionV1aArtifactBoundaryService,
      draftBatchValidator: new TopicSelectionRankedCandidateDraftBatchValidatorService(),
      needCandidateBatchPersistence: topicSelectionV1aNeedCandidateBatchPersistenceService,
    });
  const topicSelectionV1aEvidenceMapMaterializationService = new TopicSelectionEvidenceMapMaterializationService();
  const topicSelectionWorkflowHarnessService = new TopicSelectionWorkflowHarnessService({
    contextCompiler: topicSelectionV1aContextCompilerService,
    generateNeedCandidateAdapter: topicSelectionV1aGenerateNeedCandidateAdapterService,
    artifactBoundary: topicSelectionV1aArtifactBoundaryService,
    contextPacketCache: topicSelectionContextPacketCacheService,
    contextPolicyProfileRegistry: topicSelectionContextPolicyProfileRegistryService,
    controlPlane: topicSelectionControlPlaneService,
    searchResources: topicSelectionSearchResourceService,
    evidenceMaps: topicSelectionEvidenceMapService,
    evidenceMapMaterializer: topicSelectionV1aEvidenceMapMaterializationService,
    evidenceMapExtractionAgent: topicSelectionV1aAgentOrchestratorService,
    codexContext: new TopicSelectionV1aCodexContextService({ literature: literatureRepository,
      searchResources: topicSelectionSearchResourceService, evidenceMaps: topicSelectionEvidenceMapService,
      researchEvidence: topicSelectionResearchEvidencePacketService }),
    needValidation: topicSelectionNeedValidationService,
    needAdjudicationAgent: topicSelectionV1aAgentOrchestratorService,
    humanConfirmationSemanticReviewAgent: topicSelectionV1aAgentOrchestratorService,
  });
  const topicSelectionV1aController = new TopicSelectionV1aController(
    topicSelectionControlPlaneService,
    topicSelectionSearchResourceService,
    topicSelectionEvidenceMapService,
    topicSelectionNeedValidationService,
    topicSelectionRecheckRiskMemoryService,
    topicSelectionOfflineEvaluationReplayService,
    topicSelectionWorkflowHarnessService,
  );
  const topicSelectionResourceSamplingAgentOrchestratorService = new TopicSelectionAgentOrchestratorService({
    controlPlane: topicSelectionControlPlaneService,
    llmGateway,
    promptPacketCache: topicSelectionPromptPacketCacheService,
    codexCliRunner: topicSelectionCodexCli?.runner, codexCliModelId: topicSelectionCodexCli?.model_id,
    mcpScopeStore: topicSelectionMcpScopeStore, mcpEndpointUrl: () => topicSelectionMcpEndpoint,
  });
  const topicSelectionResourceSamplingService = new TopicSelectionResourceSamplingService({
    repository: topicSelectionResourceSamplingRepository,
    literatureRepository,
    controlPlaneService: topicSelectionControlPlaneService,
    agentOrchestrator: topicSelectionResourceSamplingAgentOrchestratorService,
    // T-130 W-05 (D7): sampled items carry the retrieval-freshness marker in the sampling audit.
    retrievalReadinessResolver: (literatureIds) =>
      literatureEvidenceActivationService.resolveRetrievalReadiness(literatureIds),
  });
  const topicSelectionResourceSamplingController = new TopicSelectionResourceSamplingController(
    topicSelectionResourceSamplingService,
  );
  const topicSelectionV1cPromotionGateLlmGateway = options.topicSelectionV1cPromotionGateLlmGateway ?? llmGateway;
  const topicSelectionV1bResearchSliceService = new TopicSelectionV1bResearchSliceService({
    repository: topicSelectionV1bResearchSliceRepository,
  });
  const topicSelectionV1bTopicQuestionService = new TopicSelectionV1bTopicQuestionService({
    repository: topicSelectionV1bTopicQuestionRepository,
  });
  const topicSelectionV1bValueAssessmentService = new TopicSelectionV1bValueAssessmentService({
    repository: topicSelectionV1bValueAssessmentRepository,
  });
  const topicSelectionV1bTopicPackageService = new TopicSelectionV1bTopicPackageService({
    repository: topicSelectionV1bTopicPackageRepository,
    valueAssessmentRepository: topicSelectionV1bValueAssessmentRepository,
    valueAdmissionOwner: input => topicSelectionV1bWorkflowHarnessService.assertValueAdmissionForPackage(input),
  });
  const topicSelectionV1bWorkflowHarnessService = new TopicSelectionV1bWorkflowHarnessService(
    topicSelectionControlPlaneService,
    {
      agentOrchestrator: topicSelectionV1bAgentOrchestratorService,
      evidencePacketResolver: topicSelectionResearchEvidencePacketService,
      runnerDependencies: {
        evidenceMapRepository: topicSelectionEvidenceMapRepository,
        needValidationRepository: topicSelectionNeedValidationRepository,
        recheckRiskMemoryRepository: topicSelectionRecheckRiskMemoryRepository,
        researchSliceRepository: topicSelectionV1bResearchSliceRepository,
        searchResourceRepository: topicSelectionSearchResourceRepository,
        topicPackageRepository: topicSelectionV1bTopicPackageRepository,
        topicQuestionRepository: topicSelectionV1bTopicQuestionRepository,
        researchCheckpointService: topicSelectionResearchCheckpointService,
        v1bIntakeRepository: topicSelectionV1bIntakeRepository,
        valueAssessmentRepository: topicSelectionV1bValueAssessmentRepository,
      },
    },
  );
  const topicSelectionDecisionMemory = new TopicSelectionDecisionMemoryProjectionService({
    controlPlaneService: topicSelectionControlPlaneService,
    needValidationRepository: topicSelectionNeedValidationRepository,
    recheckRiskMemoryRepository: topicSelectionRecheckRiskMemoryRepository,
    topicQuestionRepository: topicSelectionV1bTopicQuestionRepository,
    valueAssessmentRepository: topicSelectionV1bValueAssessmentRepository,
  });
  const topicSelectionV1bRunCoordinatorService = new TopicSelectionV1bRunCoordinatorService({
    harness: topicSelectionV1bWorkflowHarnessService,
    controlPlane: topicSelectionControlPlaneService,
    decisionMemory: topicSelectionDecisionMemory,
    researchCheckpointStatus: topicSelectionResearchCheckpointService,
    topicQuestionRepository: topicSelectionV1bTopicQuestionRepository,
    // Debate consumers share the application runner and scoped frozen-source compiler.
    n6DivergentDebateRuntime: new TopicSelectionV1bN6DivergentDebateRuntimeService(topicSelectionControlPlaneService, {
      agentOrchestrator: topicSelectionV1bAgentOrchestratorService,
      resolveResearchContext: request => topicSelectionV1bWorkflowHarnessService.resolveCodexResearchContext(request),
    }),
    n6RefinementDeltaDebateRuntime: new TopicSelectionV1bN6RefinementDeltaDebateRuntimeService(topicSelectionControlPlaneService, {
      agentOrchestrator: topicSelectionV1bAgentOrchestratorService,
      resolveResearchContext: request => topicSelectionV1bWorkflowHarnessService.resolveCodexResearchContext(request),
    }),
    n8BoundedDebateRuntime: new TopicSelectionV1bN8BoundedDebateRuntimeService(topicSelectionControlPlaneService, {
      agentOrchestrator: topicSelectionV1bAgentOrchestratorService,
      resolveQuestionReview: request => topicSelectionV1bWorkflowHarnessService.resolveN8QuestionReview(request),
      resolveResearchContext: request => topicSelectionV1bWorkflowHarnessService.resolveN8ResearchContext(request),
    }),
  });
  const topicSelectionV1bController = new TopicSelectionV1bController(
    topicSelectionV1bResearchSliceService,
    topicSelectionV1bTopicQuestionService,
    topicSelectionV1bValueAssessmentService,
    topicSelectionV1bTopicPackageService,
    topicSelectionOfflineEvaluationReplayService,
    topicSelectionV1bWorkflowHarnessService,
    topicSelectionControlPlaneService,
    topicSelectionV1bRunCoordinatorService,
    // R39-P1-2: Shared reconciliation barrier preventing legacy or direct N2/N5 human writes
    // from advancing a managed run while its workspace has unreconciled ambiguous commands.
    async ({ workflow_run_id, title_card_id, human_node_id }) => {
      const workspaces = await paperWorkspaceRepository.listWorkspaces({ includeArchived: true });
      for (const ws of workspaces) {
        if (ws.title_card_id !== title_card_id) {
          continue;
        }
        if (
          workflow_run_id
          && ws.adopted_waiting_workflow_run_id
          && ws.adopted_waiting_workflow_run_id !== workflow_run_id
        ) {
          continue;
        }
        const ambiguous = await paperWorkspaceRepository.listCommandLedgersByWorkspace(ws.id, {
          claimStatuses: ['ambiguous'],
        });
        if (ambiguous.length > 0) {
          throw new AppError(
            409,
            'WORKSPACE_AMBIGUOUS_COMMAND_BLOCKED',
            `Workspace "${ws.id}" has ${ambiguous.length} unreconciled ambiguous command(s); reconcile them before submitting ${human_node_id}.`,
            {
              workspace_id: ws.id,
              workflow_run_id,
              ambiguous_command_ids: ambiguous.map((entry) => entry.id),
            },
          );
        }
      }
    },
  );
  const topicSelectionV1cPromotionInputService = new TopicSelectionV1cPromotionInputService({
    repository: topicSelectionV1cPromotionInputRepository,
    topicPackageRepository: topicSelectionV1bTopicPackageRepository,
    checkpointControl: topicSelectionResearchCheckpointService,
    valueAdmissionOwner: input => topicSelectionV1bWorkflowHarnessService.assertValueAdmissionForPackage(input),
  });
  const topicSelectionV1cCodexContext = new TopicSelectionV1cCodexContextService({
    controlPlane: topicSelectionControlPlaneService, acceptedRisks: topicSelectionRecheckRiskMemoryRepository,
    researchEvidence: topicSelectionResearchEvidencePacketService,
  });
  const topicSelectionV1cAgentOrchestrator = new TopicSelectionAgentOrchestratorService({
    controlPlane: topicSelectionControlPlaneService, llmGateway: topicSelectionV1cPromotionGateLlmGateway,
    promptPacketCache: topicSelectionPromptPacketCacheService,
    codexCliRunner: topicSelectionCodexCli?.runner, codexCliModelId: topicSelectionCodexCli?.model_id,
    mcpScopeStore: topicSelectionMcpScopeStore, mcpEndpointUrl: () => topicSelectionMcpEndpoint,
  });
  const topicSelectionV1cPromotionGateService = new TopicSelectionV1cPromotionGateService({
    repository: topicSelectionV1cPromotionGateRepository,
    promotionInputService: topicSelectionV1cPromotionInputService,
    llmGateway: topicSelectionV1cPromotionGateLlmGateway,
    controlPlane: topicSelectionControlPlaneService,
    resolveResearchContext: handoff => topicSelectionV1cCodexContext.promotion(handoff),
    agentOrchestrator: topicSelectionV1cAgentOrchestrator,
  });
  // T-128 W-13: v1c-N2 bounded-debate production caller. Default registries (deterministic) so the runtime/admission
  // profile hashes match the gate's verified-runtime-draft validation — proven by the coordinator unit test.
  const topicSelectionV1cN2BoundedDebateRuntime =
    new TopicSelectionV1cN2BoundedDebateRuntimeService(topicSelectionControlPlaneService, {
      agentOrchestrator: topicSelectionV1cAgentOrchestrator,
      resolveResearchContext: handoff => topicSelectionV1cCodexContext.promotion(handoff),
    });
  const topicSelectionV1cN2BoundedDebateCoordinator = new TopicSelectionV1cN2BoundedDebateCoordinatorService({
    runtime: topicSelectionV1cN2BoundedDebateRuntime,
    admission: new TopicSelectionV1cN2BoundedDebateAdmissionService(topicSelectionV1cN2BoundedDebateRuntime),
    gateService: topicSelectionV1cPromotionGateService,
    promotionInputService: topicSelectionV1cPromotionInputService,
  });
  const topicSelectionV1cHumanPromotionDecisionService = new TopicSelectionV1cHumanPromotionDecisionService({
    repository: topicSelectionV1cHumanPromotionDecisionRepository,
    promotionGateService: topicSelectionV1cPromotionGateService,
    checkpointControl: topicSelectionResearchCheckpointService,
    acceptedRiskProvider: topicSelectionRecheckRiskMemoryRepository,
  });
  // T-128 W-13: v1c-N4 delegated promotion-decision production caller (distinct delegated endpoint; human still
  // authorizes; not RBAC-gated today — a tracked follow-up).
  const topicSelectionV1cN4DelegatedPromotionDecisionRuntime =
    new TopicSelectionV1cN4DelegatedPromotionDecisionRuntimeService(topicSelectionControlPlaneService, {
      agentOrchestrator: topicSelectionV1cAgentOrchestrator,
      resolveResearchContext: async gate => topicSelectionV1cCodexContext.gate(gate,
        await topicSelectionV1cPromotionInputService.getPromotionInputHandoff(gate.promotion_input_snapshot_id)),
    });
  const topicSelectionV1cN4DelegatedPromotionDecisionService = new TopicSelectionV1cN4DelegatedPromotionDecisionService({
    controlPlane: topicSelectionControlPlaneService,
    runtime: topicSelectionV1cN4DelegatedPromotionDecisionRuntime,
    admission: new TopicSelectionV1cN4DelegatedPromotionDecisionAdmissionService(topicSelectionV1cN4DelegatedPromotionDecisionRuntime),
    gateService: topicSelectionV1cPromotionGateService,
    humanPromotionDecisionService: topicSelectionV1cHumanPromotionDecisionService,
  });
  const topicSelectionV1cPaperProjectBridgeService = new TopicSelectionV1cPaperProjectBridgeService({
    controlPlane: topicSelectionControlPlaneService,
    repository: topicSelectionV1cPaperProjectBridgeRepository,
    humanPromotionDecisionService: topicSelectionV1cHumanPromotionDecisionService,
    checkpointControl: topicSelectionResearchCheckpointService,
    paperProjectGateway: {
      createPaperProject: (input) => researchLifecycleService.createPaperProject(input),
    },
  });
  const topicSelectionV1cDownstreamFeedbackRecheckService = new TopicSelectionV1cDownstreamFeedbackRecheckService({
    controlPlane: topicSelectionControlPlaneService,
    feedbackRuntime: new TopicSelectionV1cN6FeedbackNormalizationRuntimeService(topicSelectionControlPlaneService,
      { agentOrchestrator: topicSelectionV1cAgentOrchestrator }),
    repository: topicSelectionV1cDownstreamFeedbackRecheckRepository,
    paperProjectBridgeService: topicSelectionV1cPaperProjectBridgeService,
    recheckRiskMemoryService: topicSelectionRecheckRiskMemoryService,
  });
  const paperImplementationTopicContextService = new PaperImplementationTopicContextService({
    projectRepository: paperImplementationRepository,
    promotionInput: options.paperImplementationPromotionInputReader ?? topicSelectionV1cPromotionInputService,
    checkpoints: topicSelectionResearchCheckpointRepository,
    checkpointControl: topicSelectionResearchCheckpointService,
  });
  const paperImplementationIntakeBootstrapService = new PaperImplementationIntakeBootstrapService({
    repository: paperImplementationRepository,
    paperProjectBridgeService: options.paperImplementationBridgeService
      ?? topicSelectionV1cPaperProjectBridgeService,
    downstreamFeedbackService: options.paperImplementationDownstreamFeedbackService
      ?? topicSelectionV1cDownstreamFeedbackRecheckService,
  });
  const paperImplementationTopicHandoffService = new PaperImplementationTopicHandoffService({
    bridgeService: topicSelectionV1cPaperProjectBridgeService,
    bootstrapService: paperImplementationIntakeBootstrapService,
  });
  const paperImplementationTraceKernelService = new PaperImplementationTraceKernelService({
    projectRepository: paperImplementationRepository,
    traceRepository: paperImplementationTraceRepository,
  });
  const paperImplementationRuntimeAdmissionService = new PaperImplementationRuntimeAdmissionService({
    repository: paperImplementationRuntimeRepository,
  });
  const paperImplementationMotiveEvidenceBoardService = new PaperImplementationMotiveEvidenceBoardService({
    projectRepository: paperImplementationRepository,
    motiveRepository: paperImplementationMotiveRepository,
    traceRepository: paperImplementationTraceRepository,
    confirmationRepository: paperImplementationHumanConfirmationRepository,
    runtimeAdmission: paperImplementationRuntimeAdmissionService,
  });
  const paperImplementationValidationCyclePlanningService = new PaperImplementationValidationCyclePlanningService({
    projectRepository: paperImplementationRepository,
    motiveRepository: paperImplementationMotiveRepository,
    traceRepository: paperImplementationTraceRepository,
    validationRepository: paperImplementationValidationRepository,
    feedbackRecorder: paperImplementationIntakeBootstrapService,
    runtimeAdmission: paperImplementationRuntimeAdmissionService,
    hasActiveRealAttempts: async (validationCycleId) => (
      (await paperImplementationCycleReadinessV2Repository.listCycleActiveRealAttempts(validationCycleId)).length > 0
    ),
    hasV2Closure: async (validationCycleId) => (
      paperImplementationValidationCycleClosureV2Repository.isCycleClosed(validationCycleId)
    ),
  });
  const paperImplementationWorkOrderExperimentBridgeService = new PaperImplementationWorkOrderExperimentBridgeService({
    projectRepository: paperImplementationRepository,
    traceRepository: paperImplementationTraceRepository,
    validationRepository: paperImplementationValidationRepository,
    workOrderRepository: paperImplementationWorkOrderRepository,
    runtimeAdmission: paperImplementationRuntimeAdmissionService,
  });
  const paperImplementationLiveExperimentAdapterService = new PaperImplementationLiveExperimentAdapterService({
    experimentExecution: experimentFoundationExecutionService,
    workOrderService: paperImplementationWorkOrderExperimentBridgeService,
    workOrderRepository: paperImplementationWorkOrderRepository,
  });
  const paperImplementationResultClaimDossierService = new PaperImplementationResultClaimDossierService({
    projectRepository: paperImplementationRepository,
    resultClaimRepository: paperImplementationResultClaimDossierRepository,
    traceRepository: paperImplementationTraceRepository,
    validationRepository: paperImplementationValidationRepository,
    evidenceV2Reader: paperImplementationEvidenceV2Repository,
    confirmationRepository: paperImplementationHumanConfirmationRepository,
    feedbackRecorder: paperImplementationIntakeBootstrapService,
    closedCycleSnapshotReader,
    closedPacketViewReader: paperImplementationResultPacketV2Materializer,
    runtimeAdmission: paperImplementationRuntimeAdmissionService,
    writingDelivery: experimentPreparationRepository && scientificInvocationRepository ? new PaperImplementationWritingDeliveryService({
      closedPackets: paperImplementationResultPacketV2Materializer, scientific: experimentFoundationScientificValidationV2Repository,
      spine: paperImplementationExperimentSpineV2Repository, preparations: experimentPreparationRepository,
      invocations: scientificInvocationRepository, execution: experimentFoundationExecutionV2Repository,
      enabled: () => experimentContinuityEnabled,
    }) : null,
    readN7ReceiptSource: (projectId) => paperImplementationTopicContextService.getConfirmedN7ReceiptSource(projectId),
    readN7DeferredCatalogue: (projectId) => paperImplementationTopicContextService.getConfirmedN7DeferredCatalogue(projectId),
  });
  const paperImplementationHumanConfirmationService = new PaperImplementationHumanConfirmationService({
    projectRepository: paperImplementationRepository,
    confirmationRepository: paperImplementationHumanConfirmationRepository,
    readN7DeferredCatalogue: (projectId) => paperImplementationTopicContextService.getConfirmedN7DeferredCatalogue(projectId),
  });
  const paperImplementationAuditCheckpointService = new PaperImplementationAuditCheckpointService({
    projectRepository: paperImplementationRepository,
    auditCheckpointRepository: paperImplementationAuditCheckpointRepository,
    validationRepository: paperImplementationValidationRepository,
    preparationRepository: experimentPreparationRepository ?? undefined,
    experimentSpineRepository: paperImplementationExperimentSpineV2Repository,
    resultClaimDossierRepository: paperImplementationResultClaimDossierRepository,
  });
  const paperImplementationAiWorkflowHarnessService = new PaperImplementationAiWorkflowHarnessService({
    projectRepository: paperImplementationRepository,
    traceRepository: paperImplementationTraceRepository,
    harnessRepository: paperImplementationAiWorkflowHarnessRepository,
  });
  const paperImplementationProviderVarianceEvaluationService = new PaperImplementationProviderVarianceEvaluationService({
    aiWorkflowHarness: paperImplementationAiWorkflowHarnessService,
  });
  const paperImplementationTraceIntegrityDebateAgentOrchestratorService = new TopicSelectionAgentOrchestratorService({
    controlPlane: topicSelectionControlPlaneService,
    llmGateway: options.paperImplementationTraceIntegrityDebateLlmGateway ?? llmGateway,
    promptPacketCache: topicSelectionPromptPacketCacheService,
  });
  const paperImplementationTraceIntegrityRetrievalService =
    new PaperImplementationTraceIntegrityRetrievalService();
  const paperImplementationTraceIntegrityDebateRuntimeService =
    new PaperImplementationTraceIntegrityDebateRuntimeService({
      projectRepository: paperImplementationRepository,
      runtimeAdmission: paperImplementationRuntimeAdmissionService,
      agentOrchestrator: paperImplementationTraceIntegrityDebateAgentOrchestratorService,
      telemetryCollector: paperImplementationRuntimeTelemetryService,
      retrievalService: paperImplementationTraceIntegrityRetrievalService,
    });
  const paperImplementationP1RuntimeReviewAgentOrchestratorService = new TopicSelectionAgentOrchestratorService({
    controlPlane: topicSelectionControlPlaneService,
    llmGateway: options.paperImplementationP1RuntimeReviewLlmGateway
      ?? options.paperImplementationTraceIntegrityDebateLlmGateway
      ?? llmGateway,
    promptPacketCache: topicSelectionPromptPacketCacheService,
  });
  const paperImplementationP1RuntimeReviewService =
    new PaperImplementationP1RuntimeReviewService({
      projectRepository: paperImplementationRepository,
      runtimeAdmission: paperImplementationRuntimeAdmissionService,
      agentOrchestrator: paperImplementationP1RuntimeReviewAgentOrchestratorService,
      closedPacketViewReader: paperImplementationResultPacketV2Materializer,
      claimCandidateReader: paperImplementationResultClaimDossierRepository,
      telemetryCollector: paperImplementationRuntimeTelemetryService,
    });
  const paperImplementationResultAnalysisAgentOrchestratorService = new TopicSelectionAgentOrchestratorService({
    controlPlane: topicSelectionControlPlaneService,
    llmGateway: options.paperImplementationResultAnalysisLlmGateway
      ?? options.paperImplementationP1RuntimeReviewLlmGateway
      ?? options.paperImplementationTraceIntegrityDebateLlmGateway
      ?? llmGateway,
    promptPacketCache: topicSelectionPromptPacketCacheService,
  });
  const paperImplementationResultAnalysisRuntimeService =
    new PaperImplementationResultAnalysisRuntimeService({
      traceKernel: paperImplementationTraceKernelService,
      scientificInvocations: scientificInvocationRepository,
      scientificContinuityEnabled: () => experimentContinuityEnabled,
      projectRepository: paperImplementationRepository,
      runtimeAdmission: paperImplementationRuntimeAdmissionService,
      agentOrchestrator: paperImplementationResultAnalysisAgentOrchestratorService,
      scientificClosureContextResolver:
        new PaperImplementationScientificClosureContextService(
          paperImplementationValidationCycleClosureV2Repository,
        ),
      telemetryCollector: paperImplementationRuntimeTelemetryService,
    });
  const paperImplementationRoutePlanningAgentOrchestratorService = new TopicSelectionAgentOrchestratorService({
    controlPlane: topicSelectionControlPlaneService,
    llmGateway: options.paperImplementationRoutePlanningLlmGateway
      ?? options.paperImplementationResultAnalysisLlmGateway
      ?? options.paperImplementationP1RuntimeReviewLlmGateway
      ?? options.paperImplementationTraceIntegrityDebateLlmGateway
      ?? llmGateway,
    promptPacketCache: topicSelectionPromptPacketCacheService,
  });
  const paperImplementationRoutePlanningRuntimeService =
    new PaperImplementationRoutePlanningRuntimeService({
      projectRepository: paperImplementationRepository,
      runtimeAdmission: paperImplementationRuntimeAdmissionService,
      agentOrchestrator: paperImplementationRoutePlanningAgentOrchestratorService,
      telemetryCollector: paperImplementationRuntimeTelemetryService,
    });
  const paperImplementationValidationCyclePlanningAgentOrchestratorService =
    new TopicSelectionAgentOrchestratorService({
      controlPlane: topicSelectionControlPlaneService,
      llmGateway: options.paperImplementationValidationCyclePlanningLlmGateway
        ?? options.paperImplementationRoutePlanningLlmGateway
        ?? options.paperImplementationResultAnalysisLlmGateway
        ?? options.paperImplementationP1RuntimeReviewLlmGateway
        ?? options.paperImplementationTraceIntegrityDebateLlmGateway
        ?? llmGateway,
      promptPacketCache: topicSelectionPromptPacketCacheService,
    });
  const paperImplementationValidationCyclePlanningRuntimeService =
    new PaperImplementationValidationCyclePlanningRuntimeService({
      projectRepository: paperImplementationRepository,
      runtimeAdmission: paperImplementationRuntimeAdmissionService,
      agentOrchestrator: paperImplementationValidationCyclePlanningAgentOrchestratorService,
      telemetryCollector: paperImplementationRuntimeTelemetryService,
    });
  const paperImplementationFeasibilityPlanningAgentOrchestratorService =
    new TopicSelectionAgentOrchestratorService({
      controlPlane: topicSelectionControlPlaneService,
      llmGateway: options.paperImplementationFeasibilityPlanningLlmGateway
        ?? options.paperImplementationValidationCyclePlanningLlmGateway
        ?? options.paperImplementationRoutePlanningLlmGateway
        ?? options.paperImplementationResultAnalysisLlmGateway
        ?? options.paperImplementationP1RuntimeReviewLlmGateway
        ?? options.paperImplementationTraceIntegrityDebateLlmGateway
        ?? llmGateway,
      promptPacketCache: topicSelectionPromptPacketCacheService,
    });
  const paperImplementationFeasibilityPlanningRuntimeService =
    new PaperImplementationFeasibilityPlanningRuntimeService({
      projectRepository: paperImplementationRepository,
      runtimeAdmission: paperImplementationRuntimeAdmissionService,
      agentOrchestrator: paperImplementationFeasibilityPlanningAgentOrchestratorService,
      telemetryCollector: paperImplementationRuntimeTelemetryService,
    });
  const paperImplementationCrossBoardSynthesisAgentOrchestratorService =
    new TopicSelectionAgentOrchestratorService({
      controlPlane: topicSelectionControlPlaneService,
      llmGateway: options.paperImplementationCrossBoardSynthesisLlmGateway
        ?? options.paperImplementationFeasibilityPlanningLlmGateway
        ?? options.paperImplementationValidationCyclePlanningLlmGateway
        ?? options.paperImplementationRoutePlanningLlmGateway
        ?? options.paperImplementationResultAnalysisLlmGateway
        ?? options.paperImplementationP1RuntimeReviewLlmGateway
        ?? options.paperImplementationTraceIntegrityDebateLlmGateway
        ?? llmGateway,
      promptPacketCache: topicSelectionPromptPacketCacheService,
    });
  const paperImplementationCrossBoardSynthesisRuntimeService =
    new PaperImplementationCrossBoardSynthesisRuntimeService({
      projectRepository: paperImplementationRepository,
      runtimeAdmission: paperImplementationRuntimeAdmissionService,
      agentOrchestrator: paperImplementationCrossBoardSynthesisAgentOrchestratorService,
      telemetryCollector: paperImplementationRuntimeTelemetryService,
    });
  const paperImplementationEvidenceBoardCurationAgentOrchestratorService =
    new TopicSelectionAgentOrchestratorService({
      controlPlane: topicSelectionControlPlaneService,
      llmGateway: options.paperImplementationEvidenceBoardCurationLlmGateway
        ?? options.paperImplementationCrossBoardSynthesisLlmGateway
        ?? options.paperImplementationFeasibilityPlanningLlmGateway
        ?? options.paperImplementationValidationCyclePlanningLlmGateway
        ?? options.paperImplementationRoutePlanningLlmGateway
        ?? options.paperImplementationResultAnalysisLlmGateway
        ?? options.paperImplementationP1RuntimeReviewLlmGateway
        ?? options.paperImplementationTraceIntegrityDebateLlmGateway
        ?? llmGateway,
      promptPacketCache: topicSelectionPromptPacketCacheService,
    });
  const paperImplementationEvidenceBoardCurationRuntimeService =
    new PaperImplementationEvidenceBoardCurationRuntimeService({
      projectRepository: paperImplementationRepository,
      motiveRepository: paperImplementationMotiveRepository,
      runtimeAdmission: paperImplementationRuntimeAdmissionService,
      agentOrchestrator: paperImplementationEvidenceBoardCurationAgentOrchestratorService,
      telemetryCollector: paperImplementationRuntimeTelemetryService,
    });
  const paperImplementationMotiveDecompositionAgentOrchestratorService =
    new TopicSelectionAgentOrchestratorService({
      controlPlane: topicSelectionControlPlaneService,
      llmGateway: options.paperImplementationMotiveDecompositionLlmGateway
        ?? options.paperImplementationEvidenceBoardCurationLlmGateway
        ?? options.paperImplementationCrossBoardSynthesisLlmGateway
        ?? options.paperImplementationFeasibilityPlanningLlmGateway
        ?? options.paperImplementationValidationCyclePlanningLlmGateway
        ?? options.paperImplementationRoutePlanningLlmGateway
        ?? options.paperImplementationResultAnalysisLlmGateway
        ?? options.paperImplementationP1RuntimeReviewLlmGateway
        ?? options.paperImplementationTraceIntegrityDebateLlmGateway
        ?? llmGateway,
      promptPacketCache: topicSelectionPromptPacketCacheService,
    });
  const paperImplementationMotiveDecompositionRuntimeService =
    new PaperImplementationMotiveDecompositionRuntimeService({
      projectRepository: paperImplementationRepository,
      runtimeAdmission: paperImplementationRuntimeAdmissionService,
      agentOrchestrator: paperImplementationMotiveDecompositionAgentOrchestratorService,
      telemetryCollector: paperImplementationRuntimeTelemetryService,
    });
  const paperImplementationCoreMotiveBootstrapAgentOrchestratorService =
    new TopicSelectionAgentOrchestratorService({
      controlPlane: topicSelectionControlPlaneService,
      llmGateway: options.paperImplementationCoreMotiveBootstrapLlmGateway
        ?? options.paperImplementationMotiveDecompositionLlmGateway
        ?? options.paperImplementationEvidenceBoardCurationLlmGateway
        ?? llmGateway,
      promptPacketCache: topicSelectionPromptPacketCacheService,
    });
  const paperImplementationCoreMotiveBootstrapProposalService =
    new PaperImplementationCoreMotiveBootstrapProposalService({
      runtimeAdmission: paperImplementationRuntimeAdmissionService,
      agentOrchestrator: paperImplementationCoreMotiveBootstrapAgentOrchestratorService,
    });
  const paperImplementationCoreMotiveHandoffService =
    new PaperImplementationCoreMotiveHandoffService({
      projectRepository: paperImplementationRepository,
      motiveRepository: paperImplementationMotiveRepository,
      proposalRuntime: paperImplementationCoreMotiveBootstrapProposalService,
      motiveService: paperImplementationMotiveEvidenceBoardService,
      traceKernel: paperImplementationTraceKernelService,
      topicContext: paperImplementationTopicContextService,
    });
  const paperImplementationMotiveEvolutionAgentOrchestratorService =
    new TopicSelectionAgentOrchestratorService({
      controlPlane: topicSelectionControlPlaneService,
      llmGateway: options.paperImplementationMotiveEvolutionLlmGateway
        ?? options.paperImplementationMotiveDecompositionLlmGateway
        ?? options.paperImplementationEvidenceBoardCurationLlmGateway
        ?? options.paperImplementationCrossBoardSynthesisLlmGateway
        ?? options.paperImplementationFeasibilityPlanningLlmGateway
        ?? options.paperImplementationValidationCyclePlanningLlmGateway
        ?? options.paperImplementationRoutePlanningLlmGateway
        ?? options.paperImplementationResultAnalysisLlmGateway
        ?? options.paperImplementationP1RuntimeReviewLlmGateway
        ?? options.paperImplementationTraceIntegrityDebateLlmGateway
        ?? llmGateway,
      promptPacketCache: topicSelectionPromptPacketCacheService,
    });
  const paperImplementationMotiveEvolutionRuntimeService =
    new PaperImplementationMotiveEvolutionRuntimeService({
      projectRepository: paperImplementationRepository,
      runtimeAdmission: paperImplementationRuntimeAdmissionService,
      agentOrchestrator: paperImplementationMotiveEvolutionAgentOrchestratorService,
      telemetryCollector: paperImplementationRuntimeTelemetryService,
    });
  const paperImplementationExperimentPlanningAgentOrchestratorService = new TopicSelectionAgentOrchestratorService({
    controlPlane: topicSelectionControlPlaneService,
    llmGateway: options.paperImplementationExperimentPlanningLlmGateway
      ?? options.paperImplementationMotiveEvolutionLlmGateway
      ?? options.paperImplementationMotiveDecompositionLlmGateway
      ?? options.paperImplementationEvidenceBoardCurationLlmGateway
      ?? options.paperImplementationCrossBoardSynthesisLlmGateway
      ?? options.paperImplementationFeasibilityPlanningLlmGateway
      ?? options.paperImplementationValidationCyclePlanningLlmGateway
      ?? options.paperImplementationRoutePlanningLlmGateway
      ?? options.paperImplementationResultAnalysisLlmGateway
      ?? options.paperImplementationP1RuntimeReviewLlmGateway
      ?? options.paperImplementationTraceIntegrityDebateLlmGateway
      ?? llmGateway,
    promptPacketCache: topicSelectionPromptPacketCacheService,
  });
  const paperImplementationExperimentPlanningRuntimeService =
    new PaperImplementationExperimentPlanningRuntimeService({
      projectRepository: paperImplementationRepository,
      runtimeAdmission: paperImplementationRuntimeAdmissionService,
      agentOrchestrator: paperImplementationExperimentPlanningAgentOrchestratorService,
      telemetryCollector: paperImplementationRuntimeTelemetryService,
    });
  const paperImplementationRuntimeDomainGateService =
    new PaperImplementationRuntimeDomainGateService({
      runtimeAdmission: paperImplementationRuntimeAdmissionService,
      resultClaimDossier: paperImplementationResultClaimDossierService,
    });
  // D1 coordinator: only runtime slot services + own repository + project
  // preflight + the narrow decision-queue writer — structurally no domain
  // authority repositories. The writer is deliberately wrapped to an
  // enqueue-only object literal (W4) so the coordinator's runtime surface
  // cannot reach the rest of the harness repository.
  const paperImplementationRunCoordinatorService = new PaperImplementationRunCoordinatorService({
    coordinatorRepository: paperImplementationCoordinatorRepository,
    projectRepository: paperImplementationRepository,
    decisionQueueWriter: {
      enqueueDecisionWorkQueueItem: (item) =>
        paperImplementationAiWorkflowHarnessRepository.enqueueDecisionWorkQueueItem(item),
    },
    // B3: read-only in-chain lookback — the coordinator transcribes admitted
    // upstream final artifact proposal bodies into consuming lane-A slot
    // requests; never a write surface.
    runtimeArtifactReader: {
      findRuntimeArtifactById: (implementationProjectId, runtimeArtifactId) =>
        paperImplementationRuntimeRepository.findRuntimeArtifactById(implementationProjectId, runtimeArtifactId),
    },
    routePlanningRuntime: paperImplementationRoutePlanningRuntimeService,
    validationCyclePlanningRuntime: paperImplementationValidationCyclePlanningRuntimeService,
    feasibilityPlanningRuntime: paperImplementationFeasibilityPlanningRuntimeService,
    motiveDecompositionRuntime: paperImplementationMotiveDecompositionRuntimeService,
    motiveEvolutionRuntime: paperImplementationMotiveEvolutionRuntimeService,
    evidenceBoardCurationRuntime: paperImplementationEvidenceBoardCurationRuntimeService,
    crossBoardSynthesisRuntime: paperImplementationCrossBoardSynthesisRuntimeService,
    // T-133 confirm-and-continue: read-only recheck of the referenced
    // MotiveEvolutionDecision + its consumed confirmation — object-literal
    // wrapped like the reader above, never a write surface.
    motiveDecisionReader: {
      findMotiveEvolutionDecisionById: (implementationProjectId, decisionId) =>
        paperImplementationMotiveRepository.findMotiveEvolutionDecisionById(implementationProjectId, decisionId),
    },
    confirmationReader: {
      findHumanConfirmationRecordById: (implementationProjectId, confirmationRecordId) =>
        paperImplementationHumanConfirmationRepository.findHumanConfirmationRecordById(
          implementationProjectId,
          confirmationRecordId,
        ),
    },
  });
  const paperImplementationScientificContinuationOwnerStateReader =
    new PaperImplementationScientificContinuationOwnerStateReader({
      scientificHandoff: scientificHandoffReader,
      projectRepository: paperImplementationRepository,
      motiveRepository: paperImplementationMotiveRepository,
      validationRepository: paperImplementationValidationRepository,
      coordinatorReader: paperImplementationRunCoordinatorService,
      experimentLineageRepository: paperImplementationExperimentLineageV2Repository,
      experimentSpineRepository: paperImplementationExperimentSpineV2Repository,
      scientificValidationRepository: experimentFoundationScientificValidationV2Repository,
      executionCapability: (runId, readOnly) => experimentFoundationRealProviderIntakeV2Service.inspectStart(runId, { readOnly }),
      async supportsEnvelope(bundle) {
        const snapshot = bundle.revision.work_order_revision;
        const target = snapshot.asset_dependencies.find((ref) => ref.asset_type === 'EvaluationProtocol');
        if (!target || snapshot.work_order_schema_version !== 'v2') return false;
        try {
          const result = await experimentFoundationV2Service.revalidateReadiness({ target,
            readiness_attestation_id: snapshot.readiness_attestation_id,
            expected_dependencies: snapshot.asset_dependencies.filter((ref) => ref !== target) });
          return result.attestation.status === 'passed' && result.attestation.attestation_hash === snapshot.readiness_attestation_hash
            && result.attestation.qualification_snapshot.all_required_rules_supported;
        } catch (error) { if (error instanceof AppError) return false; throw error; }
      },
      closureReader: closedCycleSnapshotReader,
      resultClaimDossierRepository: paperImplementationResultClaimDossierRepository,
    });
  const paperImplementationScientificContinuationService =
    new PaperImplementationScientificContinuationService({
      preparations: experimentPreparationService,
      scientificFinalizer: experimentScientificFinalizationService,
      ownerStateReader: paperImplementationScientificContinuationOwnerStateReader,
      coordinator: paperImplementationRunCoordinatorService,
    });
  const paperImplementationEvidenceBoardHandoffService =
    new PaperImplementationEvidenceBoardHandoffService({
      projectRepository: paperImplementationRepository,
      motiveRepository: paperImplementationMotiveRepository,
      evidenceMapRepository: topicSelectionEvidenceMapRepository,
      literatureRepository,
      runtimeRepository: paperImplementationRuntimeRepository,
      traceKernel: paperImplementationTraceKernelService,
      boardWriter: paperImplementationMotiveEvidenceBoardService,
      coordinator: paperImplementationRunCoordinatorService,
    });
  const paperImplementationValidationCycleHandoffService =
    new PaperImplementationValidationCycleHandoffService({
      projectRepository: paperImplementationRepository,
      motiveRepository: paperImplementationMotiveRepository,
      validationRepository: paperImplementationValidationRepository,
      runtimeRepository: paperImplementationRuntimeRepository,
      traceKernel: paperImplementationTraceKernelService,
      cycleWriter: paperImplementationValidationCyclePlanningService,
      coordinator: paperImplementationRunCoordinatorService,
    });
  const paperImplementationController = new PaperImplementationController({
    topicContext: paperImplementationTopicContextService,
    intakeBootstrap: paperImplementationIntakeBootstrapService,
    topicHandoff: paperImplementationTopicHandoffService,
    coreMotiveHandoff: paperImplementationCoreMotiveHandoffService,
    evidenceBoardHandoff: paperImplementationEvidenceBoardHandoffService,
    validationCycleHandoff: paperImplementationValidationCycleHandoffService,
    scientificContinuation: paperImplementationScientificContinuationService,
    traceKernel: paperImplementationTraceKernelService,
    motiveEvidenceBoard: paperImplementationMotiveEvidenceBoardService,
    validationCyclePlanning: paperImplementationValidationCyclePlanningService,
    workOrderExperimentBridge: paperImplementationWorkOrderExperimentBridgeService,
    resultClaimDossier: paperImplementationResultClaimDossierService,
    aiWorkflowHarness: paperImplementationAiWorkflowHarnessService,
    runtimeAdmission: paperImplementationRuntimeAdmissionService,
    traceIntegrityDebateRuntime: paperImplementationTraceIntegrityDebateRuntimeService,
    p1RuntimeReview: paperImplementationP1RuntimeReviewService,
    resultAnalysisRuntime: paperImplementationResultAnalysisRuntimeService,
    experimentPlanningRuntime: paperImplementationExperimentPlanningRuntimeService,
    routePlanningRuntime: paperImplementationRoutePlanningRuntimeService,
    validationCyclePlanningRuntime: paperImplementationValidationCyclePlanningRuntimeService,
    feasibilityPlanningRuntime: paperImplementationFeasibilityPlanningRuntimeService,
    crossBoardSynthesisRuntime: paperImplementationCrossBoardSynthesisRuntimeService,
    evidenceBoardCurationRuntime: paperImplementationEvidenceBoardCurationRuntimeService,
    motiveDecompositionRuntime: paperImplementationMotiveDecompositionRuntimeService,
    motiveEvolutionRuntime: paperImplementationMotiveEvolutionRuntimeService,
    runtimeDomainGate: paperImplementationRuntimeDomainGateService,
    runCoordinator: paperImplementationRunCoordinatorService,
    runtimeTelemetry: paperImplementationRuntimeTelemetryService,
    humanConfirmation: paperImplementationHumanConfirmationService,
    auditCheckpoint: paperImplementationAuditCheckpointService,
    liveExperimentAdapter: paperImplementationLiveExperimentAdapterService,
    providerVarianceEvaluation: paperImplementationProviderVarianceEvaluationService,
  });
  const topicSelectionV1cController = new TopicSelectionV1cController(
    topicSelectionV1cPromotionInputService,
    topicSelectionV1cPromotionGateService,
    topicSelectionV1cHumanPromotionDecisionService,
    topicSelectionV1cPaperProjectBridgeService,
    topicSelectionV1cDownstreamFeedbackRecheckService,
    topicSelectionOfflineEvaluationReplayService,
    topicSelectionV1cN2BoundedDebateCoordinator,
    topicSelectionV1cN4DelegatedPromotionDecisionService,
  );
  const literatureAcquisitionSettingsService = new LiteratureAcquisitionSettingsService(
    applicationSettingsRepository,
    llmConfig,
  );
  const literatureAcquisitionSettingsController = new LiteratureAcquisitionSettingsController(
    literatureAcquisitionSettingsService,
  );
  const literatureContentProcessingSettingsController = new LiteratureContentProcessingSettingsController(
    literatureContentProcessingSettingsService,
  );
  const literatureFlowService = new LiteratureFlowService(
    literatureRepository,
    literatureContentProcessingSettingsService,
    llmGateway,
  );
  const literatureService = new LiteratureService(
    literatureRepository,
    repository,
    literatureContentProcessingSettingsService,
    {
      literatureFlowService,
      literatureRetrievalService,
      evidenceActivationService: literatureEvidenceActivationService,
      literatureAcquisitionSettingsService,
      llmGateway,
      identifierFetchImpl: options.literatureIdentifierFetchImpl,
    },
  );
  const localSnapshotLiteratureRetrievalService = new LiteratureRetrievalService(
    literatureRepository,
    literatureContentProcessingSettingsService,
    llmGateway,
  );
  const topicSelectionResearchArenaRetrievalService = new TopicSelectionResearchArenaRetrievalService({
    retriever: { retrieve: (request) => literatureService.retrieveLiterature(request) },
    localRetriever: {
      retrieve: async (request, literatureIds) => {
        const candidateVersions = await literatureRepository
          .listActiveEmbeddingVersionsByLiteratureIds(literatureIds);
        const chunks = await literatureRepository.listEmbeddingChunksByEmbeddingVersionIds(
          candidateVersions.map((version) => version.id),
        );
        const response = await localSnapshotLiteratureRetrievalService.retrieveFromPgvectorCandidates(request, {
          candidateVersions,
          candidates: chunks.map((chunk) => ({
            ...chunk,
            vectorScore: 0,
            negativeInnerProduct: 0,
          })),
          queryEmbeddingTelemetry: null,
        });
        return filterLocalSnapshotLexicalMatches(response);
      },
    },
    snapshotReader: topicSelectionControlPlaneService,
    literatureSnapshotReader: topicSelectionSearchResourceService,
    evidenceMapRepository: topicSelectionEvidenceMapRepository,
    searchRunRecorder: topicSelectionSearchResourceService,
    evidencePacketResolver: topicSelectionResearchEvidencePacketService,
    artifactRecorder: topicSelectionControlPlaneService,
  });
  const topicSelectionResearchArenaRetrievalController =
    new TopicSelectionResearchArenaRetrievalController(topicSelectionResearchArenaRetrievalService);
  const topicSelectionEvidenceConvergenceCoordinatorService =
    new TopicSelectionEvidenceConvergenceCoordinatorService({
      searchResources: topicSelectionSearchResourceService,
      retriever: { retrieve: (request) => literatureService.retrieveLiterature(request) },
      scopedRetriever: {
        retrieve: async (request, literatureIds) => {
          const candidateVersions = await literatureRepository
            .listActiveEmbeddingVersionsByLiteratureIds(literatureIds);
          const chunks = await literatureRepository.listEmbeddingChunksByEmbeddingVersionIds(
            candidateVersions.map((version) => version.id),
          );
          const response = await localSnapshotLiteratureRetrievalService.retrieveFromPgvectorCandidates(request, {
            candidateVersions,
            candidates: chunks.map((chunk) => ({
              ...chunk,
              vectorScore: 0,
              negativeInnerProduct: 0,
            })),
            queryEmbeddingTelemetry: null,
          });
          return filterLocalSnapshotLexicalMatches(response);
        },
      },
      evidenceMapReader: topicSelectionEvidenceMapRepository,
    });
  const topicSelectionEvidenceConvergenceRoundService =
    new TopicSelectionEvidenceConvergenceRoundService({
      controlPlane: topicSelectionControlPlaneService,
      evidenceMaps: topicSelectionEvidenceMapRepository,
      searchResources: topicSelectionSearchResourceService,
      arena: topicSelectionResearchArenaService,
      debateCore: new TopicSelectionBoundedDebateCoreService({
        controlPlane: topicSelectionControlPlaneService,
        agentOrchestrator: topicSelectionV1aAgentOrchestratorService,
      }),
      contextProfiles: topicSelectionContextPolicyProfileRegistryService,
      evidencePacketResolver: topicSelectionResearchEvidencePacketService,
      checkpoints: topicSelectionResearchCheckpointService,
    });
  const topicSelectionEvidenceConvergenceController = new TopicSelectionEvidenceConvergenceController(
    topicSelectionEvidenceConvergenceCoordinatorService,
    topicSelectionEvidenceMapService,
    topicSelectionEvidenceConvergenceRoundService,
  );
  const literatureClusterService = new LiteratureClusterService(literatureRepository);
  const literatureBackfillService = new LiteratureBackfillService(literatureRepository, literatureFlowService, {
    resolvePreferredKeyContentMethod: () => literatureContentProcessingSettingsService.resolvePreferredKeyContentMethod(),
  });
  // T-130 W-06 (D8): import auto-advance gate (default OFF via settings) — quality-tiered
  // AUTO_ADVANCE backfill jobs for newly imported literature.
  const literatureAutoAdvanceService = new LiteratureAutoAdvanceService(
    literatureRepository,
    literatureBackfillService,
    literatureContentProcessingSettingsService,
  );
  const literatureController = new LiteratureController(
    literatureService,
    literatureClusterService,
    literatureAutoAdvanceService,
  );
  const literatureBackfillController = new LiteratureBackfillController(literatureBackfillService);
  const literatureFulltextAcquisitionService = new LiteratureFulltextAcquisitionService(
    literatureRepository,
    literatureService,
    literatureAcquisitionSettingsService,
  );
  const literatureFulltextAcquisitionController = new LiteratureFulltextAcquisitionController(
    literatureFulltextAcquisitionService,
  );
  const autoPullService = new AutoPullService(
    autoPullRepository,
    literatureService,
    {
      contentProcessingSettingsService: literatureContentProcessingSettingsService,
      acquisitionSettingsService: literatureAcquisitionSettingsService,
      llmGateway,
      sourceRuntimeStore: literatureRepository,
      autoAdvanceService: literatureAutoAdvanceService,
    },
  );
  const autoPullController = new AutoPullController(autoPullService);
  const topicSettingsController = new TopicSettingsController(autoPullService);
  const autoPullScheduler = createAutoPullScheduler(autoPullService);

  const paperWorkspaceProjectionService = new PaperWorkspaceProjectionService({
    workspaceRepo: paperWorkspaceRepository,
    titleCardReader: titleCardManagementService,
    checkpointService: topicSelectionResearchCheckpointService,
    searchResourceRepo: topicSelectionSearchResourceRepository,
    evidenceMapRepo: topicSelectionEvidenceMapRepository,
    checkpointRepo: topicSelectionResearchCheckpointRepository,
    needValidationRepo: topicSelectionNeedValidationRepository,
    v1bIntakeRepo: topicSelectionV1bIntakeRepository,
    v1bSliceRepo: topicSelectionV1bResearchSliceRepository,
    v1bQuestionRepo: topicSelectionV1bTopicQuestionRepository,
    v1bValueRepo: topicSelectionV1bValueAssessmentRepository,
    v1bPackageRepo: topicSelectionV1bTopicPackageRepository,
    v1bRunCoordinator: topicSelectionV1bRunCoordinatorService,
    v1cInputRepo: topicSelectionV1cPromotionInputRepository,
    v1cGateRepo: topicSelectionV1cPromotionGateRepository,
    v1cDecisionRepo: topicSelectionV1cHumanPromotionDecisionRepository,
    v1cBridgeRepo: topicSelectionV1cPaperProjectBridgeRepository,
    controlPlane: topicSelectionControlPlaneService,
    piRepo: paperImplementationRepository,
    piMotiveRepo: paperImplementationMotiveRepository,
    piValidationRepo: paperImplementationValidationRepository,
    piWorkorderRepo: paperImplementationWorkOrderRepository,
    piDossierRepo: paperImplementationResultClaimDossierRepository,
    piTraceRepo: paperImplementationTraceRepository,
    piHumanConfirmRepo: paperImplementationHumanConfirmationRepository,
    piAuditCheckpointRepo: paperImplementationAuditCheckpointRepository,
    piClosureV2Repo: paperImplementationValidationCycleClosureV2Repository,
    piRuntimeRepo: paperImplementationRuntimeRepository,
    piCycleReadinessService: paperImplementationCycleReadinessV2Service,
    piScientificInvocationRepo: scientificInvocationRepository ?? undefined,
    efAuthRepo: experimentFoundationExecutionAuthorizationV2Repository,
    efExecutionV2Repo: experimentFoundationExecutionV2Repository,
    efScientificValidationRepo: experimentFoundationScientificValidationV2Repository,
    efRealProviderIntakeService: experimentFoundationRealProviderIntakeV2Service,
    piExperimentLineageV2Repo: paperImplementationExperimentLineageV2Repository,
    piExperimentSpineV2Repo: paperImplementationExperimentSpineV2Repository,
    experimentPreparationRepo: experimentPreparationRepository ?? undefined,
  });
  const privilegedAuth =
    options.privilegedAuthManager
    ?? new DesktopPrivilegedAuthManager({ repoRoot: resolvedRepoRoot });

  let boundPort: number | null = options.loopbackBoundPort ?? null;
  const devServerPort =
    options.devServerPort ?? (Number(process.env.DESKTOP_DEV_PORT ?? '5173') || 5173);
  const loopbackSecurityGuardEnabled = options.loopbackSecurityGuardEnabled ?? false;

  app.addHook(
    'onRequest',
    createLoopbackSecurityGuardHook({
      enabled: loopbackSecurityGuardEnabled,
      getBoundPort: () => boundPort,
      devServerPort,
      authManager: privilegedAuth,
    }),
  );

  const paperWorkspaceService = new PaperWorkspaceService({
    workspaceRepo: paperWorkspaceRepository,
    projectionService: paperWorkspaceProjectionService,
    titleCardManager: titleCardManagementService,
    titleCardBasketReader: titleCardManagementService,
    literatureScopeReader: literatureRepository,
    topicProfileReader: autoPullRepository,
    topicProfileCreator: autoPullService,
    researchLifecycleRepo: repository,
    bridgeRepo: topicSelectionV1cPaperProjectBridgeRepository,
    piRepo: paperImplementationRepository,
    v1bIntakeRepo: topicSelectionV1bIntakeRepository,
    v1bSliceRepo: topicSelectionV1bResearchSliceRepository,
    v1bQuestionRepo: topicSelectionV1bTopicQuestionRepository,
    evidenceMapRepo: topicSelectionEvidenceMapRepository,
    needValidationRepo: topicSelectionNeedValidationRepository,
    checkpointRepo: topicSelectionResearchCheckpointRepository,
    controlPlane: topicSelectionControlPlaneService,
    v1bRunCoordinator: topicSelectionV1bRunCoordinatorService,
    pathGuard: {
      async assertWorkspaceDirAllowed(workspaceDir: string) {
        try {
          return await assertPathNotN7Protected(workspaceDir, {
            repoRoot: resolvedRepoRoot,
            ...(options.runtimeDir ? { runtimeDir: options.runtimeDir } : {}),
          });
        } catch (err) {
          if (err instanceof N7ProtectedAccessError) {
            throw new AppError(403, 'N7_PROTECTED_PATH_ACCESS_DENIED', err.message, err.details);
          }
          throw err;
        }
      },
      async readWorkspaceFileSafe(workspaceDir: string, relPath: string) {
        try {
          return await readUnprotectedFile(path.resolve(workspaceDir, relPath), {
            repoRoot: resolvedRepoRoot,
            ...(options.runtimeDir ? { runtimeDir: options.runtimeDir } : {}),
          });
        } catch (err) {
          if (err instanceof N7ProtectedAccessError) {
            throw new AppError(403, 'N7_PROTECTED_PATH_ACCESS_DENIED', err.message, err.details);
          }
          throw err;
        }
      },
      async reserveWorkspaceDir(ownerId: string, workspaceDir: string) {
        try {
          await reservePathInProtocol(
            {
              ownerId,
              kind: 'workspace_dir',
              path: workspaceDir,
              storeId: workspaceStoreId,
              ...(isEphemeralWorkspaceStore ? { ephemeral: true, ownerPid: process.pid } : {}),
            },
            {
              repoRoot: resolvedRepoRoot,
              ...(options.runtimeDir ? { runtimeDir: options.runtimeDir } : {}),
            },
          );
        } catch (err) {
          if (err instanceof N7ProtectedAccessError && err.code === 'N7_PATH_RESERVATION_CONFLICT') {
            throw new AppError(409, 'WORKSPACE_DIR_OVERLAP', err.message, err.details);
          }
          if (err instanceof N7ProtectedAccessError) {
            throw new AppError(403, 'N7_PROTECTED_PATH_ACCESS_DENIED', err.message, err.details);
          }
          throw err;
        }
      },
      async releaseWorkspaceDir(ownerId: string) {
        await releasePathReservation(ownerId, 'workspace_dir', {
          repoRoot: resolvedRepoRoot,
          ...(options.runtimeDir ? { runtimeDir: options.runtimeDir } : {}),
        });
      },
      async reconcileWorkspaceDirReservations(activeWorkspaceIds: readonly string[]) {
        return reconcileStorePathReservations(
          workspaceStoreId,
          'workspace_dir',
          activeWorkspaceIds,
          {
            repoRoot: resolvedRepoRoot,
            ...(options.runtimeDir ? { runtimeDir: options.runtimeDir } : {}),
          },
        );
      },
    },
    // R7-P2-6: Verify durable native receipts/traces for orphaned 'claimed' commands during startup
    // recovery before falling back to 'ambiguous'.
    verifyOrphanedCommandOutcome: async (cmd) => {
      const createdAtMs = Date.parse(cmd.created_at);
      const isAtOrAfterCmd = (iso: string | null | undefined): boolean => {
        if (!iso) return false;
        const ts = Date.parse(iso);
        return Number.isFinite(ts) && (!Number.isFinite(createdAtMs) || ts >= createdAtMs);
      };

      if (cmd.action_scope === 'topic_selection.advance_single_step') {
        const req = cmd.canonical_request;
        const workflowRunId = typeof req.workflow_run_id === 'string' ? req.workflow_run_id : '';
        const targetNodeId =
          typeof req.expected_target_node_id === 'string' ? req.expected_target_node_id : '';
        if (!workflowRunId || !targetNodeId) {
          return null;
        }
        const workspace = await paperWorkspaceRepository
          .findWorkspaceById(cmd.workspace_id)
          .catch(() => null);
        const titleCardId =
          workspace?.title_card_id
          ?? (workflowRunId.startsWith('v1a_seed:')
            ? workflowRunId.slice('v1a_seed:'.length)
            : workflowRunId.startsWith('v1a:')
              ? workflowRunId.slice(4)
              : workflowRunId.startsWith('v1c:')
                ? workflowRunId.slice(4)
                : null);

        // R8-P2-4: Match the dispatcher's exact canonical target node IDs & workflow_run_id prefixes.
        if (targetNodeId.startsWith('topic-selection.v1a.')) {
          if (!titleCardId) return null;
          if (
            targetNodeId === 'topic-selection.v1a.bootstrap-topic-seed.v1'
            || targetNodeId === 'topic-selection.v1a.create-topic-seed.v1'
          ) {
            const seeds = await topicSelectionSearchResourceRepository
              .listTopicSeedsByTitleCardId(titleCardId)
              .catch(() => []);
            const hit = seeds.find((s) => isAtOrAfterCmd(s.created_at));
            if (hit) {
              return {
                claim_status: 'completed',
                receipt_ref: { verified_from: 'v1a_topic_seed', topic_seed_id: hit.topic_seed_id },
              };
            }
          } else if (targetNodeId === 'topic-selection.v1a.create-search-plan.v1') {
            const plans = await topicSelectionSearchResourceRepository
              .listSearchPlansByTitleCardId(titleCardId)
              .catch(() => []);
            const hit = plans.find((p) => isAtOrAfterCmd(p.created_at));
            if (hit) {
              return {
                claim_status: 'completed',
                receipt_ref: { verified_from: 'v1a_search_plan', search_plan_id: hit.search_plan_id },
              };
            }
          } else if (targetNodeId === 'topic-selection.v1a.record-search-run.v1') {
            const explicitPlanId = workflowRunId.startsWith('v1a_run:')
              ? workflowRunId.slice('v1a_run:'.length)
              : null;
            const targetPlanId =
              explicitPlanId
              ?? (
                await topicSelectionSearchResourceRepository
                  .listSearchPlansByTitleCardId(titleCardId)
                  .catch(() => [])
              )[0]?.search_plan_id
              ?? null;
            const run = targetPlanId
              ? await topicSelectionSearchResourceRepository
                  .findSearchRunBySearchPlanId(targetPlanId)
                  .catch(() => null)
              : null;
            if (run && isAtOrAfterCmd(run.created_at)) {
              return {
                claim_status: 'completed',
                receipt_ref: { verified_from: 'v1a_search_run', search_run_id: run.search_run_id },
              };
            }
          } else if (targetNodeId === 'topic-selection.v1a.build-evidence-map.v1') {
            // R30-P1-2: Require an exact harness completion receipt bound to this command's
            // workflow_run_id and node_attempt_id (never settle using an unrelated EvidenceMap
            // published by another search run on the same TitleCard).
            const expectedAttemptId = `pw_v1a_emap_${cmd.id}`;
            const submissionKey = `v1a-codex-submission:${canonicalHash([
              cmd.workspace_id ?? null,
              titleCardId,
              workflowRunId,
              targetNodeId,
              expectedAttemptId,
            ])}`;
            const [claimArt, receiptArt] = await Promise.all([
              topicSelectionControlPlaneService
                .getArtifactRefByStableKey(submissionKey)
                .catch(() => null),
              topicSelectionControlPlaneService
                .getArtifactRefByStableKey(`${submissionKey}:result`)
                .catch(() => null),
            ]);
            let verifiedEvidenceMapId: string | null = null;
            let verifiedFrom: 'v1a_evidence_map_submission_receipt' | 'v1a_evidence_map_trace' =
              'v1a_evidence_map_submission_receipt';
            if (
              claimArt
              && receiptArt
              && claimArt.payload
              && receiptArt.payload
              && claimArt.checksum === canonicalHash(claimArt.payload)
              && receiptArt.checksum === canonicalHash(receiptArt.payload)
              && claimArt.payload.schema_version === 'V1aCodexSubmissionClaim@v1'
              && receiptArt.payload.schema_version === 'V1aCodexSubmissionResult@v1'
              && receiptArt.payload.owner === claimArt.payload.owner
              && receiptArt.payload.request_hash === claimArt.payload.request_hash
            ) {
              const resultObj =
                receiptArt.payload.result && typeof receiptArt.payload.result === 'object'
                  ? (receiptArt.payload.result as Record<string, unknown>)
                  : null;
              const nodeResult =
                resultObj?.node_result && typeof resultObj.node_result === 'object'
                  ? (resultObj.node_result as Record<string, unknown>)
                  : null;
              const mapRef =
                nodeResult?.evidence_map_ref && typeof nodeResult.evidence_map_ref === 'object'
                  ? (nodeResult.evidence_map_ref as Record<string, unknown>)
                  : null;
              if (
                nodeResult?.status === 'succeeded'
                && typeof mapRef?.ref_id === 'string'
                && mapRef.ref_id.trim().length > 0
              ) {
                verifiedEvidenceMapId = mapRef.ref_id.trim();
              }
            }
            if (!verifiedEvidenceMapId) {
              // Secondary exact check: if the harness persisted its own node trace for this exact
              // attempt before the outer submission wrapper recorded :result, verify trace lineage.
              const runArtifacts = await topicSelectionControlPlaneService
                .listArtifactRefsByWorkflowRunId(workflowRunId)
                .catch(() => []);
              const traceHit = runArtifacts.find((art) => {
                if (art.artifact_kind !== 'trace' || !art.payload || typeof art.payload !== 'object') {
                  return false;
                }
                const payload = art.payload as Record<string, unknown>;
                const nodeResult =
                  payload.node_result && typeof payload.node_result === 'object'
                    ? (payload.node_result as Record<string, unknown>)
                    : null;
                const mapRef =
                  nodeResult?.evidence_map_ref && typeof nodeResult.evidence_map_ref === 'object'
                    ? (nodeResult.evidence_map_ref as Record<string, unknown>)
                    : null;
                return (
                  payload.node_id === targetNodeId
                  && payload.workflow_run_id === workflowRunId
                  && payload.node_attempt_id === expectedAttemptId
                  && payload.node_status === 'succeeded'
                  && typeof mapRef?.ref_id === 'string'
                  && mapRef.ref_id.trim().length > 0
                );
              });
              if (traceHit?.payload && typeof traceHit.payload === 'object') {
                const nodeResult = (traceHit.payload as Record<string, unknown>).node_result as Record<string, unknown>;
                const mapRef = nodeResult.evidence_map_ref as Record<string, unknown>;
                verifiedEvidenceMapId = String(mapRef.ref_id).trim();
                verifiedFrom = 'v1a_evidence_map_trace';
              }
            }
            if (verifiedEvidenceMapId) {
              const maps = await topicSelectionEvidenceMapRepository
                .listEvidenceMapsByTitleCardId(titleCardId)
                .catch(() => []);
              const hit = maps.find((m) => m.evidence_map_id === verifiedEvidenceMapId);
              if (hit) {
                return {
                  claim_status: 'completed',
                  receipt_ref: {
                    verified_from: verifiedFrom,
                    evidence_map_id: hit.evidence_map_id,
                    node_attempt_id: expectedAttemptId,
                  },
                };
              }
            }
          } else if (targetNodeId === 'topic-selection.v1a.assess-evidence-strength.v1') {
            const explicitMapId = workflowRunId.startsWith('v1a_strength:')
              ? workflowRunId.slice('v1a_strength:'.length)
              : null;
            const mapId =
              explicitMapId
              ?? (
                await topicSelectionEvidenceMapRepository
                  .listEvidenceMapsByTitleCardId(titleCardId)
                  .catch(() => [])
              ).find((m) => m.status === 'ready' && m.freshness_status === 'current')?.evidence_map_id
              ?? null;
            const strengths = mapId
              ? await topicSelectionEvidenceMapRepository
                  .listEvidenceStrengthAssessmentsByEvidenceMapId(mapId)
                  .catch(() => [])
              : [];
            const hit = strengths.find((s) => isAtOrAfterCmd(s.created_at));
            if (hit) {
              return {
                claim_status: 'completed',
                receipt_ref: {
                  verified_from: 'v1a_evidence_strength',
                  evidence_strength_assessment_id: hit.evidence_strength_assessment_id,
                },
              };
            }
          } else if (targetNodeId === 'topic-selection.v1a.generate-need-candidate.v1') {
            const explicitMapId = workflowRunId.startsWith('v1a_need:')
              ? workflowRunId.slice('v1a_need:'.length)
              : null;
            const candidates = await topicSelectionNeedValidationRepository
              .listNeedCandidatesByTitleCardId(titleCardId)
              .catch(() => []);
            const hit = candidates.find(
              (c) =>
                isAtOrAfterCmd(c.created_at)
                && (!explicitMapId || c.evidence_map_ref?.ref_id === explicitMapId),
            );
            if (hit) {
              return {
                claim_status: 'completed',
                receipt_ref: {
                  verified_from: 'v1a_need_candidate',
                  need_candidate_id: hit.need_candidate_id,
                },
              };
            }
          } else if (targetNodeId === 'topic-selection.v1a.validate-need-adjudication.v1') {
            const explicitCandidateId = workflowRunId.startsWith('v1a_adj:')
              ? workflowRunId.slice('v1a_adj:'.length)
              : null;
            const adjs = await topicSelectionNeedValidationRepository
              .listAdjudicationResultsByTitleCardId(titleCardId)
              .catch(() => []);
            const hit = adjs.find(
              (a) =>
                isAtOrAfterCmd(a.created_at)
                && (!explicitCandidateId || a.need_candidate_id === explicitCandidateId),
            );
            if (hit) {
              return {
                claim_status: 'completed',
                receipt_ref: {
                  verified_from: 'v1a_need_adjudication',
                  adjudication_result_id: hit.adjudication_result_id,
                },
              };
            }
          } else if (
            targetNodeId === 'topic-selection.v1a.publish-v1b-input-bundle.v1'
            || targetNodeId === 'topic-selection.v1a.export-v1b-bundle.v1'
          ) {
            const explicitNeedId = workflowRunId.startsWith('v1a_bundle:')
              ? workflowRunId.slice('v1a_bundle:'.length)
              : null;
            const needIds = explicitNeedId
              ? [explicitNeedId]
              : (
                  await topicSelectionNeedValidationRepository
                    .listValidatedNeedsByTitleCardId(titleCardId)
                    .catch(() => [])
                ).map((n) => n.validated_need_id);
            for (const needId of needIds) {
              const bundles = await topicSelectionNeedValidationRepository
                .listV1aToV1bInputBundlesByValidatedNeedId(needId)
                .catch(() => []);
              const hit = bundles.find((b) => isAtOrAfterCmd(b.created_at));
              if (hit) {
                return {
                  claim_status: 'completed',
                  receipt_ref: {
                    verified_from: 'v1a_to_v1b_bundle',
                    v1b_input_bundle_id: hit.v1b_input_bundle_id,
                  },
                };
              }
            }
          }
          return null;
        }

        if (targetNodeId.startsWith('topic-selection.v1c.')) {
          if (!titleCardId) return null;
          if (
            targetNodeId === 'topic-selection.v1c.create-promotion-input-snapshot.v1'
            || targetNodeId === 'topic-selection.v1c.capture-promotion-input-snapshot.v1'
          ) {
            const explicitBundleId = workflowRunId.startsWith('v1c_promo:')
              ? workflowRunId.slice('v1c_promo:'.length)
              : null;
            if (explicitBundleId) {
              const snap = await topicSelectionV1cPromotionInputRepository
                .findSnapshotByBundleId(explicitBundleId)
                .catch(() => null);
              if (snap && isAtOrAfterCmd(snap.created_at)) {
                return {
                  claim_status: 'completed',
                  receipt_ref: {
                    verified_from: 'v1c_promotion_input_snapshot',
                    promotion_input_snapshot_id: snap.promotion_input_snapshot_id,
                  },
                };
              }
            } else {
              const packages = await topicSelectionV1bTopicPackageRepository
                .listPackagesByTitleCardId(titleCardId)
                .catch(() => []);
              for (const pkg of packages) {
                const bundle = await topicSelectionV1bTopicPackageRepository
                  .findV1cInputBundleByPackageId(pkg.topic_package_id)
                  .catch(() => null);
                if (!bundle) continue;
                const snap = await topicSelectionV1cPromotionInputRepository
                  .findSnapshotByBundleId(bundle.v1b_to_v1c_input_bundle_id)
                  .catch(() => null);
                if (snap && isAtOrAfterCmd(snap.created_at)) {
                  return {
                    claim_status: 'completed',
                    receipt_ref: {
                      verified_from: 'v1c_promotion_input_snapshot',
                      promotion_input_snapshot_id: snap.promotion_input_snapshot_id,
                    },
                  };
                }
              }
            }
          } else if (targetNodeId === 'topic-selection.v1c.create-promotion-decision-support.v1') {
            // R31-P2-1: Recover promotion support from its committed PromotionDecisionSupport bundle
            // using the deterministic CLI or bounded-debate support_run_key and verifying its frozen
            // snapshot lineage (the support service commits under a generated workflow ID, and the
            // single-agent CLI submission receipt on the caller's run is a diagnostic, not a trace).
            const snapshotId = workflowRunId.startsWith('v1c_promo_')
              ? workflowRunId.slice('v1c_promo_'.length)
              : null;
            if (snapshotId) {
              const nodeAttemptId = `v1c_support_${snapshotId}`;
              const cliRunKey = `v1c-cli-promotion:${canonicalHash([workflowRunId, nodeAttemptId])}`;
              const debateRunKey = canonicalHash([
                'v1c-n2-bounded-debate-v1',
                snapshotId,
                workflowRunId,
                nodeAttemptId,
              ]);
              const committedBundle =
                (await topicSelectionV1cPromotionGateRepository
                  .findSupportBundleBySupportRunKey(cliRunKey)
                  .catch(() => null))
                ?? (await topicSelectionV1cPromotionGateRepository
                  .findSupportBundleBySupportRunKey(debateRunKey)
                  .catch(() => null));
              const support = committedBundle?.promotion_decision_support ?? null;
              if (
                support
                && support.title_card_id === titleCardId
                && support.promotion_input_snapshot_id === snapshotId
              ) {
                const expectedSupportInputHash = sha256Text(
                  stableStringify({
                    mode: 'v1c_support',
                    title_card_id: titleCardId,
                    promotion_input_snapshot_id: support.promotion_input_snapshot_id,
                    promotion_input_snapshot_hash: support.promotion_input_snapshot_hash,
                  }),
                );
                if (cmd.target_source_hash && expectedSupportInputHash === cmd.target_source_hash) {
                  return {
                    claim_status: 'completed',
                    receipt_ref: {
                      verified_from: 'v1c_promotion_decision_support_bundle',
                      promotion_decision_support_id: support.promotion_decision_support_id,
                      support_run_key: support.support_run_key,
                    },
                  };
                }
              }
            }
          } else if (
            targetNodeId === 'topic-selection.v1c.create-promotion-gate-check.v1'
            || targetNodeId === 'topic-selection.v1c.run-promotion-gate-check.v1'
          ) {
            // R29-P1-2 & R30-P1-1: Match recovered promotion gate checks strictly to the claimed
            // command's frozen promotion_decision_support hash AND snapshot lineage. Note that
            // createPromotionGateCheckFromSupport generates its own internal gate workflow_run_id
            // while the workspace command records workflowRunId = `v1c_promo_${snapshotId}`, so
            // v1c_promo_* commands match on `promotion_input_snapshot_id` rather than comparing
            // against the gate's internal generated workflow_run_id.
            const gates = await topicSelectionV1cPromotionGateRepository
              .listGateChecksByTitleCardId(titleCardId)
              .catch(() => []);
            const hit = gates.find((g) => {
              if (!isAtOrAfterCmd(g.created_at)) return false;
              const expectedSupportHash = sha256Text(
                stableStringify({
                  mode: 'v1c_gate_check',
                  title_card_id: titleCardId,
                  promotion_decision_support_id: g.promotion_decision_support_id,
                }),
              );
              const supportMatches = Boolean(
                cmd.target_source_hash && expectedSupportHash === cmd.target_source_hash,
              );
              if (!supportMatches) return false;
              if (workflowRunId.startsWith('v1c_promo_')) {
                return workflowRunId === `v1c_promo_${g.promotion_input_snapshot_id}`;
              }
              if (workflowRunId && g.workflow_run_id) {
                return g.workflow_run_id === workflowRunId;
              }
              return true;
            });
            if (hit) {
              return {
                claim_status: 'completed',
                receipt_ref: {
                  verified_from: 'v1c_promotion_gate_check',
                  promotion_gate_check_id: hit.promotion_gate_check_id,
                  promotion_decision_support_id: hit.promotion_decision_support_id,
                  workflow_run_id: hit.workflow_run_id ?? workflowRunId ?? null,
                },
              };
            }
          }
          return null;
        }

        // Native v1b workflow run: inspect durable traces and Codex attempt terminal outcomes
        const effectiveRunId =
          targetNodeId === 'topic-selection.v1b.create-intake-snapshot.v1' && workflowRunId === 'v1b:bootstrap'
            ? `pw_n1_${cmd.id}`
            : workflowRunId;

        if (targetNodeId === 'topic-selection.v1b.create-intake-snapshot.v1' && titleCardId) {
          const snaps = await topicSelectionV1bIntakeRepository
            .listIntakeSnapshotsByTitleCardId(titleCardId)
            .catch(() => []);
          const hit = snaps.find(
            (s) => s.workflow_run_id === effectiveRunId && isAtOrAfterCmd(s.created_at),
          );
          if (hit) {
            return {
              claim_status: 'completed',
              receipt_ref: {
                verified_from: 'v1b_intake_snapshot',
                v1b_intake_snapshot_id: hit.v1b_intake_snapshot_id,
                workflow_run_id: hit.workflow_run_id,
              },
            };
          }
        }

        // R11-P1-2: Recover orphaned v1b commands ONLY from their exact dispatched native
        // node_attempt_id (never from loose timestamp matches or unauthenticated outcome blobs).
        // When exact attempt identity is absent or unmatched, return null to preserve 'ambiguous'.
        const rawDispatchedAttemptId =
          typeof req.dispatched_node_attempt_id === 'string' && req.dispatched_node_attempt_id.trim().length > 0
            ? req.dispatched_node_attempt_id.trim()
            : targetNodeId === 'topic-selection.v1b.create-intake-snapshot.v1'
              ? `pw_n1_${cmd.id}`
              : null;
        if (!rawDispatchedAttemptId) {
          return null;
        }

        const artifacts = await topicSelectionControlPlaneService
          .listArtifactRefsByWorkflowRunId(effectiveRunId)
          .catch(() => []);
        const matchingTrace = [...artifacts]
          .reverse()
          .find((art) => {
            if (art.artifact_kind !== 'trace') return false;
            const trace = art.payload as unknown as TopicSelectionV1bWorkflowHarnessTracePayload | null;
            return (
              trace?.payload_schema === TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_TRACE_PAYLOAD_SCHEMA_VERSION
              && trace.node_id === targetNodeId
              && trace.node_attempt_id === rawDispatchedAttemptId
            );
          });
        if (matchingTrace) {
          const trace = matchingTrace.payload as unknown as TopicSelectionV1bWorkflowHarnessTracePayload;
          if (
            trace.result?.gate_status === 'blocked'
            || trace.result?.route_decision === 'retry'
            || trace.result?.route_decision === 'loopback'
          ) {
            return {
              claim_status: 'failed_recoverable',
              receipt_ref: {
                verified_from: 'v1b_trace_halted',
                artifact_ref_id: matchingTrace.artifact_ref_id,
                workflow_run_id: effectiveRunId,
                node_id: targetNodeId,
                node_attempt_id: rawDispatchedAttemptId,
                gate_status: trace.result.gate_status,
                route_decision: trace.result.route_decision,
              },
            };
          }
          if (
            (trace.result?.gate_status === 'admitted'
              || trace.result?.gate_status === 'admitted_with_warnings')
            && (trace.result.route_decision === 'invoke_next'
              || trace.result.route_decision === 'stop_v1b_complete')
          ) {
            return {
              claim_status: 'completed',
              receipt_ref: {
                verified_from: 'v1b_trace',
                artifact_ref_id: matchingTrace.artifact_ref_id,
                workflow_run_id: effectiveRunId,
                node_id: targetNodeId,
                node_attempt_id: rawDispatchedAttemptId,
                gate_status: trace.result.gate_status,
                authority_ref: trace.result.authority_ref ?? null,
              },
            };
          }
          return null;
        }

        // Authenticate Codex attempt claims & outcomes strictly for (effectiveRunId, targetNodeId, rawDispatchedAttemptId):
        // EVERY claim belonging to this dispatched attempt must have a checksum-verified, owner/identity-matched
        // TopicSelectionCodexAttemptOutcome@v1 proving status === 'failed' and dispatch_outcome_certainty === 'confirmed_not_dispatched'.
        const byStableKey = new Map(
          artifacts
            .filter((art) => typeof art.stable_key === 'string' && art.stable_key.length > 0)
            .map((art) => [art.stable_key!, art]),
        );
        const matchingClaims = artifacts.filter((art) => {
          if (art.artifact_kind !== 'diagnostic' || !art.payload || !art.stable_key) return false;
          if (art.checksum !== canonicalHash(art.payload)) return false;
          const payload = art.payload as Record<string, unknown>;
          if (payload.schema_version !== 'TopicSelectionCodexAttemptClaim@v1') return false;
          if (payload.node_id !== targetNodeId) return false;
          const invAttemptId =
            typeof payload.invocation_attempt_id === 'string' ? payload.invocation_attempt_id : '';
          return (
            invAttemptId === rawDispatchedAttemptId
            || invAttemptId.startsWith(`${rawDispatchedAttemptId}:`)
          );
        });
        if (matchingClaims.length > 0) {
          const verifiedOutcomes: Array<{ artifact_ref_id: string; error_code: string }> = [];
          let allConfirmedNotDispatched = true;
          for (const claimArt of matchingClaims) {
            const claimPayload = claimArt.payload as Record<string, unknown>;
            const outcomeArt = byStableKey.get(`${claimArt.stable_key!}:outcome`);
            if (
              !outcomeArt
              || outcomeArt.artifact_kind !== 'diagnostic'
              || !outcomeArt.payload
              || outcomeArt.checksum !== canonicalHash(outcomeArt.payload)
            ) {
              allConfirmedNotDispatched = false;
              break;
            }
            const outPayload = outcomeArt.payload as Record<string, unknown>;
            const outcome = outPayload.outcome as Record<string, unknown> | null | undefined;
            if (
              outPayload.schema_version !== 'TopicSelectionCodexAttemptOutcome@v1'
              || outPayload.identity_hash !== claimPayload.identity_hash
              || outPayload.owner !== claimPayload.owner
              || outPayload.node_id !== targetNodeId
              || outPayload.invocation_attempt_id !== claimPayload.invocation_attempt_id
              || outcome?.status !== 'failed'
              || outcome?.dispatch_outcome_certainty !== 'confirmed_not_dispatched'
            ) {
              allConfirmedNotDispatched = false;
              break;
            }
            verifiedOutcomes.push({
              artifact_ref_id: outcomeArt.artifact_ref_id,
              error_code:
                typeof outcome.error_code === 'string'
                  ? outcome.error_code
                  : 'CONFIRMED_NOT_DISPATCHED',
            });
          }
          if (allConfirmedNotDispatched && verifiedOutcomes.length === matchingClaims.length) {
            return {
              claim_status: 'failed_recoverable',
              receipt_ref: {
                verified_from: 'codex_attempt_outcome',
                node_id: targetNodeId,
                node_attempt_id: rawDispatchedAttemptId,
                artifact_ref_id: verifiedOutcomes[0]!.artifact_ref_id,
                verified_outcome_artifact_ids: verifiedOutcomes.map((v) => v.artifact_ref_id),
                error_code: verifiedOutcomes[0]!.error_code,
                dispatch_outcome_certainty: 'confirmed_not_dispatched',
              },
            };
          }
        }
        return null;
      }

      if (cmd.action_scope === 'workspace.write_file') {
        const req = cmd.canonical_request;
        const relPath = typeof req.rel_path === 'string' ? req.rel_path : '';
        const expectedBeforeSha =
          typeof req.before_sha256 === 'string' ? req.before_sha256 : null;
        const expectedSha =
          typeof req.content === 'string'
            ? crypto.createHash('sha256').update(req.content, 'utf8').digest('hex')
            : typeof cmd.request_hash === 'string' && /^[a-f0-9]{64}$/i.test(cmd.request_hash)
              ? cmd.request_hash.toLowerCase()
              : null;
        if (!relPath || !expectedSha) {
          return null;
        }
        const workspace = await paperWorkspaceRepository
          .findWorkspaceById(cmd.workspace_id)
          .catch(() => null);
        if (!workspace) return null;
        const rootReal = await fs.realpath(workspace.workspace_dir).catch(() => workspace.workspace_dir);
        const absPath = path.resolve(rootReal, relPath);
        const relCheck = path.relative(rootReal, absPath);
        if (relCheck.startsWith('..') || path.isAbsolute(relCheck)) {
          return null;
        }
        const effectiveRuntimeDir = options.runtimeDir ?? resolveRuntimeDir({ repoRoot: resolvedRepoRoot });
        const writeLockPath = path.join(effectiveRuntimeDir, `workspace-write.${workspace.id}.lock`);
        const guardOpts = {
          repoRoot: resolvedRepoRoot,
          runtimeDir: effectiveRuntimeDir,
        };
        return withOsFileLock(writeLockPath, async () => {
          const safeCmdId = cmd.id.replace(/[^A-Za-z0-9_.-]/g, '_');
          const normalizedRel = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
          const conflictsDir = path.join(rootReal, '.my-researcher-conflicts');
          const conflictPath = path.join(conflictsDir, `${normalizedRel}.external-${safeCmdId}`);
          const displacedPath = path.join(rootReal, '.my-researcher-backups', `${safeCmdId}.displaced`);

          // R14-P1-1 / 02-architecture.md#L98 step (4): Check conflict backup FIRST so a crashed
          // writer that already detected an external edit is never misclassified as 'completed'.
          const conflictExists = await fs.lstat(conflictPath).then((st) => st.isFile()).catch(() => false);
          if (conflictExists) {
            return {
              claim_status: 'failed_recoverable' as const,
              receipt_ref: {
                verified_from: 'workspace_file_conflict_backup',
                error_code: 'WORKSPACE_FILE_MODIFIED_EXTERNALLY',
                rel_path: relPath,
                target_path: absPath,
                conflict_backup_path: conflictPath,
              },
            };
          }

          const displacedExists = await fs.lstat(displacedPath).then((st) => st.isFile()).catch(() => false);
          const liveBuf = await readUnprotectedFile(absPath, guardOpts).catch(() => null);

          if (displacedExists && !liveBuf) {
            // Interrupted after displacing targetPath and before link(tmpPath, targetPath):
            // restore non-overwriting via link(displacedPath, targetPath) + unlink(displacedPath).
            try {
              await fs.link(displacedPath, absPath);
              await fs.unlink(displacedPath).catch(() => {});
              return {
                claim_status: 'failed_recoverable' as const,
                receipt_ref: {
                  verified_from: 'workspace_file_restored_from_displaced',
                  rel_path: relPath,
                  target_path: absPath,
                },
              };
            } catch (err) {
              if (err && typeof err === 'object' && 'code' in err && (err as { code: string }).code === 'EEXIST') {
                await fs.mkdir(path.dirname(conflictPath), { recursive: true });
                await fs.rename(displacedPath, conflictPath);
                return {
                  claim_status: 'failed_recoverable' as const,
                  receipt_ref: {
                    verified_from: 'workspace_file_conflict_backup',
                    error_code: 'WORKSPACE_FILE_MODIFIED_EXTERNALLY',
                    rel_path: relPath,
                    target_path: absPath,
                    conflict_backup_path: conflictPath,
                  },
                };
              }
              return null;
            }
          }

          if (displacedExists && liveBuf && expectedBeforeSha !== null) {
            // R15-P2-5: Read displaced backup strictly through the N7 unprotected-access guard
            // and leave the command unresolved ('ambiguous') if N7 validation denies access.
            let displacedBuf: Buffer;
            try {
              displacedBuf = await readUnprotectedFile(displacedPath, guardOpts);
            } catch {
              return null;
            }
            const displacedSha = crypto.createHash('sha256').update(displacedBuf).digest('hex');
            if (displacedSha !== expectedBeforeSha) {
              await fs.mkdir(path.dirname(conflictPath), { recursive: true });
              await fs.rename(displacedPath, conflictPath);
              return {
                claim_status: 'failed_recoverable' as const,
                receipt_ref: {
                  verified_from: 'workspace_file_conflict_backup',
                  error_code: 'WORKSPACE_FILE_MODIFIED_EXTERNALLY',
                  rel_path: relPath,
                  target_path: absPath,
                  conflict_backup_path: conflictPath,
                },
              };
            }
          }

          if (!liveBuf) return null;
          const liveSha = crypto.createHash('sha256').update(liveBuf).digest('hex');
          if (liveSha === expectedSha) {
            return {
              claim_status: 'completed' as const,
              receipt_ref: {
                verified_from: 'workspace_file_sha256',
                rel_path: relPath,
                after_sha256: liveSha,
                ...(displacedExists ? { displaced_backup_path: displacedPath } : {}),
              },
            };
          }
          return null;
        });
      }
      return null;
    },
  });
  const paperWorkspaceLlmConfig = new LlmConfigLoader({
    llmRoot: options.repoRoot ? path.join(options.repoRoot, '.ai', 'llm') : undefined,
  });
  const paperWorkspaceWorkflowOrchestrator = new PaperWorkspaceWorkflowOrchestratorService({
    workspaceRepo: paperWorkspaceRepository,
    titleCardService: titleCardManagementService,
    literatureRepo: literatureRepository,
    searchResourceRepo: topicSelectionSearchResourceRepository,
    searchResourceService: topicSelectionSearchResourceService,
    evidenceMapRepo: topicSelectionEvidenceMapRepository,
    evidenceMapService: topicSelectionEvidenceMapService,
    needValidationRepo: topicSelectionNeedValidationRepository,
    needValidationService: topicSelectionNeedValidationService,
    checkpointRepo: topicSelectionResearchCheckpointRepository,
    v1aHarnessService: topicSelectionWorkflowHarnessService,
    v1bIntakeRepo: topicSelectionV1bIntakeRepository,
    v1bSliceRepo: topicSelectionV1bResearchSliceRepository,
    v1bQuestionRepo: topicSelectionV1bTopicQuestionRepository,
    v1bTopicPackageRepo: topicSelectionV1bTopicPackageRepository,
    v1bRunCoordinator: topicSelectionV1bRunCoordinatorService,
    controlPlane: topicSelectionControlPlaneService,
    v1cPromotionInputRepo: topicSelectionV1cPromotionInputRepository,
    v1cPromotionInputService: topicSelectionV1cPromotionInputService,
    v1cPromotionGateRepo: topicSelectionV1cPromotionGateRepository,
    v1cPromotionGateService: topicSelectionV1cPromotionGateService,
    v1cBoundedDebateCoordinator: topicSelectionV1cN2BoundedDebateCoordinator,
  });

  const paperWorkspaceAdapterRegistry = new OperatorAdapterRegistry([
    options.paperWorkspaceOperatorAdapter
      ?? new CodexWorkspaceOperatorAdapter({
        codexCliRunner: topicSelectionCodexCli?.runner ?? null,
        llmConfig: paperWorkspaceLlmConfig,
        productRepoRoot:
          options.repoRoot ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..'),
        verifyWriterLease: () => writerLeaseManager.verifyHeldOrThrow(),
      }),
  ]);
  const paperWorkspaceBroker = new PaperWorkspaceBrokerService({
    workspaceRepo: paperWorkspaceRepository,
    projectionService: paperWorkspaceProjectionService,
    adapterRegistry: paperWorkspaceAdapterRegistry,
    verifyWriterLease: () => writerLeaseManager.verifyHeldOrThrow(),
    ...(options.runtimeDir ? { runtimeDir: options.runtimeDir } : {}),
    ...(options.onBeforeWorkspaceWritePublish
      ? { onBeforeWorkspaceWritePublish: options.onBeforeWorkspaceWritePublish }
      : {}),
    evaluateContinuation:
      options.evaluateContinuationEnvelope
      ?? (async ({ workspaceId, targetNodeId, proposedEffects }) => {
        const workspace = await paperWorkspaceRepository.findWorkspaceById(workspaceId);
        if (!workspace?.title_card_id) {
          return { decision: 'allow', blockers: [] };
        }
        try {
          const [manifest, envelope] = await Promise.all([
            topicSelectionResearchCheckpointService.getStageManifest(workspace.title_card_id),
            topicSelectionResearchCheckpointService.getContinuationEnvelope(workspace.title_card_id),
          ]);
          const effects =
            proposedEffects && proposedEffects.length > 0
              ? proposedEffects
              : (['deterministic_local_write'] as const);
          const evaluation = await topicSelectionResearchCheckpointService.evaluateContinuationEnvelope(
            workspace.title_card_id,
            {
              schema_version: 'TopicSelectionResearchContinuationEnvelopeEvaluationInput@v1',
              envelope_hash: envelope.envelope_hash,
              manifest_hash: envelope.manifest_hash,
              proposed_effects: [...effects],
            },
          );
          if (evaluation.decision === 'continue') {
            return { decision: 'allow', blockers: [] };
          }
          if (evaluation.decision === 'refresh_envelope') {
            return { decision: 'refresh_envelope', blockers: evaluation.reason_codes };
          }
          const manifestRejected = manifest.stages[0]?.status === 'rejected';
          if (manifestRejected) {
            return {
              decision: 'stop_for_human',
              blockers: evaluation.reason_codes,
              manifest_rejected: true,
            };
          }
          // R24-P1-1: Distinguish exact gap-selection machine-adjudication preparation and
          // recorded blocking-objection / loopback revision steps while preserving the hard
          // HUMAN_DECISION_BOUNDARY_REACHED stop for actual gap confirmation or downstream advance.
          if (
            targetNodeId
            && evaluation.reason_codes.includes('HUMAN_DECISION_BOUNDARY_REACHED')
            && (await paperWorkspaceWorkflowOrchestrator.isContinuationBoundaryPreparationOrLoopbackAllowed(
              workspace,
              targetNodeId,
              envelope.target_human_decision_stage,
            ))
          ) {
            const remainingBlockers = evaluation.reason_codes.filter(
              (code) => code !== 'HUMAN_DECISION_BOUNDARY_REACHED',
            );
            if (remainingBlockers.length === 0) {
              return { decision: 'allow', blockers: [] };
            }
            return {
              decision: 'stop_for_human',
              blockers: remainingBlockers,
            };
          }
          return {
            decision: 'stop_for_human',
            blockers: evaluation.reason_codes,
          };
        } catch (err) {
          if (err instanceof AppError && err.statusCode === 404) {
            return { decision: 'allow', blockers: [] };
          }
          throw err;
        }
      }),
    resolveWorkflowAdvanceTarget: (workspace, requestedRunId) =>
      paperWorkspaceWorkflowOrchestrator.resolveWorkflowAdvanceTarget(workspace, requestedRunId),
    dispatchWorkflowAdvance: (dispatchInput) =>
      paperWorkspaceWorkflowOrchestrator.dispatchWorkflowAdvance(dispatchInput),
    reconcileNativeCodexClaim: async (claimArtifactId, input) => {
      if (!(NATIVE_CODEX_CLAIM_DISPOSITIONS as readonly string[]).includes(input.disposition)) {
        throw new AppError(
          400,
          'INVALID_PAYLOAD',
          `Unsupported native Codex claim disposition "${String(input.disposition)}".`,
        );
      }
      const claim = await topicSelectionControlPlaneService.getArtifactRef(claimArtifactId);
      if (!claim) {
        throw new AppError(
          404,
          'NOT_FOUND',
          `Native Codex attempt claim artifact "${claimArtifactId}" not found.`,
        );
      }
      if (
        !claim.stable_key
        || !claim.stable_key.startsWith('codex-attempt:')
        || claim.payload?.schema_version !== 'TopicSelectionCodexAttemptClaim@v1'
      ) {
        throw new AppError(
          409,
          'VERSION_CONFLICT',
          `Artifact "${claimArtifactId}" is not a valid TopicSelectionCodexAttemptClaim@v1 record.`,
        );
      }
      const dispositionKey = `${claim.stable_key}:disposition`;
      const normalizedRationale = input.rationale.trim();
      const resolveExistingDisposition = async () => {
        const existing =
          await topicSelectionControlPlaneService.getArtifactRefByStableKey(dispositionKey);
        if (!existing) {
          return null;
        }
        const existingPayload = (existing.payload ?? {}) as Record<string, unknown>;
        const existingDisposition =
          typeof existingPayload.disposition === 'string' ? existingPayload.disposition : null;
        const existingRationale =
          typeof existingPayload.rationale === 'string'
            ? existingPayload.rationale.trim()
            : null;
        const existingReconciledAt =
          typeof existingPayload.reconciled_at === 'string'
            ? existingPayload.reconciled_at
            : existing.created_at;
        if (
          existingPayload.schema_version === 'TopicSelectionCodexAttemptDisposition@v1'
          && existingDisposition === input.disposition
          && existingRationale === normalizedRationale
        ) {
          return {
            claim_artifact_id: claim.artifact_ref_id,
            disposition_artifact_id: existing.artifact_ref_id,
            disposition_stable_key: existing.stable_key,
            disposition: existingDisposition,
            rationale: existingRationale,
            reconciled_at: existingReconciledAt,
            replayed: true,
          };
        }
        throw new AppError(
          409,
          'VERSION_CONFLICT',
          `Native Codex claim "${claimArtifactId}" was already reconciled with disposition "${existingDisposition ?? 'unknown'}"; cannot overwrite with "${input.disposition}".`,
        );
      };

      // R47-P2-5: Idempotently replay an already-committed matching disposition receipt and
      // reject conflicting dispositions with 409 VERSION_CONFLICT instead of failing with 500.
      const priorReplay = await resolveExistingDisposition();
      if (priorReplay) {
        return priorReplay;
      }

      const nowIso = new Date().toISOString();
      const dispositionPayload = {
        schema_version: 'TopicSelectionCodexAttemptDisposition@v1',
        claim_artifact_id: claim.artifact_ref_id,
        claim_stable_key: claim.stable_key,
        identity_hash: claim.payload.identity_hash ?? null,
        disposition: input.disposition,
        rationale: normalizedRationale,
        reconciled_at: nowIso,
      };
      try {
        const persisted = await topicSelectionControlPlaneService.recordArtifactRef({
          workspace_id: claim.workspace_id,
          title_card_id: claim.title_card_id,
          workflow_run_id: claim.workflow_run_id,
          artifact_kind: 'diagnostic',
          storage_kind: 'inline',
          stable_key: dispositionKey,
          payload: dispositionPayload,
          checksum: canonicalHash(dispositionPayload),
          created_by: 'human',
        });
        return {
          claim_artifact_id: claim.artifact_ref_id,
          disposition_artifact_id: persisted.artifact_ref_id,
          disposition_stable_key: persisted.stable_key,
          disposition: input.disposition,
          rationale: normalizedRationale,
          reconciled_at: nowIso,
        };
      } catch (err) {
        const concurrentReplay = await resolveExistingDisposition();
        if (concurrentReplay) {
          return concurrentReplay;
        }
        throw err;
      }
    },
    rematerializeN7Checkpoint: async (workspace, input) => {
      const titleCardId = workspace.title_card_id!;
      const current = await topicSelectionResearchCheckpointRepository.findCurrentCheckpoint(
        titleCardId,
        'question_contract',
      );
      if (!current) {
        throw new AppError(
          404,
          'NOT_FOUND',
          `No current question_contract checkpoint found for title_card_id "${titleCardId}".`,
        );
      }
      // R8-P1-2: Verify exact checkpoint identity, pending status, target snapshot hash,
      // legacy/pairing_pending eligibility, and owning workflow run BEFORE rematerializing,
      // then enforce transactional CAS inside replaceCurrentCheckpoint.
      if (current.research_checkpoint_id !== input.expected_checkpoint_id) {
        throw new AppError(
          409,
          'VERSION_CONFLICT',
          `Current question_contract checkpoint "${current.research_checkpoint_id}" does not match expected "${input.expected_checkpoint_id}".`,
        );
      }
      if (current.status !== 'pending') {
        throw new AppError(
          409,
          'VERSION_CONFLICT',
          `Question_contract checkpoint "${current.research_checkpoint_id}" is "${current.status}", not pending.`,
        );
      }
      if (
        input.expected_target_snapshot_hash
        && current.target_snapshot_hash !== input.expected_target_snapshot_hash
      ) {
        throw new AppError(
          409,
          'VERSION_CONFLICT',
          `Question_contract checkpoint snapshot hash changed before rematerialization.`,
        );
      }
      const currentPacket = await topicSelectionResearchCheckpointService
        .getPacket(current.research_checkpoint_id)
        .catch(() => null);
      const isLegacyOrPairing =
        current.policy_version_id !== TOPIC_SELECTION_QUESTION_CONTRACT_POLICY_V2
        || currentPacket?.packet_payload?.review_release_status === 'pairing_pending'
        || current.allowed_actions.length === 0;
      if (!isLegacyOrPairing) {
        throw new AppError(
          409,
          'VERSION_CONFLICT',
          'Current question_contract checkpoint is already an actionable v2 checkpoint and does not require rematerialization.',
        );
      }

      const contract = await topicSelectionV1bTopicQuestionRepository.findTopicQuestionContractById(
        current.target_ref.ref_id,
      );
      if (!contract) {
        throw new AppError(
          404,
          'NOT_FOUND',
          `TopicQuestionContract "${current.target_ref.ref_id}" not found.`,
        );
      }
      const requiredWorkflowRunId =
        input.expected_workflow_run_id ?? workspace.adopted_waiting_workflow_run_id ?? null;
      if (requiredWorkflowRunId) {
        let ownerRunId = contract.created_by_workflow_run_id ?? null;
        if (!ownerRunId) {
          const artifacts = await topicSelectionControlPlaneService
            .listArtifactRefsByWorkflowRunId(requiredWorkflowRunId)
            .catch(() => []);
          const matchedN7 = artifacts.some((art) => {
            const trace = art.payload as unknown as TopicSelectionV1bWorkflowHarnessTracePayload | null;
            return (
              art.artifact_kind === 'trace'
              && trace?.payload_schema === TOPIC_SELECTION_V1B_WORKFLOW_HARNESS_TRACE_PAYLOAD_SCHEMA_VERSION
              && trace.node_id === 'topic-selection.v1b.materialize-topic-question-contract.v1'
              && trace.result?.authority_ref?.ref_id === contract.topic_question_contract_id
            );
          });
          if (matchedN7) {
            ownerRunId = requiredWorkflowRunId;
          }
        }
        if (ownerRunId !== requiredWorkflowRunId) {
          throw new AppError(
            409,
            'VERSION_CONFLICT',
            `Question_contract checkpoint "${current.research_checkpoint_id}" belongs to workflow run "${ownerRunId ?? 'unknown'}", not "${requiredWorkflowRunId}".`,
          );
        }
      }

      const [
        question,
        candidate,
        answerabilityPlan,
        evidenceRefs,
        boundaryRefs,
        assumptionRefs,
        falsificationConditions,
      ] = await Promise.all([
        topicSelectionV1bTopicQuestionRepository.findTopicQuestionById(contract.topic_question_id),
        topicSelectionV1bTopicQuestionRepository.findCandidateById(contract.source_candidate_id),
        topicSelectionV1bTopicQuestionRepository.findAnswerabilityPlanById(
          contract.answerability_plan_id,
        ),
        topicSelectionV1bTopicQuestionRepository.listEvidenceRefsByContractId(
          contract.topic_question_contract_id,
        ),
        topicSelectionV1bTopicQuestionRepository.listBoundaryRefsByContractId(
          contract.topic_question_contract_id,
        ),
        topicSelectionV1bTopicQuestionRepository.listAssumptionRefsByContractId(
          contract.topic_question_contract_id,
        ),
        topicSelectionV1bTopicQuestionRepository.listFalsificationConditionsByContractId(
          contract.topic_question_contract_id,
        ),
      ]);
      if (!question || !candidate || !answerabilityPlan) {
        throw new AppError(
          409,
          'GATE_CONSTRAINT_FAILED',
          'Incomplete frozen question contract lineage; cannot rematerialize N7 checkpoint.',
        );
      }
      const questionFrame = await topicSelectionV1bTopicQuestionRepository.findQuestionFrameById(
        candidate.question_frame_id,
      );
      if (!questionFrame) {
        throw new AppError(
          409,
          'GATE_CONSTRAINT_FAILED',
          'Missing frozen question frame; cannot rematerialize N7 checkpoint.',
        );
      }
      const rematerialized =
        await topicSelectionResearchCheckpointService.materializeQuestionContractCheckpoint(
          {
            contract,
            question,
            candidate,
            question_frame: questionFrame,
            answerability_plan: answerabilityPlan,
            evidence_refs: evidenceRefs,
            boundary_refs: boundaryRefs,
            assumption_refs: assumptionRefs,
            falsification_conditions: falsificationConditions,
          },
          {
            preserve_decided_current: true,
            expected_current_checkpoint_id: current.research_checkpoint_id,
            expected_current_target_snapshot_hash: current.target_snapshot_hash,
            expected_current_status: 'pending',
          },
        );
      return rematerialized as unknown as Record<string, unknown>;
    },
  });
  const paperWorkspaceController = new PaperWorkspaceController(
    paperWorkspaceService,
    paperWorkspaceBroker,
    privilegedAuth,
  );

  const paperWritingArtifactRoot = path.resolve(
    options.paperWritingArtifactRoot
      ?? path.join(
        options.runtimeDir ?? process.env.PAPER_ENGINEER_LOCAL_DATA_ROOT ?? resolveRuntimeDir(),
        'paper-writing-artifacts',
      ),
  );
  const paperWritingWorkspaceRepository: PaperWritingWorkspaceRepository =
    options.paperWritingWorkspaceRepository
    ?? (storeConfig.paperWorkspaceStrategy === 'prisma'
      ? new PrismaPaperWritingWorkspaceRepository(getPrismaClient(), paperWritingArtifactRoot)
      : new FilePaperWritingWorkspaceRepository(paperWritingArtifactRoot));
  const paperWritingUpstreamCompiler = new UpstreamKnowledgeCompilerService({
    paperWorkspace: paperWorkspaceRepository,
    literature: literatureRepository,
    topicEvidenceMap: topicSelectionEvidenceMapRepository,
    topicPackage: topicSelectionV1bTopicPackageRepository,
    topicRiskMemory: topicSelectionRecheckRiskMemoryRepository,
    motive: paperImplementationMotiveRepository,
    dossier: paperImplementationResultClaimDossierRepository,
    auditCheckpoint: paperImplementationAuditCheckpointRepository,
  });
  const paperWritingController = new PaperWritingController({
    repository: paperWritingWorkspaceRepository,
    upstreamCompiler: paperWritingUpstreamCompiler,
    artifactRoot: paperWritingArtifactRoot,
    runnerRegistry: options.paperWritingRunnerRegistry,
    gateRunner: options.paperWritingGateRunner,
  });

  app.addHook('onRequest', async (request, reply) => {
    if (
      writerLeaseManager.signal.aborted
      && request.method !== 'GET'
      && request.method !== 'HEAD'
      && request.method !== 'OPTIONS'
    ) {
      return reply.status(503).send({
        error: {
          code: 'WORKSPACE_WRITER_LEASE_LOST',
          message: 'Workspace single-writer database lease has been lost; mutating requests are blocked.',
        },
      });
    }
  });

  app.setErrorHandler((error, _request, reply) => {
    if (isRecord(error) && 'validation' in error) {
      const validationMessage = formatSchemaValidationMessage(error);
      reply.status(400).send({
        error: {
          code: 'INVALID_PAYLOAD',
          message: validationMessage,
          details: {
            validation: sanitizeSchemaValidation(error),
          },
        },
      });
      return;
    }

    reply.status(500).send({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Internal server error',
      },
    });
  });

  app.get('/health', async () => ({ ok: true }));

  let backgroundWorkStarted = false;
  let backgroundWorkStopped = false;

  const stopBackgroundWork = async (): Promise<void> => {
    if (backgroundWorkStopped) {
      return;
    }
    backgroundWorkStopped = true;
    const stopOps: Array<Promise<unknown>> = [];
    if (autoPullScheduler) {
      stopOps.push(Promise.resolve(autoPullScheduler.stop()));
    }
    if (experimentV2IntegrationRelayScheduler) {
      stopOps.push(Promise.resolve(experimentV2IntegrationRelayScheduler.stop()));
    }
    if (experimentFoundationProviderCommandV2Scheduler) {
      stopOps.push(Promise.resolve(experimentFoundationProviderCommandV2Scheduler.stop()));
    }
    if (experimentFoundationRealProviderCommandV2Scheduler) {
      stopOps.push(Promise.resolve(experimentFoundationRealProviderCommandV2Scheduler.stop()));
    }
    await Promise.allSettled(stopOps);
  };

  const startBackgroundWork = async (): Promise<void> => {
    if (!backgroundWorkEnabled || backgroundWorkStarted || backgroundWorkStopped) {
      return;
    }
    backgroundWorkStarted = true;
    // R37-P1-2: Publish the backend's actual effective literature storage roots BEFORE
    // startup recovery or listening so upgraded custom roots and fresh-install defaults
    // are enforced in the shared N7 reservation registry from the very first check.
    await literatureContentProcessingSettingsService.syncEffectiveStorageRootReservations();
    await paperWorkspaceService.reconcileOrphanedOnStartup();
    // T-158 Phase 3: ALWAYS finish orphan pipeline cleanup BEFORE resuming backfill/fulltext jobs.
    await literatureFlowService.recoverOrphanedPipelineRuns();
    await Promise.all([
      literatureBackfillService.resumeRunnableJobs(),
      literatureFulltextAcquisitionService.resumeRunnableJobs(),
    ]);
    if (autoPullScheduler) {
      autoPullScheduler.start();
    }
    if (experimentV2IntegrationRelayScheduler) {
      experimentV2IntegrationRelayScheduler.start();
    }
    if (experimentFoundationProviderCommandV2Scheduler) {
      experimentFoundationProviderCommandV2Scheduler.start();
    }
    if (experimentFoundationRealProviderCommandV2Scheduler) {
      experimentFoundationRealProviderCommandV2Scheduler.start();
    }
  };

  // R37-P1-2: Also ensure effective literature storage roots are registered before Fastify
  // binds its HTTP listener or serves injected requests even when background work is disabled.
  app.addHook('onReady', async () => {
    await literatureContentProcessingSettingsService.syncEffectiveStorageRootReservations();
  });

  writerLeaseManager.onLeaseLost(() => {
    void stopBackgroundWork();
    void privilegedAuth.revokePublishedFile();
  });

  app.addHook('onClose', async () => {
    await privilegedAuth.revokePublishedFile();
    await stopBackgroundWork();
    await writerLeaseManager.release();
    if (isEphemeralWorkspaceStore) {
      await reconcileStorePathReservations(workspaceStoreId, 'workspace_dir', [], {
        repoRoot: resolvedRepoRoot,
        ...(options.runtimeDir ? { runtimeDir: options.runtimeDir } : {}),
      }).catch((err) => {
        app.log.warn(
          { err },
          'Failed to release ephemeral in-memory workspace_dir reservations during shutdown.',
        );
      });
      await literatureContentProcessingSettingsService
        .releaseEphemeralStorageRootReservations()
        .catch((err) => {
          app.log.warn(
            { err },
            'Failed to release ephemeral in-memory literature_storage_root reservations during shutdown.',
          );
        });
    }
  });

  if (backgroundWorkEnabled && autoStartBackgroundWork) {
    void startBackgroundWork().catch((error) => {
      app.log.error({ err: error }, 'Failed to start backend background work.');
    });
  }

  app.register(async (instance) => {
    await registerResearchLifecycleRoutes(instance, researchLifecycleController);
    await registerTitleCardManagementRoutes(instance, titleCardManagementController);
    await registerExperimentFoundationRoutes(
      instance,
      experimentFoundationController,
      { cutoverCommitted: experimentV2CutoverCommitted },
    );
    await registerExperimentFoundationExecutionRoutes(
      instance,
      experimentFoundationExecutionController,
      { cutoverCommitted: experimentV2CutoverCommitted },
    );
    await registerExperimentFoundationExecutionV2Routes(
      instance,
      experimentFoundationExecutionV2Controller,
    );
    await registerExperimentFoundationRealProviderV2Routes(
      instance,
      experimentFoundationRealProviderV2Controller,
    );
    await registerExperimentFoundationScientificValidationV2Routes(
      instance,
      experimentFoundationScientificValidationV2Controller,
    );
    await registerExperimentFoundationPromotionV2Routes(
      instance,
      experimentFoundationPromotionV2Controller,
    );
    await registerExperimentFoundationExplorationSpecV2Routes(
      instance,
      experimentFoundationExplorationSpecV2Controller,
    );
    await registerExperimentFoundationAssetAuthoringV2Routes(
      instance, experimentFoundationAssetAuthoringV2Controller,
      { enabled: () => hasDefaultDurableExperimentV2Composition && experimentV2AssetAuthoringEnabled },
    );
    await registerExperimentFoundationExecutionAuthorizationV2Routes(
      instance,
      experimentFoundationExecutionAuthorizationV2Controller,
      { assertPrivilegedRequest: (request) => privilegedAuth.assertPrivilegedRequest(request) },
    );
    await registerTopicSelectionV1aRoutes(instance, topicSelectionV1aController, topicSelectionResourceSamplingController);
    await registerTopicSelectionV1bRoutes(instance, topicSelectionV1bController);
    await registerTopicSelectionV1cRoutes(instance, topicSelectionV1cController);
    await registerTopicSelectionResearchCheckpointRoutes(instance, topicSelectionResearchCheckpointController);
    await registerTopicSelectionResearchEvidencePacketRoutes(
      instance,
      topicSelectionResearchEvidencePacketController,
    );
    await registerTopicSelectionResearchArenaRetrievalRoutes(
      instance,
      topicSelectionResearchArenaRetrievalController,
    );
    // T-151: the product's own MCP tool surface. Reaching the endpoint is not reaching data — every
    // tool call must carry a handle, which is minted per codex_cli invocation attempt and released
    // with it. Until a node routes to that line no handle exists, so the surface lists its tools and
    // serves nothing.
    await registerTopicSelectionMcpRoutes(
      instance,
      new TopicSelectionMcpProtocolService(topicSelectionMcpToolSurface),
    );
    await registerTopicSelectionEvidenceConvergenceRoutes(
      instance,
      topicSelectionEvidenceConvergenceController,
    );
    await registerTopicSelectionResearchArenaRoutes(
      instance,
      topicSelectionResearchArenaController,
    );
    await registerTopicSelectionResearchArenaCalibrationRoutes(
      instance,
      topicSelectionResearchArenaCalibrationController,
    );
    await registerTopicSelectionResearchArenaRetrySnapshotRoutes(
      instance,
      topicSelectionResearchArenaRetrySnapshotController,
    );
    await registerTopicSelectionResearchArenaShadowRoutes(
      instance,
      topicSelectionResearchArenaShadowController,
    );
    await registerPaperImplementationRoutes(
      instance,
      paperImplementationController,
      {
        cutoverCommitted: experimentV2CutoverCommitted,
        // S4 复审 FA-6: enables the merged runtime-telemetry/overview endpoint.
        runtimeTelemetry: paperImplementationRuntimeTelemetryService,
      },
    );
    await registerExperimentPreparationRoutes(instance, experimentPreparationService, () => experimentContinuityEnabled);
    await registerPaperImplementationExperimentV2Routes(
      instance,
      paperImplementationExperimentV2Controller,
    );
    await registerPaperImplementationExplorationAttachmentV2Routes(
      instance,
      paperImplementationExplorationAttachmentV2Controller,
    );
    await registerPaperImplementationExperimentLineageV2Routes(
      instance,
      paperImplementationExperimentLineageV2Controller,
    );
    await registerPaperImplementationSemanticV2Routes(
      instance,
      paperImplementationSemanticV2Controller,
    );
    await registerPaperImplementationAgentActionsV2Routes(
      instance,
      paperImplementationAgentActionsV2Controller,
    );
    await registerLiteratureAcquisitionSettingsRoutes(instance, literatureAcquisitionSettingsController);
    await registerLiteratureContentProcessingSettingsRoutes(instance, literatureContentProcessingSettingsController);
    await registerLiteratureBackfillRoutes(instance, literatureBackfillController);
    await registerLiteratureFulltextAcquisitionRoutes(instance, literatureFulltextAcquisitionController);
    await registerLiteratureRoutes(instance, literatureController);
    await registerTopicSettingsRoutes(instance, topicSettingsController);
    await registerAutoPullRoutes(instance, autoPullController);
    await registerPaperWorkspaceRoutes(instance, paperWorkspaceController);
    await registerPaperWritingRoutes(instance, paperWritingController);
  });

  backendAppControls.set(app, {
    startBackgroundWork,
    stopBackgroundWork,
    setBoundPort: (port: number) => {
      boundPort = port;
    },
    paperWorkspaceService,
    paperWorkspaceBroker,
    writerLeaseManager,
    privilegedAuth,
    storeConfig,
  });

  return app;
}

function createRepository(strategy: RepositoryStrategy): ResearchLifecycleRepository {
  if (strategy === 'prisma') {
    const prisma = getPrismaClient();
    return new PrismaResearchLifecycleRepository(prisma);
  }

  return new InMemoryResearchLifecycleRepository();
}

function formatSchemaValidationMessage(error: unknown): string {
  const baseMessage = error instanceof Error ? error.message : 'Request payload failed schema validation.';
  const validation = readValidationEntries(error);
  const hasKeyContentProvenanceError = validation.some((entry) =>
    readString(entry.instancePath).endsWith('/provenance')
    && readString(entry.schemaPath).includes('/provenance'));
  if (hasKeyContentProvenanceError) {
    return [
      'Invalid key-content item provenance.',
      'Use item-level provenance "model_generated" or "user_edited";',
      'use request.curation_source "codex_curated" or "manual_curated" to identify who curated the dossier.',
    ].join(' ');
  }
  return baseMessage;
}

function sanitizeSchemaValidation(error: unknown): Array<Record<string, unknown>> {
  return readValidationEntries(error).slice(0, 20).map((entry) => ({
    instance_path: readString(entry.instancePath),
    schema_path: readString(entry.schemaPath),
    keyword: readString(entry.keyword),
    message: readString(entry.message),
    params: isRecord(entry.params) ? entry.params : {},
  }));
}

function readValidationEntries(error: unknown): Array<Record<string, unknown>> {
  if (!isRecord(error) || !Array.isArray(error.validation)) {
    return [];
  }
  return error.validation.filter(isRecord);
}

function readString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function createLiteratureRepository(strategy: RepositoryStrategy): LiteratureRepository {
  if (strategy === 'prisma') {
    const prisma = getPrismaClient();
    return new PrismaLiteratureRepository(prisma);
  }

  return new InMemoryLiteratureRepository();
}

function createAutoPullRepository(strategy: RepositoryStrategy): AutoPullRepository {
  if (strategy === 'prisma') {
    const prisma = getPrismaClient();
    return new PrismaAutoPullRepository(prisma);
  }

  return new InMemoryAutoPullRepository();
}

function createApplicationSettingsRepository(strategy: RepositoryStrategy): ApplicationSettingsRepository {
  if (strategy === 'prisma') {
    const prisma = getPrismaClient();
    return new PrismaApplicationSettingsRepository(prisma);
  }

  return new InMemoryApplicationSettingsRepository();
}

function createTitleCardManagementRepository(strategy: RepositoryStrategy): TitleCardManagementRepository {
  if (strategy === 'prisma') {
    const prisma = getPrismaClient();
    return new PrismaTitleCardManagementRepository(prisma);
  }

  return new InMemoryTitleCardManagementRepository();
}

function createExperimentFoundationRepository(strategy: RepositoryStrategy): ExperimentFoundationRepository {
  if (strategy === 'prisma') {
    const prisma = getPrismaClient();
    return new PrismaExperimentFoundationRepository(prisma);
  }

  return new InMemoryExperimentFoundationRepository();
}

function createExperimentFoundationExecutionRepository(
  strategy: RepositoryStrategy,
): ExperimentFoundationExecutionRepository {
  if (strategy === 'prisma') {
    const prisma = getPrismaClient();
    return new PrismaExperimentFoundationExecutionRepository(prisma);
  }

  return new InMemoryExperimentFoundationExecutionRepository();
}

function createTopicSelectionControlPlaneRepository(
  strategy: RepositoryStrategy,
): TopicSelectionControlPlaneRepository {
  if (strategy === 'prisma') {
    const prisma = getPrismaClient();
    return new PrismaTopicSelectionControlPlaneRepository(prisma);
  }

  return new InMemoryTopicSelectionControlPlaneRepository();
}

function createTopicSelectionResearchCheckpointRepository(
  strategy: RepositoryStrategy,
): TopicSelectionResearchCheckpointRepository {
  if (strategy === 'prisma') {
    return new PrismaTopicSelectionResearchCheckpointRepository(getPrismaClient());
  }

  return new InMemoryTopicSelectionResearchCheckpointRepository();
}

function createTopicSelectionResearchArenaRepository(
  strategy: RepositoryStrategy,
): TopicSelectionResearchArenaRepository {
  if (strategy === 'prisma') {
    return new PrismaTopicSelectionResearchArenaRepository(getPrismaClient());
  }

  return new InMemoryTopicSelectionResearchArenaRepository();
}

function createTopicSelectionPromptPacketCacheStore(
  strategy: RepositoryStrategy,
): TopicSelectionPromptPacketCacheStore {
  if (strategy === 'prisma') {
    const prisma = getPrismaClient();
    return new PrismaTopicSelectionPromptPacketCacheStore(prisma, {
      allowMissingTableFallback: true,
    });
  }

  return new InMemoryTopicSelectionPromptPacketCacheStore();
}

function createTopicSelectionResourceSamplingRepository(
  strategy: RepositoryStrategy,
): TopicSelectionResourceSamplingRepository {
  if (strategy === 'prisma') {
    const prisma = getPrismaClient();
    return new PrismaTopicSelectionResourceSamplingRepository(prisma);
  }

  return new InMemoryTopicSelectionResourceSamplingRepository();
}

function createTopicSelectionSearchResourceRepository(
  strategy: RepositoryStrategy,
): TopicSelectionSearchResourceRepository {
  if (strategy === 'prisma') {
    const prisma = getPrismaClient();
    return new PrismaTopicSelectionSearchResourceRepository(prisma);
  }

  return new InMemoryTopicSelectionSearchResourceRepository();
}

function createTopicSelectionEvidenceMapRepository(strategy: RepositoryStrategy): TopicSelectionEvidenceMapRepository {
  if (strategy === 'prisma') {
    const prisma = getPrismaClient();
    return new PrismaTopicSelectionEvidenceMapRepository(prisma);
  }

  return new InMemoryTopicSelectionEvidenceMapRepository();
}

function createTopicSelectionNeedValidationRepository(
  strategy: RepositoryStrategy,
): TopicSelectionNeedValidationRepository {
  if (strategy === 'prisma') {
    const prisma = getPrismaClient();
    return new PrismaTopicSelectionNeedValidationRepository(prisma);
  }

  return new InMemoryTopicSelectionNeedValidationRepository();
}

function createTopicSelectionRecheckRiskMemoryRepository(
  strategy: RepositoryStrategy,
): TopicSelectionRecheckRiskMemoryRepository {
  if (strategy === 'prisma') {
    const prisma = getPrismaClient();
    return new PrismaTopicSelectionRecheckRiskMemoryRepository(prisma);
  }

  return new InMemoryTopicSelectionRecheckRiskMemoryRepository();
}

function createTopicSelectionOfflineEvaluationReplayRepository(
  strategy: RepositoryStrategy,
): TopicSelectionOfflineEvaluationReplayRepository {
  if (strategy === 'prisma') {
    const prisma = getPrismaClient();
    return new PrismaTopicSelectionOfflineEvaluationReplayRepository(prisma);
  }

  return new InMemoryTopicSelectionOfflineEvaluationReplayRepository();
}

function createTopicSelectionV1bIntakeRepository(strategy: RepositoryStrategy): TopicSelectionV1bIntakeRepository {
  if (strategy === 'prisma') {
    const prisma = getPrismaClient();
    return new PrismaTopicSelectionV1bIntakeRepository(prisma);
  }

  return new InMemoryTopicSelectionV1bIntakeRepository();
}

function createTopicSelectionV1bResearchSliceRepository(
  strategy: RepositoryStrategy,
): TopicSelectionV1bResearchSliceRepository {
  if (strategy === 'prisma') {
    const prisma = getPrismaClient();
    return new PrismaTopicSelectionV1bResearchSliceRepository(prisma);
  }

  return new InMemoryTopicSelectionV1bResearchSliceRepository();
}

function createTopicSelectionV1bTopicQuestionRepository(
  strategy: RepositoryStrategy,
): TopicSelectionV1bTopicQuestionRepository {
  if (strategy === 'prisma') {
    const prisma = getPrismaClient();
    return new PrismaTopicSelectionV1bTopicQuestionRepository(prisma);
  }

  return new InMemoryTopicSelectionV1bTopicQuestionRepository();
}

function createTopicSelectionV1bValueAssessmentRepository(
  strategy: RepositoryStrategy,
): TopicSelectionV1bValueAssessmentRepository {
  if (strategy === 'prisma') {
    const prisma = getPrismaClient();
    return new PrismaTopicSelectionV1bValueAssessmentRepository(prisma);
  }

  return new InMemoryTopicSelectionV1bValueAssessmentRepository();
}

function createTopicSelectionV1bTopicPackageRepository(
  strategy: RepositoryStrategy,
  valueAssessmentRepository: TopicSelectionV1bValueAssessmentRepository,
): TopicSelectionV1bTopicPackageRepository {
  if (strategy === 'prisma') {
    const prisma = getPrismaClient();
    return new PrismaTopicSelectionV1bTopicPackageRepository(prisma);
  }

  return new InMemoryTopicSelectionV1bTopicPackageRepository(valueAssessmentRepository);
}

function createTopicSelectionV1cPromotionInputRepository(
  strategy: RepositoryStrategy,
): TopicSelectionV1cPromotionInputRepository {
  if (strategy === 'prisma') {
    const prisma = getPrismaClient();
    return new PrismaTopicSelectionV1cPromotionInputRepository(prisma);
  }

  return new InMemoryTopicSelectionV1cPromotionInputRepository();
}

function createTopicSelectionV1cPromotionGateRepository(
  strategy: RepositoryStrategy,
): TopicSelectionV1cPromotionGateRepository {
  if (strategy === 'prisma') {
    const prisma = getPrismaClient();
    return new PrismaTopicSelectionV1cPromotionGateRepository(prisma);
  }

  return new InMemoryTopicSelectionV1cPromotionGateRepository();
}

function createTopicSelectionV1cHumanPromotionDecisionRepository(
  strategy: RepositoryStrategy,
): TopicSelectionV1cHumanPromotionDecisionRepository {
  if (strategy === 'prisma') {
    const prisma = getPrismaClient();
    return new PrismaTopicSelectionV1cHumanPromotionDecisionRepository(prisma);
  }

  return new InMemoryTopicSelectionV1cHumanPromotionDecisionRepository();
}

function createTopicSelectionV1cPaperProjectBridgeRepository(
  strategy: RepositoryStrategy,
): TopicSelectionV1cPaperProjectBridgeRepository {
  if (strategy === 'prisma') {
    const prisma = getPrismaClient();
    return new PrismaTopicSelectionV1cPaperProjectBridgeRepository(prisma);
  }

  return new InMemoryTopicSelectionV1cPaperProjectBridgeRepository();
}

function createTopicSelectionV1cDownstreamFeedbackRecheckRepository(
  strategy: RepositoryStrategy,
): TopicSelectionV1cDownstreamFeedbackRecheckRepository {
  if (strategy === 'prisma') {
    const prisma = getPrismaClient();
    return new PrismaTopicSelectionV1cDownstreamFeedbackRecheckRepository(prisma);
  }

  return new InMemoryTopicSelectionV1cDownstreamFeedbackRecheckRepository();
}

function createPaperImplementationRepository(
  strategy: RepositoryStrategy,
): PaperImplementationRepository {
  if (strategy === 'prisma') {
    const prisma = getPrismaClient();
    return new PrismaPaperImplementationRepository(prisma);
  }

  return new InMemoryPaperImplementationRepository();
}

function createPaperImplementationTraceRepository(
  strategy: RepositoryStrategy,
): PaperImplementationTraceRepository {
  if (strategy === 'prisma') {
    const prisma = getPrismaClient();
    return new PrismaPaperImplementationTraceRepository(prisma);
  }

  return new InMemoryPaperImplementationTraceRepository();
}

function createPaperImplementationMotiveRepository(
  strategy: RepositoryStrategy,
): PaperImplementationMotiveRepository {
  if (strategy === 'prisma') {
    const prisma = getPrismaClient();
    return new PrismaPaperImplementationMotiveRepository(prisma);
  }

  return new InMemoryPaperImplementationMotiveRepository();
}

function createPaperImplementationValidationRepository(
  strategy: RepositoryStrategy,
  inMemoryOptions?: {
    hasActiveRealAttemptsForCycleSync?: (
      implementationProjectId: string,
      validationCycleId: string,
    ) => boolean;
  },
): PaperImplementationValidationRepository {
  if (strategy === 'prisma') {
    const prisma = getPrismaClient();
    return new PrismaPaperImplementationValidationRepository(prisma);
  }

  return new InMemoryPaperImplementationValidationRepository(inMemoryOptions);
}

function createPaperImplementationExperimentSpineV2Repository(
  strategy: RepositoryStrategy,
  inMemoryOptions?: {
    isCycleClosed?: (validationCycleId: string) => boolean | Promise<boolean>;
    hasActiveRealAttemptsForBranch?: (branchId: string) => boolean | Promise<boolean>;
    hasActiveRealAttemptsForBranchSync?: (branchId: string) => boolean;
  },
): PaperImplementationExperimentSpineV2Repository {
  if (strategy === 'prisma') {
    const prisma = getPrismaClient();
    return new PrismaPaperImplementationExperimentSpineV2Repository(prisma);
  }

  return new InMemoryPaperImplementationExperimentSpineV2Repository(inMemoryOptions);
}

function createPaperImplementationValidationCycleClosureV2Repository(
  strategy: RepositoryStrategy,
  readinessRepository: PaperImplementationCycleReadinessV2Repository,
): PaperImplementationValidationCycleClosureV2Repository {
  if (strategy === 'prisma') {
    return new PrismaPaperImplementationValidationCycleClosureV2Repository(getPrismaClient());
  }

  return new InMemoryPaperImplementationValidationCycleClosureV2Repository({
    readinessRepository,
  });
}

function createPaperImplementationCycleReadinessV2Repository(
  strategy: RepositoryStrategy,
): PaperImplementationCycleReadinessV2Repository {
  if (strategy === 'prisma') {
    return new PrismaPaperImplementationCycleReadinessV2Repository(getPrismaClient());
  }
  return new InMemoryPaperImplementationCycleReadinessV2Repository();
}

function createPaperImplementationExperimentLineageV2Repository(
  paperImplementationStrategy: RepositoryStrategy,
  experimentFoundationStrategy: RepositoryStrategy,
): PaperImplementationExperimentLineageV2Repository {
  if (
    paperImplementationStrategy === 'prisma'
    && experimentFoundationStrategy === 'prisma'
  ) {
    return new PrismaPaperImplementationExperimentLineageV2Repository(getPrismaClient());
  }
  return new InMemoryPaperImplementationExperimentLineageV2Repository();
}

function createPaperImplementationSemanticProjectionV2Repository(
  strategy: RepositoryStrategy,
): PaperImplementationSemanticProjectionV2Repository {
  if (strategy === 'prisma') {
    return new PrismaPaperImplementationSemanticProjectionV2Repository(getPrismaClient());
  }
  return new InMemoryPaperImplementationSemanticProjectionV2Repository();
}

function createPaperImplementationEvidenceV2Repository(
  strategy: RepositoryStrategy,
): PaperImplementationEvidenceV2Repository {
  if (strategy === 'prisma') {
    return new PrismaPaperImplementationEvidenceV2Repository(getPrismaClient());
  }
  return new InMemoryPaperImplementationEvidenceV2Repository();
}

function createExperimentFoundationV2Repository(
  strategy: RepositoryStrategy,
): ExperimentFoundationV2Repository {
  if (strategy === 'prisma') {
    return new PrismaExperimentFoundationV2Repository(getPrismaClient());
  }

  return new InMemoryExperimentFoundationV2Repository();
}

function createExperimentFoundationPromotionV2Repository(
  strategy: RepositoryStrategy,
): ExperimentFoundationPromotionV2Repository {
  if (strategy === 'prisma') {
    return new PrismaExperimentFoundationV2Repository(getPrismaClient());
  }
  return new InMemoryExperimentFoundationV2Repository();
}

function createExperimentFoundationExplorationSpecV2Repository(
  strategy: RepositoryStrategy,
): ExperimentFoundationExplorationSpecV2Repository {
  if (strategy === 'prisma') {
    return new PrismaExperimentFoundationExplorationSpecV2Repository(getPrismaClient());
  }
  return new InMemoryExperimentFoundationExplorationSpecV2Repository();
}

function createExperimentFoundationExecutionAuthorizationV2Repository(
  strategy: RepositoryStrategy,
): ExperimentFoundationExecutionAuthorizationV2Repository {
  if (strategy === 'prisma') {
    return new PrismaExperimentFoundationExecutionAuthorizationV2Repository(getPrismaClient());
  }
  return new InMemoryExperimentFoundationExecutionAuthorizationV2Repository();
}

function createExperimentFoundationExperimentSpineV2Repository(
  strategy: RepositoryStrategy,
): ExperimentFoundationExperimentSpineV2Repository {
  if (strategy === 'prisma') {
    return new PrismaExperimentFoundationSpineV2Repository(getPrismaClient());
  }

  return new InMemoryExperimentFoundationExperimentSpineV2Repository();
}

function createExperimentFoundationExecutionV2Repository(
  strategy: RepositoryStrategy,
  authorizationRepository: ExperimentFoundationExecutionAuthorizationV2Repository,
  inMemoryFences?: {
    isBranchRetired?: (branchId: string) => boolean | Promise<boolean>;
    isBranchRetiredSync?: (branchId: string) => boolean;
    isCycleSuperseded?: (
      implementationProjectId: string,
      validationCycleId: string,
    ) => boolean | Promise<boolean>;
    isCycleSupersededSync?: (
      implementationProjectId: string,
      validationCycleId: string,
    ) => boolean;
    checkCp1AuditFence?: ConstructorParameters<typeof InMemoryExperimentFoundationExecutionV2Repository>[0] extends infer O
      ? O extends { checkCp1AuditFence?: infer F } ? F : never
      : never;
    checkCp1AuditFenceSync?: ConstructorParameters<typeof InMemoryExperimentFoundationExecutionV2Repository>[0] extends infer O
      ? O extends { checkCp1AuditFenceSync?: infer F } ? F : never
      : never;
  },
): ExperimentFoundationExecutionV2Repository {
  if (strategy === 'prisma') {
    return new PrismaExperimentFoundationExecutionV2Repository(getPrismaClient());
  }

  return new InMemoryExperimentFoundationExecutionV2Repository({
    authorizationRepository: authorizationRepository instanceof InMemoryExperimentFoundationExecutionAuthorizationV2Repository
      ? authorizationRepository : undefined,
    ...inMemoryFences,
  });
}

function createExperimentFoundationScientificValidationV2Repository(
  strategy: RepositoryStrategy,
): ExperimentFoundationScientificValidationV2Repository {
  if (strategy === 'prisma') {
    return new PrismaExperimentFoundationScientificValidationV2Repository(getPrismaClient());
  }
  return new InMemoryExperimentFoundationScientificValidationV2Repository();
}

function createPaperImplementationExperimentV2ScopeReader(
  projectRepository: PaperImplementationRepository,
  validationRepository: PaperImplementationValidationRepository,
): PaperImplementationExperimentV2ScopeReader {
  return {
    async resolveExactScope(implementationProjectId, validationCycleId) {
      const [project, validationCycle] = await Promise.all([
        projectRepository.findProjectById(implementationProjectId),
        validationRepository.findValidationCycleById(
          implementationProjectId,
          validationCycleId,
        ),
      ]);
      if (
        !project
        || !validationCycle
        || validationCycle.implementation_project_id !== implementationProjectId
        || validationCycle.validation_cycle_id !== validationCycleId
      ) {
        return null;
      }
      return {
        implementation_project_id: implementationProjectId,
        implementation_project_lifecycle_status: project.lifecycle_status,
        validation_cycle_id: validationCycleId,
        validation_cycle_lifecycle_status: validationCycle.lifecycle_status,
      };
    },
  };
}

function createPaperImplementationWorkOrderRepository(
  strategy: RepositoryStrategy,
): PaperImplementationWorkOrderRepository {
  if (strategy === 'prisma') {
    const prisma = getPrismaClient();
    return new PrismaPaperImplementationWorkOrderRepository(prisma);
  }

  return new InMemoryPaperImplementationWorkOrderRepository();
}

function createPaperImplementationResultClaimDossierRepository(
  strategy: RepositoryStrategy,
  exactClosureReader: PaperImplementationExactClosureReader,
): PaperImplementationResultClaimDossierRepository {
  if (strategy === 'prisma') {
    const prisma = getPrismaClient();
    return new PrismaPaperImplementationResultClaimDossierRepository(prisma);
  }

  return new InMemoryPaperImplementationResultClaimDossierRepository(exactClosureReader);
}

function createPaperImplementationAiWorkflowHarnessRepository(
  strategy: RepositoryStrategy,
): PaperImplementationAiWorkflowHarnessRepository {
  if (strategy === 'prisma') {
    const prisma = getPrismaClient();
    return new PrismaPaperImplementationAiWorkflowHarnessRepository(prisma);
  }

  return new InMemoryPaperImplementationAiWorkflowHarnessRepository();
}

function createPaperImplementationHumanConfirmationRepository(
  strategy: RepositoryStrategy,
): PaperImplementationHumanConfirmationRepository {
  if (strategy === 'prisma') {
    const prisma = getPrismaClient();
    return new PrismaPaperImplementationHumanConfirmationRepository(prisma);
  }

  return new InMemoryPaperImplementationHumanConfirmationRepository();
}

function createPaperImplementationAuditCheckpointRepository(
  strategy: RepositoryStrategy,
  humanConfirmationRepository: PaperImplementationHumanConfirmationRepository,
): PaperImplementationAuditCheckpointRepository {
  if (strategy === 'prisma') {
    const prisma = getPrismaClient();
    return new PrismaPaperImplementationAuditCheckpointRepository(prisma);
  }

  return new InMemoryPaperImplementationAuditCheckpointRepository({
    confirmationRepository: humanConfirmationRepository,
  });
}

function createPaperImplementationRuntimeRepository(
  strategy: RepositoryStrategy,
): PaperImplementationRuntimeRepository {
  if (strategy === 'prisma') {
    const prisma = getPrismaClient();
    return new PrismaPaperImplementationRuntimeRepository(prisma);
  }

  return new InMemoryPaperImplementationRuntimeRepository();
}

function createPaperImplementationCoordinatorRepository(
  strategy: RepositoryStrategy,
): PaperImplementationCoordinatorRepository {
  if (strategy === 'prisma') {
    const prisma = getPrismaClient();
    return new PrismaPaperImplementationCoordinatorRepository(prisma);
  }

  return new InMemoryPaperImplementationCoordinatorRepository();
}

function createPaperImplementationRuntimeTelemetryRepository(
  strategy: RepositoryStrategy,
): PaperImplementationRuntimeTelemetryRepository {
  if (strategy === 'prisma') {
    const prisma = getPrismaClient();
    return new PrismaPaperImplementationRuntimeTelemetryRepository(prisma);
  }

  return new InMemoryPaperImplementationRuntimeTelemetryRepository();
}

function createAutoPullScheduler(service: AutoPullService): AutoPullScheduler | null {
  const enabled = process.env.AUTO_PULL_SCHEDULER_ENABLED ?? 'true';
  const normalized = enabled.trim().toLowerCase();
  if (normalized === 'false' || normalized === '0' || normalized === 'off') {
    return null;
  }

  const tickMsRaw = process.env.AUTO_PULL_SCHEDULER_TICK_MS;
  const tickMs = tickMsRaw ? Number.parseInt(tickMsRaw, 10) : undefined;
  return new AutoPullScheduler(service, { tickMs });
}

function isPaperImplementationExperimentV2AdmissionEnabled(): boolean {
  return parseExperimentV2BooleanEnvironmentVariable(
    'PAPER_IMPLEMENTATION_EXPERIMENT_V2_ADMISSION_ENABLED',
  );
}

function isPaperImplementationExperimentV2ExplorationAttachmentEnabled(): boolean {
  return parseExperimentV2BooleanEnvironmentVariable(
    'PAPER_IMPLEMENTATION_EXPERIMENT_V2_EXPLORATION_ATTACHMENT_ENABLED',
  );
}

function isPaperImplementationExperimentV2CutoverCommitted(): boolean {
  return parseExperimentV2BooleanEnvironmentVariable(
    'PAPER_IMPLEMENTATION_EXPERIMENT_V2_CUTOVER_COMMITTED',
  );
}

function isExperimentFoundationV2WorkflowSimulationEnabled(): boolean {
  return parseExperimentV2BooleanEnvironmentVariable(
    'EXPERIMENT_FOUNDATION_V2_WORKFLOW_SIMULATION_ENABLED',
  );
}

function isExperimentFoundationV2RealProviderIntakeEnabled(): boolean {
  return parseExperimentV2BooleanEnvironmentVariable(
    'EXPERIMENT_FOUNDATION_V2_REAL_PROVIDER_INTAKE_ENABLED',
  );
}

function isExperimentFoundationV2RealProviderControlDrainEnabled(): boolean {
  return parseExperimentV2BooleanEnvironmentVariable(
    'EXPERIMENT_FOUNDATION_V2_REAL_PROVIDER_CONTROL_DRAIN_ENABLED',
  );
}

function isExperimentFoundationV2LocalProcessEnabled(): boolean {
  return parseExperimentV2BooleanEnvironmentVariable(
    'EXPERIMENT_FOUNDATION_V2_LOCAL_PROCESS_ENABLED',
  );
}

function isExperimentFoundationV2ScientificValidationEnabled(): boolean {
  return parseExperimentV2BooleanEnvironmentVariable(
    'EXPERIMENT_FOUNDATION_V2_SCIENTIFIC_VALIDATION_ENABLED',
  );
}

function isExperimentFoundationV2PromotionEnabled(): boolean {
  return parseExperimentV2BooleanEnvironmentVariable(
    'EXPERIMENT_FOUNDATION_V2_PROMOTION_ENABLED',
  );
}

function isExperimentFoundationV2ExplorationSpecEnabled(): boolean {
  return parseExperimentV2BooleanEnvironmentVariable(
    'EXPERIMENT_FOUNDATION_V2_EXPLORATION_SPEC_ENABLED',
  );
}

function isExperimentFoundationV2ExecutionAuthorizationEnabled(): boolean {
  return parseExperimentV2BooleanEnvironmentVariable(
    'EXPERIMENT_FOUNDATION_V2_EXECUTION_AUTHORIZATION_ENABLED',
  );
}

function isPaperImplementationExperimentV2CycleClosureEnabled(): boolean {
  return parseExperimentV2BooleanEnvironmentVariable(
    'PAPER_IMPLEMENTATION_EXPERIMENT_V2_CYCLE_CLOSURE_ENABLED',
  );
}

function isPaperImplementationSemanticRetrievalV2Enabled(): boolean {
  return parseExperimentV2BooleanEnvironmentVariable(
    'PAPER_IMPLEMENTATION_SEMANTIC_RETRIEVAL_V2_ENABLED',
  );
}

function isExplorationAttachmentRepository(
  repository: PaperImplementationExperimentSpineV2Repository,
): repository is PaperImplementationExperimentSpineV2Repository
  & PaperImplementationExplorationAttachmentV2Repository {
  const candidate = repository as Partial<PaperImplementationExplorationAttachmentV2Repository>;
  return typeof candidate.findExplorationAttachmentByBusinessKey === 'function'
    && typeof candidate.findExplorationAttachmentBySpecRevision === 'function'
    && typeof candidate.recordExplorationAttachmentReplay === 'function';
}

type ExperimentV2BooleanEnvironmentVariable =
  | 'PAPER_IMPLEMENTATION_EXPERIMENT_CONTINUITY_ENABLED'
  | 'PAPER_IMPLEMENTATION_EXPERIMENT_V2_ADMISSION_ENABLED'
  | 'PAPER_IMPLEMENTATION_EXPERIMENT_V2_EXPLORATION_ATTACHMENT_ENABLED'
  | 'PAPER_IMPLEMENTATION_EXPERIMENT_V2_CUTOVER_COMMITTED'
  | 'EXPERIMENT_FOUNDATION_V2_WORKFLOW_SIMULATION_ENABLED'
  | 'EXPERIMENT_FOUNDATION_V2_REAL_PROVIDER_INTAKE_ENABLED'
  | 'EXPERIMENT_FOUNDATION_V2_REAL_PROVIDER_CONTROL_DRAIN_ENABLED'
  | 'EXPERIMENT_FOUNDATION_V2_LOCAL_PROCESS_ENABLED'
  | 'EXPERIMENT_FOUNDATION_V2_SCIENTIFIC_VALIDATION_ENABLED'
  | 'EXPERIMENT_FOUNDATION_V2_PROMOTION_ENABLED'
  | 'EXPERIMENT_FOUNDATION_V2_EXPLORATION_SPEC_ENABLED'
  | 'EXPERIMENT_FOUNDATION_V2_EXECUTION_AUTHORIZATION_ENABLED'
  | 'EXPERIMENT_FOUNDATION_V2_ASSET_AUTHORING_ENABLED'
  | 'PAPER_IMPLEMENTATION_EXPERIMENT_V2_CYCLE_CLOSURE_ENABLED'
  | 'PAPER_IMPLEMENTATION_SEMANTIC_RETRIEVAL_V2_ENABLED';

function parseExperimentV2BooleanEnvironmentVariable(
  name: ExperimentV2BooleanEnvironmentVariable,
): boolean {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') {
    return false;
  }

  const normalized = raw.trim().toLowerCase();
  if (normalized === 'true') {
    return true;
  }
  if (normalized === 'false') {
    return false;
  }

  throw new Error(`${name} must be either true or false when set`);
}

function assertPaperImplementationExperimentV2CutoverConfig(input: {
  admissionEnabled: boolean;
  explorationAttachmentEnabled: boolean;
  cutoverCommitted: boolean;
  workflowSimulationEnabled: boolean;
  realProviderIntakeEnabled: boolean;
  realProviderControlDrainEnabled: boolean;
  scientificValidationEnabled: boolean;
  promotionEnabled: boolean;
  explorationSpecEnabled: boolean;
  executionAuthorizationEnabled: boolean;
  assetAuthoringEnabled: boolean;
  cycleClosureEnabled: boolean;
  semanticRetrievalEnabled: boolean;
}): void {
  if (input.explorationAttachmentEnabled && !input.cutoverCommitted) {
    throw new Error(
      'PAPER_IMPLEMENTATION_EXPERIMENT_V2_EXPLORATION_ATTACHMENT_ENABLED requires '
      + 'PAPER_IMPLEMENTATION_EXPERIMENT_V2_CUTOVER_COMMITTED=true',
    );
  }
  if (input.admissionEnabled && !input.cutoverCommitted) {
    throw new Error(
      'PAPER_IMPLEMENTATION_EXPERIMENT_V2_ADMISSION_ENABLED requires '
      + 'PAPER_IMPLEMENTATION_EXPERIMENT_V2_CUTOVER_COMMITTED=true',
    );
  }
  if (input.explorationAttachmentEnabled && !input.admissionEnabled) {
    throw new Error(
      'PAPER_IMPLEMENTATION_EXPERIMENT_V2_EXPLORATION_ATTACHMENT_ENABLED requires '
      + 'PAPER_IMPLEMENTATION_EXPERIMENT_V2_ADMISSION_ENABLED=true',
    );
  }
  if (input.cycleClosureEnabled && !input.cutoverCommitted) {
    throw new Error(
      'PAPER_IMPLEMENTATION_EXPERIMENT_V2_CYCLE_CLOSURE_ENABLED requires '
      + 'PAPER_IMPLEMENTATION_EXPERIMENT_V2_CUTOVER_COMMITTED=true',
    );
  }
  if (input.semanticRetrievalEnabled && !input.cutoverCommitted) {
    throw new Error(
      'PAPER_IMPLEMENTATION_SEMANTIC_RETRIEVAL_V2_ENABLED requires '
      + 'PAPER_IMPLEMENTATION_EXPERIMENT_V2_CUTOVER_COMMITTED=true',
    );
  }
  if (input.workflowSimulationEnabled && !input.cutoverCommitted) {
    throw new Error(
      'EXPERIMENT_FOUNDATION_V2_WORKFLOW_SIMULATION_ENABLED requires '
      + 'PAPER_IMPLEMENTATION_EXPERIMENT_V2_CUTOVER_COMMITTED=true',
    );
  }
  if (input.realProviderIntakeEnabled && !input.cutoverCommitted) {
    throw new Error(
      'EXPERIMENT_FOUNDATION_V2_REAL_PROVIDER_INTAKE_ENABLED requires '
      + 'PAPER_IMPLEMENTATION_EXPERIMENT_V2_CUTOVER_COMMITTED=true',
    );
  }
  if (input.realProviderIntakeEnabled && !input.realProviderControlDrainEnabled) {
    throw new Error(
      'EXPERIMENT_FOUNDATION_V2_REAL_PROVIDER_INTAKE_ENABLED requires '
      + 'EXPERIMENT_FOUNDATION_V2_REAL_PROVIDER_CONTROL_DRAIN_ENABLED=true',
    );
  }
  if (input.scientificValidationEnabled && !input.cutoverCommitted) {
    throw new Error(
      'EXPERIMENT_FOUNDATION_V2_SCIENTIFIC_VALIDATION_ENABLED requires '
      + 'PAPER_IMPLEMENTATION_EXPERIMENT_V2_CUTOVER_COMMITTED=true',
    );
  }
  if (input.promotionEnabled && !input.cutoverCommitted) {
    throw new Error(
      'EXPERIMENT_FOUNDATION_V2_PROMOTION_ENABLED requires '
      + 'PAPER_IMPLEMENTATION_EXPERIMENT_V2_CUTOVER_COMMITTED=true',
    );
  }
  if (input.explorationSpecEnabled && !input.cutoverCommitted) {
    throw new Error(
      'EXPERIMENT_FOUNDATION_V2_EXPLORATION_SPEC_ENABLED requires '
      + 'PAPER_IMPLEMENTATION_EXPERIMENT_V2_CUTOVER_COMMITTED=true',
    );
  }
  if (input.assetAuthoringEnabled && !input.cutoverCommitted) {
    throw new Error('EXPERIMENT_FOUNDATION_V2_ASSET_AUTHORING_ENABLED requires '
      + 'PAPER_IMPLEMENTATION_EXPERIMENT_V2_CUTOVER_COMMITTED=true');
  }
  if (input.executionAuthorizationEnabled && !input.cutoverCommitted) {
    throw new Error(
      'EXPERIMENT_FOUNDATION_V2_EXECUTION_AUTHORIZATION_ENABLED requires '
      + 'PAPER_IMPLEMENTATION_EXPERIMENT_V2_CUTOVER_COMMITTED=true',
    );
  }
}

function createDeliveryAdapter():
  | InProcessGovernanceEventDeliveryAdapter
  | DurableOutboxGovernanceEventDeliveryAdapter {
  const mode = process.env.GOVERNANCE_DELIVERY_MODE ?? 'in-process';
  if (mode === 'durable-outbox') {
    const outboxStore = new FileGovernanceDeliveryOutboxStore({
      filePath: process.env.GOVERNANCE_OUTBOX_LOG_PATH,
    });
    return new DurableOutboxGovernanceEventDeliveryAdapter(outboxStore);
  }
  return new InProcessGovernanceEventDeliveryAdapter();
}

function resolveRepositoryStrategy(...candidates: Array<string | undefined>): RepositoryStrategy {
  const raw = candidates.find((candidate) => candidate !== undefined);
  if (!raw) {
    return 'memory';
  }

  const normalized = raw.trim().toLowerCase();
  if (normalized === 'memory' || normalized === 'prisma') {
    return normalized;
  }

  throw new Error(`Unsupported repository strategy "${raw}". Expected "memory" or "prisma".`);
}

function assertTitleCardManagementStoreCompatibility(config: {
  researchLifecycleStrategy: RepositoryStrategy;
  literatureStrategy: RepositoryStrategy;
  autoPullStrategy: RepositoryStrategy;
  titleCardStrategy: RepositoryStrategy;
  applicationSettingsStrategy: RepositoryStrategy;
  experimentFoundationStrategy: RepositoryStrategy;
  paperImplementationStrategy: RepositoryStrategy;
  paperWorkspaceStrategy: RepositoryStrategy;
}) {
  if (config.titleCardStrategy !== 'prisma' && config.paperWorkspaceStrategy !== 'prisma') {
    return;
  }

  const allPrisma =
    config.researchLifecycleStrategy === 'prisma'
    && config.literatureStrategy === 'prisma'
    && config.autoPullStrategy === 'prisma'
    && config.titleCardStrategy === 'prisma'
    && config.applicationSettingsStrategy === 'prisma'
    && config.experimentFoundationStrategy === 'prisma'
    && config.paperImplementationStrategy === 'prisma'
    && config.paperWorkspaceStrategy === 'prisma';

  if (!allPrisma) {
    throw new AppError(
      500,
      'PAPER_WORKSPACE_MIXED_STORE_FORBIDDEN',
      'When PAPER_WORKSPACE_REPOSITORY or TITLE_CARD_REPOSITORY uses Prisma, PAPER_WORKSPACE_REPOSITORY, TITLE_CARD_REPOSITORY, RESEARCH_LIFECYCLE_REPOSITORY, AUTO_PULL_REPOSITORY, APPLICATION_SETTINGS_REPOSITORY, EXPERIMENT_FOUNDATION_REPOSITORY, and PAPER_IMPLEMENTATION_REPOSITORY must all resolve to prisma (mixed prisma/memory stores are forbidden).',
      { store_config: config },
    );
  }
}
