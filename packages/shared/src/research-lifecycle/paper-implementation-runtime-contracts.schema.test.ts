import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import {
  PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_OPTION_DESIGNER_ROLE_SLOT_ID,
  PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_RISK_CHALLENGER_ROLE_SLOT_ID,
  paperImplementationP1RuntimeReviewRoleWireOutputSchema,
  paperImplementationExperimentPlanningRoleOutputSchema,
  paperImplementationCrossBoardSynthesisRoleOutputSchema,
  paperImplementationEvidenceBoardCurationRoleOutputSchema,
  paperImplementationFeasibilityPlanningRoleOutputSchema,
  paperImplementationMotiveDecompositionRoleOutputSchema,
  paperImplementationMotiveEvolutionOptionDesignerRoleOutputSchema,
  paperImplementationMotiveEvolutionOptionDesignerRoleWireOutputSchema,
  paperImplementationMotiveEvolutionRiskChallengerRoleOutputSchema,
  paperImplementationMotiveEvolutionRiskChallengerRoleWireOutputSchema,
  paperImplementationRoutePlanningRoleOutputSchema,
  paperImplementationValidationCyclePlanningRoleOutputSchema,
  paperImplementationResultAnalysisRoleOutputSchema,
  paperImplementationTraceIntegrityRoleOutputSchema,
  type PaperImplementationMotiveEvolutionDecisionOption,
  type PaperImplementationMotiveEvolutionDesignedOption,
  type PaperImplementationMotiveEvolutionOptionDesignerRoleOutput,
  type PaperImplementationMotiveEvolutionRiskChallengerRoleOutput,
} from './paper-implementation-runtime-contracts.js';
import type { TopicSelectionFunctionalRef } from './topic-selection-control-plane-contracts.js';

function hash(seed: string): string {
  const value = Array.from(seed).reduce((sum, char) => sum + char.charCodeAt(0), 0) % 16;
  return value.toString(16).repeat(64);
}

async function validatesBody(schema: Record<string, unknown>, body: unknown): Promise<boolean> {
  const app = Fastify({
    ajv: {
      customOptions: {
        allErrors: true,
        removeAdditional: false,
      },
    },
  });
  app.post('/validate', { schema: { body: schema } }, async () => ({ ok: true }));
  try {
    const result = await app.inject({
      method: 'POST',
      url: '/validate',
      payload: body as Record<string, unknown>,
    });
    return result.statusCode === 200;
  } finally {
    await app.close();
  }
}

function ref(refType: string, refId: string): TopicSelectionFunctionalRef {
  return {
    ref_type: refType,
    ref_id: refId,
    title_card_id: 'title_card_001',
    version_id: 'v1',
  };
}

function motiveEvolutionDesignedOption(
  _optionKey: string,
  overrides: Partial<PaperImplementationMotiveEvolutionDesignedOption> = {},
): PaperImplementationMotiveEvolutionDesignedOption {
  return {
    option_kind: 'supersede',
    supporting_refs: [ref('evidence_binding', 'evidence_binding_001')],
    challenging_refs: [ref('challenge', 'challenge_001')],
    portfolio_impact_class: 'semantic_version_change',
    human_confirmation_required: true,
    recommended_next_gate: 'motive_evolution_review',
    blocker_codes: [],
    warning_codes: [],
    ...overrides,
  };
}

function motiveEvolutionDecisionOption(
  _optionKey: string,
  overrides: Partial<PaperImplementationMotiveEvolutionDecisionOption> = {},
): PaperImplementationMotiveEvolutionDecisionOption {
  return {
    ...motiveEvolutionDesignedOption(_optionKey),
    challenge_check: {
      evidence_status: 'partial',
      trace_status: 'satisfied',
      portfolio_status: 'partial',
      human_confirmation_status: 'blocked',
      downstream_impact_status: 'partial',
      blocking_reason_codes: ['human_confirmation_required'],
    },
    ...overrides,
  };
}

