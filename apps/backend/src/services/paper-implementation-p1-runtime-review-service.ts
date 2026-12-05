import crypto from 'node:crypto';
import { Ajv, type ValidateFunction } from 'ajv';
import {
  PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_PROFILE_ID,
  PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_PROMPT_TEMPLATE_ID,
  PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_SLOT_ID,
  PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_PROFILE_ID,
  PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_PROMPT_TEMPLATE_ID,
  PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_SLOT_ID,
  PAPER_IMPLEMENTATION_P1_REVIEW_FINAL_OUTPUT_SCHEMA_ID,
  PAPER_IMPLEMENTATION_P1_REVIEW_PROMPT_TEMPLATE_VERSION,
  PAPER_IMPLEMENTATION_P1_REVIEW_ROLE_OUTPUT_SCHEMA_ID,
  PAPER_IMPLEMENTATION_RUNTIME_ARTIFACT_ENVELOPE_SCHEMA_VERSION,
  paperImplementationP1RuntimeReviewRoleOutputSchema,
  paperImplementationP1RuntimeReviewRoleWireOutputSchema,
  type PaperImplementationP1RuntimeReviewArtifact,
  type PaperImplementationP1RuntimeReviewRoleOutput,
  type PaperImplementationP1RuntimeReviewRoleSlotId,
  type PaperImplementationP1RuntimeReviewSlotId,
  type PaperImplementationRuntimeAdmissionRecord,
  type PaperImplementationRuntimeArtifactEnvelope,
  type PaperImplementationRuntimeCacheStatus,
  type PaperImplementationRuntimeExecutorKind,
  type RunPaperImplementationP1RuntimeReviewRequest,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-runtime-contracts';
import {
  createClaimCandidateRequestSchema,
  createImplementationDossierRequestSchema,
  type ClaimCandidate,
  type CreateClaimCandidateRequest,
  type CreateImplementationDossierRequest,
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
  TopicSelectionAgentDebateExtension,
  TopicSelectionAgentTokenBudgetGateResult,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-agent-invocation-contracts';

import { AppError } from '../errors/app-error.js';
import type { PaperImplementationRepository } from '../repositories/paper-implementation.repository.js';
import type {
  PaperImplementationResultClaimDossierRepository,
} from '../repositories/paper-implementation-result-claim-dossier.repository.js';
import {
  sha256Text,
  stableStringify,
} from './literature-content-processing-utils.js';
import {
  type TopicSelectionAgentInvocationResult,
  type TopicSelectionAgentRuntimeTokenBudgetInput,
  type TopicSelectionAgentOrchestratorService,
} from './topic-selection-agent-orchestrator-service.js';
import {
  PaperImplementationRuntimeAdmissionService,
} from './paper-implementation-runtime-admission-service.js';
import { paperImplementationPrompt } from './paper-implementation-prompt-config.js';
import {
  assertResumeRunIdConsistency,
  PaperImplementationRuntimeResumeEngine,
  RESUME_ISSUE_CODES,
  type ResumeRequestIdentity,
} from './paper-implementation-runtime-resume.js';
import { requireActiveImplementationProject } from './paper-implementation-runtime-preflight.js';
import {
  assertBackHalfSourceContextPacketFence,
  normalizedPaperImplementationRefType,
  PAPER_IMPLEMENTATION_DEBATE_RETRYABLE_RUNTIME_FAILURE_CODES,
  PAPER_IMPLEMENTATION_ROLE_BLOCKED_CODES_MISSING_FAILURE_CODE,
  PAPER_IMPLEMENTATION_ROLE_SLOT_ECHO_MISMATCH_FAILURE_CODE,
  PAPER_IMPLEMENTATION_RUNTIME_WIRE_JSON_DECODE_FAILED_FAILURE_CODE,
  recordSlotProviderCallTelemetry,
} from './paper-implementation-runtime-utils.js';
import type {
  PaperImplementationRuntimeTelemetryCollector,
} from './paper-implementation-runtime-telemetry-service.js';
import {
  assembleCreateClaimCandidateRequest,
  assembleCreateImplementationDossierRequest,
  extractClaimBoundaryDomainGateContext,
  extractDossierReadinessDomainGateContext,
  refsWithinDeclaredSet,
  type PaperImplementationDossierClosedCycleAuthority,
} from './paper-implementation-domain-gate-assembly.js';
import type {
  PaperImplementationClosedInterpretationPacketViewReader,
} from './paper-implementation-result-packet-v2-materializer.js';
import {
  CLAIM_SUPPORT_EVIDENCE_REF_TYPES,
  hashPersistedClaimCandidateForP1Binding,
} from './paper-implementation-result-claim-dossier-service.js';
import {
  assessPaperImplementationDebateComplexityShadow,
  type PaperImplementationDebateComplexityTier,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-debate-complexity-shadow';
import {
  buildPaperImplementationRuntimeOperationalTelemetry,
  type PaperImplementationRuntimeOperationalTelemetry,
} from './paper-implementation-runtime-operational-telemetry.js';

export interface PaperImplementationP1RuntimeReviewResult {
  run_id: string;
  slot_id: PaperImplementationP1RuntimeReviewSlotId;
  workflow_type: 'claim_boundary_review' | 'dossier_readiness_prep';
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

export type PaperImplementationP1AgentOrchestrator =
  Pick<TopicSelectionAgentOrchestratorService, 'invokeStructuredOutput'>;

interface RuntimeServiceOptions {
  projectRepository: PaperImplementationRepository;
  runtimeAdmission: PaperImplementationRuntimeAdmissionService;
  agentOrchestrator: PaperImplementationP1AgentOrchestrator;
  closedPacketViewReader?: PaperImplementationClosedInterpretationPacketViewReader | null;
  claimCandidateReader?: Pick<PaperImplementationResultClaimDossierRepository, 'findClaimCandidateById'> | null;
  telemetryCollector?: PaperImplementationRuntimeTelemetryCollector | null;
  idFactory?: (prefix: string) => string;
  now?: () => string;
}

interface SlotProfile {
  slotId: PaperImplementationP1RuntimeReviewSlotId;
  workflowType: 'claim_boundary_review' | 'dossier_readiness_prep';
  profileId: string;
  promptTemplateId: string;
  promptTemplateVersion: string;
  contextPolicyId: string;
  roleSpecs: RoleSpec[];
  finalArtifactRefType: string;
  roleArtifactRefType: string;
  artifactContractId: string;
  promptPolicyId: string;
}

interface RoleSpec {
  slotId: PaperImplementationP1RuntimeReviewRoleSlotId;
  executorKind: PaperImplementationRuntimeExecutorKind;
  promptVariantId: string;
  debateRole: TopicSelectionAgentDebateExtension['role'];
}

interface RecordedRuntimeArtifact {
  artifact: PaperImplementationRuntimeArtifactEnvelope;
  admission: PaperImplementationRuntimeAdmissionRecord;
  output: PaperImplementationP1RuntimeReviewRoleOutput | null;
}

interface P1ResumeState {
  /** Admitted role artifacts reused as the executed prefix, in role order. */
  reused: RecordedRuntimeArtifact[];
  /** Next call index of the resumed run (max recorded call index + 1). */
  nextCallIndex: number;
}

interface RoleInvocationOutcome {
  result: TopicSelectionAgentInvocationResult<PaperImplementationP1RuntimeReviewRoleOutput>;
  retryAttemptIndex: number;
  providerCallCount: number;
  runtimeFailureCode: string | null;
}

interface RuntimeBase {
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
  // S4-C record-only shadow tier (zero execution-path effect).
  shadowTier: PaperImplementationDebateComplexityTier;
  dossierClosedAuthority?: PaperImplementationDossierClosedCycleAuthority;
  dossierResolvedClaims?: ClaimCandidate[];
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

const CLAIM_ROLE_SPECS: RoleSpec[] = [
  {
    slotId: 'claim_boundary_review.boundary_critic',
    executorKind: 'semantic_skeptic',
    promptVariantId: 'boundary-critic.main',
    debateRole: 'deep_critic',
  },
  {
    slotId: 'claim_boundary_review.evidence_skeptic',
    executorKind: 'semantic_skeptic',
    promptVariantId: 'evidence-skeptic.main',
    debateRole: 'deep_critic',
  },
  {
    slotId: 'claim_boundary_review.adjudicator_final',
    executorKind: 'semantic_arbiter',
    promptVariantId: 'adjudicator.final',
    debateRole: 'arbiter',
  },
];

const DOSSIER_ROLE_SPECS: RoleSpec[] = [
  {
    slotId: 'dossier_readiness_prep.readiness_reviewer',
    executorKind: 'semantic_support_mapper',
    promptVariantId: 'readiness-reviewer.main',
    debateRole: 'explorer',
  },
  {
    slotId: 'dossier_readiness_prep.blocker_skeptic',
    executorKind: 'semantic_skeptic',
    promptVariantId: 'blocker-skeptic.main',
    debateRole: 'deep_critic',
  },
  {
    slotId: 'dossier_readiness_prep.scenario_adjudicator_final',
    executorKind: 'semantic_arbiter',
    promptVariantId: 'scenario-adjudicator.final',
    debateRole: 'arbiter',
  },
];

const SLOT_PROFILES: Record<PaperImplementationP1RuntimeReviewSlotId, SlotProfile> = {
  [PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_SLOT_ID]: {
    slotId: PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_SLOT_ID,
    workflowType: 'claim_boundary_review',
    profileId: PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_PROFILE_ID,
    promptTemplateId: PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_PROMPT_TEMPLATE_ID,
    promptTemplateVersion: PAPER_IMPLEMENTATION_P1_REVIEW_PROMPT_TEMPLATE_VERSION,
    contextPolicyId: 'paper-implementation.claim-boundary.context-policy.v1',
    roleSpecs: CLAIM_ROLE_SPECS,
    finalArtifactRefType: 'claim_boundary_review_artifact',
    roleArtifactRefType: 'claim_boundary_review_role_artifact',
    artifactContractId: 'ClaimBoundaryReviewArtifact',
    promptPolicyId: 'paper-implementation.claim-boundary.prompt-redaction.v1',
  },
  [PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_SLOT_ID]: {
    slotId: PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_SLOT_ID,
    workflowType: 'dossier_readiness_prep',
    profileId: PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_PROFILE_ID,
    promptTemplateId: PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_PROMPT_TEMPLATE_ID,
    promptTemplateVersion: PAPER_IMPLEMENTATION_P1_REVIEW_PROMPT_TEMPLATE_VERSION,
    contextPolicyId: 'paper-implementation.dossier-readiness.context-policy.v1',
    roleSpecs: DOSSIER_ROLE_SPECS,
    finalArtifactRefType: 'dossier_readiness_audit_artifact',
    roleArtifactRefType: 'dossier_readiness_role_artifact',
    artifactContractId: 'DossierReadinessAuditArtifact',
    promptPolicyId: 'paper-implementation.dossier-readiness.prompt-redaction.v1',
  },
};

const MAX_TECHNICAL_RETRY_ATTEMPT_INDEX = 1;
// T-124 S3 复审 F5-1 (narrowed by G4.6): a provider wire output whose JSON-string
// carrier (scenario_output_jsons or the N7 mapping) fails to parse/validate
// into the canonical shape is a retryable technical failure
// (SCHEMA_VALIDATION semantics — one same-profile retry, then terminal), never
// an HTTP 400.
// S4 复审 FA-2: single-sourced from runtime-utils so the retry_kind classifier
// registers it as `technical` (it previously mislabeled it `semantic`).
const RUNTIME_WIRE_JSON_DECODE_FAILED = PAPER_IMPLEMENTATION_RUNTIME_WIRE_JSON_DECODE_FAILED_FAILURE_CODE;
// T-124 G4.5 Fix 2 (retained under G4.6 service-side assembly): a
// SERVICE-ASSEMBLED Create*Request that cannot satisfy the target schema
// (e.g. empty semantic strings from the adjudicator) is a retryable semantic
// failure at the slot (one same-profile retry, then terminal failed_runtime),
// never a 400 at the Domain Gate materialize step.
const P1_DOMAIN_GATE_REQUEST_MALFORMED = 'P1_DOMAIN_GATE_REQUEST_MALFORMED';
// T-124 G4.6: a passed final adjudicator that omits its typed semantic-proposal
// block (claim_proposal / dossier_proposal) cannot be assembled — retryable
// semantic failure through the existing channel; the service never writes
// content on the model's behalf. G5 FIX-A item 4 reuses this class for a claim
// proposal that cited no admissible evidence-class support ref (the retired
// REU-floor fallback): the adjudicator must cite REU evidence one-by-one.
const P1_DOMAIN_GATE_REQUEST_MISSING = 'P1_DOMAIN_GATE_REQUEST_MISSING';
// T-124 G5 FIX-A item 3: a claim proposal whose support / challenge refs are not
// a subset of the declared source refs (a model-invented ref outside the request
// face) is a retryable semantic failure — the model must cite only declared refs.
const P1_CLAIM_PROPOSAL_REFS_UNFENCED = 'P1_CLAIM_PROPOSAL_REFS_UNFENCED';
// T-124 G5 FIX-A item 2: a statically-decidable constraint mirrored to the slot
// pre-check. A strong claim with no human-confirmation ref in the context (the
// model can retry at moderate), or a ready dossier with no readiness gate result
// in the context — both retryable rather than a wasted Domain Gate 409.
const P1_CLAIM_STRENGTH_CONFIRMATION_MISSING = 'P1_CLAIM_STRENGTH_CONFIRMATION_MISSING';
const P1_DOSSIER_READINESS_GATE_MISSING = 'P1_DOSSIER_READINESS_GATE_MISSING';
// T-124 G5 FIX-A item 1: a dossier disposition the request cannot express — a
// parked status with no reopen_condition, or an abandoned status with no
// abandon_reason — is retryable (the adjudicator must supply the channel).
const P1_DOSSIER_DISPOSITION_INCOMPLETE = 'P1_DOSSIER_DISPOSITION_INCOMPLETE';
const RETRYABLE_RUNTIME_FAILURE_CODES = new Set<string>([
  ...PAPER_IMPLEMENTATION_DEBATE_RETRYABLE_RUNTIME_FAILURE_CODES,
  RUNTIME_WIRE_JSON_DECODE_FAILED,
  P1_DOMAIN_GATE_REQUEST_MALFORMED,
  P1_DOMAIN_GATE_REQUEST_MISSING,
  P1_CLAIM_PROPOSAL_REFS_UNFENCED,
  P1_CLAIM_STRENGTH_CONFIRMATION_MISSING,
  P1_DOSSIER_READINESS_GATE_MISSING,
  P1_DOSSIER_DISPOSITION_INCOMPLETE,
]);

export class PaperImplementationP1RuntimeReviewService {
  private readonly projectRepository: PaperImplementationRepository;
  private readonly runtimeAdmission: PaperImplementationRuntimeAdmissionService;
  private readonly agentOrchestrator: PaperImplementationP1AgentOrchestrator;
  private readonly closedPacketViewReader: PaperImplementationClosedInterpretationPacketViewReader | null;
  private readonly claimCandidateReader: Pick<PaperImplementationResultClaimDossierRepository, 'findClaimCandidateById'> | null;
  private readonly telemetryCollector: PaperImplementationRuntimeTelemetryCollector | null;
  private readonly idFactory: (prefix: string) => string;
  private readonly now: () => string;
  // T-124 G4.5 Fix 2: shape-only pre-check of the adjudicator's
  // domain_gate_request against the exact schema the Domain Gate materializer
  // compiles, selected by workflow. Existence / authority stays the gate's job.
  private readonly domainGateRequestValidators: Record<
    'claim_boundary_review' | 'dossier_readiness_prep',
    ValidateFunction
  >;
  private readonly canonicalRoleOutputValidator: ValidateFunction<PaperImplementationP1RuntimeReviewRoleOutput>;

  constructor(options: RuntimeServiceOptions) {
    this.projectRepository = options.projectRepository;
    this.runtimeAdmission = options.runtimeAdmission;
    this.agentOrchestrator = options.agentOrchestrator;
    this.closedPacketViewReader = options.closedPacketViewReader ?? null;
    this.claimCandidateReader = options.claimCandidateReader ?? null;
    this.telemetryCollector = options.telemetryCollector ?? null;
    this.idFactory = options.idFactory ?? ((prefix) => `${prefix}_${crypto.randomUUID()}`);
    this.now = options.now ?? (() => new Date().toISOString());
    const ajv = new Ajv({ allErrors: true, strict: false, removeAdditional: false });
    this.canonicalRoleOutputValidator = ajv.compile<PaperImplementationP1RuntimeReviewRoleOutput>(paperImplementationP1RuntimeReviewRoleOutputSchema);
    this.domainGateRequestValidators = {
      claim_boundary_review: ajv.compile(createClaimCandidateRequestSchema),
      dossier_readiness_prep: ajv.compile(createImplementationDossierRequestSchema),
    };
  }

  async runClaimBoundaryDebate(
    implementationProjectId: string,
    request: RunPaperImplementationP1RuntimeReviewRequest,
  ): Promise<PaperImplementationP1RuntimeReviewResult> {
    return this.runReview(PAPER_IMPLEMENTATION_CLAIM_BOUNDARY_DEBATE_SLOT_ID, implementationProjectId, request);
  }

  async runDossierReadinessAudit(
    implementationProjectId: string,
    request: RunPaperImplementationP1RuntimeReviewRequest,
  ): Promise<PaperImplementationP1RuntimeReviewResult> {
    return this.runReview(PAPER_IMPLEMENTATION_DOSSIER_READINESS_AUDIT_SLOT_ID, implementationProjectId, request);
  }

  private async runReview(
    slotId: PaperImplementationP1RuntimeReviewSlotId,
    implementationProjectId: string,
    request: RunPaperImplementationP1RuntimeReviewRequest,
  ): Promise<PaperImplementationP1RuntimeReviewResult> {
    const profile = SLOT_PROFILES[slotId];
    this.assertRequest(profile, request);
    await requireActiveImplementationProject(this.projectRepository, implementationProjectId);
    // D9 resume (T-124 S3-α1): same semantics as the trace-integrity debate —
    // the resume continues the ORIGINAL run identity, reuses that run's
    // already-admitted role artifacts as the executed prefix (no provider
    // re-issue), and newly executed roles take the run's next call indexes.
    const resumeRunId = request.resume_from_run_id?.trim() || null;
    const runId = resumeRunId ?? (request.run_id?.trim() || this.idFactory('pi_p1_runtime_run'));
    const dossierClosedAuthority = profile.workflowType === 'dossier_readiness_prep'
      ? await this.resolveDossierClosedCycleAuthority(implementationProjectId, request)
      : undefined;
    const runtimeBase = this.runtimeBase(
      implementationProjectId,
      request,
      runId,
      profile,
      dossierClosedAuthority,
    );
    const artifacts: PaperImplementationRuntimeArtifactEnvelope[] = [];
    const admissions: PaperImplementationRuntimeAdmissionRecord[] = [];
    const preflightBlockerCodes = this.uniqueStrings(request.preflight_blocker_codes ?? []);

    let resume: P1ResumeState | null = null;
    if (resumeRunId) {
      const engine = this.resumeEngine(profile);
      const resumeIdentity = this.resumeIdentity(runtimeBase, request);
      const idempotent = await engine.idempotentResumeChain(resumeIdentity);
      if (idempotent) {
        return this.result(
          runtimeBase,
          idempotent.status,
          idempotent.providerCallCount,
          idempotent.artifacts,
          idempotent.admissions,
          idempotent.finalArtifact,
          idempotent.finalAdmission,
        );
      }
      if (preflightBlockerCodes.length > 0) {
        throw new AppError(
          409,
          'VERSION_CONFLICT',
          `Resume of run ${runId} rejected: deterministic preflight is no longer clean for the original run identity.`,
          { resume_issue_codes: [RESUME_ISSUE_CODES.PREFLIGHT_NO_LONGER_CLEAN], blocker_codes: preflightBlockerCodes },
        );
      }
      const loaded = await engine.loadResumeState(resumeIdentity);
      // F1-2: when the resume request omits model_option_id, pin the recorded run's
      // option so newly executed roles inherit it instead of drifting to null.
      if (
        request.execution_mode === 'provider_llm'
        && !request.model_option_id?.trim()
        && loaded.recordedModelOptionId
      ) {
        runtimeBase.modelOptionId = loaded.recordedModelOptionId;
      }
      resume = { reused: loaded.reused, nextCallIndex: loaded.nextCallIndex };
    }

    // Apply authoritative source hash/content checks strictly AFTER exact zero-execution
    // replay handling and BEFORE any fresh role/provider invocation.
    await this.assertClosedPacketSourceHashes(implementationProjectId, request);
    if (profile.workflowType === 'dossier_readiness_prep') {
      const resolvedClaims = await this.resolveDossierClaimsAndAssertHashes(
        implementationProjectId,
        request,
      );
      if (resolvedClaims.length > 0) {
        runtimeBase.dossierResolvedClaims = resolvedClaims;
      }
    }

    if (preflightBlockerCodes.length > 0) {
      const preflight = await this.recordPreflightBlockedArtifact(runtimeBase, request, preflightBlockerCodes);
      artifacts.push(preflight.artifact);
      admissions.push(preflight.admission);
      const final = await this.recordFinalArtifact(runtimeBase, request, {
        roleArtifacts: [preflight],
        status: 'blocked',
        runtimeFailureCode: null,
        providerCallCount: 0,
        blockerCodes: preflightBlockerCodes,
        warningCodes: [],
      });
      artifacts.push(final.artifact);
      admissions.push(final.admission);
      return this.result(runtimeBase, 'blocked', 0, artifacts, admissions, final.artifact, final.admission);
    }

    const roleArtifacts: RecordedRuntimeArtifact[] = [];
    for (const reused of resume?.reused ?? []) {
      artifacts.push(reused.artifact);
      admissions.push(reused.admission);
      roleArtifacts.push(reused);
    }
    let nextCallIndex = resume?.nextCallIndex ?? 1;
    for (const [index, spec] of profile.roleSpecs.entries()) {
      if (index < roleArtifacts.length) {
        // Admitted prefix reused from the resumed run — no provider re-issue.
        continue;
      }
      const callIndex = nextCallIndex;
      nextCallIndex += 1;
      const roleInvocation = await this.invokeRoleWithBoundedRetry(
        runtimeBase,
        request,
        spec,
        callIndex,
        roleArtifacts,
      );
      const recorded = await this.recordRoleArtifact(runtimeBase, request, spec, callIndex, roleArtifacts, roleInvocation);
      artifacts.push(recorded.artifact);
      admissions.push(recorded.admission);
      roleArtifacts.push(recorded);

      if (recorded.admission.admission_status !== 'admitted' || recorded.artifact.runtime_status === 'failed_runtime') {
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
    }

    const blockerCodes = this.uniqueStrings(roleArtifacts.flatMap((item) => item.output?.blocker_codes ?? []));
    const warningCodes = this.uniqueStrings([
      ...roleArtifacts.flatMap((item) => item.output?.warning_codes ?? []),
      ...roleArtifacts.flatMap((item) => item.artifact.warning_codes),
    ]);
    const finalStatus = blockerCodes.length > 0 ? 'blocked' : 'passed';
    const final = await this.recordFinalArtifact(runtimeBase, request, {
      roleArtifacts,
      status: finalStatus,
      runtimeFailureCode: null,
      providerCallCount: this.totalProviderCalls(roleArtifacts.map((item) => item.artifact)),
      blockerCodes,
      warningCodes,
    });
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

  private async invokeRoleWithBoundedRetry(
    runtimeBase: RuntimeBase,
    request: RunPaperImplementationP1RuntimeReviewRequest,
    spec: RoleSpec,
    callIndex: number,
    priorArtifacts: RecordedRuntimeArtifact[],
  ): Promise<RoleInvocationOutcome> {
    let providerCallCount = 0;
    for (let retryAttemptIndex = 0; retryAttemptIndex <= MAX_TECHNICAL_RETRY_ATTEMPT_INDEX; retryAttemptIndex += 1) {
      const result = await this.invokeRole(
        runtimeBase,
        request,
        spec,
        callIndex,
        priorArtifacts,
        retryAttemptIndex,
      );
      providerCallCount += this.providerCallCount(result);
      const runtimeFailureCode = this.roleInvocationFailureCode(
        runtimeBase.profile.workflowType,
        request,
        spec,
        result,
        runtimeBase.dossierClosedAuthority,
      );
      const shouldRetry = request.execution_mode === 'provider_llm'
        && retryAttemptIndex < MAX_TECHNICAL_RETRY_ATTEMPT_INDEX
        && runtimeFailureCode !== null
        && RETRYABLE_RUNTIME_FAILURE_CODES.has(runtimeFailureCode);
      // S4 复审 FA-3: the telemetry call_index is the per-(role, attempt)
      // ordinal — NOT the artifact-level role call ordinal (`callIndex`) that
      // retries used to share, which double-counted one retry as repaid twice.
      await recordSlotProviderCallTelemetry(this.telemetryCollector, {
        implementationProjectId: runtimeBase.implementationProjectId,
        runId: runtimeBase.runId,
        slotId: runtimeBase.profile.slotId,
        roleSlotId: spec.slotId,
        retryAttemptIndex,
        executionMode: request.execution_mode,
        result,
        shouldRetry,
        runtimeFailureCode,
        shadowTier: runtimeBase.shadowTier,
      });
      if (!shouldRetry) {
        return {
          result,
          retryAttemptIndex,
          providerCallCount,
          runtimeFailureCode,
        };
      }
    }
    throw new AppError(500, 'INTERNAL_ERROR', 'P1 runtime retry loop exhausted unexpectedly.');
  }

  private async invokeRole(
    runtimeBase: RuntimeBase,
    request: RunPaperImplementationP1RuntimeReviewRequest,
    spec: RoleSpec,
    callIndex: number,
    priorArtifacts: RecordedRuntimeArtifact[],
    retryAttemptIndex: number,
  ): Promise<TopicSelectionAgentInvocationResult<PaperImplementationP1RuntimeReviewRoleOutput>> {
    const output = this.fixtureOutputForMode(request, spec.slotId);
    const messages = this.roleMessages(runtimeBase, request, spec, priorArtifacts);
    const baseInvocationAttemptId = `${runtimeBase.runId}.${this.safeId(spec.slotId)}.call-${callIndex}`;
    const invocationAttemptId = retryAttemptIndex === 0
      ? baseInvocationAttemptId
      : `${baseInvocationAttemptId}.retry-${retryAttemptIndex}`;
    const invocationResult = await this.agentOrchestrator.invokeStructuredOutput<PaperImplementationP1RuntimeReviewRoleOutput>({
      title_card_id: runtimeBase.titleCardId,
      feature_id: 'paper_implementation',
      node_id: spec.slotId,
      workflow_run_id: runtimeBase.runId,
      node_attempt_id: `${runtimeBase.runId}.${this.safeId(spec.slotId)}.attempt-0`,
      invocation_attempt_id: invocationAttemptId,
      execution_mode: request.execution_mode,
      executor_kind: 'multi_agent_debate',
      run_mode: this.topicRunMode(request.run_mode),
      profile_id: runtimeBase.modelProfileId,
      output_contract: PAPER_IMPLEMENTATION_P1_REVIEW_ROLE_OUTPUT_SCHEMA_ID,
      model_option_id: request.execution_mode === 'provider_llm' ? runtimeBase.modelOptionId : null,
      prompt: {
        promptTemplateId: runtimeBase.profile.promptTemplateId,
        version: runtimeBase.profile.promptTemplateVersion,
      },
      prompt_variant_key: spec.promptVariantId,
      // T-124 S3 复审 F5-1: provider_llm sends the wire schema (domain-gate
      // request and scenario outputs as JSON strings); mocked/codex fixtures
      // keep the canonical object schema. The recorded output_contract stays
      // canonical — the wire form never leaves this service.
      schema_name: request.execution_mode === 'provider_llm'
        ? 'paper_implementation_p1_runtime_review_role_wire'
        : 'paper_implementation_p1_runtime_review_role_output',
      schema: (request.execution_mode === 'provider_llm'
        ? paperImplementationP1RuntimeReviewRoleWireOutputSchema
        : paperImplementationP1RuntimeReviewRoleOutputSchema) as unknown as Record<string, unknown>,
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
      runtime_token_budget: this.runtimeTokenBudget(runtimeBase, request, spec, priorArtifacts, messages),
      debate_extension: this.debateExtension(runtimeBase, spec, callIndex, priorArtifacts),
      mocked_output: request.execution_mode === 'mocked_llm' && output
        ? {
          fixture_id: `${runtimeBase.runId}.${this.safeId(spec.slotId)}.fixture`,
          output,
          mock_profile: runtimeBase.profile.slotId,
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
    return request.execution_mode === 'provider_llm'
      ? this.canonicalizedWireInvocationResult(invocationResult)
      : invocationResult;
  }

  /**
   * T-124 S3 复审 F5-1 (narrowed by G4.6): canonicalize a provider wire output —
   * decode the scenario and N7 mapping JSON carriers back to canonical data so every recorded artifact,
   * admission expectation, and downstream semantic check keeps the canonical
   * shape. The former `domain_gate_request_json` carrier is retired — the
   * other adjudicator semantic content remains typed. A
   * carrier that is not present is mapped to the canonical absence (empty). A
   * carrier that fails to parse, or parses to the wrong JSON shape, fails
   * closed as a retryable technical failure (`RUNTIME_WIRE_JSON_DECODE_FAILED`).
   * Non-strict providers may omit both carriers. Canonical fixture scenarios
   * are retained; every result still receives null cleanup and shape validation.
   */
  private canonicalizedWireInvocationResult(
    result: TopicSelectionAgentInvocationResult<PaperImplementationP1RuntimeReviewRoleOutput>,
  ): TopicSelectionAgentInvocationResult<PaperImplementationP1RuntimeReviewRoleOutput> {
    const output = result.structured_output;
    if (!output || typeof output !== 'object') {
      return result;
    }
    const record = output as unknown as Record<string, unknown>;
    const claim = record.claim_proposal;
    const hasMappingCarrier = claim !== null && typeof claim === 'object' && 'n7_deferred_mapping_json' in claim;
    const { scenario_output_jsons: scenarioJsons, ...rest } = record;

    let scenarioOutputs: unknown = record.scenario_outputs ?? [];
    if (scenarioJsons !== undefined) {
      if (!Array.isArray(scenarioJsons)) {
        return this.wireCanonicalizationFailure(result);
      }
      const parsedScenarios: Record<string, unknown>[] = [];
      for (const entry of scenarioJsons) {
        const parsed = this.parseWireObject(entry);
        if (parsed === null) {
          return this.wireCanonicalizationFailure(result);
        }
        parsedScenarios.push(parsed);
      }
      scenarioOutputs = parsedScenarios;
    }

    let canonicalClaim = claim;
    if (claim !== null && typeof claim === 'object' && !Array.isArray(claim)) {
      const proposal: Record<string, unknown> = { ...claim };
      if (hasMappingCarrier) {
        if ('n7_deferred_mapping' in proposal) return this.wireCanonicalizationFailure(result);
        const mappingJson = proposal.n7_deferred_mapping_json;
        const mapping = mappingJson === null ? null : this.parseWireObject(mappingJson);
        if (mappingJson !== null && mapping === null) return this.wireCanonicalizationFailure(result);
        delete proposal.n7_deferred_mapping_json;
        if (mapping !== null) proposal.n7_deferred_mapping = mapping;
      }
      // Strict transport requires every declared field; null preserves optional
      // semantic absence rather than inventing expansion or confirmation intent.
      for (const field of ['scope_change', 'evidence_use', 'scope_extension_evidence_refs']) {
        if (proposal[field] === null) delete proposal[field];
      }
      canonicalClaim = proposal;
    }
    const canonical = {
      ...rest,
      ...(claim === undefined ? {} : { claim_proposal: canonicalClaim }),
      scenario_outputs: scenarioOutputs,
    };
    if (!this.canonicalRoleOutputValidator(canonical)) return this.wireCanonicalizationFailure(result);
    return { ...result, structured_output: canonical };
  }

  /** Parse a wire JSON string into a plain object, or null if it is not a
   * string, not valid JSON, or not a JSON object. */
  private parseWireObject(value: unknown): Record<string, unknown> | null {
    if (typeof value !== 'string') {
      return null;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(value);
    } catch {
      return null;
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }
    return parsed as Record<string, unknown>;
  }

  private wireCanonicalizationFailure(
    result: TopicSelectionAgentInvocationResult<PaperImplementationP1RuntimeReviewRoleOutput>,
  ): TopicSelectionAgentInvocationResult<PaperImplementationP1RuntimeReviewRoleOutput> {
    return {
      ...result,
      structured_output: null,
      error_code: RUNTIME_WIRE_JSON_DECODE_FAILED,
      blocker_codes: this.uniqueStrings([...result.blocker_codes, RUNTIME_WIRE_JSON_DECODE_FAILED]),
    };
  }

  private async recordPreflightBlockedArtifact(
    runtimeBase: RuntimeBase,
    request: RunPaperImplementationP1RuntimeReviewRequest,
    blockerCodes: string[],
  ): Promise<RecordedRuntimeArtifact> {
    const output: PaperImplementationP1RuntimeReviewRoleOutput = {
      role_slot_id: runtimeBase.profile.roleSpecs[0]!.slotId,
      role_status: 'blocked',
      summary: 'Deterministic P1 runtime preflight found blockers before semantic role execution.',
      cited_source_refs: [...request.source_refs],
      blocker_codes: blockerCodes,
      warning_codes: [],
      claim_proposal: null,
      dossier_proposal: null,
      scenario_outputs: [],
    };
    const artifactPayload = this.roleArtifactPayload(runtimeBase, request, output, []);
    const artifact = this.buildRuntimeArtifact(runtimeBase, request, {
      artifactScope: 'role',
      roleSlotId: output.role_slot_id,
      callIndex: 1,
      executorKind: 'deterministic_preflight',
      artifactContractId: `${runtimeBase.profile.artifactContractId}Role`,
      artifactContractVersion: 'v1',
      outputSchemaId: PAPER_IMPLEMENTATION_P1_REVIEW_ROLE_OUTPUT_SCHEMA_ID,
      artifactPayloadRefType: runtimeBase.profile.roleArtifactRefType,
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
    const stored = await this.runtimeAdmission.recordRuntimeArtifact(artifact);
    const admission = await this.admit(stored, 'role');
    return { artifact: stored, admission, output };
  }

  private async recordRoleArtifact(
    runtimeBase: RuntimeBase,
    request: RunPaperImplementationP1RuntimeReviewRequest,
    spec: RoleSpec,
    callIndex: number,
    priorArtifacts: RecordedRuntimeArtifact[],
    roleInvocation: RoleInvocationOutcome,
  ): Promise<RecordedRuntimeArtifact> {
    const roleResult = roleInvocation.result;
    const output = roleResult.structured_output;
    // S2-C C1: the role-level failure code is classified once in the bounded
    // retry loop (echo mismatch / blocked-without-codes included); an exhausted
    // retry lands here as a terminal failed_runtime artifact — never an HTTP
    // exception that would orphan the already-admitted prior roles.
    const runtimeFailureCode = roleInvocation.runtimeFailureCode;
    const runtimeStatus = runtimeFailureCode
      ? 'failed_runtime'
      : output?.role_status === 'blocked' ? 'blocked' : 'passed';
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
    const artifactPayload = this.roleArtifactPayload(runtimeBase, request, artifactOutput, priorArtifacts);
    const artifact = this.buildRuntimeArtifact(runtimeBase, request, {
      artifactScope: 'role',
      roleSlotId: spec.slotId,
      callIndex,
      executorKind: spec.executorKind,
      artifactContractId: `${runtimeBase.profile.artifactContractId}Role`,
      artifactContractVersion: 'v1',
      outputSchemaId: PAPER_IMPLEMENTATION_P1_REVIEW_ROLE_OUTPUT_SCHEMA_ID,
      artifactPayloadRefType: runtimeBase.profile.roleArtifactRefType,
      artifactPayloadSeed: spec.slotId,
      promptPacketHash: roleResult.provenance.prompt_packet_hash,
      promptVariantId: spec.promptVariantId,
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
      priorRoleArtifacts: priorArtifacts,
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
    const stored = await this.runtimeAdmission.recordRuntimeArtifact(artifact);
    const admission = await this.admit(stored, 'role');
    return { artifact: stored, admission, output: runtimeFailureCode ? null : output ?? null };
  }

  private async recordFinalArtifact(
    runtimeBase: RuntimeBase,
    request: RunPaperImplementationP1RuntimeReviewRequest,
    input: {
      roleArtifacts: RecordedRuntimeArtifact[];
      status: 'passed' | 'blocked' | 'failed_runtime';
      runtimeFailureCode: string | null;
      providerCallCount: number;
      blockerCodes: string[];
      warningCodes: string[];
    },
  ): Promise<{ artifact: PaperImplementationRuntimeArtifactEnvelope; admission: PaperImplementationRuntimeAdmissionRecord }> {
    const finalPayload = this.finalPayload(runtimeBase, request, input);
    const lastRole = input.roleArtifacts[input.roleArtifacts.length - 1]?.artifact ?? null;
    const finalArtifact = this.buildRuntimeArtifact(runtimeBase, request, {
      artifactScope: 'final',
      roleSlotId: null,
      callIndex: null,
      executorKind: 'bounded_semantic_debate',
      artifactContractId: runtimeBase.profile.artifactContractId,
      artifactContractVersion: 'v1',
      outputSchemaId: PAPER_IMPLEMENTATION_P1_REVIEW_FINAL_OUTPUT_SCHEMA_ID,
      artifactPayloadRefType: runtimeBase.profile.finalArtifactRefType,
      artifactPayloadSeed: 'final',
      promptPacketHash: lastRole?.prompt_packet_hash ?? this.hash({ final: runtimeBase.runId }),
      promptVariantId: 'final',
      runtimeStatus: input.status,
      runtimeFailureCode: input.runtimeFailureCode,
      retryAttemptIndex: 0,
      providerCallCount: input.providerCallCount,
      blockerCodes: input.blockerCodes,
      warningCodes: input.warningCodes,
      output: finalPayload,
      artifactPayload: finalPayload as unknown as Record<string, unknown>,
      priorRoleArtifacts: input.roleArtifacts,
      finalArtifactHash: this.hash(finalPayload),
      finalArtifactRefType: runtimeBase.profile.finalArtifactRefType,
      modelOptionId: lastRole?.model_option_id ?? runtimeBase.modelOptionId,
      auditHash: this.hash({
        run_id: runtimeBase.runId,
        final_payload_hash: this.hash(finalPayload),
        role_artifact_hashes: input.roleArtifacts.map((item) => item.artifact.artifact_payload_hash),
      }),
    });
    const stored = await this.runtimeAdmission.recordRuntimeArtifact(finalArtifact);
    const admission = await this.admit(stored, 'final');
    return { artifact: stored, admission };
  }

  private buildRuntimeArtifact(
    runtimeBase: RuntimeBase,
    request: RunPaperImplementationP1RuntimeReviewRequest,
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
      workflow_type: runtimeBase.profile.workflowType,
      slot_id: runtimeBase.profile.slotId,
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
      runtime_artifact_id: this.idFactory(`pi_runtime_${input.artifactScope}`),
      runtime_identity_hash: runtimeIdentityHash,
      implementation_project_id: runtimeBase.implementationProjectId,
      workflow_type: runtimeBase.profile.workflowType,
      slot_id: runtimeBase.profile.slotId,
      artifact_scope: input.artifactScope,
      artifact_contract_id: input.artifactContractId,
      artifact_contract_version: input.artifactContractVersion,
      target_ref: request.target_ref,
      target_version_id: request.target_version_id ?? null,
      input_snapshot_ref: request.input_snapshot_ref,
      input_snapshot_hash: request.input_snapshot_hash,
      source_hash_bundle_hash: runtimeBase.sourceHashBundleHash,
      created_by: this.createdBy(request.execution_mode),
      created_at: this.now(),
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
      prompt_template_id: runtimeBase.profile.promptTemplateId,
      prompt_template_version_id: runtimeBase.profile.promptTemplateVersion,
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
    request: RunPaperImplementationP1RuntimeReviewRequest,
    input: {
      roleArtifacts: RecordedRuntimeArtifact[];
      status: 'passed' | 'blocked' | 'failed_runtime';
      runtimeFailureCode: string | null;
      blockerCodes: string[];
      warningCodes: string[];
    },
  ): PaperImplementationP1RuntimeReviewArtifact {
    const roleArtifacts = input.roleArtifacts.map((item) => item.artifact);
    const roleOutputs = input.roleArtifacts.flatMap((item) => item.output ? [item.output] : []);
    const admittedRoleRefs = input.roleArtifacts
      .map((item) => item.admission.admitted_artifact_ref)
      .filter((item): item is TopicSelectionFunctionalRef => item !== null);
    const admittedRoleHashes = input.roleArtifacts
      .map((item) => item.admission.admitted_artifact_hash)
      .filter((item): item is string => item !== null);
    const finalRole = roleOutputs[roleOutputs.length - 1] ?? null;
    return {
      status: input.status,
      slot_id: runtimeBase.profile.slotId,
      workflow_type: runtimeBase.profile.workflowType,
      target_ref: request.target_ref,
      preflight_blockers: this.uniqueStrings(request.preflight_blocker_codes ?? []),
      role_summaries: Object.fromEntries(roleOutputs.map((item) => [item.role_slot_id, item.summary])),
      role_blocker_codes: Object.fromEntries(roleOutputs.map((item) => [item.role_slot_id, item.blocker_codes])),
      role_warning_codes: Object.fromEntries(roleOutputs.map((item) => [item.role_slot_id, item.warning_codes])),
      blockers: this.uniqueStrings(input.blockerCodes),
      warnings: this.uniqueStrings(input.warningCodes),
      runtime_failure_code: input.runtimeFailureCode,
      // T-124 G4.6: the recorded domain_gate_request is SERVICE-ASSEMBLED (pure,
      // replayable) from the request context + the final adjudicator's typed
      // semantic proposal — field semantics unchanged, source moved off the LLM.
      domain_gate_request: input.status === 'passed' && finalRole
        ? (this.assembleDomainGateRequest(
          runtimeBase.profile.workflowType,
          request,
          finalRole,
          runtimeBase.dossierClosedAuthority,
        ) as unknown as Record<string, unknown> | null)
        : null,
      scenario_outputs: roleOutputs.flatMap((item) => item.scenario_outputs ?? []),
      role_artifact_refs: roleArtifacts.map((item) => item.artifact_payload_ref),
      role_artifact_hashes: roleArtifacts.map((item) => item.artifact_payload_hash),
      admitted_role_artifact_refs: admittedRoleRefs,
      admitted_role_artifact_hashes: admittedRoleHashes,
      role_prompt_packet_refs: roleArtifacts.map((item) => item.prompt_packet_ref),
      role_prompt_packet_hashes: roleArtifacts.map((item) => item.prompt_packet_hash),
      role_token_budget_gate_result_refs: roleArtifacts.map((item) => item.token_budget_gate_result_ref),
      role_compression_report_refs: roleArtifacts
        .map((item) => item.compression_report_ref)
        .filter((item): item is TopicSelectionFunctionalRef => item !== null),
      runtime_identity: {
        run_id: runtimeBase.runId,
        slot_id: runtimeBase.profile.slotId,
        role_artifact_hashes: roleArtifacts.map((item) => item.artifact_payload_hash),
        source_hash_bundle_hash: runtimeBase.sourceHashBundleHash,
      },
      cache_identity: {
        context_cache_key_hashes: roleArtifacts.map((item) => item.context_cache_key_hash),
        prompt_packet_cache_key_hashes: roleArtifacts.map((item) => item.prompt_packet_cache_key_hash),
      },
      source_refs: [...request.source_refs],
      source_hash_bundle_hash: runtimeBase.sourceHashBundleHash,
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

  /**
   * D9 resume engine (T-124 S3 F1-0): shared with the trace-integrity debate
   * service. The descriptor is built per profile (claim-boundary vs dossier
   * readiness) because slot identity, prompt template, final ref type and role
   * chain all vary by profile. P1 carries no slot-specific identity facets.
   */
  private resumeEngine(profile: SlotProfile): PaperImplementationRuntimeResumeEngine<PaperImplementationP1RuntimeReviewRoleOutput> {
    return new PaperImplementationRuntimeResumeEngine(this.runtimeAdmission, {
      slotId: profile.slotId,
      finalArtifactRefType: profile.finalArtifactRefType,
      promptTemplateId: profile.promptTemplateId,
      promptTemplateVersion: profile.promptTemplateVersion,
      roleOutputSchemaId: PAPER_IMPLEMENTATION_P1_REVIEW_ROLE_OUTPUT_SCHEMA_ID,
      roleSlotIds: profile.roleSpecs.map((spec) => spec.slotId),
      extraIdentityChecks: () => [],
    });
  }

  private resumeIdentity(
    runtimeBase: RuntimeBase,
    request: RunPaperImplementationP1RuntimeReviewRequest,
  ): ResumeRequestIdentity {
    return {
      implementationProjectId: runtimeBase.implementationProjectId,
      runId: runtimeBase.runId,
      sourceHashBundleHash: runtimeBase.sourceHashBundleHash,
      inputSnapshotHash: request.input_snapshot_hash,
      targetRef: request.target_ref,
      modelProfileId: runtimeBase.modelProfileId,
      modelOptionId: runtimeBase.modelOptionId,
      executionMode: request.execution_mode,
      extraFacets: {},
    };
  }

  private async resolveDossierClosedCycleAuthority(
    implementationProjectId: string,
    request: RunPaperImplementationP1RuntimeReviewRequest,
  ): Promise<PaperImplementationDossierClosedCycleAuthority | undefined> {
    if (!this.closedPacketViewReader) {
      return undefined;
    }
    const packetEntries = request.source_refs
      .map((ref, index) => ({ ref, index }))
      .filter(({ ref }) => normalizedPaperImplementationRefType(ref.ref_type) === 'resultinterpretationpacket');
    if (packetEntries.length === 0) {
      return undefined;
    }
    const snapshotsByCycle = new Map<
      string,
      { validation_cycle_id: string; closure_id: string; closure_snapshot_hash: string }
    >();
    const negativeRefs: TopicSelectionFunctionalRef[] = [];
    const failedRunRefs: TopicSelectionFunctionalRef[] = [];
    const inconclusiveRunRefs: TopicSelectionFunctionalRef[] = [];
    const staleRefs: TopicSelectionFunctionalRef[] = [];

    for (const { ref: packetRef } of packetEntries) {
      const view = await this.closedPacketViewReader.findClosedInterpretationPacketView(
        implementationProjectId,
        packetRef.ref_id,
      );
      if (!view) {
        continue;
      }
      const actualNormalized = view.packet.packet_content_hash.trim().replace(/^sha256:/, '');
      const refVersionNormalized = packetRef.version_id
        ? packetRef.version_id.trim().replace(/^sha256:/, '')
        : null;
      if (refVersionNormalized !== null && refVersionNormalized !== actualNormalized) {
        throw new AppError(
          409,
          'GATE_CONSTRAINT_FAILED',
          'Dossier readiness audit ResultInterpretationPacket source ref hash does not match the closed packet authority.',
          {
            reason_code: 'CLOSED_INTERPRETATION_PACKET_HASH_MISMATCH',
            result_interpretation_packet_id: packetRef.ref_id,
            expected_packet_content_hash: packetRef.version_id ?? null,
            actual_packet_content_hash: view.packet.packet_content_hash,
          },
        );
      }
      const existingSnapshot = snapshotsByCycle.get(view.packet.validation_cycle_id);
      if (
        existingSnapshot
        && (existingSnapshot.closure_id !== view.closure.closure_id
          || existingSnapshot.closure_snapshot_hash !== view.closure.closure_snapshot_hash)
      ) {
        throw new AppError(
          409,
          'GATE_CONSTRAINT_FAILED',
          'Dossier readiness audit source packets disagree on closed ValidationCycle snapshot authority.',
          { validation_cycle_id: view.packet.validation_cycle_id },
        );
      }
      snapshotsByCycle.set(view.packet.validation_cycle_id, {
        validation_cycle_id: view.packet.validation_cycle_id,
        closure_id: view.closure.closure_id,
        closure_snapshot_hash: view.closure.closure_snapshot_hash,
      });
      failedRunRefs.push(...view.packet.source.failed_run_refs);
      inconclusiveRunRefs.push(...view.packet.source.inconclusive_run_refs);
      staleRefs.push(...view.packet.source.stale_or_invalidated_evidence_refs);
      if (view.closure.scientific_disposition === 'negative' && view.closure.scientific_authority) {
        negativeRefs.push({
          ref_type: 'scientific_comparison_fact',
          ref_id: view.closure.scientific_authority.primary_comparison_fact_id,
          title_card_id: this.titleCardId(request),
          version_id: view.closure.scientific_authority.primary_comparison_fact_hash,
        });
      }
    }

    if (snapshotsByCycle.size === 0) {
      return undefined;
    }
    return {
      closed_validation_cycle_snapshot_refs: [...snapshotsByCycle.values()],
      negative_comparison_fact_refs: negativeRefs,
      packet_failed_run_refs: failedRunRefs,
      packet_inconclusive_run_refs: inconclusiveRunRefs,
      packet_stale_or_invalidated_evidence_refs: staleRefs,
    };
  }

  private async assertClosedPacketSourceHashes(
    implementationProjectId: string,
    request: RunPaperImplementationP1RuntimeReviewRequest,
  ): Promise<void> {
    if (!this.closedPacketViewReader) {
      return;
    }
    for (let index = 0; index < request.source_refs.length; index += 1) {
      const ref = request.source_refs[index]!;
      if (normalizedPaperImplementationRefType(ref.ref_type) !== 'resultinterpretationpacket') {
        continue;
      }
      const view = await this.closedPacketViewReader.findClosedInterpretationPacketView(
        implementationProjectId,
        ref.ref_id,
      );
      if (!view) {
        continue;
      }
      const actualNormalized = view.packet.packet_content_hash.trim().replace(/^sha256:/, '');
      const refVersionNormalized = ref.version_id
        ? ref.version_id.trim().replace(/^sha256:/, '')
        : null;
      const sourceHashNormalized = request.source_hashes[index]
        ? request.source_hashes[index]!.trim().replace(/^sha256:/, '')
        : null;
      if (
        (refVersionNormalized !== null && refVersionNormalized !== actualNormalized)
        || (sourceHashNormalized !== null && sourceHashNormalized !== actualNormalized)
      ) {
        throw new AppError(
          409,
          'GATE_CONSTRAINT_FAILED',
          'P1 runtime review ResultInterpretationPacket source ref/hash does not match the closed packet authority.',
          {
            reason_code: 'CLOSED_INTERPRETATION_PACKET_HASH_MISMATCH',
            result_interpretation_packet_id: ref.ref_id,
            expected_packet_content_hash: ref.version_id ?? request.source_hashes[index] ?? null,
            observed_source_hash: request.source_hashes[index] ?? null,
            actual_packet_content_hash: view.packet.packet_content_hash,
          },
        );
      }
    }
  }

  private async resolveDossierClaimsAndAssertHashes(
    implementationProjectId: string,
    request: RunPaperImplementationP1RuntimeReviewRequest,
  ): Promise<ClaimCandidate[]> {
    if (!this.claimCandidateReader) {
      return [];
    }
    const resolvedClaims: ClaimCandidate[] = [];
    const seenClaimIds = new Set<string>();
    for (let index = 0; index < request.source_refs.length; index += 1) {
      const ref = request.source_refs[index]!;
      if (normalizedPaperImplementationRefType(ref.ref_type) !== 'claimcandidate') {
        continue;
      }
      const claim = await this.claimCandidateReader.findClaimCandidateById(
        implementationProjectId,
        ref.ref_id,
      );
      if (!claim) {
        if (request.run_mode === 'product') {
          throw new AppError(
            409,
            'GATE_CONSTRAINT_FAILED',
            `Dossier readiness audit ClaimCandidate ${ref.ref_id} does not exist in project ${implementationProjectId}.`,
            {
              reason_code: 'CLAIM_CANDIDATE_NOT_FOUND',
              claim_candidate_id: ref.ref_id,
            },
          );
        }
        continue;
      }
      const expectedClaimHash = hashPersistedClaimCandidateForP1Binding(claim);
      const refVersionNormalized = ref.version_id
        ? ref.version_id.trim().replace(/^sha256:/, '')
        : null;
      const sourceHashNormalized = request.source_hashes[index]
        ? request.source_hashes[index]!.trim().replace(/^sha256:/, '')
        : null;
      if (
        sourceHashNormalized !== expectedClaimHash
        || (refVersionNormalized !== null && refVersionNormalized !== expectedClaimHash)
      ) {
        throw new AppError(
          409,
          'GATE_CONSTRAINT_FAILED',
          'Dossier readiness audit ClaimCandidate source hash does not match the persisted claim content.',
          {
            reason_code: 'CLAIM_CANDIDATE_CONTENT_HASH_MISMATCH',
            claim_candidate_id: ref.ref_id,
            expected_claim_content_hash: expectedClaimHash,
            observed_source_hash: request.source_hashes[index] ?? null,
          },
        );
      }
      if (!seenClaimIds.has(claim.claim_candidate_id)) {
        seenClaimIds.add(claim.claim_candidate_id);
        resolvedClaims.push(claim);
      }
    }
    return resolvedClaims;
  }

  private runtimeBase(
    implementationProjectId: string,
    request: RunPaperImplementationP1RuntimeReviewRequest,
    runId: string,
    profile: SlotProfile,
    dossierClosedAuthority?: PaperImplementationDossierClosedCycleAuthority,
  ): RuntimeBase {
    const contextPolicyProfile = this.contextPolicyProfile(profile);
    const contextPolicyProfileHash = this.hash(contextPolicyProfile);
    const sourceHashBundleHash = this.hash({
      source_refs: request.source_refs,
      source_hashes: request.source_hashes,
      // T-124 G4.5 Fix 1: injected bodies join the runtime identity so a body
      // change re-keys the bundle (auditable, cache-correct, resume-consistent).
      source_context_packets: request.source_context_packets ?? [],
      ...(dossierClosedAuthority?.closed_validation_cycle_snapshot_refs.length
        ? {
          closed_validation_cycle_snapshot_refs:
            dossierClosedAuthority.closed_validation_cycle_snapshot_refs,
        }
        : {}),
      target_ref: request.target_ref,
      input_snapshot_hash: request.input_snapshot_hash,
    });
    return {
      implementationProjectId,
      runId,
      titleCardId: this.titleCardId(request),
      profile,
      sourceHashBundleHash,
      modelProfileId: request.model_profile_id?.trim() || profile.profileId,
      modelOptionId: request.execution_mode === 'provider_llm'
        ? request.model_option_id?.trim() || null
        : null,
      contextPolicyProfile,
      contextPolicyProfileHash,
      cachePolicyProfileHash: this.hash(contextPolicyProfile.cache_policy),
      promptRedactionPolicyHash: this.hash({
        policy_id: profile.promptPolicyId,
        store_rendered_prompt: false,
      }),
      compressionPolicyProfileHash: this.hash(contextPolicyProfile.compression_policy),
      shadowTier: assessPaperImplementationDebateComplexityShadow({
        reviewed_statement_count: 0,
        retrieval_packet_ref_count: request.source_refs.length,
        prior_blocker_density: 0,
        target_kind: profile.workflowType === 'claim_boundary_review'
          ? 'claim_boundary'
          : 'dossier_readiness',
      }).recommended_tier,
      ...(dossierClosedAuthority ? { dossierClosedAuthority } : {}),
    };
  }

  private roleMessages(
    runtimeBase: RuntimeBase,
    request: RunPaperImplementationP1RuntimeReviewRequest,
    spec: RoleSpec,
    priorArtifacts: RecordedRuntimeArtifact[],
  ): Array<{ role: 'system' | 'user'; content: string }> {
    const system = paperImplementationPrompt(
      runtimeBase.profile.promptTemplateId,
      runtimeBase.profile.promptTemplateVersion,
    ).system;
    const resolvedClaimIds = new Set(
      (runtimeBase.dossierResolvedClaims ?? []).map((claim) => claim.claim_candidate_id),
    );
    const nonClaimPackets = (request.source_context_packets ?? []).filter((packet) => !(
      normalizedPaperImplementationRefType(packet.source_ref.ref_type) === 'claimcandidate'
      && resolvedClaimIds.has(packet.source_ref.ref_id)
    ));
    const authoritativeClaimPackets = (runtimeBase.dossierResolvedClaims ?? []).map((claim) => {
      const declaredRef = request.source_refs.find(
        (ref) =>
          normalizedPaperImplementationRefType(ref.ref_type) === 'claimcandidate'
          && ref.ref_id === claim.claim_candidate_id,
      );
      return {
        source_ref: declaredRef ?? {
          ref_type: 'claim_candidate',
          ref_id: claim.claim_candidate_id,
          title_card_id: runtimeBase.titleCardId,
          version_id: null,
        },
        source_hash: hashPersistedClaimCandidateForP1Binding(claim),
        evidence_kind: 'claim_candidate',
        content_summary: `[${claim.claim_strength}/${claim.claim_type}] ${claim.claim_statement}`,
        key_facts: [
          `claim_status=${claim.claim_status}`,
          `boundary_gate_status=${claim.boundary_gate_status}`,
          `population_scope=${claim.scope.population_scope}`,
          `method_scope=${claim.scope.method_scope}`,
          `dataset_scope=${claim.scope.dataset_scope}`,
          `metric_scope=${claim.scope.metric_scope}`,
          ...(claim.boundary.evidence_use ? [`evidence_use=${claim.boundary.evidence_use}`] : []),
          ...(claim.boundary.scope_change ? [`scope_change=${claim.boundary.scope_change}`] : []),
          `boundary_rationale=${claim.boundary.rationale}`,
          ...claim.boundary.forbidden_overclaims.map((item) => `forbidden_overclaim=${item}`),
        ],
      };
    });
    const effectiveSourceContextPackets = [
      ...nonClaimPackets,
      ...authoritativeClaimPackets,
    ];
    return [
      {
        role: 'system',
        content: system + (request.execution_mode === 'provider_llm'
          ? ' For provider transport, encode each scenario output as a JSON-object string inside scenario_output_jsons; leave the array empty when there is nothing to report. In claim_proposal, use n7_deferred_mapping_json instead of n7_deferred_mapping: encode the complete supplied mapping as one JSON-object string, or null when no mapping is proposed. Use null for absent scope_change, evidence_use and scope_extension_evidence_refs; null does not assert scope expansion or confirmation intent. Other semantic fields retain their typed shape. The decoded mapping still undergoes native evidence and Human checks.'
          : ''),
      },
      {
        role: 'user',
        content: stableStringify({
          slot_id: runtimeBase.profile.slotId,
          role_slot_id: spec.slotId,
          target_ref: request.target_ref,
          input_snapshot_ref: request.input_snapshot_ref,
          input_snapshot_hash: request.input_snapshot_hash,
          source_refs: request.source_refs,
          source_hashes: request.source_hashes,
          // T-124 G4.5 Fix 1 + T-159 Phase 2: persisted claim_candidate packets are built
          // server-side from resolved rows so the reviewer always sees the authoritative text/scope/strength.
          source_context_packets: effectiveSourceContextPackets,
          ...(runtimeBase.dossierResolvedClaims?.length
            ? { authoritative_claim_candidates: runtimeBase.dossierResolvedClaims }
            : {}),
          source_hash_bundle_hash: runtimeBase.sourceHashBundleHash,
          prior_role_artifact_refs: priorArtifacts.map((item) => item.admission.admitted_artifact_ref),
          prior_role_artifact_hashes: priorArtifacts.map((item) => item.admission.admitted_artifact_hash),
          prior_role_outputs: priorArtifacts.flatMap((item) => item.output ? [item.output] : []),
        }),
      },
    ];
  }

  // S2-A boundary note: the P1 review slots deliberately do NOT wire the caller-side
  // compression attempt (PC-S1..S3) — like trace-integrity they are debate-shaped and
  // their compression recovery follows the STEP-7 facts-builder work (T-124 S3+,
  // D-T128-02). Over-budget source bundles still fail-close
  // (L5 `p1_over_budget_zero_provider_calls`). The N3 token double-count fix below
  // applies here regardless.
  private runtimeTokenBudget(
    runtimeBase: RuntimeBase,
    _request: RunPaperImplementationP1RuntimeReviewRequest,
    spec: RoleSpec,
    priorArtifacts: RecordedRuntimeArtifact[],
    messages: Array<{ role: 'system' | 'user'; content: string }>,
  ): TopicSelectionAgentRuntimeTokenBudgetInput {
    return {
      context_policy_profile: runtimeBase.contextPolicyProfile,
      context_policy_profile_hash: runtimeBase.contextPolicyProfileHash,
      // N3 double-count fix: the request refs and prior role outputs are already
      // embedded verbatim in `messages`; context_payloads must not re-carry them —
      // the estimate below is the single source of truth.
      context_payloads: [],
      extra_payloads: [{
        slot_id: runtimeBase.profile.slotId,
        role_slot_id: spec.slotId,
        prior_role_artifact_hashes: priorArtifacts.map((item) => item.artifact.artifact_payload_hash),
      }],
      estimated_input_tokens_override: this.estimatedInputTokens({ messages }),
      schema_overhead_tokens_override: 800,
    };
  }

  private debateExtension(
    runtimeBase: RuntimeBase,
    spec: RoleSpec,
    callIndex: number,
    priorArtifacts: RecordedRuntimeArtifact[],
  ): TopicSelectionAgentDebateExtension {
    return {
      debate_loop_id: runtimeBase.runId,
      debate_policy_id: `${runtimeBase.profile.slotId}.v1`,
      round_index: callIndex,
      role: spec.debateRole,
      stage: spec.promptVariantId,
      agent_instance_id: spec.slotId,
      parent_invocation_attempt_ids: priorArtifacts.map((item) => (
        `${runtimeBase.runId}.${this.safeId(item.artifact.role_slot_id ?? 'role')}.call-${item.artifact.call_index ?? 0}`
      )),
    };
  }

  private contextPolicyProfile(profile: SlotProfile): TopicSelectionContextPolicyProfile {
    return {
      schema_version: TOPIC_SELECTION_CONTEXT_POLICY_PROFILE_SCHEMA_VERSION,
      context_policy_profile_id: profile.contextPolicyId,
      context_policy_profile_version: 'v1',
      invocation_slot_id: profile.slotId,
      functional_template: 'support_only_semantic',
      execution_modifiers: [
        'provider_required_live',
        'codex_exact_reuse_allowed',
        'mock_replay_allowed',
        'compression_allowed_with_quality_gate',
      ],
      context_family: profile.workflowType === 'claim_boundary_review'
        ? 'paper_implementation_claim_boundary_review'
        : 'paper_implementation_dossier_readiness_prep',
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
        compression_strategy_id: `${profile.slotId}.context-compression`,
        compression_strategy_version: 'v1',
        preserved_fact_kinds: [
          'target_ref',
          'source_hash',
          'failed_run_accounting',
          'forbidden_overclaim',
          'claim_trace_ref',
          'dossier_readiness_blocker',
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
          'prior_role_artifact_hashes',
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
      redaction_policy: `${profile.slotId}.redaction.v1`,
    };
  }

  private roleArtifactPayload(
    runtimeBase: RuntimeBase,
    request: RunPaperImplementationP1RuntimeReviewRequest,
    output: unknown,
    priorArtifacts: RecordedRuntimeArtifact[],
  ): Record<string, unknown> {
    return {
      artifact_kind: `${runtimeBase.profile.slotId}.role_artifact_payload`,
      target_ref: request.target_ref,
      source_refs: request.source_refs,
      source_hash_bundle_hash: runtimeBase.sourceHashBundleHash,
      role_output: output,
      prior_role_outputs: priorArtifacts.flatMap((item) => item.output ? [item.output] : []),
      prior_role_artifact_refs: priorArtifacts.map((item) => item.admission.admitted_artifact_ref),
      prior_role_artifact_hashes: priorArtifacts.map((item) => item.admission.admitted_artifact_hash),
    };
  }

  private fixtureOutputForMode(
    request: RunPaperImplementationP1RuntimeReviewRequest,
    slotId: PaperImplementationP1RuntimeReviewRoleSlotId,
  ): PaperImplementationP1RuntimeReviewRoleOutput | null {
    if (request.execution_mode === 'mocked_llm') {
      return request.mocked_role_outputs?.[slotId] ?? null;
    }
    if (request.execution_mode === 'codex_assisted') {
      return request.codex_role_outputs?.[slotId] ?? null;
    }
    return null;
  }

  private assertRequest(profile: SlotProfile, request: RunPaperImplementationP1RuntimeReviewRequest): void {
    if (request.source_refs.length !== request.source_hashes.length) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'source_refs and source_hashes must have the same length.');
    }
    assertBackHalfSourceContextPacketFence(request.source_refs, request.source_hashes, request.source_context_packets);
    // T-124 G4.6: the Domain Gate structural context is part of the request
    // face — statically decidable, so an incomplete context fails 400 BEFORE
    // any provider call instead of wasting a debate that can never materialize.
    const contextExtraction = profile.workflowType === 'claim_boundary_review'
      ? extractClaimBoundaryDomainGateContext(request.source_refs)
      : extractDossierReadinessDomainGateContext(request.target_ref, request.source_refs);
    if (!contextExtraction.ok) {
      throw new AppError(
        400,
        'INVALID_PAYLOAD',
        `${profile.workflowType} Domain Gate structural context is incomplete: ${contextExtraction.issues.join(' ')}`,
      );
    }
    assertResumeRunIdConsistency(
      request.run_id?.trim() || null,
      request.resume_from_run_id?.trim() || null,
    );
    if (request.run_mode === 'product' && request.execution_mode !== 'provider_llm') {
      throw new AppError(400, 'INVALID_PAYLOAD', 'product run_mode requires execution_mode=provider_llm.');
    }
    const requestedProfileId = request.model_profile_id?.trim() || null;
    if (requestedProfileId && requestedProfileId !== profile.profileId) {
      throw new AppError(
        400,
        'INVALID_PAYLOAD',
        `model_profile_id must match runtime slot profile ${profile.profileId}.`,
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
      && !requestedModelOptionId.startsWith(`${profile.profileId}.`)
    ) {
      throw new AppError(
        400,
        'INVALID_PAYLOAD',
        `model_option_id must belong to runtime slot profile ${profile.profileId}.`,
      );
    }
    if (request.execution_mode === 'mocked_llm') {
      this.assertAllRoleOutputsPresent(profile, request.mocked_role_outputs, 'mocked_role_outputs');
    }
    if (request.execution_mode === 'codex_assisted') {
      this.assertAllRoleOutputsPresent(profile, request.codex_role_outputs, 'codex_role_outputs');
    }
  }

  private hasRoleOutputs(
    outputs: Partial<Record<PaperImplementationP1RuntimeReviewRoleSlotId, PaperImplementationP1RuntimeReviewRoleOutput>> | undefined,
  ): boolean {
    return Boolean(outputs && Object.keys(outputs).length > 0);
  }

  private assertAllRoleOutputsPresent(
    profile: SlotProfile,
    outputs: Partial<Record<PaperImplementationP1RuntimeReviewRoleSlotId, PaperImplementationP1RuntimeReviewRoleOutput>> | undefined,
    fieldName: string,
  ): void {
    for (const spec of profile.roleSpecs) {
      if (!outputs?.[spec.slotId]) {
        throw new AppError(400, 'INVALID_PAYLOAD', `${fieldName}.${spec.slotId} is required.`);
      }
    }
  }

  private result(
    runtimeBase: RuntimeBase,
    status: 'passed' | 'blocked' | 'failed_runtime',
    providerCallCount: number,
    artifacts: PaperImplementationRuntimeArtifactEnvelope[],
    admissions: PaperImplementationRuntimeAdmissionRecord[],
    finalArtifact: PaperImplementationRuntimeArtifactEnvelope | null,
    finalAdmission: PaperImplementationRuntimeAdmissionRecord | null,
  ): PaperImplementationP1RuntimeReviewResult {
    return {
      run_id: runtimeBase.runId,
      slot_id: runtimeBase.profile.slotId,
      workflow_type: runtimeBase.profile.workflowType,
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
        workflowType: runtimeBase.profile.workflowType,
        slotId: runtimeBase.profile.slotId,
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
    result: TopicSelectionAgentInvocationResult<PaperImplementationP1RuntimeReviewRoleOutput>,
  ): string | null {
    return result.status === 'succeeded' && result.structured_output
      ? null
      : result.error_code ?? 'AGENT_EXECUTION_FAILED';
  }

  /**
   * S2-C C1 (review N3): besides orchestrator-reported failures, two
   * structurally legal role outputs are classified as retryable technical
   * failures (SCHEMA_VALIDATION_FAILED semantics — one same-profile retry,
   * then terminal failed_runtime) instead of an HTTP 400 or a hard admission
   * rejection that kills the whole chain:
   * - a wrong `role_slot_id` echo (the schema enum admits every role value),
   * - `role_status='blocked'` with an empty `blocker_codes` list.
   */
  private roleInvocationFailureCode(
    workflowType: 'claim_boundary_review' | 'dossier_readiness_prep',
    request: RunPaperImplementationP1RuntimeReviewRequest,
    spec: RoleSpec,
    result: TopicSelectionAgentInvocationResult<PaperImplementationP1RuntimeReviewRoleOutput>,
    dossierClosedAuthority?: PaperImplementationDossierClosedCycleAuthority,
  ): string | null {
    const runtimeFailureCode = this.runtimeFailureCode(result);
    if (runtimeFailureCode) {
      return runtimeFailureCode;
    }
    const output = result.structured_output;
    if (output && output.role_slot_id !== spec.slotId) {
      return PAPER_IMPLEMENTATION_ROLE_SLOT_ECHO_MISMATCH_FAILURE_CODE;
    }
    if (
      output
      && output.role_status === 'blocked'
      && output.blocker_codes.filter((code) => code.trim().length > 0).length === 0
    ) {
      return PAPER_IMPLEMENTATION_ROLE_BLOCKED_CODES_MISSING_FAILURE_CODE;
    }
    // T-124 G4.6: a passed final adjudicator MUST carry its typed semantic
    // proposal block — without it the service cannot assemble the Create*Request
    // (retryable semantic failure; the service never substitutes content).
    if (output && spec.debateRole === 'arbiter' && output.role_status === 'passed') {
      const proposalPresent = workflowType === 'claim_boundary_review'
        ? Boolean(output.claim_proposal)
        : Boolean(output.dossier_proposal);
      if (!proposalPresent) {
        return P1_DOMAIN_GATE_REQUEST_MISSING;
      }
      // T-124 G5 FIX-A: statically-decidable semantic constraints mirrored to the
      // slot pre-check (items 1/2/3/4) — retryable failures that never waste a
      // Domain Gate materialize spend.
      const semanticFailure = workflowType === 'claim_boundary_review'
        ? this.claimProposalSemanticFailureCode(request, output.claim_proposal!)
        : this.dossierProposalSemanticFailureCode(
          request,
          output.dossier_proposal!,
          dossierClosedAuthority,
        );
      if (semanticFailure) {
        return semanticFailure;
      }
      // T-124 G4.5 Fix 2 (retained): pre-check the SERVICE-ASSEMBLED request
      // against the slot's target Create*Request schema (shape only). A
      // malformed assembly (e.g. empty semantic strings) fails early
      // (retryable) here instead of 400'ing at Domain Gate materialize.
      const assembled = this.assembleDomainGateRequest(
        workflowType,
        request,
        output,
        dossierClosedAuthority,
      );
      if (!assembled || !this.domainGateRequestValidators[workflowType](assembled)) {
        return P1_DOMAIN_GATE_REQUEST_MALFORMED;
      }
    }
    return null;
  }

  /**
   * T-124 G5 FIX-A claim-workflow slot pre-checks (all retryable):
   * - item 3: support_refs / challenge_refs must be a subset of the declared
   *   source refs (a model-invented ref outside the request face fails closed);
   * - item 4: the support selection must carry at least one admissible
   *   evidence-class ref (the retired REU-floor fallback — the service never
   *   endorses evidence for the model; the adjudicator must cite REU refs);
   * - item 2: a strong claim with no human-confirmation ref in the context can
   *   never materialize (the model may retry at moderate).
   */
  private claimProposalSemanticFailureCode(
    request: RunPaperImplementationP1RuntimeReviewRequest,
    proposal: NonNullable<PaperImplementationP1RuntimeReviewRoleOutput['claim_proposal']>,
  ): string | null {
    if (proposal.evidence_use === 'independent_confirmation') return 'N7_CONFIRMATION_ADOPTION_UNVERIFIED';
    if (
      !refsWithinDeclaredSet(proposal.support_refs, request.source_refs)
      || !refsWithinDeclaredSet(proposal.challenge_refs, request.source_refs)
      || !refsWithinDeclaredSet(proposal.scope_extension_evidence_refs ?? [], request.source_refs)
      || !refsWithinDeclaredSet(proposal.n7_deferred_mapping?.entries.flatMap((entry) => entry.disposition === 'deferred_spec'
        ? entry.bindings.flatMap((binding) => binding.required_evidence_refs ?? []) : []) ?? [], request.source_refs)
    ) {
      return P1_CLAIM_PROPOSAL_REFS_UNFENCED;
    }
    const evidenceClassSupport = proposal.support_refs.filter((ref) =>
      CLAIM_SUPPORT_EVIDENCE_REF_TYPES.has(normalizedPaperImplementationRefType(ref.ref_type)));
    if (evidenceClassSupport.length === 0) {
      return P1_DOMAIN_GATE_REQUEST_MISSING;
    }
    const extraction = extractClaimBoundaryDomainGateContext(request.source_refs);
    if (
      extraction.ok
      && (proposal.claim_strength === 'strong' || proposal.scope_change === 'expanded'
        || proposal.n7_deferred_mapping !== undefined || (proposal.scope_extension_evidence_refs?.length ?? 0) > 0)
      && extraction.context.human_confirmation_ref === null
    ) {
      return P1_CLAIM_STRENGTH_CONFIRMATION_MISSING;
    }
    return null;
  }

  /**
   * T-124 G5 FIX-A dossier-workflow slot pre-checks (all retryable):
   * - item 1: a parked status with no reopen_condition, or an abandoned status
   *   with no abandon_reason, is an inexpressible disposition;
   * - item 2: a ready_for_writing status with no readiness gate result in the
   *   context can never materialize.
   */
  private dossierProposalSemanticFailureCode(
    request: RunPaperImplementationP1RuntimeReviewRequest,
    proposal: NonNullable<PaperImplementationP1RuntimeReviewRoleOutput['dossier_proposal']>,
    dossierClosedAuthority?: PaperImplementationDossierClosedCycleAuthority,
  ): string | null {
    if (
      proposal.dossier_status === 'parked_with_reopen_condition'
      && !(proposal.reopen_condition ?? '').trim()
    ) {
      return P1_DOSSIER_DISPOSITION_INCOMPLETE;
    }
    if (
      proposal.dossier_status === 'abandoned_with_trace'
      && !(proposal.abandon_reason ?? '').trim()
    ) {
      return P1_DOSSIER_DISPOSITION_INCOMPLETE;
    }
    const extraction = extractDossierReadinessDomainGateContext(
      request.target_ref,
      request.source_refs,
      request.source_context_packets,
      dossierClosedAuthority,
    );
    if (
      extraction.ok
      && proposal.dossier_status === 'ready_for_writing'
      && extraction.context.readiness_gate_result_id === null
    ) {
      return P1_DOSSIER_READINESS_GATE_MISSING;
    }
    return null;
  }

  /**
   * T-124 G4.6: pure deterministic assembly of the workflow's Create*Request.
   * Structural fields come from the request context (target ref + declared
   * source refs — asserted complete before any provider call); semantic fields
   * are mapped verbatim from the adjudicator's typed proposal block. Returns
   * null when the proposal block is absent (never a substitute content path).
   */
  private assembleDomainGateRequest(
    workflowType: 'claim_boundary_review' | 'dossier_readiness_prep',
    request: RunPaperImplementationP1RuntimeReviewRequest,
    output: PaperImplementationP1RuntimeReviewRoleOutput,
    dossierClosedAuthority?: PaperImplementationDossierClosedCycleAuthority,
  ): CreateClaimCandidateRequest | CreateImplementationDossierRequest | null {
    if (workflowType === 'claim_boundary_review') {
      if (!output.claim_proposal) {
        return null;
      }
      const extraction = extractClaimBoundaryDomainGateContext(request.source_refs);
      if (!extraction.ok) {
        return null;
      }
      return assembleCreateClaimCandidateRequest({
        context: extraction.context,
        proposal: output.claim_proposal,
        createdBy: this.createdBy(request.execution_mode),
      });
    }
    if (!output.dossier_proposal) {
      return null;
    }
    const extraction = extractDossierReadinessDomainGateContext(
      request.target_ref,
      request.source_refs,
      request.source_context_packets,
      dossierClosedAuthority,
    );
    if (!extraction.ok) {
      return null;
    }
    return assembleCreateImplementationDossierRequest({
      context: extraction.context,
      proposal: output.dossier_proposal,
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

  private titleCardId(request: RunPaperImplementationP1RuntimeReviewRequest): string | null {
    return request.target_ref.title_card_id
      ?? request.input_snapshot_ref.title_card_id
      ?? request.source_refs.find((ref) => ref.title_card_id)?.title_card_id
      ?? null;
  }

  private ref(
    refType: string,
    refId: string,
    request: RunPaperImplementationP1RuntimeReviewRequest,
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
