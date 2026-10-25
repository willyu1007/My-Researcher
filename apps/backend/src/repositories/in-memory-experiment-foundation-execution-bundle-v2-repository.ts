import { isDeepStrictEqual } from 'node:util';
import {
  ExperimentFoundationExecutionBundleV2ConstraintError,
  type ExperimentFoundationExecutionBundleDraftBundleV2,
  type ExperimentFoundationExecutionBundleFrozenBundleV2,
  type ExperimentFoundationExecutionBundleV2Repository,
} from './experiment-foundation-execution-bundle-v2.repository.js';

export class InMemoryExperimentFoundationExecutionBundleV2Repository implements ExperimentFoundationExecutionBundleV2Repository {
  private readonly drafts = new Map<string, ExperimentFoundationExecutionBundleDraftBundleV2>();
  private readonly frozen = new Map<string, ExperimentFoundationExecutionBundleFrozenBundleV2>();

  async findDraftByBundleKey(key: string) { return structuredClone(this.drafts.get(key) ?? null); }

  async putDraft(input: Parameters<ExperimentFoundationExecutionBundleV2Repository['putDraft']>[0]) {
    const existing = this.drafts.get(input.identity.bundle_key);
    if (existing) {
      if (existing.identity.execution_bundle_id !== input.identity.execution_bundle_id
        || existing.identity.display_name !== input.identity.display_name) throw conflict();
      if (input.expected_draft_version === null) {
        if (!isDeepStrictEqual(existing.draft.draft_content, input.draft.draft_content)) throw conflict();
        return structuredClone({ ...existing, replayed: true });
      }
      if (existing.draft.draft_version !== input.expected_draft_version
        || input.draft.draft_version !== input.expected_draft_version + 1) throw conflict();
    } else if (input.expected_draft_version !== null || input.draft.draft_version !== 1) throw conflict();
    const stored = { identity: { ...input.identity, state_version: existing ? existing.identity.state_version + 1 : 0 },
      draft: input.draft, replayed: false };
    this.drafts.set(input.identity.bundle_key, structuredClone(stored));
    return structuredClone(stored);
  }

  async freezeActiveRevision(input: Parameters<ExperimentFoundationExecutionBundleV2Repository['freezeActiveRevision']>[0]) {
    const entry = [...this.drafts.entries()].find(([, value]) => value.identity.execution_bundle_id === input.execution_bundle_id);
    if (!entry) throw conflict();
    const [key, draft] = entry;
    const existing = [...this.frozen.values()].find((bundle) => bundle.revision.execution_bundle_id === input.execution_bundle_id
      && bundle.revision.content_hash === input.revision.content_hash);
    if (existing) {
      if (existing.revision.content_hash !== input.revision.content_hash) throw conflict();
      return { ...this.readFrozen(existing), replayed: true };
    }
    if (draft.identity.state_version !== input.expected_identity_state_version
      || draft.draft.draft_version !== input.expected_draft_version
      || input.revision.execution_bundle_id !== draft.identity.execution_bundle_id
      || !isDeepStrictEqual(draft.draft.draft_content, input.revision.revision_content)) throw conflict();
    const identity = { ...draft.identity, state_version: draft.identity.state_version + 1, updated_at: input.readiness.evaluated_at };
    const revision_sequence = [...this.frozen.values()].filter((bundle) => bundle.revision.execution_bundle_id === input.execution_bundle_id).length + 1;
    const stored = { identity, draft: draft.draft, revision: { ...input.revision, revision_sequence },
      lifecycle_event: input.lifecycle_event, lifecycle_projection: input.lifecycle_projection,
      readiness: input.readiness, replayed: false };
    this.drafts.set(key, structuredClone({ ...draft, identity }));
    this.frozen.set(input.revision.execution_bundle_revision_id, structuredClone(stored));
    return structuredClone(stored);
  }

  async findActiveReadyExact(id: string, hash: string) {
    const bundle = this.frozen.get(id);
    return bundle?.revision.content_hash === hash ? this.readFrozen(bundle) : null;
  }
  private readFrozen(bundle: ExperimentFoundationExecutionBundleFrozenBundleV2) {
    const current = this.drafts.get(bundle.identity.bundle_key)!;
    return structuredClone({ ...bundle, identity: current.identity, draft: current.draft });
  }
}

function conflict() {
  return new ExperimentFoundationExecutionBundleV2ConstraintError('EXECUTION_BUNDLE_CONFLICT', 'ExecutionBundle identity, content or expected version changed.');
}
