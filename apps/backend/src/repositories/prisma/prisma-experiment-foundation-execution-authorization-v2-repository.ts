import { randomUUID } from 'node:crypto';
import {
  Prisma, type PrismaClient,
  type ExperimentFoundationExecutionAuthorizationV2 as AuthorizationRow,
  type ExperimentFoundationExecutionReservationV2 as ReservationRow,
} from '@prisma/client';
import { Ajv } from 'ajv';
import {
  experimentFoundationExecutionAuthorizationV2ReadResponseSchema,
  type ExperimentFoundationExecutionAuthorizationV2,
  type ExperimentFoundationExecutionAuthorizationV2IssueRequest,
  type ExperimentFoundationExecutionAuthorizationV2ReadResponse,
  type ExperimentFoundationExecutionAuthorizationV2RevokeRequest,
  type ExperimentFoundationExecutionReservationV2,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-execution-authorization-v2-contracts';
import {
  ExperimentFoundationExecutionAuthorizationV2RepositoryConstraintError as ConstraintError,
  assertExecutionReservationSettlementV2, assertIdenticalExecutionReservationV2,
  createExecutionAuthorizationV2, executionAuthorizationCommandHashV2, executionAuthorizationUsageV2,
  normalizeExecutionAuthorizationIssueV2, replayExecutionAuthorizationCommandV2, validateExecutionAuthorizationRevokeV2,
  type ExecutionAuthorizationReserveInputV2, type ExperimentFoundationExecutionAuthorizationV2Repository,
} from '../experiment-foundation-execution-authorization-v2.repository.js';
import { settledExecutionCostV2, evaluateExecutionAuthorizationAdmissionV2 } from '../../services/experiment-foundation-execution-authorization-v2-admission.js';

const validateResult = new Ajv({ strict: false }).compile<ExperimentFoundationExecutionAuthorizationV2ReadResponse>(experimentFoundationExecutionAuthorizationV2ReadResponseSchema);

export class PrismaExperimentFoundationExecutionAuthorizationV2Repository implements ExperimentFoundationExecutionAuthorizationV2Repository {
  constructor(private readonly prisma: PrismaClient) {}

  async issue(request: ExperimentFoundationExecutionAuthorizationV2IssueRequest, now: string, verifyIdentity?: () => Promise<void>) {
    const normalized = normalizeExecutionAuthorizationIssueV2(request);
    const commandHash = executionAuthorizationCommandHashV2({ operation: 'issue', request: normalized });
    const replay = await replayCommand(this.prisma, request.business_idempotency_key, commandHash);
    if (replay) return replay;
    const authorization = createExecutionAuthorizationV2(normalized, now);
    // HTTP identity verification must not consume the interactive transaction timeout.
    await verifyIdentity?.();
    return this.serializable(async (transaction) => {
      const replay = await replayCommand(transaction, request.business_idempotency_key, commandHash);
      if (replay) return replay;
      // The predicate read and insert share a Serializable transaction. PostgreSQL SSI
      // rejects competing inserts for this scope; retry observes the winning row.
      const active = await transaction.experimentFoundationExecutionAuthorizationV2.findFirst({ where: {
        provider: authorization.provider, providerNamespace: normalized.provider_namespace,
        implementationProjectId: normalized.implementation_project_id, revokedAt: null,
      } });
      if (active) throw new ConstraintError('EXECUTION_AUTHORIZATION_ALREADY_ACTIVE');
      await transaction.experimentFoundationExecutionAuthorizationV2.create({ data: {
        id: authorization.authorization_id, provider: authorization.provider,
        providerNamespace: authorization.provider_namespace, implementationProjectId: authorization.implementation_project_id,
        spendCeilingMicroUsd: BigInt(authorization.spend_ceiling_micro_usd), allowedFlavors: authorization.allowed_flavors,
        maxConcurrency: authorization.max_concurrency, maxTimeoutSeconds: authorization.max_timeout_seconds,
        expiresAt: new Date(authorization.expires_at), issuedAt: new Date(authorization.issued_at), stateVersion: authorization.state_version,
      } });
      const result = executionAuthorizationUsageV2(authorization, []);
      await storeReceipt(transaction, request.business_idempotency_key, commandHash, result, now);
      return { ...result, replayed: false };
    });
  }

  async revoke(authorizationId: string, request: ExperimentFoundationExecutionAuthorizationV2RevokeRequest, now: string) {
    validateExecutionAuthorizationRevokeV2(request);
    const commandHash = executionAuthorizationCommandHashV2({ operation: 'revoke', authorization_id: authorizationId, request });
    return this.serializable(async (transaction) => {
      const replay = await replayCommand(transaction, request.business_idempotency_key, commandHash);
      if (replay) return replay;
      const current = await readAuthorization(transaction, authorizationId);
      if (!current) throw new ConstraintError('EXECUTION_AUTHORIZATION_NOT_FOUND');
      if (current.authorization.revoked_at !== null) throw new ConstraintError('EXECUTION_AUTHORIZATION_ALREADY_REVOKED');
      const row = await transaction.experimentFoundationExecutionAuthorizationV2.update({ where: { id: authorizationId }, data: {
        revokedAt: new Date(now), revocationReason: request.reason, stateVersion: { increment: 1 },
      } });
      const result = { ...current, authorization: mapAuthorization(row) };
      await storeReceipt(transaction, request.business_idempotency_key, commandHash, result, now);
      return { ...result, replayed: false };
    });
  }

  async get(authorizationId: string) {
    return this.serializable((transaction) => readAuthorization(transaction, authorizationId));
  }

  async listByImplementationProject(implementationProjectId: string) {
    return this.serializable(async (transaction) => {
      const rows = await transaction.experimentFoundationExecutionAuthorizationV2.findMany({
        where: { implementationProjectId }, orderBy: [{ issuedAt: 'desc' }, { id: 'desc' }], include: { reservations: true },
      });
      return rows.map((row) => executionAuthorizationUsageV2(mapAuthorization(row), row.reservations.map(mapReservation)));
    });
  }

  async listReservationsByAuthorizationId(authorizationId: string) {
    const rows = await this.prisma.experimentFoundationExecutionReservationV2.findMany({
      where: { authorizationId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map(mapReservation);
  }

  async findByExecutionAttempt(attemptId: string) {
    const row = await this.prisma.experimentFoundationExecutionReservationV2.findUnique({
      where: { executionAttemptId: attemptId }, include: { authorization: true },
    });
    return row ? { reservation: mapReservation(row), authorization: mapAuthorization(row.authorization) } : null;
  }

  async admitAndReserve(input: ExecutionAuthorizationReserveInputV2) {
    return this.serializable((transaction) => admitAndReserveExecutionAuthorizationV2(transaction, input));
  }

  async settleReservation(reservationId: string, settled: number, now: string) {
    return this.serializable((transaction) => settleExecutionReservationV2(transaction, reservationId, settled, now));
  }

  private async serializable<T>(operation: (transaction: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    for (let retry = 0; ; retry += 1) {
      try {
        return await this.prisma.$transaction(operation, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError) {
          if ((error.code === 'P2034' || error.code === 'P2002') && retry < 7) continue;
          if (error.code === 'P2003') throw new ConstraintError('EXECUTION_RESERVATION_CONFLICT');
        }
        throw error;
      }
    }
  }
}

/** Caller must own a Serializable transaction and retry the whole transaction on SSI/unique conflicts. */
export async function admitAndReserveExecutionAuthorizationV2(transaction: Prisma.TransactionClient, input: ExecutionAuthorizationReserveInputV2): Promise<ExperimentFoundationExecutionReservationV2> {
  const existing = await transaction.experimentFoundationExecutionReservationV2.findUnique({ where: { executionAttemptId: input.execution_attempt_id } });
  if (existing) {
    const reservation = mapReservation(existing);
    assertIdenticalExecutionReservationV2(reservation, input);
    return reservation;
  }
  const current = await readAuthorization(transaction, input.authorization_id);
  if (!current) throw new ConstraintError('EXECUTION_AUTHORIZATION_NOT_FOUND');
  const decision = evaluateExecutionAuthorizationAdmissionV2({ ...current, request: input, now: input.now });
  if (!decision.admitted) throw new ConstraintError(decision.reason_code);
  return mapReservation(await transaction.experimentFoundationExecutionReservationV2.create({ data: {
    id: randomUUID(), authorizationId: input.authorization_id, executionAttemptId: input.execution_attempt_id,
    flavor: input.flavor, unitCostMicroUsdPerMinute: BigInt(input.unit_cost_micro_usd_per_minute), timeoutSeconds: input.timeout_seconds,
    reservedMicroUsd: BigInt(decision.reserved_micro_usd), state: 'reserved', createdAt: new Date(input.now),
  } }));
}

async function readAuthorization(transaction: Prisma.TransactionClient, authorizationId: string) {
  const row = await transaction.experimentFoundationExecutionAuthorizationV2.findUnique({ where: { id: authorizationId }, include: { reservations: true } });
  return row ? executionAuthorizationUsageV2(mapAuthorization(row), row.reservations.map(mapReservation)) : null;
}

async function replayCommand(transaction: Prisma.TransactionClient, businessIdempotencyKey: string, commandHash: string) {
  const row = await transaction.experimentFoundationExecutionAuthorizationCommandReceiptV2.findUnique({ where: { businessIdempotencyKey } });
  if (!row) return null;
  const result: unknown = row.resultJson;
  if (!validateResult(result) || result.authorization.authorization_id !== row.authorizationId) {
    throw new ConstraintError('EXECUTION_AUTHORIZATION_IDEMPOTENCY_CONFLICT');
  }
  return replayExecutionAuthorizationCommandV2({ command_hash: row.commandHash, result }, commandHash);
}

async function storeReceipt(transaction: Prisma.TransactionClient, businessIdempotencyKey: string, commandHash: string, result: ExperimentFoundationExecutionAuthorizationV2ReadResponse, now: string) {
  await transaction.experimentFoundationExecutionAuthorizationCommandReceiptV2.create({ data: {
    id: randomUUID(), businessIdempotencyKey, commandHash, authorizationId: result.authorization.authorization_id,
    resultJson: structuredClone(result) as unknown as Prisma.InputJsonValue, createdAt: new Date(now),
  } });
}

function safeNumber(value: bigint): number {
  const result = Number(value);
  if (!Number.isSafeInteger(result) || BigInt(result) !== value) throw new RangeError('Stored micro-USD amount is not a safe integer.');
  return result;
}

function mapAuthorization(row: AuthorizationRow): ExperimentFoundationExecutionAuthorizationV2 {
  if (row.provider !== 'hf_jobs' && row.provider !== 'local_process') {
    throw new ConstraintError('EXECUTION_AUTHORIZATION_COMMAND_INVALID');
  }
  return {
    authorization_id: row.id, provider: row.provider, provider_namespace: row.providerNamespace,
    implementation_project_id: row.implementationProjectId, spend_ceiling_micro_usd: safeNumber(row.spendCeilingMicroUsd),
    allowed_flavors: row.allowedFlavors, max_concurrency: row.maxConcurrency, max_timeout_seconds: row.maxTimeoutSeconds,
    expires_at: row.expiresAt.toISOString(), issued_at: row.issuedAt.toISOString(), revoked_at: row.revokedAt?.toISOString() ?? null,
    revocation_reason: row.revocationReason, state_version: row.stateVersion,
  };
}

function mapReservation(row: ReservationRow): ExperimentFoundationExecutionReservationV2 {
  if (row.state !== 'reserved' && row.state !== 'settled') throw new ConstraintError('EXECUTION_RESERVATION_CONFLICT');
  return {
    reservation_id: row.id, authorization_id: row.authorizationId, execution_attempt_id: row.executionAttemptId,
    flavor: row.flavor, unit_cost_micro_usd_per_minute: safeNumber(row.unitCostMicroUsdPerMinute), timeout_seconds: row.timeoutSeconds,
    reserved_micro_usd: safeNumber(row.reservedMicroUsd), state: row.state,
    settled_micro_usd: row.settledMicroUsd === null ? null : safeNumber(row.settledMicroUsd),
    created_at: row.createdAt.toISOString(), settled_at: row.settledAt?.toISOString() ?? null,
  };
}

/** Shares the caller's terminal-transition transaction; replay preserves the first settlement. */
export async function settleExecutionReservationV2(transaction: Prisma.TransactionClient, id: string, settled: number, now: string) {
  const row = await transaction.experimentFoundationExecutionReservationV2.findUnique({ where: { id } });
  if (!row) throw new ConstraintError('EXECUTION_RESERVATION_NOT_FOUND');
  const reservation = mapReservation(row);
  assertExecutionReservationSettlementV2(reservation, settled);
  if (reservation.state === 'settled') return reservation;
  return mapReservation(await transaction.experimentFoundationExecutionReservationV2.update({
    where: { id }, data: { state: 'settled', settledMicroUsd: BigInt(settled), settledAt: new Date(now) },
  }));
}

export async function settleExecutionAttemptReservationV2(transaction: Prisma.TransactionClient, attemptId: string, now: string,
  time?: { started_at: string; finished_at: string }) {
  const row = await transaction.experimentFoundationExecutionReservationV2.findUnique({ where: { executionAttemptId: attemptId } });
  if (row && row.state === 'reserved') {
    const reservation = mapReservation(row);
    await settleExecutionReservationV2(transaction, row.id, settledExecutionCostV2(reservation, time), now);
  }
}
