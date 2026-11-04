import {
  topicSelectionFunctionalRefSchema, type TopicSelectionFunctionalRef,
} from './topic-selection-control-plane-contracts.js';

export interface N7ActionObligationReceipt {
  obligation_id: string;
  checked_at: string;
  next_action: string | null;
  category: 'D1' | 'D3' | 'D7';
  owner: 'execution_intake' | 'claim_boundary';
  action: 'queue_execution' | 'claim_expansion';
  target_ref: TopicSelectionFunctionalRef;
  status: 'accepted' | 'blocked';
  reason_code: string;
  evidence_refs: TopicSelectionFunctionalRef[];
}

export const n7ActionObligationReceiptSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['obligation_id', 'checked_at', 'next_action', 'category', 'owner', 'action', 'target_ref', 'status', 'reason_code', 'evidence_refs'],
  properties: {
    obligation_id: { type: 'string', minLength: 1 },
    checked_at: { type: 'string', minLength: 1 },
    next_action: { type: ['string', 'null'] },
    category: { enum: ['D1', 'D3', 'D7'] },
    owner: { enum: ['execution_intake', 'claim_boundary'] },
    action: { enum: ['queue_execution', 'claim_expansion'] },
    target_ref: topicSelectionFunctionalRefSchema,
    status: { enum: ['accepted', 'blocked'] },
    reason_code: { type: 'string', minLength: 1 },
    evidence_refs: { type: 'array', items: topicSelectionFunctionalRefSchema },
  },
} as const;
