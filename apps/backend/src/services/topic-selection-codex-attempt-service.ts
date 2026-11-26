import { randomUUID } from 'node:crypto';
import {
  NATIVE_CODEX_CLAIM_DISPOSITIONS,
  type NativeCodexClaimDisposition,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-workspace-contracts';
import type { TopicSelectionArtifactRefRecord } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';
import { AppError } from '../errors/app-error.js';
import type { TopicSelectionControlPlaneService } from './topic-selection-control-plane-service.js';
import type { TopicSelectionCodexCliRunOutcome } from './topic-selection-codex-cli-runner-service.js';
import { canonicalHash } from './topic-selection-v1b-harness-authority-hash.js';

type AttemptIdentity = {
  workspace_id: string | null;
  title_card_id: string | null;
  workflow_run_id: string;
  node_id: string;
  invocation_attempt_id: string;
  request_hash: string;
};

/** Claim before external work. An unfinished claim is ambiguous and must never auto-retry. */
export async function executeClaimedCodexAttempt(
  controlPlane: TopicSelectionControlPlaneService,
  identity: AttemptIdentity,
  execute: () => Promise<TopicSelectionCodexCliRunOutcome>,
): Promise<TopicSelectionCodexCliRunOutcome> {
  const key = `codex-attempt:${canonicalHash({ ...identity, request_hash: null })}`;
  const assertRecord = (record: TopicSelectionArtifactRefRecord) => {
    if (record.artifact_kind !== 'diagnostic' || !record.payload
      || record.checksum !== canonicalHash(record.payload)
      || record.workflow_run_id !== identity.workflow_run_id
      || (record.title_card_id ?? null) !== identity.title_card_id
      || record.payload.identity_hash !== canonicalHash(identity)) {
      throw new AppError(409, 'VERSION_CONFLICT', 'Codex attempt identity/input differs from the persisted attempt.');
    }
  };
  const readOutcomeFor = async (claimKey: string): Promise<TopicSelectionCodexCliRunOutcome | null> => {
    const record = await controlPlane.getArtifactRefByStableKey(`${claimKey}:outcome`);
    if (!record) return null;
    assertRecord(record);
    const outcome = record.payload?.outcome as TopicSelectionCodexCliRunOutcome | undefined;
    if (record.payload?.schema_version !== 'TopicSelectionCodexAttemptOutcome@v1'
      || !outcome || !['succeeded', 'failed'].includes(outcome.status)
      || !Array.isArray(outcome.trace_events)) {
      throw new AppError(409, 'VERSION_CONFLICT', 'Codex attempt terminal record is invalid.');
    }
    return outcome;
  };
  const readDispositionFor = async (claimKey: string): Promise<TopicSelectionArtifactRefRecord | null> => {
    const dispositionRecord = await controlPlane.getArtifactRefByStableKey(`${claimKey}:disposition`);
    if (!dispositionRecord) return null;
    if (
      dispositionRecord.artifact_kind !== 'diagnostic'
      || !dispositionRecord.payload
      || dispositionRecord.checksum !== canonicalHash(dispositionRecord.payload)
      || dispositionRecord.workflow_run_id !== identity.workflow_run_id
      || (dispositionRecord.title_card_id ?? null) !== identity.title_card_id
      || dispositionRecord.payload.schema_version !== 'TopicSelectionCodexAttemptDisposition@v1'
      || dispositionRecord.payload.claim_stable_key !== claimKey
      || dispositionRecord.payload.identity_hash !== canonicalHash(identity)
    ) {
      throw new AppError(409, 'VERSION_CONFLICT', 'Codex attempt disposition record is invalid or mismatched.');
    }
    return dispositionRecord;
  };

  const executeOnNewKey = async (
    claimKey: string,
    extraClaimFields: Record<string, unknown> = {},
  ): Promise<TopicSelectionCodexCliRunOutcome> => {
    const outKey = `${claimKey}:outcome`;
    const owner = randomUUID();
    const claim = {
      schema_version: 'TopicSelectionCodexAttemptClaim@v1',
      identity_hash: canonicalHash(identity),
      node_id: identity.node_id,
      invocation_attempt_id: identity.invocation_attempt_id,
      owner,
      ...extraClaimFields,
    };
    const scope = {
      workspace_id: identity.workspace_id, title_card_id: identity.title_card_id,
      workflow_run_id: identity.workflow_run_id,
      artifact_kind: 'diagnostic' as const, storage_kind: 'inline' as const, created_by: 'system' as const,
    };
    try {
      const persisted = await controlPlane.recordArtifactRef({
        ...scope, stable_key: claimKey, payload: claim, checksum: canonicalHash(claim),
      });
      if (persisted.payload?.owner !== owner) throw new Error('Attempt claim belongs to another owner.');
    } catch (error) {
      // The unique stable key arbitrates concurrent callers in both relational and memory repositories.
      const winner = await controlPlane.getArtifactRefByStableKey(claimKey);
      if (!winner) throw error;
      assertRecord(winner);
      const outcome = await readOutcomeFor(claimKey);
      if (outcome) return outcome;
      throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Codex attempt is already claimed; no duplicate execution was started.');
    }
    const outcome = await execute();
    const terminal = {
      schema_version: 'TopicSelectionCodexAttemptOutcome@v1',
      identity_hash: canonicalHash(identity),
      node_id: identity.node_id,
      invocation_attempt_id: identity.invocation_attempt_id,
      owner,
      outcome,
    };
    await controlPlane.recordArtifactRef({
      ...scope, stable_key: outKey, payload: terminal, checksum: canonicalHash(terminal),
    });
    return outcome;
  };

  // R7-P2-7: Walk the retry lineage iteratively so reconciliation dispositions written against
  // an interrupted retry claim (`<key>:retry:<hash>:disposition`) are honored cleanly.
  const MAX_RETRY_DEPTH = 16;
  let currentKey = key;
  let extraClaimFields: Record<string, unknown> = {};

  for (let depth = 0; depth <= MAX_RETRY_DEPTH; depth += 1) {
    const existing = await controlPlane.getArtifactRefByStableKey(currentKey);
    if (!existing) {
      return executeOnNewKey(currentKey, extraClaimFields);
    }
    assertRecord(existing);
    const outcome = await readOutcomeFor(currentKey);
    if (outcome) {
      return outcome;
    }

    const dispositionRecord = await readDispositionFor(currentKey);
    if (!dispositionRecord) {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        depth === 0
          ? 'Codex attempt is in progress or interrupted; retry requires an explicit new attempt identity.'
          : 'Codex retry attempt is already claimed; reconciliation disposition is required before another retry.',
      );
    }
    const rawDisposition = dispositionRecord.payload?.disposition;
    if (
      typeof rawDisposition !== 'string'
      || !(NATIVE_CODEX_CLAIM_DISPOSITIONS as readonly string[]).includes(rawDisposition)
    ) {
      throw new AppError(
        409,
        'VERSION_CONFLICT',
        `Codex attempt disposition "${String(rawDisposition)}" is not supported by the executor.`,
      );
    }
    const disposition = rawDisposition as NativeCodexClaimDisposition;
    if (disposition === 'mark_completed') {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        'Codex attempt was reconciled as externally completed; no duplicate execution was started.',
      );
    }
    if (disposition === 'mark_failed_terminal') {
      throw new AppError(
        409,
        'GATE_CONSTRAINT_FAILED',
        'Codex attempt was reconciled as terminally failed; explicit new attempt identity is required.',
      );
    }
    if (disposition === 'allow_retry') {
      if (depth === MAX_RETRY_DEPTH) {
        throw new AppError(
          409,
          'GATE_CONSTRAINT_FAILED',
          'Codex attempt exceeded maximum authorized retry lineage depth.',
        );
      }
      const retrySuffix = canonicalHash({
        disposition_artifact_id: dispositionRecord.artifact_ref_id,
        disposition_checksum: dispositionRecord.checksum,
      }).slice(0, 24);
      currentKey = `${currentKey}:retry:${retrySuffix}`;
      extraClaimFields = {
        authorized_by_disposition_id: dispositionRecord.artifact_ref_id,
        supersedes_claim_artifact_id: existing.artifact_ref_id,
      };
    }
  }

  throw new AppError(
    409,
    'GATE_CONSTRAINT_FAILED',
    'Codex attempt exceeded maximum authorized retry lineage depth.',
  );
}
