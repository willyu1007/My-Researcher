import { createHash, randomUUID } from 'node:crypto';
import { Ajv } from 'ajv';
import {
  experimentFoundationExecutionAuthorizationV2IssueRequestSchema,
  experimentFoundationExecutionAuthorizationV2RevokeRequestSchema,
  type ExperimentFoundationExecutionAuthorizationV2,
  type ExperimentFoundationExecutionAuthorizationV2CommandResponse,
  type ExperimentFoundationExecutionAuthorizationV2IssueRequest,
  type ExperimentFoundationExecutionAuthorizationV2ReadResponse,
  type ExperimentFoundationExecutionAuthorizationV2RevokeRequest,
  type ExperimentFoundationExecutionReservationV2,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-execution-authorization-v2-contracts';
import { canonicalizeExperimentV2Json } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-v2-canonical-hash';
import {
  assertSafeInteger,
  type ExecutionAuthorizationAdmissionReasonV2,
  type ExecutionAuthorizationReservationRequestV2,
} from '../services/experiment-foundation-execution-authorization-v2-admission.js';

export interface ExecutionAuthorizationReserveInputV2 extends ExecutionAuthorizationReservationRequestV2 {
  authorization_id: string;
  execution_attempt_id: string;
  now: string;
}

export interface ExperimentFoundationExecutionAuthorizationV2Repository {
  issue(request: ExperimentFoundationExecutionAuthorizationV2IssueRequest, now: string, verifyIdentity?: () => Promise<void>): Promise<ExperimentFoundationExecutionAuthorizationV2CommandResponse>;
  revoke(authorizationId: string, request: ExperimentFoundationExecutionAuthorizationV2RevokeRequest, now: string): Promise<ExperimentFoundationExecutionAuthorizationV2CommandResponse>;
  get(authorizationId: string): Promise<ExperimentFoundationExecutionAuthorizationV2ReadResponse | null>;
  listByImplementationProject(implementationProjectId: string): Promise<ExperimentFoundationExecutionAuthorizationV2ReadResponse[]>;
  listReservationsByAuthorizationId?(authorizationId: string): Promise<ExperimentFoundationExecutionReservationV2[]>;
  findByExecutionAttempt(attemptId: string): Promise<{ reservation: ExperimentFoundationExecutionReservationV2; authorization: ExperimentFoundationExecutionAuthorizationV2 } | null>;
  admitAndReserve(input: ExecutionAuthorizationReserveInputV2): Promise<ExperimentFoundationExecutionReservationV2>;
  settleReservation(reservationId: string, settledMicroUsd: number, now: string): Promise<ExperimentFoundationExecutionReservationV2>;
}

export type ExecutionAuthorizationConstraintReasonV2 = ExecutionAuthorizationAdmissionReasonV2
  | 'EXECUTION_AUTHORIZATION_ALREADY_ACTIVE'
  | 'EXECUTION_AUTHORIZATION_ALREADY_REVOKED'
  | 'EXECUTION_AUTHORIZATION_IDEMPOTENCY_CONFLICT'
  | 'EXECUTION_AUTHORIZATION_NOT_FOUND'
  | 'EXECUTION_AUTHORIZATION_COMMAND_INVALID'
  | 'EXECUTION_RESERVATION_NOT_FOUND'
  | 'EXECUTION_RESERVATION_CONFLICT'
  | 'EXECUTION_RESERVATION_SETTLEMENT_CONFLICT';

export class ExperimentFoundationExecutionAuthorizationV2RepositoryConstraintError extends Error {
  constructor(public readonly reasonCode: ExecutionAuthorizationConstraintReasonV2) {
    super(reasonCode);
    this.name = 'ExperimentFoundationExecutionAuthorizationV2RepositoryConstraintError';
  }
}

export interface ExecutionAuthorizationCommandReceiptV2 {
  command_hash: string;
  result: ExperimentFoundationExecutionAuthorizationV2ReadResponse;
}

const ajv = new Ajv({ allErrors: true, strict: false });
const validateIssue = ajv.compile(experimentFoundationExecutionAuthorizationV2IssueRequestSchema);
const validateRevoke = ajv.compile(experimentFoundationExecutionAuthorizationV2RevokeRequestSchema);

export function normalizeExecutionAuthorizationIssueV2(request: ExperimentFoundationExecutionAuthorizationV2IssueRequest) {
  if (!validateIssue(request) || !Number.isFinite(Date.parse(request.expires_at))) {
    throw new ExperimentFoundationExecutionAuthorizationV2RepositoryConstraintError('EXECUTION_AUTHORIZATION_COMMAND_INVALID');
  }
  return { ...request, allowed_flavors: [...request.allowed_flavors].sort(), expires_at: new Date(request.expires_at).toISOString() };
}

export function validateExecutionAuthorizationRevokeV2(request: ExperimentFoundationExecutionAuthorizationV2RevokeRequest): void {
  if (!validateRevoke(request)) {
    throw new ExperimentFoundationExecutionAuthorizationV2RepositoryConstraintError('EXECUTION_AUTHORIZATION_COMMAND_INVALID');
  }
}

export function executionAuthorizationCommandHashV2(command: unknown): string {
  return `sha256:${createHash('sha256').update(canonicalizeExperimentV2Json(command)).digest('hex')}`;
}

export function replayExecutionAuthorizationCommandV2(receipt: ExecutionAuthorizationCommandReceiptV2, commandHash: string) {
  if (receipt.command_hash !== commandHash) {
    throw new ExperimentFoundationExecutionAuthorizationV2RepositoryConstraintError('EXECUTION_AUTHORIZATION_IDEMPOTENCY_CONFLICT');
  }
  return { ...structuredClone(receipt.result), replayed: true };
}

export function createExecutionAuthorizationV2(request: ExperimentFoundationExecutionAuthorizationV2IssueRequest, now: string): ExperimentFoundationExecutionAuthorizationV2 {
  if (!Number.isFinite(Date.parse(now)) || Date.parse(request.expires_at) <= Date.parse(now)) {
    throw new ExperimentFoundationExecutionAuthorizationV2RepositoryConstraintError('EXECUTION_AUTHORIZATION_COMMAND_INVALID');
  }
  const { business_idempotency_key: _key, provider, ...envelope } = request;
  return { ...envelope, authorization_id: randomUUID(), provider: provider ?? 'hf_jobs', issued_at: new Date(now).toISOString(), revoked_at: null, revocation_reason: null, state_version: 1 };
}

export function executionAuthorizationUsageV2(authorization: ExperimentFoundationExecutionAuthorizationV2, reservations: ExperimentFoundationExecutionReservationV2[]): ExperimentFoundationExecutionAuthorizationV2ReadResponse {
  let committed = 0;
  let active = 0;
  for (const reservation of reservations) {
    committed += reservation.state === 'reserved' ? reservation.reserved_micro_usd : reservation.settled_micro_usd!;
    if (reservation.state === 'reserved') active += 1;
  }
  assertSafeInteger(committed, 0);
  return { authorization, usage: { committed_micro_usd: committed, remaining_micro_usd: authorization.spend_ceiling_micro_usd - committed, active_reservation_count: active } };
}

export function assertIdenticalExecutionReservationV2(reservation: ExperimentFoundationExecutionReservationV2, input: ExecutionAuthorizationReserveInputV2): void {
  if (reservation.authorization_id !== input.authorization_id || reservation.flavor !== input.flavor
    || reservation.unit_cost_micro_usd_per_minute !== input.unit_cost_micro_usd_per_minute
    || reservation.timeout_seconds !== input.timeout_seconds) {
    throw new ExperimentFoundationExecutionAuthorizationV2RepositoryConstraintError('EXECUTION_RESERVATION_CONFLICT');
  }
}

export function assertExecutionReservationSettlementV2(reservation: ExperimentFoundationExecutionReservationV2, settled: number): void {
  if (!Number.isSafeInteger(settled) || settled < 0 || settled > reservation.reserved_micro_usd
    || (reservation.state === 'settled' && reservation.settled_micro_usd !== settled)) {
    throw new ExperimentFoundationExecutionAuthorizationV2RepositoryConstraintError('EXECUTION_RESERVATION_SETTLEMENT_CONFLICT');
  }
}
