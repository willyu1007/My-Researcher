import { createHash } from 'node:crypto';
import { lstat, mkdir, open, readFile, realpath, rmdir } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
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
type Access = { partition: string; action: Action; target: string; protocol: string; at: string; content_pin?: string; released?: true };
type Authority = {
  resolve: (preparationId: string, protocolId: string, protocolHash: string) =>
    Promise<{ sourceHash: string; frozenAt: string }>;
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

/** All protected reads go through this owner. The journal must cover the partition from creation. */
export class N7OfflineAccessService {
  constructor(private readonly journal: string, private readonly authority: Authority) {}

  async read(protocol: N7OfflineProtocol, action: Action): Promise<Buffer[]> {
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
      const now = (this.authority.now ?? (() => new Date().toISOString()))();
      if (time(confirmed.frozenAt) >= time(now) || history.some((event) => time(event.at) > time(now))) {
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
        time(event.at) <= time(confirmed.frozenAt) || event.protocol !== hash || event.action === 'offline_measurement')) {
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
        requirePin(pin);
        if (protectedPaths.has(await realpath(pin.path))) throw new Error('N7_EVIDENCE_ALIASES_PROTECTED_INPUT');
        await exactBytes(pin);
      }
      const latest = await this.authority.resolve(protocol.preparation_id, protocol.protocol_id, hash);
      if (latest.sourceHash !== confirmed.sourceHash || latest.frozenAt !== confirmed.frozenAt) {
        throw new Error('N7_SOURCE_DRIFT');
      }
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
