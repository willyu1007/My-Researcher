import { normalizeLoopbackHost } from '@paper-engineering-assistant/shared/research-lifecycle/loopback-authority';
import { buildApp, getBackendAppControl } from './app.js';
import { setActiveWriterLeaseManager } from './repositories/prisma/writer-lease.js';

async function main(): Promise<void> {
  const port = Number(process.env.PORT ?? '3000');
  const rawHost = process.env.HOST ?? '127.0.0.1';
  const normalizedHost = normalizeLoopbackHost(rawHost);

  const app = buildApp({ autoStartBackgroundWork: false });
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
      app.log.error({ err: error }, 'Single-writer database lease lost; stopping backend.');
      void app.close().finally(() => {
        process.exit(1);
      });
    });

    // Step 2 & 3: Reconcile orphaned commands/runs, await literature orphan cleanup, then start background schedulers.
    await control.startBackgroundWork();

    // Step 4: Listen strictly on the normalized loopback address.
    await app.listen({ port, host: normalizedHost.bindHost });
  } catch (error) {
    app.log.error(error);
    await app.close().catch(() => {});
    process.exit(1);
  }
}

void main();
