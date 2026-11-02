import { preparationIntent } from '../test-support/experiment-preparation-fixture.js';
import { buildApp } from '../app.js';
import type { ExperimentPreparationService } from '../services/experiment-preparation-service.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import { registerExperimentPreparationRoutes } from './experiment-preparation-routes.js';

test('disabled preparation refuses malformed commands before schema or repository access', async () => {
  const app = Fastify();
  await registerExperimentPreparationRoutes(app, null, () => false);
  const base = '/paper-implementation/projects/p/validation-cycles/c/experiment-preparations';
  try {
    for (const url of [base, `${base}/preview`, `${base}/receipt`]) {
      const response = await app.inject({ method: url.endsWith('/receipt') ? 'GET' : 'POST', url, payload: url.endsWith('/receipt') ? undefined : { invalid: true } });
      assert.equal(response.statusCode, 409);
      assert.equal(response.json().error.details.reason_code, 'EXPERIMENT_CONTINUITY_DISABLED');
    }
  } finally { await app.close(); }
});

test('malformed JSON and unknown command fields retain a client error', async () => {
  const app = Fastify();
  const unavailable = new Proxy({} as ExperimentPreparationService, { get() { throw new Error('invalid input must stop before service access'); } });
  await registerExperimentPreparationRoutes(app, unavailable, () => true);
  try {
    const result = await app.inject({ method: 'POST', url: '/paper-implementation/projects/p/validation-cycles/c/experiment-preparations/preview',
      headers: { 'content-type': 'application/json' }, payload: '{broken' });
    assert.equal(result.statusCode, 400);
    const extra = await app.inject({ method: 'POST', url: '/paper-implementation/projects/p/validation-cycles/c/experiment-preparations/preview',
      payload: { ...preparationIntent(), caller_authored_authority: true } });
    assert.equal(extra.statusCode, 400);
  } finally { await app.close(); }
});

test('product composition refuses preparation without the durable paired owners', () => {
  assert.throws(() => buildApp({ backgroundWorkEnabled: false,
    paperImplementationExperimentContinuityEnabled: () => true, paperImplementationExperimentV2AdmissionEnabled: () => true,
    paperImplementationExperimentV2CutoverCommitted: () => true, experimentFoundationV2AssetAuthoringEnabled: () => true,
  }), /Experiment continuity requires durable PI\/EF/);
});
