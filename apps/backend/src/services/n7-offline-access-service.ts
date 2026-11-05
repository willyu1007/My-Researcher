import { createHash } from 'node:crypto';
import { lstat, mkdir, open, readFile, realpath, rmdir } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { AppError } from '../errors/app-error.js';
import { stableStringify } from './literature-content-processing-utils.js';
import { assertN7ConfirmationScoreLedger, readN7ConfirmationScoringPlan } from './n7-score-ledger.js';
import type { N7ReceiptSource } from '@paper-engineering-assistant/shared/research-lifecycle/n7-action-receipt-contracts';

export const N7_REQUIRED_EVIDENCE = {
  offline_measurement: ['D2', 'D3', 'D4'],
  hosted_model_start: ['D1', 'D2', 'D3', 'D4'],
  confirmation_data: ['D2', 'D3', 'D5', 'D6'],
  confirmation_result: ['D3', 'D5', 'D6'],
  claim_expansion: ['D7'],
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
  status: Map<Obligation, { status: 'accepted' | 'pending' | 'blocked'; reason_code: string }>;
};

type Access = { partition: string; action: Action; target: string; protocol: string; at: string; content_pin?: string; released?: true };
type Authority = {
  resolve: (preparationId: string, protocolId: string, protocolHash: string) =>
    Promise<{ sourceHash: string; frozenAt: string | null; n7Source?: N7ConfirmationSource }>;
  verifyResultAdoption?: (input: { preparation_id: string; protocol_id: string; result_sha256: string }) =>
    Promise<string | null>;
  now?: () => string;
};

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

async function exactBytes(pin: FilePin) {
  const content = await readFile(pin.path);
  if (digestN7Bytes(content) !== pin.sha256) throw new Error('N7_ARTIFACT_DRIFT');
  return content;
}

function reasonCode(error: unknown): string {
  if (error instanceof AppError) {
    if (error.details?.reason_code === 'PREPARATION_SOURCE_DRIFT') return 'N7_SOURCE_DRIFT';
    if (error.details?.reason_code === 'PREPARATION_N7_SOURCE_INVALID') return 'N7_CONFIRMED_SOURCE_MISSING';
  }
  if (error instanceof Error && /^N7_[A-Z0-9_]+$/u.test(error.message)) return error.message;
  return 'N7_ACCESS_UNVERIFIED';
}

/** All protected reads go through this owner. The journal must cover the partition from creation. */
export class N7OfflineAccessService {
  constructor(private readonly journal: string, private readonly authority: Authority) {}

  async offlineMeasurement(protocol: N7OfflineProtocol, mode: ReviewMode) {
    const result = await this.reviewAction(protocol, 'offline_measurement', mode);
    return { released: result.bytes !== null, bytes: result.bytes, receipts: result.receipts };
  }

  async confirmationData(protocol: N7OfflineProtocol, mode: ReviewMode) {
    const result = await this.reviewAction(protocol, 'confirmation_data', mode);
    return { released: result.bytes !== null, bytes: result.bytes, receipts: result.receipts };
  }

  async confirmationResult(protocol: N7OfflineProtocol) {
    const result = await this.reviewAction(protocol, 'confirmation_result', 'release');
    return { released: result.bytes !== null, bytes: result.bytes, receipts: result.receipts };
  }

