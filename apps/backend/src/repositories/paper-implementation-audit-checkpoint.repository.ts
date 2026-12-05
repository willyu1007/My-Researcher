import type {
  AuditCheckpointRecord,
  ListAuditCheckpointRecordsQuery,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-audit-checkpoint-contracts';

export interface BindAuditCheckpointSignOffInput {
  implementation_project_id: string;
  audit_checkpoint_id: string;
  confirmation_record_id: string;
  expected_title_card_id?: string | null;
  signed_off_at: string;
}

export interface CreateAuditCheckpointRecordOptions {
  /**
   * Optional invariant hook invoked atomically while holding the per-preparation
   * serialization lock (for `data_vocab` checkpoints), receiving all previously
   * committed CP-1 records for the same preparation ordered newest first.
   */
  assertBeforeInsert?: (existingSamePreparationDesc: readonly AuditCheckpointRecord[]) => void;
}

export interface PaperImplementationAuditCheckpointRepository {
  createAuditCheckpointRecord(
    record: AuditCheckpointRecord,
    options?: CreateAuditCheckpointRecordOptions,
  ): Promise<{ checkpoint: AuditCheckpointRecord; replayed: boolean }>;

  findAuditCheckpointByBusinessKey(
    implementationProjectId: string,
    businessIdempotencyKey: string,
  ): Promise<AuditCheckpointRecord | null>;

  findAuditCheckpointRecordById(
    implementationProjectId: string,
    auditCheckpointId: string,
  ): Promise<AuditCheckpointRecord | null>;

  listAuditCheckpointRecords(
    implementationProjectId: string,
    filter?: ListAuditCheckpointRecordsQuery,
  ): Promise<AuditCheckpointRecord[]>;

  findLatestCp1AuditForPreparation(
    implementationProjectId: string,
    preparationId: string,
  ): Promise<AuditCheckpointRecord | null>;

  /**
   * Atomically validates and consumes one strict-human `audit_checkpoint_signoff`
   * `HumanConfirmationRecord` and binds it to the target `AuditCheckpointRecord`
   * inside one transaction so a race or failure can never consume a confirmation
   * without binding the checkpoint.
   */
  bindHumanConfirmationSignOff(
    input: BindAuditCheckpointSignOffInput,
  ): Promise<{ checkpoint: AuditCheckpointRecord; replayed: boolean }>;
}
