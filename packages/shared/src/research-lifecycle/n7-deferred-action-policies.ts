// Fixed consumer duties remain mandatory regardless of the Human's text classification.
export const N7_DEFERRED_ACTION_POLICIES = {
  queue_execution: { owner: 'execution_intake', deadline: 'before_queue_execution', categories: ['D1', 'D2', 'D3', 'D4'] },
  offline_measurement: { owner: 'managed_offline_measurement', deadline: 'before_offline_measurement', categories: ['D2', 'D3', 'D4'] },
  confirmation_data: { owner: 'managed_confirmation_access', deadline: 'before_confirmation_data_access', categories: ['D2', 'D3', 'D5', 'D6'] },
  confirmation_result: { owner: 'managed_confirmation_access', deadline: 'before_confirmation_result_access', categories: ['D3', 'D5', 'D6'] },
  confirmation_result_adoption: { owner: 'managed_confirmation_access', deadline: 'before_confirmation_result_adoption', categories: ['D3', 'D5', 'D6'] },
  claim_expansion: { owner: 'claim_boundary', deadline: 'before_claim_expansion', categories: ['D7'] },
} as const;
export type N7DeferredAction = keyof typeof N7_DEFERRED_ACTION_POLICIES;
export type N7DeferredCategory = typeof N7_DEFERRED_ACTION_POLICIES[N7DeferredAction]['categories'][number];
