import {
  CP4_MANUSCRIPT_COLD_READ_CHECK_TO_WRITING_LEAF,
  type AuditCheckpointCheckEntry,
  type AuditCheckpointKind,
  type AuditCheckpointRecord,
  type Cp4ManuscriptColdReadCheckCode,
  type WritingAuditLeafKey,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-audit-checkpoint-contracts';
import type { PaperImplementationWritingEntryPacket } from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-result-claim-dossier-contracts';
import type {
  PaperWorkspaceActiveGateSummary,
  PaperWorkspaceAuditCheckpointKindSummary,
  PaperWorkspaceAuditCheckpointsSummary,
  PaperWorkspaceLeafAuthority,
  PaperWorkspaceLeafStatus,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-workspace-contracts';

import { readScientificWritingDelivery } from './paper-implementation-writing-delivery-service.js';
import { selectNewestCurrentWritingPacket } from './paper-workspace-experiment-projection.js';

export interface WritingLeafAuditOverride {
  leaf_key: WritingAuditLeafKey;
  status: PaperWorkspaceLeafStatus;
  authority: PaperWorkspaceLeafAuthority;
  detail: string | null;
  checkpoint_id: string;
}

export interface PaperWorkspaceAuditCheckpointProjectionResult {
  summary: PaperWorkspaceAuditCheckpointsSummary;
  writingLeafOverrides: Map<string, WritingLeafAuditOverride>;
  pendingSignOffGate: PaperWorkspaceActiveGateSummary | null;
}

function normalizeSha256(value: string): string {
  const trimmed = value.trim().toLowerCase();
  return trimmed.startsWith('sha256:') ? trimmed : `sha256:${trimmed}`;
}

function compareDesc(left: AuditCheckpointRecord, right: AuditCheckpointRecord): number {
  const bySeq = (right.append_sequence ?? 0) - (left.append_sequence ?? 0);
  if (bySeq !== 0) return bySeq;
  const byTime = right.created_at.localeCompare(left.created_at);
  if (byTime !== 0) return byTime;
  return right.audit_checkpoint_id.localeCompare(left.audit_checkpoint_id);
}

function emptyKindSummary(
  checkpointKind: AuditCheckpointKind,
): PaperWorkspaceAuditCheckpointKindSummary {
  return {
    checkpoint_kind: checkpointKind,
    status: 'not_recorded',
    latest_checkpoint_id: null,
    latest_record_content_hash: null,
    machine_verdict: null,
    primary_subject_digest: null,
    confirmation_record_id: null,
    signed_off_at: null,
    passed_check_count: 0,
    failed_blocking_check_count: 0,
    failed_warning_check_count: 0,
  };
}

function countChecks(checks: readonly AuditCheckpointCheckEntry[]): {
  passed: number;
  failedBlocking: number;
  failedWarning: number;
} {
  let passed = 0;
  let failedBlocking = 0;
  let failedWarning = 0;
  for (const check of checks) {
    if (check.status === 'passed') {
      passed += 1;
    } else if (check.status === 'failed') {
      if (check.blocking) {
        failedBlocking += 1;
      } else {
        failedWarning += 1;
      }
    }
  }
  return { passed, failedBlocking, failedWarning };
}

function summarizeSingleCheckpointKind(
  checkpointKind: 'data_vocab' | 'theory_proof',
  latest: AuditCheckpointRecord | null,
): PaperWorkspaceAuditCheckpointKindSummary {
  if (!latest) {
    return emptyKindSummary(checkpointKind);
  }
  const counts = countChecks(latest.checks);
  const status: PaperWorkspaceAuditCheckpointKindSummary['status'] =
    latest.machine_verdict === 'blocked'
      ? 'blocked'
      : latest.confirmation_record_id
        ? 'signed_off'
        : 'waiting_human';
  return {
    checkpoint_kind: checkpointKind,
    status,
    latest_checkpoint_id: latest.audit_checkpoint_id,
    latest_record_content_hash: latest.record_content_hash,
    machine_verdict: latest.machine_verdict,
    primary_subject_digest: latest.primary_subject_digest,
    confirmation_record_id: latest.confirmation_record_id,
    signed_off_at: latest.signed_off_at,
    passed_check_count: counts.passed,
    failed_blocking_check_count: counts.failedBlocking,
    failed_warning_check_count: counts.failedWarning,
  };
}

function buildSignOffGate(checkpoint: AuditCheckpointRecord): PaperWorkspaceActiveGateSummary {
  const label =
    checkpoint.checkpoint_kind === 'data_vocab'
      ? 'CP-1 数据与词表审计签收'
      : checkpoint.checkpoint_kind === 'theory_proof'
        ? 'CP-2 理论证明审计签收'
        : 'CP-4 成稿冷读审计签收';
  return {
    gate_kind: 'audit_checkpoint_signoff',
    label,
    checkpoint_id: checkpoint.audit_checkpoint_id,
    checkpoint_snapshot_hash: checkpoint.record_content_hash,
    workflow_run_id: null,
    option_set_id: null,
    implementation_project_id: checkpoint.implementation_project_id,
    validation_cycle_id: checkpoint.validation_cycle_id,
    requires_rematerialize: false,
    allowed_actions: ['sign_off'],
    summary: checkpoint.summary,
  };
}

function isCanonicalCp4CheckCode(code: string): code is Cp4ManuscriptColdReadCheckCode {
  return Object.prototype.hasOwnProperty.call(
    CP4_MANUSCRIPT_COLD_READ_CHECK_TO_WRITING_LEAF,
    code,
  );
}

/**
 * Pure projection helper for CP-1/CP-2/CP-4 audit checkpoints and per-leaf
 * Writing progress promotion/invalidation.
 *
 * Key invariants:
 * - Zero audit checkpoints leave every `w_local_*` leaf `todo` / `local_unmanaged`.
 * - CP-4 promotion requires BOTH `packet_status === 'current'` AND an exact
 *   verified `readScientificWritingDelivery(packet).content_hash` match.
 * - Multi-round CP-4 aggregation anchors strictly to the latest CP-4 record's
 *   `primary_subject_digest`; any earlier record with a different manuscript
 *   digest is automatically invalidated.
 * - Blocked checkpoints (`machine_verdict === 'blocked'`) are never signable:
 *   sibling passing checks on a blocked checkpoint project as `active` (never
 *   `waiting_human`), and `pendingSignOffGate` is never emitted for blocked records.
 */
export function buildPaperWorkspaceAuditCheckpointProjection(input: {
  records: readonly AuditCheckpointRecord[];
  activeValidationCycleId: string | null;
  activePreparationId: string | null;
  writingPackets: readonly PaperImplementationWritingEntryPacket[];
}): PaperWorkspaceAuditCheckpointProjectionResult {
  const sortedDesc = [...input.records].sort(compareDesc);

  // CP-1: scope strictly to the active preparation or active validation cycle; never
  // reactivate checkpoints from excluded (superseded/aborted) cycles when neither is active.
  const cp1Candidates = sortedDesc.filter((record) => {
    if (record.checkpoint_kind !== 'data_vocab') return false;
    if (input.activePreparationId) {
      return record.preparation_id === input.activePreparationId;
    }
    if (input.activeValidationCycleId) {
      return record.validation_cycle_id === input.activeValidationCycleId;
    }
    return false;
  });
  const latestCp1 = cp1Candidates[0] ?? null;
  const cp1Summary = summarizeSingleCheckpointKind('data_vocab', latestCp1);

  // CP-2: optional; scope to the active cycle or genuinely project-level (null cycle)
  // records so checkpoints from excluded cycles never become the active workspace gate.
  const cp2Candidates = sortedDesc.filter((record) => {
    if (record.checkpoint_kind !== 'theory_proof') return false;
    if (input.activeValidationCycleId) {
      return (
        record.validation_cycle_id === input.activeValidationCycleId
        || record.validation_cycle_id === null
      );
    }
    return record.validation_cycle_id === null;
  });
  const latestCp2 = cp2Candidates[0] ?? null;
  const cp2Summary = summarizeSingleCheckpointKind('theory_proof', latestCp2);

  // CP-4: strictly require the newest `current` WritingEntryPacket (independent of list
  // order) with verified scientific delivery hash.
  const currentPacket = selectNewestCurrentWritingPacket(input.writingPackets);
  let currentDeliveryHash: string | null = null;
  if (currentPacket) {
    try {
      currentDeliveryHash = normalizeSha256(readScientificWritingDelivery(currentPacket).content_hash);
    } catch {
      currentDeliveryHash = null;
    }
  }

  const writingLeafOverrides = new Map<string, WritingLeafAuditOverride>();
  let cp4Summary: PaperWorkspaceAuditCheckpointKindSummary = {
    ...emptyKindSummary('manuscript_cold_read'),
    promoted_writing_leaf_keys: [],
    bound_manuscript_digest: null,
    bound_writing_entry_packet_id: currentPacket?.writing_entry_packet_id ?? null,
    bound_writing_delivery_hash: currentDeliveryHash,
  };
  let pendingCp4Checkpoint: AuditCheckpointRecord | null = null;

  if (currentPacket && currentDeliveryHash) {
    const matchedCp4Desc = sortedDesc.filter(
      (record) =>
        record.checkpoint_kind === 'manuscript_cold_read'
        && record.writing_entry_packet_id === currentPacket.writing_entry_packet_id
        && record.writing_delivery_hash !== null
        && normalizeSha256(record.writing_delivery_hash) === currentDeliveryHash,
    );
    const latestCp4 = matchedCp4Desc[0] ?? null;

    if (latestCp4) {
      const activeManuscriptDigest = normalizeSha256(latestCp4.primary_subject_digest);
      const sameDigestDesc = matchedCp4Desc.filter(
        (record) => normalizeSha256(record.primary_subject_digest) === activeManuscriptDigest,
      );
      const sameDigestAsc = [...sameDigestDesc].reverse();

      const aggregatedByCheckCode = new Map<
        string,
        { check: AuditCheckpointCheckEntry; record: AuditCheckpointRecord }
      >();
      for (const record of sameDigestAsc) {
        for (const check of record.checks) {
          aggregatedByCheckCode.set(check.check_code, { check, record });
        }
      }

      const promotedLeafKeys: string[] = [];
      for (const [checkCode, { check, record }] of aggregatedByCheckCode.entries()) {
        if (!isCanonicalCp4CheckCode(checkCode)) {
          continue;
        }
        const leafKey = CP4_MANUSCRIPT_COLD_READ_CHECK_TO_WRITING_LEAF[checkCode];
        if (check.status === 'not_applicable') {
          writingLeafOverrides.set(leafKey, {
            leaf_key: leafKey,
            status: 'todo',
            authority: 'local_unmanaged',
            detail: `核验项标记为不适用（${check.summary}）`,
            checkpoint_id: record.audit_checkpoint_id,
          });
          continue;
        }
        if (check.status === 'failed' && check.blocking) {
          writingLeafOverrides.set(leafKey, {
            leaf_key: leafKey,
            status: 'blocked',
            authority: 'backend_proven',
            detail: check.summary,
            checkpoint_id: record.audit_checkpoint_id,
          });
          promotedLeafKeys.push(leafKey);
          continue;
        }
        if (check.status === 'failed' && !check.blocking) {
          // Non-blocking failure supersedes any prior `passed` and NEVER promotes to `done`.
          const status: PaperWorkspaceLeafStatus =
            !record.confirmation_record_id && record.machine_verdict !== 'blocked'
              ? 'waiting_human'
              : 'active';
          writingLeafOverrides.set(leafKey, {
            leaf_key: leafKey,
            status,
            authority: 'backend_proven',
            detail: `存在非阻塞告警：${check.summary}`,
            checkpoint_id: record.audit_checkpoint_id,
          });
          promotedLeafKeys.push(leafKey);
          continue;
        }
        // check.status === 'passed'
        if (record.confirmation_record_id) {
          writingLeafOverrides.set(leafKey, {
            leaf_key: leafKey,
            status: 'done',
            authority: 'backend_proven',
            detail: check.summary,
            checkpoint_id: record.audit_checkpoint_id,
          });
        } else if (record.machine_verdict === 'blocked') {
          // Option A #3: a blocked checkpoint cannot be signed off; sibling passed
          // checks stay `active`, never un-signable `waiting_human`.
          writingLeafOverrides.set(leafKey, {
            leaf_key: leafKey,
            status: 'active',
            authority: 'backend_proven',
            detail: `该检查已通过，但同次审计存在阻塞项需先修复：${check.summary}`,
            checkpoint_id: record.audit_checkpoint_id,
          });
        } else {
          writingLeafOverrides.set(leafKey, {
            leaf_key: leafKey,
            status: 'waiting_human',
            authority: 'backend_proven',
            detail: check.summary,
            checkpoint_id: record.audit_checkpoint_id,
          });
        }
        promotedLeafKeys.push(leafKey);
      }

      const aggregatedEntries = [...aggregatedByCheckCode.values()];
      const counts = countChecks(aggregatedEntries.map((entry) => entry.check));
      const contributingRecordIds = new Set(
        aggregatedEntries.map((entry) => entry.record.audit_checkpoint_id),
      );
      const isCp4Blocked =
        counts.failedBlocking > 0 || latestCp4.machine_verdict === 'blocked';
      // Select signable unsigned rounds independently of sibling blocked rounds so a
      // separate passing round whose leaf is `waiting_human` still exposes its sign-off action.
      pendingCp4Checkpoint =
        sameDigestDesc.find(
          (record) =>
            !record.confirmation_record_id
            && record.machine_verdict !== 'blocked'
            && contributingRecordIds.has(record.audit_checkpoint_id),
        ) ?? null;

      const cp4Status: PaperWorkspaceAuditCheckpointKindSummary['status'] =
        isCp4Blocked
          ? 'blocked'
          : pendingCp4Checkpoint !== null
            ? 'waiting_human'
            : latestCp4.confirmation_record_id
              ? 'signed_off'
              : 'waiting_human';

      cp4Summary = {
        checkpoint_kind: 'manuscript_cold_read',
        status: cp4Status,
        latest_checkpoint_id: latestCp4.audit_checkpoint_id,
        latest_record_content_hash: latestCp4.record_content_hash,
        machine_verdict: latestCp4.machine_verdict,
        primary_subject_digest: activeManuscriptDigest,
        confirmation_record_id: latestCp4.confirmation_record_id,
        signed_off_at: latestCp4.signed_off_at,
        passed_check_count: counts.passed,
        failed_blocking_check_count: counts.failedBlocking,
        failed_warning_check_count: counts.failedWarning,
        promoted_writing_leaf_keys: promotedLeafKeys.sort(),
        bound_manuscript_digest: activeManuscriptDigest,
        bound_writing_entry_packet_id: currentPacket.writing_entry_packet_id,
        bound_writing_delivery_hash: currentDeliveryHash,
      };
    }
  }

  // Only emit `audit_checkpoint_signoff` for signable (`machine_verdict !== 'blocked'`) checkpoints.
  const pendingCp1Checkpoint =
    latestCp1 && !latestCp1.confirmation_record_id && latestCp1.machine_verdict !== 'blocked'
      ? latestCp1
      : null;
  const pendingCp2Checkpoint =
    latestCp2 && !latestCp2.confirmation_record_id && latestCp2.machine_verdict !== 'blocked'
      ? latestCp2
      : null;
  const topSignableCheckpoint =
    pendingCp1Checkpoint ?? pendingCp4Checkpoint ?? pendingCp2Checkpoint ?? null;

  return {
    summary: {
      cp1_data_vocab: cp1Summary,
      cp2_theory_proof: cp2Summary,
      cp4_manuscript_cold_read: cp4Summary,
    },
    writingLeafOverrides,
    pendingSignOffGate: topSignableCheckpoint ? buildSignOffGate(topSignableCheckpoint) : null,
  };
}
