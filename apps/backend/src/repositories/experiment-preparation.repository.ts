import type {
  ExperimentPreparationIntent, ExperimentPreparationPreview, ExperimentPreparationReceipt, PreparationDesign,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-experiment-preparation-contracts';

export interface PreparationContext {
  design: PreparationDesign;
  source_hash: string;
  limitations: string[];
}
export interface PreparationCompletion {
  preparation_id: string; lease_owner: string; lease_version: number; source_hash: string;
}
export interface ExperimentPreparationRepository {
  readContext(project: string, cycle: string, intent: ExperimentPreparationIntent): Promise<PreparationContext>;
  assertAcceptedSource(
    receipt: ExperimentPreparationReceipt,
    options?: { requireN7Source: boolean; allowPendingN7Action?: boolean },
  ): Promise<void>;
  find(id: string): Promise<ExperimentPreparationReceipt | null>;
  findByBusinessKey(project: string, cycle: string, branch: string, key: string): Promise<ExperimentPreparationReceipt | null>;
  accept(preview: ExperimentPreparationPreview, key: string, confirmationId: string): Promise<ExperimentPreparationReceipt>;
  claim(id: string, owner: string, now: string): Promise<ExperimentPreparationReceipt>;
  assertLease(completion: PreparationCompletion, now: string): Promise<void>;
  release(completion: PreparationCompletion, reason: string | null): Promise<void>;
  listPending(limit: number): Promise<ExperimentPreparationReceipt[]>;
}

export const PREPARATION_RETRYABLE_REASONS = [
  'PREPARATION_RETRYABLE', 'PREPARATION_LEASE_CONFLICT', 'ASSET_LIFECYCLE_PROJECTION_CAS_CONFLICT', 'ASSET_DRAFT_CAS_CONFLICT',
  'ASSET_REVISION_CONFLICT', 'BRANCH_CAS_CONFLICT',
] as const;
