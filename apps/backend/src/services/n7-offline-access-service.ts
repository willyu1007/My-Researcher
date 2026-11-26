import type { HumanConfirmationRecord } from '@paper-engineering-assistant/shared/research-lifecycle/paper-implementation-human-confirmation-contracts';
import { createHash } from 'node:crypto';
import { lstat, mkdir, open, readFile, realpath, rmdir, stat } from 'node:fs/promises';
import os from 'node:os';
import { basename, dirname, join, isAbsolute } from 'node:path';
import type { TopicSelectionFunctionalRef } from '@paper-engineering-assistant/shared/research-lifecycle/topic-selection-control-plane-contracts';
import { Ajv } from 'ajv';
import { AppError } from '../errors/app-error.js';
import {
  normalizeCanonicalPath,
  pathsOverlap,
  registerN7ProtectedIdentity,
} from '@paper-engineering-assistant/shared/research-lifecycle/n7-protected-access-guard';
import { stableStringify } from './literature-content-processing-utils.js';
import { assertN7ConfirmationScoreLedger, readN7ConfirmationScoringPlan } from './n7-score-ledger.js';
import { n7ManagedReceiptSnapshotSchema, type N7ReceiptSource, type N7ManagedObligationReceipt,
  type N7ManagedReceiptSnapshot } from '@paper-engineering-assistant/shared/research-lifecycle/n7-action-receipt-contracts';
import { N7_DEFERRED_ACTION_POLICIES, type N7DeferredMapping, type N7DeferredMappingReview,
  type N7DeferredCatalogue, type N7NativeDeferredSource } from '@paper-engineering-assistant/shared/research-lifecycle/n7-deferred-obligation-contracts';
import { createN7DeferredCatalogue, reviewN7DeferredMapping } from './n7-deferred-obligation-service.js';

export const N7_REQUIRED_EVIDENCE = {
  offline_measurement: N7_DEFERRED_ACTION_POLICIES.offline_measurement.categories,
  hosted_model_start: N7_DEFERRED_ACTION_POLICIES.queue_execution.categories,
  confirmation_data: N7_DEFERRED_ACTION_POLICIES.confirmation_data.categories,
  confirmation_result: N7_DEFERRED_ACTION_POLICIES.confirmation_result.categories,
  claim_expansion: N7_DEFERRED_ACTION_POLICIES.claim_expansion.categories,
} as const;

type Action = keyof typeof N7_REQUIRED_EVIDENCE;
type Obligation = (typeof N7_REQUIRED_EVIDENCE)[Action][number];
type FilePin = { path: string; sha256: string };
export interface N7OfflineProtocol {
  protocol_id: string;
  preparation_id: string;
  source_hash: string;
  partition_id: string;
  targets: Partial<Record<Exclude<Action, 'confirmation_result'>, FilePin[]>>
    & { confirmation_result?: { path: string }[] };
  evidence: Partial<Record<Obligation, FilePin>>;
  deferred_mapping?: N7DeferredMapping;
}
export type N7ConfirmationSource = N7ReceiptSource;

const CONFIRMATION_OBLIGATIONS = ['D5', 'D6'] as const;
const ADOPTION_OBLIGATIONS = ['D3', ...CONFIRMATION_OBLIGATIONS] as const;
const REVIEW_OBLIGATIONS = {
  confirmation_data: CONFIRMATION_OBLIGATIONS,
  confirmation_result: CONFIRMATION_OBLIGATIONS,
  confirmation_result_adoption: ADOPTION_OBLIGATIONS,
  offline_measurement: N7_REQUIRED_EVIDENCE.offline_measurement,
} as const;
type ReviewAction = keyof typeof REVIEW_OBLIGATIONS;
type ReviewMode = 'preview' | 'release';
type Review = {
  action: ReviewAction;
  mode: ReviewMode;
  source: N7ConfirmationSource | null;
  resultHash?: string;
  recorded?: N7ManagedReceiptSnapshot;
  catalogue?: N7DeferredCatalogue;
  mapping?: N7DeferredMappingReview;
  status: Map<Obligation, { status: 'accepted' | 'pending' | 'blocked'; reason_code: string }>;
};

function reviewCategories(review: Review): N7ManagedObligationReceipt['category'][] {
  return [...new Set<Obligation>([...REVIEW_OBLIGATIONS[review.action],
    ...(review.mapping?.due_obligations.map(({ category }) => category) ?? [])])]
    .filter((category): category is N7ManagedObligationReceipt['category'] => category !== 'D1' && category !== 'D7');
}

