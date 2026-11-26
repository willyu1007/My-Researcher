import { AsyncLocalStorage } from 'node:async_hooks';
import { Prisma, type PrismaClient } from '@prisma/client';
import { Client as PgClient } from 'pg';
import { AppError } from '../../errors/app-error.js';

/**
 * Explicit int4 PostgreSQL advisory lock namespaces and keys.
 * Strict global lock ordering:
 *   OS file locks -> WRITER_COMMIT_FENCE -> PaperWorkspaceWriterLease FOR SHARE
 *   -> WORKSPACE_DIR_REG_LOCK / CHECKPOINT_OBJECTION_LOCK / LITERATURE_ASSET_GEN_LOCK / WORKSPACE_COMMAND_LOCK
 *   -> business row locks.
 */
export const WRITER_SESSION_LOCK_NS = 158001;
export const WRITER_SESSION_LOCK_ID = 1;
export const WRITER_COMMIT_FENCE_NS = 158001;
export const WRITER_COMMIT_FENCE_ID = 2;
export const WORKSPACE_DIR_REG_LOCK_NS = 158001;
export const WORKSPACE_DIR_REG_LOCK_ID = 3;
export const CHECKPOINT_OBJECTION_LOCK_NS = 158001;
export const LITERATURE_ASSET_GEN_LOCK_NS = 158002;
export const WORKSPACE_COMMAND_LOCK_NS = 158003;

export interface WriterFenceTransactionContext {
  tx: Prisma.TransactionClient;
  fenced: boolean;
  writerEpoch: bigint | null;
}

const activeTxStorage = new AsyncLocalStorage<WriterFenceTransactionContext>();
const skipFenceStorage = new AsyncLocalStorage<boolean>();
const fencedPrismaClients = new WeakSet<PrismaClient>();

const MUTATING_PRISMA_ACTIONS = new Set([
  'create',
  'createMany',
  'createManyAndReturn',
  'update',
  'updateMany',
  'upsert',
  'delete',
  'deleteMany',
]);

export interface WriterLeaseManager {
  readonly mode: 'postgres' | 'memory';
  readonly signal: AbortSignal;
  getWriterEpoch(): bigint | null;
  isActive(): boolean;
  acquireOrFailFast(): Promise<bigint>;
  assertHealthy(): void;
  verifyHeldOrThrow(): Promise<void>;
  onLeaseLost(listener: (error: AppError) => void): () => void;
  release(): Promise<void>;
}

let activeWriterLeaseManager: WriterLeaseManager | null = null;

export function setActiveWriterLeaseManager(manager: WriterLeaseManager | null): void {
  activeWriterLeaseManager = manager;
}

export function getActiveWriterLeaseManager(): WriterLeaseManager | null {
  return activeWriterLeaseManager;
}

function createLeaseLostError(reason: string, details?: Record<string, unknown>): AppError {
  return new AppError(
    503,
    'WORKSPACE_WRITER_LEASE_LOST',
    `Workspace single-writer database lease lost: ${reason}`,
    details,
  );
}

export function isPostgresSerializationConflict(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
    return true;
  }
  if (typeof error === 'object' && error !== null) {
    const maybeCode = (error as { code?: unknown }).code;
    if (maybeCode === '40001' || maybeCode === 'P2034') {
      return true;
    }
    const metaCode = (error as { meta?: { code?: unknown } }).meta?.code;
    if (metaCode === '40001') {
      return true;
    }
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string' && message.includes('40001')) {
      return true;
    }
  }
  return false;
}

export interface PostgresWriterLeaseOptions {
  connectionString: string;
  prisma: PrismaClient;
  keepaliveIntervalMs?: number;
}

/**
 * Single-writer per PostgreSQL database lease manager backed by a dedicated
 * non-reconnecting pg.Client session advisory lock and monotonic PaperWorkspaceWriterLease.writerEpoch.
 */
export class PostgresWriterLeaseManager implements WriterLeaseManager {
  readonly mode = 'postgres' as const;
  private readonly abortController = new AbortController();
  private readonly listeners = new Set<(error: AppError) => void>();
  private pgClient: PgClient | null = null;
  private keepaliveTimer: NodeJS.Timeout | null = null;
  private writerEpoch: bigint | null = null;
  private releasing = false;
  private acquired = false;

