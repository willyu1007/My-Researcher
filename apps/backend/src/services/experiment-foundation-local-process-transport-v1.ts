import { spawn, type ChildProcess } from 'node:child_process';
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { Ajv } from 'ajv';
import {
  LOCAL_PROCESS_ADAPTER_IDENTITY_V1,
  LOCAL_PROCESS_PAYLOAD_SCHEMA_V1,
  LOCAL_PROCESS_STAGES_V1,
  localProcessRunPayloadV1Schema,
  type LocalProcessExternalJobRefV1,
  type LocalProcessNormalizedOutcomeV1,
  type LocalProcessStageV1,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-local-process-provider-v1-contracts';
import {
  EXPERIMENT_FOUNDATION_REAL_PROVIDER_CONTROL_HASH_PROFILE_V2,
  experimentFoundationProviderResultEnvelopeV1Schema,
  type ExperimentFoundationExecutableTrainingTaskSpecV2,
  type ExperimentFoundationProviderResultEnvelopeV1,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-real-provider-v2-contracts';
import {
  canonicalizeExperimentV2Json,
  serverHashExperimentV2SemanticContent,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-v2-canonical-hash';
import {
  COLLECTED_RESULT_ENVELOPE_RECORD_KIND_V1,
  type ExperimentFoundationValidatedProviderResultEnvelopeV1,
} from './experiment-foundation-provider-result-v1.js';
import {
  ExperimentFoundationLocalProcessErrorV1,
  computeLocalArtifactDigestV1,
  hashLocalProcessPayloadV1,
  localProcessAttemptLabelV1,
  localProcessNamespaceHashV1,
  resolveLocalWorkspacePathV1,
  type MaterializedLocalProcessPayloadV1,
} from './experiment-foundation-local-process-payload-v1-service.js';

export interface LocalProcessTransportInputV1 {
  materialized: MaterializedLocalProcessPayloadV1;
  task_spec: ExperimentFoundationExecutableTrainingTaskSpecV2;
  provider_idempotency_key: string;
  /** Only the first durably fenced submit dispatch may spawn a child process. */
  create_permitted: boolean;
  external_job_ref: LocalProcessExternalJobRefV1 | null;
  /** Optional live writer-lease/epoch fence rechecked immediately before spawn. */
  before_create_job?: () => Promise<void> | void;
}

export type LocalProcessTransportOutcomeV1 = LocalProcessNormalizedOutcomeV1 & {
  billable_time?: { started_at: string; finished_at: string };
};

export type LocalProcessTransportV1 = Pick<
  ExperimentFoundationLocalProcessTransportV1,
  'submit' | 'sync' | 'reconcile' | 'cancel' | 'collect'
>;

export interface LocalProcessCollectSuccessV1 {
  outcome: LocalProcessTransportOutcomeV1 & {
    operation: 'collect';
    provider_stage: 'COMPLETED';
    normalized_state: 'succeeded';
    result_manifest_hash: string;
  };
  validated_result: ExperimentFoundationValidatedProviderResultEnvelopeV1;
}

interface PersistedLocalJobStateV1 {
  schema_version: 'LocalProcessJobState@v1';
  job_id: string;
  label: string;
  payload_hash: string;
  namespace_hash: string;
  pid: number;
  stage: LocalProcessStageV1;
  started_at: string;
  finished_at: string | null;
  exit_code: number | null;
  signal: string | null;
  timeout_seconds: number;
}

interface PersistedLocalExitReceiptV1 {
  schema_version: 'LocalProcessExitReceipt@v1';
  job_id: string;
  exit_code: number | null;
  signal: string | null;
  finished_at: string;
}

/**
 * Surviving detached child supervisor run via process.execPath inside the detached process group.
 * Even if the parent backend exits or restarts before the child finishes, this supervisor atomically
 * writes exit.json on termination so restart reconciliation can verify exit status + result.json.
 */
const DETACHED_EXIT_RECEIPT_SUPERVISOR_JS = [
  'const { spawn } = require("node:child_process");',
  'const { renameSync, writeFileSync } = require("node:fs");',
  'const [exitPath, jobId, execPath, ...execArgs] = process.argv.slice(1);',
  'let settled = false;',
  'function writeReceipt(code, sig) {',
  '  if (settled) return;',
  '  settled = true;',
  '  const payload = JSON.stringify({',
  '    schema_version: "LocalProcessExitReceipt@v1",',
  '    job_id: jobId,',
  '    exit_code: typeof code === "number" ? code : null,',
  '    signal: typeof sig === "string" ? sig : null,',
  '    finished_at: new Date().toISOString(),',
  '  }, null, 2) + "\\n";',
  '  const tmp = exitPath + "." + process.pid + ".tmp";',
  '  try { writeFileSync(tmp, payload, "utf8"); renameSync(tmp, exitPath); } catch {}',
  '}',
  'const child = spawn(execPath, execArgs, { stdio: "inherit" });',
  'for (const sig of ["SIGTERM", "SIGINT"]) {',
  '  process.on(sig, () => { if (child.pid) { try { process.kill(child.pid, sig); } catch {} } });',
  '}',
  'child.once("error", () => { writeReceipt(1, null); process.exit(1); });',
  'child.once("exit", (code, sig) => { writeReceipt(code, sig); process.exit(typeof code === "number" ? code : 1); });',
].join('\n');

const MAX_RESULT_BYTES = 16 * 1024 * 1024;
const ALLOWED_HOST_ENV_KEYS = [
  'PATH',
  'HOME',
  'USER',
  'TMPDIR',
  'TMP',
  'TEMP',
  'LANG',
  'LC_ALL',
  'LC_CTYPE',
  'HF_HOME',
  'HUGGINGFACE_HUB_CACHE',
  'FASTEMBED_CACHE_PATH',
  'OMP_NUM_THREADS',
  'OPENBLAS_NUM_THREADS',
  'MKL_NUM_THREADS',
  'VECLIB_MAXIMUM_THREADS',
  'TOKENIZERS_PARALLELISM',
] as const;

const ajv = new Ajv({ strict: false, removeAdditional: false });
const requestValid = ajv.compile(localProcessRunPayloadV1Schema);
const resultValid = ajv.compile<ExperimentFoundationProviderResultEnvelopeV1>(
  experimentFoundationProviderResultEnvelopeV1Schema,
);

const stageStates: Record<LocalProcessStageV1, LocalProcessNormalizedOutcomeV1['normalized_state']> = {
  PREPARING: 'submitted',
  RUNNING: 'running',
  COMPLETED: 'succeeded',
  CANCELED: 'cancelled',
  ERROR: 'failed',
};

/**
 * Controlled local scientific workload runner.
 * Enforces pre-spawn SHA-256 verification of pinned code & inputs, isolated attempt directories,
 * secret-stripped child environments, one-spawn fencing, durable state.json, and strict result binding.
 */
export class ExperimentFoundationLocalProcessTransportV1 {
  private readonly sent = new Set<string>();
  private readonly activeProcesses = new Map<string, {
    child: ChildProcess;
    timeoutHandle: ReturnType<typeof setTimeout>;
    cancelling: boolean;
  }>();
  private readonly now: () => string;

  constructor(options: { now?: () => string } = {}) {
    this.now = options.now ?? (() => new Date().toISOString());
  }

  async submit(input: LocalProcessTransportInputV1): Promise<LocalProcessTransportOutcomeV1> {
    assertInput(input);
    const existing = this.readStateIfPresent(input);
    if (existing) {
      return this.outcome('submit', input, this.refreshState(input, existing), null);
    }
    if (!input.create_permitted || this.sent.has(input.provider_idempotency_key)) {
      throw recoveryNotFound();
    }

    verifyPinnedLocalArtifacts(input.materialized);

    if (input.before_create_job) {
      await input.before_create_job();
    }
    if (this.sent.has(input.provider_idempotency_key)) {
      throw recoveryNotFound();
    }
    this.sent.add(input.provider_idempotency_key);

    const { run_request: req } = input.materialized;
    const attemptDir = this.attemptDir(input.materialized);
    mkdirSync(req.output_dir, { recursive: true });

    const stdoutPath = path.join(attemptDir, 'stdout.log');
    const stderrPath = path.join(attemptDir, 'stderr.log');
    const stdoutFd = openSync(stdoutPath, 'a');
    const stderrFd = openSync(stderrPath, 'a');

    const childEnv = buildChildEnvironment(req.environment);
    const [executable, ...args] = req.command;
    if (!executable) {
      closeSync(stdoutFd);
      closeSync(stderrFd);
      throw failure('REAL_PROVIDER_PAYLOAD_INVALID', false, 'Local command executable is empty.');
    }

    const jobId = `local_${req.label}`;
    const exitReceiptPath = this.exitReceiptFilePath(attemptDir);
    const startedAt = this.now();
    let child: ChildProcess;
    try {
      child = spawn(
        process.execPath,
        ['-e', DETACHED_EXIT_RECEIPT_SUPERVISOR_JS, '--', exitReceiptPath, jobId, executable, ...args],
        {
          cwd: req.cwd,
          env: childEnv,
          detached: true,
          stdio: ['ignore', stdoutFd, stderrFd],
        },
      );
    } catch (error) {
      closeSync(stdoutFd);
      closeSync(stderrFd);
      throw failure(
        'REAL_PROVIDER_RESPONSE_INVALID',
        false,
        `Failed to spawn local process: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    closeSync(stdoutFd);
    closeSync(stderrFd);

    const pid = child.pid;
    if (!pid || !Number.isSafeInteger(pid)) {
      throw failure('REAL_PROVIDER_RESPONSE_INVALID', false, 'Local process spawn yielded no PID.');
    }

    const initialState: PersistedLocalJobStateV1 = {
      schema_version: 'LocalProcessJobState@v1',
      job_id: jobId,
      label: req.label,
      payload_hash: input.materialized.record.payload_hash,
      namespace_hash: localProcessNamespaceHashV1(input.materialized.namespace),
      pid,
      stage: 'RUNNING',
      started_at: startedAt,
      finished_at: null,
      exit_code: null,
      signal: null,
      timeout_seconds: req.timeoutSeconds,
    };
    this.writeStateAtomic(attemptDir, initialState);

    const timeoutHandle = setTimeout(() => {
      const tracked = this.activeProcesses.get(jobId);
      if (tracked && !tracked.cancelling) {
        tracked.cancelling = true;
        terminateProcessGroup(pid);
      }
    }, req.timeoutSeconds * 1_000);
    timeoutHandle.unref?.();

    const entry = { child, timeoutHandle, cancelling: false };
    this.activeProcesses.set(jobId, entry);

    const finalizeChild = (exitCode: number | null, signal: NodeJS.Signals | null) => {
      clearTimeout(timeoutHandle);
      this.activeProcesses.delete(jobId);
      const current = this.readStateIfPresent(input) ?? initialState;
      if (isTerminalStage(current.stage)) return;
      const finishedAt = this.now();
      const stage: LocalProcessStageV1 = entry.cancelling
        ? 'CANCELED'
        : exitCode === 0 && signal === null
          ? 'COMPLETED'
          : 'ERROR';
      this.writeStateAtomic(attemptDir, {
        ...current,
        stage,
        finished_at: finishedAt,
        exit_code: exitCode,
        signal: signal ?? null,
      });
    };

    child.once('exit', (code, signal) => {
      finalizeChild(code, signal);
    });
    child.once('error', () => {
      finalizeChild(1, null);
    });
    child.unref();

    return this.outcome('submit', input, initialState, null);
  }

  async sync(input: LocalProcessTransportInputV1): Promise<LocalProcessTransportOutcomeV1> {
    assertInput(input);
    const state = this.getExactState(input);
    return this.outcome('sync', input, this.refreshState(input, state), null);
  }

  async reconcile(input: LocalProcessTransportInputV1): Promise<LocalProcessTransportOutcomeV1> {
    assertInput(input);
    const state = input.external_job_ref
      ? this.getExactState(input)
      : this.readStateIfPresent(input);
    if (!state) throw recoveryNotFound();
    return this.outcome('reconcile', input, this.refreshState(input, state), null);
  }

  async cancel(input: LocalProcessTransportInputV1): Promise<LocalProcessTransportOutcomeV1> {
    assertInput(input);
    const state = this.refreshState(input, this.getExactState(input));
    if (isTerminalStage(state.stage)) {
      return this.outcome('cancel', input, state, null);
    }
    const tracked = this.activeProcesses.get(state.job_id);
    if (tracked) {
      tracked.cancelling = true;
      clearTimeout(tracked.timeoutHandle);
    }
    terminateProcessGroup(state.pid);
    await waitForProcessExit(state.pid, 500);
    if (isPidAlive(state.pid)) {
      forceKillProcessGroup(state.pid);
      await waitForProcessExit(state.pid, 300);
    }
    if (isPidAlive(state.pid)) {
      throw failure(
        'REAL_PROVIDER_CLEANUP_UNVERIFIED',
        true,
        'Local process cancellation is not yet verified.',
      );
    }
    this.activeProcesses.delete(state.job_id);
    const canceledState: PersistedLocalJobStateV1 = {
      ...state,
      stage: 'CANCELED',
      finished_at: this.now(),
      signal: state.signal ?? 'SIGTERM',
    };
    this.writeStateAtomic(this.attemptDir(input.materialized), canceledState);
    return this.outcome('cancel', input, canceledState, null);
  }

  async collect(input: LocalProcessTransportInputV1): Promise<LocalProcessCollectSuccessV1> {
    assertInput(input);
    const state = this.refreshState(input, this.getExactState(input));
    if (state.stage !== 'COMPLETED') {
      throw failure(
        'REAL_PROVIDER_RESULT_INVALID',
        false,
        'Local-process collection requires a COMPLETED job.',
      );
    }
    const resultFile = path.join(input.materialized.run_request.output_dir, 'result.json');
    if (!existsSync(resultFile)) {
      throw failure(
        'REAL_PROVIDER_RESULT_READ_FAILED',
        false,
        `Local result file is missing: ${resultFile}`,
      );
    }
    const stat = statSync(resultFile);
    if (!stat.isFile() || stat.size <= 0 || stat.size > MAX_RESULT_BYTES) {
      throw failure(
        'REAL_PROVIDER_RESULT_INVALID',
        false,
        'Local result file is empty or exceeds the maximum permitted size.',
      );
    }
    const rawBytes = readFileSync(resultFile, 'utf8');
    let envelope: unknown;
    try {
      envelope = JSON.parse(rawBytes);
    } catch {
      throw failure('REAL_PROVIDER_RESULT_INVALID', false, 'Local result is not valid JSON.');
    }
    if (!resultValid(envelope)) {
      throw failure(
        'REAL_PROVIDER_RESULT_INVALID',
        false,
        'Local result does not match the canonical envelope schema.',
      );
    }
    let canonical: string;
    try {
      canonical = canonicalizeExperimentV2Json(envelope);
    } catch {
      throw failure(
        'REAL_PROVIDER_RESULT_INVALID',
        false,
        'Local result cannot be represented as canonical JSON.',
      );
    }
    if (canonical !== rawBytes) {
      throw failure(
        'REAL_PROVIDER_RESULT_INVALID',
        false,
        'Local result bytes are not canonical JSON.',
      );
    }

    const expected = {
      ...input.materialized.record.redacted_manifest.source_binding,
      parser_profile_version: input.task_spec.io_snapshot.parser_profile_version,
      parser_profile_hash: input.task_spec.io_snapshot.parser_profile_hash,
    };
    if (Object.entries(expected).some(([key, value]) => envelope[key as keyof typeof envelope] !== value)) {
      throw failure(
        'REAL_PROVIDER_RESULT_BINDING_DRIFT',
        false,
        'Local result exact source binding drifted.',
      );
    }

    // The scientific source verifier permanently uses this canonical record kind.
    const contentHash = controlHash(COLLECTED_RESULT_ENVELOPE_RECORD_KIND_V1, envelope);
    const byteSize = Buffer.byteLength(rawBytes, 'utf8');
    const objectLocator = `local://${input.materialized.run_request.result_path}`;
    const manifestHash = controlHash('LocalProcessCollectedResultManifest', {
      object_locator_hash: controlHash('LocalProcessResultObjectLocator', {
        object_locator: objectLocator,
      }),
      content_hash: contentHash,
      byte_size: byteSize,
      parser_profile_version: input.task_spec.io_snapshot.parser_profile_version,
      parser_profile_hash: input.task_spec.io_snapshot.parser_profile_hash,
      source_binding: input.materialized.record.redacted_manifest.source_binding,
    });

    return {
      outcome: {
        ...this.outcome('collect', input, state, manifestHash),
        operation: 'collect',
        provider_stage: 'COMPLETED',
        normalized_state: 'succeeded',
        result_manifest_hash: manifestHash,
      },
      validated_result: {
        handoff_schema_version: 'ExperimentFoundationValidatedProviderResultEnvelope@v1',
        canonical_envelope_json: rawBytes,
        envelope_content_hash: contentHash,
        envelope_byte_size: byteSize,
      },
    };
  }

  private attemptDir(materialized: MaterializedLocalProcessPayloadV1): string {
    return path.join(materialized.runs_root, 'attempts', materialized.deterministic_label_value);
  }

  private stateFilePath(attemptDir: string): string {
    return path.join(attemptDir, 'state.json');
  }

  private exitReceiptFilePath(attemptDir: string): string {
    return path.join(attemptDir, 'exit.json');
  }

  private readExitReceiptIfPresent(
    attemptDir: string,
    expectedJobId: string,
  ): PersistedLocalExitReceiptV1 | null {
    const file = this.exitReceiptFilePath(attemptDir);
    if (!existsSync(file)) return null;
    try {
      const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
      if (
        !parsed
        || typeof parsed !== 'object'
        || Array.isArray(parsed)
      ) {
        return null;
      }
      const rec = parsed as Record<string, unknown>;
      if (
        rec.schema_version !== 'LocalProcessExitReceipt@v1'
        || rec.job_id !== expectedJobId
        || typeof rec.finished_at !== 'string'
        || !(rec.exit_code === null || typeof rec.exit_code === 'number')
        || !(rec.signal === null || typeof rec.signal === 'string')
      ) {
        return null;
      }
      return {
        schema_version: 'LocalProcessExitReceipt@v1',
        job_id: rec.job_id,
        exit_code: rec.exit_code,
        signal: rec.signal,
        finished_at: rec.finished_at,
      };
    } catch {
      return null;
    }
  }

  private hasValidCanonicalResultEnvelope(input: LocalProcessTransportInputV1): boolean {
    const resultPath = path.join(input.materialized.run_request.output_dir, 'result.json');
    if (!existsSync(resultPath)) return false;
    try {
      const stats = statSync(resultPath);
      if (!stats.isFile() || stats.size > MAX_RESULT_BYTES) return false;
      const rawBytes = readFileSync(resultPath, 'utf8');
      const envelope: unknown = JSON.parse(rawBytes);
      if (!resultValid(envelope)) return false;
      const canonical = canonicalizeExperimentV2Json(envelope);
      if (canonical !== rawBytes) return false;
      const expected = {
        ...input.materialized.record.redacted_manifest.source_binding,
        parser_profile_version: input.task_spec.io_snapshot.parser_profile_version,
        parser_profile_hash: input.task_spec.io_snapshot.parser_profile_hash,
      };
      return !Object.entries(expected).some(
        ([key, value]) => envelope[key as keyof typeof envelope] !== value,
      );
    } catch {
      return false;
    }
  }

  private writeStateAtomic(attemptDir: string, state: PersistedLocalJobStateV1): void {
    mkdirSync(attemptDir, { recursive: true });
    const target = this.stateFilePath(attemptDir);
    const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
    writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
    renameSync(tmp, target);
  }

  private readStateIfPresent(input: LocalProcessTransportInputV1): PersistedLocalJobStateV1 | null {
    const file = this.stateFilePath(this.attemptDir(input.materialized));
    if (!existsSync(file)) return null;
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(file, 'utf8'));
    } catch {
      throw failure('REAL_PROVIDER_RESPONSE_INVALID', false, 'Persisted local job state is unreadable.');
    }
    if (
      !parsed
      || typeof parsed !== 'object'
      || Array.isArray(parsed)
      || (parsed as Record<string, unknown>).schema_version !== 'LocalProcessJobState@v1'
    ) {
      throw failure('REAL_PROVIDER_RESPONSE_INVALID', false, 'Persisted local job state schema drifted.');
    }
    const state = parsed as PersistedLocalJobStateV1;
    if (
      !(LOCAL_PROCESS_STAGES_V1 as readonly string[]).includes(state.stage)
      || state.label !== input.materialized.deterministic_label_value
      || state.payload_hash !== input.materialized.record.payload_hash
      || state.namespace_hash !== localProcessNamespaceHashV1(input.materialized.namespace)
    ) {
      throw failure('REAL_PROVIDER_PAYLOAD_CONFLICT', false, 'Persisted local job state drifted from exact payload.');
    }
    return state;
  }

  private getExactState(input: LocalProcessTransportInputV1): PersistedLocalJobStateV1 {
    const ref = input.external_job_ref;
    if (
      !ref
      || ref.ref_type !== 'local_process_job'
      || ref.namespace_hash !== localProcessNamespaceHashV1(input.materialized.namespace)
    ) {
      throw failure(
        'REAL_PROVIDER_PAYLOAD_CONFLICT',
        false,
        'Local external job reference namespace drifted.',
      );
    }
    const state = this.readStateIfPresent(input);
    if (!state || state.job_id !== ref.job_id) {
      throw failure(
        'REAL_PROVIDER_PAYLOAD_CONFLICT',
        false,
        'Local external job id does not match persisted state.',
      );
    }
    return state;
  }

  private refreshState(
    input: LocalProcessTransportInputV1,
    state: PersistedLocalJobStateV1,
  ): PersistedLocalJobStateV1 {
    if (isTerminalStage(state.stage)) return state;
    if (isPidAlive(state.pid)) return state;
    // Process exited without parent callback updating state (e.g. across backend restart).
    const latest = this.readStateIfPresent(input);
    if (latest && isTerminalStage(latest.stage)) return latest;

    const attemptDir = this.attemptDir(input.materialized);
    const receipt = this.readExitReceiptIfPresent(attemptDir, state.job_id);
    if (receipt) {
      const succeeded =
        receipt.exit_code === 0
        && receipt.signal === null
        && this.hasValidCanonicalResultEnvelope(input);
      const recovered: PersistedLocalJobStateV1 = {
        ...state,
        stage: succeeded ? 'COMPLETED' : 'ERROR',
        finished_at: receipt.finished_at,
        exit_code: receipt.exit_code,
        signal: receipt.signal,
      };
      this.writeStateAtomic(attemptDir, recovered);
      return recovered;
    }

    // No valid exit receipt from surviving supervisor -> fail closed to ERROR.
    const crashed: PersistedLocalJobStateV1 = {
      ...state,
      stage: 'ERROR',
      finished_at: this.now(),
    };
    this.writeStateAtomic(attemptDir, crashed);
    return crashed;
  }

  private outcome(
    operation: LocalProcessNormalizedOutcomeV1['operation'],
    input: LocalProcessTransportInputV1,
    state: PersistedLocalJobStateV1,
    resultHash: string | null,
  ): LocalProcessTransportOutcomeV1 {
    const externalJobRef: LocalProcessExternalJobRefV1 = {
      ref_type: 'local_process_job',
      job_id: state.job_id,
      namespace_hash: state.namespace_hash,
    };
    const content = {
      operation,
      provider_idempotency_key: input.provider_idempotency_key,
      payload_hash: input.materialized.record.payload_hash,
      provider_stage: state.stage,
      normalized_state: stageStates[state.stage],
      external_job_ref: externalJobRef,
      result_manifest_hash: resultHash,
    };
    return {
      outcome_schema_version: 'LocalProcessNormalizedOutcome@v1',
      adapter_identity: LOCAL_PROCESS_ADAPTER_IDENTITY_V1,
      ...content,
      response_hash: controlHash('LocalProcessNormalizedOutcome', content),
      ...(state.finished_at && Date.parse(state.finished_at) >= Date.parse(state.started_at)
        ? { billable_time: { started_at: state.started_at, finished_at: state.finished_at } }
        : {}),
    };
  }
}

function verifyPinnedLocalArtifacts(materialized: MaterializedLocalProcessPayloadV1): void {
  const { run_request: req, workspace_root: workspaceRoot } = materialized;
  const resolvedCode = resolveLocalWorkspacePathV1(
    workspaceRoot,
    path.relative(workspaceRoot, req.code_dir),
  );
  if (resolvedCode !== req.code_dir) {
    throw failure('REAL_PROVIDER_PAYLOAD_CONFLICT', false, 'Pinned code directory drifted.');
  }
  const actualCodeDigest = computeLocalArtifactDigestV1(req.code_dir);
  if (actualCodeDigest !== req.code_digest) {
    throw failure(
      'REAL_PROVIDER_PAYLOAD_CONFLICT',
      false,
      `Pinned code artifact digest mismatch (expected ${req.code_digest}, observed ${actualCodeDigest}).`,
    );
  }
  for (const mount of req.input_mounts) {
    const resolvedInput = resolveLocalWorkspacePathV1(workspaceRoot, mount.relative_path);
    if (resolvedInput !== mount.resolved_dir) {
      throw failure('REAL_PROVIDER_PAYLOAD_CONFLICT', false, `Pinned input mount ${mount.ordinal} path drifted.`);
    }
    const actualInputDigest = computeLocalArtifactDigestV1(mount.resolved_dir);
    if (actualInputDigest !== mount.content_digest) {
      throw failure(
        'REAL_PROVIDER_PAYLOAD_CONFLICT',
        false,
        `Pinned input mount ${mount.ordinal} digest mismatch (expected ${mount.content_digest}, observed ${actualInputDigest}).`,
      );
    }
  }
}

function buildChildEnvironment(payloadEnv: Record<string, string>): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const key of ALLOWED_HOST_ENV_KEYS) {
    const value = process.env[key];
    if (value !== undefined) env[key] = value;
  }
  return { ...env, ...payloadEnv };
}

function assertInput(input: LocalProcessTransportInputV1): void {
  const { materialized: m, task_spec: task } = input;
  const request = m.run_request;
  const source = m.record.redacted_manifest.source_binding;
  if (
    !input.provider_idempotency_key.trim()
    || !requestValid(request)
    || m.deterministic_label_value !== localProcessAttemptLabelV1(input.provider_idempotency_key)
    || request.label !== m.deterministic_label_value
    || m.canonical_payload_bytes !== canonicalizeExperimentV2Json(request)
    || m.record.payload_hash !== hashLocalProcessPayloadV1('LocalProcessRunPayload', request)
    || m.record.payload_byte_size !== Buffer.byteLength(m.canonical_payload_bytes, 'utf8')
    || m.record.payload_byte_size > 65_536
    || m.record.adapter_identity !== LOCAL_PROCESS_ADAPTER_IDENTITY_V1
    || m.record.payload_schema !== LOCAL_PROCESS_PAYLOAD_SCHEMA_V1
    || m.record.execution_mode !== 'real_provider'
    || m.record.provenance !== 'real_provider'
    || m.record.training_task_spec_id !== task.training_task_spec_id
    || m.record.training_task_spec_hash !== task.task_spec_hash
    || source.execution_bundle_revision_id !== task.execution_bundle.execution_bundle_revision_id
    || source.execution_bundle_revision_hash !== task.execution_bundle.content_hash
    || source.training_task_spec_id !== task.training_task_spec_id
    || source.training_task_spec_hash !== task.task_spec_hash
    || m.record.redacted_manifest.namespace_hash !== localProcessNamespaceHashV1(m.namespace)
  ) {
    throw failure(
      'REAL_PROVIDER_PAYLOAD_CONFLICT',
      false,
      'Local-process transport input drifted from the exact materialized TaskSpec.',
    );
  }
}

function isTerminalStage(stage: LocalProcessStageV1): boolean {
  return stage === 'COMPLETED' || stage === 'CANCELED' || stage === 'ERROR';
}

function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

function terminateProcessGroup(pid: number): void {
  try {
    process.kill(-pid, 'SIGTERM');
  } catch {
    try { process.kill(pid, 'SIGTERM'); } catch { /* already gone */ }
  }
}

function forceKillProcessGroup(pid: number): void {
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ }
  }
}

async function waitForProcessExit(pid: number, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!isPidAlive(pid)) return;
    await new Promise<void>((resolve) => { setTimeout(resolve, 25); });
  }
}

function controlHash(recordKind: string, content: unknown): string {
  return serverHashExperimentV2SemanticContent({
    record_kind: recordKind,
    schema_version: 'v1',
    hash_profile: EXPERIMENT_FOUNDATION_REAL_PROVIDER_CONTROL_HASH_PROFILE_V2,
    content,
  });
}

function failure(
  reasonCode: ConstructorParameters<typeof ExperimentFoundationLocalProcessErrorV1>[0],
  retryable: boolean,
  message: string,
): ExperimentFoundationLocalProcessErrorV1 {
  return new ExperimentFoundationLocalProcessErrorV1(reasonCode, retryable, message);
}

function recoveryNotFound(): ExperimentFoundationLocalProcessErrorV1 {
  return failure(
    'REAL_PROVIDER_RECOVERY_NOT_FOUND',
    false,
    'Local-process job was not found and creation is fenced.',
  );
}
