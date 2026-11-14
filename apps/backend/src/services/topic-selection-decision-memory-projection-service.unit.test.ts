import assert from 'node:assert/strict';
import test from 'node:test';
import type { PrismaClient } from '@prisma/client';
import { PrismaTopicSelectionControlPlaneRepository } from '../repositories/prisma/prisma-topic-selection-control-plane-repository.js';
import { InMemoryTopicSelectionControlPlaneRepository } from '../repositories/in-memory-topic-selection-control-plane-repository.js';
import { InMemoryTopicSelectionNeedValidationRepository } from '../repositories/in-memory-topic-selection-need-validation-repository.js';
import { InMemoryTopicSelectionRecheckRiskMemoryRepository } from '../repositories/in-memory-topic-selection-recheck-risk-memory-repository.js';
import { InMemoryTopicSelectionV1bTopicQuestionRepository } from '../repositories/in-memory-topic-selection-v1b-topic-question-repository.js';
import { InMemoryTopicSelectionV1bValueAssessmentRepository } from '../repositories/in-memory-topic-selection-v1b-value-assessment-repository.js';
import type { TopicSelectionV1bWorkflowHarnessRunRequest } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1b-workflow-harness-contracts';
import { TopicSelectionControlPlaneService } from './topic-selection-control-plane-service.js';
import { TopicSelectionDecisionMemoryProjectionService, resolveDecisionMemoryPacketFromSourceRefs } from './topic-selection-decision-memory-projection-service.js';

const TITLE = 'scoped-memory';
const ref = (ref_type: string, ref_id: string) => ({ ref_type, ref_id, title_card_id: TITLE });
const request = (attempt = 'first'): TopicSelectionV1bWorkflowHarnessRunRequest => ({
  schema_version: 'TopicSelectionV1bWorkflowHarnessRunRequest@v1', workspace_id: 'workspace', title_card_id: TITLE,
  workflow_run_id: 'workflow', node_attempt_id: attempt, node_id: 'topic-selection.v1b.generate-topic-question-candidates.v1',
  policy_version: 'topic-selection-v1b-workflow-harness@v1', frozen_input: {
    input_contract: 'N5ToN6Handoff@v1', snapshot_kind: 'research_slice',
    source_refs: [ref('research_slice', 'slice')], payload: {},
  },
});

function subject() {
  const memory = new InMemoryTopicSelectionRecheckRiskMemoryRepository();
  const controlPlane = new TopicSelectionControlPlaneService(new InMemoryTopicSelectionControlPlaneRepository());
  const service = new TopicSelectionDecisionMemoryProjectionService({
    recheckRiskMemoryRepository: memory, controlPlaneService: controlPlane,
    needValidationRepository: new InMemoryTopicSelectionNeedValidationRepository(),
    valueAssessmentRepository: new InMemoryTopicSelectionV1bValueAssessmentRepository(),
    topicQuestionRepository: new InMemoryTopicSelectionV1bTopicQuestionRepository(),
  });
  return { memory, controlPlane, service };
}

