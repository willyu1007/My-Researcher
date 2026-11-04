import { createHash } from 'node:crypto';
import { lstat, mkdir, open, readFile, realpath, rmdir } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { AppError } from '../errors/app-error.js';
import { stableStringify } from './literature-content-processing-utils.js';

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
export type N7ConfirmationSource = {
  contract: { ref_id: string; version_id: string };
  confirmed_snapshot_hash: string;
};

const CONFIRMATION_OBLIGATIONS = ['D5', 'D6'] as const;
type ConfirmationObligation = (typeof CONFIRMATION_OBLIGATIONS)[number];
type ConfirmationMode = 'preview' | 'release';
type Review = {
  mode: ConfirmationMode;
  source: N7ConfirmationSource | null;
  status: Map<ConfirmationObligation, { status: 'accepted' | 'pending' | 'blocked'; reason_code: string }>;
};

type Access = { partition: string; action: Action; target: string; protocol: string; at: string; content_pin?: string; released?: true };
type Authority = {
  resolve: (preparationId: string, protocolId: string, protocolHash: string) =>
    Promise<{ sourceHash: string; frozenAt: string | null; n7Source?: N7ConfirmationSource }>;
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

  async confirmationData(protocol: N7OfflineProtocol, mode: ConfirmationMode) {
    const review: Review = {
      mode, source: null, status: new Map(),
    };
    let bytes: Buffer[] | null = null;
    let failure: string | null = null;
    try {
      bytes = await this.readScoped(protocol, 'confirmation_data', review);
    } catch (error) {
      failure = reasonCode(error);
      review.status.clear();
    }
    const checkedAt = (this.authority.now ?? (() => new Date().toISOString()))();
    const receipts = CONFIRMATION_OBLIGATIONS.map((category) => {
      const pin = protocol.evidence?.[category];
      const check = review.status.get(category) ?? {
        status: 'blocked' as const, reason_code: failure ?? 'N7_ACCESS_UNVERIFIED',
      };
      return {
        obligation_id: review.source
          ? `n7:${encodeURIComponent(review.source.contract.ref_id)}:${encodeURIComponent(review.source.contract.version_id)}:${category}`
          : null,
        policy: 'n7-confirmation-release@v1' as const,
        category, source: review.source, owner: 'managed_confirmation_access' as const,
        action: 'confirmation_data' as const, mode, partition_id: protocol.partition_id,
        protocol_id: protocol.protocol_id, protocol_hash: digestN7Bytes(stableStringify(protocol)),
        preparation_source_hash: review.source ? protocol.source_hash : null, checked_at: checkedAt,
        evidence_sha256: check.status === 'accepted' ? pin?.sha256 ?? null : null,
        next_action: check.status === 'accepted' ? null
          : check.reason_code === 'N7_PROTOCOL_NOT_FROZEN' ? 'freeze_confirmation_protocol'
            : check.reason_code === 'N7_EVIDENCE_MISSING' ? 'supply_obligation_evidence'
              : check.reason_code === 'N7_ACCESS_BEFORE_FREEZE_OR_PROTOCOL_CHANGED' ? 'use_unexposed_partition'
                : 'recheck_bound_source_and_evidence',
        ...check,
      };
    });
    return { released: bytes !== null, bytes, receipts };
  }

  async read(protocol: N7OfflineProtocol, action: Action): Promise<Buffer[]> {
    if (action === 'confirmation_data') {
      const result = await this.confirmationData(protocol, 'release');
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
          if (history.some((event) => event.partition === protocol.partition_id || targets.some((target) =>
            target.path === event.target || ('sha256' in target && target.sha256 === event.content_pin)))) {
            throw new Error('N7_ACCESS_BEFORE_FREEZE_OR_PROTOCOL_CHANGED');
          }
          for (const obligation of CONFIRMATION_OBLIGATIONS) {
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
      if (action === 'confirmation_result') {
        const data = protocol.targets.confirmation_data;
        if (!Array.isArray(data) || !data.length) throw new Error('N7_CONFIRMATION_DATA_NOT_RELEASED');
        for (const pin of data) requirePin(pin);
        const dataPaths = await Promise.all(data.map((pin) => realpath(pin.path)));
        if (paths.some((path) => dataPaths.includes(path)) || !dataPaths.every((path) => related.some((event) =>
          event.action === 'confirmation_data' && event.released === true && event.protocol === hash && event.target === path))) {
          throw new Error('N7_CONFIRMATION_DATA_NOT_RELEASED');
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
      for (const obligation of N7_REQUIRED_EVIDENCE[action]) {
        const pin = protocol.evidence?.[obligation];
        try {
          requirePin(pin);
          if (protectedPaths.has(await realpath(pin.path))) throw new Error('N7_EVIDENCE_ALIASES_PROTECTED_INPUT');
          await exactBytes(pin);
          if (review && (obligation === 'D5' || obligation === 'D6')) {
            review.status.set(obligation, { status: 'accepted', reason_code: 'N7_EVIDENCE_VERIFIED' });
          }
        } catch (error) {
          if (!review || (obligation !== 'D5' && obligation !== 'D6')) throw error;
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
        || CONFIRMATION_OBLIGATIONS.some((obligation) => review.status.get(obligation)?.status !== 'accepted'))) return null;
      const events = paths.map((target, index): Access => ({
        partition: protocol.partition_id, action, target, protocol: hash, at: now,
        content_pin: 'sha256' in targets[index]! ? (targets[index] as FilePin).sha256 : undefined,
      }));
      await this.append(events);
      const bytes = await Promise.all(targets.map((pin, i) => action === 'confirmation_result'
        ? readFile(paths[i]!) : exactBytes({ sha256: (pin as FilePin).sha256, path: paths[i]! })));
      if (action === 'confirmation_data') {
        await this.append(events.map((event) => ({ ...event, released: true })));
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
