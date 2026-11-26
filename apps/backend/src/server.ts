import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeLoopbackHost } from '@paper-engineering-assistant/shared/research-lifecycle/loopback-authority';
import { buildApp, getBackendAppControl } from './app.js';
import { setActiveWriterLeaseManager } from './repositories/prisma/writer-lease.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

async function main(): Promise<void> {
  const port = Number(process.env.PORT ?? '3000');
  const rawHost = process.env.HOST ?? '127.0.0.1';
  let normalizedHost: ReturnType<typeof normalizeLoopbackHost>;
  try {
    normalizedHost = normalizeLoopbackHost(rawHost);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(
      `${detail} Update HOST in your local environment file (e.g. replace legacy HOST=0.0.0.0 with HOST=127.0.0.1 or HOST=::1).`,
    );
  }

  const app = buildApp({
    autoStartBackgroundWork: false,
    loopbackSecurityGuardEnabled: true,
    loopbackBoundPort: port,
    repoRoot: REPO_ROOT,
  });
  const control = getBackendAppControl(app);

  const shutdown = async (signalName: string) => {
    app.log.info({ signal: signalName }, 'Shutting down My-Researcher backend...');
    await app.close().catch(() => {});
    process.exit(0);
  };
  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));

  try {
    // Step 1: Acquire single-writer PostgreSQL database lease BEFORE any background recovery or HTTP listen.
    await control.writerLeaseManager.acquireOrFailFast();
    setActiveWriterLeaseManager(control.writerLeaseManager);

    control.writerLeaseManager.onLeaseLost((error) => {
      const detail = error instanceof Error ? error.message : String(error);
      const code =
        typeof error === 'object' && error !== null && 'errorCode' in error
          ? String((error as { errorCode?: unknown }).errorCode ?? '')
          : '';
      console.error(
        `[backend] Single-writer database lease lost${code ? ` (${code})` : ''}: ${detail}`,
      );
      app.log.error({ err: error }, 'Single-writer database lease lost; revoking pairing file and stopping backend.');
      void app.close().finally(() => {
        process.exit(1);
      });
    });

    // Step 2 & 3: Reconcile orphaned commands/runs, await literature orphan cleanup, then start background schedulers.
    await control.startBackgroundWork();

    // Step 4: Listen strictly on the normalized loopback address, then publish single-authority pairing token file.
    await app.listen({ port, host: normalizedHost.bindHost });
    const address = app.server.address();
    const actualPort =
      typeof address === 'object' && address !== null && typeof address.port === 'number'
        ? address.port
        : port;
    control.setBoundPort(actualPort);
    await control.privilegedAuth.publishForListener(normalizedHost.bindHost, actualPort);
  } catch (error) {
    const detail = error instanceof Error ? error.stack ?? error.message : String(error);
    const code =
      typeof error === 'object' && error !== null && 'errorCode' in error
        ? String((error as { errorCode?: unknown }).errorCode ?? '')
        : '';
    console.error(`[backend] Startup failed${code ? ` (${code})` : ''}: ${detail}`);
    app.log.error(error);
    await app.close().catch(() => {});
    process.exit(1);
  }
}

void main();
