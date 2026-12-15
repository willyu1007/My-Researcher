import {
  hashExperimentPreparation,
  type ExperimentPreparationAssetConflictDetails,
  type ExperimentPreparationIntent,
  type PreparationDesign,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-experiment-preparation-contracts';
import type { ExperimentFoundationV2ExactAssetRevisionRef } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-v2-contracts';
import type {
  ExperimentFoundationV2AssetIdentityRecord,
  ExperimentFoundationV2Repository,
} from '../repositories/experiment-foundation-v2.repository.js';
import {
  assetDraftContent, draftContentFamilyKey, exactRefFromRevision, hashAssetContent,
  type ExperimentFoundationV2Service, type ExperimentFoundationV2CreateAssetDraftInput,
} from './experiment-foundation-v2-service.js';
import type { ExperimentFoundationExecutionBundleV2Service } from './experiment-foundation-execution-bundle-v2-service.js';
import { AppError } from '../errors/app-error.js';
import { preparationAssetFilesFor, preparationAssets, preparationBundle,
  preparationTemplateBindings, preparationAdmission, preparationSemanticPlan } from './experiment-preparation-template.js';

/** Rebuild progress from native EF identities, freeze receipts and lifecycle CAS. */
export class ExperimentPreparationMaterializer {
  constructor(private readonly options: { assets: ExperimentFoundationV2Service;
    assetRepository: ExperimentFoundationV2Repository; bundles: ExperimentFoundationExecutionBundleV2Service }) {}

  async materialize(intent: ExperimentPreparationIntent, design: PreparationDesign, businessKey: string, acceptedPlanHash: string,
    fence: () => Promise<void>) {
    if (preparationSemanticPlan(intent, design).hash !== acceptedPlanHash) throw blocked('PREPARATION_PLAN_DRIFT');
    const bindings = preparationTemplateBindings(intent);
    let protocol: ExperimentFoundationV2ExactAssetRevisionRef | undefined;
    const refs: ExperimentFoundationV2ExactAssetRevisionRef[] = [];
    const nodes: Array<{ asset_type: string; content: unknown }> = [];
    const symbols = new Map<string, unknown>();
    for (const [file, keys] of preparationAssetFilesFor(intent.template_id)) {
      for (const [index, input] of preparationAssets(file, bindings, intent).entries()) {
        await fence();
        const ref = await this.ensureAsset(input, businessKey);
        const qualified = await this.options.assets.createReadinessAttestation({ target: ref });
        if (qualified.attestation.status !== 'passed') throw blocked('READINESS_DEPENDENCY_DRIFT');
        const key = keys[index]!;
        symbols.set(ref.revision_id, { asset_type: ref.asset_type, logical_id: key, revision_id: `planned:${key}`,
          revision_sequence: 1, content_hash: hashExperimentPreparation(key) });
        nodes.push({ asset_type: input.asset_type, content: input.draft_content });
        bindings[key] = ref;
        refs.push(ref);
        if (ref.asset_type === 'EvaluationProtocol') protocol = ref;
      }
    }
    if (!protocol) throw new Error('Preparation template omitted its protocol');
    await fence();
    const readiness = await this.options.assets.createReadinessAttestation({ target: protocol });
    if (readiness.attestation.status !== 'passed') throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Protocol readiness blocked.', { reason_code: 'READINESS_DEPENDENCY_DRIFT', blockers: readiness.attestation.blockers });
    const content = preparationBundle(bindings, intent);
    const bundleKey = `prep-${hashExperimentPreparation(content).slice(7, 47)}`;
    const displayName = intent.template_id === 'hf-ag-news-lora@v1'
      ? 'HF AG News preparation'
      : intent.template_id === 'paper1-clef-tar-order-preservation@v1'
        || intent.template_id === 'paper1-clef-tar-order-preservation@v2'
        ? 'Paper 1 CLEF TAR local preparation'
        : intent.template_id === 'wing2-pmc-gate1ab@v1'
          ? 'Wing 2 PMC Gate 1A/1B local preparation'
          : intent.template_id === 'paper2-musique-cycle1-audit@v2'
            ? 'Paper 2 MuSiQue development scoring replay'
            : 'HF workflow diagnostic';
    await this.options.bundles.putDraft({ bundle_key: bundleKey, display_name: displayName,
      draft_content: content, expected_draft_version: null });
    const bundle = await this.options.bundles.freezeActiveRevision({ bundle_key: bundleKey, expected_draft_version: 1 });
    const bundleRef = { execution_bundle_id: bundle.identity.execution_bundle_id,
      execution_bundle_revision_id: bundle.revision.execution_bundle_revision_id,
      revision_sequence: bundle.revision.revision_sequence, content_hash: bundle.revision.content_hash };
    // Every frozen node was checked against the rendered input; references now contain actual server IDs.
    const request = preparationAdmission({ ...bindings,
      READINESS_ATTESTATION_ID: readiness.attestation.readiness_attestation_id,
      READINESS_ATTESTATION_HASH: readiness.attestation.attestation_hash,
      ASSET_DEPENDENCIES: [...readiness.dependencies.map((row) => row.dependency), protocol],
      EXECUTION_BUNDLE_REF: bundleRef,
    }, intent, design, businessKey);
    const project = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(project);
      if (value !== null && typeof value === 'object') {
        const record = value as Record<string, unknown>;
        if (typeof record.revision_id === 'string' && symbols.has(record.revision_id)) return symbols.get(record.revision_id);
        if (record.execution_bundle_revision_id === bundleRef.execution_bundle_revision_id) return {
          execution_bundle_id: 'planned:bundle', execution_bundle_revision_id: 'planned:bundle-revision',
          revision_sequence: 1, content_hash: hashExperimentPreparation('bundle') };
        return Object.fromEntries(Object.entries(record).map(([key, item]) => [key,
          key === 'asset_dependencies' && Array.isArray(item) ? item.map(project).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))) : key === 'readiness_attestation_id' ? 'planned:readiness' : key === 'readiness_attestation_hash'
            ? hashExperimentPreparation('readiness') : key === 'business_idempotency_key' ? 'planned:admission' : project(item)]));
      }
      return value;
    };
    const actualPlanHash = hashExperimentPreparation(project({ assets: nodes, execution_bundle: content, admission: request }));
    if (actualPlanHash !== acceptedPlanHash) throw blocked('PREPARATION_PLAN_DRIFT');
    return { request, resolved_materials_hash: hashExperimentPreparation({ refs, bundle: bundleRef }) };
  }

  private async ensureAsset(input: ExperimentFoundationV2CreateAssetDraftInput, businessKey: string) {
    const expectedHash = hashAssetContent(input.asset_type, input.draft_content);
    const familyKey = draftContentFamilyKey(input);
    let identity = await this.options.assetRepository.runInTransaction((tx) => tx.findAssetIdentity(input.asset_type, input.logical_id));
    if (!identity) {
      try { identity = await this.options.assets.createAssetDraft(input); }
      catch (error) {
        if (!(error instanceof AppError) || error.details?.reason_code !== 'ASSET_IDENTITY_CONFLICT') throw error;
        const resolution = await this.options.assetRepository.runInTransaction(async (tx) => ({
          sameLogicalId: await tx.findAssetIdentity(input.asset_type, input.logical_id),
          sameFamilyKey: await tx.findAssetIdentityByFamilyKey(input.asset_type, familyKey),
        }));
        if (resolution.sameLogicalId) {
          identity = resolution.sameLogicalId;
        } else if (resolution.sameFamilyKey) {
          throw familyKeyConflict(input, familyKey, resolution.sameFamilyKey);
        }
      }
    }
    if (!identity) throw blocked('PREPARATION_ASSET_MISSING');
    const existingRevision = await this.options.assetRepository.runInTransaction((tx) =>
      tx.findAssetRevisionByContentHash(input.asset_type, input.logical_id, expectedHash));
    let ref: ExperimentFoundationV2ExactAssetRevisionRef;
    if (existingRevision) ref = exactRefFromRevision(existingRevision);
    else {
      const draft = assetDraftContent(identity);
      if (!draft || hashAssetContent(input.asset_type, draft) !== expectedHash) throw blocked('PREPARATION_ASSET_CONFLICT');
      const frozen = await this.options.assets.freezeAssetDraft({ asset_type: input.asset_type, logical_id: input.logical_id,
        expected_state_version: identity.asset.draft_state_version,
        business_idempotency_key: `${businessKey}:${input.asset_type}:${input.logical_id}` });
      ref = frozen.exact_ref;
    }
    if (ref.content_hash !== expectedHash) throw blocked('PREPARATION_ASSET_CONFLICT');
    let projection = await this.options.assetRepository.runInTransaction((tx) => tx.findLifecycleProjection(ref));
    if (projection && ['revoked', 'deprecated'].includes(projection.lifecycle_status)) throw blocked('ASSET_REVISION_REVOKED');
    if (!projection) projection = (await this.options.assets.appendLifecycleEvent({ asset: ref,
      expected_projection_state_version: null, event_type: 'registered', reason_code: 'PI_PREPARATION' })).projection;
    if (projection.lifecycle_status === 'draft') projection = (await this.options.assets.appendLifecycleEvent({ asset: ref,
      expected_projection_state_version: projection.projection_state_version, event_type: 'activated', reason_code: 'PI_PREPARATION' })).projection;
    if (ref.asset_type === 'Dataset' && !projection.location_available) await this.options.assets.appendLifecycleEvent({ asset: ref,
      expected_projection_state_version: projection.projection_state_version, event_type: 'location_available', reason_code: 'PI_PREPARATION' });
    return ref;
  }
}
function blocked(reason: string) {
  return new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Experiment preparation cannot continue.', { reason_code: reason });
}
function familyKeyConflict(
  input: ExperimentFoundationV2CreateAssetDraftInput,
  familyKey: string,
  existing: ExperimentFoundationV2AssetIdentityRecord,
) {
  const details: ExperimentPreparationAssetConflictDetails = {
    asset_type: input.asset_type,
    family_key: familyKey,
    requested_logical_id: input.logical_id,
    existing_logical_id: existing.asset.logical_id,
    existing_current_revision_id: existing.asset.current_revision_id,
    existing_draft_state_version: existing.asset.draft_state_version,
  };
  return new AppError(
    409,
    'GATE_CONSTRAINT_FAILED',
    `Asset family key "${familyKey}" for ${input.asset_type} is already owned by logical_id "${existing.asset.logical_id}".`,
    { reason_code: 'PREPARATION_ASSET_FAMILY_KEY_CONFLICT', details },
  );
}
