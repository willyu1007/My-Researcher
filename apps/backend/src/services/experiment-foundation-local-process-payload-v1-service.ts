import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { Ajv } from 'ajv';
import {
  LOCAL_PROCESS_ADAPTER_IDENTITY_V1,
  LOCAL_PROCESS_PAYLOAD_SCHEMA_V1,
  LOCAL_PROCESS_PROFILE_SCHEMA_V1,
  localProcessRealProviderProfileV1Schema,
  localProcessRunPayloadV1Schema,
  type LocalProcessInputMountV1,
  type LocalProcessRealProviderProfileV1,
  type LocalProcessRedactedManifestV1,
  type LocalProcessRunPayloadV1,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-local-process-provider-v1-contracts';
import {
  EXPERIMENT_FOUNDATION_REAL_PROVIDER_PAYLOAD_HASH_PROFILE_V2,
  type ExperimentFoundationExecutableTrainingTaskSpecV2,
  type ExperimentFoundationExecutionBundleRevisionV2,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-real-provider-v2-contracts';
import type {
  ExperimentFoundationRunCellV2,
  ExperimentFoundationRunV2,
  ExperimentFoundationV2ChecksumManifestSnapshotV1,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-v2-contracts';
import {
  canonicalizeExperimentV2Json,
  serverHashExperimentFoundationExecutionBundleRevisionV2,
  serverHashExperimentV2SemanticContent,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-v2-canonical-hash';
import type { ExperimentFoundationProviderPayloadV2Record } from '../repositories/experiment-foundation-execution-v2.repository.js';
import { assertBundleContent } from './experiment-foundation-execution-bundle-v2-service.js';

export type LocalProcessErrorReasonCodeV1 =
  | 'REAL_PROVIDER_PAYLOAD_INVALID'
  | 'REAL_PROVIDER_PAYLOAD_CONFLICT'
  | 'REAL_PROVIDER_RECOVERY_NOT_FOUND'
  | 'REAL_PROVIDER_RESPONSE_INVALID'
  | 'REAL_PROVIDER_STATUS_UNKNOWN'
  | 'REAL_PROVIDER_CLEANUP_UNVERIFIED'
  | 'REAL_PROVIDER_RESULT_READ_FAILED'
  | 'REAL_PROVIDER_RESULT_INVALID'
  | 'REAL_PROVIDER_RESULT_BINDING_DRIFT';

export class ExperimentFoundationLocalProcessErrorV1 extends Error {
  constructor(
    public readonly reasonCode: LocalProcessErrorReasonCodeV1,
    public readonly retryable: boolean,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'ExperimentFoundationLocalProcessErrorV1';
  }
}

export interface LocalProcessPayloadPrerequisiteV1 {
  run: ExperimentFoundationRunV2;
  run_cell: ExperimentFoundationRunCellV2;
  task_spec: ExperimentFoundationExecutableTrainingTaskSpecV2;
  execution_bundle_revision: ExperimentFoundationExecutionBundleRevisionV2;
  provider_idempotency_key: string;
}

export interface MaterializedLocalProcessPayloadV1 {
  record: Omit<ExperimentFoundationProviderPayloadV2Record, 'id' | 'created_at' | 'redacted_manifest'> & {
    payload_schema: typeof LOCAL_PROCESS_PAYLOAD_SCHEMA_V1;
    adapter_identity: typeof LOCAL_PROCESS_ADAPTER_IDENTITY_V1;
    execution_mode: 'real_provider';
    provenance: 'real_provider';
    provider_profile_version: typeof LOCAL_PROCESS_PROFILE_SCHEMA_V1;
    redacted_manifest: LocalProcessRedactedManifestV1;
  };
  run_request: LocalProcessRunPayloadV1;
  canonical_payload_bytes: string;
  namespace: string;
  workspace_root: string;
  runs_root: string;
  deterministic_label_value: string;
}

const IGNORED_DIRECTORY_NAMES = new Set(['__pycache__', '.venv', '.git', '.pytest_cache']);
const IGNORED_FILE_NAMES = new Set(['.DS_Store']);

const ajv = new Ajv({ strict: false, allErrors: true, removeAdditional: false });
const profileValid = ajv.compile<LocalProcessRealProviderProfileV1>(localProcessRealProviderProfileV1Schema);
const requestValid = ajv.compile<LocalProcessRunPayloadV1>(localProcessRunPayloadV1Schema);

/** Resolve a workspace-relative path safely inside workspaceRoot without traversal or symlink escape. */
export function resolveLocalWorkspacePathV1(workspaceRoot: string, relativePath: string): string {
  if (!path.isAbsolute(workspaceRoot)) {
    throw invalid('Local workspace root must be an absolute path.');
  }
  if (!relativePath || path.isAbsolute(relativePath) || relativePath.includes('\0')) {
    throw invalid('Local artifact relative_path must be a non-empty relative path.');
  }
  const normalizedRoot = path.resolve(workspaceRoot);
  const resolved = path.resolve(normalizedRoot, relativePath);
  if (resolved === normalizedRoot || !resolved.startsWith(`${normalizedRoot}${path.sep}`)) {
    throw invalid('Local artifact path escaped the authorized workspace root.');
  }
  if (existsSync(normalizedRoot) && existsSync(resolved)) {
    const realRoot = realpathSync(normalizedRoot);
    const realTarget = realpathSync(resolved);
    if (realTarget !== realRoot && !realTarget.startsWith(`${realRoot}${path.sep}`)) {
      throw invalid('Local artifact realpath escaped the authorized workspace root.');
    }
  }
  return resolved;
}

/** Deterministic SHA-256 checksum manifest over a local file or directory tree. */
export function computeLocalChecksumManifestV1(
  absolutePath: string,
): ExperimentFoundationV2ChecksumManifestSnapshotV1 {
  if (!existsSync(absolutePath)) {
    throw new ExperimentFoundationLocalProcessErrorV1(
      'REAL_PROVIDER_PAYLOAD_CONFLICT',
      false,
      `Pinned local artifact path does not exist: ${absolutePath}`,
    );
  }
  const realRoot = realpathSync(absolutePath);
  const rootStat = lstatSync(realRoot);
  const entries: ExperimentFoundationV2ChecksumManifestSnapshotV1['entries'] = [];

  if (rootStat.isFile()) {
    const bytes = readFileSync(realRoot);
    entries.push({
      path: path.basename(realRoot),
      byte_size: bytes.byteLength,
      checksum: createHash('sha256').update(bytes).digest('hex'),
    });
  } else if (rootStat.isDirectory()) {
    const walk = (currentDir: string, relPrefix: string): void => {
      const names = readdirSync(currentDir).sort((left, right) => (left < right ? -1 : left > right ? 1 : 0));
      for (const name of names) {
        if (IGNORED_FILE_NAMES.has(name) || IGNORED_DIRECTORY_NAMES.has(name) || name.endsWith('.pyc')) {
          continue;
        }
        const childPath = path.join(currentDir, name);
        const childStat = lstatSync(childPath);
        if (childStat.isSymbolicLink()) {
          const realChild = realpathSync(childPath);
          if (!realChild.startsWith(`${realRoot}${path.sep}`)) {
            throw new ExperimentFoundationLocalProcessErrorV1(
              'REAL_PROVIDER_PAYLOAD_CONFLICT',
              false,
              `Local artifact symlink escaped pinned root: ${childPath}`,
            );
          }
          const targetStat = lstatSync(realChild);
          const relPosix = relPrefix ? `${relPrefix}/${name}` : name;
          if (targetStat.isDirectory()) {
            walk(realChild, relPosix);
          } else if (targetStat.isFile()) {
            const bytes = readFileSync(realChild);
            entries.push({
              path: relPosix,
              byte_size: bytes.byteLength,
              checksum: createHash('sha256').update(bytes).digest('hex'),
            });
          }
          continue;
        }
        const relPosix = relPrefix ? `${relPrefix}/${name}` : name;
        if (childStat.isDirectory()) {
          walk(childPath, relPosix);
        } else if (childStat.isFile()) {
          const bytes = readFileSync(childPath);
          entries.push({
            path: relPosix,
            byte_size: bytes.byteLength,
            checksum: createHash('sha256').update(bytes).digest('hex'),
          });
        }
      }
    };
    walk(realRoot, '');
  } else {
    throw new ExperimentFoundationLocalProcessErrorV1(
      'REAL_PROVIDER_PAYLOAD_CONFLICT',
      false,
      `Pinned local artifact must be a regular file or directory: ${absolutePath}`,
    );
  }

  if (entries.length === 0) {
    throw new ExperimentFoundationLocalProcessErrorV1(
      'REAL_PROVIDER_PAYLOAD_CONFLICT',
      false,
      `Pinned local artifact directory is empty: ${absolutePath}`,
    );
  }

  return localChecksumManifestFromEntriesV1(entries);
}

/** Use the same ordered file manifest for immutable templates and local payload checks. */
export function localChecksumManifestFromEntriesV1(
  entries: ExperimentFoundationV2ChecksumManifestSnapshotV1['entries'],
): ExperimentFoundationV2ChecksumManifestSnapshotV1 {
  const aggregateChecksum = createHash('sha256')
    .update(canonicalizeExperimentV2Json(entries))
    .digest('hex');

  return {
    manifest_version: 'v1',
    algorithm: 'sha256',
    entries,
    aggregate_checksum: aggregateChecksum,
  };
}

export function computeLocalArtifactDigestV1(absolutePath: string): string {
  return `sha256:${computeLocalChecksumManifestV1(absolutePath).aggregate_checksum}`;
}

export class ExperimentFoundationLocalProcessPayloadV1Service {
  materialize(
    input: LocalProcessPayloadPrerequisiteV1,
    profile: LocalProcessRealProviderProfileV1,
  ): MaterializedLocalProcessPayloadV1 {
    const { run, run_cell: cell, task_spec: task, execution_bundle_revision: bundle } = input;
    const content = bundle.revision_content;
    assertBundleContent(content);
    if (
      content.execution_bundle_schema_version !== 'v4'
      || bundle.schema_version !== 'v4'
      || serverHashExperimentFoundationExecutionBundleRevisionV2(content) !== bundle.content_hash
      || !profileValid(profile)
      || (task.resource_snapshot.execution_flavor ?? 'local-cpu') !== profile.flavor
      || task.retry_snapshot.timeout_seconds !== profile.timeout_seconds
    ) {
      throw invalid('Local-process profile, flavor, timeout, or frozen v4 bundle is invalid.');
    }
    if (
      cell.run_id !== run.run_id
      || cell.training_task_spec_id !== task.training_task_spec_id
      || cell.training_task_spec_hash !== task.task_spec_hash
      || cell.external_pi_cell_id !== task.external_pi_cell_id
      || cell.external_pi_cell_hash !== task.external_pi_cell_hash
      || task.external_pi_work_order_revision_id !== run.external_pi_work_order_revision_id
      || task.external_pi_work_order_revision_hash !== run.external_pi_work_order_revision_hash
      || !isDeepStrictEqual(task.execution_bundle, {
        execution_bundle_id: bundle.execution_bundle_id,
        execution_bundle_revision_id: bundle.execution_bundle_revision_id,
        revision_sequence: bundle.revision_sequence,
        content_hash: bundle.content_hash,
      })
      || input.provider_idempotency_key.trim().length === 0
    ) {
      throw invalid('Local-process payload prerequisite exact lineage drifted.');
    }
    if (
      !isDeepStrictEqual(task.command_snapshot, {
        command: content.entrypoint,
        arguments: [...content.arguments, `--cell-key=${cell.cell_key}`],
      })
      || !isDeepStrictEqual(
        task.io_snapshot.input_mirror_ordinals,
        content.inputs.map((part) => part.ordinal),
      )
      || content.output_contract.result_object_name !== 'result.json'
      || task.io_snapshot.scientific_result_schema_version
        !== content.output_contract.scientific_result_schema_version
      || task.io_snapshot.scientific_result_schema_hash
        !== content.output_contract.scientific_result_schema_hash
      || Object.entries(content.output_contract).some(([key, value]) => (
        task.io_snapshot[key as keyof typeof task.io_snapshot] !== value
      ))
    ) {
      throw invalid('Local-process TaskSpec command or output contract drifted from its exact bundle.');
    }
    const command = [task.command_snapshot.command, ...task.command_snapshot.arguments];
    if (command.some((arg) => arg.includes('\0'))) {
      throw invalid('Local-process command contains an invalid NUL byte.');
    }

    const codeDir = resolveLocalWorkspacePathV1(
      profile.workspace_root,
      content.code_artifact.relative_path,
    );
    const inputMounts: LocalProcessInputMountV1[] = content.inputs.map((part) => ({
      ordinal: part.ordinal,
      relative_path: part.relative_path,
      resolved_dir: resolveLocalWorkspacePathV1(profile.workspace_root, part.relative_path),
      content_digest: part.content_digest,
      pin_digest: part.pin_digest,
    }));

    const source = {
      execution_bundle_revision_id: bundle.execution_bundle_revision_id,
      execution_bundle_revision_hash: bundle.content_hash,
      run_id: run.run_id,
      run_manifest_hash: run.run_manifest_hash,
      run_cell_id: cell.run_cell_id,
      cell_key: cell.cell_key,
      training_task_spec_id: task.training_task_spec_id,
      training_task_spec_hash: task.task_spec_hash,
    };
    const label = localProcessAttemptLabelV1(input.provider_idempotency_key);
    const outputDir = path.join(path.resolve(profile.runs_root), 'attempts', label, 'output');
    const resultPath = `attempts/${label}/result.json`;

    const environment: Record<string, string> = {
      EXPERIMENT_FOUNDATION_SOURCE_BINDING_JSON: canonicalizeExperimentV2Json({
        result_envelope_schema: task.io_snapshot.result_envelope_schema,
        ...source,
        parser_profile_version: task.io_snapshot.parser_profile_version,
        parser_profile_hash: task.io_snapshot.parser_profile_hash,
      }),
      EXPERIMENT_FOUNDATION_CODE_DIR: codeDir,
      EXPERIMENT_FOUNDATION_OUTPUT_DIR: outputDir,
      EXPERIMENT_FOUNDATION_PYTHON: profile.python_executable,
    };
    for (const mount of inputMounts) {
      environment[`EXPERIMENT_FOUNDATION_INPUT_${mount.ordinal}_DIR`] = mount.resolved_dir;
    }

    const request: LocalProcessRunPayloadV1 = {
      command,
      cwd: codeDir,
      environment,
      flavor: profile.flavor,
      timeoutSeconds: profile.timeout_seconds,
      attempts: 1,
      label,
      code_dir: codeDir,
      code_digest: content.code_artifact.content_digest,
      code_pin_digest: content.code_artifact.pin_digest,
      input_mounts: inputMounts,
      output_dir: outputDir,
      result_path: resultPath,
    };
    if (!requestValid(request)) {
      throw invalid('Local-process run payload failed its exact schema.');
    }
    const canonical = canonicalizeExperimentV2Json(request);
    const byteSize = Buffer.byteLength(canonical, 'utf8');
    if (byteSize > 65_536) {
      throw invalid('Local-process run payload exceeds the exact byte-size ceiling.');
    }

    const manifest: LocalProcessRedactedManifestV1 = {
      manifest_schema_version: 'v1',
      payload_schema: LOCAL_PROCESS_PAYLOAD_SCHEMA_V1,
      adapter_identity: LOCAL_PROCESS_ADAPTER_IDENTITY_V1,
      provider_profile_version: LOCAL_PROCESS_PROFILE_SCHEMA_V1,
      source_binding: source,
      request_summary: {
        command_hash: hashLocalProcessPayloadV1('LocalProcessCommand', request.command),
        environment_hash: hashLocalProcessPayloadV1('LocalProcessEnvironment', environment),
        input_count: inputMounts.length,
        attempts: 1,
      },
      profile_hash: hashLocalProcessPayloadV1('LocalProcessRealProviderProfile', profile),
      namespace_hash: localProcessNamespaceHashV1(profile.namespace),
      flavor: profile.flavor,
      timeout_seconds: profile.timeout_seconds,
      label_value: label,
      code_pin_digest: content.code_artifact.pin_digest,
      input_pin_digests: inputMounts.map((mount) => mount.pin_digest),
      result_path: resultPath,
    };

    return {
      record: {
        materialization_key: hashLocalProcessPayloadV1(
          'LocalProcessProviderPayloadMaterialization',
          manifest,
        ),
        run_id: run.run_id,
        run_manifest_hash: run.run_manifest_hash,
        run_cell_id: cell.run_cell_id,
        cell_key: cell.cell_key,
        training_task_spec_id: task.training_task_spec_id,
        training_task_spec_hash: task.task_spec_hash,
        payload_schema: LOCAL_PROCESS_PAYLOAD_SCHEMA_V1,
        adapter_identity: LOCAL_PROCESS_ADAPTER_IDENTITY_V1,
        execution_mode: 'real_provider',
        provenance: 'real_provider',
        provider_profile_version: LOCAL_PROCESS_PROFILE_SCHEMA_V1,
        redacted_manifest: manifest,
        payload_hash: hashLocalProcessPayloadV1('LocalProcessRunPayload', request),
        payload_byte_size: byteSize,
      },
      run_request: request,
      canonical_payload_bytes: canonical,
      namespace: profile.namespace,
      workspace_root: path.resolve(profile.workspace_root),
      runs_root: path.resolve(profile.runs_root),
      deterministic_label_value: label,
    };
  }

  rematerializeAndVerify(
    input: LocalProcessPayloadPrerequisiteV1,
    profile: LocalProcessRealProviderProfileV1,
    persisted: ExperimentFoundationProviderPayloadV2Record,
  ): MaterializedLocalProcessPayloadV1 {
    const materialized = this.materialize(input, profile);
    const { id: _id, created_at: _created, ...record } = persisted;
    if (!isDeepStrictEqual(materialized.record, record)) {
      throw new ExperimentFoundationLocalProcessErrorV1(
        'REAL_PROVIDER_PAYLOAD_CONFLICT',
        false,
        'Persisted local-process ProviderPayload drifted from exact rematerialization.',
      );
    }
    return materialized;
  }
}

export function hashLocalProcessPayloadV1(recordKind: string, content: unknown): string {
  return serverHashExperimentV2SemanticContent({
    record_kind: recordKind,
    schema_version: 'v1',
    hash_profile: EXPERIMENT_FOUNDATION_REAL_PROVIDER_PAYLOAD_HASH_PROFILE_V2,
    content,
  });
}

export function localProcessAttemptLabelV1(key: string): string {
  return hashLocalProcessPayloadV1('LocalProcessAttemptLabel', {
    provider_idempotency_key: key,
  }).slice(7, 39);
}

export function localProcessNamespaceHashV1(namespace: string): string {
  return hashLocalProcessPayloadV1('LocalProcessNamespace', { namespace });
}

function invalid(message: string): ExperimentFoundationLocalProcessErrorV1 {
  return new ExperimentFoundationLocalProcessErrorV1('REAL_PROVIDER_PAYLOAD_INVALID', false, message);
}
