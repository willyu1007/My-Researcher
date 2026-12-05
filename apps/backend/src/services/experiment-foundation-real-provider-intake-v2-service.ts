import { assertN7ReviewForNewAction, type N7QuestionContractPolicy } from './n7-question-review-binding.js';
import { matchesN7ReceiptSource, type N7ActionObligationReceipt, type N7ReceiptSource } from '@paper-engineering-assistant/shared/research-lifecycle/n7-action-receipt-contracts';
import type { N7ManagedReceiptSnapshot } from '@paper-engineering-assistant/shared/research-lifecycle/n7-action-receipt-contracts';
import type {
  N7DeferredBinding,
  N7DeferredCategory,
  N7DeferredMapping,
  N7DeferredMappingEntry,
  N7QueueDeferredReview,
  N7QueueNativeSnapshot,
} from '@paper-engineering-assistant/shared/research-lifecycle/n7-deferred-obligation-contracts';
import type { TopicSelectionFunctionalRef } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';
import type { PaperImplementationHumanConfirmationRepository } from '../repositories/paper-implementation-human-confirmation.repository.js';
import { createN7DeferredCatalogue, reviewN7DeferredMapping } from './n7-deferred-obligation-service.js';
import { AppError } from '../errors/app-error.js';
import { createN7QueueReceiptSnapshot, readN7QueueReceiptSnapshot, readN7QueueNativeSource,
  n7QueueAuthorizationRef, hashN7QueueReview } from './n7-queue-receipt-snapshot.js';
