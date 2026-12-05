import type {
  AuditCheckpointRecord,
  ListAuditCheckpointRecordsQuery,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-audit-checkpoint-contracts';
import type {
  HumanConfirmationRecord,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-human-confirmation-contracts';
import type {
  TopicSelectionFunctionalRef,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';

import { AppError } from '../errors/app-error.js';
import { normalizedPaperImplementationRefType } from '../services/paper-implementation-runtime-utils.js';
import type {
  BindAuditCheckpointSignOffInput,
  CreateAuditCheckpointRecordOptions,
  PaperImplementationAuditCheckpointRepository,
} from './paper-implementation-audit-checkpoint.repository.js';
import type {
  PaperImplementationHumanConfirmationRepository,
} from './paper-implementation-human-confirmation.repository.js';

function normalizeDigest(value: string): string {
  const trimmed = value.trim().toLowerCase();
  return trimmed.startsWith('sha256:') ? trimmed : `sha256:${trimmed}`;
}

function refMatchesAuditCheckpoint(
  ref: TopicSelectionFunctionalRef,
  auditCheckpointId: string,
  expectedTitleCardId?: string | null,
): boolean {
  if (
    normalizedPaperImplementationRefType(ref.ref_type) !== 'auditcheckpoint'
    || ref.ref_id !== auditCheckpointId
  ) {
    return false;
  }
  if (expectedTitleCardId && ref.title_card_id && ref.title_card_id !== expectedTitleCardId) {
    return false;
  }
  return true;
}

export function validateAuditCheckpointHumanConfirmation(
  checkpoint: AuditCheckpointRecord,
  confirmation: HumanConfirmationRecord | null,
  expectedTitleCardId?: string | null,
): HumanConfirmationRecord {
  if (!confirmation) {
    throw new AppError(
      409,
      'GATE_CONSTRAINT_FAILED',
      'Audit checkpoint sign-off requires an existing HumanConfirmationRecord in the same project.',
      { reason_code: 'AUDIT_CHECKPOINT_CONFIRMATION_NOT_FOUND' },
    );
  }
  if (confirmation.confirmed_by_actor_type !== 'human') {
    throw new AppError(
      409,
      'GATE_CONSTRAINT_FAILED',
      'Audit checkpoint sign-off requires a strict-human confirmation record.',
      { reason_code: 'AUDIT_CHECKPOINT_HUMAN_REQUIRED' },
    );
  }
  if (confirmation.status !== 'active') {
    throw new AppError(
      409,
      'GATE_CONSTRAINT_FAILED',
      'Audit checkpoint sign-off confirmation must be active.',
      { reason_code: 'AUDIT_CHECKPOINT_CONFIRMATION_INACTIVE', status: confirmation.status },
    );
  }
  if (confirmation.confirmation_scope !== 'audit_checkpoint_signoff') {
    throw new AppError(
      409,
      'GATE_CONSTRAINT_FAILED',
      'Audit checkpoint sign-off confirmation must carry scope audit_checkpoint_signoff.',
      {
        reason_code: 'AUDIT_CHECKPOINT_CONFIRMATION_SCOPE_INVALID',
        confirmation_scope: confirmation.confirmation_scope,
      },
    );
  }
  if (confirmation.consumed_at) {
    throw new AppError(
      409,
      'VERSION_CONFLICT',
      'Human confirmation has already been consumed and cannot sign off another checkpoint.',
      { reason_code: 'AUDIT_CHECKPOINT_CONFIRMATION_ALREADY_CONSUMED' },
    );
  }
  const targetCovered = confirmation.target_refs.some((ref) =>
    refMatchesAuditCheckpoint(ref, checkpoint.audit_checkpoint_id, expectedTitleCardId),
  );
  if (!targetCovered) {
    throw new AppError(
      409,
      'GATE_CONSTRAINT_FAILED',
      `Human confirmation target_refs must include audit_checkpoint:${checkpoint.audit_checkpoint_id}.`,
      { reason_code: 'AUDIT_CHECKPOINT_CONFIRMATION_TARGET_MISMATCH' },
    );
  }
  const expectedHash = normalizeDigest(checkpoint.record_content_hash);
  const sourceHashCovered = confirmation.reviewed_sources.some((entry) => (
    refMatchesAuditCheckpoint(entry.source_ref, checkpoint.audit_checkpoint_id, expectedTitleCardId)
    && normalizeDigest(entry.source_hash) === expectedHash
  ));
  if (!sourceHashCovered) {
    throw new AppError(
      409,
      'GATE_CONSTRAINT_FAILED',
      'Human confirmation reviewed_sources must bind the exact audit checkpoint record_content_hash.',
      {
        reason_code: 'AUDIT_CHECKPOINT_CONFIRMATION_HASH_MISMATCH',
        expected_record_content_hash: checkpoint.record_content_hash,
      },
    );
  }
  return confirmation;
}

function compareDesc(left: AuditCheckpointRecord, right: AuditCheckpointRecord): number {
  const bySeq = (right.append_sequence ?? 0) - (left.append_sequence ?? 0);
  if (bySeq !== 0) return bySeq;
  return right.created_at.localeCompare(left.created_at)
    || right.audit_checkpoint_id.localeCompare(left.audit_checkpoint_id);
}

export interface InMemoryPaperImplementationAuditCheckpointRepositoryOptions {
  confirmationRepository: PaperImplementationHumanConfirmationRepository;
}

export class InMemoryPaperImplementationAuditCheckpointRepository
implements PaperImplementationAuditCheckpointRepository {
  private readonly records = new Map<string, AuditCheckpointRecord>();
  private readonly idByProjectBusinessKey = new Map<string, string>();
  private readonly idByConfirmationId = new Map<string, string>();
  private readonly checkpointLocks = new Map<string, Promise<void>>();
  private readonly preparationLocks = new Map<string, Promise<void>>();
  private nextAppendSequence = 0;
  private readonly confirmationRepository: PaperImplementationHumanConfirmationRepository;

  constructor(options: InMemoryPaperImplementationAuditCheckpointRepositoryOptions) {
    this.confirmationRepository = options.confirmationRepository;
  }

  private async withKeyedLock<T>(
    locks: Map<string, Promise<void>>,
    key: string,
    fn: () => Promise<T>,
  ): Promise<T> {
    const previous = locks.get(key) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = previous.then(() => current);
    locks.set(key, tail);
    await previous;
    try {
      return await fn();
    } finally {
      release();
      if (locks.get(key) === tail) {
        locks.delete(key);
      }
    }
  }

  private businessKey(projectId: string, key: string): string {
    return `${projectId}\u0000${key}`;
  }

  async createAuditCheckpointRecord(
    record: AuditCheckpointRecord,
    options?: CreateAuditCheckpointRecordOptions,
  ): Promise<{ checkpoint: AuditCheckpointRecord; replayed: boolean }> {
    const execute = async (): Promise<{ checkpoint: AuditCheckpointRecord; replayed: boolean }> => {
      const bKey = this.businessKey(record.implementation_project_id, record.business_idempotency_key);
      const existingByBKeyId = this.idByProjectBusinessKey.get(bKey);
      if (existingByBKeyId) {
        const existing = this.records.get(existingByBKeyId)!;
        if (
          existing.record_content_hash === record.record_content_hash
          && existing.checkpoint_kind === record.checkpoint_kind
        ) {
          return { checkpoint: structuredClone(existing), replayed: true };
        }
        throw new AppError(
          409,
          'VERSION_CONFLICT',
          `Audit checkpoint business_idempotency_key ${record.business_idempotency_key} was reused with a changed payload.`,
          {
            reason_code: 'AUDIT_CHECKPOINT_IDEMPOTENCY_CONFLICT',
            existing_audit_checkpoint_id: existing.audit_checkpoint_id,
          },
        );
      }
      if (this.records.has(record.audit_checkpoint_id)) {
        throw new AppError(
          409,
          'VERSION_CONFLICT',
          `AuditCheckpointRecord ${record.audit_checkpoint_id} already exists.`,
          { reason_code: 'AUDIT_CHECKPOINT_ID_CONFLICT' },
        );
      }
      if (record.checkpoint_kind === 'data_vocab' && record.preparation_id && options?.assertBeforeInsert) {
        const priorSamePrepDesc = [...this.records.values()]
          .filter(
            (item) =>
              item.implementation_project_id === record.implementation_project_id
              && item.checkpoint_kind === 'data_vocab'
              && item.preparation_id === record.preparation_id,
          )
          .sort(compareDesc)
          .map((item) => structuredClone(item));
        options.assertBeforeInsert(priorSamePrepDesc);
      }
      const stored: AuditCheckpointRecord = {
        ...structuredClone(record),
        append_sequence: ++this.nextAppendSequence,
      };
      this.records.set(stored.audit_checkpoint_id, stored);
      this.idByProjectBusinessKey.set(bKey, stored.audit_checkpoint_id);
      if (stored.confirmation_record_id) {
        this.idByConfirmationId.set(stored.confirmation_record_id, stored.audit_checkpoint_id);
      }
      return { checkpoint: structuredClone(stored), replayed: false };
    };

    if (record.checkpoint_kind === 'data_vocab' && record.preparation_id) {
      return this.withKeyedLock(
        this.preparationLocks,
        `${record.implementation_project_id}\u0000${record.preparation_id}`,
        execute,
      );
    }
    return execute();
  }

  async findAuditCheckpointByBusinessKey(
    implementationProjectId: string,
    businessIdempotencyKey: string,
  ): Promise<AuditCheckpointRecord | null> {
    const id = this.idByProjectBusinessKey.get(this.businessKey(implementationProjectId, businessIdempotencyKey));
    if (!id) return null;
    const found = this.records.get(id);
    return found ? structuredClone(found) : null;
  }

  async findAuditCheckpointRecordById(
    implementationProjectId: string,
    auditCheckpointId: string,
  ): Promise<AuditCheckpointRecord | null> {
    const record = this.records.get(auditCheckpointId);
    if (!record || record.implementation_project_id !== implementationProjectId) {
      return null;
    }
    return structuredClone(record);
  }

  async listAuditCheckpointRecords(
    implementationProjectId: string,
    filter: ListAuditCheckpointRecordsQuery = {},
  ): Promise<AuditCheckpointRecord[]> {
    return [...this.records.values()]
      .filter((record) => record.implementation_project_id === implementationProjectId)
      .filter((record) => !filter.checkpoint_kind || record.checkpoint_kind === filter.checkpoint_kind)
      .filter((record) => !filter.validation_cycle_id || record.validation_cycle_id === filter.validation_cycle_id)
      .filter((record) => !filter.preparation_id || record.preparation_id === filter.preparation_id)
      .filter(
        (record) => !filter.writing_entry_packet_id || record.writing_entry_packet_id === filter.writing_entry_packet_id,
      )
      .sort(compareDesc)
      .map((record) => structuredClone(record));
  }

  /** Synchronous read for in-memory cross-repository commit-time execution fences. */
  findLatestCp1AuditForPreparationSync(
    implementationProjectId: string,
    preparationId: string,
  ): AuditCheckpointRecord | null {
    const matches = [...this.records.values()]
      .filter(
        (record) =>
          record.implementation_project_id === implementationProjectId
          && record.checkpoint_kind === 'data_vocab'
          && record.preparation_id === preparationId,
      )
      .sort(compareDesc);
    return matches[0] ? structuredClone(matches[0]) : null;
  }

  async findLatestCp1AuditForPreparation(
    implementationProjectId: string,
    preparationId: string,
  ): Promise<AuditCheckpointRecord | null> {
    return this.findLatestCp1AuditForPreparationSync(implementationProjectId, preparationId);
  }

  async bindHumanConfirmationSignOff(
    input: BindAuditCheckpointSignOffInput,
  ): Promise<{ checkpoint: AuditCheckpointRecord; replayed: boolean }> {
    const lockKey = `${input.implementation_project_id}\u0000${input.audit_checkpoint_id}`;
    return this.withKeyedLock(this.checkpointLocks, lockKey, async () => {
      const existing = this.records.get(input.audit_checkpoint_id);
      if (!existing || existing.implementation_project_id !== input.implementation_project_id) {
        throw new AppError(
          404,
          'NOT_FOUND',
          `AuditCheckpointRecord ${input.audit_checkpoint_id} not found in project ${input.implementation_project_id}.`,
        );
      }
      if (existing.confirmation_record_id) {
        if (existing.confirmation_record_id === input.confirmation_record_id) {
          return { checkpoint: structuredClone(existing), replayed: true };
        }
        throw new AppError(
          409,
          'VERSION_CONFLICT',
          `AuditCheckpointRecord ${existing.audit_checkpoint_id} is already signed off by ${existing.confirmation_record_id}.`,
          { reason_code: 'AUDIT_CHECKPOINT_ALREADY_SIGNED_OFF' },
        );
      }
      if (existing.machine_verdict === 'blocked') {
        throw new AppError(
          409,
          'GATE_CONSTRAINT_FAILED',
          `Blocked AuditCheckpointRecord ${existing.audit_checkpoint_id} cannot be signed off until blocking defects are fixed and re-audited.`,
          { reason_code: 'AUDIT_CHECKPOINT_BLOCKED' },
        );
      }
      if (this.idByConfirmationId.has(input.confirmation_record_id)) {
        throw new AppError(
          409,
          'VERSION_CONFLICT',
          `Human confirmation ${input.confirmation_record_id} is already bound to another audit checkpoint.`,
          { reason_code: 'AUDIT_CHECKPOINT_CONFIRMATION_ALREADY_CONSUMED' },
        );
      }

      const confirmation = await this.confirmationRepository.findHumanConfirmationRecordById(
        input.implementation_project_id,
        input.confirmation_record_id,
      );
      validateAuditCheckpointHumanConfirmation(existing, confirmation, input.expected_title_card_id);

      await this.confirmationRepository.consumeHumanConfirmationRecord(
        input.implementation_project_id,
        input.confirmation_record_id,
        {
          consumed_at: input.signed_off_at,
          consumed_by_ref: {
            ref_type: 'audit_checkpoint',
            ref_id: existing.audit_checkpoint_id,
            version_id: existing.record_content_hash,
          },
        },
      );

      const updated: AuditCheckpointRecord = {
        ...existing,
        confirmation_record_id: input.confirmation_record_id,
        signed_off_at: input.signed_off_at,
        updated_at: input.signed_off_at,
      };
      this.records.set(updated.audit_checkpoint_id, structuredClone(updated));
      this.idByConfirmationId.set(input.confirmation_record_id, updated.audit_checkpoint_id);
      return { checkpoint: structuredClone(updated), replayed: false };
    });
  }
}
