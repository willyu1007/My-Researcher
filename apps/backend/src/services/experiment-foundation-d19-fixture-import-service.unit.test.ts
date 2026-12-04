import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import test from 'node:test';

import { AppError } from '../errors/app-error.js';
import type {
  ExperimentFoundationV2Repository,
  ExperimentFoundationV2UnitOfWork,
} from '../repositories/experiment-foundation-v2.repository.js';
import { InMemoryExperimentFoundationV2Repository } from '../repositories/in-memory-experiment-foundation-v2-repository.js';
import {
  EXPERIMENT_FOUNDATION_D19_FIXTURE_IMPORT_CONFLICT,
  importExperimentFoundationD19TypedFixture,
} from './experiment-foundation-d19-fixture-import-service.js';
import {
  parseExperimentFoundationD19SourcePolicyAttestation,
  type ExperimentFoundationD19SourcePolicyAttestation,
} from './experiment-foundation-d19-source-policy.js';
import { ExperimentFoundationV2Service } from './experiment-foundation-v2-service.js';

const SOURCE_POLICY_URL = new URL(
  './test-fixtures/experiment-foundation-d19-source-policy-attestation.fixture.json',
  import.meta.url,
);

test('D-19 importer resumes exact prefixes after failures at identity, freeze, and lifecycle boundaries', async () => {
  const sourcePolicy = await reviewedSourcePolicy();
  for (const failAt of [2, 4, 6, 8, 31, 73]) {
    const durable = new InMemoryExperimentFoundationV2Repository();
    const failOnce = failingOnceRepository(durable, failAt);
    await assert.rejects(
      importExperimentFoundationD19TypedFixture(failOnce, sourcePolicy),
      /injected importer crash/,
    );

    const resumed = await importExperimentFoundationD19TypedFixture(failOnce, sourcePolicy);
    assert.equal(resumed.fixture.evaluation_protocol_readiness.attestation.status, 'passed');
    assert.equal(exactRefs(resumed).length, 23);

    const replay = await importExperimentFoundationD19TypedFixture(durable, sourcePolicy);
    assert.deepEqual(replay.counters, {
      asset_identities: { created: 0, exact_reused: 23 },
      asset_revisions: { created: 0, exact_reused: 23 },
      lifecycle_events: { created: 0, exact_reused: 48 },
      readiness_attestations: { created: 0, exact_reused: 23 },
    });
  }
});

test('D-19 importer fails closed when a reserved logical id has changed semantic content', async () => {
  const repository = new InMemoryExperimentFoundationV2Repository();
  const service = new ExperimentFoundationV2Service(repository);
  await service.createAssetDraft({
    asset_type: 'DataPolicy',
    logical_id: 'd19-data-policy-wikipedia',
    draft_content: {
      schema_version: 'v1',
      policy_key: 'conflicting-policy',
      display_name: 'Conflicting policy',
      license_expression: 'LicenseRef-Conflict',
      access_level: 'restricted',
      source_terms_uri: 'https://example.com/conflict',
      redistribution_allowed: false,
      commercial_use_allowed: false,
      use_constraints: ['conflict'],
    },
  });

  await assertImportConflict(
    importExperimentFoundationD19TypedFixture(repository, await reviewedSourcePolicy()),
  );
});

test('D-19 importer reports permanent family-key conflicts cleanly when another logical id owns the family key', async () => {
  const repository = new InMemoryExperimentFoundationV2Repository();
  const service = new ExperimentFoundationV2Service(repository);
  await service.createAssetDraft({
    asset_type: 'DataPolicy',
    logical_id: 'foreign-wiki-policy-owner',
    draft_content: {
      schema_version: 'v1',
      policy_key: 'wikimedia-enwiki-text-cc-by-sa-4.0',
      display_name: 'Foreign Wikipedia policy owner',
      license_expression: 'CC-BY-SA-4.0',
      access_level: 'open',
      source_terms_uri: 'https://example.com/foreign-wiki',
      redistribution_allowed: true,
      commercial_use_allowed: true,
      use_constraints: ['foreign-owner'],
    },
  });

  await assert.rejects(
    importExperimentFoundationD19TypedFixture(repository, await reviewedSourcePolicy()),
    (error) => {
      assert.ok(error instanceof AppError);
      assert.equal(error.statusCode, 409);
      assert.equal(error.details?.reason_code, EXPERIMENT_FOUNDATION_D19_FIXTURE_IMPORT_CONFLICT);
      assert.match(error.message, /wikimedia-enwiki-text-cc-by-sa-4\.0/);
      assert.match(error.message, /foreign-wiki-policy-owner/);
      assert.doesNotMatch(error.message, /disappeared during replay/);
      assert.deepEqual(error.details?.conflict, {
        asset_type: 'DataPolicy',
        family_key: 'wikimedia-enwiki-text-cc-by-sa-4.0',
        requested_logical_id: 'd19-data-policy-wikipedia',
        existing_logical_id: 'foreign-wiki-policy-owner',
        existing_current_revision_id: null,
        existing_draft_state_version: 1,
      });
      return true;
    },
  );

  const foreignAfter = await repository.runInTransaction((tx) =>
    tx.findAssetIdentity('DataPolicy', 'foreign-wiki-policy-owner'),
  );
  assert.equal(
    foreignAfter?.asset_type === 'DataPolicy' && foreignAfter.asset.data_policy_draft?.display_name,
    'Foreign Wikipedia policy owner',
  );
});

async function reviewedSourcePolicy(): Promise<ExperimentFoundationD19SourcePolicyAttestation> {
  return parseExperimentFoundationD19SourcePolicyAttestation(
    JSON.parse(await fs.readFile(SOURCE_POLICY_URL, 'utf8')) as unknown,
  );
}

function exactRefs(result: Awaited<ReturnType<typeof importExperimentFoundationD19TypedFixture>>) {
  return [
    ...result.fixture.data_policies,
    ...result.fixture.datasets,
    ...result.fixture.metric_definitions,
    result.fixture.benchmark,
    result.fixture.evaluation_protocol,
  ];
}

function failingOnceRepository(
  durable: ExperimentFoundationV2Repository,
  failAt: number,
): ExperimentFoundationV2Repository {
  let transactionCount = 0;
  let failed = false;
  return {
    async runInTransaction<T>(
      operation: (unitOfWork: ExperimentFoundationV2UnitOfWork) => Promise<T>,
    ): Promise<T> {
      transactionCount += 1;
      if (!failed && transactionCount === failAt) {
        failed = true;
        throw new Error(`injected importer crash at transaction ${failAt}`);
      }
      return durable.runInTransaction(operation);
    },
  };
}

async function assertImportConflict(promise: Promise<unknown>): Promise<void> {
  await assert.rejects(
    promise,
    (error) => error instanceof AppError
      && error.statusCode === 409
      && error.details?.reason_code === EXPERIMENT_FOUNDATION_D19_FIXTURE_IMPORT_CONFLICT,
  );
}
