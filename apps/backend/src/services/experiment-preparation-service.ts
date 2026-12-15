import { randomUUID } from 'node:crypto';
import { Ajv } from 'ajv';
import {
  experimentPreparationAssetConflictDetailsSchema,
  experimentPreparationIntentSchema, acceptExperimentPreparationRequestSchema, hashExperimentPreparation,
  type AcceptExperimentPreparationRequest, type ExperimentPreparationAssetConflictDetails,
  type ExperimentPreparationBlocker, type ExperimentPreparationIntent, type ExperimentPreparationPreview,
  type ExperimentPreparationReceipt, type ExperimentPreparationBinding,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-experiment-preparation-contracts';
import { PREPARATION_RETRYABLE_REASONS, type ExperimentPreparationRepository, type PreparationCompletion } from '../repositories/experiment-preparation.repository.js';
import type { ExperimentPreparationMaterializer } from './experiment-preparation-materializer.js';
import type { PaperImplementationExperimentV2AdmissionService } from './paper-implementation-experiment-v2-admission-service.js';
import { preparationTemplateHash, preparationSemanticPlan } from './experiment-preparation-template.js';
import { AppError } from '../errors/app-error.js';
import type { N7ReceiptSource } from '@paper-engineering-assistant/shared/research-lifecycle/n7-action-receipt-contracts';

const ajv = new Ajv({ strict: false, allErrors: true, removeAdditional: false });
const intentValidator = ajv.compile<ExperimentPreparationIntent>(experimentPreparationIntentSchema);
const acceptValidator = ajv.compile<AcceptExperimentPreparationRequest>(acceptExperimentPreparationRequestSchema);
const conflictDetailsValidator = ajv.compile<ExperimentPreparationAssetConflictDetails>(experimentPreparationAssetConflictDetailsSchema);
interface Options {
  repository: ExperimentPreparationRepository;
  materializer: ExperimentPreparationMaterializer;
  admission: Pick<PaperImplementationExperimentV2AdmissionService, 'admitPrepared'>;
  enabled: () => boolean;
  now?: () => string;
  startWhenReady?: (receipt: ExperimentPreparationReceipt) => Promise<void>;
}

/** Shared by hosted intake and the first provider submit. */
export async function verifyHostedPreparationSource<T extends Pick<ExperimentPreparationReceipt,
  'completed_revision_id' | 'completed_branch_id' | 'confirmation_record_id' | 'branch_key'> & {
    preview: Pick<ExperimentPreparationPreview, 'preview_hash' | 'source_hash'>;
  }, S extends N7ReceiptSource = N7ReceiptSource>(
  input: { branchId: string; revisionId: string; binding?: ExperimentPreparationBinding },
  read: (id: string) => Promise<T>,
  revalidate: (receipt: T) => Promise<void | S>,
  currentRevision: (branchKey: string) => Promise<string | null | undefined>,
): Promise<boolean | (S & { preparation_id: string; preparation_source_hash: string })> {
  const { binding } = input;
  if (!binding) return false;
  try {
    const receipt = await read(binding.preparation_id);
    if (receipt.completed_revision_id !== input.revisionId || receipt.completed_branch_id !== input.branchId
      || binding.confirmation_record_id !== receipt.confirmation_record_id || binding.preview_hash !== receipt.preview.preview_hash
      || binding.source_hash !== receipt.preview.source_hash) return false;
    const source = await revalidate(receipt);
    if (await currentRevision(receipt.branch_key) !== input.revisionId) return false;
    return source ? { ...source, preparation_id: binding.preparation_id, preparation_source_hash: binding.source_hash } : true;
  } catch (error) {
    if (error instanceof AppError) return false;
    throw error;
  }
}

/** Composition owns no experiment stage: every response is rebuilt from durable owners. */
export class ExperimentPreparationService {
  constructor(private readonly options: Options) {}
  assertEnabled() {
    if (!this.options.enabled()) throw blocked('EXPERIMENT_CONTINUITY_DISABLED');
  }
  async preview(project: string, cycle: string, intent: ExperimentPreparationIntent): Promise<ExperimentPreparationPreview> {
    this.assertEnabled();
    if (!intentValidator(intent)) throw invalid('Invalid preparation intent.');
    const context = await this.options.repository.readContext(project, cycle, intent);
    const body = { implementation_project_id: project, validation_cycle_id: cycle, intent: structuredClone(intent),
      design: context.design, source_hash: context.source_hash, template_hash: preparationTemplateHash(intent.template_id),
      semantic_plan: preparationSemanticPlan(intent, context.design),
      limitations: [...context.limitations, intent.template_id === 'hf-ag-news-lora@v1'
        ? 'Fixed AG News subsets and one seed; no confidence interval or general model-quality claim.'
        : intent.template_id === 'paper1-clef-tar-order-preservation@v1'
          || intent.template_id === 'paper1-clef-tar-order-preservation@v2'
          ? 'Offline L2+L3 fixed-document shared-pool benchmark on CLEF 2017 TAR with frozen local encoders; no external live-index throughput or cross-domain generalization claim.'
          : intent.template_id === 'wing2-pmc-gate1ab@v1'
            ? 'Zero-leakage PMC Open Access CC-BY clinical trial benchmark with pinned local MLX Qwen2.5-7B-Instruct-4bit and frozen ONNX encoders; single-paper prevalence and paired 3-arm verdicts remain strictly scoped to the frozen partition (D50 calibration or C400 confirmation).'
            : intent.template_id === 'paper2-musique-cycle1-audit@v1'
              ? 'Development-only MuSiQue v1.0 natural qualification eligibility, dual-track blinded source-offset annotation reliability, prospective no-assumed-effect adequacy, and fixed-denominator readout audit on the twin-safe 25% dev_audit split; establishes measurement feasibility only and makes no selector-effectiveness claim.'
              : intent.template_id === 'paper2-musique-cycle1-audit@v2'
                ? 'Retrospective scoring on two reused strict Q contexts. The signed step difference is descriptive. Model judgments lack independent natural negatives and estimable kappa. Finite certificate checks do not establish theorems. Retain the prospective hold and obtain separate review for changed materials.'
                : 'Synthetic workflow diagnostic only; no scientific contract, research result or model-quality claim. Cancellation is expected, not a successful scientific batch.',
        'Preparing assets does not grant HF or LLM spending authority.'] };
    return { ...body, preview_hash: hashExperimentPreparation(body) };
  }
  async accept(project: string, cycle: string, request: AcceptExperimentPreparationRequest) {
    if (!acceptValidator(request)) throw invalid('Invalid preparation acceptance.');
    const existing = await this.options.repository.findByBusinessKey(project, cycle, request.intent.branch_key, request.business_idempotency_key);
    if (existing) {
      if (existing.preview.preview_hash !== request.expected_preview_hash || existing.confirmation_record_id !== request.confirmation_record_id
        || hashExperimentPreparation(existing.preview.intent) !== hashExperimentPreparation(request.intent)) throw blocked('PREPARATION_IDEMPOTENCY_CONFLICT');
      return this.resume(project, cycle, existing.preparation_id);
    }
    this.assertEnabled();
    const preview = await this.preview(project, cycle, request.intent);
    if (preview.preview_hash !== request.expected_preview_hash) throw blocked('PREPARATION_PREVIEW_STALE');
    const receipt = await this.options.repository.accept(preview, request.business_idempotency_key, request.confirmation_record_id);
    return this.resume(project, cycle, receipt.preparation_id);
  }
  async get(project: string, cycle: string, id: string) {
    const receipt = await this.options.repository.find(id);
    if (!receipt || receipt.implementation_project_id !== project || receipt.validation_cycle_id !== cycle) {
      throw new AppError(404, 'NOT_FOUND', 'Preparation not found in this project/cycle.');
    }
    return receipt;
  }
  async resume(project: string, cycle: string, id: string) {
    const existing = await this.get(project, cycle, id);
    if (existing.completed_revision_id) return { preparation: existing, blocker: null };
    this.assertEnabled();
    const receipt = await this.options.repository.claim(id, `preparation-worker:${randomUUID()}`, this.now());
    if (!receipt.lease_owner) throw blocked('PREPARATION_LEASE_CONFLICT');
    const completion: PreparationCompletion = { preparation_id: id, lease_owner: receipt.lease_owner,
      lease_version: receipt.lease_version, source_hash: receipt.preview.source_hash };
    try {
      await this.options.repository.assertAcceptedSource(receipt);
      if (preparationTemplateHash(receipt.preview.intent.template_id) !== receipt.preview.template_hash) throw blocked('PREPARATION_SOURCE_DRIFT');
      const prepared = await this.options.materializer.materialize(receipt.preview.intent, receipt.preview.design,
        `preparation:${id}`, receipt.preview.semantic_plan.hash, () => this.options.repository.assertLease(completion, this.now()));
      if (prepared.request.work_order_revision.work_order_schema_version !== 'v2') throw invalid('Executable preparation required.');
      prepared.request.work_order_revision.preparation_binding = {
        schema_version: 'preparation_binding@v1', preparation_id: id, confirmation_record_id: receipt.confirmation_record_id,
        preview_hash: receipt.preview.preview_hash, source_hash: receipt.preview.source_hash,
        resolved_materials_hash: prepared.resolved_materials_hash,
      };
      await this.options.admission.admitPrepared({ implementation_project_id: project, validation_cycle_id: cycle,
        request: prepared.request, admitted_by: 'system:paper-implementation-experiment-v2-admission' }, completion);
      return { preparation: await this.get(project, cycle, id), blocker: null };
    } catch (error) {
      const reason = error instanceof AppError && typeof error.details?.reason_code === 'string'
        ? error.details.reason_code : 'PREPARATION_RETRYABLE';
      const rawDetails = error instanceof AppError ? error.details?.details : undefined;
      const details = conflictDetailsValidator(rawDetails) ? structuredClone(rawDetails) : undefined;
      await this.options.repository.release(completion, reason);
      const blocker: ExperimentPreparationBlocker = {
        code: reason,
        retryable: PREPARATION_RETRYABLE_REASONS.some((code) => code === reason),
        ...(details ? { details } : {}),
      };
      return { preparation: await this.get(project, cycle, id), blocker };
    }
  }
  async assertExecutionSource(
    receipt: ExperimentPreparationReceipt,
    options?: { requireN7Source: boolean; allowPendingN7Action?: boolean },
  ) {
    this.assertEnabled();
    await this.options.repository.assertAcceptedSource(receipt, options);
    if (preparationTemplateHash(receipt.preview.intent.template_id) !== receipt.preview.template_hash
      || preparationSemanticPlan(receipt.preview.intent, receipt.preview.design).hash !== receipt.preview.semantic_plan.hash) throw blocked('PREPARATION_SOURCE_DRIFT');
  }
  async advance(project: string, cycle: string, id: string) {
    const result = await this.resume(project, cycle, id);
    if (!this.options.enabled()) return result;
    if (!result.blocker && result.preparation.completed_revision_id
      && result.preparation.preview.intent.execution_intent === 'run_when_ready') {
      await this.options.startWhenReady?.(result.preparation);
    }
    return result;
  }
  async drainPending(limit = 25) {
    if (!this.options.enabled()) return;
    for (const receipt of await this.options.repository.listPending(limit)) {
      try { await this.resume(receipt.implementation_project_id, receipt.validation_cycle_id, receipt.preparation_id); }
      catch (error) { if (!(error instanceof AppError)) throw error; }
    }
  }
  private now() { return this.options.now?.() ?? new Date().toISOString(); }
}
function invalid(message: string) { return new AppError(400, 'INVALID_PAYLOAD', message); }
function blocked(reason: string) { return new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Experiment preparation is blocked.', { reason_code: reason }); }
