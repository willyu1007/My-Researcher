import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import * as validationContracts from './paper-implementation-validation-contracts.js';

type JsonSchema = Readonly<Record<string, unknown>>;

async function validateWithSchema(schema: JsonSchema, payload: object) {
  const app = Fastify();
  app.post('/validate', { schema: { body: schema } }, async () => ({ ok: true }));
  await app.ready();
  const response = await app.inject({
    method: 'POST',
    url: '/validate',
    payload,
  });
  await app.close();
  return response.statusCode;
}

test('legacy ValidationCycle write contracts expose no caller-authored conclusion fields while reads preserve them', async () => {
  const writeProperties = validationContracts.completeValidationCycleRequestSchema.properties;
  for (const field of [
    'lifecycle_status',
    'execution_status',
    'outputs',
    'cycle_assessment',
    'decision_exit',
  ]) {
    assert.equal(Object.hasOwn(writeProperties, field), false);
  }
  assert.equal(
    Object.hasOwn(
      validationContracts.createValidationCycleDraftRequestSchema.properties,
      'decision_exit',
    ),
    false,
  );
  assert.equal(
    Object.hasOwn(validationContracts.admitValidationCycleRequestSchema.properties, 'decision_exit'),
    false,
  );
  assert.equal(
    await validateWithSchema(validationContracts.completeValidationCycleRequestSchema, {}),
    200,
  );
  assert.equal(
    Object.hasOwn(validationContracts.validationCycleSchema.properties, 'cycle_assessment'),
    true,
  );
  assert.equal(
    Object.hasOwn(validationContracts.validationCycleSchema.properties, 'decision_exit'),
    true,
  );
  assert.equal(
    Object.hasOwn(validationContracts.validationCycleSchema.properties, 'outputs'),
    true,
  );
});
