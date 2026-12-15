import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { ExperimentFoundationV2ChecksumManifestSnapshotV1 } from '@paper-engineering-assistant/shared/research-lifecycle/experiment-foundation-v2-contracts';
import {
  hashExperimentPreparation, type Paper2ReplayIntent, type PreparationDesign,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-experiment-preparation-contracts';
import { AppError } from '../errors/app-error.js';
import { localChecksumManifestFromEntriesV1 } from './experiment-foundation-local-process-payload-v1-service.js';

const root = 'workloads/paper2-musique-cycle1-audit';
export const paper2ReplayDirectory = fileURLToPath(new URL(`../../../../${root}/authority-v2/`, import.meta.url));
export const paper2ReplayFiles = ['pins.json', '../replay-v2/entrypoint.py', '../replay-v2/run.sh', '../replay-v2/requirements.lock'];

type Entries = ExperimentFoundationV2ChecksumManifestSnapshotV1['entries'];
function pins(): { code: Entries; corpus: Entries; protocol: Entries; python_version: string; parent_preview_hash: string } {
  return JSON.parse(readFileSync(paper2ReplayDirectory + 'pins.json', 'utf8'));
}

/** No request-supplied paths are read. The local operator independently verifies the staged files. */
export function paper2ReplayMaterials(): Paper2ReplayIntent['materials'] {
  const spec = pins();
  const code = [...spec.code];
  for (const file of ['pins.json', '../replay-v2/entrypoint.py', '../replay-v2/run.sh']) {
    const bytes = readFileSync(paper2ReplayDirectory + file);
    code.push({ path: file.split('/').at(-1)!, byte_size: bytes.length,
      checksum: createHash('sha256').update(bytes).digest('hex') });
  }
  code.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  const base = root + '/data/replay-v2/';
  return {
    code_relative_path: base + 'code',
    code_digest: 'sha256:' + localChecksumManifestFromEntriesV1(code).aggregate_checksum,
    corpus_relative_path: base + 'corpus',
    corpus_checksum_manifest: localChecksumManifestFromEntriesV1(spec.corpus),
    vocab_relative_path: base + 'protocol',
    vocab_checksum_manifest: localChecksumManifestFromEntriesV1(spec.protocol),
    python_version: spec.python_version,
    data_policy: JSON.parse(readFileSync(paper2ReplayDirectory + 'data-policies.json', 'utf8'))[0].draft_content,
  };
}

export function assertPaper2ReplayPins(intent: Paper2ReplayIntent) {
  if (intent.source.preview_hash !== pins().parent_preview_hash
    || hashExperimentPreparation(intent.materials) !== hashExperimentPreparation(paper2ReplayMaterials())) {
    throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Replay requires the pinned development materials and source.',
      { reason_code: 'PREPARATION_REPLAY_PIN_CONFLICT' });
  }
}

export function paper2ReplayDesign(previous: PreparationDesign): PreparationDesign {
  const order = JSON.parse(readFileSync(paper2ReplayDirectory + 'work-order.json', 'utf8'));
  return { ...previous, objective: order.admission.work_order_revision.objective };
}

interface ReplayParent {
  preparation_id: string;
  branch_key: string;
  completed_revision_id: string | null;
  completed_branch_id: string | null;
  preview: {
    preview_hash: string;
    design: PreparationDesign;
    intent: { template_id: string; assertion_refs: Paper2ReplayIntent['assertion_refs'] };
  };
}

/** The repository has already scoped the receipt and checked its canonical hashes. */
export function replaySourceDesign(
  intent: Paper2ReplayIntent,
  parent: ReplayParent,
  branch: { currentRevisionId: string | null; headRevisionId: string | null; retiredAt: Date | null } | null,
  completedReplayRevision?: string | null,
): PreparationDesign {
  assertPaper2ReplayPins(intent);
  if (!branch || branch.retiredAt || !parent.completed_branch_id || !parent.completed_revision_id
    || parent.preparation_id !== intent.source.preparation_id || parent.branch_key !== intent.branch_key
    || parent.preview.intent.template_id !== 'paper2-musique-cycle1-audit@v1'
    || parent.preview.preview_hash !== intent.source.preview_hash
    || hashExperimentPreparation(parent.preview.intent.assertion_refs) !== hashExperimentPreparation(intent.assertion_refs)
    || branch.currentRevisionId !== (completedReplayRevision ?? parent.completed_revision_id)
    || (!completedReplayRevision && branch.headRevisionId !== parent.completed_revision_id)) {
    throw new AppError(409, 'GATE_CONSTRAINT_FAILED', 'Replay source no longer matches the active branch.',
      { reason_code: 'PREPARATION_REPLAY_SOURCE_CONFLICT' });
  }
  return paper2ReplayDesign(parent.preview.design);
}
