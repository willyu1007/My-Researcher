export type ExperimentFoundationExecutionAuthorizationProviderV2 = 'hf_jobs' | 'local_process';

export interface ExperimentFoundationExecutionAuthorizationV2 {
  authorization_id: string;
  provider: ExperimentFoundationExecutionAuthorizationProviderV2;
  provider_namespace: string;
  implementation_project_id: string;
  spend_ceiling_micro_usd: number;
  allowed_flavors: string[];
  max_concurrency: number;
  max_timeout_seconds: number;
  expires_at: string;
  issued_at: string;
  revoked_at: string | null;
  revocation_reason: string | null;
  state_version: number;
}

export interface ExperimentFoundationExecutionAuthorizationV2IssueRequest {
  business_idempotency_key: string;
  provider?: ExperimentFoundationExecutionAuthorizationProviderV2;
  implementation_project_id: string;
  provider_namespace: string;
  spend_ceiling_micro_usd: number;
  allowed_flavors: string[];
  max_concurrency: number;
  max_timeout_seconds: number;
  expires_at: string;
}

export interface ExperimentFoundationExecutionAuthorizationV2RevokeRequest {
  business_idempotency_key: string;
  reason: string;
}

export interface ExperimentFoundationExecutionReservationV2 {
  reservation_id: string;
  authorization_id: string;
  execution_attempt_id: string;
  flavor: string;
  unit_cost_micro_usd_per_minute: number;
  timeout_seconds: number;
  reserved_micro_usd: number;
  state: 'reserved' | 'settled';
  settled_micro_usd: number | null;
  created_at: string;
  settled_at: string | null;
}

export interface ExperimentFoundationExecutionAuthorizationV2Usage {
  committed_micro_usd: number;
  remaining_micro_usd: number;
  active_reservation_count: number;
}

export interface ExperimentFoundationExecutionAuthorizationV2ReadResponse {
  authorization: ExperimentFoundationExecutionAuthorizationV2;
  usage: ExperimentFoundationExecutionAuthorizationV2Usage;
}

export type ExperimentFoundationExecutionAuthorizationV2ListResponse =
  ExperimentFoundationExecutionAuthorizationV2ReadResponse[];

export interface ExperimentFoundationExecutionAuthorizationV2CommandResponse
extends ExperimentFoundationExecutionAuthorizationV2ReadResponse {
  replayed: boolean;
}

