import type { ExperimentFoundationAliyunNormalizedProviderOutcomeV1, ExperimentFoundationAliyunRealExternalJobRefV1 } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-real-provider-v2-contracts';

// Historical collected handoffs remain readable with their original outcome identity.
export type ExperimentFoundationCollectSucceededOutcomeV1 = Readonly<
  ExperimentFoundationAliyunNormalizedProviderOutcomeV1 & {
    operation: 'collect';
    provider_status: 'Succeeded';
    normalized_state: 'succeeded';
    external_job_ref: ExperimentFoundationAliyunRealExternalJobRefV1;
    result_manifest_hash: string;
  }
>;

export interface ExperimentFoundationValidatedProviderResultEnvelopeV1 {
  readonly handoff_schema_version:
    'ExperimentFoundationValidatedProviderResultEnvelope@v1';
  readonly canonical_envelope_json: string;
  readonly envelope_content_hash: string;
  readonly envelope_byte_size: number;
}

export interface ExperimentFoundationRealProviderCollectSuccessV2 {
  readonly outcome: ExperimentFoundationCollectSucceededOutcomeV1;
  readonly validated_result: ExperimentFoundationValidatedProviderResultEnvelopeV1;
}

/** Reader implementations may opt into bounded retry only through this exact type. */
export class ExperimentFoundationTransientExactResultReadErrorV2 extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'ExperimentFoundationTransientExactResultReadErrorV2';
  }
}

// This stored hash domain stays unchanged so historical scientific sources revalidate.
export const COLLECTED_RESULT_ENVELOPE_RECORD_KIND_V1 = 'AliyunPaiDlcCollectedResultEnvelope';
