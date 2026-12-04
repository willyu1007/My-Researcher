import type {
  ExperimentFoundationExecutionAuthorizationV2,
  ExperimentFoundationExecutionAuthorizationV2Usage,
  ExperimentFoundationExecutionReservationV2,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-execution-authorization-v2-contracts';

export type ExecutionAuthorizationAdmissionReasonV2 =
  | 'EXECUTION_AUTHORIZATION_REVOKED'
  | 'EXECUTION_AUTHORIZATION_EXPIRED'
  | 'EXECUTION_AUTHORIZATION_FLAVOR_NOT_ALLOWED'
  | 'EXECUTION_AUTHORIZATION_TIMEOUT_EXCEEDED'
  | 'EXECUTION_AUTHORIZATION_CONCURRENCY_EXCEEDED'
  | 'EXECUTION_AUTHORIZATION_CEILING_EXCEEDED'
  | 'EXECUTION_RESERVATION_NOT_ACTIVE';

export interface ExecutionAuthorizationReservationRequestV2 {
  flavor: string;
  unit_cost_micro_usd_per_minute: number;
  timeout_seconds: number;
}

export function evaluateExecutionAuthorizationAdmissionV2(input: {
  authorization: ExperimentFoundationExecutionAuthorizationV2;
  usage: ExperimentFoundationExecutionAuthorizationV2Usage;
  request: ExecutionAuthorizationReservationRequestV2;
  now: string;
}): { admitted: true; reserved_micro_usd: number }
  | { admitted: false; reason_code: ExecutionAuthorizationAdmissionReasonV2 } {
  const { authorization, usage, request, now } = input;
  const rejected = (reason_code: ExecutionAuthorizationAdmissionReasonV2) =>
    ({ admitted: false, reason_code }) as const;
  if (authorization.revoked_at !== null) return rejected('EXECUTION_AUTHORIZATION_REVOKED');
  if (expired(authorization, now)) return rejected('EXECUTION_AUTHORIZATION_EXPIRED');
  if (!authorization.allowed_flavors.includes(request.flavor)) {
    return rejected('EXECUTION_AUTHORIZATION_FLAVOR_NOT_ALLOWED');
  }
  assertSafeInteger(authorization.max_timeout_seconds, 1);
  assertSafeInteger(request.timeout_seconds, 1);
  if (request.timeout_seconds > authorization.max_timeout_seconds) {
    return rejected('EXECUTION_AUTHORIZATION_TIMEOUT_EXCEEDED');
  }
  assertSafeInteger(authorization.max_concurrency, 1);
  assertSafeInteger(usage.active_reservation_count, 0);
  if (usage.active_reservation_count >= authorization.max_concurrency) {
    return rejected('EXECUTION_AUTHORIZATION_CONCURRENCY_EXCEEDED');
  }
  const isLocalProcess = authorization.provider === 'local_process';
  assertSafeInteger(request.unit_cost_micro_usd_per_minute, isLocalProcess ? 0 : 1);
  if (isLocalProcess && request.unit_cost_micro_usd_per_minute !== 0) {
    throw new RangeError('Local process reservations must carry a zero unit cost.');
  }
  assertSafeInteger(usage.committed_micro_usd, 0);
  assertSafeInteger(authorization.spend_ceiling_micro_usd, isLocalProcess ? 0 : 1);
  const reserved = BigInt(request.unit_cost_micro_usd_per_minute)
    * ((BigInt(request.timeout_seconds) + 59n) / 60n);
  if (reserved > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new RangeError('Reservation must fit a safe integer micro-USD amount.');
  }
  if (BigInt(usage.committed_micro_usd) + reserved > BigInt(authorization.spend_ceiling_micro_usd)) {
    return rejected('EXECUTION_AUTHORIZATION_CEILING_EXCEEDED');
  }
  return { admitted: true, reserved_micro_usd: Number(reserved) };
}

/** Run before resolving credentials. Settled reservations have lost their execution authority. */
export function assertExecutionReservationStillAuthorizedV2(input: {
  reservation: ExperimentFoundationExecutionReservationV2;
  authorization: ExperimentFoundationExecutionAuthorizationV2;
  now: string;
}): void {
  const { reservation, authorization, now } = input;
  if (reservation.state !== 'reserved' || reservation.authorization_id !== authorization.authorization_id) {
    throw new ExecutionAuthorizationAdmissionErrorV2('EXECUTION_RESERVATION_NOT_ACTIVE');
  }
  if (authorization.revoked_at !== null) {
    throw new ExecutionAuthorizationAdmissionErrorV2('EXECUTION_AUTHORIZATION_REVOKED');
  }
  if (expired(authorization, now)) {
    throw new ExecutionAuthorizationAdmissionErrorV2('EXECUTION_AUTHORIZATION_EXPIRED');
  }
}

export class ExecutionAuthorizationAdmissionErrorV2 extends Error {
  constructor(public readonly reasonCode: ExecutionAuthorizationAdmissionReasonV2) {
    super(reasonCode);
    this.name = 'ExecutionAuthorizationAdmissionErrorV2';
  }
}

function expired(authorization: ExperimentFoundationExecutionAuthorizationV2, now: string): boolean {
  const current = Date.parse(now);
  const expiry = Date.parse(authorization.expires_at);
  if (!Number.isFinite(current) || !Number.isFinite(expiry)) throw new RangeError('Invalid admission timestamp.');
  return current >= expiry;
}

export function assertSafeInteger(value: number, minimum: number): void {
  if (!Number.isSafeInteger(value) || value < minimum) throw new RangeError('Expected a safe integer in range.');
}

/** Round billable duration up to minutes, capped by the frozen reservation. */
export function settledExecutionCostV2(reservation: ExperimentFoundationExecutionReservationV2,
  time?: { started_at: string; finished_at: string }): number {
  if (!time) return reservation.reserved_micro_usd;
  const started = Date.parse(time.started_at);
  const finished = Date.parse(time.finished_at);
  if (!Number.isFinite(started) || !Number.isFinite(finished) || finished < started) {
    return reservation.reserved_micro_usd;
  }
  const cost = BigInt(reservation.unit_cost_micro_usd_per_minute) * BigInt(Math.ceil((finished - started) / 60_000));
  return Number(cost < BigInt(reservation.reserved_micro_usd) ? cost : BigInt(reservation.reserved_micro_usd));
}
