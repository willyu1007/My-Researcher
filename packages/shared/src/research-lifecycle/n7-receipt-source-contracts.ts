export interface N7ReceiptSource {
  contract: { ref_id: string; version_id: string };
  confirmed_snapshot_hash: string;
}

/** Compare owner-issued receipts to the frozen question; matching does not authorize another action. */
export function matchesN7ReceiptSource(actual: N7ReceiptSource | null | undefined, expected: N7ReceiptSource): boolean {
  return actual?.contract.ref_id === expected.contract.ref_id
    && actual.contract.version_id === expected.contract.version_id
    && actual.confirmed_snapshot_hash === expected.confirmed_snapshot_hash;
}

export const n7ReceiptSourceSchema = {
  type: 'object', additionalProperties: false,
  required: ['contract', 'confirmed_snapshot_hash'],
  properties: {
    contract: {
      type: 'object', additionalProperties: false, required: ['ref_id', 'version_id'],
      properties: { ref_id: { type: 'string', minLength: 1 }, version_id: { type: 'string', minLength: 1 } },
    },
    confirmed_snapshot_hash: { type: 'string', minLength: 1 },
  },
} as const;
