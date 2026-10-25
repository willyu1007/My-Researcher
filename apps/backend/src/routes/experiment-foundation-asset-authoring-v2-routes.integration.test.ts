import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import { ExperimentFoundationAssetAuthoringV2Controller } from '../controllers/experiment-foundation-asset-authoring-v2-controller.js';
import { InMemoryExperimentFoundationV2Repository } from '../repositories/in-memory-experiment-foundation-v2-repository.js';
import { InMemoryExperimentFoundationExecutionBundleV2Repository } from '../repositories/in-memory-experiment-foundation-execution-bundle-v2-repository.js';
import { ExperimentFoundationV2Service } from '../services/experiment-foundation-v2-service.js';
import { ExperimentFoundationExecutionBundleV2Service } from '../services/experiment-foundation-execution-bundle-v2-service.js';
import { createHfJobsFixture } from '../services/experiment-foundation-hf-jobs-v1-test-fixture.js';
import { materializeCanaryAssets } from '../test-support/hf-ag-news-canary-authority-fixture.js';
import { registerExperimentFoundationAssetAuthoringV2Routes } from './experiment-foundation-asset-authoring-v2-routes.js';

const base = '/experiment-foundation/v2';
test('all five asset families create, update, freeze, activate and attest over HTTP', async () => {
  const { app, assets } = await application(true);
  async function command<T>(method: 'POST' | 'PUT', url: string, payload: object): Promise<T> {
    const response = await app.inject({ method, url, payload });
    assert.ok([200, 201].includes(response.statusCode), `${url}: ${response.body}`);
    return response.json<T>();
  }
  try {
    const fixture = await materializeCanaryAssets({
      async createAssetDraft(input) {
        const { asset_type, ...body } = input;
        const result = await command<Awaited<ReturnType<typeof assets.createAssetDraft>>>('POST', `${base}/assets/${asset_type}/drafts`, body);
        assert.equal(result.asset_type, asset_type);
        const url = `${base}/assets/${asset_type}/${input.logical_id}/draft`;
        const updated = await command<typeof result>('PUT', url, { draft_content: input.draft_content, expected_state_version: 1 });
        assert.equal(updated.asset.draft_state_version, 2);
        const stale = await app.inject({ method: 'PUT', url, payload: { draft_content: input.draft_content, expected_state_version: 1 } });
        assert.equal(stale.statusCode, 409);
        assert.equal(stale.json().error.details.reason_code, 'ASSET_DRAFT_CAS_CONFLICT');
        return result;
      },
      async freezeAssetDraft(input) {
        const { asset_type, logical_id, ...body } = input;
        const url = `${base}/assets/${asset_type}/${logical_id}/freeze`;
        const result = await command<Awaited<ReturnType<typeof assets.freezeAssetDraft>>>('POST', url, { ...body, expected_state_version: 2 });
        assert.equal(result.replayed, false);
        const replay = await command<typeof result>('POST', url, body);
        assert.equal(replay.replayed, true);
        assert.deepEqual(replay.exact_ref, result.exact_ref);
        assert.equal(result.exact_ref.asset_type, asset_type);
        return result;
      },
      async appendLifecycleEvent(input) {
        const { asset, ...body } = input;
        return command('POST', `${base}/assets/${asset.asset_type}/${asset.logical_id}/revisions/${asset.revision_id}/lifecycle-events`,
          { ...body, revision_sequence: asset.revision_sequence, content_hash: asset.content_hash });
      },
      async createReadinessAttestation(input) {
        const result = await command<Awaited<ReturnType<typeof assets.createReadinessAttestation>>>('POST', `${base}/readiness-attestations`, input);
        assert.equal(result.attestation.status, 'passed');
        const replay = await command<typeof result>('POST', `${base}/readiness-attestations`, input);
        assert.equal(replay.replayed, true);
        return result;
      },
    });
    assert.equal(fixture.refs.length, 6);
  } finally { await app.close(); }
});

