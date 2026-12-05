import type { PaperImplementationRuntimeArtifactEnvelope, PaperImplementationRuntimeAdmissionRecord, RunPaperImplementationResultAnalysisRuntimeRequest } from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-runtime-contracts';
import type { LlmSingleRequestSnapshot } from '../services/llm-gateway.js';
import type { ResultAnalysisScientificInvocationSnapshot, RoleInvocationOutcome, PaperImplementationResultAnalysisRuntimeResult } from '../services/paper-implementation-result-analysis-runtime-service.js';
import { AppError } from '../errors/app-error.js';

export function invocationConflict(reason: string, receiptId?: string) {
  return new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Scientific interpretation requires attention.',
    { reason_code: reason, ...(receiptId ? { invocation_receipt_id: receiptId } : {}) });
}

export interface ScientificInterpretationInvocationReceipt {
  id: string;
  implementation_project_id: string;
  validation_cycle_id: string;
  preparation_id: string;
  watermark_hash: string;
  execution_sequence: number;
  input_hash: string;
  command_input: RunPaperImplementationResultAnalysisRuntimeRequest;
  runtime_run_id: string;
  accepted_at: string;
  lease_owner: string | null;
  lease_version: number;
  lease_expires_at: string | null;
  dispatched_at: string | null;
  snapshot: ResultAnalysisScientificInvocationSnapshot | null;
  invocation: RoleInvocationOutcome | null;
  result: PaperImplementationResultAnalysisRuntimeResult | null;
  last_error_code: string | null;
}

export interface ScientificInterpretationInvocationSubject {
  implementation_project_id: string;
  validation_cycle_id: string;
  watermark_hash: string;
  new_execution?: { previous_receipt_id: string; business_idempotency_key: string };
}

export interface ScientificInterpretationInvocationArtifactWatermark {
  final_artifact_id: string;
  watermark_hash: string;
}

/** Durable command effects, never a scientific evidence writer or workflow authority. */
export interface ScientificInterpretationInvocationRepository {
  find(subject: ScientificInterpretationInvocationSubject): Promise<ScientificInterpretationInvocationReceipt | null>;
  listByCycle(projectId: string, cycleId: string): Promise<ScientificInterpretationInvocationReceipt[]>;
  /** Lightweight scalar projection for read-only coverage watermark checks (skips full JSON/hash hydration). */
  listCycleArtifactWatermarks?(projectId: string, cycleId: string): Promise<ScientificInterpretationInvocationArtifactWatermark[]>;
  listPreparationIds(projectId: string, cycleId: string): Promise<string[]>;
  accept(subject: ScientificInterpretationInvocationSubject, preparationIds: string[], input: RunPaperImplementationResultAnalysisRuntimeRequest, inputHash: string): Promise<ScientificInterpretationInvocationReceipt>;
  claim(id: string, owner: string): Promise<ScientificInterpretationInvocationReceipt>;
  saveSnapshot(receipt: ScientificInterpretationInvocationReceipt, snapshot: ResultAnalysisScientificInvocationSnapshot): Promise<void>;
  dispatch(receipt: ScientificInterpretationInvocationReceipt, request: LlmSingleRequestSnapshot): Promise<void>;
  saveInvocation(receipt: ScientificInterpretationInvocationReceipt, invocation: RoleInvocationOutcome): Promise<void>;
  planArtifact(receipt: ScientificInterpretationInvocationReceipt, artifact: PaperImplementationRuntimeArtifactEnvelope): Promise<PaperImplementationRuntimeArtifactEnvelope>;
  markArtifact(receipt: ScientificInterpretationInvocationReceipt, artifact: PaperImplementationRuntimeArtifactEnvelope, admission: PaperImplementationRuntimeAdmissionRecord): Promise<void>;
  complete(receipt: ScientificInterpretationInvocationReceipt, result: PaperImplementationResultAnalysisRuntimeResult): Promise<void>;
  release(receipt: ScientificInterpretationInvocationReceipt, reason: string | null): Promise<void>;
}
