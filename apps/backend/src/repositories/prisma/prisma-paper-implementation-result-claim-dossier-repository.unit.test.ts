import assert from 'node:assert/strict';
import test from 'node:test';

import { Prisma, type PrismaClient } from '@prisma/client';
import type {
  ClaimCandidate,
  ClosedResultInterpretationPacketV2,
  ResultInterpretationPacket,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-result-claim-dossier-contracts';
import {
  serverHashPaperImplementationResultInterpretationPacketV2,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-v2-canonical-hash';
import type {
  TopicSelectionFunctionalRef,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';

import { PrismaPaperImplementationResultClaimDossierRepository } from './prisma-paper-implementation-result-claim-dossier-repository.js';
import { pinN7ClaimReceiptSnapshot } from '../../services/n7-claim-receipt-snapshot.js';
import { AppError } from '../../errors/app-error.js';
import { createN7DeferredCatalogue } from '../../services/n7-deferred-obligation-service.js';
import type { N7DeferredMapping } from '@paper-engineering-assistant/shared/research-lifecycle/n7-deferred-obligation-contracts';

const NOW = '2026-05-21T00:00:00.000Z';
const PROJECT_ID = 'implementation_project_001';

type StoredRow = Record<string, unknown> & { id: string };

function ref(refType: string, refId: string, versionId: string | null = null): TopicSelectionFunctionalRef {
  return {
    ref_type: refType,
    ref_id: refId,
    title_card_id: 'title_card_001',
    version_id: versionId,
  };
}

function makeResultPacket(): ResultInterpretationPacket {
  return {
    result_interpretation_packet_id: 'result_interpretation_packet_001',
    implementation_project_id: PROJECT_ID,
    validation_cycle_id: 'validation_cycle_001',
    experiment_plan_light_id: 'experiment_plan_light_001',
    source: {
      run_evidence_refs: [ref('run_evidence_unit', 'run_evidence_unit_001')],
      validation_report_refs: [ref('result_validation_report', 'report_001')],
      metric_refs: [ref('metric', 'metric_001')],
      failed_run_refs: [ref('run_evidence_unit', 'run_evidence_unit_failed_001')],
      inconclusive_run_refs: [],
      stale_or_invalidated_evidence_refs: [],
    },
    result_summary: {
      result_summary: 'Bounded evidence supports the assertion.',
      supports_assertion_refs: [ref('motive_assertion', 'motive_assertion_001')],
      challenges_assertion_refs: [],
      unexpected_findings: [],
      failed_runs_accounted_for: true,
      inconclusive_runs_accounted_for: true,
      exploratory_confirmatory_separated: true,
    },
    reliability: {
      failed_runs_retained: true,
      confound_refs: [],
      limitation_refs: [],
      reliability_notes: [],
    },
    claim_implications: {
      allowed_claim_ceiling: 'moderate',
      forbidden_overclaims: ['broad generalization'],
      recommended_claim_refs: [],
      required_followup_refs: [],
    },
    interpretation_gate_status: 'passed_with_risk',
    trace_manifest_ref: ref('trace_manifest', 'trace_manifest_result_001'),
    trace_manifest_id: 'trace_manifest_result_001',
    policy_version_id: 'policy_v1',
    created_by: 'system',
    created_at: NOW,
  };
}

function normalizeRow(row: StoredRow): StoredRow {
  const normalized: StoredRow = { ...row };
  for (const [key, value] of Object.entries(normalized)) {
    if (value === Prisma.JsonNull || value === Prisma.DbNull) {
      normalized[key] = null;
    } else if (key.endsWith('At') && typeof value === 'string') {
      normalized[key] = new Date(value);
    } else {
      normalized[key] = structuredClone(value);
    }
  }
  return normalized;
}

function makeModel(rows: StoredRow[]) {
  return {
    create: async ({ data }: { data: StoredRow }) => {
      rows.push(normalizeRow(data));
      return rows.at(-1);
    },
    findFirst: async ({ where }: { where: Partial<StoredRow> }) =>
      rows.find((row) => matchesWhere(row, where)) ?? null,
    findUnique: async ({ where }: { where: Partial<StoredRow> }) =>
      rows.find((row) => matchesWhere(row, where)) ?? null,
    findMany: async ({ where }: { where?: Partial<StoredRow> }) =>
      rows.filter((row) => matchesWhere(row, where ?? {})),
  };
}

function makePacketRecoveryPrismaClient(options: { driftInbox?: boolean } = {}): {
  client: PrismaClient;
  packetRows: StoredRow[];
  outboxRows: StoredRow[];
} {
  const packetRows: StoredRow[] = [];
  const closureRows: StoredRow[] = [{
    id: 'closure_001',
    closureSnapshotHash: `sha256:${'1'.repeat(64)}`,
    validationCycleId: 'validation_cycle_001',
    implementationProjectId: PROJECT_ID,
    closureKind: 'scientific_evidence_assessed',
  }];
  const outboxRows: StoredRow[] = [{
    id: 'outbox_001',
    eventId: 'event_001',
    eventType: 'ValidationCycleClosed@v1',
    eventEnvelopeHash: `sha256:${'2'.repeat(64)}`,
    payloadHash: `sha256:${'3'.repeat(64)}`,
    validationCycleId: 'validation_cycle_001',
    implementationProjectId: PROJECT_ID,
    relayStatus: 'terminal',
    relayAttemptCount: 1,
    relayLeaseOwner: null,
    relayLeaseExpiresAt: null,
    relayNextAttemptAt: null,
    publishedAt: null,
    deliveredAt: null,
    lastRelayErrorCode: 'RESULT_INTERPRETATION_PACKET_AUTHORITY_CONFLICT',
    updatedAt: new Date('2026-05-21T00:00:00.100Z'),
  }];
  const inboxRows: StoredRow[] = [{
    id: 'inbox_001',
    consumerName: 'pi-projection-feed-v2',
    eventId: 'event_001',
    eventType: 'ValidationCycleClosed@v1',
    eventEnvelopeHash: options.driftInbox
      ? `sha256:${'4'.repeat(64)}`
      : `sha256:${'2'.repeat(64)}`,
    payloadHash: `sha256:${'3'.repeat(64)}`,
    validationCycleId: 'validation_cycle_001',
    implementationProjectId: PROJECT_ID,
    status: 'processed',
    outcome: 'processed',
    reasonCode: null,
    processedAt: new Date('2026-05-21T00:00:00.050Z'),
  }];
  const outboxModel = {
    ...makeModel(outboxRows),
    updateMany: async ({ where, data }: {
      where: Partial<StoredRow>;
      data: Partial<StoredRow>;
    }) => {
      const row = outboxRows.find((candidate) => matchesWhereWithDates(candidate, where));
      if (!row) return { count: 0 };
      Object.assign(row, normalizeRow({ id: row.id, ...data }));
      return { count: 1 };
    },
  };
  const client = {
    paperImplementationResultInterpretationPacket: makeModel(packetRows),
    paperImplementationValidationCycleClosureV2: makeModel(closureRows),
    paperImplementationExperimentIntegrationOutboxV2: outboxModel,
    paperImplementationExperimentIntegrationInboxV2: makeModel(inboxRows),
    $transaction: async (operation: (transaction: unknown) => Promise<unknown>) => operation(client),
  };
  return { client: client as unknown as PrismaClient, packetRows, outboxRows };
}

function makeClosedResultPacket(): ClosedResultInterpretationPacketV2 {
  const legacy = makeResultPacket();
  const withoutHash = {
    ...legacy,
    schema_version: 'PaperImplementationResultInterpretationPacket@v2' as const,
    closure_id: 'closure_001',
    closure_snapshot_hash: `sha256:${'1'.repeat(64)}`,
  };
  const { created_at: createdAt, ...hashInput } = withoutHash;
  return {
    ...withoutHash,
    packet_content_hash: serverHashPaperImplementationResultInterpretationPacketV2(hashInput),
    created_at: createdAt,
  };
}

function matchesWhere(row: StoredRow, where: Partial<StoredRow>): boolean {
  return Object.entries(where).every(([key, value]) => row[key] === value);
}

function matchesWhereWithDates(row: StoredRow, where: Partial<StoredRow>): boolean {
  return Object.entries(where).every(([key, value]) => {
    const current = row[key];
    return current instanceof Date && value instanceof Date
      ? current.getTime() === value.getTime()
      : current === value;
  });
}

test('Packet-only recovery atomically materializes Packet and directly delivers terminal outbox', async () => {
  const fake = makePacketRecoveryPrismaClient();
  const repository = new PrismaPaperImplementationResultClaimDossierRepository(fake.client);
  const packet = makeClosedResultPacket();
  const input = {
    packet,
    terminal_outbox: {
      outbox_id: 'outbox_001',
      event_id: 'event_001',
      event_envelope_hash: `sha256:${'2'.repeat(64)}`,
      payload_hash: `sha256:${'3'.repeat(64)}`,
      relay_attempt_count: 1,
      last_relay_error_code: 'RESULT_INTERPRETATION_PACKET_AUTHORITY_CONFLICT',
      terminal_updated_at: '2026-05-21T00:00:00.100Z',
    },
    processed_inbox: {
      inbox_id: 'inbox_001',
      consumer_name: 'pi-projection-feed-v2',
      event_id: 'event_001',
      event_envelope_hash: `sha256:${'2'.repeat(64)}`,
      payload_hash: `sha256:${'3'.repeat(64)}`,
      processed_at: '2026-05-21T00:00:00.050Z',
    },
    recovered_at: '2026-05-21T00:00:01.000Z',
  };
  const first = await repository.recoverTerminalClosedResultInterpretationPacket(input);
  const replay = await repository.recoverTerminalClosedResultInterpretationPacket(input);
  assert.equal(first.outbox_transition, 'terminal_to_delivered');
  assert.equal(replay.outbox_transition, 'already_delivered');
  assert.deepEqual(first.packet, packet);
  assert.equal(fake.packetRows.length, 1);
  assert.equal(fake.outboxRows[0]?.relayStatus, 'delivered');
  assert.equal(fake.outboxRows[0]?.lastRelayErrorCode, null);
});

test('Claim persistence retains the original D7 receipt and stable reference across reconstruction', async () => {
  const rows: StoredRow[] = [];
  const client = { paperImplementationClaimCandidate: makeModel(rows) } as unknown as PrismaClient;
  const candidate = pinN7ClaimReceiptSnapshot({
    claim_candidate_id: 'claim_001', implementation_project_id: PROJECT_ID,
    claim_type: 'empirical_finding', claim_statement: 'The comparison extends to the reviewed second domain.',
    claim_strength: 'moderate', claim_status: 'support_pending_trace', boundary_gate_status: 'allow_moderate',
    result_interpretation_packet_refs: [ref('result_interpretation_packet', 'packet_001', 'packet-hash')],
    support_refs: [ref('run_evidence_unit', 'run_001', 'run-hash')], challenge_refs: [],
    scope: { population_scope: 'Two reviewed domains', method_scope: 'Configured method', dataset_scope: 'Reviewed v1',
      metric_scope: 'Primary score', negative_scope_notes: [], excluded_scope_notes: [] },
    boundary: { scope_change: 'expanded', rationale: 'Reviewed extension', forbidden_overclaims: [],
      hidden_counter_evidence_refs: [], required_followup_refs: [],
      human_confirmation_ref: ref('human_confirmation_record', 'review_001') },
    trace_manifest_ref: ref('trace_manifest', 'trace_001'), trace_manifest_id: 'trace_001',
    human_confirmation_required: true, forbidden_overclaim_count: 0, created_by: 'system', created_at: NOW,
    obligation_receipts: [{
      obligation_id: 'n7:claim_expansion:claim_001:D7', checked_at: NOW, next_action: null,
      source: { contract: { ref_id: 'question', version_id: 'v2' }, confirmed_snapshot_hash: 'frozen-question' },
      category: 'D7', owner: 'claim_boundary', action: 'claim_expansion',
      target_ref: ref('claim_candidate', 'claim_001', 'reviewed-claim-hash'), status: 'accepted',
      reason_code: 'N7_D7_SCOPE_AND_EVIDENCE_VERIFIED', evidence_refs: [ref('human_confirmation_record', 'review_001')],
    }],
  } satisfies ClaimCandidate);
  const repository = new PrismaPaperImplementationResultClaimDossierRepository(client);
  assert.deepEqual(await repository.createClaimCandidate(candidate), candidate);
  const reconstructed = new PrismaPaperImplementationResultClaimDossierRepository(client);
  assert.deepEqual(await reconstructed.findClaimCandidateById(PROJECT_ID, 'claim_001'), candidate);
  assert.deepEqual(await reconstructed.listClaimCandidates(PROJECT_ID), [candidate]);
  assert.equal(await reconstructed.findClaimCandidateById('another-project', 'claim_001'), null);
  const row = rows[0]!;
  const storedBoundary = structuredClone(row.boundary);
  const invalidReceipt = (error: unknown) => error instanceof AppError
    && error.details?.reason_code === 'N7_RECEIPT_SNAPSHOT_INVALID';
  row.claimStatement = 'A broader statement added after review.';
  await assert.rejects(reconstructed.findClaimCandidateById(PROJECT_ID, 'claim_001'), invalidReceipt);
  await assert.rejects(reconstructed.listClaimCandidates(PROJECT_ID), invalidReceipt);
  row.claimStatement = candidate.claim_statement;
  row.boundary = { ...candidate.boundary, _n7_obligation_receipt: {
    schema_version: 'n7_claim_receipt_snapshot@v1', receipt_ref: candidate.obligation_receipt_ref,
    receipts: candidate.obligation_receipts?.map((receipt) => ({ ...receipt, source: {
      ...receipt.source, confirmed_snapshot_hash: 'different-freeze',
    } })),
  } };
  await assert.rejects(reconstructed.findClaimCandidateById(PROJECT_ID, 'claim_001'), invalidReceipt);
  row.boundary = { ...candidate.boundary, _n7_obligation_receipt: { schema_version: 'unknown' } };
  await assert.rejects(reconstructed.findClaimCandidateById(PROJECT_ID, 'claim_001'), invalidReceipt);
  row.boundary = storedBoundary;
  assert.deepEqual((await reconstructed.findClaimCandidateById(PROJECT_ID, 'claim_001'))?.obligation_receipt_ref,
    candidate.obligation_receipt_ref);
  // Legacy rows remain readable without fabricating an old acceptance.
  row.boundary = candidate.boundary;
  const legacy = await reconstructed.findClaimCandidateById(PROJECT_ID, 'claim_001');
  assert.equal(legacy?.obligation_receipts, undefined);
  assert.equal(legacy?.obligation_receipt_ref, undefined);
  const injectedCandidate = { ...candidate, boundary: {
    ...candidate.boundary, _n7_obligation_receipt: {},
  } };
  await assert.rejects(repository.createClaimCandidate(injectedCandidate), invalidReceipt);
  assert.equal(rows.length, 1, 'Reserved receipt metadata is refused before the database write.');
  const catalogue = createN7DeferredCatalogue({ contract: { ref_id: 'question', version_id: 'v2' },
    confirmed_snapshot_hash: 'frozen-question', promotion_snapshot_hash: 'promotion', answerability_plan_id: 'plan',
    deferred: { open_dependencies: ['Review the extended domain'], known_gaps: [], dependency_risks: [], early_check_obligations: [] } });
  const mapping: N7DeferredMapping = { schema_version: 'n7_deferred_mapping@v1', catalogue_hash: catalogue.catalogue_hash,
    entries: [{ item_id: catalogue.items[0]!.item_id, disposition: 'deferred_spec', rationale: 'Reviewed at claim expansion.',
      bindings: [{ category: 'D7', action: 'claim_expansion', target_ref: ref('claim_candidate', 'claim_native'),
        required_evidence_refs: candidate.support_refs }] }] };
  const native = pinN7ClaimReceiptSnapshot({ ...candidate, claim_candidate_id: 'claim_native',
    boundary: { ...candidate.boundary, n7_deferred_mapping: mapping },
    obligation_receipts: candidate.obligation_receipts!.map((receipt) => ({ ...receipt,
      target_ref: { ...receipt.target_ref, ref_id: 'claim_native' }, native_catalogue_hash: catalogue.catalogue_hash,
      native_obligation_ids: ['n7-obligation:reviewed-native-item'] })) });
  await repository.createClaimCandidate(native);
  const nativeRead = await new PrismaPaperImplementationResultClaimDossierRepository(client)
    .findClaimCandidateById(PROJECT_ID, 'claim_native');
  assert.deepEqual(nativeRead, native, 'Reconstruction retains both mapping and original native receipt IDs.');
  rows[1]!.boundary = { ...native.boundary, n7_deferred_mapping: { ...mapping, catalogue_hash: 'changed-after-write' },
    _n7_obligation_receipt: (rows[1]!.boundary as Record<string, unknown>)._n7_obligation_receipt };
  await assert.rejects(reconstructed.findClaimCandidateById(PROJECT_ID, 'claim_native'), invalidReceipt);
});
