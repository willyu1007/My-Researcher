import { InMemoryPaperImplementationHumanConfirmationRepository } from '../repositories/in-memory-paper-implementation-human-confirmation-repository.js';
import { n7ActionReviewSourceFixture } from './test-fixtures/n7-question-review-v2.fixture.js';
import assert from 'node:assert/strict';
import { link, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { N7ReceiptSource } from '@paper-engineering-assistant/shared/research-lifecycle/n7-action-receipt-contracts';
import { createN7DeferredCatalogue } from './n7-deferred-obligation-service.js';

function emptyNativeSource(source: N7ReceiptSource) {
  return { ...source, promotion_snapshot_hash: 'promotion', answerability_plan_id: 'plan',
    deferred: { open_dependencies: [], known_gaps: [], dependency_risks: [], early_check_obligations: [] } };
}
import { stableStringify } from './literature-content-processing-utils.js';
import { exactN7ManagedHumanApproval, digestN7Bytes, N7OfflineAccessService, readN7ManagedReceiptSnapshot, type N7OfflineProtocol } from './n7-offline-access-service.js';

test('hard-linked evidence cannot read protected bytes before an access intent', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'n7-evidence-alias-'));
  try {
    const journal = join(dir, 'journal');
    await writeFile(journal, '');
    const data = { path: join(dir, 'heldout'), sha256: digestN7Bytes('held-out data') };
    await writeFile(data.path, 'held-out data');
    const evidence = { path: join(dir, 'review'), sha256: digestN7Bytes('reviewed protocol') };
    await writeFile(evidence.path, 'reviewed protocol');
    const alias = { path: join(dir, 'evidence-alias'), sha256: data.sha256 };
    await link(data.path, alias.path);
    const source = emptyNativeSource({ contract: { ref_id: 'question', version_id: 'v1' }, confirmed_snapshot_hash: 'snapshot' });
    const service = new N7OfflineAccessService(journal, { resolve: async () => ({ sourceHash: 'source',
      frozenAt: '2026-11-04T10:00:00Z', n7Source: source }), now: () => '2026-11-04T11:00:00Z' });
    const protocol: N7OfflineProtocol = { protocol_id: 'protocol', preparation_id: 'prep', source_hash: 'source', partition_id: 'partition',
      targets: { confirmation_data: [data] }, evidence: { D2: evidence, D3: evidence, D5: alias, D6: evidence } };
    for (const mode of ['preview', 'release'] as const) {
      const result = await service.confirmationData(protocol, mode);
      assert.equal(result.released, false);
      assert.equal(result.bytes, null);
      assert.equal(result.receipts.find((receipt) => receipt.category === 'D5')?.reason_code, 'N7_EVIDENCE_ALIASES_PROTECTED_INPUT');
      assert.equal(await readFile(journal, 'utf8'), '', 'Alias refusal precedes protected access intent.');
    }
    const nativeSource = { ...source, deferred: { ...source.deferred, known_gaps: ['Verify material before confirmation access'] } };
    const catalogue = createN7DeferredCatalogue(nativeSource);
    const nativeProtocol: N7OfflineProtocol = { ...protocol, evidence: { ...protocol.evidence, D5: evidence },
      deferred_mapping: { schema_version: 'n7_deferred_mapping@v1', catalogue_hash: catalogue.catalogue_hash,
        entries: [{ item_id: catalogue.items[0]!.item_id, disposition: 'deferred_spec', rationale: 'Material evidence is due now.',
          bindings: [{ category: 'D2', action: 'confirmation_data', target_ref: { ref_type: 'n7_access_partition', ref_id: 'partition' },
            required_evidence: [alias] }] }] } };
    const nativeAccess = new N7OfflineAccessService(journal, { resolve: async () => ({ sourceHash: 'source',
      frozenAt: '2026-11-04T10:00:00Z', n7Source: nativeSource }), now: () => '2026-11-04T11:00:00Z' });
    for (const mode of ['preview', 'release'] as const) {
      const result = await nativeAccess.confirmationData(nativeProtocol, mode);
      assert.equal(result.released, false);
      assert.equal(result.receipts.find((receipt) => receipt.category === 'D2')?.reason_code, 'N7_EVIDENCE_ALIASES_PROTECTED_INPUT');
      assert.equal(await readFile(journal, 'utf8'), '');
    }
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('confirmation result access rejects a hard link to the released input', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'n7-result-alias-'));
  try {
    const journal = join(dir, 'journal');
    await writeFile(journal, '');
    const data = { path: join(dir, 'data'), sha256: digestN7Bytes('protected input') };
    await writeFile(data.path, 'protected input');
    const result = join(dir, 'result');
    await link(data.path, result);
    const proof = { path: join(dir, 'evidence'), sha256: digestN7Bytes('reviewed') };
    await writeFile(proof.path, 'reviewed');
    const source = emptyNativeSource({ contract: { ref_id: 'question', version_id: 'v1' }, confirmed_snapshot_hash: 'snapshot' });
    let now = '2026-11-04T11:00:00Z';
    const service = new N7OfflineAccessService(journal, { resolve: async () => ({ sourceHash: 'source',
      frozenAt: '2026-11-04T10:00:00Z', n7Source: source }), now: () => now });
    const protocol: N7OfflineProtocol = { protocol_id: 'protocol', preparation_id: 'prep', source_hash: 'source', partition_id: 'partition',
      targets: { confirmation_data: [data], confirmation_result: [{ path: result }] },
      evidence: { D2: proof, D3: proof, D5: proof, D6: proof } };
    const aliasedInput = await service.confirmationData(protocol, 'release');
    assert.equal(aliasedInput.released, false);
    assert.equal(aliasedInput.receipts[0]?.reason_code, 'N7_CONFIRMATION_TARGET_ALIAS');
    assert.equal(await readFile(journal, 'utf8'), '');
    await rm(result);
    assert.equal((await service.confirmationData(protocol, 'release')).released, true);
    const history = await readFile(journal, 'utf8');
    await link(data.path, result);
    now = '2026-11-04T11:00:01Z';
    const denied = await service.confirmationResult(protocol);
    assert.equal(denied.released, false);
    assert.equal(denied.receipts[0]?.reason_code, 'N7_CONFIRMATION_TARGET_ALIAS');
    assert.equal(await readFile(journal, 'utf8'), history);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('managed offline and confirmation reads fail before release on absent evidence, source drift and prior access', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'n7-access-'));
  try {
    const pin = async (name: string, value: string) => {
      const path = join(dir, name);
      await writeFile(path, value);
      return { path, sha256: digestN7Bytes(value) };
    };
    const journal = join(dir, 'journal');
    await writeFile(journal, '');
    const data = await pin('data', 'held-out data');
    const result = await pin('result', 'held-out result');
    const evidence = {
      D2: await pin('materials', 'qualified materials'), D3: await pin('ledger', 'reviewed accounting'),
      D4: await pin('batch', 'locked sample and seed'), D5: await pin('sampling', 'locked independent split and precision'),
      D6: await pin('analysis', 'locked estimand and family'),
    };
    const protocol: N7OfflineProtocol = {
      protocol_id: 'protocol', preparation_id: 'prep', source_hash: 'current', partition_id: 'split',
      targets: { offline_measurement: [data], confirmation_data: [data], confirmation_result: [{ path: result.path }] }, evidence,
    };
    let frozenAt: string | null = '2026-11-04T10:00:00.000Z';
    const n7Source = { contract: { ref_id: 'question', version_id: 'v2' }, confirmed_snapshot_hash: 'snapshot' };
    let sourceHash = 'current';
    let now = '2026-11-04T11:00:00.000Z';
    const access = new N7OfflineAccessService(journal, {
      resolve: async () => ({ sourceHash, frozenAt, n7Source: emptyNativeSource(n7Source) }), now: () => now,
    });
    const exploration = { ...protocol, targets: { offline_measurement: [data] } };
    const missingBatch = { ...exploration, evidence: { ...evidence, D4: undefined } };
    const planned = await access.offlineMeasurement(missingBatch, 'preview');
    assert.deepEqual(planned.receipts.map(({ category, status }) => [category, status]),
      [['D2', 'accepted'], ['D3', 'accepted'], ['D4', 'pending']]);
    const denied = await access.offlineMeasurement(missingBatch, 'release');
    assert.equal(denied.released, false);
    assert.equal(denied.receipts.find(({ category }) => category === 'D4')?.status, 'blocked');
    assert.equal(await readFile(journal, 'utf8'), '');

    const missingD6 = { ...protocol, evidence: { ...evidence, D6: undefined } };
    const pending = await access.confirmationData(missingD6, 'preview');
    assert.equal(pending.released, false);
    assert.deepEqual(pending.receipts.map(({ obligation_id, status }) => [obligation_id, status]), [
      ['n7:question:v2:D5', 'accepted'], ['n7:question:v2:D6', 'pending'],
    ]);
    const blocked = await access.confirmationData(missingD6, 'release');
    assert.deepEqual(blocked.receipts.map(({ status }) => status), ['accepted', 'blocked']);
    assert.equal(blocked.bytes, null);
    assert.equal(await readFile(journal, 'utf8'), '');

    for (const key of ['D2', 'D3', 'D4'] as const) {
      await assert.rejects(access.read({ ...exploration, evidence: { ...evidence, [key]: undefined } },
        'offline_measurement'), /N7_EVIDENCE_MISSING/);
    }
    for (const key of ['D5', 'D6'] as const) {
      await assert.rejects(access.read({ ...protocol, evidence: { ...evidence, [key]: undefined } },
        'confirmation_data'), /N7_EVIDENCE_MISSING/);
    }
    sourceHash = 'new N7';
    await assert.rejects(access.read(protocol, 'confirmation_data'), /N7_SOURCE_DRIFT/);
    sourceHash = 'current';
    await assert.rejects(access.read(protocol, 'confirmation_result'), /N7_CONFIRMATION_DATA_NOT_RELEASED/);
    await writeFile(evidence.D6.path, 'drifted');
    await assert.rejects(access.read(protocol, 'confirmation_data'), /N7_ARTIFACT_DRIFT/);
    assert.equal(await readFile(journal, 'utf8'), '');
    await writeFile(evidence.D6.path, 'locked estimand and family');
    await writeFile(data.path, 'changed data');
    await assert.rejects(access.read(protocol, 'confirmation_data'), /N7_ARTIFACT_DRIFT/);
    await assert.rejects(access.read(protocol, 'confirmation_result'), /N7_CONFIRMATION_DATA_NOT_RELEASED/);
    await writeFile(data.path, 'held-out data');
    await writeFile(journal, '');
    const preview = await access.confirmationData(protocol, 'preview');
    assert.ok(preview.receipts.every(({ status }) => status === 'accepted'));
    assert.equal(preview.released, false);
    assert.equal(preview.recorded_obligation_receipt, null);
    assert.equal(await readFile(journal, 'utf8'), '');
    const accepted = await access.confirmationData(protocol, 'release');
    assert.equal(accepted.released, true);
    assert.deepEqual(accepted.bytes, [Buffer.from('held-out data')]);
    assert.deepEqual(accepted.receipts.map(({ status, evidence_sha256 }) => [status, evidence_sha256]),
      [['accepted', evidence.D5.sha256], ['accepted', evidence.D6.sha256]]);
    assert.deepEqual(accepted.receipts[0]?.source, n7Source);
    assert.equal(accepted.receipts[0]?.partition_id, 'split');
    const recorded = accepted.recorded_obligation_receipt;
    assert.ok(recorded, 'Successful release persists its original receipt before returning material.');
    assert.deepEqual(await readN7ManagedReceiptSnapshot(journal, protocol, recorded.receipt_ref.version_id!), recorded);
    const unbound = new N7OfflineAccessService(journal, {
      resolve: async () => ({ sourceHash, frozenAt }), now: () => '2026-11-04T11:00:01.000Z',
    });
    const beforeUnboundRead = await readFile(journal, 'utf8');
    await assert.rejects(unbound.read(protocol, 'confirmation_result'), /N7_CONFIRMED_SOURCE_MISSING/);
    assert.equal(await readFile(journal, 'utf8'), beforeUnboundRead);
    const otherPartition = await access.confirmationData({ ...protocol, partition_id: 'other' }, 'release');
    assert.equal(otherPartition.bytes, null);
    assert.ok(otherPartition.receipts.every(({ status }) => status === 'blocked'));
    now = '2026-11-04T11:00:01.000Z';
    const firstResult = await access.confirmationResult(protocol);
    assert.deepEqual(firstResult.bytes, [Buffer.from('held-out result')]);
    assert.deepEqual(firstResult.receipts.map(({ category, action, status, source }) => [category, action, status, source]), [
      ['D5', 'confirmation_result', 'accepted', n7Source], ['D6', 'confirmation_result', 'accepted', n7Source],
    ]);
    await writeFile(result.path, 'another result version');
    const secondResult = await access.confirmationResult(protocol);
    assert.equal(secondResult.released, true);
    assert.notEqual(secondResult.recorded_obligation_receipt?.receipt_ref.version_id,
      firstResult.recorded_obligation_receipt?.receipt_ref.version_id);
    const history = await readFile(journal, 'utf8');
    assert.equal(history.trim().split('\n').length, 6, 'Each read retains intent and completion events.');
    assert.deepEqual(await readN7ManagedReceiptSnapshot(journal, protocol, firstResult.recorded_obligation_receipt!.receipt_ref.version_id!),
      firstResult.recorded_obligation_receipt);
    await assert.rejects(access.read({ ...protocol, protocol_id: 'revised' }, 'confirmation_data'), /N7_ACCESS_BEFORE_FREEZE_OR_PROTOCOL_CHANGED/);
    const early = JSON.stringify({ partition: 'split', target: data.path, action: 'confirmation_data',
      protocol: digestN7Bytes('earlier version'), at: '2026-11-04T09:59:59.000Z' });
    await writeFile(journal, early + '\n');
    await assert.rejects(access.read(protocol, 'confirmation_data'), /N7_ACCESS_BEFORE_FREEZE_OR_PROTOCOL_CHANGED/);
    assert.equal(await readFile(journal, 'utf8'), early + '\n');
    const priorFreeze = frozenAt;
    frozenAt = null;
    assert.ok((await access.confirmationData(protocol, 'preview')).receipts.every(({ status }) => status === 'blocked'));
    await writeFile(journal, '');
    assert.ok((await access.confirmationData(protocol, 'preview')).receipts.every(({ status }) => status === 'pending'));
    assert.equal((await access.confirmationData(protocol, 'release')).bytes, null);
    frozenAt = priorFreeze;
    assert.deepEqual(await access.read(exploration, 'offline_measurement'), [Buffer.from('held-out data')]);
    await assert.rejects(access.read(protocol, 'confirmation_data'), /N7_ACCESS_BEFORE_FREEZE_OR_PROTOCOL_CHANGED/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});


