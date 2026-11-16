import type { RunPaperImplementationResultAnalysisRuntimeRequest } from './paper-implementation-runtime-contracts.js';

export const SCIENTIFIC_HANDOFF_STATES = ['collecting_facts', 'scientific_validation_failed', 'awaiting_evidence_relay',
  'interpretation_ready', 'interpretation_running', 'ambiguous_external_effect', 'local_recovery_ready',
  'interpretation_failed', 'proposal_pending_review', 'proposal_stale', 'packet_projection_pending', 'historical_complete', 'blocked'] as const;
export const SCIENTIFIC_INVOCATION_READ_STATES = ['prepared', 'in_flight', 'ambiguous_external_effect', 'response_durable', 'complete', 'failed'] as const;

export interface PaperImplementationScientificHandoff {
  state: (typeof SCIENTIFIC_HANDOFF_STATES)[number];
  enabled: boolean;
  expected_cycle_version: number | null;
  expected_closure_watermark_hash: string | null;
  interpretation_request: RunPaperImplementationResultAnalysisRuntimeRequest | null;
  invocations: Array<{
    receipt_id: string;
    execution_sequence: number;
    state: (typeof SCIENTIFIC_INVOCATION_READ_STATES)[number];
    watermark_hash: string;
    current: boolean;
    proposal_id: string | null;
    proposal_hash: string | null;
    replay_request: RunPaperImplementationResultAnalysisRuntimeRequest;
  }>;
  blocker_code: string | null;
}
const text = { type: 'string', minLength: 1 } as const;
const nullableText = { anyOf: [text, { type: 'null' }] } as const;
// These are typed read-back command bodies. Submission uses the canonical runtime
// request validator; importing it here would cycle through the PI owner contracts.
// Preserve the server-derived command fields during HTTP response serialization.
const commandBody = { type: 'object', additionalProperties: true } as const;
export const paperImplementationScientificHandoffSchema = {
  type: 'object', additionalProperties: false,
  required: ['state', 'enabled', 'expected_cycle_version', 'expected_closure_watermark_hash', 'interpretation_request', 'invocations', 'blocker_code'],
  properties: {
    state: { enum: SCIENTIFIC_HANDOFF_STATES }, enabled: { type: 'boolean' },
    expected_cycle_version: { anyOf: [{ type: 'integer', minimum: 0 }, { type: 'null' }] },
    expected_closure_watermark_hash: nullableText,
    interpretation_request: { anyOf: [commandBody, { type: 'null' }] },
    invocations: { type: 'array', items: {
      type: 'object', additionalProperties: false,
      required: ['receipt_id', 'execution_sequence', 'state', 'watermark_hash', 'current', 'proposal_id', 'proposal_hash', 'replay_request'],
      properties: { receipt_id: text, execution_sequence: { type: 'integer', minimum: 1 },
        state: { enum: SCIENTIFIC_INVOCATION_READ_STATES }, watermark_hash: text, current: { type: 'boolean' },
        proposal_id: nullableText, proposal_hash: nullableText, replay_request: commandBody },
    } }, blocker_code: nullableText,
  },
} as const;
