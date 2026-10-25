import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import * as authoringContracts from './experiment-foundation-asset-authoring-v2-schemas.js';
import * as authorizationContracts from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-execution-authorization-v2-contracts';
import { executionAttemptV2EnvelopeSchema } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-execution-v2-contracts';

const repoRoot = path.resolve(import.meta.dirname, '../../../../');
const openapiPath = path.join(repoRoot, 'docs/context/api/openapi.yaml');
const INT32_MIN = -2_147_483_648;
const INT32_MAX = 2_147_483_647;
const T132_SCHEMA_NAMES = [
  'ExperimentFoundationProviderPayloadV2',
  'ExperimentFoundationExecutionAttemptV2',
  'ExperimentFoundationWorkflowSimulationV2Status',
  'ExperimentV2ExactAssetRevisionRef',
  'PaperImplementationExperimentV2RequiredResultContract',
  'PaperImplementationExperimentV2ExactCellInput',
  'PaperImplementationExperimentV2AdmissionRequest',
  'PaperImplementationExperimentV2AdmissionResponse',
] as const;

function extractSchemaBlock(source: string, schemaName: string): string {
  const lines = source.split('\n');
  const start = lines.findIndex((line) => line === `    ${schemaName}:`);
  assert.notEqual(start, -1, `Schema block ${schemaName} should exist in OpenAPI.`);
  let end = lines.length;
  for (let index = start + 1; index < lines.length; index += 1) {
    if (lines[index]!.startsWith('    ') && !lines[index]!.startsWith('      ')) {
      end = index;
      break;
    }
  }
  return lines.slice(start, end).join('\n');
}

test('T-132 OpenAPI integer fields match PostgreSQL Int and shared contract bounds', () => {
  const source = fs.readFileSync(openapiPath, 'utf8');
  const blocks = T132_SCHEMA_NAMES.map((name) => extractSchemaBlock(source, name)).join('\n');
  const integerLines = blocks.split('\n').filter((line) => /\btype: integer\b/.test(line));

  assert.equal(integerLines.length, 22, 'The reviewed T-132 integer field census drifted.');
  for (const line of integerLines) {
    assert.match(line, /format: int32/);
    assert.match(line, new RegExp(`maximum: ${INT32_MAX}`));
  }

  const seedLines = integerLines.filter((line) => /\bseed:/.test(line));
  assert.equal(seedLines.length, 2);
  for (const line of seedLines) {
    assert.match(line, new RegExp(`minimum: ${INT32_MIN}`));
  }
});

test('execution authorization OpenAPI schemas exactly match the shared JSON schemas', () => {
  const source = fs.readFileSync(openapiPath, 'utf8');
  for (const [name, schema] of Object.entries(authorizationContracts)) {
    if (!name.endsWith('Schema')) continue;
    const openapiName = name[0]!.toUpperCase() + name.slice(1, -'Schema'.length);
    const documented: unknown = JSON.parse(extractSchemaBlock(source, openapiName).split('\n').slice(1).join('\n'));
    assert.deepEqual(documented, schema, openapiName);
  }
});


test('asset authoring OpenAPI schemas resolve to the exact route schemas', () => {
  const source = fs.readFileSync(openapiPath, 'utf8');
  function resolve(value: unknown): unknown {
    if (value === null || typeof value !== 'object') return value;
    if (Array.isArray(value)) return value.map(resolve);
    const object = value as Record<string, unknown>;
    if (typeof object.$ref === 'string') {
      const name = object.$ref.split('/').at(-1)!;
      return resolve(JSON.parse(extractSchemaBlock(source, name).split('\n').slice(1).join('\n')));
    }
    return Object.fromEntries(Object.entries(object).map(([key, item]) => [key, resolve(item)]));
  }
  for (const [name, schema] of Object.entries(authoringContracts)) {
    const openapiName = name[0]!.toUpperCase() + name.slice(1, -'Schema'.length);
    const documented: unknown = JSON.parse(extractSchemaBlock(source, openapiName).split('\n').slice(1).join('\n'));
    assert.deepEqual(resolve(documented), schema, openapiName);
  }
});

test('real-provider cancel OpenAPI response exactly matches the served envelope schema', () => {
  const source = fs.readFileSync(openapiPath, 'utf8');
  const documented: unknown = JSON.parse(extractSchemaBlock(
    source,
    'ExperimentFoundationRealProviderExecutionAttemptV2Response',
  ).split('\n').slice(1).join('\n'));
  assert.deepEqual(documented, executionAttemptV2EnvelopeSchema);
});
