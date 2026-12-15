// Run with node --import tsx. No admission, authorization or run endpoints.
import assert from 'node:assert/strict';
import { request as httpRequest } from 'node:http';
import { fileURLToPath } from 'node:url';
import { Ajv } from 'ajv';
import {
  experimentPreparationIntentSchema, experimentPreparationPreviewSchema,
  hashExperimentPreparation, PAPER2_REPLAY_TEMPLATE,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-experiment-preparation-contracts';
import {
  computeLocalArtifactDigestV1, computeLocalChecksumManifestV1, resolveLocalWorkspacePathV1,
} from '../src/services/experiment-foundation-local-process-payload-v1-service.ts';
import { preparationSemanticPlan, preparationTemplateHash } from '../src/services/experiment-preparation-template.ts';
import { paper2ReplayMaterials, replaySourceDesign } from '../src/services/paper2-preparation-replay.ts';

const [origin, project, cycle, branch, mode, ...extra] = process.argv.slice(2);
if (!/^http:\/\/127\.0\.0\.1:\d+$/u.test(origin) || ![project, cycle, branch].every((id) => id && /^[\w-]+$/u.test(id))
  || !['--intent-only', '--preview'].includes(mode) || extra.length) {
  throw new Error('Expected http://127.0.0.1:PORT PROJECT_ID CYCLE_ID BRANCH_ID --intent-only|--preview');
}

const root = fileURLToPath(new URL('../../../', import.meta.url));
const materials = paper2ReplayMaterials();
const path = (relative) => resolveLocalWorkspacePathV1(root, relative);
assert.equal(computeLocalArtifactDigestV1(path(materials.code_relative_path)), materials.code_digest);
for (const input of ['corpus', 'vocab']) {
  assert.deepEqual(computeLocalChecksumManifestV1(path(materials[input + '_relative_path'])),
    materials[input + '_checksum_manifest']);
}

const projectBase = origin + '/paper-implementation/projects/' + project;
const preparations = projectBase + '/validation-cycles/' + cycle + '/experiment-preparations';
async function request(url, previewIntent) {
  if (previewIntent) assert.equal(url, preparations + '/preview');
  const response = await new Promise((resolve, reject) => {
    const req = httpRequest(url, {
      signal: AbortSignal.timeout(15_000), method: previewIntent ? 'POST' : 'GET',
      headers: previewIntent ? { 'content-type': 'application/json' } : {},
    }, resolve);
    req.on('error', reject);
    req.end(previewIntent ? JSON.stringify(previewIntent) : undefined);
  });
  let content = '';
  for await (const chunk of response.setEncoding('utf8')) content += chunk;
  const data = JSON.parse(content);
  if (response.statusCode !== 200) {
    throw new Error(`HTTP ${response.statusCode} ${data.error?.code} ${data.error?.details?.reason_code ?? data.error?.message}`);
  }
  return data;
}

const history = await request(projectBase + '/workorder-branches/' + branch + '/revision-history');
assert.equal(history.implementation_project_id, project);
assert.equal(history.validation_cycle_id, cycle);
assert.equal(history.branch_id, branch);
const current = history.revisions.filter((r) => r.is_current_admitted && r.is_head_run_source);
assert.equal(current.length, 1, 'Expected one admitted revision with the current head run');
const key = current[0].admission.business_idempotency_key;
assert.match(key, /^preparation:[\w-]+$/u);
const id = key.slice('preparation:'.length);
const receipt = await request(preparations + '/' + id);
assert.equal(receipt.implementation_project_id, project);
assert.equal(receipt.validation_cycle_id, cycle);
assert.equal(receipt.completed_branch_id, branch);
assert.equal(receipt.completed_revision_id, current[0].work_order_revision_id);
const { preview_hash: hash, ...body } = receipt.preview;
assert.equal(hashExperimentPreparation(body), hash);
const intent = {
  template_id: PAPER2_REPLAY_TEMPLATE, branch_key: history.branch_key, execution_intent: 'prepare_only',
  assertion_refs: body.intent.assertion_refs, source: { kind: 'preparation_replay', preparation_id: id, preview_hash: hash },
  materials, resources: { execution_flavor: 'local-cpu', timeout_seconds: 600 },
};
const ajv = new Ajv({ strict: false });
assert.ok(ajv.validate(experimentPreparationIntentSchema, intent), ajv.errorsText());
const design = replaySourceDesign(intent, receipt, {
  currentRevisionId: current[0].work_order_revision_id, headRevisionId: current[0].work_order_revision_id,
  retiredAt: history.retired_at ?? null,
});
const plan = preparationSemanticPlan(intent, design);
assert.deepEqual(plan.graph.admission.branch_frame, body.semantic_plan.graph.admission.branch_frame);
if (mode === '--intent-only') {
  console.log(JSON.stringify(intent, null, 2));
} else {
  const preview = await request(preparations + '/preview', intent);
  assert.ok(ajv.validate(experimentPreparationPreviewSchema, preview), ajv.errorsText());
  const { preview_hash, ...content } = preview;
  assert.equal(preview_hash, hashExperimentPreparation(content));
  assert.equal(content.implementation_project_id, project);
  assert.equal(content.validation_cycle_id, cycle);
  assert.deepEqual(content.intent, intent);
  assert.deepEqual(content.design, design);
  assert.equal(content.template_hash, preparationTemplateHash(PAPER2_REPLAY_TEMPLATE));
  assert.deepEqual(content.semantic_plan, plan);
  console.log(JSON.stringify(preview, null, 2));
}
