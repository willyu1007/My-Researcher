import type {
  ExperimentFoundationExecutionAuthorizationV2,
  ExperimentFoundationExecutionAuthorizationV2IssueRequest,
  ExperimentFoundationExecutionReservationV2,
} from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-execution-authorization-v2-contracts';

export const EXECUTION_AUTHORIZATION_TEST_NOW = '2026-10-23T00:00:00.000Z';

export function executionAuthorizationIssueV2(overrides: Partial<ExperimentFoundationExecutionAuthorizationV2IssueRequest> = {}): ExperimentFoundationExecutionAuthorizationV2IssueRequest {
  return {
    business_idempotency_key: 'issue-1', implementation_project_id: 'pi-1', provider_namespace: 'researcher',
    spend_ceiling_micro_usd: 10_000_000_000, allowed_flavors: ['cpu-basic', 't4-small'], max_concurrency: 2,
    max_timeout_seconds: 300, expires_at: '2026-10-24T00:00:00.000Z', ...overrides,
  };
}

export function executionAuthorizationV2(overrides: Partial<ExperimentFoundationExecutionAuthorizationV2> = {}): ExperimentFoundationExecutionAuthorizationV2 {
  const { business_idempotency_key: _key, ...envelope } = executionAuthorizationIssueV2();
  return { ...envelope, authorization_id: 'auth-1', provider: 'hf_jobs', issued_at: EXECUTION_AUTHORIZATION_TEST_NOW,
    revoked_at: null, revocation_reason: null, state_version: 1, ...overrides };
}

export function executionReservationV2(overrides: Partial<ExperimentFoundationExecutionReservationV2> = {}): ExperimentFoundationExecutionReservationV2 {
  return {
    reservation_id: 'reservation-1', authorization_id: 'auth-1', execution_attempt_id: 'attempt-1',
    flavor: 'cpu-basic', unit_cost_micro_usd_per_minute: 167, timeout_seconds: 61, reserved_micro_usd: 334,
    state: 'reserved', settled_micro_usd: null, created_at: EXECUTION_AUTHORIZATION_TEST_NOW, settled_at: null, ...overrides,
  };
}