type Access = { partition: string; action: Action; target: string; protocol: string; at: string;
  content_pin?: string; released?: true; receipt_snapshot_hash?: string; receipt_snapshot?: N7ManagedReceiptSnapshot };
type Authority = {
  resolve: (preparationId: string, protocolId: string, protocolHash: string) =>
    Promise<{ sourceHash: string; frozenAt: string | null; n7Source?: N7NativeDeferredSource }>;
  verifyResultAdoption?: (input: { preparation_id: string; protocol_id: string; result_sha256: string }) =>
    Promise<string | null>;
  now?: () => string;
};

/** Verify an immutable managed approval for this exact protocol/result, including legacy recovery. */
export function exactN7ManagedHumanApproval(confirmation: HumanConfirmationRecord | null,
  projectId: string, type: 'n7_access_protocol' | 'n7_confirmation_result', id: string, hash: string): string | null {
  if (!confirmation || confirmation.implementation_project_id !== projectId || confirmation.status !== 'active'
    || confirmation.confirmed_by_actor_type !== 'human' || confirmation.confirmation_scope !== 'work_order_admission') return null;
  const matches = (ref: TopicSelectionFunctionalRef) => ref.ref_type === type && ref.ref_id === id;
  return confirmation.target_refs.some(matches) && confirmation.reviewed_sources.some(entry =>
    entry.source_hash === hash && matches(entry.source_ref)) ? confirmation.created_at : null;
}

export function digestN7Bytes(bytes: Uint8Array | string): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function requirePin(pin: FilePin | undefined): asserts pin is FilePin {
  if (!pin || typeof pin.path !== 'string' || !pin.path || !/^[a-f0-9]{64}$/u.test(pin.sha256)) {
    throw new Error('N7_EVIDENCE_MISSING');
  }
}

function time(iso: string) {
  const value = Date.parse(iso);
  if (!Number.isFinite(value)) throw new Error('N7_ACCESS_ORDER_UNVERIFIED');
  return value;
}

async function exactBytes(pin: FilePin, protectedFileIds?: ReadonlySet<string>) {
  const file = await open(pin.path, 'r');
  try {
    if (protectedFileIds) {
      const info = await file.stat({ bigint: true });
      if (protectedFileIds.has(`${info.dev}:${info.ino}`)) throw new Error('N7_EVIDENCE_ALIASES_PROTECTED_INPUT');
    }
    const content = await file.readFile();
    if (digestN7Bytes(content) !== pin.sha256) throw new Error('N7_ARTIFACT_DRIFT');
    return content;
  } finally { await file.close(); }
}

function reasonCode(error: unknown): string {
  if (error instanceof AppError) {
    if (error.details?.reason_code === 'PREPARATION_SOURCE_DRIFT') return 'N7_SOURCE_DRIFT';
    if (error.details?.reason_code === 'PREPARATION_N7_SOURCE_INVALID') return 'N7_CONFIRMED_SOURCE_MISSING';
    if (typeof error.details?.reason_code === 'string' && /^N7_[A-Z_]+$/u.test(error.details.reason_code)) return error.details.reason_code;
  }
  if (error instanceof Error && /^N7_[A-Z0-9_]+$/u.test(error.message)) return error.message;
  return 'N7_ACCESS_UNVERIFIED';
}

/** All protected reads go through this owner. The journal must cover the partition from creation. */
export class N7OfflineAccessService {
  constructor(
    private readonly journal: string,
    private readonly authority: Authority,
    private readonly options?: { runtimeDir?: string },
  ) {}

  /**
   * R26-P2-5: Keep temporary test journals isolated from the developer's configured live
   * PAPER_ENGINEER_LOCAL_DATA_ROOT reservation lock unless explicitly opted in or matching the
   * configured N7_MANAGED_ACCESS_JOURNAL.
   */
  private resolveRegistrationRuntimeDir(): string | undefined {
    if (this.options?.runtimeDir) {
      return this.options.runtimeDir;
    }
    if (process.env.BACKEND_TEST_PRESERVE_REAL_ENV === '1') {
      return undefined;
    }
    const canonicalJournal = normalizeCanonicalPath(this.journal);
    const configuredJournal = process.env.N7_MANAGED_ACCESS_JOURNAL?.trim()
      ? normalizeCanonicalPath(process.env.N7_MANAGED_ACCESS_JOURNAL.trim())
      : null;
    if (configuredJournal && configuredJournal === canonicalJournal) {
      return undefined;
    }
    const canonicalTmp = normalizeCanonicalPath(os.tmpdir());
    if (process.env.NODE_ENV === 'test' || pathsOverlap(canonicalJournal, canonicalTmp)) {
      return join(dirname(canonicalJournal), '.n7-runtime');
    }
    return undefined;
  }

