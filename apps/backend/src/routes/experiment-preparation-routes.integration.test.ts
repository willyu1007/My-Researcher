import { buildApp } from '../app.js';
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

test('product composition refuses preparation without the durable paired owners', () => {
  assert.throws(() => buildApp({ backgroundWorkEnabled: false,
    paperImplementationExperimentContinuityEnabled: () => true, paperImplementationExperimentV2AdmissionEnabled: () => true,
    paperImplementationExperimentV2CutoverCommitted: () => true, experimentFoundationV2AssetAuthoringEnabled: () => true,
  }), /Experiment continuity requires durable PI\/EF/);
});
