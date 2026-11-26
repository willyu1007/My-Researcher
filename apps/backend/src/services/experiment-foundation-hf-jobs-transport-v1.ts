import { isDeepStrictEqual } from 'node:util';
import { Ajv } from 'ajv';
import {
  HF_JOBS_ADAPTER_IDENTITY_V1, HF_JOBS_PAYLOAD_SCHEMA_V1, HF_JOBS_STAGES_V1, hfJobsCreateJobPayloadV1Schema,
  type HfJobsExternalJobRefV1, type HfJobsNormalizedOutcomeV1, type HfJobsStageV1,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-hf-jobs-provider-v1-contracts';
import {
  EXPERIMENT_FOUNDATION_REAL_PROVIDER_CONTROL_HASH_PROFILE_V2, experimentFoundationProviderResultEnvelopeV1Schema,
  type ExperimentFoundationExecutableTrainingTaskSpecV2, type ExperimentFoundationProviderResultEnvelopeV1,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-real-provider-v2-contracts';
import { canonicalizeExperimentV2Json, serverHashExperimentV2SemanticContent } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-v2-canonical-hash';
import { COLLECTED_RESULT_ENVELOPE_RECORD_KIND_V1, ExperimentFoundationTransientExactResultReadErrorV2,
  type ExperimentFoundationValidatedProviderResultEnvelopeV1 } from './experiment-foundation-provider-result-v1.js';
import { ExperimentFoundationHfJobsErrorV1, HfJobsWriterUnavailableV1 } from './experiment-foundation-hf-jobs-error-v1.js';
import { ExperimentFoundationHfJobsExactResultReaderV1 } from './experiment-foundation-hf-jobs-exact-result-reader-v1.js';
import { HfJobsHttpV1, isHfObjectV1, type HfJobsHttpOptionsV1 } from './experiment-foundation-hf-jobs-http-v1.js';
import { hashHfJobsPayloadV1, hfJobsAttemptLabelV1, hfJobsNamespaceHashV1,
  type MaterializedHfJobsPayloadV1 } from './experiment-foundation-hf-jobs-payload-v1-service.js';
import type { HfJobsTokenProviderV1 } from './experiment-foundation-hf-jobs-token-v1.js';

export interface HfJobsTransportInputV1 {
  materialized: MaterializedHfJobsPayloadV1;
  task_spec: ExperimentFoundationExecutableTrainingTaskSpecV2;
  provider_idempotency_key: string;
  /** Only the first durably fenced submit dispatch may create. */
  create_permitted: boolean;
  external_job_ref: HfJobsExternalJobRefV1 | null;
  /** R11-P1-1: Optional live writer-lease/epoch fence rechecked after preflight and immediately before billable POST /jobs. */
  before_create_job?: () => Promise<void> | void;
}
export type HfJobsTransportOutcomeV1 = HfJobsNormalizedOutcomeV1 & {
  billable_time?: { started_at: string; finished_at: string };
};
export type HfJobsTransportV1 = Pick<ExperimentFoundationHfJobsTransportV1, 'submit' | 'sync' | 'reconcile' | 'cancel' | 'collect'>;
export interface HfJobsCollectSuccessV1 {
  outcome: HfJobsTransportOutcomeV1 & { operation: 'collect'; provider_stage: 'COMPLETED'; normalized_state: 'succeeded'; result_manifest_hash: string };
  validated_result: ExperimentFoundationValidatedProviderResultEnvelopeV1;
}
interface ExactJob { ref: HfJobsExternalJobRefV1; stage: HfJobsStageV1; billable_time?: { started_at: string; finished_at: string } }
const ajv = new Ajv({ strict: false, removeAdditional: false });
const requestValid = ajv.compile(hfJobsCreateJobPayloadV1Schema);
const resultValid = ajv.compile<ExperimentFoundationProviderResultEnvelopeV1>(experimentFoundationProviderResultEnvelopeV1Schema);
const stageStates = { SCHEDULING: 'submitted', RUNNING: 'running', COMPLETED: 'succeeded',
  CANCELED: 'cancelled', ERROR: 'failed', DELETED: 'failed' } as const;

export class ExperimentFoundationHfJobsTransportV1 {
  private readonly http: HfJobsHttpV1;
  private readonly datasetHttp: HfJobsHttpV1;
  private readonly reader: ExperimentFoundationHfJobsExactResultReaderV1;
  private readonly sent = new Set<string>();
  private readonly clock: () => number;
  private readonly maximumRecoveryPolls: number;
  constructor(private readonly options: HfJobsHttpOptionsV1 & {
    writerTokenProvider: HfJobsTokenProviderV1;
    clock?: () => number; maximumRecoveryPolls?: number; maximumResultReadAttempts?: number;
  }) {
    this.http = new HfJobsHttpV1(options);
    this.datasetHttp = new HfJobsHttpV1({ ...options, tokenProvider: options.writerTokenProvider });
    this.reader = new ExperimentFoundationHfJobsExactResultReaderV1(this.datasetHttp, options.maximumResultReadAttempts);
    this.clock = options.clock ?? Date.now;
    this.maximumRecoveryPolls = Math.max(1, Math.min(5, Math.floor(options.maximumRecoveryPolls ?? 3)));
  }

  whoami(): Promise<{ name: string }> { return this.http.whoami(); }

  private async getWriterToken(): Promise<string> {
    try { return await this.options.writerTokenProvider.getToken(); }
    catch { throw new HfJobsWriterUnavailableV1(); }
  }

  async submit(input: HfJobsTransportInputV1): Promise<HfJobsTransportOutcomeV1> {
    assertInput(input);
    const discovered = await this.discover(input, 1);
    if (discovered) return this.outcome('submit', input, discovered, null);
    if (!input.create_permitted || this.sent.has(input.provider_idempotency_key)) throw recoveryNotFound();
    if ((await this.whoami()).name !== input.materialized.namespace) {
      throw failure('REAL_PROVIDER_PAYLOAD_CONFLICT', false, 'HF token owner does not match the admitted namespace.');
    }
    const writerSecret = await this.getWriterToken();
    const repo = input.materialized.create_job_request.environment.EXPERIMENT_FOUNDATION_OUTPUT_REPO_ID!;
    const response = await this.datasetHttp.request(`/api/datasets/${repo.split('/').map(encodeURIComponent).join('/')}`, { allowNotFound: true });
    if (response.status !== 200) {
      await response.body?.cancel().catch(() => undefined);
      throw failure('REAL_PROVIDER_OUTPUT_REPO_NOT_PRIVATE', false, 'HF output dataset must already exist and be private.');
    }
    const dataset = await this.http.decodeJson(response);
    if (!isHfObjectV1(dataset) || dataset.private !== true) {
      throw failure('REAL_PROVIDER_OUTPUT_REPO_NOT_PRIVATE', false, 'HF output dataset must already exist and be private.');
    }
    // R11-P1-1: Recheck live writer lease & epoch AFTER all preflight HTTP checks and
    // immediately BEFORE recording sent or sending the billable POST /jobs request.
    if (input.before_create_job) {
      await input.before_create_job();
    }
    // Mark before sending: even a lost response cannot cause a second create in this instance.
    // Across restarts the caller's durable create_permitted fence is authoritative.
    if (this.sent.has(input.provider_idempotency_key)) throw recoveryNotFound();
    this.sent.add(input.provider_idempotency_key);
    let acceptedResponse = false;
    try {
      const response = await this.http.request(jobsPath(input), {
        method: 'POST', body: input.materialized.create_job_request, writerSecret,
      });
      acceptedResponse = true;
      return this.outcome('submit', input, exactJob(await this.http.decodeJson(response), input), null);
    } catch (error) {
      // A successful POST may have created the job even when its body cannot be consumed.
      // Recover only by the existing exact label/spec; never repeat the create.
      if (!acceptedResponse && (!(error instanceof ExperimentFoundationHfJobsErrorV1) || !error.retryable)) throw error;
    }
    const recovered = await this.discover(input, this.maximumRecoveryPolls);
    if (!recovered) throw recoveryNotFound();
    return this.outcome('submit', input, recovered, null);
  }

  async sync(input: HfJobsTransportInputV1): Promise<HfJobsTransportOutcomeV1> {
    assertInput(input);
    return this.outcome('sync', input, await this.getExact(input), null);
  }

  async reconcile(input: HfJobsTransportInputV1): Promise<HfJobsTransportOutcomeV1> {
    assertInput(input);
    const exact = input.external_job_ref ? await this.getExact(input) : await this.discover(input, this.maximumRecoveryPolls);
    if (!exact) throw recoveryNotFound();
    return this.outcome('reconcile', input, exact, null);
  }

  async cancel(input: HfJobsTransportInputV1): Promise<HfJobsTransportOutcomeV1> {
    assertInput(input);
    const before = await this.getExact(input);
    if (['COMPLETED', 'CANCELED', 'ERROR', 'DELETED'].includes(before.stage)) return this.outcome('cancel', input, before, null);
    const response = await this.http.request(`${jobsPath(input)}/${encodeURIComponent(before.ref.job_id)}/cancel`, { method: 'POST' });
    await response.body?.cancel().catch(() => undefined);
    const after = await this.getExact(input);
    if (after.stage !== 'CANCELED') throw failure('REAL_PROVIDER_CLEANUP_UNVERIFIED', true, 'HF cancellation is not yet verified.');
    return this.outcome('cancel', input, after, null);
  }

  async collect(input: HfJobsTransportInputV1): Promise<HfJobsCollectSuccessV1> {
    assertInput(input);
    const exact = await this.getExact(input);
    if (exact.stage !== 'COMPLETED') throw failure('REAL_PROVIDER_RESULT_INVALID', false, 'HF collection requires a COMPLETED job.');
    await this.getWriterToken();
    let result: Awaited<ReturnType<ExperimentFoundationHfJobsExactResultReaderV1['readExactResult']>>;
    const environment = input.materialized.create_job_request.environment;
    try {
      result = await this.reader.readExactResult({
        output_repo_id: environment.EXPERIMENT_FOUNDATION_OUTPUT_REPO_ID!,
        result_path: environment.EXPERIMENT_FOUNDATION_RESULT_PATH_IN_REPO!,
      });
    } catch (error) {
      if (error instanceof ExperimentFoundationTransientExactResultReadErrorV2) {
        throw failure('REAL_PROVIDER_RESULT_READ_FAILED', true, 'HF exact result is not yet visible.');
      }
      throw error;
    }
    let envelope: unknown;
    try { envelope = JSON.parse(result.canonical_result_bytes); }
    catch { throw failure('REAL_PROVIDER_RESULT_INVALID', false, 'HF result is not JSON.'); }
    if (!resultValid(envelope)) {
      throw failure('REAL_PROVIDER_RESULT_INVALID', false, 'HF result does not match the canonical envelope schema.');
    }
    let canonical: string;
    try { canonical = canonicalizeExperimentV2Json(envelope); }
    catch { throw failure('REAL_PROVIDER_RESULT_INVALID', false, 'HF result cannot be represented as canonical JSON.'); }
    if (canonical !== result.canonical_result_bytes) {
      throw failure('REAL_PROVIDER_RESULT_INVALID', false, 'HF result bytes are not canonical JSON.');
    }
    const expected = { ...input.materialized.record.redacted_manifest.source_binding,
      parser_profile_version: input.task_spec.io_snapshot.parser_profile_version,
      parser_profile_hash: input.task_spec.io_snapshot.parser_profile_hash };
    if (Object.entries(expected).some(([key, value]) => envelope[key as keyof typeof envelope] !== value)) {
      throw failure('REAL_PROVIDER_RESULT_BINDING_DRIFT', false, 'HF result exact source binding drifted.');
    }
    // The scientific source verifier permanently uses this historical record kind.
    const contentHash = controlHash(COLLECTED_RESULT_ENVELOPE_RECORD_KIND_V1, envelope);
    const byteSize = Buffer.byteLength(result.canonical_result_bytes, 'utf8');
    const manifestHash = controlHash('HfJobsCollectedResultManifest', {
      object_locator_hash: controlHash('HfJobsResultObjectLocator', { object_locator: result.object_locator }),
      content_hash: contentHash, byte_size: byteSize,
      parser_profile_version: input.task_spec.io_snapshot.parser_profile_version,
      parser_profile_hash: input.task_spec.io_snapshot.parser_profile_hash,
      source_binding: input.materialized.record.redacted_manifest.source_binding,
    });
    return {
      outcome: { ...this.outcome('collect', input, exact, manifestHash), operation: 'collect', provider_stage: 'COMPLETED',
        normalized_state: 'succeeded', result_manifest_hash: manifestHash },
      validated_result: { handoff_schema_version: 'ExperimentFoundationValidatedProviderResultEnvelope@v1',
        canonical_envelope_json: result.canonical_result_bytes, envelope_content_hash: contentHash, envelope_byte_size: byteSize },
    };
  }

  private async discover(input: HfJobsTransportInputV1, polls: number): Promise<ExactJob | null> {
    const deadline = this.clock() + 15_000;
    for (let poll = 0; poll < polls; poll += 1) {
      const ids = new Set<string>();
      let next: string | null = `${jobsPath(input)}?label=${encodeURIComponent(`ef-attempt=${input.materialized.deterministic_label_value}`)}`;
      const pages = new Set<string>();
      while (next !== null) {
        if (pages.has(next) || pages.size >= 20) throw failure('REAL_PROVIDER_ACCEPTANCE_AMBIGUOUS', false, 'HF recovery pagination exceeded its boundary.');
        pages.add(next);
        const response = await this.http.request(next);
        const jobs = await this.http.decodeJson(response);
        if (!Array.isArray(jobs)) throw failure('REAL_PROVIDER_RESPONSE_INVALID', false, 'HF job list is invalid.');
        for (const job of jobs) {
          if (!isHfObjectV1(job) || !isHfObjectV1(job.labels)) throw failure('REAL_PROVIDER_RESPONSE_INVALID', false, 'HF job list entry is invalid.');
          if (job.labels['ef-attempt'] !== input.materialized.deterministic_label_value) continue;
          ids.add(requireJobId(job.id));
        }
        const link = response.headers.get('link');
        const matches = link?.split(',').filter((part) => /;\s*rel="?next"?/u.test(part)) ?? [];
        if (matches.length > 1) throw failure('REAL_PROVIDER_RESPONSE_INVALID', false, 'HF next-page link is ambiguous.');
        const target = matches[0]?.match(/<([^>]+)>/u)?.[1];
        if (matches.length === 1 && !target) throw failure('REAL_PROVIDER_RESPONSE_INVALID', false, 'HF next-page link is invalid.');
        next = null;
        if (target) {
          let url: URL;
          try { url = new URL(target, this.http.baseUrl); }
          catch { throw failure('REAL_PROVIDER_RESPONSE_INVALID', false, 'HF next-page URL is invalid.'); }
          if (url.origin !== this.http.baseUrl.origin || url.pathname !== jobsPath(input)
            || url.username || url.password || url.hash
            || !url.searchParams.getAll('label').includes(`ef-attempt=${input.materialized.deterministic_label_value}`)) {
            throw failure('REAL_PROVIDER_RESPONSE_INVALID', false, 'HF pagination escaped the exact label search.');
          }
          next = url.pathname + url.search;
        }
      }
      if (ids.size > 1) throw failure('REAL_PROVIDER_RECOVERY_DUPLICATE', false, 'Multiple HF jobs share the exact attempt label.');
      const id = ids.values().next().value;
      if (id) return this.readExact(input, id);
      if (this.clock() >= deadline) break;
    }
    return null;
  }

  private async readExact(input: HfJobsTransportInputV1, id: string): Promise<ExactJob> {
    const job = exactJob(await this.http.json(`${jobsPath(input)}/${encodeURIComponent(id)}`), input);
    if (job.ref.job_id !== id) throw failure('REAL_PROVIDER_PAYLOAD_CONFLICT', false, 'HF inspected job id drifted.');
    return job;
  }
  private async getExact(input: HfJobsTransportInputV1): Promise<ExactJob> {
    const ref = input.external_job_ref;
    if (!ref || ref.ref_type !== 'hf_jobs_job' || ref.namespace_hash !== hfJobsNamespaceHashV1(input.materialized.namespace)) {
      throw failure('REAL_PROVIDER_PAYLOAD_CONFLICT', false, 'HF external job reference namespace drifted.');
    }
    return this.readExact(input, requireJobId(ref.job_id));
  }
  private outcome(operation: HfJobsNormalizedOutcomeV1['operation'], input: HfJobsTransportInputV1,
    exact: ExactJob, resultHash: string | null): HfJobsTransportOutcomeV1 {
    const content = { operation, provider_idempotency_key: input.provider_idempotency_key,
      payload_hash: input.materialized.record.payload_hash, provider_stage: exact.stage, normalized_state: stageStates[exact.stage],
      external_job_ref: exact.ref, result_manifest_hash: resultHash };
    return { outcome_schema_version: 'HfJobsNormalizedOutcome@v1', adapter_identity: HF_JOBS_ADAPTER_IDENTITY_V1,
      ...content, response_hash: controlHash('HfJobsNormalizedOutcome', content),
      ...(exact.billable_time ? { billable_time: exact.billable_time } : {}) };
  }
}

function assertInput(input: HfJobsTransportInputV1): void {
  const { materialized: m, task_spec: task } = input;
  const request = m.create_job_request;
  const source = m.record.redacted_manifest.source_binding;
  if (!input.provider_idempotency_key.trim() || !requestValid(request)
    || m.deterministic_label_value !== hfJobsAttemptLabelV1(input.provider_idempotency_key)
    || request.labels['ef-attempt'] !== m.deterministic_label_value
    || m.canonical_payload_bytes !== canonicalizeExperimentV2Json(request)
    || m.record.payload_hash !== hashHfJobsPayloadV1('HfJobsCreateJobPayload', request)
    || m.record.payload_byte_size !== Buffer.byteLength(m.canonical_payload_bytes, 'utf8')
    || m.record.payload_byte_size > 65_536
    || m.record.adapter_identity !== HF_JOBS_ADAPTER_IDENTITY_V1 || m.record.payload_schema !== HF_JOBS_PAYLOAD_SCHEMA_V1
    || m.record.execution_mode !== 'real_provider' || m.record.provenance !== 'real_provider'
    || m.record.training_task_spec_id !== task.training_task_spec_id || m.record.training_task_spec_hash !== task.task_spec_hash
    || source.execution_bundle_revision_id !== task.execution_bundle.execution_bundle_revision_id
    || source.execution_bundle_revision_hash !== task.execution_bundle.content_hash
    || source.training_task_spec_id !== task.training_task_spec_id || source.training_task_spec_hash !== task.task_spec_hash
    || m.record.redacted_manifest.namespace_hash !== hfJobsNamespaceHashV1(m.namespace)) {
    throw failure('REAL_PROVIDER_PAYLOAD_CONFLICT', false, 'HF transport input drifted from the exact materialized TaskSpec.');
  }
}
function exactJob(value: unknown, input: HfJobsTransportInputV1): ExactJob {
  if (!isHfObjectV1(value)) throw failure('REAL_PROVIDER_RESPONSE_INVALID', false, 'HF JobInfo is invalid.');
  const expected = input.materialized.create_job_request;
  // Secrets are intentionally excluded: the API must never echo secret values for matching.
  const keys = ['dockerImage', 'command', 'arguments', 'environment', 'flavor', 'labels'] as const;
  // HF echoes timeoutSeconds as timeout and adds this non-executable volume attribution.
  // Every remaining volume field, including unknown fields, must still match exactly.
  const timeout = value.timeoutSeconds === undefined ? value.timeout : value.timeoutSeconds;
  const volumes = Array.isArray(value.volumes) ? value.volumes.map((volume) => isHfObjectV1(volume)
    ? Object.fromEntries(Object.entries(volume).filter(([key]) => key !== 'configuredByUserId'))
    : volume) : value.volumes;
  if (keys.some((key) => !isDeepStrictEqual(value[key], expected[key]))
    || timeout !== expected.timeoutSeconds
    || (value.timeout !== undefined && value.timeoutSeconds !== undefined && value.timeout !== value.timeoutSeconds)
    || !isDeepStrictEqual(volumes, expected.volumes)
    || (value.retry !== undefined && value.retry !== 0)
    || (value.attempts !== undefined && value.attempts !== 1)) {
    throw failure('REAL_PROVIDER_PAYLOAD_CONFLICT', false, 'HF JobInfo spec does not match the exact request.');
  }
  const stage = isHfObjectV1(value.status) ? value.status.stage : null;
  if (typeof stage !== 'string' || !(HF_JOBS_STAGES_V1 as readonly string[]).includes(stage)) {
    throw failure('REAL_PROVIDER_STATUS_UNKNOWN', false, 'HF job stage is unknown.');
  }
  return { ref: { ref_type: 'hf_jobs_job', job_id: requireJobId(value.id), namespace_hash: hfJobsNamespaceHashV1(input.materialized.namespace) },
    stage: stage as HfJobsStageV1,
    // HF bills from the Starting stage, which can precede startedAt; createdAt is the conservative
    // lower bound so the envelope never records less than the real charge.
    ...(typeof value.createdAt === 'string' && typeof value.finishedAt === 'string'
      && Number.isFinite(Date.parse(value.createdAt)) && Number.isFinite(Date.parse(value.finishedAt))
      && Date.parse(value.finishedAt) >= Date.parse(value.createdAt)
      ? { billable_time: { started_at: value.createdAt, finished_at: value.finishedAt } } : {}),
  };
}
function requireJobId(value: unknown): string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,256}$/u.test(value)) throw failure('REAL_PROVIDER_RESPONSE_INVALID', false, 'HF job id is invalid.');
  return value;
}
function jobsPath(input: HfJobsTransportInputV1) { return `/api/jobs/${encodeURIComponent(input.materialized.namespace)}`; }
function controlHash(recordKind: string, content: unknown): string {
  return serverHashExperimentV2SemanticContent({ record_kind: recordKind, schema_version: 'v1',
    hash_profile: EXPERIMENT_FOUNDATION_REAL_PROVIDER_CONTROL_HASH_PROFILE_V2, content });
}
function failure(...args: ConstructorParameters<typeof ExperimentFoundationHfJobsErrorV1>) { return new ExperimentFoundationHfJobsErrorV1(...args); }
function recoveryNotFound() { return failure('REAL_PROVIDER_RECOVERY_NOT_FOUND', true, 'HF recovery found no exact job; creation remains fenced.'); }