test('bundle v3 draft, replay, CAS update and freeze preserve exact service records', async () => {
  const { app } = await application(true);
  const url = `${base}/execution-bundles/canary`;
  const content = createHfJobsFixture().prerequisite.execution_bundle_revision.revision_content;
  const body = { display_name: 'Canary', expected_draft_version: null, draft_content: content };
  try {
    const draft = await app.inject({ method: 'PUT', url: `${url}/draft`, payload: body });
    assert.equal(draft.statusCode, 200, draft.body);
    assert.deepEqual(draft.json().draft.draft_content, content);
    assert.equal((await app.inject({ method: 'PUT', url: `${url}/draft`, payload: body })).json().replayed, true);
    const updated = await app.inject({ method: 'PUT', url: `${url}/draft`, payload: { ...body, expected_draft_version: 1 } });
    assert.equal(updated.json().draft.draft_version, 2);
    const stale = await app.inject({ method: 'POST', url: `${url}/freeze`, payload: { expected_draft_version: 1 } });
    assert.equal(stale.statusCode, 409);
    const frozen = await app.inject({ method: 'POST', url: `${url}/freeze`, payload: { expected_draft_version: 2 } });
    assert.equal(frozen.statusCode, 200, frozen.body);
    assert.equal(frozen.json().readiness.outcome, 'passed');
    assert.equal(frozen.json().revision.revision_sequence, 1);
    assert.deepEqual(frozen.json().revision.revision_content, content);
    assert.equal((await app.inject({ method: 'POST', url: `${url}/freeze`, payload: { expected_draft_version: 2 } })).json().replayed, true);
    await app.inject({ method: 'PUT', url: `${url}/draft`, payload: { ...body, expected_draft_version: 2 } });
    const contentReplay = await app.inject({ method: 'POST', url: `${url}/freeze`, payload: { expected_draft_version: 3 } });
    assert.equal(contentReplay.json().replayed, true);
    assert.deepEqual(contentReplay.json().revision, frozen.json().revision);
    assert.equal(contentReplay.json().draft.draft_version, 3);
  } finally { await app.close(); }
});

const endpoints = [
  ['POST', '/assets/DataPolicy/drafts'], ['PUT', '/assets/DataPolicy/missing/draft'],
  ['POST', '/assets/DataPolicy/missing/freeze'], ['POST', '/assets/DataPolicy/missing/revisions/missing/lifecycle-events'],
  ['POST', '/readiness-attestations'], ['PUT', '/execution-bundles/missing/draft'], ['POST', '/execution-bundles/missing/freeze'],
] as const;

test('disabled capability precedes malformed JSON, schema validation and repository access on all routes', async () => {
  const { app } = await application(false);
  try {
    for (const [method, path] of endpoints) {
      const response = await app.inject({ method, url: base + path, headers: { 'content-type': 'application/json' }, payload: '{bad' });
      assert.equal(response.statusCode, 409, response.body);
      assert.equal(response.json().error.details.reason_code, 'EF_V2_ASSET_AUTHORING_DISABLED');
    }
  } finally { await app.close(); }
});

test('validation rejects caller authority, nested extras, wrong asset type and missing refs', async () => {
  const { app } = await application(true);
  try {
    for (const [method, path] of endpoints) {
      const response = await app.inject({ method, url: base + path, payload: { content_hash: 'caller', readiness_outcome: 'passed' } });
      assert.equal(response.statusCode, 400);
      assert.equal(response.json().error.code, 'INVALID_PAYLOAD');
    }
    const content = createHfJobsFixture().prerequisite.execution_bundle_revision.revision_content;
    const nested = await app.inject({ method: 'PUT', url: `${base}/execution-bundles/bad/draft`,
      payload: { display_name: 'Bad', expected_draft_version: null, draft_content: { ...content, readiness: 'passed' } } });
    assert.equal(nested.statusCode, 400);
    const missing = await app.inject({ method: 'POST', url: `${base}/assets/DataPolicy/missing/freeze`,
      payload: { expected_state_version: 1, business_idempotency_key: 'missing' } });
    assert.equal(missing.statusCode, 404);
    for (const type of ['Unknown', 'Dataset']) {
      const result = await app.inject({ method: 'POST', url: `${base}/assets/${type}/drafts`,
        payload: { logical_id: 'wrong', draft_content: { schema_version: 'v1', policy_key: 'wrong', display_name: 'Wrong',
          license_expression: 'MIT', access_level: 'open', source_terms_uri: 'https://example.test',
          redistribution_allowed: true, commercial_use_allowed: true, use_constraints: [] } } });
      assert.equal(result.statusCode, 400, result.body);
    }
  } finally { await app.close(); }
});

async function application(enabled: boolean) {
  const app = Fastify({ logger: false });
  const repository = enabled ? new InMemoryExperimentFoundationV2Repository()
    : new Proxy(new InMemoryExperimentFoundationV2Repository(), { get() { throw new Error('unexpected repository access'); } });
  const assets = new ExperimentFoundationV2Service(repository);
  const bundles = new ExperimentFoundationExecutionBundleV2Service({ repository: enabled
    ? new InMemoryExperimentFoundationExecutionBundleV2Repository()
    : new Proxy(new InMemoryExperimentFoundationExecutionBundleV2Repository(), { get() { throw new Error('unexpected bundle repository access'); } }) });
  await registerExperimentFoundationAssetAuthoringV2Routes(app, new ExperimentFoundationAssetAuthoringV2Controller(assets, bundles), { enabled: () => enabled });
  return { app, assets, bundles };
}
