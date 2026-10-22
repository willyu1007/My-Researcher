import { randomUUID } from 'node:crypto';
import type {
  ExperimentFoundationExecutionAuthorizationV2,
  ExperimentFoundationExecutionAuthorizationV2IssueRequest,
  ExperimentFoundationExecutionAuthorizationV2RevokeRequest,
  ExperimentFoundationExecutionReservationV2,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-execution-authorization-v2-contracts';
import {
  ExperimentFoundationExecutionAuthorizationV2RepositoryConstraintError as ConstraintError,
  assertExecutionReservationSettlementV2, assertIdenticalExecutionReservationV2,
  createExecutionAuthorizationV2, executionAuthorizationCommandHashV2, executionAuthorizationUsageV2,
  normalizeExecutionAuthorizationIssueV2, replayExecutionAuthorizationCommandV2, validateExecutionAuthorizationRevokeV2,
  type ExecutionAuthorizationCommandReceiptV2, type ExecutionAuthorizationReserveInputV2,
  type ExperimentFoundationExecutionAuthorizationV2Repository,
} from './experiment-foundation-execution-authorization-v2.repository.js';
import { evaluateExecutionAuthorizationAdmissionV2 } from '../services/experiment-foundation-execution-authorization-v2-admission.js';

export class InMemoryExperimentFoundationExecutionAuthorizationV2Repository implements ExperimentFoundationExecutionAuthorizationV2Repository {
  private readonly authorizations = new Map<string, ExperimentFoundationExecutionAuthorizationV2>();
  private readonly reservations = new Map<string, ExperimentFoundationExecutionReservationV2>();
  private readonly receipts = new Map<string, ExecutionAuthorizationCommandReceiptV2>();

  // Each mutation is synchronous until its result is returned, so concurrent calls cannot interleave.
  async issue(request: ExperimentFoundationExecutionAuthorizationV2IssueRequest, now: string) {
    const normalized = normalizeExecutionAuthorizationIssueV2(request);
    const hash = executionAuthorizationCommandHashV2({ operation: 'issue', request: normalized });
    const receipt = this.receipts.get(request.business_idempotency_key);
    if (receipt) return replayExecutionAuthorizationCommandV2(receipt, hash);
    if ([...this.authorizations.values()].some((authorization) => authorization.provider === 'hf_jobs'
      && authorization.provider_namespace === normalized.provider_namespace
      && authorization.implementation_project_id === normalized.implementation_project_id
      && authorization.revoked_at === null)) throw new ConstraintError('EXECUTION_AUTHORIZATION_ALREADY_ACTIVE');
    const authorization = createExecutionAuthorizationV2(normalized, now);
    this.authorizations.set(authorization.authorization_id, authorization);
    const result = this.read(authorization);
    this.receipts.set(request.business_idempotency_key, { command_hash: hash, result: structuredClone(result) });
    return { ...structuredClone(result), replayed: false };
  }

  async revoke(authorizationId: string, request: ExperimentFoundationExecutionAuthorizationV2RevokeRequest, now: string) {
    validateExecutionAuthorizationRevokeV2(request);
    const hash = executionAuthorizationCommandHashV2({ operation: 'revoke', authorization_id: authorizationId, request });
    const receipt = this.receipts.get(request.business_idempotency_key);
    if (receipt) return replayExecutionAuthorizationCommandV2(receipt, hash);
    const authorization = this.authorizations.get(authorizationId);
    if (!authorization) throw new ConstraintError('EXECUTION_AUTHORIZATION_NOT_FOUND');
    if (authorization.revoked_at !== null) throw new ConstraintError('EXECUTION_AUTHORIZATION_ALREADY_REVOKED');
    const next = { ...authorization, revoked_at: new Date(now).toISOString(), revocation_reason: request.reason, state_version: authorization.state_version + 1 };
    this.authorizations.set(authorizationId, next);
    const result = this.read(next);
    this.receipts.set(request.business_idempotency_key, { command_hash: hash, result: structuredClone(result) });
    return { ...structuredClone(result), replayed: false };
  }

  async get(authorizationId: string) {
    const authorization = this.authorizations.get(authorizationId);
    return authorization ? structuredClone(this.read(authorization)) : null;
  }

  async listByImplementationProject(projectId: string) {
    return [...this.authorizations.values()].filter((authorization) => authorization.implementation_project_id === projectId)
      .sort((left, right) => right.issued_at.localeCompare(left.issued_at) || right.authorization_id.localeCompare(left.authorization_id))
      .map((authorization) => structuredClone(this.read(authorization)));
  }

  async admitAndReserve(input: ExecutionAuthorizationReserveInputV2) {
    const existing = [...this.reservations.values()].find((reservation) => reservation.execution_attempt_id === input.execution_attempt_id);
    if (existing) { assertIdenticalExecutionReservationV2(existing, input); return structuredClone(existing); }
    const authorization = this.authorizations.get(input.authorization_id);
    if (!authorization) throw new ConstraintError('EXECUTION_AUTHORIZATION_NOT_FOUND');
    const decision = evaluateExecutionAuthorizationAdmissionV2({ authorization, usage: this.read(authorization).usage, request: input, now: input.now });
    if (!decision.admitted) throw new ConstraintError(decision.reason_code);
    const reservation: ExperimentFoundationExecutionReservationV2 = {
      reservation_id: randomUUID(), authorization_id: input.authorization_id, execution_attempt_id: input.execution_attempt_id,
      flavor: input.flavor, unit_cost_micro_usd_per_minute: input.unit_cost_micro_usd_per_minute, timeout_seconds: input.timeout_seconds,
      reserved_micro_usd: decision.reserved_micro_usd, state: 'reserved', settled_micro_usd: null,
      created_at: new Date(input.now).toISOString(), settled_at: null,
    };
    this.reservations.set(reservation.reservation_id, reservation);
    return structuredClone(reservation);
  }

  async settleReservation(reservationId: string, settled: number, now: string) {
    const reservation = this.reservations.get(reservationId);
    if (!reservation) throw new ConstraintError('EXECUTION_RESERVATION_NOT_FOUND');
    assertExecutionReservationSettlementV2(reservation, settled);
    if (reservation.state === 'settled') return structuredClone(reservation);
    const next: ExperimentFoundationExecutionReservationV2 = { ...reservation, state: 'settled', settled_micro_usd: settled, settled_at: now };
    this.reservations.set(reservationId, next);
    return structuredClone(next);
  }

  private read(authorization: ExperimentFoundationExecutionAuthorizationV2) {
    return executionAuthorizationUsageV2(authorization, [...this.reservations.values()].filter((reservation) => reservation.authorization_id === authorization.authorization_id));
  }
}