const nonEmptyString = { type: 'string', minLength: 1 } as const;
const timestamp = {
  type: 'string',
  pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(?:\\.\\d{1,3})?(?:Z|[+-]\\d{2}:\\d{2})$',
} as const;
const positiveSafeInteger = { type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER } as const;
const nonNegativeSafeInteger = { ...positiveSafeInteger, minimum: 0 } as const;
const flavor = { type: 'string', pattern: '^[a-z0-9][a-z0-9-]{0,63}$' } as const;
const reason = { type: 'string', minLength: 1, maxLength: 500 } as const;
const providerSchema = { type: 'string', enum: ['hf_jobs', 'local_process'] } as const;
const envelopeProperties = {
  implementation_project_id: nonEmptyString,
  provider_namespace: { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$' },
  spend_ceiling_micro_usd: { type: 'integer', minimum: 0, maximum: 1_000_000_000_000 },
  allowed_flavors: { type: 'array', minItems: 1, maxItems: 16, uniqueItems: true, items: flavor },
  max_concurrency: { type: 'integer', minimum: 1, maximum: 16 },
  max_timeout_seconds: { type: 'integer', minimum: 60, maximum: 604_800 },
  expires_at: timestamp,
} as const;

const hfSpendFloorGuard = {
  if: { properties: { provider: { const: 'local_process' } }, required: ['provider'] },
  then: { properties: { spend_ceiling_micro_usd: { type: 'integer', minimum: 0, maximum: 1_000_000_000_000 } } },
  else: { properties: { spend_ceiling_micro_usd: { type: 'integer', minimum: 1, maximum: 1_000_000_000_000 } } },
} as const;

export const experimentFoundationExecutionAuthorizationV2IssueRequestSchema = {
  type: 'object', additionalProperties: false,
  required: ['business_idempotency_key', ...Object.keys(envelopeProperties)],
  properties: {
    business_idempotency_key: nonEmptyString,
    provider: providerSchema,
    ...envelopeProperties,
  },
  allOf: [hfSpendFloorGuard],
} as const;

export const experimentFoundationExecutionAuthorizationV2RevokeRequestSchema = {
  type: 'object', additionalProperties: false,
  required: ['business_idempotency_key', 'reason'],
  properties: { business_idempotency_key: nonEmptyString, reason },
} as const;

export const experimentFoundationExecutionAuthorizationV2Schema = {
  type: 'object', additionalProperties: false,
  required: ['authorization_id', 'provider', ...Object.keys(envelopeProperties),
    'issued_at', 'revoked_at', 'revocation_reason', 'state_version'],
  properties: {
    authorization_id: nonEmptyString, provider: providerSchema,
    ...envelopeProperties, issued_at: timestamp,
    revoked_at: { anyOf: [timestamp, { type: 'null' }] },
    revocation_reason: { anyOf: [reason, { type: 'null' }] },
    state_version: { type: 'integer', minimum: 1, maximum: 2_147_483_647 },
  },
  allOf: [hfSpendFloorGuard],
} as const;

// The repository enforces settled_micro_usd <= reserved_micro_usd; standard JSON Schema
// cannot compare sibling numbers. Issuance likewise owns future expiry and sorted flavors.
export const experimentFoundationExecutionReservationV2Schema = {
  type: 'object', additionalProperties: false,
  required: ['reservation_id', 'authorization_id', 'execution_attempt_id', 'flavor',
    'unit_cost_micro_usd_per_minute', 'timeout_seconds', 'reserved_micro_usd', 'state',
    'settled_micro_usd', 'created_at', 'settled_at'],
  properties: {
    reservation_id: nonEmptyString, authorization_id: nonEmptyString,
    execution_attempt_id: nonEmptyString, flavor,
    unit_cost_micro_usd_per_minute: nonNegativeSafeInteger, timeout_seconds: positiveSafeInteger,
    reserved_micro_usd: nonNegativeSafeInteger, state: { type: 'string', enum: ['reserved', 'settled'] },
    settled_micro_usd: { anyOf: [nonNegativeSafeInteger, { type: 'null' }] },
    created_at: timestamp, settled_at: { anyOf: [timestamp, { type: 'null' }] },
  },
} as const;

export const experimentFoundationExecutionAuthorizationV2UsageSchema = {
  type: 'object', additionalProperties: false,
  required: ['committed_micro_usd', 'remaining_micro_usd', 'active_reservation_count'],
  properties: {
    committed_micro_usd: nonNegativeSafeInteger, remaining_micro_usd: nonNegativeSafeInteger,
    active_reservation_count: nonNegativeSafeInteger,
  },
} as const;

export const experimentFoundationExecutionAuthorizationV2ReadResponseSchema = {
  type: 'object', additionalProperties: false, required: ['authorization', 'usage'],
  properties: {
    authorization: experimentFoundationExecutionAuthorizationV2Schema,
    usage: experimentFoundationExecutionAuthorizationV2UsageSchema,
  },
} as const;

export const experimentFoundationExecutionAuthorizationV2ListResponseSchema = {
  type: 'array', items: experimentFoundationExecutionAuthorizationV2ReadResponseSchema,
} as const;

export const experimentFoundationExecutionAuthorizationV2CommandResponseSchema = {
  ...experimentFoundationExecutionAuthorizationV2ReadResponseSchema,
  required: ['authorization', 'usage', 'replayed'],
  properties: {
    ...experimentFoundationExecutionAuthorizationV2ReadResponseSchema.properties,
    replayed: { type: 'boolean' },
  },
} as const;

export const experimentFoundationExecutionAuthorizationV2ParamsSchema = {
  type: 'object', additionalProperties: false, required: ['authorization_id'],
  properties: { authorization_id: nonEmptyString },
} as const;

export const experimentFoundationExecutionAuthorizationV2ProjectParamsSchema = {
  type: 'object', additionalProperties: false, required: ['implementation_project_id'],
  properties: { implementation_project_id: nonEmptyString },
} as const;

export const experimentFoundationExecutionAuthorizationV2ErrorResponseSchema = {
  type: 'object', additionalProperties: false, required: ['error'],
  properties: {
    error: {
      type: 'object', additionalProperties: false, required: ['code', 'message'],
      properties: { code: nonEmptyString, message: nonEmptyString,
        details: { type: 'object', additionalProperties: true } },
    },
  },
} as const;
