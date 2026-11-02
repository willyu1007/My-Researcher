import assert from 'node:assert/strict';
import test from 'node:test';

import Fastify, {
  type FastifyReply,
  type FastifyRequest,
} from 'fastify';

import type { ExperimentFoundationExecutionController } from '../controllers/experiment-foundation-execution-controller.js';
import type { ExperimentFoundationController } from '../controllers/experiment-foundation-controller.js';
import type { PaperImplementationController } from '../controllers/paper-implementation-controller.js';
import { registerExperimentFoundationExecutionRoutes } from './experiment-foundation-execution-routes.js';
import { registerExperimentFoundationRoutes } from './experiment-foundation-routes.js';
import { registerPaperImplementationRoutes } from './paper-implementation-routes.js';

type InjectCommand = {
  method: 'POST' | 'PUT';
  url: string;
};

function controllerProxy<T extends object>(calls: { count: number }): T {
  const handler = async (_request: FastifyRequest, reply: FastifyReply) => {
    calls.count += 1;
    return reply.send({ diagnostic: true });
  };

  return new Proxy({} as T, {
    get() {
      return handler;
    },
  });
}

async function assertLegacyCommandsAreClosed(
  app: ReturnType<typeof Fastify>,
  commands: InjectCommand[],
): Promise<void> {
  for (const command of commands) {
    const response = await app.inject({
      ...command,
      // The cutover rejection occurs onRequest, before legacy schema parsing.
      payload: {},
    });
    assert.equal(response.statusCode, 409, `${command.method} ${command.url}`);
    assert.deepEqual(response.json(), {
      error: {
        code: 'GATE_CONSTRAINT_FAILED',
        message: 'Legacy experiment mutation is unavailable after the v2 cutover.',
        details: {
          reason_code: 'LEGACY_RECORD_NOT_ELIGIBLE',
        },
      },
    });
  }
}

test('committed cutover closes every legacy PI WorkOrder, HarnessRun, live, and monitor mutation before its controller', async () => {
  const calls = { count: 0 };
  const app = Fastify({ logger: false });
  await registerPaperImplementationRoutes(
    app,
    controllerProxy<PaperImplementationController>(calls),
    { cutoverCommitted: true },
  );

  await assertLegacyCommandsAreClosed(app, [
    {
      method: 'POST',
      url: '/paper-implementation/projects/project-1/research-work-orders/drafts',
    },
    {
      method: 'POST',
      url: '/paper-implementation/projects/project-1/research-work-orders/work-order-1/admit',
    },
    {
      method: 'POST',
      url: '/paper-implementation/projects/project-1/research-work-orders/work-order-1/harness-runs',
    },
    {
      method: 'POST',
      url: '/paper-implementation/projects/project-1/research-work-orders/work-order-1/live-experiment-runs/submit',
    },
    {
      method: 'POST',
      url: '/paper-implementation/projects/project-1/research-work-orders/work-order-1/live-experiment-runs/job-1/sync',
    },
    {
      method: 'POST',
      url: '/paper-implementation/projects/project-1/research-work-orders/work-order-1/live-experiment-runs/job-1/collect',
    },
    {
      method: 'POST',
      url: '/paper-implementation/projects/project-1/research-work-orders/work-order-1/live-experiment-runs/job-1/cancel',
    },
    {
      method: 'POST',
      url: '/paper-implementation/projects/project-1/run-monitor-intakes',
    },
  ]);
  assert.equal(calls.count, 0);

  for (const url of [
    '/paper-implementation/projects/project-1/research-work-orders',
    '/paper-implementation/projects/project-1/research-work-orders/work-order-1',
    '/paper-implementation/projects/project-1/research-work-orders/work-order-1/harness-runs',
  ]) {
    const response = await app.inject({ method: 'GET', url });
    assert.equal(response.statusCode, 200, url);
  }
  assert.equal(calls.count, 3);
  await app.close();
});

test('committed cutover closes legacy EF generic, readiness, promotion, and execution mutations while preserving diagnostics', async () => {
  const calls = { count: 0 };
  const app = Fastify({ logger: false });
  await registerExperimentFoundationRoutes(
    app,
    controllerProxy<ExperimentFoundationController>(calls),
    { cutoverCommitted: true },
  );
  await registerExperimentFoundationExecutionRoutes(
    app,
    controllerProxy<ExperimentFoundationExecutionController>(calls),
    { cutoverCommitted: true },
  );

  await assertLegacyCommandsAreClosed(app, [
    { method: 'POST', url: '/experiment-foundation/records' },
    { method: 'PUT', url: '/experiment-foundation/records/dataset_asset/record-1' },
    { method: 'POST', url: '/experiment-foundation/readiness/check' },
    { method: 'POST', url: '/experiment-foundation/candidates/candidate-1/promotion' },
    { method: 'POST', url: '/experiment-foundation/execution/jobs/submit' },
    { method: 'POST', url: '/experiment-foundation/execution/jobs/job-1/sync' },
    { method: 'POST', url: '/experiment-foundation/execution/jobs/job-1/cancel' },
    { method: 'POST', url: '/experiment-foundation/execution/jobs/job-1/collect' },
  ]);
  assert.equal(calls.count, 0);

  for (const url of [
    '/experiment-foundation/records/dataset_asset/record-1',
    '/experiment-foundation/records',
    '/experiment-foundation/readiness/dataset_asset/record-1/latest',
    '/experiment-foundation/readiness',
    '/experiment-foundation/execution/jobs/job-1',
    '/experiment-foundation/execution/jobs',
  ]) {
    const response = await app.inject({ method: 'GET', url });
    assert.equal(response.statusCode, 200, url);
  }
  assert.equal(calls.count, 6);
  await app.close();
});