test('memory is frozen per attempt while new attempts see new history and reject unowned or drifting packets', async () => {
  const ctx = subject();
  const first = await ctx.service.freezeForRequest(request());
  const packetRef = first.frozen_input.source_refs.at(-1)!;
  const original = (await ctx.controlPlane.getArtifactRef(packetRef.ref_id))!;
  assert.deepEqual((original.payload!.entries as unknown[]), []);
  await ctx.memory.createDecisionMemoryEntry({
    decision_memory_entry_id: 'later', workspace_id: 'workspace', title_card_id: TITLE, source_stage: 'v1a',
    source_ref: ref('adjudication_result', 'later'), memory_type: 'recheck_learning', effect_policy: 'warn',
    severity: 'warning', status: 'active', rationale: 'A later result applies only to the new attempt.',
    applicability_scope: {}, payload: {}, evidence_policy: 'not_evidence', created_by: 'human', created_at: '2026-11-15T00:00:00.000Z',
  });
  assert.deepEqual(await ctx.service.freezeForRequest(request()), first);
  const fresh = await ctx.service.freezeForRequest(request('second'));
  const read = (input: TopicSelectionV1bWorkflowHarnessRunRequest) => resolveDecisionMemoryPacketFromSourceRefs({
    sourceRefs: input.frozen_input.source_refs, getArtifactRef: id => ctx.controlPlane.getArtifactRef(id),
    expectedTitleCardId: input.title_card_id, expectedRequest: input,
  });
  assert.equal((await read(first))!.packet.entries.length, 0);
  assert.equal((await read(fresh))!.packet.entries.length, 1);
  await assert.rejects(read({ ...first, node_attempt_id: 'foreign-attempt' }), /owner|identity/);
  await assert.rejects(read({ ...first, workspace_id: 'foreign-workspace' }), /owner|identity/);
  await assert.rejects(read({ ...first, frozen_input: { ...first.frozen_input,
    source_refs: [ref('research_slice', 'slice'), { ...packetRef, title_card_id: 'foreign-title', version_id: 'TopicSelectionDecisionMemoryPacket@v999' }] } }), /scope|identity/);
  await assert.rejects(read({ ...first, frozen_input: { ...first.frozen_input,
    source_refs: [ref('research_slice', 'slice'), { ...packetRef, legacy_ref: { rationale: 'Unissued replacement context.' } }] } }), /identity/);
  await assert.rejects(read({ ...first, frozen_input: { ...first.frozen_input, payload: { changed: true } } }), /identity/);
  await assert.rejects(read({ ...first, frozen_input: { ...first.frozen_input,
    source_refs: [...first.frozen_input.source_refs, packetRef] } }), /at most one/);
  await assert.rejects(resolveDecisionMemoryPacketFromSourceRefs({ sourceRefs: first.frozen_input.source_refs,
    expectedRequest: first, getArtifactRef: async id => {
      const artifact = await ctx.controlPlane.getArtifactRef(id);
      return artifact && { ...artifact, checksum: 'drifted' };
    } }), /checksum/);
  const forged = await ctx.controlPlane.recordWorkflowHarnessArtifactRef({ artifact_kind: 'diagnostic',
    title_card_id: TITLE, workflow_run_id: 'workflow', storage_kind: 'inline', payload: structuredClone(original.payload!), created_by: 'system' });
  await assert.rejects(read({ ...first, frozen_input: { ...first.frozen_input,
    source_refs: [ref('research_slice', 'slice'), ref('artifact_ref', forged.artifact_ref_id)] } }), /owner|identity/);
  const unknown = await ctx.controlPlane.recordArtifactRef({ artifact_kind: 'diagnostic', title_card_id: TITLE,
    payload: { ...original.payload, schema_version: 'TopicSelectionDecisionMemoryPacket@v999' }, created_by: 'system' });
  await assert.rejects(read({ ...first, frozen_input: { ...first.frozen_input,
    source_refs: [ref('artifact_ref', unknown.artifact_ref_id)] } }), /version/);
  assert.deepEqual((await ctx.controlPlane.getArtifactRef(packetRef.ref_id))!.payload, original.payload);
});

test('native frozen memory retains the complete rejection scope, reason and reopening condition', async () => {
  const ctx = subject();
  const reason = 'X'.repeat(300) + ' Only M1 is rejected; the doctoral framework remains open.';
  await ctx.memory.createDecisionMemoryEntry({
    decision_memory_entry_id: 'M1-memory', workspace_id: 'workspace', title_card_id: TITLE,
    source_stage: 'v1a', source_ref: ref('adjudication_result', 'M1-rejection'), target_scope_ref: ref('need_candidate', 'M1'),
    memory_type: 'rejection_reason', effect_policy: 'warn', severity: 'warning', status: 'active',
    rationale: reason, applicability_scope: { claim: 'M1 only' }, payload: { reopening_conditions: ['A different non-reducible claim.'] },
    recheck_condition: 'A different non-reducible claim.', expires_at: '2027-01-01T00:00:00.000Z',
    evidence_policy: 'not_evidence', created_by: 'human', created_at: '2026-11-14T00:00:00.000Z',
  });
  const frozen = await ctx.service.freezeForRequest(request());
  const resolved = await resolveDecisionMemoryPacketFromSourceRefs({ sourceRefs: frozen.frozen_input.source_refs,
    getArtifactRef: id => ctx.controlPlane.getArtifactRef(id), expectedTitleCardId: TITLE, expectedRequest: frozen });
  assert.equal(resolved?.packet.schema_version, 'TopicSelectionDecisionMemoryPacket@v2');
  if (resolved?.packet.schema_version !== 'TopicSelectionDecisionMemoryPacket@v2') throw new Error('Expected native v2 memory.');
  const entry = resolved.packet.entries[0]!;
  assert.equal(entry.reason, reason);
  assert.deepEqual(entry.target_scope_ref, ref('need_candidate', 'M1'));
  assert.deepEqual(entry.applicability_scope, { claim: 'M1 only' });
  assert.equal(entry.effect_policy, 'warn');
  assert.equal(entry.recheck_condition, 'A different non-reducible claim.');
  assert.deepEqual(entry.reopening_conditions, ['A different non-reducible claim.']);
  assert.equal(entry.expires_at, '2027-01-01T00:00:00.000Z');
  assert.equal(resolved.packet.non_authority, true);
  assert.equal(resolved.packet.evidence_policy, 'not_evidence');
  // Real Prisma codec across a controlled JSON/Date database boundary, without a live database.
  const rows = new Map<string, Record<string, unknown>>();
  const prisma = { topicSelectionArtifactRef: {
    create: async ({ data }: { data: Record<string, unknown> }) => {
      const row = { ...JSON.parse(JSON.stringify(data)), createdAt: data.createdAt };
      rows.set(String(data.id), row); return row;
    },
    findUnique: async ({ where }: { where: { id: string } }) => rows.get(where.id) ?? null,
  } } as unknown as PrismaClient;
  const adapter = new PrismaTopicSelectionControlPlaneRepository(prisma);
  const artifact = (await ctx.controlPlane.getArtifactRef(resolved.ref.ref_id))!;
  assert.deepEqual(await adapter.createArtifactRef(artifact), artifact);
  const restored = await resolveDecisionMemoryPacketFromSourceRefs({ sourceRefs: frozen.frozen_input.source_refs,
    getArtifactRef: id => adapter.findArtifactRefById(id), expectedTitleCardId: TITLE, expectedRequest: frozen });
  assert.deepEqual(restored!.packet, resolved.packet);
  assert.equal(restored!.hash, resolved.hash);
});

