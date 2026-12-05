import { experimentPreparationPreviewSchema, experimentPreparationBindingSchema,
  type ExperimentPreparationPreview, type ExperimentPreparationBinding } from './paper-implementation-experiment-preparation-contracts.js';
import { implementationDossierSchema, type ImplementationDossier } from './paper-implementation-result-claim-dossier-contracts.js';
import { validationCycleClosureV2Schema, type ValidationCycleClosureV2 } from './paper-implementation-evidence-v2-contracts.js';
import { scientificSourceManifestV1Schema, experimentFoundationSourceBoundResultCellV2Schema,
  type ScientificSourceManifestV1, type ExperimentFoundationSourceBoundResultCellV2 } from './experiment-foundation-scientific-source-v1-contracts.js';
import { scientificComparisonFactV1Schema, scientificObservationRefV1Schema,
  type ScientificComparisonFactV1, type ScientificObservationRefV1 } from './experiment-foundation-scientific-validation-v2-contracts.js';
import { topicSelectionFunctionalRefSchema, type TopicSelectionFunctionalRef } from './topic-selection-control-plane-contracts.js';

export const SCIENTIFIC_WRITING_DELIVERY_VERSION = 'PaperImplementationScientificWritingDelivery@v1' as const;
export interface ScientificWritingDelivery {
  schema_version: typeof SCIENTIFIC_WRITING_DELIVERY_VERSION;
  writing_entry_packet_id: string;
  dossier: ImplementationDossier;
  preparation_binding: ExperimentPreparationBinding;
  accepted_preview: ExperimentPreparationPreview;
  closure: ValidationCycleClosureV2;
  result_packet_ref: TopicSelectionFunctionalRef;
  validation_report_ref: TopicSelectionFunctionalRef;
  invocation: { receipt_id: string; input_hash: string; watermark_hash: string; model_option_id: string;
    proposal_id: string; proposal_hash: string };
  sources: Array<{ result: ExperimentFoundationSourceBoundResultCellV2; manifest: ScientificSourceManifestV1;
    provider_result_locator: string }>;
  comparison: ScientificComparisonFactV1;
  rows: Array<{ row_key: string; value: number; unit: string;
    display_value: string; display_unit: 'percent' | 'percentage_points' | 'raw'; observation_refs: ScientificObservationRefV1[] }>;
  queue_obligation_receipt_refs?: TopicSelectionFunctionalRef[];
  generator: { version: string; profile_hash: string; selection_rule: string; conversion_rule: string; decimal_places: number };
  content_hash: string;
}
const text = { type: 'string', minLength: 1 } as const;
const hash = { type: 'string', pattern: '^sha256:[a-f0-9]{64}$' } as const;
export const scientificWritingDeliverySchema = {
  type: 'object', additionalProperties: false,
  required: ['schema_version', 'writing_entry_packet_id', 'dossier', 'preparation_binding', 'accepted_preview', 'closure',
    'result_packet_ref', 'validation_report_ref', 'invocation', 'sources', 'comparison', 'rows', 'generator', 'content_hash'],
  properties: {
    schema_version: { const: SCIENTIFIC_WRITING_DELIVERY_VERSION }, writing_entry_packet_id: text,
    dossier: implementationDossierSchema, preparation_binding: experimentPreparationBindingSchema,
    accepted_preview: experimentPreparationPreviewSchema, closure: validationCycleClosureV2Schema,
    result_packet_ref: topicSelectionFunctionalRefSchema, validation_report_ref: topicSelectionFunctionalRefSchema,
    invocation: { type: 'object', additionalProperties: false,
      required: ['receipt_id', 'input_hash', 'watermark_hash', 'model_option_id', 'proposal_id', 'proposal_hash'],
      properties: { receipt_id: text, input_hash: { type: 'string', pattern: '^(sha256:)?[a-f0-9]{64}$' }, watermark_hash: hash, model_option_id: text, proposal_id: text, proposal_hash: text } },
    sources: { type: 'array', minItems: 2, maxItems: 32, items: { type: 'object', additionalProperties: false,
      required: ['result', 'manifest', 'provider_result_locator'], properties: {
        result: experimentFoundationSourceBoundResultCellV2Schema, manifest: scientificSourceManifestV1Schema, provider_result_locator: text } } },
    comparison: scientificComparisonFactV1Schema,
    rows: { type: 'array', minItems: 3, maxItems: 64, items: { type: 'object', additionalProperties: false,
      required: ['row_key', 'value', 'unit', 'display_value', 'display_unit', 'observation_refs'], properties: {
        row_key: { type: 'string', pattern: '^[a-z0-9][a-z0-9_-]{0,79}$' }, value: { type: 'number' }, unit: text,
        display_value: text, display_unit: { enum: ['percent', 'percentage_points', 'raw'] },
        observation_refs: { type: 'array', minItems: 1, maxItems: 2, items: scientificObservationRefV1Schema } } } },
    queue_obligation_receipt_refs: {
      type: 'array',
      minItems: 1,
      maxItems: 32,
      items: topicSelectionFunctionalRefSchema,
    },
    generator: { type: 'object', additionalProperties: false,
      required: ['version', 'profile_hash', 'selection_rule', 'conversion_rule', 'decimal_places'], properties: {
        version: text, profile_hash: hash, selection_rule: text, conversion_rule: text, decimal_places: { const: 4 } } },
    content_hash: hash,
  },
} as const;