  async adoptConfirmationResult(protocol: N7OfflineProtocol) {
    const result = await this.reviewAction(protocol, 'confirmation_result_adoption', 'release');
    return { adopted: result.bytes !== null, result_sha256: result.resultHash, receipts: result.receipts };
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
    const checkedAt = (this.authority.now ?? (() => new Date().toISOString()))();
    const adopting = action === 'confirmation_result_adoption';
    const receipts = REVIEW_OBLIGATIONS[action].map((category) => {
      const pin = protocol.evidence?.[category];
      const check = review.status.get(category) ?? {
        status: 'blocked' as const, reason_code: failure ?? 'N7_ACCESS_UNVERIFIED',
      };
      return {
        obligation_id: review.source
          ? `n7:${encodeURIComponent(review.source.contract.ref_id)}:${encodeURIComponent(review.source.contract.version_id)}:${category}`
          : null,
        policy: adopting ? 'n7-confirmation-adoption@v1' as const
          : action === 'offline_measurement' ? 'n7-offline-measurement@v1' as const : 'n7-confirmation-release@v1' as const,
        category, source: review.source, owner: action === 'offline_measurement'
          ? 'managed_offline_measurement' as const : 'managed_confirmation_access' as const,
        action, mode, partition_id: protocol.partition_id,
        protocol_id: protocol.protocol_id, protocol_hash: digestN7Bytes(stableStringify(protocol)),
        preparation_source_hash: review.source ? protocol.source_hash : null, checked_at: checkedAt,
        evidence_sha256: check.status !== 'accepted' ? null
          : adopting && category === 'D3' ? review.resultHash ?? null : pin?.sha256 ?? null,
        next_action: check.status === 'accepted' ? null
          : check.reason_code === 'N7_PROTOCOL_NOT_FROZEN' ? (action === 'offline_measurement' ? 'freeze_measurement_protocol' : 'freeze_confirmation_protocol')
            : check.reason_code === 'N7_EVIDENCE_MISSING' ? 'supply_obligation_evidence'
              : check.reason_code === 'N7_ACCESS_BEFORE_FREEZE_OR_PROTOCOL_CHANGED' ? 'use_unexposed_partition'
                : 'recheck_bound_source_and_evidence',
        ...check,
      };
    });
    return { bytes, receipts, resultHash: bytes ? review.resultHash ?? null : null };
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
      const lines = (await readFile(this.journal, 'utf8')).split('\n').filter(Boolean);
      const history = lines.map((line): Access => {
        const event: Access = JSON.parse(line);
        if (!event.partition || !event.target || !event.protocol
          || !Object.hasOwn(N7_REQUIRED_EVIDENCE, event.action)) throw new Error('N7_ACCESS_HISTORY_INVALID');
        time(event.at);
        return event;
      });
      const confirmed = await this.authority.resolve(protocol.preparation_id, protocol.protocol_id, hash);
      if (confirmed.sourceHash !== protocol.source_hash) throw new Error('N7_SOURCE_DRIFT');
      if (review) {
        if (!confirmed.n7Source) throw new Error('N7_CONFIRMED_SOURCE_MISSING');
        review.source = {
          contract: confirmed.n7Source.contract, confirmed_snapshot_hash: confirmed.n7Source.confirmed_snapshot_hash,
        };
      }
      if (confirmed.frozenAt === null) {
        if (review?.mode === 'preview') {
          if (action !== 'offline_measurement' && history.some((event) => event.partition === protocol.partition_id || targets.some((target) =>
            target.path === event.target || ('sha256' in target && target.sha256 === event.content_pin)))) {
            throw new Error('N7_ACCESS_BEFORE_FREEZE_OR_PROTOCOL_CHANGED');
          }
          for (const obligation of REVIEW_OBLIGATIONS[review.action]) {
            review.status.set(obligation, { status: 'pending', reason_code: 'N7_PROTOCOL_NOT_FROZEN' });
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
      // Evidence files are metadata/review records, separate from the protected material and results.
      const protectedPaths = new Set(await Promise.all(Object.values(protocol.targets).flat().map(async (pin) => {
        if (!pin || typeof pin.path !== 'string' || !pin.path) throw new Error('N7_ACCESS_SCOPE_MISSING');
        return realpath(pin.path).catch((error: NodeJS.ErrnoException) => {
          if (error.code !== 'ENOENT') throw error;
          return realpath(dirname(pin.path)).then((parent) => join(parent, basename(pin.path)));
        });
      })));
      let scoringPlan: ReturnType<typeof readN7ConfirmationScoringPlan> | undefined;
      for (const obligation of N7_REQUIRED_EVIDENCE[action]) {
        const pin = protocol.evidence?.[obligation];
        // D3 for result adoption is only accepted after the actual ledger check.
        const receiptCheck = review && (REVIEW_OBLIGATIONS[review.action] as readonly Obligation[]).includes(obligation)
          && !(adopting && obligation === 'D3');
        try {
          requirePin(pin);
          if (protectedPaths.has(await realpath(pin.path))) throw new Error('N7_EVIDENCE_ALIASES_PROTECTED_INPUT');
          const evidence = await exactBytes(pin);
          if (adopting && obligation === 'D6') scoringPlan = readN7ConfirmationScoringPlan(evidence);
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
        || REVIEW_OBLIGATIONS[review.action].some((obligation) =>
          !(adopting && obligation === 'D3') && review.status.get(obligation)?.status !== 'accepted'))) return null;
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
      if (action === 'confirmation_data') {
        await this.append(events.map((event) => ({ ...event, released: true })));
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
  }
}