function motiveEvolutionDesignedOptionsByKey(
  optionKey: string,
  overrides: Partial<PaperImplementationMotiveEvolutionDesignedOption> = {},
): Record<string, PaperImplementationMotiveEvolutionDesignedOption> {
  return {
    [optionKey]: motiveEvolutionDesignedOption(optionKey, overrides),
  };
}

function motiveEvolutionDecisionOptionsByKey(
  optionKey: string,
  overrides: Partial<PaperImplementationMotiveEvolutionDecisionOption> = {},
): Record<string, PaperImplementationMotiveEvolutionDecisionOption> {
  return {
    [optionKey]: motiveEvolutionDecisionOption(optionKey, overrides),
  };
}

function motiveEvolutionDesignerRoleOutput(
  overrides: Partial<PaperImplementationMotiveEvolutionOptionDesignerRoleOutput> = {},
): PaperImplementationMotiveEvolutionOptionDesignerRoleOutput {
  return {
    role_slot_id: PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_OPTION_DESIGNER_ROLE_SLOT_ID,
    role_status: 'passed',
    summary: 'Motive evolution option designer proposed bounded support options.',
    cited_source_refs: [ref('source', 'source_001')],
    support_result_status: 'options_proposed',
    blocker_codes: [],
    warning_codes: [],
    no_domain_gate_request: true,
    no_queue_side_effect: true,
    no_motive_write_side_effect: true,
    no_motive_evolution_side_effect: true,
    no_portfolio_mutation_side_effect: true,
    no_board_write_side_effect: true,
    no_evidence_binding_side_effect: true,
    no_trace_repair_queue_side_effect: true,
    reviewed_target_motive_refs: [ref('core_motive', 'core_motive_001')],
    reviewed_core_motive_version_refs: [ref('core_motive_version', 'core_motive_version_001')],
    designed_options: motiveEvolutionDesignedOptionsByKey('evolution_option_001'),
    option_set_hash: hash('motive-evolution-option-set-001'),
    ...overrides,
  };
}

function motiveEvolutionChallengerRoleOutput(
  overrides: Partial<PaperImplementationMotiveEvolutionRiskChallengerRoleOutput> = {},
): PaperImplementationMotiveEvolutionRiskChallengerRoleOutput {
  return {
    role_slot_id: PAPER_IMPLEMENTATION_MOTIVE_EVOLUTION_RISK_CHALLENGER_ROLE_SLOT_ID,
    role_status: 'passed',
    summary: 'Motive evolution risk challenger covered every designed option.',
    cited_source_refs: [ref('source', 'source_001')],
    support_result_status: 'options_proposed',
    blocker_codes: [],
    warning_codes: [],
    no_domain_gate_request: true,
    no_queue_side_effect: true,
    no_motive_write_side_effect: true,
    no_motive_evolution_side_effect: true,
    no_portfolio_mutation_side_effect: true,
    no_board_write_side_effect: true,
    no_evidence_binding_side_effect: true,
    no_trace_repair_queue_side_effect: true,
    designer_role_artifact_ref: ref('motive_evolution_role_artifact', 'designer_role_001'),
    designer_role_artifact_hash: hash('designer-role-001'),
    option_set_hash: hash('motive-evolution-option-set-001'),
    challenged_option_keys: ['evolution_option_001'],
    decision_options: motiveEvolutionDecisionOptionsByKey('evolution_option_001'),
    ...overrides,
  };
}