test('offline receipts are confined to the reviewed material, interface evidence and batch', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'n7-offline-scope-'));
  try {
    const pin = async (name: string, value: string) => {
      const path = join(dir, name);
      await writeFile(path, value);
      return { path, sha256: digestN7Bytes(value) };
    };
    const journal = join(dir, 'journal');
    await writeFile(journal, '');
    const approved = await pin('approved', 'approved batch');
    const extra = await pin('extra', 'out of scope');
    const evidence = { D2: await pin('material-review', 'source and semantic checks'),
      D3: await pin('interface-review', 'interface and accounting checks'), D4: await pin('batch-review', 'sample and stop rules') };
    const protocol: N7OfflineProtocol = {
      protocol_id: 'exploration', preparation_id: 'prep', source_hash: 'source', partition_id: 'exploration-batch',
      targets: { offline_measurement: [approved] }, evidence,
    };
    const approvedHash = digestN7Bytes(stableStringify(protocol));
    const access = new N7OfflineAccessService(journal, {
      resolve: async (_id, _protocolId, hash) => ({
        sourceHash: 'source', frozenAt: hash === approvedHash ? '2026-11-05T10:00:00Z' : null,
        n7Source: emptyNativeSource({ contract: { ref_id: 'question', version_id: 'v4' }, confirmed_snapshot_hash: 'snapshot' }),
      }),
      now: () => '2026-11-05T11:00:00Z',
    });
    for (const category of ['D2', 'D3', 'D4'] as const) {
      const pin = evidence[category];
      const content = await readFile(pin.path);
      await writeFile(pin.path, 'changed version');
      const drift = await access.offlineMeasurement(protocol, 'release');
      assert.equal(drift.released, false);
      assert.deepEqual(drift.receipts.filter((receipt) => receipt.status === 'blocked')
        .map((receipt) => [receipt.category, receipt.reason_code]), [[category, 'N7_ARTIFACT_DRIFT']]);
      await writeFile(pin.path, content);
    }
    const denied = await access.offlineMeasurement({ ...protocol, targets: { offline_measurement: [approved, extra] } }, 'release');
    assert.equal(denied.released, false);
    assert.ok(denied.receipts.every(({ status }) => status === 'blocked'));
    assert.equal(await readFile(journal, 'utf8'), '');
    await writeFile(approved.path, 'changed material');
    const changedMaterial = await access.offlineMeasurement(protocol, 'release');
    assert.equal(changedMaterial.released, false);
    assert.deepEqual(changedMaterial.receipts.filter(({ status }) => status === 'blocked').map(({ category }) => category), ['D2']);
    await writeFile(approved.path, 'approved batch');
    const accepted = await access.offlineMeasurement(protocol, 'release');
    assert.deepEqual(accepted.bytes, [Buffer.from('approved batch')]);
    assert.deepEqual(accepted.receipts.map(({ category, status }) => [category, status]),
      [['D2', 'accepted'], ['D3', 'accepted'], ['D4', 'accepted']]);
    const recorded = accepted.recorded_obligation_receipt;
    assert.ok(recorded);
    const snapshotHash = recorded.receipt_ref.version_id!;
    const originalJournal = await readFile(journal, 'utf8');
    await rm(approved.path);
    for (const pin of Object.values(evidence)) await rm(pin.path);
    assert.deepEqual(await readN7ManagedReceiptSnapshot(journal, protocol, snapshotHash), recorded,
      'Historical readback never reads the original materials or evidence.');
    const protocolFile = join(dir, 'protocol.json');
    await writeFile(protocolFile, JSON.stringify(protocol));
    const cli = spawnSync(process.execPath, ['--import', 'tsx',
      fileURLToPath(new URL('../../scripts/run-n7-offline-access.ts', import.meta.url)), 'receipt_readback', protocolFile, snapshotHash],
    { encoding: 'utf8', env: { ...process.env, N7_MANAGED_ACCESS_JOURNAL: journal,
      DATABASE_URL: 'postgresql://unreachable.invalid/unused' } });
    assert.equal(cli.status, 0, cli.stderr);
    assert.deepEqual(JSON.parse(cli.stdout), recorded);
    assert.equal(await readFile(journal, 'utf8'), originalJournal);
    await assert.rejects(readN7ManagedReceiptSnapshot(journal, { ...protocol, partition_id: 'another' }, snapshotHash), /SCOPE_DRIFT/);
    await assert.rejects(readN7ManagedReceiptSnapshot(journal, protocol, 'a'.repeat(64)), /NOT_FOUND/);
    const events: Array<Record<string, unknown>> = originalJournal.trim().split('\n').map((line) => JSON.parse(line));
    const completion = events.find((event) => event.receipt_snapshot);
    assert.ok(completion);
    const originalTarget = completion.target;
    completion.target = '/different-material';
    await writeFile(journal, events.map((event) => JSON.stringify(event)).join('\n') + '\n');
    await assert.rejects(readN7ManagedReceiptSnapshot(journal, protocol, snapshotHash), /SNAPSHOT_INVALID/);
    completion.target = originalTarget;
    completion.receipt_snapshot = { ...recorded, schema_version: 'unknown' };
    await writeFile(journal, events.map((event) => JSON.stringify(event)).join('\n') + '\n');
    await assert.rejects(readN7ManagedReceiptSnapshot(journal, protocol, snapshotHash), /SNAPSHOT_INVALID/);
    completion.receipt_snapshot = { ...recorded, receipts: recorded.receipts.map((receipt) => ({
      ...receipt, source: { ...receipt.source, confirmed_snapshot_hash: 'another-freeze' },
    })) };
    await writeFile(journal, events.map((event) => JSON.stringify(event)).join('\n') + '\n');
    await assert.rejects(readN7ManagedReceiptSnapshot(journal, protocol, snapshotHash), /SNAPSHOT_INVALID/);
    const blocked = await access.offlineMeasurement(protocol, 'release');
    assert.equal(blocked.released, false);
    assert.equal(blocked.recorded_obligation_receipt, null);
    delete completion.receipt_snapshot;
    delete completion.receipt_snapshot_hash;
    await writeFile(journal, events.map((event) => JSON.stringify(event)).join('\n') + '\n');
    await assert.rejects(readN7ManagedReceiptSnapshot(journal, protocol, snapshotHash), /NOT_FOUND/,
      'Legacy completion events do not mint historical receipts.');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

for (const version of ['legacy', 'v2'] as const) {
test(`confirmation result adoption requires a matching release and reconciled actual ledger (${version})`, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'n7-adoption-'));
  try {
    const pin = async (name: string, value: string) => {
      const path = join(dir, name);
      await writeFile(path, value);
      return { path, sha256: digestN7Bytes(value) };
    };
    const journal = join(dir, 'journal');
    await writeFile(journal, '');
    const data = await pin('data', 'confirmation sample');
    const plan = await pin('analysis', JSON.stringify({
      schema_version: 'N7ConfirmationScoringPlan@v1', unit_ids: ['sample-A'], max_input_tokens: 100, max_output_tokens: 20,
    }));
    const resultPath = join(dir, 'result.json');
    const protocol: N7OfflineProtocol = {
      protocol_id: 'protocol', preparation_id: 'prep', source_hash: 'source', partition_id: 'holdout',
      targets: { confirmation_data: [data], confirmation_result: [{ path: resultPath }] },
      evidence: { D2: await pin('materials', 'validated'), D3: await pin('accounting', 'cost policy'),
        D5: await pin('sampling', 'sample plan'), D6: plan },
    };
    const legacySource = emptyNativeSource({ contract: { ref_id: 'question', version_id: 'v3' }, confirmed_snapshot_hash: 'snapshot' });
    const nativeSource = version === 'v2' ? n7ActionReviewSourceFixture(legacySource, {}) : legacySource;
    const n7Source = { contract: nativeSource.contract, confirmed_snapshot_hash: nativeSource.confirmed_snapshot_hash };
    const frozenAt = '2026-11-05T10:00:00.000Z';
    let now = '2026-11-05T11:00:00.000Z';
    let approvedResult = '';
    const access = new N7OfflineAccessService(journal, {
      resolve: async () => ({ sourceHash: 'source', frozenAt, n7Source: nativeSource }),
      verifyResultAdoption: async ({ result_sha256 }) => result_sha256 === approvedResult ? '2026-11-05T11:00:30.000Z' : null,
      now: () => now,
    });
    const envelope = {
      schema_version: 'N7ConfirmationScoredResult@v1',
      source: { n7: n7Source, preparation_source_hash: 'source', partition_id: 'holdout',
        protocol_hash: digestN7Bytes(stableStringify(protocol)), released_data_sha256: [data.sha256] },
      scores: [{ unit_id: 'sample-A', score: 0.75 }],
      actual_ledger: [{ unit_id: 'sample-A', status: 'completed', score: 0.75, input_tokens: 64, output_tokens: 10 }],
      usage: { input_tokens: 64, output_tokens: 10 },
    };
    const writeResult = async (value: unknown, approve = true) => {
      const body = JSON.stringify(value);
      await writeFile(resultPath, body);
      approvedResult = approve ? digestN7Bytes(body) : '';
    };
    await writeResult(envelope);
    assert.equal((await access.adoptConfirmationResult(protocol)).adopted, false);
    assert.equal(await readFile(journal, 'utf8'), '');
    assert.equal((await access.confirmationData(protocol, 'release')).released, true);
    now = '2026-11-05T11:01:00.000Z';
    await writeResult({ ...envelope, actual_ledger: [] });
    const missingLedger = await access.adoptConfirmationResult(protocol);
    assert.equal(missingLedger.adopted, false);
    assert.equal(missingLedger.receipts.find(({ category }) => category === 'D3')?.status, 'blocked');
    await writeResult({ ...envelope, actual_ledger: [{ ...envelope.actual_ledger[0], status: 'failed' }] });
    assert.equal((await access.adoptConfirmationResult(protocol)).adopted, false);
    await writeResult({ ...envelope, usage: { ...envelope.usage, input_tokens: 63 } });
    assert.equal((await access.adoptConfirmationResult(protocol)).adopted, false);
    await writeResult({ ...envelope, source: { ...envelope.source, partition_id: 'other' } });
    assert.equal((await access.adoptConfirmationResult(protocol)).adopted, false);
    await writeResult({ ...envelope, schema_version: 'N2RExecutableConsumerReplayR62' });
    assert.equal((await access.adoptConfirmationResult(protocol)).adopted, false);
    await writeResult(envelope, false);
    assert.equal((await access.adoptConfirmationResult(protocol)).adopted, false);
    await writeResult(envelope);
    const accepted = await access.adoptConfirmationResult(protocol);
    assert.equal(accepted.adopted, true);
    assert.deepEqual(accepted.receipts.map(({ category, status }) => [category, status]),
      [['D3', 'accepted'], ['D5', 'accepted'], ['D6', 'accepted']]);
    assert.equal(accepted.result_sha256, approvedResult);
    assert.deepEqual(await readN7ManagedReceiptSnapshot(journal, protocol, accepted.recorded_obligation_receipt!.receipt_ref.version_id!),
      accepted.recorded_obligation_receipt);
    const validHistory = await readFile(journal, 'utf8');
    const prematureRead = JSON.stringify({
      partition: 'holdout', action: 'confirmation_result', target: resultPath,
      protocol: envelope.source.protocol_hash, at: '2026-11-05T10:59:59.000Z',
    });
    await writeFile(journal, prematureRead + '\n' + validHistory);
    const badRead = await access.confirmationResult(protocol);
    assert.equal(badRead.released, false);
    assert.ok(badRead.receipts.every(({ reason_code }) => reason_code === 'N7_ACCESS_ORDER_UNVERIFIED'));
    assert.equal(await readFile(journal, 'utf8'), prematureRead + '\n' + validHistory);
    const badOrder = await access.adoptConfirmationResult(protocol);
    assert.equal(badOrder.adopted, false);
    assert.ok(badOrder.receipts.every(({ reason_code }) => reason_code === 'N7_ACCESS_ORDER_UNVERIFIED'));
    assert.equal(await readFile(journal, 'utf8'), prematureRead + '\n' + validHistory);

  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
}

test('managed history requires every pinned completion and rejects scope drift without opening materials', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'n7-history-completion-'));
  try {
    const pin = async (name: string) => {
      const path = join(dir, name);
      await writeFile(path, name);
      return { path, sha256: digestN7Bytes(name) };
    };
    const journal = join(dir, 'journal');
    await writeFile(journal, '');
    const protocol: N7OfflineProtocol = {
      protocol_id: 'batch', preparation_id: 'prep', source_hash: 'source', partition_id: 'batch',
      targets: { offline_measurement: [await pin('first'), await pin('second')] },
      evidence: { D2: await pin('materials'), D3: await pin('interface'), D4: await pin('plan') },
    };
    const access = new N7OfflineAccessService(journal, {
      resolve: async () => ({ sourceHash: 'source', frozenAt: '2026-11-05T10:00:00Z',
        n7Source: emptyNativeSource({ contract: { ref_id: 'question', version_id: 'v1' }, confirmed_snapshot_hash: 'frozen' }) }),
      now: () => '2026-11-05T11:00:00Z',
    });
    const release = await access.offlineMeasurement(protocol, 'release');
    assert.ok(release.recorded_obligation_receipt);
    const hash = release.recorded_obligation_receipt.receipt_ref.version_id!;
    const lines = (await readFile(journal, 'utf8')).trim().split('\n');
    await writeFile(journal, lines.slice(0, -1).join('\n') + '\n');
    await assert.rejects(readN7ManagedReceiptSnapshot(journal, protocol, hash), /SNAPSHOT_INVALID/);
    const extra = { ...JSON.parse(lines.at(-1)!) as Record<string, unknown>, target: '/unapproved-extra' };
    await writeFile(journal, [...lines, JSON.stringify(extra)].join('\n') + '\n');
    await assert.rejects(readN7ManagedReceiptSnapshot(journal, protocol, hash), /SNAPSHOT_INVALID/);
    await writeFile(journal, lines.join('\n') + '\n');
    assert.deepEqual(await readN7ManagedReceiptSnapshot(journal, protocol, hash), release.recorded_obligation_receipt);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

for (const version of ['legacy', 'v2'] as const) {
test(`a frozen native deferred item needs explicit mapping before managed measurement (${version})`, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'n7-native-mapping-'));
  try {
    const pin = async (name: string) => {
      const path = join(dir, name);
      await writeFile(path, name);
      return { path, sha256: digestN7Bytes(name) };
    };
    const journal = join(dir, 'journal');
    await writeFile(journal, '');
    const protocol: N7OfflineProtocol = {
      protocol_id: 'mapped-batch', preparation_id: 'prep', source_hash: 'source', partition_id: 'batch',
      targets: { offline_measurement: [await pin('material')] },
      evidence: { D2: await pin('semantics'), D3: await pin('interface'), D4: await pin('batch-plan') },
    };
    const legacySource = { contract: { ref_id: 'question', version_id: 'v2' }, confirmed_snapshot_hash: 'frozen',
      promotion_snapshot_hash: 'promotion', answerability_plan_id: 'plan',
      deferred: { open_dependencies: ['Freeze the material semantic checks'], known_gaps: [], dependency_risks: [], early_check_obligations: [] } };
    const nativeSource = version === 'v2' ? n7ActionReviewSourceFixture(legacySource, {
      open_dependencies: { category: 'D2', action: 'offline_measurement' } }) : legacySource;
    let approvedHash = digestN7Bytes(stableStringify(protocol));
    const access = new N7OfflineAccessService(journal, {
      resolve: async (_id, _protocolId, hash) => ({ sourceHash: 'source',
        frozenAt: hash === approvedHash ? '2026-11-05T10:00:00Z' : null, n7Source: nativeSource }),
      now: () => '2026-11-05T11:00:00Z',
    });
    const denied = await access.offlineMeasurement(protocol, 'release');
    assert.equal(denied.released, false, 'A category evidence file alone cannot classify the native text.');
    assert.ok(denied.receipts.every(({ reason_code }) => reason_code === 'N7_DEFERRED_MAPPING_REQUIRED'));
    assert.equal(await readFile(journal, 'utf8'), '');
    const pending = await access.offlineMeasurement(protocol, 'preview');
    assert.equal(pending.deferred_mapping_review?.status, 'pending');
    const priorJournal = join(dir, 'prior-journal');
    await writeFile(priorJournal, JSON.stringify({ partition: 'exposed', action: 'confirmation_data', target: '/prior-data',
      protocol: 'old', at: '2026-11-05T09:00:00Z' }) + '\n');
    const exposedAccess = new N7OfflineAccessService(priorJournal, {
      resolve: async () => ({ sourceHash: 'source', frozenAt: null, n7Source: nativeSource }),
      now: () => '2026-11-05T11:00:00Z',
    });
    const exposedPreview = await exposedAccess.confirmationData({ ...protocol, partition_id: 'exposed',
      targets: { confirmation_data: protocol.targets.offline_measurement } }, 'preview');
    assert.ok(exposedPreview.receipts.every(({ status, reason_code }) => status === 'blocked'
      && reason_code === 'N7_ACCESS_BEFORE_FREEZE_OR_PROTOCOL_CHANGED'), 'Missing mapping must not downgrade prior access to pending.');
    const catalogue = createN7DeferredCatalogue(nativeSource);
    assert.deepEqual(pending.deferred_mapping_review?.unresolved_item_ids, [catalogue.items[0]!.item_id]);
    protocol.deferred_mapping = { schema_version: 'n7_deferred_mapping@v1', catalogue_hash: catalogue.catalogue_hash,
      entries: [{ item_id: catalogue.items[0]!.item_id, disposition: 'deferred_spec',
        rationale: 'The material semantic report must precede this batch.', bindings: [{ category: 'D2',
          action: 'offline_measurement', target_ref: { ref_type: 'n7_access_partition', ref_id: 'batch' },
          required_evidence: [await pin('item-review')] }] }] };
    const notFrozen = await access.offlineMeasurement(protocol, 'release');
    assert.equal(notFrozen.released, false);
    assert.ok(notFrozen.receipts.every(({ reason_code }) => reason_code === 'N7_PROTOCOL_NOT_FROZEN'));
    assert.equal(await readFile(journal, 'utf8'), '');
    approvedHash = digestN7Bytes(stableStringify(protocol));
    const projectRefProtocol: N7OfflineProtocol = { ...protocol, deferred_mapping: { ...protocol.deferred_mapping,
      entries: [{ item_id: catalogue.items[0]!.item_id, disposition: 'deferred_spec', rationale: 'Unsupported evidence form for local managed access.',
        bindings: [{ category: 'D2', action: 'offline_measurement', target_ref: { ref_type: 'n7_access_partition', ref_id: 'batch' },
          required_evidence_refs: [{ ref_type: 'run_evidence_unit', ref_id: 'reu', version_id: 'hash' }] }] }] } };
    approvedHash = digestN7Bytes(stableStringify(projectRefProtocol));
    const unsupportedEvidence = await access.offlineMeasurement(projectRefProtocol, 'release');
    assert.equal(unsupportedEvidence.released, false);
    assert.equal(unsupportedEvidence.receipts.find(({ category }) => category === 'D2')?.reason_code, 'N7_DEFERRED_EVIDENCE_UNVERIFIED');
    assert.equal(await readFile(journal, 'utf8'), '');
    approvedHash = digestN7Bytes(stableStringify(protocol));
    await writeFile(join(dir, 'item-review'), 'changed-after-freeze');
    const driftedEvidence = await access.offlineMeasurement(protocol, 'release');
    assert.equal(driftedEvidence.released, false);
    assert.equal(driftedEvidence.receipts.find(({ category }) => category === 'D2')?.reason_code, 'N7_ARTIFACT_DRIFT');
    assert.equal(await readFile(journal, 'utf8'), '');
    await writeFile(join(dir, 'item-review'), 'item-review');
    const admitted = await access.offlineMeasurement(protocol, 'release');
    assert.equal(admitted.released, true);
    assert.equal(admitted.deferred_mapping_review?.status, 'complete');
    const obligation = admitted.deferred_mapping_review!.due_obligations[0]!;
    assert.equal(obligation.owner, 'managed_offline_measurement');
    assert.equal(obligation.deadline, 'before_offline_measurement');
    assert.deepEqual(admitted.receipts.find(({ category }) => category === 'D2')?.native_obligation_ids, [obligation.obligation_id]);
    assert.deepEqual(await readN7ManagedReceiptSnapshot(journal, protocol,
      admitted.recorded_obligation_receipt!.receipt_ref.version_id!), admitted.recorded_obligation_receipt);
    const confirmation: N7OfflineProtocol = { ...protocol, protocol_id: 'confirmation', partition_id: 'confirmation',
      targets: { confirmation_data: [await pin('holdout-data')] },
      evidence: { ...protocol.evidence, D5: await pin('freeze'), D6: await pin('scoring') },
      deferred_mapping: { schema_version: 'n7_deferred_mapping@v1', catalogue_hash: catalogue.catalogue_hash,
        entries: [{ item_id: catalogue.items[0]!.item_id, disposition: 'deferred_spec',
          rationale: 'This material report is also due before this confirmation partition.', bindings: [...(version === 'v2' ? [{ category: 'D2' as const, action: 'offline_measurement' as const,
            target_ref: { ref_type: 'n7_access_partition', ref_id: 'batch' },
            required_evidence: [{ path: join(dir, 'item-review'), sha256: digestN7Bytes('item-review') }] }] : []), { category: 'D2',
            action: 'confirmation_data', target_ref: { ref_type: 'n7_access_partition', ref_id: 'confirmation' },
            required_evidence: [{ path: join(dir, 'confirmation-review'), sha256: digestN7Bytes('reviewed') }] }] }] },
    };
    approvedHash = digestN7Bytes(stableStringify(confirmation));
    const historyBefore = await readFile(journal, 'utf8');
    const missingItemEvidence = await access.confirmationData(confirmation, 'preview');
    assert.equal(missingItemEvidence.released, false);
    assert.equal(missingItemEvidence.receipts.find(({ category }) => category === 'D2')?.status, 'pending');
    assert.equal(await readFile(journal, 'utf8'), historyBefore);
    const blockedItemEvidence = await access.confirmationData(confirmation, 'release');
    assert.equal(blockedItemEvidence.released, false);
    assert.equal(blockedItemEvidence.receipts.find(({ category }) => category === 'D2')?.status, 'blocked');
    assert.equal(await readFile(journal, 'utf8'), historyBefore, 'Missing native evidence must stop before access intent or protected reads.');
    await writeFile(join(dir, 'confirmation-review'), 'reviewed');
    const confirmedData = await access.confirmationData(confirmation, 'release');
    assert.equal(confirmedData.released, true);
    assert.ok(confirmedData.receipts.find(({ category }) => category === 'D2')?.native_obligation_ids?.length);
    assert.deepEqual(await readN7ManagedReceiptSnapshot(journal, confirmation,
      confirmedData.recorded_obligation_receipt!.receipt_ref.version_id!), confirmedData.recorded_obligation_receipt);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
}

test('managed continuation reuses only its original exact legacy protocol approval', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'n7-original-protocol-'));
  try {
    const journal = join(dir, 'journal'); await writeFile(journal, '');
    const data = { path: join(dir, 'data'), sha256: digestN7Bytes('protected input') };
    const proof = { path: join(dir, 'proof'), sha256: digestN7Bytes('reviewed evidence') };
    await writeFile(data.path, 'protected input'); await writeFile(proof.path, 'reviewed evidence');
    const protocol: N7OfflineProtocol = { protocol_id: 'original', preparation_id: 'prep', source_hash: 'source', partition_id: 'holdout',
      targets: { confirmation_data: [data] }, evidence: { D2: proof, D3: proof, D5: proof, D6: proof } };
    const confirmations = new InMemoryPaperImplementationHumanConfirmationRepository();
    // Persisted pre-cutover authorization; the current capture gate is tested separately.
    const prior = await confirmations.createHumanConfirmationRecord({ confirmation_record_id: 'original-approval',
      implementation_project_id: 'project', confirmation_scope: 'work_order_admission',
      target_refs: [{ ref_type: 'n7_access_protocol', ref_id: protocol.protocol_id }],
      reviewed_sources: [{ source_ref: { ref_type: 'n7_access_protocol', ref_id: protocol.protocol_id },
        source_hash: digestN7Bytes(stableStringify(protocol)) }],
      gate_result_refs: [], rationale: 'Exact original legacy protocol.', confirmed_by_actor_type: 'human',
      policy_version_id: 'topic-selection-question-contract@v1', status: 'active', created_at: '2026-11-04T10:00:00Z' });
    const source = emptyNativeSource({ contract: { ref_id: 'legacy-question', version_id: 'v1' }, confirmed_snapshot_hash: 'old-source' });
    const access = new N7OfflineAccessService(journal, { now: () => '2026-11-04T11:00:00Z',
      resolve: async (preparationId, protocolId, protocolHash) => ({ sourceHash: preparationId === 'prep' ? 'source' : 'wrong-source',
        n7Source: source, frozenAt: exactN7ManagedHumanApproval(
          await confirmations.findHumanConfirmationRecordById('project', 'original-approval'),
          'project', 'n7_access_protocol', protocolId, protocolHash) }) });
    assert.equal((await access.confirmationData(protocol, 'release')).released, true);
    assert.equal((await access.confirmationData(protocol, 'release')).released, true);
    const history = await readFile(journal, 'utf8');
    for (const changed of [{ ...protocol, partition_id: 'another-partition' }, { ...protocol, protocol_id: 'another-protocol' },
      { ...protocol, preparation_id: 'another-preparation' }, { ...protocol, evidence: { ...protocol.evidence, D6: data } }]) {
      const denied = await access.confirmationData(changed, 'release');
      assert.equal(denied.released, false); assert.equal(denied.bytes, null);
      assert.equal(await readFile(journal, 'utf8'), history);
    }
    assert.equal(exactN7ManagedHumanApproval(prior, 'other-project', 'n7_access_protocol', 'original', prior.reviewed_sources[0]!.source_hash), null);
    assert.equal(exactN7ManagedHumanApproval(prior, 'project', 'n7_confirmation_result', 'original', prior.reviewed_sources[0]!.source_hash), null);
    assert.deepEqual(await confirmations.findHumanConfirmationRecordById('project', 'original-approval'), prior);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
