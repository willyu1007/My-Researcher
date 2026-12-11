import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { Ajv } from 'ajv';
import { writingProjectContextSchema } from '@paper-engineering-assistant/shared/research-lifecycle/paper-writing-contracts';
import { compiledWritingKnowledgeBundleSchema } from '@paper-engineering-assistant/shared/research-lifecycle/paper-writing-knowledge-contracts';
import { sha256Prefixed } from '@paper-engineering-assistant/shared/research-lifecycle/research-debate-convergence-primitives';
import { serverHashExperimentV2SemanticContent } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-v2-canonical-hash';
import {
  SCIENTIFIC_WRITING_DELIVERY_VERSION,
  type ScientificWritingDelivery,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-writing-delivery-contracts';
import type { PaperWorkspaceRecord } from '@paper-engineering-assistant/shared/research-lifecycle/paper-workspace-contracts';
import type {
  ClaimCandidate,
  ImplementationDossier,
  PaperImplementationWritingEntryPacket,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-result-claim-dossier-contracts';
import type { CoreMotiveVersion } from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-motive-contracts';
import type { TopicSelectionTopicPackageRecord } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-v1b-topic-package-contracts';
import type {
  TopicSelectionAcceptedRiskRecord,
  TopicSelectionDecisionMemoryEntryRecord,
} from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-recheck-risk-memory-contracts';
import type { TopicSelectionEvidenceConflictSetRecord } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-evidence-map-contracts';
import type { AuditCheckpointRecord } from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-audit-checkpoint-contracts';
import type {
  LiteratureFulltextDocumentRecord,
  LiteratureFulltextParagraphRecord,
  LiteratureFulltextSectionRecord,
  LiteratureRecord,
} from '../../repositories/literature-repository.js';
import {
  UpstreamKnowledgeCompilationError,
  UpstreamKnowledgeCompilerService,
  type UpstreamKnowledgeRepositoryPorts,
} from './upstream-knowledge-compiler.js';

const ajv = new Ajv({ allErrors: true, strict: false });
const validateProjectContext = ajv.compile(writingProjectContextSchema);
const validateKnowledgeBundle = ajv.compile(compiledWritingKnowledgeBundleSchema);

function h(seed: string): string {
  return sha256Prefixed(seed);
}

function makeFullLifecycleFixture() {
  const dossierHash = h('dossier-v1');
  const workspace: PaperWorkspaceRecord = {
    id: 'ws_p2',
    display_title: 'Fixed-Budget Dynamic Compositional Retrieval',
    workspace_dir: '/tmp/ws_p2',
    shelf_status: 'active',
    lineage_kind: 'promoted_bridge',
    title_card_id: 'tc_p2',
    literature_topic_id: 'topic_p2',
    accepted_bridge_id: 'bridge_p2',
    paper_project_id: 'pp_p2',
    implementation_project_id: 'impl_p2',
    adopted_waiting_workflow_run_id: null,
    default_provider: 'codex',
    default_autonomy_mode: 'stop_at_human_gates',
    last_active_thread_id: null,
    archived_at: null,
    created_at: '2026-12-11T08:00:00.000Z',
    updated_at: '2026-12-11T08:00:00.000Z',
  };

  const literature: LiteratureRecord = {
    id: 'lit_001',
    title: 'Multi-Hop Retrieval under Exogenous Round Budgets',
    abstractText: 'Analyzes fixed-budget iterative retrieval.',
    keyContentDigest: 'Fixed-budget iteration improves recall on 3-hop benchmarks.',
    authors: ['Jane Researcher', 'Alex Coauthor'],
    year: 2025,
    doiNormalized: '10.1145/9999999.1111111',
    arxivId: '2502.09999',
    normalizedTitle: 'multi-hop retrieval under exogenous round budgets',
    titleAuthorsYearHash: h('lit_001_tay'),
    rightsClass: 'OA',
    tags: ['SIGIR', 'multi-hop'],
    activeEmbeddingVersionId: null,
    createdAt: '2026-12-10T00:00:00.000Z',
    updatedAt: '2026-12-10T00:00:00.000Z',
  };

  const fulltextDoc: LiteratureFulltextDocumentRecord = {
    id: 'doc_001',
    literatureId: 'lit_001',
    sourceAssetId: 'asset_001',
    normalizedText: null,
    normalizedTextPath: null,
    normalizedTextChecksum: h('doc_001'),
    parserName: 'grobid',
    parserVersion: '0.8.0',
    parserArtifactPath: null,
    parserArtifactMimeType: null,
    status: 'READY',
    diagnostics: [],
    createdAt: '2026-12-10T00:00:00.000Z',
    updatedAt: '2026-12-10T00:00:00.000Z',
  };

  const section: LiteratureFulltextSectionRecord = {
    id: 'sec_rec_1',
    documentId: 'doc_001',
    sectionId: 'sec_4',
    title: '4 Experiments',
    level: 1,
    orderIndex: 0,
    startOffset: 0,
    endOffset: 100,
    pageStart: 4,
    pageEnd: 5,
    checksum: h('sec_4'),
    createdAt: '2026-12-10T00:00:00.000Z',
    updatedAt: '2026-12-10T00:00:00.000Z',
  };

  const paragraph: LiteratureFulltextParagraphRecord = {
    id: 'para_rec_1',
    documentId: 'doc_001',
    paragraphId: 'p_12',
    sectionId: 'sec_4',
    orderIndex: 0,
    text: 'At exogenous budget r=2, iterative discrete pushdown achieves +12.4pp EM@10 over dense rewrite.',
    startOffset: 0,
    endOffset: 95,
    pageNumber: 4,
    checksum: h('p_12'),
    confidence: 0.99,
    createdAt: '2026-12-10T00:00:00.000Z',
    updatedAt: '2026-12-10T00:00:00.000Z',
  };

  const topicPackage = {
    topic_package_id: 'pkg_p2',
    title_card_id: 'tc_p2',
    topic_package_ref: { ref_type: 'topic_package', ref_id: 'pkg_p2' },
    title_candidates: ['Fixed-Budget Dynamic Compositional Retrieval'],
    research_background: 'Multi-hop retrieval requires exact predicate tracking across rounds.',
    contribution_summary: 'Discrete state pushdown preserves qualification invariance under exogenous budget r.',
    candidate_methods: ['Discrete state pushdown', 'Iterative dense reranking'],
    evaluation_plan: 'Evaluate on HotpotQA and MuSiQue at r in {1,2,3}.',
    key_risks: ['Latency scaling with round budget r > 3'],
    non_goals: ['Adaptive stopping policy learning'],
  } as unknown as TopicSelectionTopicPackageRecord;

  const conflictSet = {
    evidence_conflict_set_id: 'cs_01',
    evidence_map_id: 'em_01',
    conflict_type: 'baseline_conflict',
    severity: 'moderate',
    support_unit_refs: [{ ref_type: 'evidence_unit', ref_id: 'eu_1' }],
    challenge_unit_refs: [{ ref_type: 'evidence_unit', ref_id: 'eu_2' }],
    baseline_unit_refs: [],
    context_unit_refs: [],
    issue_codes: ['bm25_pool_mismatch'],
  } as unknown as TopicSelectionEvidenceConflictSetRecord;

  const acceptedRisk = {
    accepted_risk_id: 'ar_01',
    risk_type: 'scope_boundary',
    severity: 'warning',
    status: 'active',
    rationale: 'Fixed exogenous r does not cover adaptive early stopping.',
    recheck_condition: 'Keep claims strictly scoped to exogenous round budget r.',
  } as unknown as TopicSelectionAcceptedRiskRecord;

  const decisionMemory = {
    decision_memory_entry_id: 'dm_01',
    source_stage: 'topic_selection_debate',
    memory_type: 'rejection_reason',
    effect_policy: 'warn',
    severity: 'warning',
    status: 'active',
    rationale: 'Rejected end-to-end RL stopping in Paper 2 to decouple from Work 3.',
  } as unknown as TopicSelectionDecisionMemoryEntryRecord;

  const motiveVersion = {
    core_motive_version_id: 'cmv_01',
    motive_id: 'motive_01',
    implementation_project_id: 'impl_p2',
    version_number: 1,
    version_status: 'admitted',
    motive_contract: {
      short_name: 'Qualification Drift Across Hops',
      motivation_claim: 'Continuous multi-hop score fusion degrades legal retention across rounds.',
      problem_pressure: 'Multi-hop clinical & QA tasks compose constraints sequentially.',
      current_solution_insufficiency: 'Soft re-scoring drops round-1 predicates by round-2.',
      unmet_or_failure_mechanism: 'Additive score drift compounds linearly with hop depth.',
      expected_contribution_path: 'Exogenous-budget discrete state machine for compositional hops.',
    },
    scope_contract: {
      included_scope: ['r in {1, 2, 3}'],
      excluded_scope: ['unbounded adaptive stopping'],
      non_goals: ['RL stopping policy'],
    },
    claim_boundary: {
      maximum_allowed_claim: 'Improves exact multi-hop qualification fidelity under fixed budgets r<=3.',
      minimum_defensible_contribution_claim: 'Eliminates round-to-round predicate violations on HotpotQA.',
      forbidden_overclaims: ['Never claim adaptive cost optimality in Paper 2.'],
      claim_types_allowed: ['empirical_finding', 'method_claim'],
    },
  } as unknown as CoreMotiveVersion;

  const claimCandidate: ClaimCandidate = {
    claim_candidate_id: 'claim_01',
    implementation_project_id: 'impl_p2',
    claim_type: 'empirical_finding',
    claim_statement: 'Discrete state pushdown yields +12.40 pp exact-match@10 gain at r=2.',
    claim_strength: 'moderate',
    claim_status: 'supported',
    boundary_gate_status: 'allow_moderate',
    result_interpretation_packet_refs: [{ ref_type: 'result_interpretation_packet', ref_id: 'rip_1' }],
    support_refs: [{ ref_type: 'scientific_observation', ref_id: 'obs_delta', version_id: h('obs_delta') }],
    challenge_refs: [],
    scope: {
      population_scope: 'Multi-hop QA dev splits',
      method_scope: 'Fixed exogenous budget r=2',
      dataset_scope: 'HotpotQA, MuSiQue',
      metric_scope: 'EM@10',
      negative_scope_notes: ['Single-hop latency increases by 1.15x.'],
      excluded_scope_notes: ['Open-web streaming corpora'],
    },
    boundary: {
      rationale: 'Verified across 2 closed validation runs.',
      forbidden_overclaims: ['Do not claim universal improvement on single-hop queries.'],
      hidden_counter_evidence_refs: [],
      required_followup_refs: [],
    },
    trace_manifest_ref: { ref_type: 'trace_manifest', ref_id: 'tm_1' },
    trace_manifest_id: 'tm_1',
    human_confirmation_required: false,
    forbidden_overclaim_count: 1,
    created_by: 'system',
    created_at: '2026-12-11T09:00:00.000Z',
  };

  const rejectedClaim: ClaimCandidate = {
    ...claimCandidate,
    claim_candidate_id: 'claim_rejected_02',
    claim_statement: 'Works with zero latency overhead on all queries.',
    claim_status: 'rejected',
    boundary_gate_status: 'blocked',
    boundary: {
      ...claimCandidate.boundary,
      rationale: 'Refuted by single-hop latency measurements.',
    },
  };

  const dossier = {
    dossier_id: 'dossier_p2',
    implementation_project_id: 'impl_p2',
    dossier_version: 1,
    dossier_status: 'ready_for_writing',
    dossier_trace_status: 'complete',
    source: {
      result_interpretation_packet_refs: [{ ref_type: 'result_interpretation_packet', ref_id: 'rip_1', version_id: h('rip_1') }],
      claim_candidate_refs: [{ ref_type: 'claim_candidate', ref_id: 'claim_01' }],
      claim_trace_packet_refs: [{ ref_type: 'claim_trace_packet', ref_id: 'ctp_1' }],
      run_evidence_refs: [{ ref_type: 'run_evidence', ref_id: 're_1' }],
      validation_cycle_refs: [{ ref_type: 'validation_cycle', ref_id: 'vc_1' }],
      trace_manifest_refs: [{ ref_type: 'trace_manifest', ref_id: 'tm_1' }],
    },
    experiment_section: {
      failed_run_refs: [{ ref_type: 'experiment_run', ref_id: 'run_oom_01' }],
      inconclusive_run_refs: [],
      negative_result_refs: [{ ref_type: 'negative_result', ref_id: 'neg_single_hop_01' }],
      excluded_stale_or_invalidated_evidence_refs: [],
      experiment_limitations: ['Evaluated strictly on fixed exogenous budgets r<=3.'],
    },
    claim_section: {
      admitted_claim_refs: [{ ref_type: 'claim_candidate', ref_id: 'claim_01' }],
      rejected_claim_refs: [{ ref_type: 'claim_candidate', ref_id: 'claim_rejected_02' }],
      forbidden_overclaims: ['Do not extrapolate to adaptive stopping without Phase 3 experiments.'],
      claim_ceiling: 'moderate',
    },
    readiness: {
      blocker_refs: [],
      warning_refs: [],
      readiness_notes: ['Ready for writing.'],
    },
    trace_manifest_ref: { ref_type: 'trace_manifest', ref_id: 'tm_1' },
    trace_manifest_id: 'tm_1',
    failed_run_count: 1,
    forbidden_overclaim_count: 1,
    dossier_hash: dossierHash,
    created_by: 'system',
    created_at: '2026-12-11T09:10:00.000Z',
  } as unknown as ImplementationDossier;

  const writingEntryPacket: PaperImplementationWritingEntryPacket = {
    writing_entry_packet_id: 'wep_p2',
    implementation_project_id: 'impl_p2',
    dossier_id: 'dossier_p2',
    dossier_version: 1,
    dossier_hash: dossierHash,
    dossier_status: 'ready_for_writing',
    readiness_gate_result_id: 'rg_1',
    trace_manifest_ref: { ref_type: 'trace_manifest', ref_id: 'tm_1' },
    trace_manifest_id: 'tm_1',
    projection_policy_version_id: 'policy_v1',
    packet_status: 'current',
    packet_payload: {},
    created_by: 'system',
    created_at: '2026-12-11T09:15:00.000Z',
  };

  const auditCheckpoint: AuditCheckpointRecord = {
    audit_checkpoint_id: 'cp1_p2',
    implementation_project_id: 'impl_p2',
    checkpoint_kind: 'data_vocab',
    validation_cycle_id: 'vc_1',
    preparation_id: 'prep_1',
    preparation_preview_hash: null,
    preparation_source_hash: null,
    resolved_materials_hash: null,
    writing_entry_packet_id: 'wep_p2',
    writing_delivery_hash: null,
    primary_subject_digest: h('subject_1'),
    business_idempotency_key: 'cp1:prep_1',
    auditor_actor_type: 'system',
    auditor_actor_id: 'auditor_1',
    auditor_profile: 'codex_cli',
    subject_artifacts: [
      {
        artifact_role: 'dataset_or_vocab_manifest',
        artifact_ref_or_path: 'hotpotqa_manifest.json',
        sha256_digest: h('manifest_1'),
      },
    ],
    checks: [
      {
        check_code: 'label_leakage_hygiene',
        status: 'passed',
        blocking: true,
        summary: 'Zero leakage between dev and test splits.',
      },
    ],
    machine_verdict: 'passed',
    summary: 'CP-1 split & vocabulary hygiene passed.',
    record_content_hash: h('cp1_p2'),
    confirmation_record_id: 'conf_1',
    signed_off_at: '2026-12-11T09:20:00.000Z',
    created_at: '2026-12-11T09:18:00.000Z',
    updated_at: '2026-12-11T09:20:00.000Z',
  };

  const ports: UpstreamKnowledgeRepositoryPorts = {
    paperWorkspace: {
      findWorkspaceById: async (id) => (id === workspace.id ? workspace : null),
    },
    literature: {
      listTopicScopesByTopicId: async () => [
        {
          id: 'scope_1',
          topicId: 'topic_p2',
          literatureId: 'lit_001',
          scopeStatus: 'in_scope',
          reason: null,
          activationStatus: 'active',
          activationReason: null,
          activationScore: 0.9,
          activatedAt: '2026-12-10T00:00:00.000Z',
          createdAt: '2026-12-10T00:00:00.000Z',
          updatedAt: '2026-12-10T00:00:00.000Z',
        },
      ],
      listPaperLiteratureLinksByPaperId: async () => [
        {
          id: 'link_1',
          paperId: 'pp_p2',
          topicId: 'topic_p2',
          literatureId: 'lit_001',
          citationStatus: 'cited',
          note: 'Core baseline',
          createdAt: '2026-12-10T00:00:00.000Z',
          updatedAt: '2026-12-10T00:00:00.000Z',
        },
      ],
      listLiteraturesByIds: async () => [literature],
      listFulltextDocumentsByLiteratureId: async () => [fulltextDoc],
      listFulltextSectionsByDocumentId: async () => [section],
      listFulltextParagraphsByDocumentId: async () => [paragraph],
    },
    topicEvidenceMap: {
      listEvidenceMapsByTitleCardId: async () => [
        { evidence_map_id: 'em_01' } as never,
      ],
      listConflictSetsByEvidenceMapId: async () => [conflictSet],
    },
    topicPackage: {
      listPackagesByTitleCardId: async () => [topicPackage],
    },
    topicRiskMemory: {
      listAcceptedRisksByTitleCardId: async () => [acceptedRisk],
      listDecisionMemoryEntriesByTitleCardId: async () => [decisionMemory],
    },
    motive: {
      listMotiveIdentities: async () => [
        { motive_id: 'motive_01', current_version_id: 'cmv_01' } as never,
      ],
      findCoreMotiveVersionById: async () => motiveVersion,
    },
    dossier: {
      listClaimCandidates: async () => [claimCandidate, rejectedClaim],
      listImplementationDossiers: async () => [dossier],
      listWritingEntryPackets: async () => [writingEntryPacket],
    },
    auditCheckpoint: {
      listAuditCheckpointRecords: async () => [auditCheckpoint],
    },
  };

  return { workspace, dossier, writingEntryPacket, ports };
}

test('UpstreamKnowledgeCompilerService compiles all 4 upstream pillars into schema-valid WritingProjectContext + CompiledWritingKnowledgeBundle + grounded BibTeX', async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'paper-writing-upstream-test-'));
  try {
    const fixture = makeFullLifecycleFixture();
    const compiler = new UpstreamKnowledgeCompilerService(fixture.ports);
    const result = await compiler.compileFromWorkspace('ws_p2', {
      project_id: 'paper2-upstream-compiled',
      venue_id: 'sigir',
      workspace_root: tmpDir,
      manuscript_entry_tex: 'main.tex',
      write_bibtex_rel_path: 'compiled-references.bib',
    });

    assert.equal(validateProjectContext(result.project_context), true, JSON.stringify(validateProjectContext.errors));
    assert.equal(validateKnowledgeBundle(result.knowledge_bundle), true, JSON.stringify(validateKnowledgeBundle.errors));

    const bundle = result.knowledge_bundle;
    assert.equal(bundle.source_mode, 'my_researcher_upstream');
    assert.equal(bundle.upstream_anchors.workspace_id, 'ws_p2');
    assert.equal(bundle.upstream_anchors.dossier_hash, fixture.dossier.dossier_hash);
    assert.equal(bundle.claim_ceiling, 'moderate');
    assert.equal(bundle.literature_catalog.length, 1);
    assert.equal(bundle.fulltext_excerpts.length, 1);
    assert.equal(bundle.motivation_and_problem.length, 2); // topic_package + core_motive_version
    assert.equal(bundle.prior_risks_and_conflicts.length, 4); // conflict + accepted_risk + decision_memory + topic key_risk
    assert.equal(bundle.admitted_claims.length, 1);
    assert.equal(bundle.rejected_claim_summaries.length, 1);
    assert.equal(bundle.negative_results_and_limitations.length, 3); // failed run + negative result + limitation
    assert.equal(bundle.audit_checkpoints.length, 1);
    assert.equal(bundle.audit_checkpoints[0]?.signed_off, true);
    assert.ok(
      bundle.global_forbidden_overclaims.some((item) => item.includes('adaptive stopping')),
      'Global forbidden overclaims must preserve dossier/motive overclaim boundaries',
    );
    assert.equal(result.project_context.claim_evidence_ledger.length, 1);

    assert.ok(result.bibtex_written_path);
    const bibText = await readFile(result.bibtex_written_path, 'utf8');
    assert.match(bibText, /@inproceedings\{researcher2025multihop|@inproceedings\{coauthor2025|@inproceedings\{researcher2025/);
    assert.match(bibText, /10\.1145\/9999999\.1111111/);
  } finally {
    await rm(tmpDir, { recursive: true, force: true });
  }
});

test('UpstreamKnowledgeCompilerService fails closed on blocked dossier, dossier_hash drift, and tampered ScientificWritingDelivery', async () => {
  const fixture = makeFullLifecycleFixture();
  const compiler = new UpstreamKnowledgeCompilerService();

  // 1. Blocked dossier fails closed
  await assert.rejects(
    () =>
      compiler.compileFromSnapshot(
        {
          dossiers: [{ ...fixture.dossier, dossier_status: 'blocked' }],
        },
        {
          project_id: 'blocked-test',
          workspace_root: '/tmp/blocked',
          manuscript_entry_tex: 'main.tex',
        },
      ),
    (err: unknown) =>
      err instanceof UpstreamKnowledgeCompilationError && err.code === 'UPSTREAM_DOSSIER_BLOCKED',
  );

  // 2. Dossier hash mismatch between ImplementationDossier and WritingEntryPacket fails closed
  await assert.rejects(
    () =>
      compiler.compileFromSnapshot(
        {
          dossiers: [fixture.dossier],
          writing_entry_packets: [
            { ...fixture.writingEntryPacket, dossier_hash: h('tampered-dossier-hash') },
          ],
        },
        {
          project_id: 'drift-test',
          workspace_root: '/tmp/drift',
          manuscript_entry_tex: 'main.tex',
        },
      ),
    (err: unknown) =>
      err instanceof UpstreamKnowledgeCompilationError && err.code === 'UPSTREAM_DOSSIER_HASH_DRIFT',
  );

  // 3. Tampered ScientificWritingDelivery fails closed via readScientificWritingDelivery integrity check
  const fakeBadDeliveryContent = {
    schema_version: SCIENTIFIC_WRITING_DELIVERY_VERSION,
    writing_entry_packet_id: 'wep_p2',
    dossier: fixture.dossier,
  };
  const fakeBadDelivery = {
    ...fakeBadDeliveryContent,
    content_hash: serverHashExperimentV2SemanticContent({
      record_kind: 'PaperImplementationScientificWritingDelivery',
      schema_version: SCIENTIFIC_WRITING_DELIVERY_VERSION,
      hash_profile: 'pi-scientific-writing-json@v1',
      content: fakeBadDeliveryContent,
    }),
  } as unknown as ScientificWritingDelivery;

  await assert.rejects(
    () =>
      compiler.compileFromSnapshot(
        {
          dossiers: [fixture.dossier],
          writing_entry_packets: [
            {
              ...fixture.writingEntryPacket,
              packet_payload: { scientific_delivery: fakeBadDelivery },
            },
          ],
        },
        {
          project_id: 'delivery-drift-test',
          workspace_root: '/tmp/delivery-drift',
          manuscript_entry_tex: 'main.tex',
        },
      ),
    (err: unknown) =>
      err instanceof UpstreamKnowledgeCompilationError &&
      err.code === 'UPSTREAM_SCIENTIFIC_DELIVERY_DRIFT',
  );
});