import { stableStringify } from './literature-content-processing-utils.js';
import { consumeHumanConfirmation } from './paper-implementation-governance-gate-refs.js';
import { ExperimentFoundationHfJobsErrorV1 } from './experiment-foundation-hf-jobs-error-v1.js';
import {
  ExperimentFoundationLocalProcessErrorV1,
  ExperimentFoundationLocalProcessPayloadV1Service,
} from './experiment-foundation-local-process-payload-v1-service.js';
import type {
  LocalProcessPriceSourceV1,
  LocalProcessProfileResolverV1,
} from './experiment-foundation-local-process-composition-v1.js';
import { ExperimentFoundationExecutionBundleV2ConstraintError } from '../repositories/experiment-foundation-execution-bundle-v2.repository.js';
import { evaluateExecutionAuthorizationAdmissionV2 } from './experiment-foundation-execution-authorization-v2-admission.js';
import type { HfJobsRealProviderProfileV1, HfJobsProviderPayloadV1 } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-hf-jobs-provider-v1-contracts';
import type {
  LocalProcessProviderPayloadV1,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-local-process-provider-v1-contracts';
import type { ExperimentFoundationExecutionAuthorizationV2 } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-execution-authorization-v2-contracts';
import type { ExperimentFoundationExecutionAuthorizationV2Repository, ExecutionAuthorizationConstraintReasonV2 } from '../repositories/experiment-foundation-execution-authorization-v2.repository.js';
import { ExperimentFoundationExecutionAuthorizationV2RepositoryConstraintError } from '../repositories/experiment-foundation-execution-authorization-v2.repository.js';
import type {
  ControlExecutionAttemptV2Request,
  ExecutionAttemptV2,
  StartRealProviderExecutionV2Request,
  StartRealProviderExecutionV2Response,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-execution-v2-contracts';
import {
  EXPERIMENT_FOUNDATION_REAL_PROVIDER_CONTROL_HASH_PROFILE_V2,
  EXPERIMENT_FOUNDATION_REAL_PROVIDER_PAYLOAD_HASH_PROFILE_V2,
  type ExperimentFoundationExecutionBundleRevisionV2,
  type ExperimentFoundationRealProviderPayloadV2,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-real-provider-v2-contracts';
import {
  serverHashExperimentFoundationProviderControlV2Semantic,
  serverHashExperimentV2SemanticContent,
  type ExperimentV2HashProfile,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-v2-canonical-hash';

import {
  ExperimentFoundationExecutionV2ConstraintError,
  type ExperimentFoundationExecutionAttemptEventV2Record,
  type ExperimentFoundationExecutionAttemptV2Record,
  type ExperimentFoundationExecutionV2Repository,
  type ExperimentFoundationExecutionV2StartOutcome,
  type ExperimentFoundationProviderCommandV2Record,
  type ExperimentFoundationProviderPayloadV2Record,
  type ExperimentFoundationRealProviderExecutionV2Prerequisite,
} from '../repositories/experiment-foundation-execution-v2.repository.js';
import type {
  PaperImplementationValidationCycleClosureV2Lookup,
} from '../repositories/paper-implementation-validation-cycle-closure-v2-lookup.js';
import { createExperimentFoundationExecutionV2Error } from './experiment-foundation-execution-v2-errors.js';
import {
  createExecutionAttemptEventV2Record,
  createProviderCommandV2Record,
  enqueueExecutionAttemptCancelV2,
} from './experiment-foundation-execution-v2-service.js';
import {
  ExperimentFoundationHfJobsPayloadV1Service,
} from './experiment-foundation-hf-jobs-payload-v1-service.js';

export interface ExperimentFoundationRealProviderExecutionBundleResolverV2 {
  resolveActiveReadyExact(input: {
    execution_bundle_revision_id: string;
    content_hash: string;
  }): Promise<{ revision: ExperimentFoundationExecutionBundleRevisionV2 }>;
}

export interface ExperimentFoundationRealProviderIntakeV2ServiceOptions {
  repository: ExperimentFoundationExecutionV2Repository;
  authorizationRepository: ExperimentFoundationExecutionAuthorizationV2Repository;
  priceSource: (flavor: string) => Promise<number | null>;
  cycleClosureLookup: PaperImplementationValidationCycleClosureV2Lookup;
  executionBundleResolver: ExperimentFoundationRealProviderExecutionBundleResolverV2;
  profileResolver: (
    prerequisite: ExperimentFoundationRealProviderExecutionV2Prerequisite,
    authorization: ExperimentFoundationExecutionAuthorizationV2,
  ) => Promise<HfJobsRealProviderProfileV1>;
  intakeEnabled: () => boolean;
  isBranchRetired?: (branchId: string) => boolean | Promise<boolean>;
  checkCp1Audit?: (input: {
    implementation_project_id: string;
    validation_cycle_id: string;
    branch_id: string;
    work_order_revision_id: string;
    require_cp1_data_vocab_audit?: boolean;
  }) => Promise<
    | { allowed: true; preparation_id: string | null }
    | {
        allowed: false;
        preparation_id: string | null;
        reason_code:
          | 'CP1_DATA_VOCAB_AUDIT_BLOCKED'
          | 'CP1_DATA_VOCAB_SIGNOFF_REQUIRED'
          | 'CP1_DATA_VOCAB_AUDIT_REQUIRED';
        message: string;
      }
  >;
  canStartSource?: (input: { implementation_project_id: string; validation_cycle_id: string; branch_id: string; work_order_revision_id: string }) => Promise<boolean | N7ReceiptSource>;
  /**
   * Read-only preparation source loader for `previewNativeQueueReview` catalogue inspection.
   * When provided, verifies preparation identity/hashes/branch authority while permitting
   * pending N7 action review states (e.g., `pairing_pending`) so the preview route can return
   * `mapping_required` instead of collapsing into `EXECUTION_SCOPE_DRIFT`.
   */
  inspectStartSource?: (input: { implementation_project_id: string; validation_cycle_id: string; branch_id: string; work_order_revision_id: string }) => Promise<boolean | N7ReceiptSource>;
  questionContractPolicy?: N7QuestionContractPolicy;
  n7QueueReview?: { confirmations: PaperImplementationHumanConfirmationRepository;
    readManagedReceipt?: (ref: TopicSelectionFunctionalRef) => Promise<N7ManagedReceiptSnapshot> };
  /** Gates attempt controls (cancel); default off. Independent of intake so running jobs stay stoppable. */
  controlEnabled?: () => boolean;
  payloadService?: ExperimentFoundationHfJobsPayloadV1Service;
  localProcess?: {
    enabled?: () => boolean;
    profileResolver: LocalProcessProfileResolverV1;
    priceSource: LocalProcessPriceSourceV1;
    payloadService?: ExperimentFoundationLocalProcessPayloadV1Service;
  };
  now?: () => string;
  idGenerator?: (kind: 'payload' | 'attempt' | 'event' | 'command') => string;
}

type ExperimentFoundationRealProviderIntakeV2IdKind =
  'payload' | 'attempt' | 'event' | 'command';

type ExperimentFoundationRealProviderIntakeV2ReasonCode =
  | ExecutionAuthorizationConstraintReasonV2
  | 'EXECUTION_AUTHORIZATION_AMBIGUOUS'
  | 'EXECUTION_FLAVOR_PRICE_UNKNOWN'
  | 'EF_V2_REAL_PROVIDER_INTAKE_DISABLED'
  | 'EF_V2_REAL_PROVIDER_CONTROL_DISABLED'
  | 'REAL_PROVIDER_TUPLE_INVALID'
  | 'EXECUTION_SCOPE_DRIFT'
  | 'EXECUTION_ATTEMPT_STATE_CONFLICT';

export class ExperimentFoundationRealProviderIntakeV2Error extends Error {
  constructor(
    public readonly reasonCode: ExperimentFoundationRealProviderIntakeV2ReasonCode,
    message: string,
    public readonly obligationReceipts?: N7ActionObligationReceipt[],
  ) {
    super(message);
    this.name = 'ExperimentFoundationRealProviderIntakeV2Error';
  }
}

export class ExperimentFoundationRealProviderIntakeV2Service {
  private readonly repository: ExperimentFoundationExecutionV2Repository;
  private readonly authorizationRepository: ExperimentFoundationExecutionAuthorizationV2Repository;
  private readonly priceSource: ExperimentFoundationRealProviderIntakeV2ServiceOptions['priceSource'];
  private readonly cycleClosureLookup: PaperImplementationValidationCycleClosureV2Lookup;
  private readonly executionBundleResolver: ExperimentFoundationRealProviderExecutionBundleResolverV2;
  private readonly profileResolver: ExperimentFoundationRealProviderIntakeV2ServiceOptions['profileResolver'];
  private readonly questionContractPolicy: N7QuestionContractPolicy | undefined;
  private readonly canStartSource: ExperimentFoundationRealProviderIntakeV2ServiceOptions['canStartSource'];
  private readonly inspectStartSource: ExperimentFoundationRealProviderIntakeV2ServiceOptions['inspectStartSource'];
  private readonly n7QueueReview: ExperimentFoundationRealProviderIntakeV2ServiceOptions['n7QueueReview'];
  private readonly isBranchRetired: ExperimentFoundationRealProviderIntakeV2ServiceOptions['isBranchRetired'];
  private readonly checkCp1Audit: ExperimentFoundationRealProviderIntakeV2ServiceOptions['checkCp1Audit'];
  private readonly intakeEnabled: () => boolean;
  private readonly controlEnabled: () => boolean;
  private readonly payloadService: ExperimentFoundationHfJobsPayloadV1Service;
  private readonly localProcess: {
    enabled: () => boolean;
    profileResolver: LocalProcessProfileResolverV1;
    priceSource: LocalProcessPriceSourceV1;
    payloadService: ExperimentFoundationLocalProcessPayloadV1Service;
  } | undefined;
  private readonly now: () => string;
  private readonly idGenerator:
    ExperimentFoundationRealProviderIntakeV2ServiceOptions['idGenerator'];

  constructor(options: ExperimentFoundationRealProviderIntakeV2ServiceOptions) {
    this.repository = options.repository;
    this.authorizationRepository = options.authorizationRepository;
    this.priceSource = options.priceSource;
    this.cycleClosureLookup = options.cycleClosureLookup;
    this.executionBundleResolver = options.executionBundleResolver;
    this.profileResolver = options.profileResolver;
    this.intakeEnabled = options.intakeEnabled;
    this.isBranchRetired = options.isBranchRetired;
    this.checkCp1Audit = options.checkCp1Audit;
    this.canStartSource = options.canStartSource;
    this.inspectStartSource = options.inspectStartSource;
    this.questionContractPolicy = options.questionContractPolicy;
    this.n7QueueReview = options.n7QueueReview;
    this.controlEnabled = options.controlEnabled ?? (() => false);
    this.payloadService = options.payloadService
      ?? new ExperimentFoundationHfJobsPayloadV1Service();
    this.localProcess = options.localProcess
      ? {
        enabled: options.localProcess.enabled ?? (() => true),
        profileResolver: options.localProcess.profileResolver,
        priceSource: options.localProcess.priceSource,
        payloadService: options.localProcess.payloadService
          ?? new ExperimentFoundationLocalProcessPayloadV1Service(),
      }
      : undefined;
    this.now = options.now ?? (() => new Date().toISOString());
    this.idGenerator = options.idGenerator;
  }

  /**
   * Read-only N7 native queue review preview (zero DB writes, zero confirmation
   * persistence, zero external HF calls).
   * - When `mapping` is omitted and the frozen catalogue is unambiguous (empty with non-pending
   *   pairing, or v2 `action_review_required` where every deferred item is either `research_unknown`
   *   or `deferred_spec` with only `queue_execution` D1/D3 bindings), returns `ready_for_confirmation`
   *   with `suggested_mapping`, `reviewed_hash`, `reviewed_sources`, and `confirmation_request_template`.
   * - When unresolved items, non-queue bindings, `pairing_pending`, v1 unclassified items, or managed
   *   D2/D4 receipts are required, returns `mapping_required` with explicit `unresolved_item_ids` and
   *   `required_managed_receipt_categories` (never silently inventing managed receipts or external refs).
   * - When `mapping` is provided, validates mapping + due evidence/managed receipts and computes
   *   exact `reviewed_hash`, `reviewed_sources`, and `confirmation_request_template`.
   */
  async previewNativeQueueReview(
    runId: string,
    request: {
      business_idempotency_key: string;
      mapping?: N7QueueDeferredReview['mapping'];
    },
  ): Promise<{
    status: 'mapping_required' | 'ready_for_confirmation';
    catalogue: ReturnType<typeof createN7DeferredCatalogue>;
    catalogue_hash: string;
    preparation_id: string;
    preparation_source_hash: string;
    authorization_ref: TopicSelectionFunctionalRef;
    business_idempotency_key: string;
    target_ref: TopicSelectionFunctionalRef;
    target_refs: TopicSelectionFunctionalRef[];
    known_evidence_refs: {
      D1: TopicSelectionFunctionalRef[];
      D3: TopicSelectionFunctionalRef[];
    };
    suggested_mapping: N7DeferredMapping | null;
    reviewed_hash: string | null;
    reviewed_sources: Array<{ source_ref: TopicSelectionFunctionalRef; source_hash: string }> | null;
    confirmation_request_template: {
      endpoint: string;
      required_human_fields: readonly ['rationale'];
      payload: {
        confirmation_scope: 'work_order_admission';
        target_refs: TopicSelectionFunctionalRef[];
        reviewed_sources: Array<{ source_ref: TopicSelectionFunctionalRef; source_hash: string }>;
        confirmed_by_actor_type: 'human';
        rationale: string | null;
      };
    } | null;
    unresolved_item_ids: string[];
    required_managed_receipt_categories: N7DeferredCategory[];
  }> {
    if (!this.intakeEnabled()) {
      throw intakeError('EF_V2_REAL_PROVIDER_INTAKE_DISABLED', 'Real-provider execution intake is disabled.');
    }
    const businessKey = request.business_idempotency_key?.trim();
    if (!businessKey) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'business_idempotency_key is required.');
    }
    const prerequisite = await this.repository.resolveRealProviderRunPrerequisite(runId);
    if (!prerequisite) {
      throw intakeError('EXECUTION_SCOPE_DRIFT', 'Exact Run prerequisite missing.');
    }
    assertExactPrerequisite(prerequisite);
    const exactBundleRef = prerequisite.cells[0]!.task_spec.execution_bundle;
    const frozenBundle = await this.executionBundleResolver.resolveActiveReadyExact({
      execution_bundle_revision_id: exactBundleRef.execution_bundle_revision_id,
      content_hash: exactBundleRef.content_hash,
    });
    const isLocalProcess = frozenBundle.revision.schema_version === 'v4';
    assertExactPrerequisite(prerequisite, isLocalProcess);
    if (this.isBranchRetired && await this.isBranchRetired(prerequisite.external_pi_branch_id)) {
      throw createExperimentFoundationExecutionV2Error(
        'BRANCH_RETIRED',
        `WorkOrder branch ${prerequisite.external_pi_branch_id} is retired and cannot preview or start new execution attempts.`,
      );
    }
    const targetProvider = isLocalProcess ? 'local_process' : 'hf_jobs';
    const rawSource = await this.loadPreparationSource(prerequisite, { forPreviewInspection: true });
    const source = readN7QueueNativeSource(rawSource);
    const catalogue = createN7DeferredCatalogue(source);
    const authorizations = (await this.authorizationRepository.listByImplementationProject(prerequisite.implementation_project_id))
      .filter((item) => item.authorization.provider === targetProvider && item.authorization.revoked_at === null);
    if (authorizations.length !== 1) {
      throw intakeError(
        authorizations.length ? 'EXECUTION_AUTHORIZATION_AMBIGUOUS' : 'EXECUTION_AUTHORIZATION_NOT_FOUND',
        'One active authorization required before native queue review preview.',
      );
    }
    const authorization = authorizations[0]!.authorization;
    const authorization_ref = n7QueueAuthorizationRef(authorization);
    const run = prerequisite.run;
    const target_ref: TopicSelectionFunctionalRef = {
      ref_type: 'experiment_run',
      ref_id: run.run_id,
      version_id: run.run_manifest_hash,
    };
    const known_evidence_refs = {
      D1: [
        target_ref,
        {
          ref_type: 'work_order_revision',
          ref_id: run.external_pi_work_order_revision_id,
          version_id: run.external_pi_work_order_revision_hash,
        },
      ],
      D3: [authorization_ref],
    };

    const buildReadyResponse = (mapping: N7DeferredMapping) => {
      if (this.n7QueueReview) {
        assertN7ReviewForNewAction(source, this.questionContractPolicy);
      }
      const reviewed_hash = hashN7QueueReview(run, businessKey, {
        source,
        review: { confirmation_record_id: 'preview_only', mapping },
        authorization_ref,
      });
      const reviewed_sources = [
        {
          source_ref: { ref_type: 'n7_queue_execution', ref_id: run.run_id },
          source_hash: reviewed_hash,
        },
      ];
      return {
        status: 'ready_for_confirmation' as const,
        catalogue,
        catalogue_hash: catalogue.catalogue_hash,
        preparation_id: source.preparation_id,
        preparation_source_hash: source.preparation_source_hash,
        authorization_ref,
        business_idempotency_key: businessKey,
        target_ref,
        target_refs: [target_ref],
        known_evidence_refs,
        suggested_mapping: mapping,
        reviewed_hash,
        reviewed_sources,
        confirmation_request_template: {
          endpoint: `/paper-implementation/projects/${encodeURIComponent(prerequisite.implementation_project_id)}/human-confirmations`,
          required_human_fields: ['rationale'] as const,
          payload: {
            confirmation_scope: 'work_order_admission' as const,
            target_refs: [target_ref],
            reviewed_sources,
            confirmed_by_actor_type: 'human' as const,
            rationale: null as string | null,
          },
        },
        unresolved_item_ids: [] as string[],
        required_managed_receipt_categories: [] as N7DeferredCategory[],
      };
    };

    const buildMappingRequiredResponse = (
      unresolvedItemIds: string[],
      requiredManagedReceiptCategories: N7DeferredCategory[],
    ) => ({
      status: 'mapping_required' as const,
      catalogue,
      catalogue_hash: catalogue.catalogue_hash,
      preparation_id: source.preparation_id,
      preparation_source_hash: source.preparation_source_hash,
      authorization_ref,
      business_idempotency_key: businessKey,
      target_ref,
      target_refs: [target_ref],
      known_evidence_refs,
      suggested_mapping: null,
      reviewed_hash: null,
      reviewed_sources: null,
      confirmation_request_template: null,
      unresolved_item_ids: [...new Set(unresolvedItemIds)],
      required_managed_receipt_categories: [...new Set(requiredManagedReceiptCategories)].sort(),
    });

    if (!request.mapping) {
      if (catalogue.question_review?.release_status === 'pairing_pending') {
        return buildMappingRequiredResponse(
          catalogue.items.map((item) => item.item_id),
          [],
        );
      }

      const freshActionPermitted = (() => {
        if (!this.n7QueueReview) return true;
        try {
          assertN7ReviewForNewAction(source, this.questionContractPolicy);
          return true;
        } catch (error) {
          if (error instanceof AppError) return false;
          throw error;
        }
      })();

      if (!freshActionPermitted) {
        return buildMappingRequiredResponse(
          catalogue.items.map((item) => item.item_id),
          [],
        );
      }

      if (catalogue.items.length === 0) {
        const emptyMapping: N7DeferredMapping = {
          schema_version: 'n7_deferred_mapping@v1',
          catalogue_hash: catalogue.catalogue_hash,
          entries: [],
        };
        const review = reviewN7DeferredMapping(catalogue, emptyMapping, 'queue_execution', target_ref, 'release');
        if (review.status === 'complete') {
          return buildReadyResponse(emptyMapping);
        }
        return buildMappingRequiredResponse(review.unresolved_item_ids, []);
      }

      if (
        catalogue.schema_version === 'n7_deferred_catalogue@v2'
        && catalogue.question_review?.release_status === 'action_review_required'
      ) {
        const intentsByLocation = new Map(
          catalogue.question_review.review_payload.deferred_item_reviews.map((item) => [
            `${item.source_field}:${item.source_index}`,
            item,
          ]),
        );
        const suggestedEntries: N7DeferredMappingEntry[] = [];
        const unresolvedItemIds: string[] = [];
        const requiredManagedCategories: N7DeferredCategory[] = [];

        for (const item of catalogue.items) {
          const intent = intentsByLocation.get(`${item.source_field}:${item.source_index}`);
          if (!intent || intent.disposition === 'unresolved') {
            unresolvedItemIds.push(item.item_id);
            continue;
          }
          if (intent.disposition === 'research_unknown') {
            suggestedEntries.push({
              item_id: item.item_id,
              rationale: intent.rationale,
              disposition: 'research_unknown',
            });
            continue;
          }
          if (intent.disposition !== 'deferred_spec') {
            unresolvedItemIds.push(item.item_id);
            continue;
          }

          let itemUnresolved = false;
          const seenBindingKeys = new Set<string>();
          const bindings: N7DeferredBinding[] = [];
          for (const binding of intent.bindings) {
            if (binding.action !== 'queue_execution') {
              itemUnresolved = true;
              continue;
            }
            if (binding.category === 'D1' || binding.category === 'D3') {
              const bindingKey = `${binding.category}:${binding.action}`;
              if (!seenBindingKeys.has(bindingKey)) {
                seenBindingKeys.add(bindingKey);
                bindings.push({
                  category: binding.category,
                  action: 'queue_execution',
                  target_ref,
                  required_evidence_refs: known_evidence_refs[binding.category],
                });
              }
              continue;
            }
            itemUnresolved = true;
            requiredManagedCategories.push(binding.category);
          }

          if (itemUnresolved || bindings.length === 0) {
            unresolvedItemIds.push(item.item_id);
            continue;
          }

          suggestedEntries.push({
            item_id: item.item_id,
            rationale: intent.rationale,
            disposition: 'deferred_spec',
            bindings,
          });
        }

        if (unresolvedItemIds.length === 0 && requiredManagedCategories.length === 0) {
          const suggestedMapping: N7DeferredMapping = {
            schema_version: 'n7_deferred_mapping@v1',
            catalogue_hash: catalogue.catalogue_hash,
            entries: suggestedEntries,
          };
          const review = reviewN7DeferredMapping(
            catalogue,
            suggestedMapping,
            'queue_execution',
            target_ref,
            'release',
          );
          if (review.status === 'complete') {
            return buildReadyResponse(suggestedMapping);
          }
          return buildMappingRequiredResponse(review.unresolved_item_ids, []);
        }

        return buildMappingRequiredResponse(unresolvedItemIds, requiredManagedCategories);
      }

      return buildMappingRequiredResponse(
        catalogue.items.map((item) => item.item_id),
        [],
      );
    }

    if (this.n7QueueReview) {
      assertN7ReviewForNewAction(source, this.questionContractPolicy);
    }

    const mapped = reviewN7DeferredMapping(catalogue, request.mapping, 'queue_execution', target_ref, 'release');
    if (mapped.status !== 'complete') {
      throw new AppError(422, 'GATE_CONSTRAINT_FAILED', 'Native queue mapping is incomplete.', {
        reason_code: mapped.reason_code,
        deferred_mapping_review: mapped,
      });
    }
    const refKey = (ref: TopicSelectionFunctionalRef) => stableStringify({
      ref_type: ref.ref_type,
      ref_id: ref.ref_id,
      version_id: ref.version_id ?? null,
      title_card_id: ref.title_card_id ?? null,
    });
    for (const due of mapped.due_obligations) {
      const fail = () => new AppError(
        422,
        'GATE_CONSTRAINT_FAILED',
        'Due native queue evidence is unavailable, stale or out of scope.',
        {
          reason_code: 'N7_DEFERRED_EVIDENCE_UNVERIFIED',
          obligation_id: due.obligation_id,
          obligation_receipts: [{
            obligation_id: due.obligation_id,
            checked_at: this.now(),
            next_action: 'supply_exact_queue_evidence',
            source: catalogue.source,
            category: due.category,
            owner: 'execution_intake',
            action: 'queue_execution',
            target_ref,
            status: 'blocked',
            reason_code: 'N7_DEFERRED_EVIDENCE_UNVERIFIED',
            evidence_refs: due.required_evidence_refs ?? [],
          }],
        },
      );
      if (!due.required_evidence_refs?.length) throw fail();
      for (const ref of due.required_evidence_refs) {
        if (due.category === 'D1' || due.category === 'D3') {
          if (!known_evidence_refs[due.category].some((item) => refKey(item) === refKey(ref))) {
            throw fail();
          }
        } else {
          if (ref.ref_type !== 'n7_managed_obligation_receipt' || !this.n7QueueReview?.readManagedReceipt) {
            throw fail();
          }
          let receipt: N7ManagedReceiptSnapshot;
          try {
            receipt = await this.n7QueueReview.readManagedReceipt(ref);
          } catch {
            throw fail();
          }
          if (
            refKey(receipt.receipt_ref) !== refKey(ref)
            || receipt.preparation_id !== source.preparation_id
            || !receipt.receipts.some((item) =>
              item.category === due.category
              && item.action === 'offline_measurement'
              && item.owner === 'managed_offline_measurement'
              && item.status === 'accepted'
              && item.mode === 'release'
              && item.preparation_source_hash === source.preparation_source_hash
              && matchesN7ReceiptSource(item.source, catalogue.source),
            )
          ) {
            throw fail();
          }
        }
      }
    }

    return buildReadyResponse(request.mapping);
  }

  /** Read-only projection of the same exact tuple and standing budget gates used by intake. */
  async inspectStart(runId: string, options: { readOnly?: boolean } = {}): Promise<{ available: boolean; reason_code: string | null }> {
    if (!this.intakeEnabled()) return { available: false, reason_code: 'EF_V2_REAL_PROVIDER_INTAKE_DISABLED' };
    try {
      const prerequisite = await this.repository.resolveRealProviderRunPrerequisite(runId);
      if (!prerequisite) throw intakeError('EXECUTION_SCOPE_DRIFT', 'Exact Run prerequisite missing.');
      assertExactPrerequisite(prerequisite);
      if (this.isBranchRetired && await this.isBranchRetired(prerequisite.external_pi_branch_id)) {
        return { available: false, reason_code: 'BRANCH_RETIRED' };
      }
      const source = await this.assertSource(prerequisite);
      if (this.checkCp1Audit) {
        const cp1Check = await this.checkCp1Audit({
          implementation_project_id: prerequisite.implementation_project_id,
          validation_cycle_id: prerequisite.validation_cycle_id,
          branch_id: prerequisite.external_pi_branch_id,
          work_order_revision_id: prerequisite.run.external_pi_work_order_revision_id,
          require_cp1_data_vocab_audit: false,
        });
        if (!cp1Check.allowed) {
          return { available: false, reason_code: cp1Check.reason_code };
        }
      }
      if (await this.cycleClosureLookup.isCycleClosed(prerequisite.validation_cycle_id)) throw intakeError('EXECUTION_ATTEMPT_STATE_CONFLICT', 'Cycle closed.');
      const cells = selectAttemptCells(prerequisite, await this.repository.listRunAttempts(runId));
      if (!cells.length) throw intakeError('EXECUTION_ATTEMPT_STATE_CONFLICT', 'No unexecuted cells.');
      if (this.n7QueueReview && createN7DeferredCatalogue(readN7QueueNativeSource(source)).items.length) {
        return { available: false, reason_code: 'N7_QUEUE_REVIEW_REQUIRED' };
      }
      const ref = prerequisite.cells[0]!.task_spec.execution_bundle;
      const frozenBundle = await this.executionBundleResolver.resolveActiveReadyExact({
        execution_bundle_revision_id: ref.execution_bundle_revision_id,
        content_hash: ref.content_hash,
      });
      const isLocalProcess = frozenBundle.revision.schema_version === 'v4';
      assertExactPrerequisite(prerequisite, isLocalProcess);
      if (isLocalProcess && (!this.localProcess || !this.localProcess.enabled())) {
        return { available: false, reason_code: 'EF_V2_REAL_PROVIDER_INTAKE_DISABLED' };
      }
      const targetProvider = isLocalProcess ? 'local_process' : 'hf_jobs';
      const authorizations = (await this.authorizationRepository.listByImplementationProject(prerequisite.implementation_project_id))
        .filter((item) => item.authorization.provider === targetProvider && item.authorization.revoked_at === null);
      if (authorizations.length !== 1) throw intakeError(authorizations.length ? 'EXECUTION_AUTHORIZATION_AMBIGUOUS' : 'EXECUTION_AUTHORIZATION_NOT_FOUND', 'One active authorization required.');
      const { authorization, usage } = authorizations[0]!;
      const projected = { ...usage };
      for (const cell of cells) {
        const flavor = cell.task_spec.resource_snapshot.execution_flavor ?? (isLocalProcess ? 'local-cpu' : 'cpu-basic');
        if (!isLocalProcess && options.readOnly) return { available: false, reason_code: 'EXECUTION_FLAVOR_PRICE_RECHECK_REQUIRED' };
        const price = flavor
          ? await (isLocalProcess ? this.localProcess!.priceSource(flavor) : this.priceSource(flavor))
          : null;
        if (!flavor || price == null) throw intakeError('EXECUTION_FLAVOR_PRICE_UNKNOWN', 'Price missing.');
        const result = evaluateExecutionAuthorizationAdmissionV2({ authorization, usage: projected,
          request: { flavor, unit_cost_micro_usd_per_minute: price, timeout_seconds: cell.task_spec.retry_snapshot.timeout_seconds }, now: this.now() });
        if (!result.admitted) return { available: false, reason_code: result.reason_code };
        projected.committed_micro_usd += result.reserved_micro_usd;
        projected.active_reservation_count += 1;
      }
      return { available: true, reason_code: null };
    } catch (error) {
      if (error instanceof AppError && typeof error.details?.reason_code === 'string') return { available: false, reason_code: error.details.reason_code };
      if (error instanceof ExperimentFoundationExecutionBundleV2ConstraintError || error instanceof ExperimentFoundationRealProviderIntakeV2Error || error instanceof ExperimentFoundationExecutionV2ConstraintError
        || error instanceof ExperimentFoundationExecutionAuthorizationV2RepositoryConstraintError) return { available: false, reason_code: error.reasonCode };
      throw error;
    }
  }

  async startForApi(
    runId: string,
    request: StartRealProviderExecutionV2Request,
  ): Promise<StartRealProviderExecutionV2Response> {
    const target = { ref_type: 'experiment_run', ref_id: runId };
    const obligationId = (category: 'D1' | 'D3') => `n7:queue_execution:${encodeURIComponent(runId)}:${category}`;
    try {
      const outcome = await this.start(
        runId,
        request.business_idempotency_key,
        request.n7_deferred_review,
        { requireCp1DataVocabAudit: request.require_cp1_data_vocab_audit },
      );
      const run = outcome.prerequisite.run;
      const response: StartRealProviderExecutionV2Response = {
        run_id: run.run_id,
        run_manifest_hash: run.run_manifest_hash,
        business_idempotency_key: request.business_idempotency_key,
        provider_payloads: outcome.payloads.map(toRealProviderPayload),
        execution_attempts: outcome.attempts.map(toRealProviderAttempt),
        replayed: outcome.replayed,
      };
      const recorded = readN7QueueReceiptSnapshot(outcome, request.business_idempotency_key);
      if (recorded) {
        response.recorded_obligation_receipt = recorded;
        if (!outcome.replayed) response.obligation_receipts = recorded.receipts;
      }
      return response;
    } catch (error) {
      if (!this.canStartSource) throw error;
      const mapped = error instanceof ExperimentFoundationRealProviderIntakeV2Error ? error
        : error instanceof ExperimentFoundationExecutionBundleV2ConstraintError
          ? intakeError('EXECUTION_SCOPE_DRIFT', error.message)
          : (error instanceof ExperimentFoundationHfJobsErrorV1 || error instanceof ExperimentFoundationLocalProcessErrorV1)
            && error.reasonCode === 'REAL_PROVIDER_PAYLOAD_INVALID'
            ? intakeError('REAL_PROVIDER_TUPLE_INVALID', error.message) : null;
      if (!mapped) throw error;
      const reason = mapped.reasonCode;
      const category = reason === 'EXECUTION_SCOPE_DRIFT' || reason === 'REAL_PROVIDER_TUPLE_INVALID'
        || reason === 'EXECUTION_AUTHORIZATION_FLAVOR_NOT_ALLOWED' ? 'D1'
        : /^EXECUTION_(AUTHORIZATION|RESERVATION|FLAVOR_PRICE)_/u.test(reason) ? 'D3' : null;
      if (!category) throw mapped;
      throw new ExperimentFoundationRealProviderIntakeV2Error(reason, mapped.message, [{
        obligation_id: obligationId(category), checked_at: this.now(),
        source: null,
        next_action: category === 'D1' ? 'recheck_execution_source' : 'recheck_budget_authority',
        category, owner: 'execution_intake', action: 'queue_execution', target_ref: target,
        status: 'blocked', reason_code: mapped.reasonCode, evidence_refs: [],
      }]);
    }
  }

  /**
   * Operator cancel for one real-provider Attempt. A pending submit cancels
   * immediately and settles its reservation at zero; a submitted or running
   * HF job gets a durable cancel command that the drain worker sends to HF,
   * settling billable minutes at terminal. Authorization revocation does not
   * block it. Same-key replay is idempotent.
   */
  async cancelForApi(
    attemptId: string,
    request: ControlExecutionAttemptV2Request,
  ): Promise<ExecutionAttemptV2> {
    // Capability-off is first and performs zero repository reads or writes.
    if (!this.controlEnabled()) {
      throw intakeError(
        'EF_V2_REAL_PROVIDER_CONTROL_DISABLED',
        'Real-provider attempt control is disabled.',
      );
    }
    assertId(attemptId, 'attempt_id');
    assertId(request.business_idempotency_key, 'business_idempotency_key');
    if ((request.reason_code ?? 'operator_cancelled') !== 'operator_cancelled') {
      throw intakeError('REAL_PROVIDER_TUPLE_INVALID', 'Cancel requires reason_code=operator_cancelled.');
    }
    const attempt = await this.repository.findAttempt(attemptId);
    if (!attempt) {
      throw createExperimentFoundationExecutionV2Error(
        'EXECUTION_ATTEMPT_NOT_FOUND',
        'Execution attempt was not found.',
      );
    }
    if (attempt.execution_mode !== 'real_provider' || attempt.provenance !== 'real_provider') {
      throw intakeError('EXECUTION_SCOPE_DRIFT', 'Only real-provider Attempts can be cancelled here.');
    }
    const seed = {
      execution_attempt_id: attempt.id,
      operation: 'cancel',
      business_idempotency_key: request.business_idempotency_key,
    };
    return toRealProviderAttempt(await enqueueExecutionAttemptCancelV2({
      repository: this.repository,
      attempt,
      businessIdempotencyKey: request.business_idempotency_key,
      now: this.now(),
      generateId: (kind) => this.generateId(kind, seed),
    }));
  }

  async start(
    runId: string,
    businessIdempotencyKey: string,
    deferredReview?: N7QueueDeferredReview,
    options?: { requireCp1DataVocabAudit?: boolean },
  ): Promise<ExperimentFoundationExecutionV2StartOutcome<
    ExperimentFoundationRealProviderExecutionV2Prerequisite
  >> {
    assertId(runId, 'run_id');
    assertId(businessIdempotencyKey, 'business_idempotency_key');
    deferredReview = deferredReview ? structuredClone(deferredReview) : undefined;
    // This check is intentionally first: capability-off performs zero
    // repository writes, prerequisite reads, bundle reads, or provider calls.
    if (!this.intakeEnabled()) {
      throw intakeError(
        'EF_V2_REAL_PROVIDER_INTAKE_DISABLED',
        'M7 real-provider intake is disabled.',
      );
    }
    const requireCp1DataVocabAudit = Boolean(options?.requireCp1DataVocabAudit);
    const computeStartRequestHash = (input: {
      prerequisite: ExperimentFoundationRealProviderExecutionV2Prerequisite;
      providerProfileSchema: 'LocalProcessRealProviderProfile@v1' | 'HfJobsRealProviderProfile@v1';
      nativeReview?: { review: N7QueueDeferredReview; reviewed_hash: string } | null;
      requireCp1: boolean | 'legacy_omit';
    }) =>
      serverHashExperimentFoundationProviderControlV2Semantic(
        'ExperimentFoundationRealProviderStartRequestV2',
        {
          business_idempotency_key: businessIdempotencyKey,
          run_id: input.prerequisite.run.run_id,
          run_manifest_hash: input.prerequisite.run.run_manifest_hash,
          head_acknowledgement_inbox_id: input.prerequisite.head_acknowledgement.inbox_id,
          head_acknowledgement_payload_hash:
            input.prerequisite.head_acknowledgement.event_payload_hash,
          readiness_attestation_id: input.prerequisite.readiness.readiness_attestation_id,
          readiness_attestation_hash: input.prerequisite.readiness.readiness_attestation_hash,
          execution_bundle: input.prerequisite.cells[0]!.task_spec.execution_bundle,
          provider_profile_schema: input.providerProfileSchema,
          ...(input.nativeReview
            ? {
                n7_deferred_review: input.nativeReview.review,
                n7_reviewed_hash: input.nativeReview.reviewed_hash,
              }
            : {}),
          ...(input.requireCp1 === 'legacy_omit'
            ? {}
            : { require_cp1_data_vocab_audit: input.requireCp1 }),
        },
      );
    const replay = await this.repository.findRealProviderExecutionStart(
      runId,
      businessIdempotencyKey,
    );
    if (replay) {
      const snapshot = readN7QueueReceiptSnapshot(replay, businessIdempotencyKey);
      if (stableStringify(snapshot?.native_review?.review ?? null) !== stableStringify(deferredReview ?? null)) {
        throw new AppError(409, 'VERSION_CONFLICT', 'The queue business key belongs to another reviewed request.',
          { reason_code: 'N7_QUEUE_REPLAY_CONFLICT' });
      }
      const storedRequestHash = replay.attempts[0]?.workflow_request_hash ?? null;
      const firstPayload = replay.payloads[0];
      if (storedRequestHash && firstPayload && replay.prerequisite.cells.length > 0) {
        const providerProfileSchema =
          firstPayload.payload_schema === 'LocalProcessRunPayload@v1'
            ? 'LocalProcessRealProviderProfile@v1'
            : 'HfJobsRealProviderProfile@v1';
        const nativeReview = snapshot?.native_review
          ? { review: snapshot.native_review.review, reviewed_hash: snapshot.native_review.reviewed_hash }
          : null;
        const hashWithTrue = computeStartRequestHash({
          prerequisite: replay.prerequisite,
          providerProfileSchema,
          nativeReview,
          requireCp1: true,
        });
        // Strict replay (`require_cp1_data_vocab_audit: true`) is allowed ONLY when the
        // stored request hash explicitly proved `require_cp1_data_vocab_audit: true`
        // (rejecting both explicit-false starts and legacy omitted-flag starts that cannot
        // prove strict CP-1 admission). Ordinary non-strict replay (`false`/omitted) stays
        // backward-compatible with legacy receipts while rejecting explicit-true receipts.
        if (
          (requireCp1DataVocabAudit && storedRequestHash !== hashWithTrue)
          || (!requireCp1DataVocabAudit && storedRequestHash === hashWithTrue)
        ) {
          throw createExperimentFoundationExecutionV2Error(
            'EXECUTION_ATTEMPT_IDEMPOTENCY_CONFLICT',
            'Workflow business key was reused with a changed require_cp1_data_vocab_audit flag.',
          );
        }
      }
      return replay;
    }

    const prerequisite = await this.repository.resolveRealProviderRunPrerequisite(runId);
    if (!prerequisite) {
      throw intakeError(
        'EXECUTION_SCOPE_DRIFT',
        'No exact executable Run prerequisite exists.',
      );
    }
    assertExactPrerequisite(prerequisite);
    if (this.isBranchRetired && await this.isBranchRetired(prerequisite.external_pi_branch_id)) {
      throw createExperimentFoundationExecutionV2Error(
        'BRANCH_RETIRED',
        `WorkOrder branch ${prerequisite.external_pi_branch_id} is retired and cannot start new execution attempts.`,
      );
    }
    const n7Source = await this.assertSource(prerequisite);
    const cp1Preflight = this.checkCp1Audit
      ? await this.checkCp1Audit({
        implementation_project_id: prerequisite.implementation_project_id,
        validation_cycle_id: prerequisite.validation_cycle_id,
        branch_id: prerequisite.external_pi_branch_id,
        work_order_revision_id: prerequisite.run.external_pi_work_order_revision_id,
        require_cp1_data_vocab_audit: requireCp1DataVocabAudit,
      })
      : null;
    if (cp1Preflight && !cp1Preflight.allowed) {
      throw createExperimentFoundationExecutionV2Error(cp1Preflight.reason_code, cp1Preflight.message);
    }
    if (!this.n7QueueReview && (deferredReview || (n7Source && 'deferred' in n7Source))) throw new AppError(422,
      'GATE_CONSTRAINT_FAILED', 'Native queue review owner is unavailable.', { reason_code: 'N7_QUEUE_REVIEW_UNAVAILABLE' });
    if (this.n7QueueReview) {
      const catalogue = createN7DeferredCatalogue(readN7QueueNativeSource(n7Source));
      const review = reviewN7DeferredMapping(catalogue, deferredReview?.mapping, 'queue_execution',
        { ref_type: 'experiment_run', ref_id: runId, version_id: prerequisite.run.run_manifest_hash }, 'release');
      if (review.status !== 'complete') throw new AppError(422, 'GATE_CONSTRAINT_FAILED',
        'Native queue obligations require a complete current mapping.', { reason_code: review.reason_code, deferred_mapping_review: review });
    }
    if (await this.cycleClosureLookup.isCycleClosed(prerequisite.validation_cycle_id)) {
      throw intakeError(
        'EXECUTION_ATTEMPT_STATE_CONFLICT',
        'A closed ValidationCycle cannot start real-provider execution.',
      );
    }
    const exactBundleRef = prerequisite.cells[0]!.task_spec.execution_bundle;
    const frozenBundle = await this.executionBundleResolver.resolveActiveReadyExact({
      execution_bundle_revision_id: exactBundleRef.execution_bundle_revision_id,
      content_hash: exactBundleRef.content_hash,
    });
    const isLocalProcess = frozenBundle.revision.schema_version === 'v4';
    assertExactPrerequisite(prerequisite, isLocalProcess);
    if (isLocalProcess && (!this.localProcess || !this.localProcess.enabled())) {
      throw intakeError(
        'EF_V2_REAL_PROVIDER_INTAKE_DISABLED',
        'Local-process real-provider intake is disabled.',
      );
    }
    const targetProvider = isLocalProcess ? 'local_process' : 'hf_jobs';
    const authorizations = (await this.authorizationRepository.listByImplementationProject(
      prerequisite.implementation_project_id,
    )).map((item) => item.authorization).filter((authorization) => (
      authorization.provider === targetProvider && authorization.revoked_at === null
    ));
    if (authorizations.length !== 1) {
      throw intakeError(authorizations.length === 0
        ? 'EXECUTION_AUTHORIZATION_NOT_FOUND' : 'EXECUTION_AUTHORIZATION_AMBIGUOUS',
      `Intake requires exactly one non-revoked ${targetProvider} execution authorization.`);
    }
    const authorization = authorizations[0]!;
    const native = await this.reviewNativeQueue(prerequisite, n7Source, businessIdempotencyKey, deferredReview, authorization);
    const requestHash = computeStartRequestHash({
      prerequisite,
      providerProfileSchema: isLocalProcess
        ? 'LocalProcessRealProviderProfile@v1'
        : 'HfJobsRealProviderProfile@v1',
      nativeReview: native ? { review: native.review, reviewed_hash: native.reviewed_hash } : null,
      requireCp1: requireCp1DataVocabAudit,
    });
    const existing = await this.repository.listRunAttempts(runId);
    const cells = selectAttemptCells(prerequisite, existing);
    const now = this.now();
    const payloads: ExperimentFoundationProviderPayloadV2Record[] = [];
    const attempts: ExperimentFoundationExecutionAttemptV2Record[] = [];
    const events: ExperimentFoundationExecutionAttemptEventV2Record[] = [];
    const commands: ExperimentFoundationProviderCommandV2Record[] = [];

    const executionReservations = [];
    for (const cell of cells) {
      const priorAttempts = existing.filter(
        (attempt) => attempt.run_cell_id === cell.run_cell.run_cell_id,
      );
      const attemptSequence = priorAttempts.length === 0
        ? 1
        : Math.max(...priorAttempts.map((attempt) => attempt.attempt_sequence)) + 1;
      const attemptId = this.generateId('attempt', {
        run_id: prerequisite.run.run_id,
        run_cell_id: cell.run_cell.run_cell_id,
        attempt_sequence: attemptSequence,
        business_idempotency_key: businessIdempotencyKey,
      });
      const providerIdempotencyKey = `${attemptId}:submit:1`;

      let flavor: string;
      let timeoutSeconds: number;
      let price: number;
      let profileSchemaVersion: string;
      let materializedRecord: Omit<ExperimentFoundationProviderPayloadV2Record, 'id' | 'created_at'>;

      if (isLocalProcess) {
        const local = this.localProcess!;
        const profile = await local.profileResolver({ ...prerequisite, cells: [cell] }, authorization);
        if (profile.namespace !== authorization.provider_namespace) {
          throw intakeError('REAL_PROVIDER_TUPLE_INVALID', 'Local profile namespace must match its authorization.');
        }
        const resolvedPrice = await local.priceSource(profile.flavor);
        if (resolvedPrice === null || !Number.isSafeInteger(resolvedPrice) || resolvedPrice !== 0) {
          throw intakeError('EXECUTION_FLAVOR_PRICE_UNKNOWN', 'Local flavor must resolve to zero per-minute price.');
        }
        flavor = profile.flavor;
        timeoutSeconds = profile.timeout_seconds;
        price = resolvedPrice;
        profileSchemaVersion = profile.schema_version;
        materializedRecord = local.payloadService.materialize({
          run: prerequisite.run,
          run_cell: cell.run_cell,
          task_spec: cell.task_spec,
          execution_bundle_revision: frozenBundle.revision,
          provider_idempotency_key: providerIdempotencyKey,
        }, profile).record;
      } else {
        const profile = await this.profileResolver({ ...prerequisite, cells: [cell] }, authorization);
        if (profile.namespace !== authorization.provider_namespace) {
          throw intakeError('REAL_PROVIDER_TUPLE_INVALID', 'HF profile namespace must match its authorization.');
        }
        const resolvedPrice = await this.priceSource(profile.flavor);
        if (resolvedPrice === null || !Number.isSafeInteger(resolvedPrice) || resolvedPrice <= 0) {
          throw intakeError('EXECUTION_FLAVOR_PRICE_UNKNOWN', 'HF flavor has no integer per-minute price.');
        }
        flavor = profile.flavor;
        timeoutSeconds = profile.timeout_seconds;
        price = resolvedPrice;
        profileSchemaVersion = profile.schema_version;
        materializedRecord = this.payloadService.materialize({
          run: prerequisite.run,
          run_cell: cell.run_cell,
          task_spec: cell.task_spec,
          execution_bundle_revision: frozenBundle.revision,
          provider_idempotency_key: providerIdempotencyKey,
        }, profile).record;
      }

      const payload: ExperimentFoundationProviderPayloadV2Record = {
        id: this.generateId('payload', {
          run_cell: cell.run_cell,
          training_task_spec_hash: cell.task_spec.task_spec_hash,
          execution_bundle: cell.task_spec.execution_bundle,
          provider_profile_schema: profileSchemaVersion,
          provider_idempotency_key: providerIdempotencyKey,
        }),
        ...materializedRecord,
        created_at: now,
      };
      const attempt: ExperimentFoundationExecutionAttemptV2Record = {
        id: attemptId,
        implementation_project_id: prerequisite.implementation_project_id,
        validation_cycle_id: prerequisite.validation_cycle_id,
        external_pi_branch_id: prerequisite.external_pi_branch_id,
        external_pi_work_order_revision_id:
          prerequisite.run.external_pi_work_order_revision_id,
        external_pi_work_order_revision_hash:
          prerequisite.run.external_pi_work_order_revision_hash,
        external_pi_revision_sequence:
          prerequisite.run.external_pi_branch_revision_sequence,
        run_id: prerequisite.run.run_id,
        run_manifest_hash: prerequisite.run.run_manifest_hash,
        run_cell_id: cell.run_cell.run_cell_id,
        cell_key: cell.run_cell.cell_key,
        training_task_spec_id: cell.task_spec.training_task_spec_id,
        training_task_spec_hash: cell.task_spec.task_spec_hash,
        provider_payload_id: payload.id,
        provider_payload_hash: payload.payload_hash,
        head_acknowledgement_inbox_id: prerequisite.head_acknowledgement.inbox_id,
        attempt_sequence: attemptSequence,
        workflow_business_key: businessIdempotencyKey,
        workflow_request_hash: requestHash,
        execution_mode: 'real_provider',
        provenance: 'real_provider',
        provider_idempotency_key: providerIdempotencyKey,
        lifecycle_state: 'prepared',
        state_version: 0,
        external_job_ref: null,
        external_job_ref_hash: null,
        external_job_ref_type: null,
        external_job_ref_region_hash: null,
        terminal_reason_code: null,
        created_at: now,
        updated_at: now,
        terminal_at: null,
      };
      const event = createExecutionAttemptEventV2Record({
        id: this.generateId('event', {
          execution_attempt_id: attemptId,
          event_sequence: 1,
        }),
        attempt,
        sequence: 1,
        eventType: 'created',
        priorState: null,
        nextState: 'prepared',
        commandId: null,
        reasonCode: null,
        observedProviderState: null,
        occurredAt: now,
      });
      const command = createProviderCommandV2Record({
        id: this.generateId('command', {
          execution_attempt_id: attemptId,
          operation: 'submit',
          command_sequence: 1,
        }),
        attempt,
        sequence: 1,
        operation: 'submit',
        providerIdempotencyKey,
        externalJobRef: null,
        collectionAttemptId: null,
        cancellationReason: null,
        now,
      });
      executionReservations.push({ authorization_id: authorization.authorization_id, execution_attempt_id: attemptId,
        flavor, unit_cost_micro_usd_per_minute: price, timeout_seconds: timeoutSeconds, now });
      payloads.push(payload);
      attempts.push(attempt);
      events.push(event);
      commands.push(command);
    }

    try {
      const latestSource = await this.assertSource(prerequisite);
      if (n7Source && !matchesN7ReceiptSource(latestSource, n7Source)) {
        throw intakeError('EXECUTION_SCOPE_DRIFT', 'N7 source changed before queue admission.');
      }
      if (this.n7QueueReview && stableStringify(readN7QueueNativeSource(latestSource)) !== stableStringify(readN7QueueNativeSource(n7Source))) {
        throw new AppError(422, 'GATE_CONSTRAINT_FAILED', 'Native preparation source changed before queue admission.', { reason_code: 'N7_SOURCE_DRIFT' });
      }
      if (native) {
        const current = (await this.authorizationRepository.listByImplementationProject(prerequisite.implementation_project_id))
          .find((item) => item.authorization.authorization_id === authorization.authorization_id)?.authorization;
        if (!current || stableStringify(n7QueueAuthorizationRef(current)) !== stableStringify(native.authorization_ref)) {
          throw new AppError(422, 'GATE_CONSTRAINT_FAILED', 'Reviewed budget authority changed.', { reason_code: 'N7_QUEUE_REVIEW_DRIFT' });
        }
        await this.reviewNativeQueue(prerequisite, latestSource, businessIdempotencyKey, deferredReview, current);
      }
      const cp1Recheck = this.checkCp1Audit
        ? await this.checkCp1Audit({
          implementation_project_id: prerequisite.implementation_project_id,
          validation_cycle_id: prerequisite.validation_cycle_id,
          branch_id: prerequisite.external_pi_branch_id,
          work_order_revision_id: prerequisite.run.external_pi_work_order_revision_id,
          require_cp1_data_vocab_audit: requireCp1DataVocabAudit,
        })
        : null;
      if (cp1Recheck && !cp1Recheck.allowed) {
        throw createExperimentFoundationExecutionV2Error(cp1Recheck.reason_code, cp1Recheck.message);
      }
      if (n7Source) {
        const first = events[0]!;
        events[0] = createExecutionAttemptEventV2Record({
          id: first.id, attempt: attempts[0]!, sequence: 1, eventType: 'created', priorState: null,
          nextState: 'prepared', commandId: null, reasonCode: null, observedProviderState: null,
          occurredAt: first.occurred_at,
          n7QueueReceipt: createN7QueueReceiptSnapshot({ prerequisite, payloads, attempts },
            { contract: n7Source.contract, confirmed_snapshot_hash: n7Source.confirmed_snapshot_hash },
            businessIdempotencyKey, first.occurred_at, native),
        });
      }
      if (native) await consumeHumanConfirmation(this.n7QueueReview!.confirmations, prerequisite.implementation_project_id,
        native.review.confirmation_record_id, 'work_order_admission', 'N7 queue review',
        { ref_type: 'experiment_run', ref_id: runId },
        { ref_type: 'n7_queue_execution', ref_id: runId, version_id: native.reviewed_hash }, this.now());
      const outcome = await this.repository.startRealProviderExecution({
        run_id: runId,
        business_idempotency_key: businessIdempotencyKey,
        request_hash: requestHash,
        expected_run_manifest_hash: prerequisite.run.run_manifest_hash,
        expected_head_acknowledgement_inbox_id: prerequisite.head_acknowledgement.inbox_id,
        expected_head_acknowledgement_payload_hash:
          prerequisite.head_acknowledgement.event_payload_hash,
        expected_readiness_attestation_id: prerequisite.readiness.readiness_attestation_id,
        expected_readiness_attestation_hash: prerequisite.readiness.readiness_attestation_hash,
        cp1_audit_fence: {
          preparation_id: cp1Recheck?.preparation_id ?? cp1Preflight?.preparation_id ?? null,
          require_cp1_data_vocab_audit: requireCp1DataVocabAudit,
        },
        execution_reservations: executionReservations.map((request) => ({ ...request, now: this.now() })),
        payloads,
        attempts,
        events,
        commands,
      });
      return outcome;
    } catch (error) {
      if (error instanceof ExperimentFoundationExecutionAuthorizationV2RepositoryConstraintError) {
        throw intakeError(error.reasonCode, error.message);
      }
      if (error instanceof ExperimentFoundationExecutionV2ConstraintError) {
        if (
          error.reasonCode === 'BRANCH_RETIRED'
          || error.reasonCode === 'CYCLE_SUPERSEDED'
          || error.reasonCode === 'CYCLE_ALREADY_CLOSED'
          || error.reasonCode === 'EXECUTION_ATTEMPT_IDEMPOTENCY_CONFLICT'
          || error.reasonCode === 'CP1_DATA_VOCAB_AUDIT_BLOCKED'
          || error.reasonCode === 'CP1_DATA_VOCAB_SIGNOFF_REQUIRED'
          || error.reasonCode === 'CP1_DATA_VOCAB_AUDIT_REQUIRED'
        ) {
          throw createExperimentFoundationExecutionV2Error(error.reasonCode, error.message);
        }
        throw intakeError(
          error.reasonCode === 'EXECUTION_ATTEMPT_STATE_CONFLICT'
            ? 'EXECUTION_ATTEMPT_STATE_CONFLICT'
            : 'EXECUTION_SCOPE_DRIFT',
          error.message,
        );
      }
      throw error;
    }
  }

  private async loadPreparationSource(
    prerequisite: ExperimentFoundationRealProviderExecutionV2Prerequisite,
    options?: { forPreviewInspection?: boolean },
  ) {
    const loader = options?.forPreviewInspection
      ? (this.inspectStartSource ?? this.canStartSource)
      : this.canStartSource;
    const source = await loader?.({
      implementation_project_id: prerequisite.implementation_project_id,
      validation_cycle_id: prerequisite.validation_cycle_id,
      branch_id: prerequisite.external_pi_branch_id,
      work_order_revision_id: prerequisite.run.external_pi_work_order_revision_id,
    });
    if (loader && !source) {
      throw intakeError('EXECUTION_SCOPE_DRIFT', 'Accepted preparation source is no longer eligible.');
    }
    return source && typeof source === 'object' ? structuredClone(source) : null;
  }

  private async assertSource(prerequisite: ExperimentFoundationRealProviderExecutionV2Prerequisite) {
    const source = await this.loadPreparationSource(prerequisite);
    if (this.n7QueueReview) assertN7ReviewForNewAction(readN7QueueNativeSource(source), this.questionContractPolicy);
    return source;
  }

  private async reviewNativeQueue(prerequisite: ExperimentFoundationRealProviderExecutionV2Prerequisite, rawSource: unknown,
    businessKey: string, review: N7QueueDeferredReview | undefined, authorization: ExperimentFoundationExecutionAuthorizationV2): Promise<N7QueueNativeSnapshot | undefined> {
    if (!this.n7QueueReview) return undefined;
    const source = readN7QueueNativeSource(rawSource);
    const catalogue = createN7DeferredCatalogue(source);
    if (!catalogue.items.length && !review) return undefined;
    const run = prerequisite.run;
    const target = { ref_type: 'experiment_run', ref_id: run.run_id, version_id: run.run_manifest_hash };
    const mapped = reviewN7DeferredMapping(catalogue, review?.mapping, 'queue_execution', target, 'release');
    if (!review || mapped.status !== 'complete') throw new AppError(422, 'GATE_CONSTRAINT_FAILED', 'Native queue mapping is incomplete.',
      { reason_code: mapped.reason_code, deferred_mapping_review: mapped });
    const authorization_ref = n7QueueAuthorizationRef(authorization);
    const known = { D1: [target, { ref_type: 'work_order_revision', ref_id: run.external_pi_work_order_revision_id,
      version_id: run.external_pi_work_order_revision_hash }], D3: [authorization_ref] };
    const refKey = (ref: TopicSelectionFunctionalRef) => stableStringify({ ref_type: ref.ref_type, ref_id: ref.ref_id,
      version_id: ref.version_id ?? null, title_card_id: ref.title_card_id ?? null });
    for (const due of mapped.due_obligations) {
      const fail = () => new AppError(422, 'GATE_CONSTRAINT_FAILED', 'Due native queue evidence is unavailable, stale or out of scope.',
        { reason_code: 'N7_DEFERRED_EVIDENCE_UNVERIFIED', obligation_id: due.obligation_id,
          obligation_receipts: [{ obligation_id: due.obligation_id, checked_at: this.now(), next_action: 'supply_exact_queue_evidence',
            source: catalogue.source, category: due.category, owner: 'execution_intake', action: 'queue_execution', target_ref: target,
            status: 'blocked', reason_code: 'N7_DEFERRED_EVIDENCE_UNVERIFIED', evidence_refs: due.required_evidence_refs ?? [] }] });
      if (!due.required_evidence_refs?.length) throw fail();
      for (const ref of due.required_evidence_refs) {
        if (due.category === 'D1' || due.category === 'D3') {
          if (!known[due.category].some((item) => refKey(item) === refKey(ref))) throw fail();
        } else {
          if (ref.ref_type !== 'n7_managed_obligation_receipt' || !this.n7QueueReview.readManagedReceipt) throw fail();
          let receipt: N7ManagedReceiptSnapshot;
          try { receipt = await this.n7QueueReview.readManagedReceipt(ref); } catch { throw fail(); }
          if (refKey(receipt.receipt_ref) !== refKey(ref) || receipt.preparation_id !== source.preparation_id
            || !receipt.receipts.some((item) => item.category === due.category && item.action === 'offline_measurement'
              && item.owner === 'managed_offline_measurement' && item.status === 'accepted' && item.mode === 'release'
              && item.preparation_source_hash === source.preparation_source_hash && matchesN7ReceiptSource(item.source, catalogue.source))) throw fail();
        }
      }
    }
    const reviewed_hash = hashN7QueueReview(run, businessKey, { source, review, authorization_ref });
    const record = await this.n7QueueReview.confirmations.findHumanConfirmationRecordById(prerequisite.implementation_project_id, review.confirmation_record_id);
    if (!record || record.confirmed_by_actor_type !== 'human' || record.status !== 'active' || record.consumed_at
      || record.confirmation_scope !== 'work_order_admission' || !Number.isFinite(Date.parse(record.created_at))
      || Date.parse(record.created_at) > Date.parse(this.now())
      || !record.target_refs.some((ref) => refKey(ref) === refKey(target))
      || !record.reviewed_sources.some(({ source_ref, source_hash }) => source_ref.ref_type === 'n7_queue_execution'
        && source_ref.ref_id === run.run_id && source_hash === reviewed_hash)) {
      throw new AppError(422, 'GATE_CONSTRAINT_FAILED', 'Exact native queue Human review is required.', { reason_code: 'N7_QUEUE_REVIEW_REQUIRED' });
    }
    return { source, review, authorization_ref, reviewed_hash };
  }

  private generateId(
    kind: ExperimentFoundationRealProviderIntakeV2IdKind,
    seed: Readonly<Record<string, unknown>>,
  ): string {
    return this.idGenerator?.(kind) ?? deterministicRealProviderIntakeId(kind, seed);
  }
}

const REAL_PROVIDER_INTAKE_ID_DOMAINS = {
  payload: {
    prefix: 'ef_v2_real_payload_',
    recordKind: 'EfV2RealProviderPayloadId',
    hashProfile: EXPERIMENT_FOUNDATION_REAL_PROVIDER_PAYLOAD_HASH_PROFILE_V2,
  },
  attempt: {
    prefix: 'ef_v2_real_attempt_',
    recordKind: 'EfV2RealProviderAttemptId',
    hashProfile: EXPERIMENT_FOUNDATION_REAL_PROVIDER_CONTROL_HASH_PROFILE_V2,
  },
  event: {
    prefix: 'ef_v2_real_event_',
    recordKind: 'EfV2RealProviderEventId',
    hashProfile: EXPERIMENT_FOUNDATION_REAL_PROVIDER_CONTROL_HASH_PROFILE_V2,
  },
  command: {
    prefix: 'ef_v2_real_command_',
    recordKind: 'EfV2RealProviderCommandId',
    hashProfile: EXPERIMENT_FOUNDATION_REAL_PROVIDER_CONTROL_HASH_PROFILE_V2,
  },
} as const satisfies Record<ExperimentFoundationRealProviderIntakeV2IdKind, {
  prefix: string;
  recordKind: string;
  hashProfile: ExperimentV2HashProfile;
}>;

function deterministicRealProviderIntakeId(
  kind: ExperimentFoundationRealProviderIntakeV2IdKind,
  seed: Readonly<Record<string, unknown>>,
): string {
  const domain = REAL_PROVIDER_INTAKE_ID_DOMAINS[kind];
  const digest = serverHashExperimentV2SemanticContent({
    record_kind: domain.recordKind,
    schema_version: 'v1',
    hash_profile: domain.hashProfile,
    content: seed,
  }).slice('sha256:'.length, 'sha256:'.length + 40);
  return `${domain.prefix}${digest}`;
}

function assertExactPrerequisite(
  prerequisite: ExperimentFoundationRealProviderExecutionV2Prerequisite,
  allowMultiCell = true,
): void {
  const cellCountValid = allowMultiCell
    ? prerequisite.run.cell_count >= 2
      && prerequisite.run.cell_count <= 32
      && prerequisite.cells.length === prerequisite.run.cell_count
    : prerequisite.run.cell_count === 2 && prerequisite.cells.length === 2;
  if (
    !cellCountValid
    || prerequisite.readiness.outcome !== 'passed'
    || prerequisite.latest_branch_head_acknowledgement.inbox_id
      !== prerequisite.head_acknowledgement.inbox_id
    || prerequisite.cells.some((cell, index) => (
      cell.run_cell.ordinal !== index + 1
      || cell.run_cell.run_id !== prerequisite.run.run_id
      || cell.run_cell.training_task_spec_id !== cell.task_spec.training_task_spec_id
      || cell.run_cell.training_task_spec_hash !== cell.task_spec.task_spec_hash
      || cell.task_spec.execution_bundle.execution_bundle_revision_id
        !== prerequisite.cells[0]!.task_spec.execution_bundle.execution_bundle_revision_id
      || cell.task_spec.execution_bundle.content_hash
        !== prerequisite.cells[0]!.task_spec.execution_bundle.content_hash
    ))
  ) {
    throw intakeError(
      'REAL_PROVIDER_TUPLE_INVALID',
      allowMultiCell
        ? 'Real-provider intake requires one exact acknowledged executable batch.'
        : 'Real-provider intake requires one exact acknowledged two-cell executable batch.',
    );
  }
}

function selectAttemptCells(
  prerequisite: ExperimentFoundationRealProviderExecutionV2Prerequisite,
  attempts: ExperimentFoundationExecutionAttemptV2Record[],
): ExperimentFoundationRealProviderExecutionV2Prerequisite['cells'] {
  const selected = prerequisite.cells.filter((cell) => {
    const cellAttempts = attempts
      .filter((attempt) => attempt.run_cell_id === cell.run_cell.run_cell_id)
      .sort((left, right) => right.attempt_sequence - left.attempt_sequence);
    const latest = cellAttempts[0];
    if (!latest) return true;
    if (latest.execution_mode !== 'real_provider' || latest.provenance !== 'real_provider') {
      throw intakeError(
        'REAL_PROVIDER_TUPLE_INVALID',
        'Executable Run contains a non-real Attempt tuple.',
      );
    }
    if (latest.lifecycle_state === 'succeeded') return false;
    if (latest.lifecycle_state !== 'failed' && latest.lifecycle_state !== 'cancelled') {
      throw intakeError(
        'EXECUTION_ATTEMPT_STATE_CONFLICT',
        'A nonterminal real-provider Attempt already owns this cell.',
      );
    }
    if (latest.attempt_sequence >= cell.retry_ceiling) {
      throw intakeError(
        'EXECUTION_ATTEMPT_STATE_CONFLICT',
        'Real-provider Attempt retry ceiling is exhausted.',
      );
    }
    return true;
  });
  if (selected.length === 0) {
    throw intakeError(
      'EXECUTION_ATTEMPT_STATE_CONFLICT',
      'Every required real-provider cell already succeeded.',
    );
  }
  return selected;
}

function assertId(value: string, field: string): void {
  if (value.trim().length === 0) {
    throw intakeError('REAL_PROVIDER_TUPLE_INVALID', `${field} must be non-empty.`);
  }
}

function intakeError(
  reasonCode: ExperimentFoundationRealProviderIntakeV2ReasonCode,
  message: string,
): ExperimentFoundationRealProviderIntakeV2Error {
  return new ExperimentFoundationRealProviderIntakeV2Error(reasonCode, message);
}

function toRealProviderPayload(
  record: ExperimentFoundationProviderPayloadV2Record,
): HfJobsProviderPayloadV1 | LocalProcessProviderPayloadV1 | ExperimentFoundationRealProviderPayloadV2 {
  if (
    !((record.payload_schema === 'HfJobsCreateJobPayload@v1' && record.adapter_identity === 'hf_jobs_http@v1')
      || (record.payload_schema === 'LocalProcessRunPayload@v1' && record.adapter_identity === 'local_process_runner@v1')
      || (record.payload_schema === 'AliyunPaiDlcCreateJobPayload@v1' && record.adapter_identity === 'aliyun_pai_dlc_official_sdk@v1'))
    || record.execution_mode !== 'real_provider'
    || record.provenance !== 'real_provider'
  ) {
    throw intakeError('REAL_PROVIDER_TUPLE_INVALID', 'Real-provider payload response tuple drifted.');
  }
  const wire = {
    provider_payload_id: record.id,
    materialization_key: record.materialization_key,
    run_id: record.run_id,
    run_manifest_hash: record.run_manifest_hash,
    run_cell_id: record.run_cell_id,
    cell_key: record.cell_key,
    training_task_spec_id: record.training_task_spec_id,
    training_task_spec_hash: record.training_task_spec_hash,
    execution_mode: 'real_provider' as const,
    provenance: 'real_provider' as const,
    provider_profile_version: record.provider_profile_version,
    payload_hash: record.payload_hash,
    payload_byte_size: record.payload_byte_size,
    created_at: record.created_at,
  };
  if (record.payload_schema === 'HfJobsCreateJobPayload@v1') {
    return {
      ...wire,
      payload_schema: record.payload_schema,
      adapter_identity: 'hf_jobs_http@v1',
      redacted_manifest: record.redacted_manifest as HfJobsProviderPayloadV1['redacted_manifest'],
    };
  }
  if (record.payload_schema === 'LocalProcessRunPayload@v1') {
    return {
      ...wire,
      payload_schema: record.payload_schema,
      adapter_identity: 'local_process_runner@v1',
      redacted_manifest: record.redacted_manifest as LocalProcessProviderPayloadV1['redacted_manifest'],
    };
  }
  return {
    ...wire,
    payload_schema: 'AliyunPaiDlcCreateJobPayload@v1',
    adapter_identity: 'aliyun_pai_dlc_official_sdk@v1',
    redacted_manifest: record.redacted_manifest as ExperimentFoundationRealProviderPayloadV2['redacted_manifest'],
  };
}

function toRealProviderAttempt(
  record: ExperimentFoundationExecutionAttemptV2Record,
): ExecutionAttemptV2 {
  if (record.execution_mode !== 'real_provider' || record.provenance !== 'real_provider') {
    throw intakeError('REAL_PROVIDER_TUPLE_INVALID', 'Real-provider Attempt response tuple drifted.');
  }
  const externalJobRef = record.external_job_ref === null ? null
    : (record.external_job_ref_type === 'hf_jobs_job' || record.external_job_ref_type === 'local_process_job')
      && record.external_job_ref_namespace_hash
      ? {
        ref_type: record.external_job_ref_type,
        job_id: record.external_job_ref,
        namespace_hash: record.external_job_ref_namespace_hash,
      }
      : record.external_job_ref_type === 'aliyun_pai_dlc_job' && record.external_job_ref_region_hash
        ? { ref_type: 'aliyun_pai_dlc_job' as const, job_id: record.external_job_ref,
          region_id_hash: record.external_job_ref_region_hash }
        : null;
  if ((record.external_job_ref !== null && externalJobRef === null)
    || (externalJobRef === null && record.external_job_ref_hash !== null)) {
    throw intakeError('REAL_PROVIDER_TUPLE_INVALID', 'Real-provider external job ref is partial.');
  }
  return {
    execution_attempt_id: record.id,
    external_pi_implementation_project_id: record.implementation_project_id,
    external_pi_validation_cycle_id: record.validation_cycle_id,
    external_pi_branch_id: record.external_pi_branch_id,
    external_pi_work_order_revision_id: record.external_pi_work_order_revision_id,
    external_pi_work_order_revision_hash: record.external_pi_work_order_revision_hash,
    external_pi_revision_sequence: record.external_pi_revision_sequence,
    run_id: record.run_id,
    run_manifest_hash: record.run_manifest_hash,
    run_cell_id: record.run_cell_id,
    cell_key: record.cell_key,
    training_task_spec_id: record.training_task_spec_id,
    training_task_spec_hash: record.training_task_spec_hash,
    provider_payload_id: record.provider_payload_id,
    provider_payload_hash: record.provider_payload_hash,
    head_acknowledgement_inbox_id: record.head_acknowledgement_inbox_id,
    attempt_sequence: record.attempt_sequence,
    workflow_business_key: record.workflow_business_key,
    workflow_request_hash: record.workflow_request_hash,
    execution_mode: 'real_provider',
    provenance: 'real_provider',
    provider_idempotency_key: record.provider_idempotency_key,
    lifecycle_state: record.lifecycle_state,
    state_version: record.state_version,
    terminal_reason_code: record.terminal_reason_code,
    external_job_ref: externalJobRef,
    external_job_ref_hash: record.external_job_ref_hash,
    created_at: record.created_at,
    updated_at: record.updated_at,
    terminal_at: record.terminal_at,
  };
}