  /**
   * Reserves every configured N7 protocol target path and inode identity in the journal's
   * sibling identity registry before any access occurs. Fails closed if registration fails.
   */
  async registerProtocolTargets(protocol: N7OfflineProtocol): Promise<void> {
    const targetPaths = new Set<string>();
    const actionBuckets = protocol.targets ?? {};
    for (const entries of Object.values(actionBuckets)) {
      if (!Array.isArray(entries)) continue;
      for (const entry of entries) {
        if (entry && typeof entry.path === 'string' && entry.path.trim().length > 0) {
          targetPaths.add(entry.path.trim());
        }
      }
    }
    const runtimeDir = this.resolveRegistrationRuntimeDir();
    for (const targetPath of targetPaths) {
      await registerN7ProtectedIdentity(targetPath, {
        journalPath: this.journal,
        ...(runtimeDir ? { runtimeDir } : {}),
      });
    }
  }

  async offlineMeasurement(protocol: N7OfflineProtocol, mode: ReviewMode) {
    const result = await this.reviewAction(protocol, 'offline_measurement', mode);
    return { released: result.bytes !== null, bytes: result.bytes, receipts: result.receipts,
      recorded_obligation_receipt: result.recorded, deferred_mapping_review: result.mapping };
  }

  async confirmationData(protocol: N7OfflineProtocol, mode: ReviewMode) {
    const result = await this.reviewAction(protocol, 'confirmation_data', mode);
    return { released: result.bytes !== null, bytes: result.bytes, receipts: result.receipts,
      recorded_obligation_receipt: result.recorded, deferred_mapping_review: result.mapping };
  }

  async confirmationResult(protocol: N7OfflineProtocol) {
    const result = await this.reviewAction(protocol, 'confirmation_result', 'release');
    return { released: result.bytes !== null, bytes: result.bytes, receipts: result.receipts,
      recorded_obligation_receipt: result.recorded, deferred_mapping_review: result.mapping };
  }

  async adoptConfirmationResult(protocol: N7OfflineProtocol) {
    const result = await this.reviewAction(protocol, 'confirmation_result_adoption', 'release');
    return { adopted: result.bytes !== null, result_sha256: result.resultHash, receipts: result.receipts,
      recorded_obligation_receipt: result.recorded, deferred_mapping_review: result.mapping };
  }

  private async reviewAction(protocol: N7OfflineProtocol, action: ReviewAction, mode: ReviewMode) {
    const review: Review = { action, mode, source: null, status: new Map() };
    let bytes: Buffer[] | null = null;
    let failure: string | null = null;
    try {
      bytes = await this.readScoped(protocol, action === 'confirmation_result_adoption' ? 'confirmation_result' : action, review);
    } catch (error) {
      failure = reasonCode(error);
      review.status.clear();
    }
    const receipts = review.recorded?.receipts ?? managedReceipts(protocol, review,
      (this.authority.now ?? (() => new Date().toISOString()))(), failure);
    return { bytes, receipts, resultHash: bytes ? review.resultHash ?? null : null,
      recorded: review.recorded ?? null, mapping: review.mapping ?? null };
  }

  async read(protocol: N7OfflineProtocol, action: Action): Promise<Buffer[]> {
    if (action === 'confirmation_data' || action === 'confirmation_result' || action === 'offline_measurement') {
      const result = await this.reviewAction(protocol, action, 'release');
      if (!result.bytes) throw new Error(result.receipts.find(({ status }) => status === 'blocked')?.reason_code);
      return result.bytes;
    }
    return (await this.readScoped(protocol, action))!;
  }

