import { PAPER_IMPLEMENTATION_RESULT_ANALYSIS_PROFILE_ID, PAPER_IMPLEMENTATION_RESULT_ANALYSIS_ROLE_SLOT_ID,
  type PaperImplementationResultAnalysisRoleOutput, type RunPaperImplementationResultAnalysisRuntimeRequest,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-runtime-contracts';
import type { PaperImplementationScientificClosureContextResolution } from '../services/paper-implementation-scientific-closure-context-service.js';
import { sha256Text, stableStringify } from '../services/literature-content-processing-utils.js';

/** Controlled transport content only; never used as real scientific interpretation. */
export function scientificInterpretationFixture(cycleId: string, assertionId: string, resolution: PaperImplementationScientificClosureContextResolution) {
  const request: RunPaperImplementationResultAnalysisRuntimeRequest = {
    run_id: 'caller-trace-only', run_mode: 'product', execution_mode: 'provider_llm',
    model_profile_id: PAPER_IMPLEMENTATION_RESULT_ANALYSIS_PROFILE_ID,
    model_option_id: `${PAPER_IMPLEMENTATION_RESULT_ANALYSIS_PROFILE_ID}.openai-balanced`,
    target_ref: { ref_type: 'validation_cycle', ref_id: cycleId },
    input_snapshot_ref: { ref_type: 'implementation_input_snapshot', ref_id: `${cycleId}.interpretation-input` },
    input_snapshot_hash: sha256Text(stableStringify(resolution.context)),
    source_refs: resolution.authoritative_sources.map((item) => item.source_ref),
    source_hashes: resolution.authoritative_sources.map((item) => item.source_hash),
    scientific_closure_intent: { schema_version: 'PaperImplementationScientificClosureIntent@v1',
      expected_closure_watermark_hash: resolution.context.closure_watermark_hash },
  };
  const output: PaperImplementationResultAnalysisRoleOutput = {
    role_slot_id: PAPER_IMPLEMENTATION_RESULT_ANALYSIS_ROLE_SLOT_ID, role_status: 'passed',
    summary: 'Controlled interpretation of the bounded comparison.', cited_source_refs: request.source_refs,
    blocker_codes: [], warning_codes: [], scenario_outputs: (['positive', 'negative', 'inconclusive', 'failed_run'] as const).map((kind) => ({
      scenario_id: `controlled-${kind}`, scenario_kind: kind, summary: 'Keep the registered evidence boundary.',
      support_refs: request.source_refs, challenge_refs: [], limitation_refs: [], forbidden_overclaims: ['Generalization beyond this registered subset.'],
      recommended_claim_refs: [], required_followup_refs: [],
    })), interpretation: { result_summary: 'A bounded result; control content is not a paper claim.',
      supports_assertion_refs: [{ ref_type: 'motive_assertion', ref_id: assertionId }], challenges_assertion_refs: [],
      unexpected_findings: [], failed_run_refs: [], inconclusive_run_refs: [], stale_or_invalidated_evidence_refs: [],
      failed_runs_accounted_for: true, inconclusive_runs_accounted_for: true, exploratory_confirmatory_separated: true },
    reliability: { failed_runs_retained: true, confound_refs: [], limitation_refs: [], reliability_notes: ['Controlled transport only.'] },
    claim_implications: { allowed_claim_ceiling: 'moderate', forbidden_overclaims: ['Generalization beyond this registered subset.'],
      recommended_claim_refs: [], required_followup_refs: [] },
  };
  return { request, output };
}