  constructor(private readonly options: PostgresWriterLeaseOptions) {
    attachWriterEpochFence(options.prisma);
  }

  get signal(): AbortSignal {
    return this.abortController.signal;
  }

  getWriterEpoch(): bigint | null {
    return this.writerEpoch;
  }

  isActive(): boolean {
    return this.acquired && !this.abortController.signal.aborted;
  }

  onLeaseLost(listener: (error: AppError) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  assertHealthy(): void {
    if (this.abortController.signal.aborted) {
      const reason = this.abortController.signal.reason;
      throw reason instanceof AppError
        ? reason
        : createLeaseLostError('writer lease signal aborted');
    }
    if (!this.acquired || this.writerEpoch === null) {
      throw createLeaseLostError('writer lease has not been acquired');
    }
  }

  /**
   * Live PostgreSQL verification of both the dedicated advisory-lock session and the
   * singleton PaperWorkspaceWriterLease.writerEpoch row — used right before irreversible
   * billable external side effects (e.g., HF Jobs POST /jobs).
   */
  async verifyHeldOrThrow(): Promise<void> {
    this.assertHealthy();
    const client = this.pgClient;
    const expectedEpoch = this.writerEpoch;
    if (!client || expectedEpoch === null) {
      throw createLeaseLostError('writer lease session is unavailable');
    }
    try {
      await client.query('SELECT 1');
      const rows = await this.options.prisma.$queryRaw<Array<{ writerEpoch: bigint | number }>>`
        SELECT "writerEpoch" FROM "PaperWorkspaceWriterLease" WHERE "id" = 'singleton'
      `;
      const liveEpoch = rows[0]?.writerEpoch;
      if (liveEpoch === undefined || liveEpoch === null || BigInt(liveEpoch) !== expectedEpoch) {
        const reason = `writer epoch changed on database (expected ${expectedEpoch.toString()}, live ${String(liveEpoch ?? 'missing')})`;
        this.handleUnexpectedLoss(reason);
        throw createLeaseLostError(reason, {
          expected_epoch: expectedEpoch.toString(),
          live_epoch: liveEpoch !== undefined && liveEpoch !== null ? BigInt(liveEpoch).toString() : null,
        });
      }
    } catch (error) {
      if (error instanceof AppError && error.errorCode === 'WORKSPACE_WRITER_LEASE_LOST') {
        throw error;
      }
      const message = error instanceof Error ? error.message : String(error);
      this.handleUnexpectedLoss(`live writer lease verification failed: ${message}`);
      throw createLeaseLostError(`live writer lease verification failed: ${message}`);
    }
  }

  async acquireOrFailFast(): Promise<bigint> {
    if (this.acquired && this.writerEpoch !== null && !this.abortController.signal.aborted) {
      return this.writerEpoch;
    }

    const client = new PgClient({
      connectionString: this.options.connectionString,
      keepAlive: true,
      application_name: 'my-researcher-writer-lease',
    });

    await client.connect();

    const lockRes = await client.query<{ acquired: boolean }>(
      'SELECT pg_try_advisory_lock($1::int4, $2::int4) AS acquired',
      [WRITER_SESSION_LOCK_NS, WRITER_SESSION_LOCK_ID],
    );
    const gotLock = lockRes.rows[0]?.acquired === true;
    if (!gotLock) {
      await client.end().catch(() => {});
      throw new AppError(
        409,
        'WORKSPACE_DB_WRITER_ALREADY_ACTIVE',
        'Another My-Researcher backend process currently holds the active writer lease for this PostgreSQL database.',
        {
          lock_ns: WRITER_SESSION_LOCK_NS,
          lock_id: WRITER_SESSION_LOCK_ID,
        },
      );
    }

    this.pgClient = client;
    client.on('error', (err) => {
      this.handleUnexpectedLoss(`dedicated lease client error: ${err.message}`);
    });
    client.on('end', () => {
      if (!this.releasing) {
        this.handleUnexpectedLoss('dedicated lease client connection closed unexpectedly');
      }
    });

    try {
      const nextEpoch = await skipFenceStorage.run(true, () =>
        this.options.prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT pg_advisory_xact_lock(${WRITER_COMMIT_FENCE_NS}::int4, ${WRITER_COMMIT_FENCE_ID}::int4)::text`;
          const rows = await tx.$queryRaw<Array<{ writerEpoch: bigint }>>`
            INSERT INTO "PaperWorkspaceWriterLease" ("id", "writerEpoch", "updatedAt")
            VALUES ('singleton', 1, NOW())
            ON CONFLICT ("id") DO UPDATE
            SET "writerEpoch" = "PaperWorkspaceWriterLease"."writerEpoch" + 1,
                "updatedAt" = NOW()
            RETURNING "writerEpoch"
          `;
          const epochValue = rows[0]?.writerEpoch;
          if (epochValue === undefined || epochValue === null) {
            throw new Error('Failed to increment PaperWorkspaceWriterLease.writerEpoch');
          }
          return BigInt(epochValue);
        }),
      );

      this.writerEpoch = nextEpoch;
      this.acquired = true;
      this.startKeepalive();
      return nextEpoch;
    } catch (error) {
      this.releasing = true;
      await client.end().catch(() => {});
      this.pgClient = null;
      this.releasing = false;
      throw error;
    }
  }

  async release(): Promise<void> {
    this.releasing = true;
    if (this.keepaliveTimer) {
      clearInterval(this.keepaliveTimer);
      this.keepaliveTimer = null;
    }
    const client = this.pgClient;
    this.pgClient = null;
    this.acquired = false;
    if (client) {
      await client
        .query('SELECT pg_advisory_unlock($1::int4, $2::int4)', [
          WRITER_SESSION_LOCK_NS,
          WRITER_SESSION_LOCK_ID,
        ])
        .catch(() => {});
      await client.end().catch(() => {});
    }
  }

  /**
   * Test/diagnostic helper to simulate an abrupt lease drop without releasing gracefully.
   */
  forceSimulateLeaseLoss(reason = 'simulated lease disconnect'): void {
    this.handleUnexpectedLoss(reason);
  }

  private startKeepalive(): void {
    const intervalMs = this.options.keepaliveIntervalMs ?? 5_000;
    if (intervalMs <= 0) {
      return;
    }
    this.keepaliveTimer = setInterval(() => {
      if (!this.pgClient || this.releasing || this.abortController.signal.aborted) {
        return;
      }
      void this.pgClient.query('SELECT 1').catch((err: Error) => {
        this.handleUnexpectedLoss(`lease keepalive failed: ${err.message}`);
      });
    }, intervalMs);
    this.keepaliveTimer.unref();
  }

  private handleUnexpectedLoss(reason: string): void {
    if (this.releasing || this.abortController.signal.aborted) {
      return;
    }
    if (this.keepaliveTimer) {
      clearInterval(this.keepaliveTimer);
      this.keepaliveTimer = null;
    }
    this.acquired = false;
    const error = createLeaseLostError(reason, {
      writer_epoch: this.writerEpoch?.toString() ?? null,
    });
    this.abortController.abort(error);
    for (const listener of this.listeners) {
      try {
        listener(error);
      } catch {
        // Ignore listener errors during fail-closed shutdown
      }
    }
  }
}

/**
 * In-memory equivalent of PostgresWriterLeaseManager for unit/integration test runs.
 */
export class InMemoryWriterLeaseManager implements WriterLeaseManager {
  readonly mode = 'memory' as const;
  private readonly abortController = new AbortController();
  private readonly listeners = new Set<(error: AppError) => void>();
  private writerEpoch: bigint | null = null;
  private acquired = false;

  get signal(): AbortSignal {
    return this.abortController.signal;
  }

  getWriterEpoch(): bigint | null {
    return this.writerEpoch;
  }

  isActive(): boolean {
    return this.acquired && !this.abortController.signal.aborted;
  }

  onLeaseLost(listener: (error: AppError) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  assertHealthy(): void {
    if (this.abortController.signal.aborted) {
      const reason = this.abortController.signal.reason;
      throw reason instanceof AppError
        ? reason
        : createLeaseLostError('in-memory writer lease signal aborted');
    }
    if (!this.acquired || this.writerEpoch === null) {
      throw createLeaseLostError('in-memory writer lease not acquired');
    }
  }

  async verifyHeldOrThrow(): Promise<void> {
    if (this.abortController.signal.aborted) {
      const reason = this.abortController.signal.reason;
      throw reason instanceof AppError
        ? reason
        : createLeaseLostError('in-memory writer lease signal aborted');
    }
    if (this.writerEpoch !== null && !this.acquired) {
      throw createLeaseLostError('in-memory writer lease released');
    }
  }

  async acquireOrFailFast(): Promise<bigint> {
    if (!this.acquired) {
      this.writerEpoch = (this.writerEpoch ?? 0n) + 1n;
      this.acquired = true;
    }
    return this.writerEpoch!;
  }

  async release(): Promise<void> {
    this.acquired = false;
  }

  forceSimulateLeaseLoss(reason = 'simulated in-memory lease loss'): void {
    if (this.abortController.signal.aborted) {
      return;
    }
    this.acquired = false;
    const error = createLeaseLostError(reason);
    this.abortController.abort(error);
    for (const listener of this.listeners) {
      try {
        listener(error);
      } catch {
        // Ignore listener errors
      }
    }
  }
}

export interface WriterEpochFenceOptions {
  leaseManager?: WriterLeaseManager | null;
  isolationLevel?: Prisma.TransactionIsolationLevel;
  maxWait?: number;
  timeout?: number;
}

/**
 * Executes a Prisma write transaction under the single-writer epoch commit fence:
 *   1. Fast-path signal check.
 *   2. Shared transaction advisory lock on WRITER_COMMIT_FENCE (zero contention among healthy writes,
 *      serializes with takeover exclusive lock).
 *   3. SELECT "writerEpoch" FROM "PaperWorkspaceWriterLease" WHERE id = 'singleton' FOR SHARE
 *      (translates 40001 / P2034 under REPEATABLE READ / SERIALIZABLE directly into 503 WORKSPACE_WRITER_LEASE_LOST).
 *   4. Reuses ambient transaction via AsyncLocalStorage to avoid nested transactions.
 */
export async function withWriterEpochFence<T>(
  prisma: PrismaClient,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
  options: WriterEpochFenceOptions = {},
): Promise<T> {
  const leaseManager = options.leaseManager === undefined
    ? activeWriterLeaseManager
    : options.leaseManager;

  const ambient = activeTxStorage.getStore();
  if (ambient) {
    if (leaseManager && leaseManager.mode === 'postgres') {
      leaseManager.assertHealthy();
    }
    return fn(ambient.tx);
  }

  if (leaseManager && leaseManager.mode === 'postgres') {
    leaseManager.assertHealthy();
  }

  const runFenceInTx = async (tx: Prisma.TransactionClient): Promise<bigint | null> => {
    if (!leaseManager || leaseManager.mode !== 'postgres') {
      return null;
    }
    leaseManager.assertHealthy();
    const expectedEpoch = leaseManager.getWriterEpoch();
    if (expectedEpoch === null) {
      throw createLeaseLostError('missing writerEpoch');
    }

    await tx.$queryRaw`SELECT pg_advisory_xact_lock_shared(${WRITER_COMMIT_FENCE_NS}::int4, ${WRITER_COMMIT_FENCE_ID}::int4)::text`;

    let rows: Array<{ writerEpoch: bigint }>;
    try {
      rows = await tx.$queryRaw<Array<{ writerEpoch: bigint }>>`
        SELECT "writerEpoch"
        FROM "PaperWorkspaceWriterLease"
        WHERE "id" = 'singleton'
        FOR SHARE
      `;
    } catch (error) {
      if (isPostgresSerializationConflict(error)) {
        throw createLeaseLostError(
          'writerEpoch row updated concurrently under snapshot isolation (40001/P2034)',
          { expected_epoch: expectedEpoch.toString() },
        );
      }
      throw error;
    }

    leaseManager.assertHealthy();
    const currentEpoch = rows[0]?.writerEpoch !== undefined ? BigInt(rows[0].writerEpoch) : null;
    if (currentEpoch === null || currentEpoch !== expectedEpoch) {
      throw createLeaseLostError('writerEpoch mismatch inside commit fence', {
        expected_epoch: expectedEpoch.toString(),
        observed_epoch: currentEpoch?.toString() ?? null,
      });
    }
    return currentEpoch;
  };

  return skipFenceStorage.run(true, () =>
    prisma.$transaction(
      async (tx) => {
        const epoch = await runFenceInTx(tx);
        return activeTxStorage.run(
          {
            tx,
            fenced: epoch !== null,
            writerEpoch: epoch,
          },
          () => fn(tx),
        );
      },
      {
        isolationLevel: options.isolationLevel,
        maxWait: options.maxWait,
        timeout: options.timeout,
      },
    ),
  );
}

/**
 * Runs a read-only Prisma interactive transaction without attempting a write-epoch
 * FOR SHARE lock (which PostgreSQL forbids inside SET TRANSACTION READ ONLY).
 */
export async function runReadOnlySnapshotTransaction<T>(
  prisma: PrismaClient,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
  options?: { maxWait?: number; timeout?: number },
): Promise<T> {
  return skipFenceStorage.run(true, () =>
    prisma.$transaction(fn, options),
  );
}

/**
 * Attaches automatic writer-epoch commit fencing to a PrismaClient instance so that
 * ALL native repository mutations (interactive $transaction, batch $transaction([...]),
 * and standalone model create/update/upsert/delete calls) are atomically fenced
 * whenever a PostgresWriterLeaseManager is active in this process.
 */
export function attachWriterEpochFence(prisma: PrismaClient): PrismaClient {
  if (fencedPrismaClients.has(prisma)) {
    return prisma;
  }
  fencedPrismaClients.add(prisma);

  const rawTransaction = prisma.$transaction.bind(prisma);

  // Intercept $transaction so native interactive and batch transactions inherit the commit fence
  const wrappedTransaction = (async (
    arg: unknown,
    options?: Record<string, unknown>,
  ): Promise<unknown> => {
    const leaseManager = activeWriterLeaseManager;
    if (
      !leaseManager
      || leaseManager.mode !== 'postgres'
      || skipFenceStorage.getStore()
      || activeTxStorage.getStore()
    ) {
      return rawTransaction(arg as never, options as never);
    }

    if (typeof arg === 'function') {
      return withWriterEpochFence(
        prisma,
        arg as (tx: Prisma.TransactionClient) => Promise<unknown>,
        {
          leaseManager,
          isolationLevel: options?.isolationLevel as Prisma.TransactionIsolationLevel | undefined,
          maxWait: typeof options?.maxWait === 'number' ? options.maxWait : undefined,
          timeout: typeof options?.timeout === 'number' ? options.timeout : undefined,
        },
      );
    }

    if (Array.isArray(arg)) {
      leaseManager.assertHealthy();
      const expectedEpoch = leaseManager.getWriterEpoch();
      if (expectedEpoch === null) {
        throw createLeaseLostError('missing writerEpoch for batch transaction');
      }
      const lockQuery = prisma.$queryRaw`SELECT pg_advisory_xact_lock_shared(${WRITER_COMMIT_FENCE_NS}::int4, ${WRITER_COMMIT_FENCE_ID}::int4)::text`;
      // Avoid constant `1 / 0` inside CASE (PostgreSQL can constant-fold it at plan time).
      // Dividing by runtime COUNT(*) produces 1 when the row matches expectedEpoch and
      // raises runtime 22012 division_by_zero only when the epoch is stale or absent.
      const epochAssertQuery = prisma.$queryRaw`
        SELECT 1 / COUNT(*)::int AS ok
        FROM (
          SELECT "writerEpoch"
          FROM "PaperWorkspaceWriterLease"
          WHERE "id" = 'singleton'
          FOR SHARE
        ) lease
        WHERE lease."writerEpoch" = ${expectedEpoch}::bigint
      `;
      try {
        const results = (await skipFenceStorage.run(true, () =>
          rawTransaction([lockQuery, epochAssertQuery, ...arg] as never, options as never),
        )) as unknown[];
        return results.slice(2);
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        if (
          isPostgresSerializationConflict(error)
          || msg.includes('22012')
          || msg.includes('division by zero')
        ) {
          throw createLeaseLostError('writerEpoch mismatch or serialization conflict in batch transaction', {
            expected_epoch: expectedEpoch.toString(),
          });
        }
        throw error;
      }
    }

    return rawTransaction(arg as never, options as never);
  }) as PrismaClient['$transaction'];

  Object.defineProperty(prisma, '$transaction', {
    value: wrappedTransaction,
    writable: true,
    configurable: true,
  });

  // Fence standalone $executeRaw and $executeRawUnsafe mutations against the writer epoch
  // (closing the in-process lease-loss window before PostgreSQL error/end fires, e.g. writeEmbeddingRetrievalVectors).
  const rawExecuteRaw = prisma.$executeRaw.bind(prisma);
  const rawExecuteRawUnsafe = prisma.$executeRawUnsafe.bind(prisma);

  const wrappedExecuteRaw = ((...args: unknown[]) => {
    const leaseManager = activeWriterLeaseManager;
    if (
      !leaseManager
      || leaseManager.mode !== 'postgres'
      || skipFenceStorage.getStore()
      || activeTxStorage.getStore()
    ) {
      return (rawExecuteRaw as (...a: unknown[]) => unknown)(...args);
    }
    return withWriterEpochFence(
      prisma,
      async (tx) => (tx.$executeRaw as (...a: unknown[]) => Promise<number>)(...args),
      { leaseManager },
    );
  }) as PrismaClient['$executeRaw'];

  const wrappedExecuteRawUnsafe = ((query: string, ...values: unknown[]) => {
    const leaseManager = activeWriterLeaseManager;
    if (
      !leaseManager
      || leaseManager.mode !== 'postgres'
      || skipFenceStorage.getStore()
      || activeTxStorage.getStore()
    ) {
      return rawExecuteRawUnsafe(query, ...values);
    }
    return withWriterEpochFence(
      prisma,
      async (tx) => tx.$executeRawUnsafe(query, ...values),
      { leaseManager },
    );
  }) as PrismaClient['$executeRawUnsafe'];

  Object.defineProperty(prisma, '$executeRaw', {
    value: wrappedExecuteRaw,
    writable: true,
    configurable: true,
  });
  Object.defineProperty(prisma, '$executeRawUnsafe', {
    value: wrappedExecuteRawUnsafe,
    writable: true,
    configurable: true,
  });

  // Intercept standalone mutating model queries executed outside an interactive transaction
  prisma.$use(async (params, next) => {
    const leaseManager = activeWriterLeaseManager;
    if (
      !leaseManager
      || leaseManager.mode !== 'postgres'
      || skipFenceStorage.getStore()
      || activeTxStorage.getStore()
    ) {
      return next(params);
    }

    if (params.model && MUTATING_PRISMA_ACTIONS.has(params.action)) {
      const delegateKey = params.model.charAt(0).toLowerCase() + params.model.slice(1);
      return withWriterEpochFence(
        prisma,
        async (tx) => {
          const txRecord = tx as unknown as Record<
            string,
            Record<string, (args: unknown) => Promise<unknown>> | undefined
          >;
          const delegate = txRecord[delegateKey];
          const method = delegate?.[params.action];
          if (typeof method !== 'function') {
            return next(params);
          }
          return method.call(delegate, params.args);
        },
        { leaseManager },
      );
    }

    if (!params.model && params.action === 'executeRaw') {
      // Standalone $executeRaw / $executeRawUnsafe calls are fenced above via wrappedExecuteRaw*;
      // assertHealthy remains a fail-fast defense-in-depth check.
      leaseManager.assertHealthy();
    }

    return next(params);
  });

  return prisma;
}

export async function acquireWorkspaceDirRegLock(tx: Prisma.TransactionClient): Promise<void> {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(${WORKSPACE_DIR_REG_LOCK_NS}::int4, ${WORKSPACE_DIR_REG_LOCK_ID}::int4)::text`;
}

export async function acquireCheckpointObjectionLock(
  tx: Prisma.TransactionClient,
  titleCardId: string,
): Promise<void> {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(${CHECKPOINT_OBJECTION_LOCK_NS}::int4, hashtext(${titleCardId})::int4)::text`;
}

export async function acquireLiteratureAssetGenLock(
  tx: Prisma.TransactionClient,
  literatureId: string,
): Promise<void> {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(${LITERATURE_ASSET_GEN_LOCK_NS}::int4, hashtext(${literatureId})::int4)::text`;
}

export async function acquireWorkspaceCommandLock(
  tx: Prisma.TransactionClient,
  workspaceId: string,
): Promise<void> {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(${WORKSPACE_COMMAND_LOCK_NS}::int4, hashtext(${workspaceId})::int4)::text`;
}