test('new memory keeps tie ordering stable without changing the historical v1 projection', async () => {
  const ctx = subject();
  for (const id of ['b', 'a']) await ctx.memory.createDecisionMemoryEntry({
    decision_memory_entry_id: id, title_card_id: TITLE, source_stage: 'v1a', source_ref: ref('adjudication_result', id),
    memory_type: 'recheck_learning', effect_policy: 'warn', severity: 'info', status: 'dismissed',
    rationale: `Only the ${id} claim was evaluated.`, applicability_scope: {}, payload: {},
    evidence_policy: 'not_evidence', created_by: 'human', created_at: '2026-11-14T00:00:00.000Z',
  });
  const legacy = await ctx.service.buildPacket({ title_card_id: TITLE });
  assert.deepEqual(legacy.entries.map(entry => entry.source_ref.ref_id), ['b', 'a']);
  const first = await ctx.service.freezeForRequest(request());
  const firstBody = (await ctx.controlPlane.getArtifactRef(first.frozen_input.source_refs.at(-1)!.ref_id))!.payload!;
  assert.deepEqual((firstBody.entries as Array<{ source_ref: { ref_id: string } }>).map(entry => entry.source_ref.ref_id), ['a', 'b']);
  const list = ctx.memory.listDecisionMemoryEntriesByTitleCardId.bind(ctx.memory);
  ctx.memory.listDecisionMemoryEntriesByTitleCardId = async title => (await list(title)).reverse();
  const second = await ctx.service.freezeForRequest(request('second'));
  const secondBody = (await ctx.controlPlane.getArtifactRef(second.frozen_input.source_refs.at(-1)!.ref_id))!.payload!;
  assert.deepEqual(firstBody.entries, secondBody.entries);
});

test('legacy memory stays byte-stable for readback and cannot authorize a fresh memory path', async () => {
  const ctx = subject();
  const { ref: packetRef, packet, hash } = await ctx.service.recordPacketArtifact({ title_card_id: TITLE });
  const before = await ctx.controlPlane.getArtifactRef(packetRef.ref_id);
  const resolved = await resolveDecisionMemoryPacketFromSourceRefs({ sourceRefs: [packetRef],
    getArtifactRef: id => ctx.controlPlane.getArtifactRef(id), expectedTitleCardId: TITLE });
  assert.deepEqual(resolved!.packet, packet);
  assert.equal(resolved!.hash, hash);
  const fresh = request(); fresh.frozen_input.source_refs.push(packetRef);
  await assert.rejects(resolveDecisionMemoryPacketFromSourceRefs({ sourceRefs: fresh.frozen_input.source_refs,
    getArtifactRef: id => ctx.controlPlane.getArtifactRef(id), expectedTitleCardId: TITLE, expectedRequest: fresh }), /legacy|native v2/);
  assert.deepEqual(await ctx.controlPlane.getArtifactRef(packetRef.ref_id), before);
});
