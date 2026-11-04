import { stableStringify } from './literature-content-processing-utils.js';

export type N7HostedScope = {
  preparation_source_hash: string;
  protocol_hash: string;
  run_manifest_hash: string;
  run_cell_id: string;
  partition_id: string;
  input_pin_hash: string;
  result_slot: string;
};
type AccessEvent = { sequence: number; at: string; action: 'data_release' | 'result_read' };
export interface N7HostedFirstAccessProof {
  scope: N7HostedScope;
  frozen_at: string;
  /** The provider access owner attests to coverage from provisioning, including alternate read routes. */
  complete_from_provisioning: boolean;
  events: readonly AccessEvent[];
}

export function assertN7HostedFirstAccess(
  scope: N7HostedScope,
  proof: N7HostedFirstAccessProof | null,
  action: 'data_release' | 'result_read',
  now: string,
) {
  if (!proof || !proof.complete_from_provisioning) throw new Error('N7_HOSTED_ACCESS_HISTORY_UNVERIFIED');
  if (Object.values(scope).some((value) => !value.trim())
    || stableStringify(proof.scope) !== stableStringify(scope)) throw new Error('N7_HOSTED_ACCESS_SCOPE_DRIFT');
  const frozen = Date.parse(proof.frozen_at);
  const current = Date.parse(now);
  if (!Number.isFinite(frozen) || !Number.isFinite(current) || frozen >= current) {
    throw new Error('N7_HOSTED_ACCESS_ORDER_INVALID');
  }
  let prior = frozen;
  let released = false;
  let read = false;
  for (const [index, event] of proof.events.entries()) {
    const at = Date.parse(event.at);
    if (event.sequence !== index + 1 || !Number.isFinite(at) || at <= frozen || at < prior || at > current
      || (event.action !== 'data_release' && event.action !== 'result_read')
      || (event.action === 'result_read' && !released)
      || (event.action === 'data_release' && released)
      || read) throw new Error('N7_HOSTED_ACCESS_ORDER_INVALID');
    prior = at;
    released ||= event.action === 'data_release';
    read ||= event.action === 'result_read';
  }
  if ((action === 'data_release' && released) || (action === 'result_read' && (!released || read))) {
    throw new Error('N7_HOSTED_ACCESS_ORDER_INVALID');
  }
}