test('motive evolution wire schemas reproduce the gs001-lora-live-004 mismatch and stay strict-representable (S3-β1)', async () => {
  // --- Reproduction pin (run gs001-lora-live-004, step motive_evolution,
  // blockers=[SCHEMA_VALIDATION_FAILED], 3 provider calls) ---
  // OpenAI strict structured output cannot represent the canonical by-key
  // option maps: the gateway normalizer forces `additionalProperties: false`
  // + `properties: {}` on them, so the strict decoder only ever emits `{}`.
  // The best options-proposing output a provider could physically produce is
  // therefore options_proposed with empty maps/keys — which the canonical
  // schema must (and does) reject. This is the deterministic mismatch that
  // exhausted the retries in the live run.
  const strictModeForcedChallengerOutput = {
    ...motiveEvolutionChallengerRoleOutput(),
    support_result_status: 'options_proposed',
    challenged_option_keys: [],
    decision_options: {},
  };
  assert.equal(
    await validatesBody(paperImplementationMotiveEvolutionRiskChallengerRoleOutputSchema, strictModeForcedChallengerOutput),
    false,
  );
  const strictModeForcedDesignerOutput = {
    ...motiveEvolutionDesignerRoleOutput(),
    support_result_status: 'options_proposed',
    designed_options: {},
  };
  assert.equal(
    await validatesBody(paperImplementationMotiveEvolutionOptionDesignerRoleOutputSchema, strictModeForcedDesignerOutput),
    false,
  );

  // --- Wire replay: the same semantic content encoded as option entry
  // arrays validates against the provider wire schemas. ---
  assert.equal(
    await validatesBody(paperImplementationMotiveEvolutionOptionDesignerRoleWireOutputSchema, motiveEvolutionWireDesignerRoleOutput()),
    true,
  );
  assert.equal(
    await validatesBody(paperImplementationMotiveEvolutionRiskChallengerRoleWireOutputSchema, motiveEvolutionWireChallengerRoleOutput()),
    true,
  );

  // The designer wire keeps its fail-closed invariants: options_proposed still
  // requires a non-empty entry array...
  assert.equal(
    await validatesBody(paperImplementationMotiveEvolutionOptionDesignerRoleWireOutputSchema, {
      ...motiveEvolutionWireDesignerRoleOutput(),
      designed_option_entries: [],
    }),
    false,
  );
  // ...while the CHALLENGER wire (T-124 G4.6 Fix 2) keeps shape only — the
  // options_proposed count/coverage interlock moved to the runtime service
  // semantic layer (MOTIVE_EVOLUTION_CHALLENGE_COVERAGE_MISSING, pinned in
  // paper-implementation-motive-evolution-runtime-service.unit.test.ts). The
  // canonical challenger schema keeps the interlock unchanged (zero relaxation).
  assert.equal(
    await validatesBody(paperImplementationMotiveEvolutionRiskChallengerRoleWireOutputSchema, {
      ...motiveEvolutionWireChallengerRoleOutput(),
      challenged_option_keys: [],
      decision_option_entries: [],
    }),
    true,
  );
  assert.equal(
    await validatesBody(paperImplementationMotiveEvolutionRiskChallengerRoleOutputSchema, {
      ...motiveEvolutionChallengerRoleOutput(),
      challenged_option_keys: [],
      decision_options: {},
    }),
    false,
  );
  // G4.6 Fix 2 linkage move: a challenge_check carrying blocking_reason_codes
  // with NO blocked status is wire-ACCEPTED (shape only) but stays canonically
  // rejected — the semantic layer's MOTIVE_EVOLUTION_CHALLENGE_CHECK_INCONSISTENT
  // is the enforcement point now (pinned in the runtime service unit test).
  const danglingChallengeCheck = {
    evidence_status: 'partial',
    trace_status: 'satisfied',
    portfolio_status: 'partial',
    human_confirmation_status: 'satisfied',
    downstream_impact_status: 'partial',
    blocking_reason_codes: ['residual_risk_without_blocked_status'],
  };
  const danglingReasonEntry = {
    ...motiveEvolutionWireChallengerRoleOutput(),
    decision_option_entries: (motiveEvolutionWireChallengerRoleOutput().decision_option_entries as Array<Record<string, unknown>>).map(
      (entry) => ({
        ...entry,
        challenge_check: danglingChallengeCheck,
      }),
    ),
  };
  assert.equal(
    await validatesBody(paperImplementationMotiveEvolutionRiskChallengerRoleWireOutputSchema, danglingReasonEntry),
    true,
  );
  const danglingReasonCanonical = {
    ...motiveEvolutionChallengerRoleOutput(),
    decision_options: Object.fromEntries(
      Object.entries(motiveEvolutionChallengerRoleOutput().decision_options as unknown as Record<string, Record<string, unknown>>).map(
        ([key, option]) => [key, {
          ...option,
          challenge_check: danglingChallengeCheck,
        }],
      ),
    ),
  };
  assert.equal(
    await validatesBody(paperImplementationMotiveEvolutionRiskChallengerRoleOutputSchema, danglingReasonCanonical),
    false,
  );
  // ...the human-confirmation gate guardrail survives per entry...
  assert.equal(
    await validatesBody(paperImplementationMotiveEvolutionOptionDesignerRoleWireOutputSchema, {
      ...motiveEvolutionWireDesignerRoleOutput(),
      designed_option_entries: [{
        option_key: 'evolution_option_001',
        ...motiveEvolutionDesignedOption('evolution_option_001', { human_confirmation_required: false }),
      }],
    }),
    false,
  );
  // ...and the canonical map fields are forbidden on the wire (no dual-shape
  // ambiguity for real provider outputs).
  assert.equal(
    await validatesBody(paperImplementationMotiveEvolutionOptionDesignerRoleWireOutputSchema, motiveEvolutionDesignerRoleOutput()),
    false,
  );
  assert.equal(
    await validatesBody(paperImplementationMotiveEvolutionRiskChallengerRoleWireOutputSchema, motiveEvolutionChallengerRoleOutput()),
    false,
  );
  // no_evolution_needed keeps its empty-entry form on the wire.
  assert.equal(
    await validatesBody(paperImplementationMotiveEvolutionRiskChallengerRoleWireOutputSchema, {
      ...motiveEvolutionWireChallengerRoleOutput(),
      support_result_status: 'no_evolution_needed',
      challenged_option_keys: [],
      decision_option_entries: [],
      blocker_codes: [],
    }),
    true,
  );

  // --- Strict-representability pin: the wire schemas must never contain the
  // two constructs the OpenAI normalizer degrades (dynamic-key maps): a
  // `propertyNames` keyword or a schema-valued `additionalProperties`. The
  // canonical schemas do contain them — that asymmetry is the reason the wire
  // encoding exists. ---
  assert.equal(hasStrictModeDegenerateMapSchema(paperImplementationMotiveEvolutionOptionDesignerRoleWireOutputSchema), false);
  assert.equal(hasStrictModeDegenerateMapSchema(paperImplementationMotiveEvolutionRiskChallengerRoleWireOutputSchema), false);
  assert.equal(hasStrictModeDegenerateMapSchema(paperImplementationMotiveEvolutionOptionDesignerRoleOutputSchema), true);
  assert.equal(hasStrictModeDegenerateMapSchema(paperImplementationMotiveEvolutionRiskChallengerRoleOutputSchema), true);
});

