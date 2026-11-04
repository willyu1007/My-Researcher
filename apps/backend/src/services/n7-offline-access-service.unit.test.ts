import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { digestN7Bytes, N7OfflineAccessService, type N7OfflineProtocol } from './n7-offline-access-service.js';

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
    const access = new N7OfflineAccessService(journal, {
      resolve: async () => ({ sourceHash, frozenAt, n7Source }), now: () => '2026-11-04T11:00:00.000Z',
    });
    const exploration = { ...protocol, targets: { offline_measurement: [data] } };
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
    assert.equal(await readFile(journal, 'utf8'), '');
    const accepted = await access.confirmationData(protocol, 'release');
    assert.equal(accepted.released, true);
    assert.deepEqual(accepted.bytes, [Buffer.from('held-out data')]);
    assert.deepEqual(accepted.receipts.map(({ status, evidence_sha256 }) => [status, evidence_sha256]),
      [['accepted', evidence.D5.sha256], ['accepted', evidence.D6.sha256]]);
    assert.deepEqual(accepted.receipts[0]?.source, n7Source);
    assert.equal(accepted.receipts[0]?.partition_id, 'split');
    const otherPartition = await access.confirmationData({ ...protocol, partition_id: 'other' }, 'release');
    assert.equal(otherPartition.bytes, null);
    assert.ok(otherPartition.receipts.every(({ status }) => status === 'blocked'));
    assert.deepEqual(await access.read(protocol, 'confirmation_result'), [Buffer.from('held-out result')]);
    const history = await readFile(journal, 'utf8');
    assert.equal(history.trim().split('\n').length, 3);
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
