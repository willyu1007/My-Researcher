import assert from 'node:assert/strict';
import test from 'node:test';

import { type PrismaClient } from '@prisma/client';
import type {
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
    if (key.endsWith('At') && typeof value === 'string') {
      normalized[key] = new Date(value);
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