test('T-124 S3 F5-2: every provider-sent role output schema is free of strict-mode-degenerate map nodes', () => {
  // The exact schema constants the runtime services hand to the LLM gateway as
  // the OpenAI strict `json_schema` (wire variant wherever one exists). After
  // F5-1 the gateway guardrail must fire ZERO times on any of them.
  const providerSentSchemas: Array<[string, Record<string, unknown>]> = [
    ['p1_wire', paperImplementationP1RuntimeReviewRoleWireOutputSchema as unknown as Record<string, unknown>],
    ['result_analysis', paperImplementationResultAnalysisRoleOutputSchema as unknown as Record<string, unknown>],
    ['motive_evolution_option_designer_wire', paperImplementationMotiveEvolutionOptionDesignerRoleWireOutputSchema as unknown as Record<string, unknown>],
    ['motive_evolution_risk_challenger_wire', paperImplementationMotiveEvolutionRiskChallengerRoleWireOutputSchema as unknown as Record<string, unknown>],
    ['trace_integrity', paperImplementationTraceIntegrityRoleOutputSchema as unknown as Record<string, unknown>],
    ['experiment_planning', paperImplementationExperimentPlanningRoleOutputSchema as unknown as Record<string, unknown>],
    ['route_planning', paperImplementationRoutePlanningRoleOutputSchema as unknown as Record<string, unknown>],
    ['validation_cycle_planning', paperImplementationValidationCyclePlanningRoleOutputSchema as unknown as Record<string, unknown>],
    ['feasibility_planning', paperImplementationFeasibilityPlanningRoleOutputSchema as unknown as Record<string, unknown>],
    ['cross_board_synthesis', paperImplementationCrossBoardSynthesisRoleOutputSchema as unknown as Record<string, unknown>],
    ['evidence_board_curation', paperImplementationEvidenceBoardCurationRoleOutputSchema as unknown as Record<string, unknown>],
    ['motive_decomposition', paperImplementationMotiveDecompositionRoleOutputSchema as unknown as Record<string, unknown>],
  ];
  for (const [name, schema] of providerSentSchemas) {
    assert.equal(hasStrictModeDegenerateMapSchema(schema), false, `${name} provider-sent schema must be strict-representable`);
  }
});