  private async readScoped(protocol: N7OfflineProtocol, action: Action, review?: Review): Promise<Buffer[] | null> {
    if (action !== 'offline_measurement' && action !== 'confirmation_data' && action !== 'confirmation_result') {
      throw new Error('N7_ACCESS_ACTION_UNSUPPORTED');
    }
    const targets = protocol.targets?.[action];
    if (!Array.isArray(targets) || !targets.length || !protocol.partition_id?.trim()
      || !protocol.protocol_id?.trim() || !protocol.preparation_id?.trim() || !protocol.source_hash?.trim()) {
      throw new Error('N7_ACCESS_SCOPE_MISSING');
    }
    for (const pin of targets) {
      if (!pin || typeof pin.path !== 'string' || !pin.path) throw new Error('N7_ACCESS_SCOPE_MISSING');
      if (action !== 'confirmation_result') requirePin(pin as FilePin);
    }
    const hash = digestN7Bytes(stableStringify(protocol));
    const lock = join(dirname(this.journal), `.${basename(this.journal)}.lock`);
    await mkdir(lock, { mode: 0o700 });
    try {
      // Provisioning the ledger is explicit. An absent or malformed history cannot mean no access.
      const history = await readManagedHistory(this.journal);
      const confirmed = await this.authority.resolve(protocol.preparation_id, protocol.protocol_id, hash);
      if (confirmed.sourceHash !== protocol.source_hash) throw new Error('N7_SOURCE_DRIFT');
      if (review) {
        if (!confirmed.n7Source) throw new Error('N7_CONFIRMED_SOURCE_MISSING');
        review.source = {
          contract: confirmed.n7Source.contract, confirmed_snapshot_hash: confirmed.n7Source.confirmed_snapshot_hash,
        };
        review.catalogue = createN7DeferredCatalogue(confirmed.n7Source);
        review.mapping = reviewN7DeferredMapping(review.catalogue, protocol.deferred_mapping, review.action,
          { ref_type: 'n7_access_partition', ref_id: protocol.partition_id }, review.mode);
        if (review.mapping.status === 'blocked') throw new Error(review.mapping.reason_code);
      }
      if (confirmed.frozenAt === null) {
        if (review?.mode === 'preview') {
          if (action !== 'offline_measurement' && history.some((event) => event.partition === protocol.partition_id || targets.some((target) =>
            target.path === event.target || ('sha256' in target && target.sha256 === event.content_pin)))) {
            throw new Error('N7_ACCESS_BEFORE_FREEZE_OR_PROTOCOL_CHANGED');
          }
          for (const obligation of reviewCategories(review)) {
            review.status.set(obligation, { status: 'pending', reason_code: review.mapping?.status === 'pending'
              ? review.mapping.reason_code : 'N7_PROTOCOL_NOT_FROZEN' });
          }
          return null;
        }
        throw new Error('N7_PROTOCOL_NOT_FROZEN');
      }
      const now = (this.authority.now ?? (() => new Date().toISOString()))();
      const frozenTime = time(confirmed.frozenAt);
      if (frozenTime >= time(now) || history.some((event) => time(event.at) > time(now))) {
        throw new Error('N7_ACCESS_ORDER_UNVERIFIED');
      }
      // Resolve names only. Protected bytes are read after the checks and durable journal append.
      const paths = await Promise.all(targets.map(async (pin) => {
        if (!(await lstat(pin.path)).isFile()) throw new Error('N7_ACCESS_SCOPE_MISSING');
        return realpath(pin.path);
      }));
      const related = history.filter((event) => event.partition === protocol.partition_id || paths.includes(event.target)
        || targets.some((pin) => 'sha256' in pin && pin.sha256 === event.content_pin));
      if (action === 'offline_measurement' && (protocol.targets.confirmation_data || protocol.targets.confirmation_result
        || related.some((event) => event.action !== 'offline_measurement'))) {
        throw new Error('N7_CONFIRMATION_PARTITION_RESERVED');
      }
      if (action !== 'offline_measurement' && related.some((event) =>
        time(event.at) <= frozenTime || event.protocol !== hash || event.action === 'offline_measurement')) {
        throw new Error('N7_ACCESS_BEFORE_FREEZE_OR_PROTOCOL_CHANGED');
      }
      const adopting = review?.action === 'confirmation_result_adoption';
      let releasedData: FilePin[] = [];
      let lastReleaseTime = 0;
      if (action === 'confirmation_result') {
        const data = protocol.targets.confirmation_data;
        if (!Array.isArray(data) || !data.length) throw new Error('N7_CONFIRMATION_DATA_NOT_RELEASED');
        for (const pin of data) requirePin(pin);
        const dataPaths = await Promise.all(data.map((pin) => realpath(pin.path)));
        if (paths.some((path) => dataPaths.includes(path)) || !dataPaths.every((path) => related.some((event) =>
          event.action === 'confirmation_data' && event.released === true && event.protocol === hash && event.target === path))) {
          throw new Error('N7_CONFIRMATION_DATA_NOT_RELEASED');
        }
        if (adopting && paths.length !== 1) throw new Error('N7_CONFIRMATION_RESULT_SCOPE_UNSUPPORTED');
        releasedData = data;
        const firstReleases = data.map((pin, index) => {
          const release = related.find((event) => event.action === 'confirmation_data' && event.released === true
            && event.partition === protocol.partition_id && event.protocol === hash
            && event.target === dataPaths[index] && event.content_pin === pin.sha256);
          if (!release) throw new Error('N7_CONFIRMATION_DATA_NOT_RELEASED');
          return time(release.at);
        });
        lastReleaseTime = Math.max(...firstReleases);
        if (time(now) <= lastReleaseTime || related.some((event) =>
          event.action === 'confirmation_result' && time(event.at) <= lastReleaseTime)) {
          throw new Error('N7_ACCESS_ORDER_UNVERIFIED');
        }
      }
      if (review?.mapping?.status === 'pending') {
        for (const category of reviewCategories(review)) review.status.set(category,
          { status: 'pending', reason_code: review.mapping.reason_code });
        return null;
      }
      // Evidence files are metadata/review records, separate from the protected material and results.
      const protectedFiles = await Promise.all(Object.values(protocol.targets).flat().map(async (pin) => {
        if (!pin || typeof pin.path !== 'string' || !pin.path) throw new Error('N7_ACCESS_SCOPE_MISSING');
        const path = await realpath(pin.path).catch((error: NodeJS.ErrnoException) => {
          if (error.code !== 'ENOENT') throw error;
          return realpath(dirname(pin.path)).then((parent) => join(parent, basename(pin.path)));
        });
        let fileId: string | null = null;
        try {
          const info = await stat(path, { bigint: true });
          fileId = `${info.dev}:${info.ino}`;
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        }
        return { target: pin.path, path, fileId }; // Future result files may not exist yet.
      }));
      const protectedPaths = new Set(protectedFiles.map((file) => file.path));
      const protectedFileIds = new Set(protectedFiles.map((file) => file.fileId).filter((id) => id !== null));
      const inputFileIds = new Set(protectedFiles.filter((file) =>
        protocol.targets.confirmation_data?.some((pin) => pin.path === file.target)).map((file) => file.fileId));
      if (action !== 'offline_measurement' && protectedFiles.some((file) => file.fileId && inputFileIds.has(file.fileId)
        && protocol.targets.confirmation_result?.some((pin) => pin.path === file.target))) {
        throw new Error('N7_CONFIRMATION_TARGET_ALIAS');
      }
      let scoringPlan: ReturnType<typeof readN7ConfirmationScoringPlan> | undefined;
      for (const obligation of N7_REQUIRED_EVIDENCE[action]) {
        const pin = protocol.evidence?.[obligation];
        // D3 for result adoption is only accepted after the actual ledger check.
        const receiptCheck = review && reviewCategories(review).includes(obligation)
          && !(adopting && obligation === 'D3');
        try {
          requirePin(pin);
          if (protectedPaths.has(await realpath(pin.path))) throw new Error('N7_EVIDENCE_ALIASES_PROTECTED_INPUT');
          const evidence = await exactBytes(pin, protectedFileIds);
          if (adopting && obligation === 'D6') scoringPlan = readN7ConfirmationScoringPlan(evidence);
          for (const native of review?.mapping?.due_obligations.filter(({ category }) => category === obligation) ?? []) {
            if (!native.required_evidence) throw new Error('N7_DEFERRED_EVIDENCE_UNVERIFIED');
            for (const required of native.required_evidence) {
              requirePin(required);
              if (protectedPaths.has(await realpath(required.path))) throw new Error('N7_EVIDENCE_ALIASES_PROTECTED_INPUT');
              await exactBytes(required, protectedFileIds);
            }
          }
          if (receiptCheck) {
            review.status.set(obligation, { status: 'accepted', reason_code: 'N7_EVIDENCE_VERIFIED' });
          }
        } catch (error) {
          if (!receiptCheck) throw error;
          const reason = (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'N7_EVIDENCE_MISSING' : reasonCode(error);
          review.status.set(obligation, {
            status: review.mode === 'preview' && reason === 'N7_EVIDENCE_MISSING' ? 'pending' : 'blocked',
            reason_code: reason,
          });
        }
      }
      const latest = await this.authority.resolve(protocol.preparation_id, protocol.protocol_id, hash);
      if (latest.sourceHash !== confirmed.sourceHash || latest.frozenAt !== confirmed.frozenAt
        || (review && stableStringify(latest.n7Source) !== stableStringify(confirmed.n7Source))) {
        throw new Error('N7_SOURCE_DRIFT');
      }
      if (review && (review.mode === 'preview'
        || reviewCategories(review).some((obligation) =>
          !(adopting && obligation === 'D3') && review.status.get(obligation)?.status !== 'accepted'))) return null;
      // R16-P2-2: Register verified protocol target paths/inodes ONLY after authority resolution,
      // source_hash, freeze, history/partition, and review gates pass — and strictly BEFORE
      // appending release events or reading protected target bytes.
      await this.registerProtocolTargets(protocol);
      const events = paths.map((target, index): Access => ({
        partition: protocol.partition_id, action, target, protocol: hash, at: now,
        content_pin: 'sha256' in targets[index]! ? (targets[index] as FilePin).sha256 : undefined,
      }));
      await this.append(events);
      let bytes: Buffer[];
      try {
        bytes = await Promise.all(targets.map((pin, i) => action === 'confirmation_result'
          ? readFile(paths[i]!) : exactBytes({ sha256: (pin as FilePin).sha256, path: paths[i]! })));
      } catch (error) {
        if (review?.action !== 'offline_measurement') throw error;
        review.status.set('D2', { status: 'blocked', reason_code: reasonCode(error) });
        return null;
      }
      if (adopting) {
        if (!scoringPlan || !review.source) throw new Error('N7_ADOPTION_SOURCE_MISSING');
        const resultHash = digestN7Bytes(bytes[0]!);
        try {
          assertN7ConfirmationScoreLedger({
            plan: scoringPlan,
            result: JSON.parse(bytes[0]!.toString('utf8')),
            expectedSource: { n7: review.source, preparation_source_hash: protocol.source_hash,
              partition_id: protocol.partition_id, protocol_hash: hash,
              released_data_sha256: releasedData.map((pin) => pin.sha256) },
          });
          const approval = await this.authority.verifyResultAdoption?.({
            preparation_id: protocol.preparation_id, protocol_id: protocol.protocol_id, result_sha256: resultHash,
          });
          if (!approval || time(approval) <= lastReleaseTime || time(approval) > time(now)) {
            throw new Error('N7_RESULT_REVIEW_MISSING_OR_STALE');
          }
        } catch (error) {
          const reason = reasonCode(error);
          if (reason === 'N7_SCORE_LEDGER_CONFIRMATION_SOURCE_DRIFT') throw error;
          review.status.set('D3', { status: 'blocked', reason_code: reason });
          return null;
        }
        const finalSource = await this.authority.resolve(protocol.preparation_id, protocol.protocol_id, hash);
        if (finalSource.sourceHash !== confirmed.sourceHash || finalSource.frozenAt !== confirmed.frozenAt
          || stableStringify(finalSource.n7Source) !== stableStringify(confirmed.n7Source)) {
          throw new Error('N7_SOURCE_DRIFT');
        }
        review.resultHash = resultHash;
        review.status.set('D3', { status: 'accepted', reason_code: 'N7_ACTUAL_LEDGER_VERIFIED' });
      }
      if (review) {
        const completedAt = (this.authority.now ?? (() => new Date().toISOString()))();
        if (time(completedAt) < time(now)) throw new Error('N7_ACCESS_ORDER_UNVERIFIED');
        const completions = events.map((event, index) => ({ ...event, at: completedAt, released: true as const,
          content_pin: digestN7Bytes(bytes[index]!) }));
        const snapshot = pinManagedReceiptSnapshot(protocol.preparation_id, managedReceipts(protocol, review, completedAt, null),
          completions.map((event) => ({ path: event.target, sha256: event.content_pin })));
        assertManagedReceiptSnapshot(snapshot);
        await this.append(completions.map((event, index) => ({ ...event, receipt_snapshot_hash: snapshot.receipt_ref.version_id!,
          ...(index === 0 ? { receipt_snapshot: snapshot } : {}) })));
        review.recorded = snapshot;
      }
      return bytes;
    } finally {
      await rmdir(lock);
    }
  }

  private async append(events: Access[]) {
    const file = await open(this.journal, 'a');
    try {
      await file.writeFile(events.map((event) => JSON.stringify(event)).join('\n') + '\n');
      await file.sync();
    } finally {
      await file.close();
    }
    const runtimeDir = this.resolveRegistrationRuntimeDir();
    const seenTargets = new Set<string>();
    for (const event of events) {
      if (event.target && !seenTargets.has(event.target)) {
        seenTargets.add(event.target);
        await registerN7ProtectedIdentity(event.target, {
          journalPath: this.journal,
          ...(runtimeDir ? { runtimeDir } : {}),
        });
      }
    }
  }
}

function managedReceipts(protocol: N7OfflineProtocol, review: Review, checkedAt: string, failure: string | null): N7ManagedObligationReceipt[] {
  const { action, mode } = review;
  const adopting = action === 'confirmation_result_adoption';
  return reviewCategories(review).map((category) => {
    const pin = protocol.evidence?.[category];
    const check = review.status.get(category) ?? {
      status: 'blocked' as const, reason_code: failure ?? 'N7_ACCESS_UNVERIFIED',
    };
    return {
      ...(review.catalogue?.items.length ? {
        native_catalogue_hash: review.catalogue.catalogue_hash,
        native_obligation_ids: review.mapping?.due_obligations.filter((item) => item.category === category)
          .map((item) => item.obligation_id) ?? [],
      } : {}),
      obligation_id: review.source
        ? `n7:${encodeURIComponent(review.source.contract.ref_id)}:${encodeURIComponent(review.source.contract.version_id)}:${category}` : null,
      policy: adopting ? 'n7-confirmation-adoption@v1'
        : action === 'offline_measurement' ? 'n7-offline-measurement@v1' : 'n7-confirmation-release@v1',
      category, source: review.source,
      owner: action === 'offline_measurement' ? 'managed_offline_measurement' : 'managed_confirmation_access',
      action, mode, partition_id: protocol.partition_id, protocol_id: protocol.protocol_id,
      protocol_hash: digestN7Bytes(stableStringify(protocol)),
      preparation_source_hash: review.source ? protocol.source_hash : null, checked_at: checkedAt,
      evidence_sha256: check.status !== 'accepted' ? null
        : adopting && category === 'D3' ? review.resultHash ?? null : pin?.sha256 ?? null,
      next_action: check.status === 'accepted' ? null
        : check.reason_code.startsWith('N7_DEFERRED_MAPPING_') ? 'review_native_mapping_and_refreeze_protocol'
        : check.reason_code === 'N7_PROTOCOL_NOT_FROZEN'
          ? (action === 'offline_measurement' ? 'freeze_measurement_protocol' : 'freeze_confirmation_protocol')
          : check.reason_code === 'N7_EVIDENCE_MISSING' ? 'supply_obligation_evidence'
            : check.reason_code === 'N7_ACCESS_BEFORE_FREEZE_OR_PROTOCOL_CHANGED' ? 'use_unexposed_partition'
              : 'recheck_bound_source_and_evidence',
      ...check,
    };
  });
}

const validateManagedSnapshot = new Ajv({ strict: false }).compile<N7ManagedReceiptSnapshot>(n7ManagedReceiptSnapshotSchema);

function pinManagedReceiptSnapshot(preparationId: string, receipts: N7ManagedObligationReceipt[],
  targets: N7ManagedReceiptSnapshot['targets']): N7ManagedReceiptSnapshot {
  const body = { schema_version: 'n7_managed_receipt_snapshot@v1' as const, preparation_id: preparationId, targets, receipts };
  return { ...body, receipt_ref: { ref_type: 'n7_managed_obligation_receipt', ref_id: receipts[0]!.protocol_id,
    version_id: digestN7Bytes(stableStringify(body)) } };
}

function assertManagedReceiptSnapshot(value: unknown): asserts value is N7ManagedReceiptSnapshot {
  if (!validateManagedSnapshot(value)) throw new Error('N7_RECEIPT_SNAPSHOT_INVALID');
  const first = value.receipts[0]!;
  const baseCategories: readonly N7ManagedObligationReceipt['category'][] = REVIEW_OBLIGATIONS[first.action];
  const categories = value.receipts.map(({ category }) => category);
  if (new Set(categories).size !== categories.length || !baseCategories.every((category) => categories.includes(category))
    || value.receipts.some((receipt) => !baseCategories.includes(receipt.category)
      && (!receipt.native_obligation_ids?.length
        || !(N7_DEFERRED_ACTION_POLICIES[first.action].categories as readonly string[]).includes(receipt.category)))
    || value.receipts.some((receipt) => receipt.status !== 'accepted' || receipt.mode !== 'release' || !receipt.source
      || !receipt.obligation_id || !receipt.evidence_sha256 || !receipt.preparation_source_hash
      || receipt.action !== first.action || receipt.protocol_id !== first.protocol_id || receipt.protocol_hash !== first.protocol_hash
      || receipt.partition_id !== first.partition_id || receipt.checked_at !== first.checked_at
      || receipt.native_catalogue_hash !== first.native_catalogue_hash
      || stableStringify(receipt.source) !== stableStringify(first.source))
    || stableStringify(value.receipt_ref) !== stableStringify(pinManagedReceiptSnapshot(value.preparation_id, value.receipts, value.targets).receipt_ref)) {
    throw new Error('N7_RECEIPT_SNAPSHOT_INVALID');
  }
}

async function readManagedHistory(journal: string): Promise<Access[]> {
  const history = (await readFile(journal, 'utf8')).split('\n').filter(Boolean).map((line) => {
    const event: Access = JSON.parse(line);
    if (!event.partition || !event.target || !event.protocol || !Object.hasOwn(N7_REQUIRED_EVIDENCE, event.action)) {
      throw new Error('N7_ACCESS_HISTORY_INVALID');
    }
    time(event.at);
    if (Object.hasOwn(event, 'receipt_snapshot')) {
      assertManagedReceiptSnapshot(event.receipt_snapshot);
      const first = event.receipt_snapshot.receipts[0]!;
      if (event.released !== true || event.protocol !== first.protocol_hash || event.partition !== first.partition_id
        || event.at !== first.checked_at
        || event.receipt_snapshot_hash !== event.receipt_snapshot.receipt_ref.version_id
        || event.target !== event.receipt_snapshot.targets[0]!.path || event.content_pin !== event.receipt_snapshot.targets[0]!.sha256
        || event.action !== (first.action === 'confirmation_result_adoption' ? 'confirmation_result' : first.action)) {
        throw new Error('N7_RECEIPT_SNAPSHOT_INVALID');
      }
    }
    return event;
  });
  for (const anchor of history) {
    const snapshot = anchor.receipt_snapshot;
    if (!snapshot) continue;
    const completed = history.filter((event) => event.receipt_snapshot_hash === anchor.receipt_snapshot_hash);
    if (snapshot.targets.some((target) => !completed.some((event) => event.target === target.path && event.content_pin === target.sha256))
      || completed.some((event) => event.released !== true || event.partition !== anchor.partition
        || event.action !== anchor.action || event.protocol !== anchor.protocol || event.at !== anchor.at
        || !snapshot.targets.some((target) => event.target === target.path && event.content_pin === target.sha256))) {
      throw new Error('N7_RECEIPT_SNAPSHOT_INVALID');
    }
  }
  if (history.some((event) => event.receipt_snapshot_hash !== undefined && !history.some((anchor) =>
    anchor.receipt_snapshot?.receipt_ref.version_id === event.receipt_snapshot_hash))) throw new Error('N7_RECEIPT_SNAPSHOT_INVALID');
  return history;
}

/** Historical metadata only: no authority lookup, protected bytes or new access event. */
export async function readN7ManagedReceiptSnapshot(journal: string, protocol: N7OfflineProtocol, snapshotHash: string) {
  if (!/^[a-f0-9]{64}$/u.test(snapshotHash)) throw new Error('N7_RECEIPT_REFERENCE_INVALID');
  const lock = join(dirname(journal), `.${basename(journal)}.lock`);
  await mkdir(lock, { mode: 0o700 });
  try {
    const history = await readManagedHistory(journal);
    const snapshot = history.find((event) => event.receipt_snapshot?.receipt_ref.version_id === snapshotHash)?.receipt_snapshot;
    if (!snapshot) throw new Error('N7_RECEIPT_SNAPSHOT_NOT_FOUND');
    if (snapshot.preparation_id !== protocol.preparation_id || snapshot.receipts.some((receipt) =>
      receipt.protocol_id !== protocol.protocol_id || receipt.protocol_hash !== digestN7Bytes(stableStringify(protocol))
      || receipt.partition_id !== protocol.partition_id || receipt.preparation_source_hash !== protocol.source_hash)) {
      throw new Error('N7_RECEIPT_SCOPE_DRIFT');
    }
    return structuredClone(snapshot);
  } finally {
    await rmdir(lock);
  }
}

/** Trusted owner handoff by reference: journal metadata only, never caller-selected files or current approval. */
export async function readN7ManagedReceiptByReference(journal: string, ref: TopicSelectionFunctionalRef) {
  if (!isAbsolute(journal) || ref.ref_type !== 'n7_managed_obligation_receipt'
    || !ref.version_id || !/^[a-f0-9]{64}$/u.test(ref.version_id) || ref.title_card_id != null) throw new Error('N7_RECEIPT_REFERENCE_INVALID');
  const lock = join(dirname(journal), `.${basename(journal)}.lock`);
  await mkdir(lock, { mode: 0o700 });
  try {
    const history = await readManagedHistory(journal);
    const snapshot = history.find((event) => event.receipt_snapshot?.receipt_ref.version_id === ref.version_id)?.receipt_snapshot;
    if (!snapshot || snapshot.receipt_ref.ref_id !== ref.ref_id) throw new Error('N7_RECEIPT_SNAPSHOT_NOT_FOUND');
    return structuredClone(snapshot);
  } finally {
    await rmdir(lock);
  }
}
