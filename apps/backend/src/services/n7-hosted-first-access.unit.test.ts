import assert from 'node:assert/strict';
import test from 'node:test';
import { assertN7HostedFirstAccess, type N7HostedFirstAccessProof } from './n7-hosted-first-access.js';

test('hosted access requires full authoritative history, exact pins and ordered freeze, release and read', () => {
  const scope = { preparation_source_hash: 'source', protocol_hash: 'protocol', run_manifest_hash: 'run',
    run_cell_id: 'cell', partition_id: 'holdout', input_pin_hash: 'material', result_slot: 'result' };
  const proof: N7HostedFirstAccessProof = {
    scope, complete_from_provisioning: true, frozen_at: '2026-11-04T10:00:00Z', events: [],
  };
  const now = '2026-11-04T10:30:00Z';
  assert.throws(() => assertN7HostedFirstAccess(scope, null, 'data_release', now), /HISTORY_UNVERIFIED/);
  assert.throws(() => assertN7HostedFirstAccess(scope, { ...proof, complete_from_provisioning: false },
    'data_release', now), /HISTORY_UNVERIFIED/);
  assert.throws(() => assertN7HostedFirstAccess({ ...scope, input_pin_hash: 'replaced' }, proof,
    'data_release', now), /SCOPE_DRIFT/);
  assert.doesNotThrow(() => assertN7HostedFirstAccess(scope, proof, 'data_release', now));
  assert.throws(() => assertN7HostedFirstAccess(scope, proof, 'result_read', now), /ORDER_INVALID/);
  const released: N7HostedFirstAccessProof = {
    ...proof, events: [{ sequence: 1, at: '2026-11-04T10:10:00Z', action: 'data_release' }],
  };
  assert.doesNotThrow(() => assertN7HostedFirstAccess(scope, released, 'result_read', now));
  assert.throws(() => assertN7HostedFirstAccess(scope, { ...released, frozen_at: '2026-11-04T10:11:00Z' },
    'result_read', now), /ORDER_INVALID/);
  assert.throws(() => assertN7HostedFirstAccess(scope, { ...released,
    events: [{ sequence: 2, at: '2026-11-04T10:10:00Z', action: 'data_release' }] },
  'result_read', now), /ORDER_INVALID/);
});