function motiveEvolutionWireDesignerRoleOutput(): Record<string, unknown> {
  const { designed_options: designedOptions, ...rest } = motiveEvolutionDesignerRoleOutput();
  return {
    ...rest,
    designed_option_entries: Object.entries(designedOptions).map(([optionKey, option]) => ({
      option_key: optionKey,
      ...option,
    })),
  };
}

function motiveEvolutionWireChallengerRoleOutput(): Record<string, unknown> {
  const { decision_options: decisionOptions, ...rest } = motiveEvolutionChallengerRoleOutput();
  return {
    ...rest,
    decision_option_entries: Object.entries(decisionOptions).map(([optionKey, option]) => ({
      option_key: optionKey,
      ...option,
    })),
  };
}

/**
 * Detects the JSON-Schema object nodes that OpenAI strict structured output
 * cannot represent and that the backend gateway normalizer silently degrades to
 * always-empty objects. This MUST stay in lock-step with the gateway guardrail
 * `assertOpenAiStructuredOutputSchemaEncodable` (llm-gateway.ts, T-124 S3 复审
 * F5-2): an object node with no fixed properties that is either a dynamic-key
 * map (`propertyNames`, or a schema-valued `additionalProperties`) or a
 * completely bare `{type:'object'}`.
 *
 * The legacy open-payload escape hatch `{type:'object', additionalProperties:
 * true}` (no `propertyNames`, e.g. `legacy_ref`) is intentionally NOT flagged —
 * it is only narrowed to `{}`, matching the guardrail exemption.
 */
function hasStrictModeDegenerateMapSchema(schema: unknown): boolean {
  if (Array.isArray(schema)) {
    return schema.some((item) => hasStrictModeDegenerateMapSchema(item));
  }
  if (!schema || typeof schema !== 'object') {
    return false;
  }
  const record = schema as Record<string, unknown>;
  const hasProperties = Boolean(record.properties)
    && typeof record.properties === 'object'
    && Object.keys(record.properties as Record<string, unknown>).length > 0;
  if (!hasProperties) {
    if ('propertyNames' in record) {
      return true;
    }
    if (typeof record.additionalProperties === 'object' && record.additionalProperties !== null) {
      return true;
    }
    if (record.type === 'object'
      && !('propertyNames' in record)
      && !('additionalProperties' in record)) {
      return true;
    }
  }
  return Object.values(record).some((value) => hasStrictModeDegenerateMapSchema(value));
}
