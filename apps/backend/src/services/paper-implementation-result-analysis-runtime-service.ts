import crypto from 'node:crypto';
import { Ajv, type ValidateFunction } from 'ajv';
import {
  PAPER_IMPLEMENTATION_RESULT_ANALYSIS_FINAL_OUTPUT_SCHEMA_ID,
  PAPER_IMPLEMENTATION_RESULT_ANALYSIS_SCIENTIFIC_CLOSURE_OUTPUT_SCHEMA_ID,
  PAPER_IMPLEMENTATION_RESULT_ANALYSIS_PROFILE_ID,
  PAPER_IMPLEMENTATION_RESULT_ANALYSIS_PROMPT_TEMPLATE_ID,
  PAPER_IMPLEMENTATION_RESULT_ANALYSIS_PROMPT_TEMPLATE_VERSION,
  PAPER_IMPLEMENTATION_RESULT_ANALYSIS_ROLE_OUTPUT_SCHEMA_ID,
  PAPER_IMPLEMENTATION_RESULT_ANALYSIS_ROLE_SLOT_ID,
  PAPER_IMPLEMENTATION_RESULT_ANALYSIS_SCENARIO_KINDS,
  PAPER_IMPLEMENTATION_RESULT_ANALYSIS_SLOT_ID,
  PAPER_IMPLEMENTATION_RUNTIME_ARTIFACT_ENVELOPE_SCHEMA_VERSION,
  paperImplementationResultAnalysisRoleOutputSchema,
  type PaperImplementationResultAnalysisArtifact,
  type PaperImplementationScientificClosureContextV1,
  type PaperImplementationResultAnalysisScientificClosureArtifact,
  type PaperImplementationResultAnalysisRoleOutput,
  type PaperImplementationRuntimeAdmissionRecord,
  type PaperImplementationRuntimeArtifactEnvelope,
  type PaperImplementationRuntimeCacheStatus,
  type PaperImplementationRuntimeExecutorKind,
  type RunPaperImplementationResultAnalysisRuntimeRequest,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-runtime-contracts';
import {
  createResultInterpretationPacketRequestSchema,
  type CreateResultInterpretationPacketRequest,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-result-claim-dossier-contracts';
import type {
  PaperImplementationAgentExecutionMode,
  PaperImplementationAgentRunMode,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-agent-common-contracts';
import type {
  TopicSelectionActorType,
  TopicSelectionFunctionalRef,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';
import {
  TOPIC_SELECTION_CONTEXT_POLICY_PROFILE_SCHEMA_VERSION,
  type TopicSelectionContextPolicyProfile,
  type TopicSelectionRuntimeCacheResult,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-llm-runtime-contracts';
import type {
  TopicSelectionAgentTokenBudgetGateResult,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-agent-invocation-contracts';

import { AppError } from '../errors/app-error.js';
import type { PaperImplementationRepository } from '../repositories/paper-implementation.repository.js';
import {
  sha256Text,
  stableStringify,
} from './literature-content-processing-utils.js';
import {
  type TopicSelectionAgentInvocationResult,
  type TopicSelectionAgentRuntimeTokenBudgetInput,
  type TopicSelectionAgentOrchestratorService,
} from './topic-selection-agent-orchestrator-service.js';
import { PaperImplementationRuntimeAdmissionService } from './paper-implementation-runtime-admission-service.js';
import { requireActiveImplementationProject } from './paper-implementation-runtime-preflight.js';
import {
  assertBackHalfSourceContextPacketFence,
  normalizedPaperImplementationRefType,
  PAPER_IMPLEMENTATION_ROLE_SLOT_ECHO_MISMATCH_FAILURE_CODE,
  PAPER_IMPLEMENTATION_SHARED_RETRYABLE_RUNTIME_FAILURE_CODES,
  recordSlotProviderCallTelemetry,
  roleSlotEchoMismatchCode,
} from './paper-implementation-runtime-utils.js';
import {
  assembleCreateResultInterpretationPacketRequest,
  extractResultAnalysisDomainGateContext,
} from './paper-implementation-domain-gate-assembly.js';
import {
  buildPaperImplementationRuntimeOperationalTelemetry,
  type PaperImplementationRuntimeOperationalTelemetry,
} from './paper-implementation-runtime-operational-telemetry.js';
import type {
  PaperImplementationRuntimeTelemetryCollector,
} from './paper-implementation-runtime-telemetry-service.js';
import type {
  PaperImplementationScientificClosureContextResolver,
} from './paper-implementation-scientific-closure-context-service.js';
import { paperImplementationPrompt } from './paper-implementation-prompt-config.js';
import type { ScientificInterpretationInvocationRepository, ScientificInterpretationInvocationReceipt } from '../repositories/scientific-interpretation-invocation.repository.js';
import { invocationConflict } from '../repositories/scientific-interpretation-invocation.repository.js';
import type { LlmSingleRequestGuard } from './llm-gateway.js';
import type { PaperImplementationTraceKernelService } from './paper-implementation-trace-kernel-service.js';

export interface PaperImplementationResultAnalysisRuntimeResult {
  scientific_interpretation?: { receipt_id: string; execution_sequence: number };
  run_id: string;
  slot_id: typeof PAPER_IMPLEMENTATION_RESULT_ANALYSIS_SLOT_ID;
  workflow_type: 'result_analysis';
  status: 'passed' | 'blocked' | 'failed_runtime';
  provider_call_count: number;
  runtime_artifacts: PaperImplementationRuntimeArtifactEnvelope[];
  admission_records: PaperImplementationRuntimeAdmissionRecord[];
  final_runtime_artifact: PaperImplementationRuntimeArtifactEnvelope | null;
  final_admission_record: PaperImplementationRuntimeAdmissionRecord | null;
  blocker_codes: string[];
  warning_codes: string[];
  operational_telemetry: PaperImplementationRuntimeOperationalTelemetry;
}

export type PaperImplementationResultAnalysisAgentOrchestrator =
  Pick<TopicSelectionAgentOrchestratorService, 'invokeStructuredOutput'>;

interface RuntimeServiceOptions {
  traceKernel?: Pick<PaperImplementationTraceKernelService, 'ensureTraceManifest'>;
  scientificInvocations?: ScientificInterpretationInvocationRepository | null;
  scientificContinuityEnabled?: () => boolean;
  projectRepository: PaperImplementationRepository;
  runtimeAdmission: PaperImplementationRuntimeAdmissionService;
  agentOrchestrator: PaperImplementationResultAnalysisAgentOrchestrator;
  scientificClosureContextResolver?: PaperImplementationScientificClosureContextResolver | null;
  telemetryCollector?: PaperImplementationRuntimeTelemetryCollector | null;
  idFactory?: (prefix: string) => string;
  now?: () => string;
}

export type ResolvedResultAnalysisRuntimeRequest =
  RunPaperImplementationResultAnalysisRuntimeRequest & {
    scientific_closure_context?: PaperImplementationScientificClosureContextV1;
    scientific_packet_target?: { packet_id: string; trace_id: string; policy_version_id: string | null };
  };

interface SlotProfile {
  slotId: typeof PAPER_IMPLEMENTATION_RESULT_ANALYSIS_SLOT_ID;
  workflowType: 'result_analysis';
  profileId: string;
  promptTemplateId: string;
  promptTemplateVersion: string;
  contextPolicyId: string;
  roleSlotId: typeof PAPER_IMPLEMENTATION_RESULT_ANALYSIS_ROLE_SLOT_ID;
  roleExecutorKind: PaperImplementationRuntimeExecutorKind;
  promptVariantId: string;
  finalArtifactRefType: string;
  roleArtifactRefType: string;
  artifactContractId: string;
  promptPolicyId: string;
}

const RESULT_ANALYSIS_PROMPT = paperImplementationPrompt(
  PAPER_IMPLEMENTATION_RESULT_ANALYSIS_PROMPT_TEMPLATE_ID,
  PAPER_IMPLEMENTATION_RESULT_ANALYSIS_PROMPT_TEMPLATE_VERSION,
);

interface RecordedRuntimeArtifact {
  artifact: PaperImplementationRuntimeArtifactEnvelope;
  admission: PaperImplementationRuntimeAdmissionRecord;
  output: PaperImplementationResultAnalysisRoleOutput | null;
}

export interface RoleInvocationOutcome {
  result: TopicSelectionAgentInvocationResult<PaperImplementationResultAnalysisRoleOutput>;
  retryAttemptIndex: number;
  providerCallCount: number;
}

interface RuntimeBase {
  scientificCommand?: { receipt_id: string; accepted_at: string };
  implementationProjectId: string;
  runId: string;
  titleCardId: string | null;
  profile: SlotProfile;
  sourceHashBundleHash: string;
  modelProfileId: string;
  modelOptionId: string | null;
  contextPolicyProfile: TopicSelectionContextPolicyProfile;
  contextPolicyProfileHash: string;
  cachePolicyProfileHash: string;
  promptRedactionPolicyHash: string;
  compressionPolicyProfileHash: string;
}

export interface ResultAnalysisScientificInvocationSnapshot {
  request: ResolvedResultAnalysisRuntimeRequest;
  runtime_base: RuntimeBase;
  role_messages: Array<{ role: 'system' | 'user'; content: string }>;
}
interface ScientificInvocationSession {
  repository: ScientificInterpretationInvocationRepository;
  receipt: ScientificInterpretationInvocationReceipt;
  responseObserved: boolean;
}

interface BuildArtifactInput {
  artifactScope: 'role' | 'final';
  roleSlotId: string | null;
  callIndex: number | null;
  executorKind: PaperImplementationRuntimeExecutorKind;
  artifactContractId: string;
  artifactContractVersion: string;
  outputSchemaId: string;
  artifactPayloadRefType: string;
  artifactPayloadSeed: string;
  promptPacketHash: string;
  promptVariantId: string;
  runtimeStatus: 'passed' | 'blocked' | 'failed_runtime';
  runtimeFailureCode: string | null;
  retryAttemptIndex?: number;
  providerCallCount: number;
  blockerCodes: string[];
  warningCodes: string[];
  output: unknown;
  artifactPayload: Record<string, unknown>;
  priorRoleArtifacts: RecordedRuntimeArtifact[];
  finalArtifactHash?: string | null;
  finalArtifactRefType?: string;
  modelOptionId?: string | null;
  responseReuseRef?: string | null;
  responseHash?: string | null;
  tokenBudgetGateResult?: TopicSelectionAgentTokenBudgetGateResult | null;
  promptPacketCacheStatus?: TopicSelectionRuntimeCacheResult | null;
  promptPacketCacheResultRef?: TopicSelectionFunctionalRef | null;
  promptPacketCacheResultHash?: string | null;
  compressionReportRef?: TopicSelectionFunctionalRef | null;
  compressionReportHash?: string | null;
  compressedContextHash?: string | null;
  auditHash?: string | null;
}

const SLOT_PROFILE: SlotProfile = {
  slotId: PAPER_IMPLEMENTATION_RESULT_ANALYSIS_SLOT_ID,
  workflowType: 'result_analysis',
  profileId: PAPER_IMPLEMENTATION_RESULT_ANALYSIS_PROFILE_ID,
  promptTemplateId: PAPER_IMPLEMENTATION_RESULT_ANALYSIS_PROMPT_TEMPLATE_ID,
  promptTemplateVersion: PAPER_IMPLEMENTATION_RESULT_ANALYSIS_PROMPT_TEMPLATE_VERSION,
  contextPolicyId: 'paper-implementation.result-analysis.context-policy.v1',
  roleSlotId: PAPER_IMPLEMENTATION_RESULT_ANALYSIS_ROLE_SLOT_ID,
  roleExecutorKind: 'single_agent',
  promptVariantId: 'interpretation-scenarios.main',
  finalArtifactRefType: 'result_analysis_runtime_artifact',
  roleArtifactRefType: 'result_analysis_role_artifact',
  artifactContractId: 'ResultAnalysisInterpretationScenariosArtifact',
  promptPolicyId: 'paper-implementation.result-analysis.prompt-redaction.v1',
};

const MAX_TECHNICAL_RETRY_ATTEMPT_INDEX = 1;
const RETRYABLE_RUNTIME_FAILURE_CODES = new Set<string>([
  ...PAPER_IMPLEMENTATION_SHARED_RETRYABLE_RUNTIME_FAILURE_CODES,
  // T-124 S3-α4: a wrong role_slot_id echo is a retryable technical failure
  // (S2-C single-source constant), not an HTTP 400.
  PAPER_IMPLEMENTATION_ROLE_SLOT_ECHO_MISMATCH_FAILURE_CODE,
  // T-124 G4.6: a passed role output that omits any of the three typed semantic
  // blocks (interpretation / reliability / claim_implications) cannot be
  // assembled into a CreateResultInterpretationPacketRequest — retryable
  // semantic failure through the existing channel, never an HTTP 400.
  'RESULT_ANALYSIS_DOMAIN_GATE_REQUEST_MISSING',
  'RESULT_ANALYSIS_SCENARIO_SET_INCOMPLETE',
  // T-124 G4.5 Fix 2 (retained under G4.6 service-side assembly): an ASSEMBLED
  // request that cannot satisfy the target CreateResultInterpretationPacketRequest
  // schema (e.g. empty semantic strings) is a retryable semantic failure at the
  // slot, never a 400 at the Domain Gate materialize step.
  'RESULT_ANALYSIS_DOMAIN_GATE_REQUEST_MALFORMED',
  // T-124 G5 FIX-A item 12 (run 013 / gs-002 recurrence): supports/challenges_
  // assertion_refs must name argument-assertion objects, NOT the source-bundle
  // evidence refs (run_evidence_unit / validation_report / metric / experiment_
  // result / interpretation packet) — those linkages already ride the structural
  // source bundle. A mis-typed assertion ref is a retryable semantic failure.
  'RESULT_ANALYSIS_ASSERTION_REF_TYPE_INVALID',
]);

// T-124 G5 FIX-A item 12: the source-bundle / evidence / interpretation ref
// types that must never appear in supports/challenges_assertion_refs (the
// "assertion" position answers "which paper argument assertion", a distinct
// object class from the evidence that backs it). Systematic mirror of the claim-
// support evidence discipline, in the opposite direction.
const RESULT_ANALYSIS_FORBIDDEN_ASSERTION_REF_TYPES = new Set([
  'runevidenceunit',
  'resultvalidationreport',
  'metric',
  'experimentresult',
  'resultinterpretationpacket',
  'validationcycle',
  'experimentplanlight',
  'tracemanifest',
]);

export class PaperImplementationResultAnalysisRuntimeService {
  private readonly traceKernel: RuntimeServiceOptions['traceKernel'];
  private readonly scientificInvocations: ScientificInterpretationInvocationRepository | null;
  private readonly scientificContinuityEnabled: () => boolean;
  private readonly projectRepository: PaperImplementationRepository;
  private readonly runtimeAdmission: PaperImplementationRuntimeAdmissionService;
  private readonly agentOrchestrator: PaperImplementationResultAnalysisAgentOrchestrator;
  private readonly scientificClosureContextResolver:
    PaperImplementationScientificClosureContextResolver | null;
  private readonly telemetryCollector: PaperImplementationRuntimeTelemetryCollector | null;
  private readonly idFactory: (prefix: string) => string;
  private readonly now: () => string;
  // T-124 G4.5 Fix 2 (retained under G4.6): shape-only pre-check of the
  // SERVICE-ASSEMBLED domain_gate_request against the exact schema the Domain
  // Gate materializer compiles. Existence / authority stays the Domain Gate's
  // job (defence in depth — the gate's own validation is untouched).
  private readonly domainGateRequestValidator: ValidateFunction;

  constructor(options: RuntimeServiceOptions) {
    this.traceKernel = options.traceKernel;
    this.scientificInvocations = options.scientificInvocations ?? null;
    this.scientificContinuityEnabled = options.scientificContinuityEnabled ?? (() => false);
    this.projectRepository = options.projectRepository;
    this.runtimeAdmission = options.runtimeAdmission;
    this.agentOrchestrator = options.agentOrchestrator;
    this.scientificClosureContextResolver = options.scientificClosureContextResolver ?? null;
    this.telemetryCollector = options.telemetryCollector ?? null;
    this.idFactory = options.idFactory ?? ((prefix) => `${prefix}_${crypto.randomUUID()}`);
    this.now = options.now ?? (() => new Date().toISOString());
    this.domainGateRequestValidator = new Ajv({ allErrors: true, strict: false, removeAdditional: false })
      .compile(createResultInterpretationPacketRequestSchema);
  }

  async runInterpretationScenarios(
    implementationProjectId: string,
    request: RunPaperImplementationResultAnalysisRuntimeRequest,
  ): Promise<PaperImplementationResultAnalysisRuntimeResult> {
    this.assertRequest(request);
    const repository = this.scientificInvocations;
    const cycleTarget = normalizedPaperImplementationRefType(request.target_ref.ref_type) === 'validationcycle';
    if (repository && cycleTarget) {
      const intent = request.scientific_closure_intent;
      const subject = intent ? { implementation_project_id: implementationProjectId, validation_cycle_id: request.target_ref.ref_id,
        watermark_hash: intent.expected_closure_watermark_hash, new_execution: intent.new_execution } : null;
      const existing = subject ? await repository.find(subject) : null;
      const preparationIds = existing ? [existing.preparation_id] : await repository.listPreparationIds(implementationProjectId, request.target_ref.ref_id);
      if (preparationIds.length) {
        if (!subject) throw invocationConflict('SCIENTIFIC_INTERPRETATION_INTENT_REQUIRED');
        const { run_id: _traceRunId, ...commandInput } = request;
        const inputHash = this.hash(commandInput);
        if (existing && existing.input_hash !== inputHash) throw invocationConflict('SCIENTIFIC_INVOCATION_INPUT_CONFLICT');
        // Historical command replay precedes current Cycle, model and Prompt checks.
        if (existing?.result) return existing.result;
        if (!this.scientificContinuityEnabled()) throw invocationConflict('EXPERIMENT_CONTINUITY_DISABLED');
        const accepted = existing ?? await repository.accept(subject, preparationIds, commandInput, inputHash);
        const receipt = await repository.claim(accepted.id, crypto.randomUUID());
        const session: ScientificInvocationSession = { repository, receipt, responseObserved: false };
        try {
          let snapshot = receipt.snapshot;
          if (!receipt.invocation) {
            const project = await requireActiveImplementationProject(this.projectRepository, implementationProjectId);
            const scopedRequest = { ...request, target_ref: { ...request.target_ref, title_card_id: project.title_card_id } };
            const resolved = await this.prepareScientificPacketTarget(receipt,
              await this.resolveScientificClosureRequest(implementationProjectId, scopedRequest), project.policy_version_id ?? null);
            this.assertResolvedRequest(resolved);
            if (!snapshot) {
              const runtimeBase = this.runtimeBase(implementationProjectId, resolved, receipt.runtime_run_id);
              runtimeBase.scientificCommand = { receipt_id: receipt.id, accepted_at: receipt.accepted_at };
              snapshot = { request: resolved, runtime_base: runtimeBase, role_messages: this.roleMessages(runtimeBase, resolved) };
              await repository.saveSnapshot(receipt, snapshot);
              receipt.snapshot = snapshot;
            }
          }
          if (!snapshot) throw invocationConflict('SCIENTIFIC_INVOCATION_SNAPSHOT_MISSING');
          const result = await this.runPrepared(snapshot.request, snapshot.runtime_base, session);
          const decorated = { ...result, scientific_interpretation: { receipt_id: receipt.id, execution_sequence: receipt.execution_sequence } };
          await repository.complete(receipt, decorated);
          return decorated;
        } catch (error) {
          const reason = receipt.dispatched_at && !receipt.invocation ? 'SCIENTIFIC_INTERPRETATION_AMBIGUOUS_EXTERNAL_EFFECT'
            : error instanceof AppError ? String(error.details?.reason_code ?? error.errorCode) : 'SCIENTIFIC_INVOCATION_LOCAL_RECOVERY_REQUIRED';
          await repository.release(receipt, reason);
          if (reason === 'SCIENTIFIC_INTERPRETATION_AMBIGUOUS_EXTERNAL_EFFECT') throw invocationConflict(reason, receipt.id);
          if (error instanceof AppError) throw new AppError(error.statusCode, error.errorCode, error.message,
            { ...error.details, invocation_receipt_id: receipt.id });
          throw error;
        }
      }
      if (intent?.new_execution) throw invocationConflict('SCIENTIFIC_INVOCATION_PREPARATION_REQUIRED');
    }
    await requireActiveImplementationProject(this.projectRepository, implementationProjectId);
    const resolvedRequest = await this.resolveScientificClosureRequest(
      implementationProjectId,
      request,
    );
    this.assertResolvedRequest(resolvedRequest);
    const runId = resolvedRequest.run_id?.trim()
      || this.idFactory('pi_result_analysis_runtime_run');
    const runtimeBase = this.runtimeBase(implementationProjectId, resolvedRequest, runId);
    return this.runPrepared(resolvedRequest, runtimeBase);
  }

  private async runPrepared(resolvedRequest: ResolvedResultAnalysisRuntimeRequest, runtimeBase: RuntimeBase,
    session?: ScientificInvocationSession): Promise<PaperImplementationResultAnalysisRuntimeResult> {
    const artifacts: PaperImplementationRuntimeArtifactEnvelope[] = [];
    const admissions: PaperImplementationRuntimeAdmissionRecord[] = [];
    const preflightBlockerCodes = this.uniqueStrings(
      resolvedRequest.preflight_blocker_codes ?? [],
    );

    if (preflightBlockerCodes.length > 0) {
      const preflight = await this.recordPreflightBlockedArtifact(
        runtimeBase,
        resolvedRequest,
        preflightBlockerCodes,
        session,
      );
      artifacts.push(preflight.artifact);
      admissions.push(preflight.admission);
      const final = await this.recordFinalArtifact(runtimeBase, resolvedRequest, {
        roleArtifact: preflight,
        status: 'blocked',
        runtimeFailureCode: null,
        providerCallCount: 0,
        blockerCodes: preflightBlockerCodes,
        warningCodes: [],
      }, session);
      artifacts.push(final.artifact);
      admissions.push(final.admission);
      return this.result(runtimeBase, 'blocked', 0, artifacts, admissions, final.artifact, final.admission);
    }

    const roleInvocation = session?.receipt.invocation ?? await this.invokeRoleWithBoundedRetry(runtimeBase, resolvedRequest, session);
    if (session?.receipt.dispatched_at) await this.recordScientificTelemetry(runtimeBase, resolvedRequest, roleInvocation, session);
    const roleArtifact = await this.recordRoleArtifact(
      runtimeBase,
      resolvedRequest,
      roleInvocation,
      session,
    );
    artifacts.push(roleArtifact.artifact);
    admissions.push(roleArtifact.admission);

    if (
      roleArtifact.admission.admission_status !== 'admitted'
      || roleArtifact.artifact.runtime_status === 'failed_runtime'
    ) {
      return this.result(
        runtimeBase,
        'failed_runtime',
        this.totalProviderCalls(artifacts),
        artifacts,
        admissions,
        null,
        null,
      );
    }

    const blockerCodes = this.uniqueStrings([
      ...(roleArtifact.output?.blocker_codes ?? []),
      ...roleArtifact.artifact.blocker_codes,
    ]);
    const warningCodes = this.uniqueStrings([
      ...(roleArtifact.output?.warning_codes ?? []),
      ...roleArtifact.artifact.warning_codes,
    ]);
    const finalStatus = blockerCodes.length > 0 || roleArtifact.output?.role_status === 'blocked'
      ? 'blocked'
      : 'passed';
    const final = await this.recordFinalArtifact(runtimeBase, resolvedRequest, {
      roleArtifact,
      status: finalStatus,
      runtimeFailureCode: null,
      providerCallCount: roleArtifact.artifact.provider_call_count,
      blockerCodes,
      warningCodes,
    }, session);
    artifacts.push(final.artifact);
    admissions.push(final.admission);
    return this.result(
      runtimeBase,
      finalStatus,
      final.artifact.provider_call_count,
      artifacts,
      admissions,
      final.artifact,
      final.admission,
    );
  }

  private async prepareScientificPacketTarget(receipt: ScientificInterpretationInvocationReceipt,
    request: ResolvedResultAnalysisRuntimeRequest, policyVersionId: string | null): Promise<ResolvedResultAnalysisRuntimeRequest> {
    if (!this.traceKernel) throw invocationConflict('SCIENTIFIC_PACKET_TRACE_OWNER_UNAVAILABLE');
    const packetId = `${receipt.id}.packet`;
    const traceId = `${receipt.id}.packet-trace`;
    const evidenceRefs = request.source_refs.filter((ref) => normalizedPaperImplementationRefType(ref.ref_type) === 'runevidenceunit');
    const trace = await this.traceKernel.ensureTraceManifest(receipt.implementation_project_id, traceId, {
      target_ref: { ref_type: 'result_interpretation_packet', ref_id: packetId, title_card_id: this.titleCardId(request) },
      lineage: {
        literature: { literature_evidence_refs: [], source_locator_refs: [], citation_candidate_refs: [] },
        experiment: { experiment_plan_refs: [], work_order_refs: [], run_refs: [], run_evidence_refs: evidenceRefs,
          result_packet_refs: [], metric_refs: [] },
        artifact: { dataset_refs: [], baseline_refs: [], code_version_refs: [], model_checkpoint_refs: [], config_refs: [], log_artifact_refs: [] },
        decision: { validation_cycle_refs: [request.target_ref], motive_evolution_decision_refs: [], gate_result_refs: [], human_decision_refs: [], accepted_risk_refs: [] },
        internal_interpretation: { result_interpretation_refs: [], llm_rationale_refs: [], board_summary_refs: [], non_citable_refs: [] },
      }, created_by: 'system',
    });
    if (trace.manifest.trace_status !== 'complete') throw invocationConflict('SCIENTIFIC_PACKET_TRACE_INCOMPLETE');
    const retained = request.source_refs.flatMap((ref, index) => ['tracemanifest', 'resultinterpretationpacket'].includes(normalizedPaperImplementationRefType(ref.ref_type))
      ? [] : [{ ref, hash: request.source_hashes[index]! }]);
    const traceRef = { ref_type: 'trace_manifest', ref_id: traceId, title_card_id: this.titleCardId(request) };
    return { ...request, source_refs: [...retained.map((item) => item.ref), traceRef],
      source_hashes: [...retained.map((item) => item.hash), this.hash(trace.manifest)],
      scientific_packet_target: { packet_id: packetId, trace_id: traceId, policy_version_id: policyVersionId } };
  }

  private async invokeRoleWithBoundedRetry(
    runtimeBase: RuntimeBase,
    request: ResolvedResultAnalysisRuntimeRequest,
    session?: ScientificInvocationSession,
  ): Promise<RoleInvocationOutcome> {
    let providerCallCount = 0;
    const retryLimit = session ? 0 : MAX_TECHNICAL_RETRY_ATTEMPT_INDEX;
    for (let retryAttemptIndex = 0; retryAttemptIndex <= retryLimit; retryAttemptIndex += 1) {
      const result = await this.invokeRole(runtimeBase, request, retryAttemptIndex, session);
      providerCallCount += this.providerCallCount(result);
      const runtimeFailureCode = this.roleInvocationFailureCode(request, result);
      const shouldRetry = request.execution_mode === 'provider_llm'
        && retryAttemptIndex < retryLimit
        && runtimeFailureCode !== null
        && RETRYABLE_RUNTIME_FAILURE_CODES.has(runtimeFailureCode);
      if (session) {
        const outcome = { result, retryAttemptIndex, providerCallCount };
        if (!session.receipt.dispatched_at) throw invocationConflict(`SCIENTIFIC_INVOCATION_PREDISPATCH_${result.error_code ?? 'GUARD_NOT_USED'}`);
        if (session.receipt.dispatched_at && !session.responseObserved) {
          await this.recordScientificTelemetry(runtimeBase, request, outcome, session);
          throw invocationConflict('SCIENTIFIC_INTERPRETATION_AMBIGUOUS_EXTERNAL_EFFECT');
        }
        await session.repository.saveInvocation(session.receipt, outcome);
        session.receipt.invocation = outcome;
      }
      if (!session) await recordSlotProviderCallTelemetry(this.telemetryCollector, {
        implementationProjectId: runtimeBase.implementationProjectId,
        runId: runtimeBase.runId,
        slotId: SLOT_PROFILE.slotId,
        roleSlotId: SLOT_PROFILE.roleSlotId,
        retryAttemptIndex,
        executionMode: request.execution_mode,
        result,
        shouldRetry,
        runtimeFailureCode,
        shadowTier: null,
      });
      if (!shouldRetry) {
        return { result, retryAttemptIndex, providerCallCount };
      }
    }
    throw new AppError(500, 'INTERNAL_ERROR', 'Result analysis runtime retry loop exhausted unexpectedly.');
  }

  private async recordScientificTelemetry(runtimeBase: RuntimeBase, request: ResolvedResultAnalysisRuntimeRequest,
    outcome: RoleInvocationOutcome, session: ScientificInvocationSession) {
    await recordSlotProviderCallTelemetry(this.telemetryCollector, { implementationProjectId: runtimeBase.implementationProjectId,
      runId: runtimeBase.runId, slotId: SLOT_PROFILE.slotId, roleSlotId: SLOT_PROFILE.roleSlotId,
      retryAttemptIndex: 0, executionMode: request.execution_mode, result: outcome.result, shouldRetry: false,
      runtimeFailureCode: this.roleInvocationFailureCode(request, outcome.result), shadowTier: null,
      recordId: `${session.receipt.id}.provider-call`, recordedAt: session.receipt.accepted_at });
  }

  private async invokeRole(
    runtimeBase: RuntimeBase,
    request: ResolvedResultAnalysisRuntimeRequest,
    retryAttemptIndex: number,
    session?: ScientificInvocationSession,
  ): Promise<TopicSelectionAgentInvocationResult<PaperImplementationResultAnalysisRoleOutput>> {
    const output = this.fixtureOutputForMode(request);
    const messages = session?.receipt.snapshot?.role_messages ?? this.roleMessages(runtimeBase, request);
    const guard: LlmSingleRequestGuard | undefined = session ? {
      beforeDispatch: async (snapshot) => {
        // Recheck the full Cycle scope immediately before the durable dispatch marker.
        await this.resolveScientificClosureRequest(runtimeBase.implementationProjectId, request);
        await session.repository.dispatch(session.receipt, snapshot);
        session.receipt.dispatched_at = new Date().toISOString();
      }, responseObserved: () => { session.responseObserved = true; },
    } : undefined;
    const baseInvocationAttemptId = `${runtimeBase.runId}.${this.safeId(SLOT_PROFILE.roleSlotId)}.call-1`;
    const invocationAttemptId = retryAttemptIndex === 0
      ? baseInvocationAttemptId
      : `${baseInvocationAttemptId}.retry-${retryAttemptIndex}`;
    const invocationResult = await this.agentOrchestrator.invokeStructuredOutput<PaperImplementationResultAnalysisRoleOutput>({
      single_request: guard,
      title_card_id: runtimeBase.titleCardId,
      feature_id: 'paper_implementation',
      node_id: SLOT_PROFILE.roleSlotId,
      workflow_run_id: runtimeBase.runId,
      node_attempt_id: `${runtimeBase.runId}.${this.safeId(SLOT_PROFILE.roleSlotId)}.attempt-0`,
      invocation_attempt_id: invocationAttemptId,
      execution_mode: request.execution_mode,
      executor_kind: 'single_agent',
      run_mode: this.topicRunMode(request.run_mode),
      profile_id: runtimeBase.modelProfileId,
      output_contract: PAPER_IMPLEMENTATION_RESULT_ANALYSIS_ROLE_OUTPUT_SCHEMA_ID,
      model_option_id: request.execution_mode === 'provider_llm' ? runtimeBase.modelOptionId : null,
      prompt: {
        promptTemplateId: SLOT_PROFILE.promptTemplateId,
        version: SLOT_PROFILE.promptTemplateVersion,
      },
      prompt_variant_key: SLOT_PROFILE.promptVariantId,
      // T-124 G4.6: one canonical schema for every execution mode — the role
      // output is fully typed (semantic content blocks), so the F5-1 wire
      // encoding (domain_gate_request_json carrier) is retired for this slot.
      schema_name: 'paper_implementation_result_analysis_role_output',
      schema: paperImplementationResultAnalysisRoleOutputSchema as unknown as Record<string, unknown>,
      messages,
      input_refs: [
        request.target_ref,
        ...request.source_refs,
      ],
      context_packet_refs: [{
        ref_type: 'artifact_ref',
        ref_id: `${runtimeBase.runId}.source-bundle`,
        title_card_id: runtimeBase.titleCardId,
      }],
      context_packet_hashes: [runtimeBase.sourceHashBundleHash],
      runtime_token_budget: this.runtimeTokenBudget(runtimeBase, request, messages),
      debate_extension: null,
      mocked_output: request.execution_mode === 'mocked_llm' && output
        ? {
          fixture_id: `${runtimeBase.runId}.${this.safeId(SLOT_PROFILE.roleSlotId)}.fixture`,
          output,
          mock_profile: SLOT_PROFILE.slotId,
        }
        : null,
      codex_response: request.execution_mode === 'codex_assisted' && output
        ? {
          output,
          operator_label: 'codex-local',
          response_source: 'operator_supplied',
        }
        : null,
      created_by: this.createdBy(request.execution_mode),
    });
    return invocationResult;
  }

  private async recordPreflightBlockedArtifact(
    runtimeBase: RuntimeBase,
    request: ResolvedResultAnalysisRuntimeRequest,
    blockerCodes: string[],
    session?: ScientificInvocationSession,
  ): Promise<RecordedRuntimeArtifact> {
    const output: PaperImplementationResultAnalysisRoleOutput = {
      role_slot_id: SLOT_PROFILE.roleSlotId,
      role_status: 'blocked',
      summary: 'Deterministic result-analysis preflight found blockers before semantic interpretation.',
      cited_source_refs: [...request.source_refs],
      blocker_codes: blockerCodes,
      warning_codes: [],
      scenario_outputs: [],
      interpretation: null,
      reliability: null,
      claim_implications: null,
    };
    const artifactPayload = this.roleArtifactPayload(runtimeBase, request, output);
    const artifact = this.buildRuntimeArtifact(runtimeBase, request, {
      artifactScope: 'role',
      roleSlotId: output.role_slot_id,
      callIndex: 1,
      executorKind: 'deterministic_preflight',
      artifactContractId: `${SLOT_PROFILE.artifactContractId}Role`,
      artifactContractVersion: 'v1',
      outputSchemaId: PAPER_IMPLEMENTATION_RESULT_ANALYSIS_ROLE_OUTPUT_SCHEMA_ID,
      artifactPayloadRefType: SLOT_PROFILE.roleArtifactRefType,
      artifactPayloadSeed: 'preflight_blocked',
      promptPacketHash: this.hash({
        run_id: runtimeBase.runId,
        role_slot_id: output.role_slot_id,
        source_hash_bundle_hash: runtimeBase.sourceHashBundleHash,
      }),
      promptVariantId: 'deterministic-preflight',
      runtimeStatus: 'blocked',
      runtimeFailureCode: null,
      providerCallCount: 0,
      blockerCodes: output.blocker_codes,
      warningCodes: output.warning_codes,
      output,
      artifactPayload,
      priorRoleArtifacts: [],
    });
    const stored = await this.recordCommandArtifact(artifact, session);
    const admission = await this.admit(stored, 'role');
    if (session) await session.repository.markArtifact(session.receipt, stored, admission);
    return { artifact: stored, admission, output };
  }

  private async recordRoleArtifact(
    runtimeBase: RuntimeBase,
    request: ResolvedResultAnalysisRuntimeRequest,
    roleInvocation: RoleInvocationOutcome,
    session?: ScientificInvocationSession,
  ): Promise<RecordedRuntimeArtifact> {
    const roleResult = roleInvocation.result;
    const output = roleResult.structured_output;
    const runtimeFailureCode = this.roleInvocationFailureCode(request, roleResult);
    const runtimeStatus = runtimeFailureCode
      ? 'failed_runtime'
      : output?.role_status === 'blocked' ? 'blocked' : 'passed';
    // T-124 S3-α4: a wrong role_slot_id echo is classified as a retryable
    // technical failure inside the bounded retry loop (single-source S2-C
    // constant) — it never surfaces as an HTTP 400 here.
    const artifactOutput = runtimeFailureCode
      ? {
        status: 'failed_runtime',
        error_code: runtimeFailureCode,
        blocker_codes: [runtimeFailureCode],
      }
      : output ?? {
        status: 'failed_runtime',
        error_code: 'AGENT_EXECUTION_FAILED',
        blocker_codes: roleResult.blocker_codes,
      };
    const artifactPayload = this.roleArtifactPayload(runtimeBase, request, artifactOutput);
    const artifact = this.buildRuntimeArtifact(runtimeBase, request, {
      artifactScope: 'role',
      roleSlotId: SLOT_PROFILE.roleSlotId,
      callIndex: 1,
      executorKind: SLOT_PROFILE.roleExecutorKind,
      artifactContractId: `${SLOT_PROFILE.artifactContractId}Role`,
      artifactContractVersion: 'v1',
      outputSchemaId: PAPER_IMPLEMENTATION_RESULT_ANALYSIS_ROLE_OUTPUT_SCHEMA_ID,
      artifactPayloadRefType: SLOT_PROFILE.roleArtifactRefType,
      artifactPayloadSeed: SLOT_PROFILE.roleSlotId,
      promptPacketHash: roleResult.provenance.prompt_packet_hash,
      promptVariantId: SLOT_PROFILE.promptVariantId,
      runtimeStatus,
      runtimeFailureCode,
      retryAttemptIndex: roleInvocation.retryAttemptIndex,
      providerCallCount: roleInvocation.providerCallCount,
      blockerCodes: runtimeFailureCode ? [runtimeFailureCode] : output?.blocker_codes ?? [],
      warningCodes: this.uniqueStrings([
        ...(output?.warning_codes ?? roleResult.warning_codes),
        ...this.retryWarningCodes(roleInvocation, runtimeFailureCode),
      ]),
      output: artifactOutput,
      artifactPayload,
      priorRoleArtifacts: [],
      modelOptionId: roleResult.provenance.model_option_id,
      responseReuseRef: roleResult.provenance.response_reuse_ref,
      responseHash: roleResult.provenance.structured_output_hash,
      tokenBudgetGateResult: roleResult.token_budget_gate_result,
      promptPacketCacheStatus: roleResult.provenance.prompt_packet_cache_status,
      promptPacketCacheResultRef: roleResult.provenance.prompt_packet_cache_result_ref,
      promptPacketCacheResultHash: roleResult.provenance.prompt_packet_cache_result_hash,
      compressionReportRef: roleResult.provenance.compression_report_ref,
      compressionReportHash: roleResult.provenance.compression_report_hash,
      compressedContextHash: roleResult.provenance.compressed_context_hash,
      auditHash: this.hash(roleResult.audit_snapshot),
    });
    const stored = await this.recordCommandArtifact(artifact, session);
    const admission = await this.admit(stored, 'role');
    if (session) await session.repository.markArtifact(session.receipt, stored, admission);
    return { artifact: stored, admission, output: runtimeFailureCode ? null : output ?? null };
  }

  private async recordFinalArtifact(
    runtimeBase: RuntimeBase,
    request: ResolvedResultAnalysisRuntimeRequest,
    input: {
      roleArtifact: RecordedRuntimeArtifact;
      status: 'passed' | 'blocked' | 'failed_runtime';
      runtimeFailureCode: string | null;
      providerCallCount: number;
      blockerCodes: string[];
      warningCodes: string[];
    },
    session?: ScientificInvocationSession,
  ): Promise<{ artifact: PaperImplementationRuntimeArtifactEnvelope; admission: PaperImplementationRuntimeAdmissionRecord }> {
    const finalPayload = this.finalPayload(runtimeBase, request, input);
    const scientificClosureArtifact = request.scientific_closure_context !== undefined;
    const finalArtifact = this.buildRuntimeArtifact(runtimeBase, request, {
      artifactScope: 'final',
      roleSlotId: null,
      callIndex: null,
      executorKind: 'single_agent',
      artifactContractId: SLOT_PROFILE.artifactContractId,
      artifactContractVersion: scientificClosureArtifact ? 'v2' : 'v1',
      outputSchemaId: scientificClosureArtifact
        ? PAPER_IMPLEMENTATION_RESULT_ANALYSIS_SCIENTIFIC_CLOSURE_OUTPUT_SCHEMA_ID
        : PAPER_IMPLEMENTATION_RESULT_ANALYSIS_FINAL_OUTPUT_SCHEMA_ID,
      artifactPayloadRefType: SLOT_PROFILE.finalArtifactRefType,
      artifactPayloadSeed: 'final',
      promptPacketHash: input.roleArtifact.artifact.prompt_packet_hash,
      promptVariantId: 'final',
      runtimeStatus: input.status,
      runtimeFailureCode: input.runtimeFailureCode,
      retryAttemptIndex: 0,
      providerCallCount: input.providerCallCount,
      blockerCodes: input.blockerCodes,
      warningCodes: input.warningCodes,
      output: finalPayload,
      artifactPayload: finalPayload as unknown as Record<string, unknown>,
      priorRoleArtifacts: [input.roleArtifact],
      finalArtifactHash: this.hash(finalPayload),
      finalArtifactRefType: SLOT_PROFILE.finalArtifactRefType,
      modelOptionId: input.roleArtifact.artifact.model_option_id ?? runtimeBase.modelOptionId,
      auditHash: this.hash({
        run_id: runtimeBase.runId,
        final_payload_hash: this.hash(finalPayload),
        role_artifact_hash: input.roleArtifact.artifact.artifact_payload_hash,
      }),
    });
    const stored = await this.recordCommandArtifact(finalArtifact, session);
    const admission = await this.admit(stored, 'final');
    if (session) await session.repository.markArtifact(session.receipt, stored, admission);
    return { artifact: stored, admission };
  }

  private async recordCommandArtifact(artifact: PaperImplementationRuntimeArtifactEnvelope, session?: ScientificInvocationSession) {
    if (!session) return this.runtimeAdmission.recordRuntimeArtifact(artifact);
    const planned = await session.repository.planArtifact(session.receipt, artifact);
    const existing = await this.runtimeAdmission.findRuntimeArtifact(planned.implementation_project_id, planned.runtime_artifact_id);
    if (existing) {
      if (existing.artifact_identity_hash !== planned.artifact_identity_hash
        || this.hash(existing) !== this.hash(planned)) throw invocationConflict('SCIENTIFIC_INVOCATION_ARTIFACT_CONFLICT');
      return existing;
    }
    return this.runtimeAdmission.recordRuntimeArtifact(planned);
  }

  private buildRuntimeArtifact(
    runtimeBase: RuntimeBase,
    request: ResolvedResultAnalysisRuntimeRequest,
    input: BuildArtifactInput,
  ): PaperImplementationRuntimeArtifactEnvelope {
    const artifactPayload = this.jsonSafeObject(input.artifactPayload);
    const payloadHash = this.hash(artifactPayload);
    const promptPacketHash = input.promptPacketHash;
    const promptPacketRef = this.ref('runtime_prompt_packet', `${runtimeBase.runId}.${this.safeId(input.roleSlotId ?? 'final')}.prompt`, request);
    const contextPacketHash = this.hash({
      run_id: runtimeBase.runId,
      role_slot_id: input.roleSlotId,
      source_hash_bundle_hash: runtimeBase.sourceHashBundleHash,
      prior_hashes: input.priorRoleArtifacts.map((item) => item.artifact.artifact_payload_hash),
    });
    const runtimeIdentity = {
      // S2-C C2: run_id pins the identity granularity explicitly to one runtime
      // run — replaying the same run_id (idempotent double-submit) collides on
      // the runtimeIdentityHash unique constraint (409), while a legitimate
      // re-advance/new run always carries a fresh run_id and never collides.
      run_id: runtimeBase.runId,
      implementation_project_id: runtimeBase.implementationProjectId,
      workflow_type: SLOT_PROFILE.workflowType,
      slot_id: SLOT_PROFILE.slotId,
      artifact_scope: input.artifactScope,
      role_slot_id: input.roleSlotId,
      call_index: input.callIndex,
      target_ref: request.target_ref,
      prompt_packet_hash: promptPacketHash,
      output_schema_id: input.outputSchemaId,
      execution_mode: request.execution_mode,
      model_profile_id: runtimeBase.modelProfileId,
      model_option_id: input.modelOptionId ?? runtimeBase.modelOptionId,
      prior_role_artifact_hashes: input.priorRoleArtifacts.map((item) => item.artifact.artifact_payload_hash),
      source_hash_bundle_hash: runtimeBase.sourceHashBundleHash,
    };
    const runtimeIdentityHash = this.hash(runtimeIdentity);
    const artifactPayloadRef = this.ref(
      input.artifactPayloadRefType,
      `${runtimeBase.runId}.${this.safeId(input.artifactPayloadSeed)}`,
      request,
      payloadHash,
    );
    const finalArtifactRef = input.artifactScope === 'final'
      ? this.ref(
        input.finalArtifactRefType ?? input.artifactPayloadRefType,
        `${runtimeBase.runId}.final`,
        request,
        input.finalArtifactHash ?? payloadHash,
      )
      : null;
    const tokenBudgetGateResult = input.tokenBudgetGateResult ?? {
      runtime_gate_status: 'not_applicable',
      role_slot_id: input.roleSlotId,
      context_packet_hash: contextPacketHash,
      prompt_packet_hash: promptPacketHash,
    };
    const tokenBudgetHash = this.hash(tokenBudgetGateResult);
    const promptPacketCacheStatus = this.promptPacketCacheStatus(input.promptPacketCacheStatus);
    const compressionApplied = Boolean(input.compressionReportRef && input.compressionReportHash && input.compressedContextHash);
    const artifactWithoutIdentity: Omit<PaperImplementationRuntimeArtifactEnvelope, 'artifact_identity_hash'> = {
      schema_version: PAPER_IMPLEMENTATION_RUNTIME_ARTIFACT_ENVELOPE_SCHEMA_VERSION,
      runtime_artifact_id: runtimeBase.scientificCommand ? `${runtimeBase.scientificCommand.receipt_id}.${input.artifactScope}`
        : this.idFactory(`pi_runtime_${input.artifactScope}`),
      runtime_identity_hash: runtimeIdentityHash,
      implementation_project_id: runtimeBase.implementationProjectId,
      workflow_type: SLOT_PROFILE.workflowType,
      slot_id: SLOT_PROFILE.slotId,
      artifact_scope: input.artifactScope,
      artifact_contract_id: input.artifactContractId,
      artifact_contract_version: input.artifactContractVersion,
      target_ref: request.target_ref,
      target_version_id: request.target_version_id ?? null,
      input_snapshot_ref: request.input_snapshot_ref,
      input_snapshot_hash: request.input_snapshot_hash,
      source_hash_bundle_hash: runtimeBase.sourceHashBundleHash,
      created_by: this.createdBy(request.execution_mode),
      created_at: runtimeBase.scientificCommand?.accepted_at ?? this.now(),
      role_slot_id: input.roleSlotId,
      call_index: input.callIndex,
      prior_role_artifact_refs: input.priorRoleArtifacts.map((item) => item.artifact.artifact_payload_ref),
      prior_role_artifact_hashes: input.priorRoleArtifacts.map((item) => item.artifact.artifact_payload_hash),
      role_chain_hash: this.hash(input.priorRoleArtifacts.map((item) => item.artifact.artifact_payload_hash)),
      final_artifact_ref: finalArtifactRef,
      final_artifact_hash: input.artifactScope === 'final' ? input.finalArtifactHash ?? payloadHash : null,
      run_mode: request.run_mode,
      execution_mode: request.execution_mode,
      executor_kind: input.executorKind,
      model_profile_id: runtimeBase.modelProfileId,
      model_option_id: input.modelOptionId ?? runtimeBase.modelOptionId,
      runtime_status: input.runtimeStatus,
      runtime_failure_code: input.runtimeFailureCode,
      retry_attempt_index: input.retryAttemptIndex ?? 0,
      provider_call_count: input.providerCallCount,
      response_reuse_status: this.responseReuseStatus(request.execution_mode, input.responseReuseRef),
      response_reuse_decision_ref: input.responseReuseRef
        ? this.ref('response_reuse_decision', input.responseReuseRef, request)
        : null,
      response_reuse_decision_hash: input.responseReuseRef ? this.hash(input.responseReuseRef) : null,
      allowed_side_effects: [],
      retrieval_packet_ref: null,
      retrieval_packet_hash: null,
      reviewed_statement_packet_ref: null,
      reviewed_statement_packet_hash: null,
      context_packet_ref: this.ref('runtime_context_packet', `${runtimeBase.runId}.${this.safeId(input.roleSlotId ?? 'final')}.context`, request),
      context_packet_hash: contextPacketHash,
      runtime_invocation_context_hash: this.hash(runtimeIdentity),
      context_policy_profile_hash: runtimeBase.contextPolicyProfileHash,
      cache_policy_profile_hash: runtimeBase.cachePolicyProfileHash,
      source_refs: [...request.source_refs],
      source_hashes: [...request.source_hashes],
      prompt_packet_ref: promptPacketRef,
      prompt_packet_hash: promptPacketHash,
      prompt_template_id: SLOT_PROFILE.promptTemplateId,
      prompt_template_version_id: SLOT_PROFILE.promptTemplateVersion,
      prompt_variant_id: input.promptVariantId,
      prompt_redaction_policy_hash: runtimeBase.promptRedactionPolicyHash,
      output_schema_id: input.outputSchemaId,
      context_cache_key_hash: this.hash({
        cache: 'context',
        source_hash_bundle_hash: runtimeBase.sourceHashBundleHash,
      }),
      context_cache_status: 'miss',
      context_cache_result_ref: null,
      context_cache_result_hash: null,
      prompt_packet_cache_key_hash: this.hash({
        cache: 'prompt',
        prompt_packet_hash: promptPacketHash,
        role_slot_id: input.roleSlotId,
      }),
      prompt_packet_cache_status: promptPacketCacheStatus,
      prompt_packet_cache_result_ref: input.promptPacketCacheResultRef ?? null,
      prompt_packet_cache_result_hash: input.promptPacketCacheResultHash ?? null,
      token_budget_gate_result_ref: this.ref(
        'token_budget_gate_result',
        `${runtimeBase.runId}.${this.safeId(input.roleSlotId ?? 'final')}.token-budget`,
        request,
        tokenBudgetHash,
      ),
      token_budget_gate_result_hash: tokenBudgetHash,
      compression_policy_profile_hash: runtimeBase.compressionPolicyProfileHash,
      compression_status: compressionApplied ? 'applied' : 'not_needed',
      compression_report_ref: input.compressionReportRef ?? null,
      compression_report_hash: input.compressionReportHash ?? null,
      compressed_context_packet_ref: input.compressedContextHash
        ? this.ref('compressed_context_packet', `${runtimeBase.runId}.${this.safeId(input.roleSlotId ?? 'final')}.compressed-context`, request, input.compressedContextHash)
        : null,
      compressed_context_packet_hash: input.compressedContextHash ?? null,
      artifact_payload: artifactPayload,
      artifact_payload_ref: artifactPayloadRef,
      artifact_payload_hash: payloadHash,
      output_hash: input.responseHash ?? payloadHash,
      runtime_audit_ref: this.ref('runtime_audit_envelope', `${runtimeBase.runId}.${this.safeId(input.roleSlotId ?? 'final')}.audit`, request),
      runtime_audit_hash: input.auditHash ?? this.hash({ runtime_identity: runtimeIdentityHash, payload_hash: payloadHash }),
      blocker_codes: this.uniqueStrings(input.blockerCodes),
      warning_codes: this.uniqueStrings(input.warningCodes),
    };
    return {
      ...artifactWithoutIdentity,
      artifact_identity_hash: this.hash(artifactWithoutIdentity),
    };
  }

  private finalPayload(
    runtimeBase: RuntimeBase,
    request: ResolvedResultAnalysisRuntimeRequest,
    input: {
      roleArtifact: RecordedRuntimeArtifact;
      status: 'passed' | 'blocked' | 'failed_runtime';
      runtimeFailureCode: string | null;
      blockerCodes: string[];
      warningCodes: string[];
    },
  ): PaperImplementationResultAnalysisArtifact | PaperImplementationResultAnalysisScientificClosureArtifact {
    const roleArtifact = input.roleArtifact.artifact;
    const roleOutput = input.roleArtifact.output;
    const admittedRoleRef = input.roleArtifact.admission.admitted_artifact_ref;
    const admittedRoleHash = input.roleArtifact.admission.admitted_artifact_hash;
    const base: PaperImplementationResultAnalysisArtifact = {
      status: input.status,
      slot_id: SLOT_PROFILE.slotId,
      workflow_type: SLOT_PROFILE.workflowType,
      target_ref: request.target_ref,
      preflight_blockers: this.uniqueStrings(request.preflight_blocker_codes ?? []),
      role_summary: roleOutput?.summary ?? null,
      role_blocker_codes: roleOutput?.blocker_codes ?? [],
      role_warning_codes: roleOutput?.warning_codes ?? [],
      blockers: this.uniqueStrings(input.blockerCodes),
      warnings: this.uniqueStrings(input.warningCodes),
      runtime_failure_code: input.runtimeFailureCode,
      // T-124 G4.6: the recorded domain_gate_request is SERVICE-ASSEMBLED (pure,
      // replayable) from the request context + the role's semantic content —
      // field semantics unchanged, source of truth moved off the LLM.
      domain_gate_request: input.status === 'passed' && roleOutput
        ? (this.assembleDomainGateRequest(request, roleOutput) as unknown as Record<string, unknown> | null)
        : null,
      scenario_outputs: roleOutput?.scenario_outputs ?? [],
      role_artifact_refs: [roleArtifact.artifact_payload_ref],
      role_artifact_hashes: [roleArtifact.artifact_payload_hash],
      admitted_role_artifact_refs: admittedRoleRef ? [admittedRoleRef] : [],
      admitted_role_artifact_hashes: admittedRoleHash ? [admittedRoleHash] : [],
      role_prompt_packet_refs: [roleArtifact.prompt_packet_ref],
      role_prompt_packet_hashes: [roleArtifact.prompt_packet_hash],
      role_token_budget_gate_result_refs: [roleArtifact.token_budget_gate_result_ref],
      role_compression_report_refs: roleArtifact.compression_report_ref ? [roleArtifact.compression_report_ref] : [],
      runtime_identity: {
        run_id: runtimeBase.runId,
        ...(runtimeBase.scientificCommand ? { scientific_invocation_receipt_id: runtimeBase.scientificCommand.receipt_id } : {}),
        slot_id: SLOT_PROFILE.slotId,
        role_artifact_hash: roleArtifact.artifact_payload_hash,
        source_hash_bundle_hash: runtimeBase.sourceHashBundleHash,
      },
      cache_identity: {
        context_cache_key_hashes: [roleArtifact.context_cache_key_hash],
        prompt_packet_cache_key_hashes: [roleArtifact.prompt_packet_cache_key_hash],
      },
      source_refs: [...request.source_refs],
      source_hash_bundle_hash: runtimeBase.sourceHashBundleHash,
    };
    const scientificContext = request.scientific_closure_context;
    if (!scientificContext) {
      return base;
    }
    return {
      ...base,
      scientific_closure_proposal: input.status === 'passed'
        && roleOutput?.interpretation
        && roleOutput.reliability
        && roleOutput.claim_implications
        ? {
          schema_version: 'PaperImplementationScientificClosureProposal@v1',
          validation_cycle_id: scientificContext.validation_cycle_id,
          closure_watermark_hash: scientificContext.closure_watermark_hash,
          primary_comparison_fact_ref: structuredClone(
            scientificContext.primary_comparison_fact_ref,
          ),
          ordered_evidence_refs: structuredClone(scientificContext.ordered_evidence_refs),
          interpretation_summary: roleOutput.interpretation.result_summary,
          reliability_assessment: structuredClone(roleOutput.reliability),
          limitations: {
            limitation_refs: structuredClone(roleOutput.reliability.limitation_refs),
            reliability_notes: [...roleOutput.reliability.reliability_notes],
          },
          claim_ceiling: roleOutput.claim_implications.allowed_claim_ceiling,
        }
        : null,
    };
  }

  private async admit(
    artifact: PaperImplementationRuntimeArtifactEnvelope,
    admissionScope: 'role' | 'final',
  ): Promise<PaperImplementationRuntimeAdmissionRecord> {
    const base = {
      implementation_project_id: artifact.implementation_project_id,
      runtime_artifact_id: artifact.runtime_artifact_id,
      admission_policy_id: admissionScope === 'final'
        ? `paper-implementation.${artifact.slot_id}.final-admission`
        : `paper-implementation.${artifact.slot_id}.role-admission`,
      admission_policy_version: 'v1',
      expected_runtime_identity_hash: artifact.runtime_identity_hash,
      expected_source_hash_bundle_hash: artifact.source_hash_bundle_hash,
      expected_retrieval_packet_hash: artifact.retrieval_packet_hash,
      expected_prompt_packet_hash: artifact.prompt_packet_hash,
      expected_output_schema_id: artifact.output_schema_id,
      expected_prior_role_artifact_hashes: artifact.prior_role_artifact_hashes,
    };
    if (admissionScope === 'final') {
      if (!artifact.final_artifact_hash) {
        throw new AppError(500, 'INTERNAL_ERROR', 'Final runtime artifact is missing final_artifact_hash.');
      }
      return this.runtimeAdmission.admitRuntimeArtifact({
        ...base,
        admission_scope: 'final',
        expected_final_artifact_hash: artifact.final_artifact_hash,
      });
    }
    return this.runtimeAdmission.admitRuntimeArtifact({
      ...base,
      admission_scope: 'role',
      expected_final_artifact_hash: null,
    });
  }

  private runtimeBase(
    implementationProjectId: string,
    request: ResolvedResultAnalysisRuntimeRequest,
    runId: string,
  ): RuntimeBase {
    const contextPolicyProfile = this.contextPolicyProfile();
    const contextPolicyProfileHash = this.hash(contextPolicyProfile);
    const sourceHashBundleHash = this.hash({
      source_refs: request.source_refs,
      source_hashes: request.source_hashes,
      // T-124 G4.5 Fix 1: injected bodies are part of the runtime identity so a
      // body change re-keys the bundle (auditable, cache-correct).
      source_context_packets: request.source_context_packets ?? [],
      scientific_closure_context: request.scientific_closure_context ?? null,
      target_ref: request.target_ref,
      input_snapshot_hash: request.input_snapshot_hash,
    });
    return {
      implementationProjectId,
      runId,
      titleCardId: this.titleCardId(request),
      profile: SLOT_PROFILE,
      sourceHashBundleHash,
      modelProfileId: request.model_profile_id?.trim() || SLOT_PROFILE.profileId,
      modelOptionId: request.execution_mode === 'provider_llm'
        ? request.model_option_id?.trim() || null
        : null,
      contextPolicyProfile,
      contextPolicyProfileHash,
      cachePolicyProfileHash: this.hash(contextPolicyProfile.cache_policy),
      promptRedactionPolicyHash: this.hash({
        policy_id: SLOT_PROFILE.promptPolicyId,
        store_rendered_prompt: false,
      }),
      compressionPolicyProfileHash: this.hash(contextPolicyProfile.compression_policy),
    };
  }

  private roleMessages(
    runtimeBase: RuntimeBase,
    request: ResolvedResultAnalysisRuntimeRequest,
  ): Array<{ role: 'system' | 'user'; content: string }> {
    return [
      {
        role: 'system',
        content: RESULT_ANALYSIS_PROMPT.system,
      },
      {
        role: 'user',
        content: stableStringify({
          slot_id: SLOT_PROFILE.slotId,
          role_slot_id: SLOT_PROFILE.roleSlotId,
          required_scenario_kinds: ['positive', 'negative', 'inconclusive', 'failed_run'],
          target_ref: request.target_ref,
          input_snapshot_ref: request.input_snapshot_ref,
          input_snapshot_hash: request.input_snapshot_hash,
          source_refs: request.source_refs,
          source_hashes: request.source_hashes,
          // T-124 G4.5 Fix 1: the actual source bodies (hash-fenced to source_refs).
          source_context_packets: request.source_context_packets ?? [],
          scientific_closure_context: request.scientific_closure_context ?? null,
          source_hash_bundle_hash: runtimeBase.sourceHashBundleHash,
        }),
      },
    ];
  }

  // S2-A boundary note: result-analysis does NOT wire the caller-side compression
  // attempt (its request face is refs/hashes only — no packet body to trim). The N3
  // token double-count fix below applies here regardless.
  private runtimeTokenBudget(
    runtimeBase: RuntimeBase,
    _request: ResolvedResultAnalysisRuntimeRequest,
    messages: Array<{ role: 'system' | 'user'; content: string }>,
  ): TopicSelectionAgentRuntimeTokenBudgetInput {
    return {
      context_policy_profile: runtimeBase.contextPolicyProfile,
      context_policy_profile_hash: runtimeBase.contextPolicyProfileHash,
      // N3 double-count fix: the request refs are already embedded verbatim in
      // `messages`; context_payloads must not re-carry them — the estimate below is
      // the single source of truth.
      context_payloads: [],
      extra_payloads: [{
        slot_id: SLOT_PROFILE.slotId,
        role_slot_id: SLOT_PROFILE.roleSlotId,
        required_scenario_kinds: ['positive', 'negative', 'inconclusive', 'failed_run'],
      }],
      estimated_input_tokens_override: this.estimatedInputTokens({ messages }),
      schema_overhead_tokens_override: 1_000,
    };
  }

  private contextPolicyProfile(): TopicSelectionContextPolicyProfile {
    return {
      schema_version: TOPIC_SELECTION_CONTEXT_POLICY_PROFILE_SCHEMA_VERSION,
      context_policy_profile_id: SLOT_PROFILE.contextPolicyId,
      context_policy_profile_version: 'v1',
      invocation_slot_id: SLOT_PROFILE.slotId,
      functional_template: 'support_only_semantic',
      execution_modifiers: [
        'provider_required_live',
        'codex_exact_reuse_allowed',
        'mock_replay_allowed',
        'compression_allowed_with_quality_gate',
      ],
      context_family: 'paper_implementation_result_analysis',
      allowed_source_kinds: [
        'authority_record',
        'ref_backed_artifact',
        'prior_llm_output',
      ],
      memory_policy: {
        allowed_memory_families: [],
        required_use_labels: [],
        stale_behavior: 'block',
        missing_required_memory_behavior: 'allow',
        durable_memory_as_standalone_evidence: false,
      },
      compression_policy: {
        compression_mode: 'required_when_over_budget',
        allowed_executor_kinds: ['deterministic_structural', 'codex_assisted'],
        compression_strategy_id: `${SLOT_PROFILE.slotId}.context-compression`,
        compression_strategy_version: 'v1',
        preserved_fact_kinds: [
          'run_evidence_ref',
          'validation_report_ref',
          'failed_run_accounting',
          'limitation_ref',
          'forbidden_overclaim',
          'required_followup_ref',
        ],
        forbidden_payload_classes: [
          'raw_provider_response',
          'provider_secret',
          'hidden_reasoning',
          'rendered_prompt_text',
        ],
        quality_gate_required: true,
      },
      cache_policy: {
        cache_enabled: true,
        cache_scope: 'context_identity_preprocessing',
        exact_key_fields: [
          'source_hash_bundle_hash',
          'prompt_variant_id',
          'model_profile_id',
          'model_option_id',
          'context_policy_profile_hash',
        ],
        stale_behavior: 'block',
        post_cache_gates: [
          'schema_validation',
          'runtime_admission',
          'authority_boundary',
        ],
      },
      token_budget_policy: {
        estimated_input_token_target: 24_000,
        estimated_output_token_budget: 1_800,
        context_window_tokens: 128_000,
        token_estimate_safety_margin: 1.25,
        unknown_estimate_behavior: 'blocked_over_budget',
      },
      reuse_policy: {
        provider_llm_response_reuse: 'blocked',
        codex_exact_reuse_requires_approval: true,
        mock_replay_allowed: true,
        provider_required_live_behavior: 'live_call_required',
      },
      post_reuse_gates: [
        'schema_validation',
        'runtime_admission',
        'authority_boundary',
      ],
      provenance_policy: {
        runtime_audit_envelope_required: true,
        operator_audit_summary_required: false,
        human_trust_summary_required: false,
        forbidden_persisted_payload_classes: [
          'raw_provider_response',
          'provider_secret',
          'hidden_reasoning',
          'rendered_prompt_text',
        ],
      },
      redaction_policy: `${SLOT_PROFILE.slotId}.redaction.v1`,
    };
  }

  private roleArtifactPayload(
    runtimeBase: RuntimeBase,
    request: ResolvedResultAnalysisRuntimeRequest,
    output: unknown,
  ): Record<string, unknown> {
    return {
      artifact_kind: `${SLOT_PROFILE.slotId}.role_artifact_payload`,
      target_ref: request.target_ref,
      source_refs: request.source_refs,
      source_hash_bundle_hash: runtimeBase.sourceHashBundleHash,
      role_output: output,
    };
  }

  private fixtureOutputForMode(
    request: ResolvedResultAnalysisRuntimeRequest,
  ): PaperImplementationResultAnalysisRoleOutput | null {
    if (request.execution_mode === 'mocked_llm') {
      return request.mocked_role_outputs?.[SLOT_PROFILE.roleSlotId] ?? null;
    }
    if (request.execution_mode === 'codex_assisted') {
      return request.codex_role_outputs?.[SLOT_PROFILE.roleSlotId] ?? null;
    }
    return null;
  }

  private assertRequest(request: RunPaperImplementationResultAnalysisRuntimeRequest): void {
    if (request.source_refs.length !== request.source_hashes.length) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'source_refs and source_hashes must have the same length.');
    }
    const runtimeHashPattern = /^[a-f0-9]{64}$/;
    if (
      !runtimeHashPattern.test(request.input_snapshot_hash)
      || !request.source_hashes.every((hashValue) => runtimeHashPattern.test(hashValue))
    ) {
      throw new AppError(
        400,
        'INVALID_PAYLOAD',
        'input_snapshot_hash and source_hashes must be bare SHA-256 hashes.',
      );
    }
    if ('scientific_closure_context' in request || 'scientific_packet_target' in request) {
      throw new AppError(
        400,
        'INVALID_PAYLOAD',
        'Caller-authored scientific_closure_context is not accepted; submit scientific_closure_intent.',
      );
    }
    const scientificIntent = request.scientific_closure_intent;
    if (scientificIntent) {
      if (
        normalizedPaperImplementationRefType(request.target_ref.ref_type) !== 'validationcycle'
        || request.run_mode !== 'product'
        || request.execution_mode !== 'provider_llm'
        || (request.source_context_packets?.length ?? 0) > 0
      ) {
        throw new AppError(
          400,
          'INVALID_PAYLOAD',
          'scientific_closure_intent requires a product/provider run targeting one ValidationCycle, without caller-supplied source bodies.',
        );
      }
    }
    if (request.run_mode === 'product' && request.execution_mode !== 'provider_llm') {
      throw new AppError(400, 'INVALID_PAYLOAD', 'product run_mode requires execution_mode=provider_llm.');
    }
    const requestedProfileId = request.model_profile_id?.trim() || null;
    if (requestedProfileId && requestedProfileId !== SLOT_PROFILE.profileId) {
      throw new AppError(
        400,
        'INVALID_PAYLOAD',
        `model_profile_id must match runtime slot profile ${SLOT_PROFILE.profileId}.`,
      );
    }
    if (request.execution_mode !== 'provider_llm' && request.model_option_id) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'model_option_id requires execution_mode=provider_llm.');
    }
    if (
      request.execution_mode === 'provider_llm'
      && (this.hasRoleOutputs(request.mocked_role_outputs) || this.hasRoleOutputs(request.codex_role_outputs))
    ) {
      throw new AppError(
        400,
        'INVALID_PAYLOAD',
        'provider_llm runtime requests must not include mocked_role_outputs or codex_role_outputs.',
      );
    }
    const requestedModelOptionId = request.model_option_id?.trim() || null;
    if (
      request.execution_mode === 'provider_llm'
      && requestedModelOptionId
      && !requestedModelOptionId.startsWith(`${SLOT_PROFILE.profileId}.`)
    ) {
      throw new AppError(
        400,
        'INVALID_PAYLOAD',
        `model_option_id must belong to runtime slot profile ${SLOT_PROFILE.profileId}.`,
      );
    }
    if (request.execution_mode === 'mocked_llm' && !request.mocked_role_outputs?.[SLOT_PROFILE.roleSlotId]) {
      throw new AppError(400, 'INVALID_PAYLOAD', `mocked_role_outputs.${SLOT_PROFILE.roleSlotId} is required.`);
    }
    if (request.execution_mode === 'codex_assisted' && !request.codex_role_outputs?.[SLOT_PROFILE.roleSlotId]) {
      throw new AppError(400, 'INVALID_PAYLOAD', `codex_role_outputs.${SLOT_PROFILE.roleSlotId} is required.`);
    }
  }

  private async resolveScientificClosureRequest(
    implementationProjectId: string,
    request: RunPaperImplementationResultAnalysisRuntimeRequest,
  ): Promise<ResolvedResultAnalysisRuntimeRequest> {
    const intent = request.scientific_closure_intent;
    if (!intent) return request;
    if (!this.scientificClosureContextResolver) {
      throw new AppError(
        500,
        'INTERNAL_ERROR',
        'Scientific closure context resolver is not configured.',
      );
    }
    const resolution = await this.scientificClosureContextResolver.resolve({
      implementation_project_id: implementationProjectId,
      validation_cycle_id: request.target_ref.ref_id,
      expected_closure_watermark_hash: intent.expected_closure_watermark_hash,
      title_card_id: this.titleCardId(request),
    });
    const authoritativeTypes = new Set([
      'runevidenceunit',
      'resultvalidationreport',
      'evaluationprotocolrevision',
    ]);
    const retainedSources = request.source_refs.flatMap((sourceRef, index) => (
      authoritativeTypes.has(normalizedPaperImplementationRefType(sourceRef.ref_type))
        ? []
        : [{ sourceRef, sourceHash: request.source_hashes[index]! }]
    ));
    return {
      ...request,
      target_ref: {
        ...request.target_ref,
        ref_type: 'validation_cycle',
      },
      source_refs: [
        ...retainedSources.map((source) => source.sourceRef),
        ...resolution.authoritative_sources.map((source) => source.source_ref),
      ],
      source_hashes: [
        ...retainedSources.map((source) => source.sourceHash),
        ...resolution.authoritative_sources.map((source) => source.source_hash),
      ],
      source_context_packets: resolution.authoritative_sources.map(
        (source) => source.source_context_packet,
      ),
      scientific_closure_context: resolution.context,
    };
  }

  private assertResolvedRequest(request: ResolvedResultAnalysisRuntimeRequest): void {
    assertBackHalfSourceContextPacketFence(
      request.source_refs,
      request.source_hashes,
      request.source_context_packets,
    );
    const scientificContext = request.scientific_closure_context;
    if (scientificContext) {
      const sourceEvidenceRefs = request.source_refs.filter(
        (ref) => normalizedPaperImplementationRefType(ref.ref_type) === 'runevidenceunit',
      );
      const evidenceOrderIsExact = scientificContext.ordered_evidence_refs.length
        === sourceEvidenceRefs.length
        && scientificContext.ordered_evidence_refs.every((ref, index) => {
          const sourceRef = sourceEvidenceRefs[index];
          return ref.ordinal === index + 1
            && sourceRef?.ref_id === ref.run_evidence_unit_id
            && sourceRef.version_id === ref.content_hash;
        });
      if (
        request.target_ref.ref_id !== scientificContext.validation_cycle_id
        || scientificContext.ordered_evidence_refs.length === 0
        || !evidenceOrderIsExact
      ) {
        throw new AppError(
          500,
          'INTERNAL_ERROR',
          'Server-resolved scientific closure context drifted from its authoritative source bundle.',
        );
      }
      // Scientific Packet creation belongs to explicit native Closure + relay;
      // this proposal must not require caller-invented legacy Packet/trace IDs.
      return;
    }
    // Structural Domain Gate readiness is checked after authoritative sources
    // have been merged so scientific requests need not guess server-owned REUs.
    const contextExtraction = extractResultAnalysisDomainGateContext(
      request.target_ref,
      request.source_refs,
    );
    if (!contextExtraction.ok) {
      throw new AppError(
        400,
        'INVALID_PAYLOAD',
        `result_analysis Domain Gate structural context is incomplete: ${contextExtraction.issues.join(' ')}`,
      );
    }
  }

  private hasRoleOutputs(
    outputs: RunPaperImplementationResultAnalysisRuntimeRequest['mocked_role_outputs']
      | RunPaperImplementationResultAnalysisRuntimeRequest['codex_role_outputs'],
  ): boolean {
    return Boolean(outputs && Object.keys(outputs).length > 0);
  }

  private result(
    runtimeBase: RuntimeBase,
    status: 'passed' | 'blocked' | 'failed_runtime',
    providerCallCount: number,
    artifacts: PaperImplementationRuntimeArtifactEnvelope[],
    admissions: PaperImplementationRuntimeAdmissionRecord[],
    finalArtifact: PaperImplementationRuntimeArtifactEnvelope | null,
    finalAdmission: PaperImplementationRuntimeAdmissionRecord | null,
  ): PaperImplementationResultAnalysisRuntimeResult {
    return {
      run_id: runtimeBase.runId,
      slot_id: SLOT_PROFILE.slotId,
      workflow_type: SLOT_PROFILE.workflowType,
      status,
      provider_call_count: providerCallCount,
      runtime_artifacts: artifacts,
      admission_records: admissions,
      final_runtime_artifact: finalArtifact,
      final_admission_record: finalAdmission,
      blocker_codes: this.uniqueStrings(artifacts.flatMap((item) => item.blocker_codes)),
      warning_codes: this.uniqueStrings(artifacts.flatMap((item) => item.warning_codes)),
      operational_telemetry: buildPaperImplementationRuntimeOperationalTelemetry({
        runId: runtimeBase.runId,
        workflowType: SLOT_PROFILE.workflowType,
        slotId: SLOT_PROFILE.slotId,
        status,
        providerCallCount,
        artifacts,
        admissions,
        finalArtifact,
        finalAdmission,
      }),
    };
  }

  private responseReuseStatus(
    executionMode: PaperImplementationAgentExecutionMode,
    responseReuseRef?: string | null,
  ): PaperImplementationRuntimeArtifactEnvelope['response_reuse_status'] {
    if (executionMode === 'provider_llm') {
      return 'miss';
    }
    if (responseReuseRef) {
      return 'hit_non_provider';
    }
    return 'not_applicable';
  }

  private promptPacketCacheStatus(
    status: TopicSelectionRuntimeCacheResult | null | undefined,
  ): PaperImplementationRuntimeCacheStatus {
    return status ?? 'not_applicable';
  }

  private estimatedInputTokens(value: unknown): number {
    return Math.ceil(stableStringify(value).length / 4);
  }

  private providerCallCount(result: TopicSelectionAgentInvocationResult<unknown>): number {
    if (result.provenance.execution_mode !== 'provider_llm') {
      return 0;
    }
    return result.provenance.telemetry?.request_count ?? (result.status === 'succeeded' ? 1 : 0);
  }

  private runtimeFailureCode(
    result: TopicSelectionAgentInvocationResult<PaperImplementationResultAnalysisRoleOutput>,
  ): string | null {
    return result.status === 'succeeded' && result.structured_output
      ? null
      : result.error_code ?? 'AGENT_EXECUTION_FAILED';
  }

  private roleInvocationFailureCode(
    request: ResolvedResultAnalysisRuntimeRequest,
    result: TopicSelectionAgentInvocationResult<PaperImplementationResultAnalysisRoleOutput>,
  ): string | null {
    const runtimeFailureCode = this.runtimeFailureCode(result);
    if (runtimeFailureCode) {
      return runtimeFailureCode;
    }
    // T-124 S3-α4 (S2-C single-source pattern) + 复审 F3-5: a wrong role_slot_id
    // echo is a retryable technical failure, not an HTTP 400.
    const echoCode = roleSlotEchoMismatchCode(result.structured_output, SLOT_PROFILE.roleSlotId);
    if (echoCode) {
      return echoCode;
    }
    return this.semanticOutputFailureCode(request, result.structured_output);
  }

  /**
   * T-124 G4.6 semantic completeness + deterministic assembly pre-check for a
   * passed role output:
   * - all three typed semantic blocks must be present (missing/incomplete →
   *   retryable RESULT_ANALYSIS_DOMAIN_GATE_REQUEST_MISSING; the service never
   *   writes content on the model's behalf),
   * - the four scenario kinds must be covered,
   * - the SERVICE-ASSEMBLED CreateResultInterpretationPacketRequest must pass
   *   the exact Domain Gate ajv schema (retained G4.5 pre-check; failures are
   *   retryable RESULT_ANALYSIS_DOMAIN_GATE_REQUEST_MALFORMED, never a 400 at
   *   the Domain Gate materialize step).
   */
  private semanticOutputFailureCode(
    request: ResolvedResultAnalysisRuntimeRequest,
    output: PaperImplementationResultAnalysisRoleOutput | null,
  ): string | null {
    if (!output || output.role_status !== 'passed') {
      return null;
    }
    if (!output.interpretation || !output.reliability || !output.claim_implications) {
      return 'RESULT_ANALYSIS_DOMAIN_GATE_REQUEST_MISSING';
    }
    // T-124 G5 FIX-A item 12: the assertion-ref position must not be polluted
    // with source-bundle evidence refs (systematic fix for the run 013 / gs-002
    // recurrence — the model kept citing evidence refs where argument-assertion
    // refs belong; evidence linkage rides the structural source bundle).
    if (
      this.hasForbiddenAssertionRef(output.interpretation.supports_assertion_refs)
      || this.hasForbiddenAssertionRef(output.interpretation.challenges_assertion_refs)
    ) {
      return 'RESULT_ANALYSIS_ASSERTION_REF_TYPE_INVALID';
    }
    const observedKinds = new Set(output.scenario_outputs.map((scenario) => scenario.scenario_kind));
    const missingKind = PAPER_IMPLEMENTATION_RESULT_ANALYSIS_SCENARIO_KINDS.find((kind) => !observedKinds.has(kind));
    if (missingKind) {
      return 'RESULT_ANALYSIS_SCENARIO_SET_INCOMPLETE';
    }
    const assembled = this.assembleDomainGateRequest(request, output);
    if (!assembled || !this.domainGateRequestValidator(assembled)) {
      return 'RESULT_ANALYSIS_DOMAIN_GATE_REQUEST_MALFORMED';
    }
    return null;
  }

  /**
   * T-124 G5 FIX-A item 12: true when any ref is a source-bundle / evidence /
   * interpretation ref that cannot occupy the argument-assertion position.
   */
  private hasForbiddenAssertionRef(refs: TopicSelectionFunctionalRef[]): boolean {
    return refs.some((ref) =>
      RESULT_ANALYSIS_FORBIDDEN_ASSERTION_REF_TYPES.has(normalizedPaperImplementationRefType(ref.ref_type)));
  }

  /**
   * T-124 G4.6: pure deterministic assembly of the
   * CreateResultInterpretationPacketRequest. Structural fields come from the
   * request context (target validation_cycle + declared source refs — asserted
   * complete before any provider call); semantic fields are mapped verbatim
   * from the role's typed blocks. Returns null when a semantic block is absent
   * (blocked outputs / never a substitute content path).
   */
  private assembleDomainGateRequest(
    request: ResolvedResultAnalysisRuntimeRequest,
    output: PaperImplementationResultAnalysisRoleOutput,
  ): CreateResultInterpretationPacketRequest | null {
    if (!output.interpretation || !output.reliability || !output.claim_implications) {
      return null;
    }
    if (request.scientific_packet_target) {
      return { ...assembleCreateResultInterpretationPacketRequest({ context: {
        result_interpretation_packet_id: request.scientific_packet_target.packet_id,
        validation_cycle_id: request.target_ref.ref_id, experiment_plan_light_id: null,
        trace_manifest_id: request.scientific_packet_target.trace_id,
        run_evidence_refs: request.source_refs.filter((ref) => normalizedPaperImplementationRefType(ref.ref_type) === 'runevidenceunit'),
        validation_report_refs: request.source_refs.filter((ref) => normalizedPaperImplementationRefType(ref.ref_type) === 'resultvalidationreport'),
        metric_refs: [],
      }, interpretation: output.interpretation, reliability: output.reliability, claimImplications: output.claim_implications,
      createdBy: this.createdBy(request.execution_mode) }), policy_version_id: request.scientific_packet_target.policy_version_id };
    }
    const extraction = extractResultAnalysisDomainGateContext(request.target_ref, request.source_refs);
    if (!extraction.ok) {
      return null;
    }
    return assembleCreateResultInterpretationPacketRequest({
      context: extraction.context,
      interpretation: output.interpretation,
      reliability: output.reliability,
      claimImplications: output.claim_implications,
      createdBy: this.createdBy(request.execution_mode),
    });
  }

  private retryWarningCodes(
    roleInvocation: RoleInvocationOutcome,
    runtimeFailureCode: string | null,
  ): string[] {
    if (roleInvocation.retryAttemptIndex === 0) {
      return [];
    }
    return runtimeFailureCode
      ? ['RUNTIME_TECHNICAL_RETRY_EXHAUSTED']
      : ['RUNTIME_TECHNICAL_RETRY_RECOVERED'];
  }

  private totalProviderCalls(artifacts: PaperImplementationRuntimeArtifactEnvelope[]): number {
    return artifacts.reduce((sum, artifact) => sum + artifact.provider_call_count, 0);
  }

  private topicRunMode(runMode: PaperImplementationAgentRunMode): 'test' | 'acceptance' | 'product' {
    if (runMode === 'mock') {
      return 'test';
    }
    if (runMode === 'product') {
      return 'product';
    }
    return 'acceptance';
  }

  private createdBy(executionMode: PaperImplementationAgentExecutionMode): TopicSelectionActorType {
    if (executionMode === 'provider_llm') {
      return 'llm';
    }
    if (executionMode === 'codex_assisted') {
      return 'hybrid';
    }
    return 'system';
  }

  private titleCardId(request: RunPaperImplementationResultAnalysisRuntimeRequest): string | null {
    return request.target_ref.title_card_id
      ?? request.input_snapshot_ref.title_card_id
      ?? request.source_refs.find((ref) => ref.title_card_id)?.title_card_id
      ?? null;
  }

  private ref(
    refType: string,
    refId: string,
    request: ResolvedResultAnalysisRuntimeRequest,
    versionId: string | null = null,
  ): TopicSelectionFunctionalRef {
    return {
      ref_type: refType,
      ref_id: refId,
      title_card_id: this.titleCardId(request),
      version_id: versionId,
    };
  }

  private jsonSafeObject(value: Record<string, unknown>): Record<string, unknown> {
    const jsonSafeValue = JSON.parse(JSON.stringify(value)) as unknown;
    if (jsonSafeValue && typeof jsonSafeValue === 'object' && !Array.isArray(jsonSafeValue)) {
      return jsonSafeValue as Record<string, unknown>;
    }
    return { output: jsonSafeValue ?? null };
  }

  private safeId(value: string): string {
    return value.replace(/[^a-zA-Z0-9_-]/g, '_');
  }

  private hash(value: unknown): string {
    return sha256Text(stableStringify(value));
  }

  private uniqueStrings(values: string[]): string[] {
    return [...new Set(values.filter((value) => value.trim().length > 0))];
  }
}
