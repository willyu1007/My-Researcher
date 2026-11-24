import crypto from 'node:crypto';
import * as rawFs from 'node:fs';
import * as rawFsPromises from 'node:fs/promises';
import path from 'node:path';
import { resolveRuntimeDir } from './loopback-authority.mjs';

// Capture pristine fs bindings at load time so build-runner module/fs interception
// can never hijack or recurse into the N7 guard itself.
const fsConstants = rawFs.constants;
const openSync = rawFs.openSync.bind(rawFs);
const fstatSync = rawFs.fstatSync.bind(rawFs);
const readFileSync = rawFs.readFileSync.bind(rawFs);
const closeSync = rawFs.closeSync.bind(rawFs);
const statSync = rawFs.statSync.bind(rawFs);
const lstatSync = rawFs.lstatSync.bind(rawFs);
const realpathSync = rawFs.realpathSync.bind(rawFs);
const mkdirSync = rawFs.mkdirSync.bind(rawFs);
const writeFileSync = rawFs.writeFileSync.bind(rawFs);
const renameSync = rawFs.renameSync.bind(rawFs);
const unlinkSync = rawFs.unlinkSync.bind(rawFs);

const openAsync = rawFsPromises.open.bind(rawFsPromises);
const statAsync = rawFsPromises.stat.bind(rawFsPromises);
const lstatAsync = rawFsPromises.lstat.bind(rawFsPromises);
const realpathAsync = rawFsPromises.realpath.bind(rawFsPromises);
const mkdirAsync = rawFsPromises.mkdir.bind(rawFsPromises);
const linkAsync = rawFsPromises.link.bind(rawFsPromises);
const renameAsync = rawFsPromises.rename.bind(rawFsPromises);
const unlinkAsync = rawFsPromises.unlink.bind(rawFsPromises);
const writeFileAsync = rawFsPromises.writeFile.bind(rawFsPromises);

const READ_OPEN_FLAGS =
  fsConstants.O_RDONLY
  | (typeof fsConstants.O_NOFOLLOW === 'number' ? fsConstants.O_NOFOLLOW : 0)
  | (typeof fsConstants.O_NONBLOCK === 'number' ? fsConstants.O_NONBLOCK : 0);

export class N7ProtectedAccessError extends Error {
  constructor(code, message, details = undefined) {
    super(message);
    this.name = 'N7ProtectedAccessError';
    this.code = code;
    this.details = details;
  }
}

export function normalizeCanonicalPath(inputPath) {
  const resolved = path.resolve(String(inputPath));
  try {
    return realpathSync(resolved);
  } catch {
    const parent = path.dirname(resolved);
    if (parent !== resolved) {
      try {
        return path.join(realpathSync(parent), path.basename(resolved));
      } catch {
        return resolved;
      }
    }
    return resolved;
  }
}

export function pathsOverlap(pathA, pathB) {
  const normA = normalizeCanonicalPath(pathA).replace(/[\\/]+$/, '') || path.parse(pathA).root;
  const normB = normalizeCanonicalPath(pathB).replace(/[\\/]+$/, '') || path.parse(pathB).root;
  if (normA === normB) return true;
  const relA = path.relative(normA, normB);
  if (relA.length > 0 && !relA.startsWith('..') && !path.isAbsolute(relA)) return true;
  const relB = path.relative(normB, normA);
  if (relB.length > 0 && !relB.startsWith('..') && !path.isAbsolute(relB)) return true;
  return false;
}

export function formatFileId(statObj) {
  return `${statObj.dev.toString()}:${statObj.ino.toString()}`;
}

export function resolveN7JournalPath(options = {}) {
  const env = options.env ?? process.env;
  const raw = options.journalPath ?? env.N7_MANAGED_ACCESS_JOURNAL;
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    return null;
  }
  return normalizeCanonicalPath(raw.trim());
}

/**
 * Separate sibling identity registry file per journal:
 *   .<basename(canonicalJournal)>.identities.json
 */
export function resolveN7IdentityRegistryPath(journalPath) {
  const canonicalJournal = normalizeCanonicalPath(journalPath);
  const dir = path.dirname(canonicalJournal);
  const base = path.basename(canonicalJournal);
  return path.join(dir, `.${base}.identities.json`);
}

export function assertPathOutsideStaticRoots(targetPath, staticRoots = []) {
  const canonicalTarget = normalizeCanonicalPath(targetPath);
  for (const root of staticRoots) {
    if (!root) continue;
    if (pathsOverlap(canonicalTarget, root)) {
      throw new N7ProtectedAccessError(
        'N7_MANAGED_PATH_IN_STATIC_SERVING_ROOT',
        `Protected/runtime path "${canonicalTarget}" must not reside inside static or repository root "${root}".`,
        { target_path: canonicalTarget, static_root: root },
      );
    }
  }
}

function readJsonFileSafeSync(filePath) {
  try {
    const raw = readFileSync(filePath, 'utf8');
    return JSON.parse(raw);
  } catch (err) {
    if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR')) {
      return null;
    }
    throw err;
  }
}

/**
 * Loads all currently protected N7 canonical paths and dev:ino fileIds from:
 *   1. The configured journal file & its sibling .<basename>.identities.json
 *   2. Any explicitly provided extraProtectedPaths / extraProtectedFileIds
 *   3. Cross-process path-reservations.json N7 entries (if runtimeDir exists)
 */
export function loadN7ProtectedIdentitiesSync(options = {}) {
  const paths = new Set();
  const fileIds = new Set();

  for (const extraPath of options.extraProtectedPaths ?? []) {
    if (typeof extraPath === 'string' && extraPath.trim().length > 0) {
      const canonical = normalizeCanonicalPath(extraPath);
      paths.add(canonical);
      try {
        const st = lstatSync(canonical, { bigint: true });
        if (st.isFile()) {
          fileIds.add(formatFileId(st));
        }
      } catch {
        // File may not exist yet (e.g., confirmation_result pin)
      }
    }
  }
  for (const extraId of options.extraProtectedFileIds ?? []) {
    if (typeof extraId === 'string' && extraId.length > 0) {
      fileIds.add(extraId);
    }
  }

  const journalPath = resolveN7JournalPath(options);
  if (journalPath) {
    paths.add(journalPath);
    const registryPath = resolveN7IdentityRegistryPath(journalPath);
    paths.add(registryPath);
    for (const metaPath of [journalPath, registryPath]) {
      try {
        const st = lstatSync(metaPath, { bigint: true });
        if (st.isFile()) fileIds.add(formatFileId(st));
      } catch {
        // May not exist yet
      }
    }

    let registry = null;
    try {
      registry = readJsonFileSafeSync(registryPath);
    } catch (err) {
      throw new N7ProtectedAccessError(
        'N7_PROTECTED_PATH_ACCESS_DENIED',
        `Unable to read N7 identity registry "${registryPath}": ${err?.message ?? String(err)}`,
        { registry_path: registryPath },
      );
    }
    if (registry !== null) {
      if (typeof registry !== 'object' || !Array.isArray(registry.entries)) {
        throw new N7ProtectedAccessError(
          'N7_PROTECTED_PATH_ACCESS_DENIED',
          `Corrupt N7 identity registry "${registryPath}": expected an object with an entries array.`,
          { registry_path: registryPath },
        );
      }
      for (const entry of registry.entries) {
        if (entry && typeof entry.canonicalPath === 'string') {
          paths.add(normalizeCanonicalPath(entry.canonicalPath));
        }
        if (entry && typeof entry.fileId === 'string' && entry.fileId.length > 0) {
          fileIds.add(entry.fileId);
        }
      }
    }

    // Also parse JSONL journal targets if present
    try {
      const rawJournal = readFileSync(journalPath, 'utf8');
      for (const line of rawJournal.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const evt = JSON.parse(trimmed);
          if (evt && typeof evt.target === 'string' && evt.target.trim().length > 0) {
            const canonicalTarget = normalizeCanonicalPath(evt.target);
            paths.add(canonicalTarget);
            try {
              const st = lstatSync(canonicalTarget, { bigint: true });
              if (st.isFile()) fileIds.add(formatFileId(st));
            } catch {
              // Target may not exist on disk yet
            }
          }
        } catch {
          // Fail-closed handled by journal owner; skip non-JSON lines here
        }
      }
    } catch (err) {
      if (!err || err.code !== 'ENOENT') {
        throw new N7ProtectedAccessError(
          'N7_PROTECTED_PATH_ACCESS_DENIED',
          `Unable to inspect configured N7 journal "${journalPath}": ${err?.message ?? String(err)}`,
        );
      }
    }
  }

  // Also include cross-process N7 reservations from runtimeDir/path-reservations.json.
  // Fail-closed (R7-P1-3): distinguish an absent registry (ENOENT/ENOTDIR) from an unreadable,
  // syntactically invalid, or schema-corrupt registry and deny guarded access when unreadable.
  const runtimeDir = options.runtimeDir ?? resolveRuntimeDir(options);
  const reservationsPath = path.join(runtimeDir, 'path-reservations.json');
  let reservations = null;
  try {
    reservations = readJsonFileSafeSync(reservationsPath);
  } catch (err) {
    throw new N7ProtectedAccessError(
      'N7_PROTECTED_PATH_ACCESS_DENIED',
      `Unable to read shared N7 path reservations "${reservationsPath}": ${err?.message ?? String(err)}`,
      { reservations_path: reservationsPath },
    );
  }
  if (reservations !== null) {
    if (typeof reservations !== 'object' || !Array.isArray(reservations.entries)) {
      throw new N7ProtectedAccessError(
        'N7_PROTECTED_PATH_ACCESS_DENIED',
        `Corrupt shared N7 path reservations "${reservationsPath}": expected an object with an entries array.`,
        { reservations_path: reservationsPath },
      );
    }
    for (const entry of reservations.entries) {
      if (entry && entry.kind === 'n7_protected' && typeof entry.canonicalPath === 'string') {
        paths.add(normalizeCanonicalPath(entry.canonicalPath));
        if (typeof entry.fileId === 'string' && entry.fileId.length > 0) {
          fileIds.add(entry.fileId);
        }
      }
    }
  }

  return { paths, fileIds };
}

async function publishSharedN7ProtectedIdentity(canonicalTarget, fileId, options = {}) {
  const runtimeDir = options.runtimeDir ?? resolveRuntimeDir(options);
  const lockPath = path.join(runtimeDir, 'path-reservations.lock');
  const dataPath = path.join(runtimeDir, 'path-reservations.json');
  const now = new Date().toISOString();

  await withOsFileLock(lockPath, async () => {
    await mkdirAsync(path.dirname(dataPath), { recursive: true });
    const existing = readJsonFileSafeSync(dataPath);
    if (existing !== null && (typeof existing !== 'object' || !Array.isArray(existing.entries))) {
      throw new N7ProtectedAccessError(
        'N7_PROTECTED_PATH_ACCESS_DENIED',
        `Corrupt shared N7 path reservations "${dataPath}": expected an object with an entries array.`,
        { reservations_path: dataPath },
      );
    }
    const entries = existing ? existing.entries : [];
    const ownerId = `n7_identity:${canonicalTarget}`;
    const idx = entries.findIndex(
      (e) => e && e.kind === 'n7_protected' && e.canonicalPath === canonicalTarget,
    );
    const nextRecord = {
      ownerId,
      kind: 'n7_protected',
      canonicalPath: canonicalTarget,
      fileId: fileId ?? (idx >= 0 ? entries[idx].fileId ?? null : null),
      updatedAt: now,
    };
    if (idx >= 0) {
      entries[idx] = nextRecord;
    } else {
      entries.push(nextRecord);
    }
    const tmpPath = `${dataPath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    await writeFileAsync(tmpPath, JSON.stringify({ version: 1, entries }, null, 2) + '\n', {
      encoding: 'utf8',
      mode: 0o600,
    });
    await renameAsync(tmpPath, dataPath);
  });
}

export async function registerN7ProtectedIdentity(targetPath, options = {}) {
  const journalPath = resolveN7JournalPath(options);
  if (!journalPath) {
    return null;
  }
  const canonicalTarget = normalizeCanonicalPath(targetPath);
  if (options.staticRoots && options.staticRoots.length > 0) {
    assertPathOutsideStaticRoots(canonicalTarget, options.staticRoots);
    assertPathOutsideStaticRoots(journalPath, options.staticRoots);
  }

  let fileId = null;
  try {
    const st = await statAsync(canonicalTarget, { bigint: true });
    if (st.isFile()) {
      fileId = formatFileId(st);
    }
  } catch {
    // Target may be registered before creation
  }

  // Publish to the shared cross-process reservation authority FIRST so any process using a
  // different N7 journal (desktop, literature pipeline, or another runner) sees the protection.
  await publishSharedN7ProtectedIdentity(canonicalTarget, fileId, options);

  const registryPath = resolveN7IdentityRegistryPath(journalPath);
  const lockPath = `${registryPath}.lock`;
  return withOsFileLock(lockPath, async () => {
    await mkdirAsync(path.dirname(registryPath), { recursive: true });
    const existing = readJsonFileSafeSync(registryPath) ?? { version: 1, entries: [] };
    const entries = Array.isArray(existing.entries) ? existing.entries : [];
    const now = new Date().toISOString();
    const idx = entries.findIndex((e) => e && e.canonicalPath === canonicalTarget);
    const nextEntry = {
      canonicalPath: canonicalTarget,
      fileId: fileId ?? (idx >= 0 ? entries[idx].fileId ?? null : null),
      updatedAt: now,
    };
    if (idx >= 0) {
      entries[idx] = nextEntry;
    } else {
      entries.push(nextEntry);
    }
    const payload = JSON.stringify({ version: 1, entries }, null, 2) + '\n';
    const tmpPath = `${registryPath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    await writeFileAsync(tmpPath, payload, { encoding: 'utf8', mode: 0o600 });
    await renameAsync(tmpPath, registryPath);
    return nextEntry;
  });
}

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return Boolean(err && err.code === 'EPERM');
  }
}

/**
 * Cross-process OS lockfile acquisition using atomic O_CREAT | O_EXCL with stale-PID recovery.
 */
export async function withOsFileLock(lockPath, fn, options = {}) {
  const timeoutMs = options.timeoutMs ?? 5000;
  const retryDelayMs = options.retryDelayMs ?? 25;
  const staleMs = options.staleMs ?? 30000;
  const deadline = Date.now() + timeoutMs;

  await mkdirAsync(path.dirname(lockPath), { recursive: true });
  let acquired = false;
  const token = `${process.pid}:${Date.now()}:${crypto.randomBytes(6).toString('hex')}`;

  while (!acquired) {
    try {
      const fd = openSync(
        lockPath,
        fsConstants.O_CREAT | fsConstants.O_EXCL | fsConstants.O_WRONLY,
        0o600,
      );
      try {
        rawFs.writeSync(fd, token);
      } finally {
        closeSync(fd);
      }
      acquired = true;
    } catch (err) {
      if (!err || err.code !== 'EEXIST') {
        throw err;
      }
      // Check stale lock (R9-P2-3): NEVER remove a lock held by a live owner PID even if
      // the guarded operation runs longer than staleMs. Only reclaim when the owner PID has
      // exited, or when the lockfile content is corrupt/empty past the grace window.
      try {
        const st = statSync(lockPath);
        const content = readFileSync(lockPath, 'utf8').trim();
        const ownerPid = Number(content.split(':')[0]);
        const hasValidPid = Number.isInteger(ownerPid) && ownerPid > 0;
        const ownerDead = hasValidPid && !isPidAlive(ownerPid);
        const corruptPastGrace = !hasValidPid && Date.now() - st.mtimeMs > staleMs;
        if (ownerDead || corruptPastGrace) {
          try {
            unlinkSync(lockPath);
            continue;
          } catch {
            // Lost stale-cleanup race
          }
        }
      } catch {
        // Lock released concurrently
      }

      if (Date.now() >= deadline) {
        throw new N7ProtectedAccessError(
          'N7_PATH_RESERVATION_CONFLICT',
          `Timed out acquiring OS file lock "${lockPath}".`,
        );
      }
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
    }
  }

  try {
    return await fn();
  } finally {
    try {
      const current = readFileSync(lockPath, 'utf8').trim();
      if (current === token) {
        unlinkSync(lockPath);
      }
    } catch {
      // Ignore cleanup errors
    }
  }
}

export async function reservePathInProtocol(entry, options = {}) {
  const runtimeDir = options.runtimeDir ?? resolveRuntimeDir(options);
  const lockPath = path.join(runtimeDir, 'path-reservations.lock');
  const dataPath = path.join(runtimeDir, 'path-reservations.json');
  const canonicalPath = normalizeCanonicalPath(entry.path);

  return withOsFileLock(lockPath, async () => {
    const existing = readJsonFileSafeSync(dataPath);
    if (existing !== null && (typeof existing !== 'object' || !Array.isArray(existing.entries))) {
      throw new N7ProtectedAccessError(
        'N7_PROTECTED_PATH_ACCESS_DENIED',
        `Corrupt shared N7 path reservations "${dataPath}": expected an object with an entries array.`,
        { reservations_path: dataPath },
      );
    }
    const entries = existing ? existing.entries : [];

    for (const other of entries) {
      if (!other || typeof other.canonicalPath !== 'string') continue;
      if (other.ownerId === entry.ownerId && other.kind === entry.kind && other.canonicalPath === canonicalPath) {
        continue;
      }
      if (pathsOverlap(other.canonicalPath, canonicalPath)) {
        throw new N7ProtectedAccessError(
          'N7_PATH_RESERVATION_CONFLICT',
          `Path "${canonicalPath}" overlaps reserved ${other.kind} path "${other.canonicalPath}".`,
          { requested_path: canonicalPath, conflicting_entry: other },
        );
      }
    }

    const filtered = entries.filter(
      (e) => !(e && e.ownerId === entry.ownerId && e.kind === entry.kind),
    );
    const nextRecord = {
      ownerId: entry.ownerId,
      kind: entry.kind,
      canonicalPath,
      fileId: entry.fileId ?? null,
      storeId: typeof entry.storeId === 'string' && entry.storeId.length > 0 ? entry.storeId : null,
      updatedAt: new Date().toISOString(),
    };
    filtered.push(nextRecord);
    const tmpPath = `${dataPath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    await writeFileAsync(tmpPath, JSON.stringify({ version: 1, entries: filtered }, null, 2) + '\n', {
      encoding: 'utf8',
      mode: 0o600,
    });
    await renameAsync(tmpPath, dataPath);
    return nextRecord;
  });
}

/**
 * R11-P2-5: Reconciles orphaned reservations owned strictly by `storeId` (e.g., after a crash
 * between reserveWorkspaceDir and DB commit), without ever removing reservations belonging to
 * other stores/databases or non-matching reservation kinds (such as n7_protected).
 */
export async function reconcileStorePathReservations(storeId, kind, activeOwnerIds, options = {}) {
  if (typeof storeId !== 'string' || storeId.trim().length === 0) {
    return 0;
  }
  const runtimeDir = options.runtimeDir ?? resolveRuntimeDir(options);
  const lockPath = path.join(runtimeDir, 'path-reservations.lock');
  const dataPath = path.join(runtimeDir, 'path-reservations.json');
  const activeSet = new Set(activeOwnerIds ?? []);

  return withOsFileLock(lockPath, async () => {
    const existing = readJsonFileSafeSync(dataPath);
    if (existing === null) return 0;
    if (typeof existing !== 'object' || !Array.isArray(existing.entries)) {
      throw new N7ProtectedAccessError(
        'N7_PROTECTED_PATH_ACCESS_DENIED',
        `Corrupt shared N7 path reservations "${dataPath}": expected an object with an entries array.`,
        { reservations_path: dataPath },
      );
    }
    const before = existing.entries.length;
    const kept = existing.entries.filter((e) => {
      if (!e || e.kind !== kind) return true;
      if (e.storeId !== storeId) return true;
      return activeSet.has(e.ownerId);
    });
    const removed = before - kept.length;
    if (removed === 0) {
      return 0;
    }
    const tmpPath = `${dataPath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    await writeFileAsync(tmpPath, JSON.stringify({ version: 1, entries: kept }, null, 2) + '\n', {
      encoding: 'utf8',
      mode: 0o600,
    });
    await renameAsync(tmpPath, dataPath);
    return removed;
  });
}

export async function releasePathReservation(ownerId, kind, options = {}) {
  const runtimeDir = options.runtimeDir ?? resolveRuntimeDir(options);
  const lockPath = path.join(runtimeDir, 'path-reservations.lock');
  const dataPath = path.join(runtimeDir, 'path-reservations.json');

  return withOsFileLock(lockPath, async () => {
    const existing = readJsonFileSafeSync(dataPath);
    if (!existing || !Array.isArray(existing.entries)) return;
    const filtered = existing.entries.filter(
      (e) => !(e && e.ownerId === ownerId && (!kind || e.kind === kind)),
    );
    const tmpPath = `${dataPath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    await writeFileAsync(tmpPath, JSON.stringify({ version: 1, entries: filtered }, null, 2) + '\n', {
      encoding: 'utf8',
      mode: 0o600,
    });
    await renameAsync(tmpPath, dataPath);
  });
}

export function assertPathNotN7ProtectedSync(targetPath, options = {}) {
  const canonicalTarget = normalizeCanonicalPath(targetPath);
  const { paths, fileIds } = loadN7ProtectedIdentitiesSync(options);

  for (const protectedPath of paths) {
    if (pathsOverlap(canonicalTarget, protectedPath)) {
      throw new N7ProtectedAccessError(
        'N7_PROTECTED_PATH_ACCESS_DENIED',
        `Access denied: "${canonicalTarget}" is protected by N7 managed access policy.`,
        { target_path: canonicalTarget, protected_path: protectedPath },
      );
    }
  }

  try {
    const st = lstatSync(canonicalTarget, { bigint: true });
    if (st.isSymbolicLink() && !options.allowSymlink) {
      throw new N7ProtectedAccessError(
        'N7_SYMLINK_REJECTED',
        `Symlink access rejected for "${canonicalTarget}".`,
        { target_path: canonicalTarget },
      );
    }
    if (st.isFile()) {
      const fid = formatFileId(st);
      if (fileIds.has(fid)) {
        throw new N7ProtectedAccessError(
          'N7_PROTECTED_PATH_ACCESS_DENIED',
          `Access denied: inode "${fid}" of "${canonicalTarget}" aliases an N7 protected target.`,
          { target_path: canonicalTarget, file_id: fid },
        );
      }
    }
  } catch (err) {
    if (err instanceof N7ProtectedAccessError) throw err;
    if (err && err.code !== 'ENOENT') {
      throw err;
    }
  }

  return canonicalTarget;
}

export async function assertPathNotN7Protected(targetPath, options = {}) {
  return assertPathNotN7ProtectedSync(targetPath, options);
}

/**
 * Single-handle non-blocking O_NOFOLLOW read with fstat(bigint) inode verification against N7 identities.
 */
export function readUnprotectedFileWithIdentitySync(filePath, options = {}) {
  const resolved = path.resolve(String(filePath));
  const { paths, fileIds } = loadN7ProtectedIdentitiesSync(options);

  let canonicalPath;
  try {
    canonicalPath = realpathSync(resolved);
  } catch {
    canonicalPath = resolved;
  }

  for (const protectedPath of paths) {
    if (pathsOverlap(canonicalPath, protectedPath) || pathsOverlap(resolved, protectedPath)) {
      throw new N7ProtectedAccessError(
        'N7_PROTECTED_PATH_ACCESS_DENIED',
        `Read denied: "${canonicalPath}" matches N7 protected path.`,
        { target_path: canonicalPath },
      );
    }
  }

  let fd;
  try {
    fd = openSync(resolved, READ_OPEN_FLAGS);
  } catch (err) {
    if (err && err.code === 'ELOOP') {
      throw new N7ProtectedAccessError(
        'N7_SYMLINK_REJECTED',
        `Symlink rejected during single-handle open of "${resolved}".`,
        { target_path: resolved },
      );
    }
    throw err;
  }

  try {
    const st = fstatSync(fd, { bigint: true });
    if (!st.isFile()) {
      throw new N7ProtectedAccessError(
        'N7_SPECIAL_FILE_REJECTED',
        `Refused to read non-regular file "${resolved}".`,
        { target_path: resolved },
      );
    }
    const fileId = formatFileId(st);
    if (fileIds.has(fileId)) {
      throw new N7ProtectedAccessError(
        'N7_PROTECTED_PATH_ACCESS_DENIED',
        `Read denied: inode "${fileId}" of "${resolved}" aliases an N7 protected file.`,
        { target_path: canonicalPath, file_id: fileId },
      );
    }
    const content = readFileSync(fd);
    return {
      content,
      canonicalPath,
      fileId,
      size: Number(st.size),
      nlink: st.nlink,
    };
  } finally {
    closeSync(fd);
  }
}

async function readUnprotectedFileWithIdentityUnlocked(filePath, options = {}) {
  const resolved = path.resolve(String(filePath));
  const { paths, fileIds } = loadN7ProtectedIdentitiesSync(options);

  let canonicalPath;
  try {
    canonicalPath = await realpathAsync(resolved);
  } catch {
    canonicalPath = resolved;
  }

  for (const protectedPath of paths) {
    if (pathsOverlap(canonicalPath, protectedPath) || pathsOverlap(resolved, protectedPath)) {
      throw new N7ProtectedAccessError(
        'N7_PROTECTED_PATH_ACCESS_DENIED',
        `Read denied: "${canonicalPath}" matches N7 protected path.`,
        { target_path: canonicalPath },
      );
    }
  }

  let handle;
  try {
    handle = await openAsync(resolved, READ_OPEN_FLAGS);
  } catch (err) {
    if (err && err.code === 'ELOOP') {
      throw new N7ProtectedAccessError(
        'N7_SYMLINK_REJECTED',
        `Symlink rejected during single-handle open of "${resolved}".`,
        { target_path: resolved },
      );
    }
    throw err;
  }

  try {
    const st = await handle.stat({ bigint: true });
    if (!st.isFile()) {
      throw new N7ProtectedAccessError(
        'N7_SPECIAL_FILE_REJECTED',
        `Refused to read non-regular file "${resolved}".`,
        { target_path: resolved },
      );
    }
    const fileId = formatFileId(st);
    // Re-load identities after open+fstat so any concurrent N7 target reservation
    // that landed between initial path check and open() is still blocked fail-closed.
    const postOpen = loadN7ProtectedIdentitiesSync(options);
    for (const protectedPath of postOpen.paths) {
      if (pathsOverlap(canonicalPath, protectedPath) || pathsOverlap(resolved, protectedPath)) {
        throw new N7ProtectedAccessError(
          'N7_PROTECTED_PATH_ACCESS_DENIED',
          `Read denied: "${canonicalPath}" became N7-protected during read.`,
          { target_path: canonicalPath },
        );
      }
    }
    if (fileIds.has(fileId) || postOpen.fileIds.has(fileId)) {
      throw new N7ProtectedAccessError(
        'N7_PROTECTED_PATH_ACCESS_DENIED',
        `Read denied: inode "${fileId}" of "${resolved}" aliases an N7 protected file.`,
        { target_path: canonicalPath, file_id: fileId },
      );
    }
    const content = await handle.readFile();
    return {
      content,
      canonicalPath,
      fileId,
      size: Number(st.size),
      nlink: st.nlink,
    };
  } finally {
    await handle.close();
  }
}

export async function readUnprotectedFileWithIdentity(filePath, options = {}) {
  const runtimeDir = options.runtimeDir ?? resolveRuntimeDir(options);
  const sharedLockPath = path.join(runtimeDir, 'path-reservations.lock');
  const journalPath = resolveN7JournalPath(options);
  const journalLockPath = journalPath ? `${resolveN7IdentityRegistryPath(journalPath)}.lock` : null;

  return withOsFileLock(sharedLockPath, async () => {
    if (journalLockPath && journalLockPath !== sharedLockPath) {
      return withOsFileLock(journalLockPath, () =>
        readUnprotectedFileWithIdentityUnlocked(filePath, options),
      );
    }
    return readUnprotectedFileWithIdentityUnlocked(filePath, options);
  });
}

export async function readUnprotectedFile(filePath, options = {}) {
  const result = await readUnprotectedFileWithIdentity(filePath, options);
  return result.content;
}

/**
 * Revalidates that none of the recorded build input identities have since become N7-protected,
 * then reads the target snapshot asset via single-handle unprotected read and optionally commits
 * the response — all serialized under the shared path-reservations.lock (and journal lock when
 * configured) so concurrent N7 registrations cannot slip between input revalidation and delivery.
 */
export async function readUnprotectedFileWithInputRevalidation(
  filePath,
  buildInputIdentities = [],
  options = {},
  commitResponse = undefined,
) {
  const runtimeDir = options.runtimeDir ?? resolveRuntimeDir(options);
  const sharedLockPath = path.join(runtimeDir, 'path-reservations.lock');
  const journalPath = resolveN7JournalPath(options);
  const journalLockPath = journalPath ? `${resolveN7IdentityRegistryPath(journalPath)}.lock` : null;

  const executeLocked = async () => {
    const verified = await readUnprotectedFileWithIdentityUnlocked(filePath, options);
    const { paths, fileIds } = loadN7ProtectedIdentitiesSync(options);
    for (const input of buildInputIdentities) {
      if (!input) continue;
      if (typeof input.fileId === 'string' && fileIds.has(input.fileId)) {
        throw new N7ProtectedAccessError(
          'N7_PROTECTED_PATH_ACCESS_DENIED',
          `Snapshot serving denied: build input inode "${input.fileId}" is now N7-protected.`,
          { input },
        );
      }
      if (typeof input.canonicalPath === 'string') {
        for (const protectedPath of paths) {
          if (pathsOverlap(input.canonicalPath, protectedPath)) {
            throw new N7ProtectedAccessError(
              'N7_PROTECTED_PATH_ACCESS_DENIED',
              `Snapshot serving denied: build input "${input.canonicalPath}" overlaps N7 protected path.`,
              { input, protected_path: protectedPath },
            );
          }
        }
      }
    }
    if (typeof commitResponse === 'function') {
      await commitResponse(verified);
    }
    return verified;
  };

  return withOsFileLock(sharedLockPath, async () => {
    if (journalLockPath && journalLockPath !== sharedLockPath) {
      return withOsFileLock(journalLockPath, executeLocked);
    }
    return executeLocked();
  });
}

/**
 * Atomically writes an unprotected file using a sibling temp file + fsync + rename.
 * Rejects symlinks and N7-protected paths/inodes and holds the shared reservation lock
 * across the final protection check and atomic publication so an offline runner cannot
 * reserve the destination between staging and rename.
 */
export async function writeUnprotectedFileAtomically(targetPath, content, options = {}) {
  const resolved = path.resolve(String(targetPath));

  const verifyDestinationUnprotected = async () => {
    await assertPathNotN7Protected(resolved, options);
    try {
      const existingStat = await lstatAsync(resolved, { bigint: true });
      if (existingStat.isSymbolicLink()) {
        throw new N7ProtectedAccessError(
          'N7_SYMLINK_REJECTED',
          `Atomic write rejected: target "${resolved}" is a symbolic link.`,
        );
      }
      const { fileIds } = loadN7ProtectedIdentitiesSync(options);
      if (existingStat.isFile() && fileIds.has(formatFileId(existingStat))) {
        throw new N7ProtectedAccessError(
          'N7_PROTECTED_PATH_ACCESS_DENIED',
          `Atomic write rejected: target "${resolved}" aliases an N7 protected inode.`,
        );
      }
    } catch (err) {
      if (err instanceof N7ProtectedAccessError) throw err;
      if (!err || err.code !== 'ENOENT') throw err;
    }
  };

  // Fast fail before creating staging temp file
  await verifyDestinationUnprotected();

  const parentDir = path.dirname(resolved);
  await mkdirAsync(parentDir, { recursive: true });
  const tmpPath = path.join(
    parentDir,
    `.${path.basename(resolved)}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`,
  );

  const handle = await openAsync(
    tmpPath,
    fsConstants.O_CREAT | fsConstants.O_EXCL | fsConstants.O_WRONLY,
    options.mode ?? 0o644,
  );
  try {
    await handle.writeFile(content);
    await handle.sync();
  } catch (err) {
    await handle.close().catch(() => {});
    await unlinkAsync(tmpPath).catch(() => {});
    throw err;
  }
  await handle.close();

  const runtimeDir = options.runtimeDir ?? resolveRuntimeDir(options);
  const sharedLockPath = path.join(runtimeDir, 'path-reservations.lock');
  try {
    return await withOsFileLock(sharedLockPath, async () => {
      await verifyDestinationUnprotected();
      await renameAsync(tmpPath, resolved);
      return normalizeCanonicalPath(resolved);
    });
  } catch (err) {
    await unlinkAsync(tmpPath).catch(() => {});
    throw err;
  }
}

function sha256HexBuffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

/**
 * Non-overwriting workspace file publication with conflict backup protocol (T-158 D1 / 02-architecture.md#L98):
 * - Probes atomic hardlink capability inside `<workspaceRoot>/.my-researcher-backups/` BEFORE touching `targetPath`.
 * - Stages complete bytes into a sibling `tmpPath` + `fsync`, rechecks single-writer lease BEFORE publication.
 * - Serializes final N7 check, live pre-image revalidation, displacement rename, and atomic non-overwriting
 *   `link(tmpPath, targetPath)` under the shared `path-reservations.lock` (and journal lock when configured).
 * - Preserves external concurrent edits without silent overwrite or blind rollback.
 */
export async function publishUnprotectedWorkspaceFileSafely(input) {
  const {
    targetPath,
    workspaceRoot,
    relPath,
    commandId,
    content,
    expectedBeforeSha256 = null,
    verifyWriterLease = undefined,
    onBeforePublishStep = undefined,
    options = {},
  } = input;

  const resolvedTarget = path.resolve(String(targetPath));
  const resolvedRoot = path.resolve(String(workspaceRoot));
  const backupsDir = path.join(resolvedRoot, '.my-researcher-backups');
  const conflictsDir = path.join(resolvedRoot, '.my-researcher-conflicts');
  const safeCommandId = String(commandId).replace(/[^A-Za-z0-9_.-]/g, '_');

  const moveDisplacedToConflict = async (displacedPath) => {
    const normalizedRel = String(relPath).replace(/\\/g, '/').replace(/^\/+/, '');
    const conflictPath = path.join(conflictsDir, `${normalizedRel}.external-${safeCommandId}`);
    await mkdirAsync(path.dirname(conflictPath), { recursive: true });
    await renameAsync(displacedPath, conflictPath);
    return normalizeCanonicalPath(conflictPath);
  };

  const verifyDestinationUnprotected = async () => {
    await assertPathNotN7Protected(resolvedTarget, options);
    try {
      const existingStat = await lstatAsync(resolvedTarget, { bigint: true });
      if (existingStat.isSymbolicLink()) {
        throw new N7ProtectedAccessError(
          'N7_SYMLINK_REJECTED',
          `Atomic write rejected: target "${resolvedTarget}" is a symbolic link.`,
        );
      }
      const { fileIds } = loadN7ProtectedIdentitiesSync(options);
      if (existingStat.isFile() && fileIds.has(formatFileId(existingStat))) {
        throw new N7ProtectedAccessError(
          'N7_PROTECTED_PATH_ACCESS_DENIED',
          `Atomic write rejected: target "${resolvedTarget}" aliases an N7 protected inode.`,
        );
      }
    } catch (err) {
      if (err instanceof N7ProtectedAccessError) throw err;
      if (!err || err.code !== 'ENOENT') throw err;
    }
  };

  // (a) Probe hardlink support on the workspace filesystem BEFORE touching targetPath.
  await mkdirAsync(backupsDir, { recursive: true });
  const probeNonce = crypto.randomBytes(6).toString('hex');
  const probeA = path.join(backupsDir, `.hardlink-probe-${safeCommandId}-${probeNonce}.a`);
  const probeB = path.join(backupsDir, `.hardlink-probe-${safeCommandId}-${probeNonce}.b`);
  try {
    const probeHandle = await openAsync(
      probeA,
      fsConstants.O_CREAT | fsConstants.O_EXCL | fsConstants.O_WRONLY,
      0o600,
    );
    await probeHandle.close();
    await linkAsync(probeA, probeB);
  } catch (err) {
    const code = err && typeof err === 'object' && 'code' in err ? String(err.code) : '';
    if (['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'EXDEV', 'EACCES', 'EROFS'].includes(code)) {
      throw new N7ProtectedAccessError(
        'WORKSPACE_HARDLINK_UNSUPPORTED',
        `Workspace filesystem does not support atomic non-overwriting hardlinks (${code}); refusing write without modifying "${relPath}".`,
        { rel_path: relPath, fs_error_code: code },
      );
    }
    throw err;
  } finally {
    await unlinkAsync(probeB).catch(() => {});
    await unlinkAsync(probeA).catch(() => {});
  }

  // Fast-fail N7 check before staging sibling temp file
  await verifyDestinationUnprotected();

  // (2) Stage complete content into sibling tmpPath + fsync
  const parentDir = path.dirname(resolvedTarget);
  await mkdirAsync(parentDir, { recursive: true });
  const tmpPath = path.join(
    parentDir,
    `.${path.basename(resolvedTarget)}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`,
  );

  const tmpHandle = await openAsync(
    tmpPath,
    fsConstants.O_CREAT | fsConstants.O_EXCL | fsConstants.O_WRONLY,
    options.mode ?? 0o644,
  );
  try {
    await tmpHandle.writeFile(content);
    await tmpHandle.sync();
  } catch (err) {
    await tmpHandle.close().catch(() => {});
    await unlinkAsync(tmpPath).catch(() => {});
    throw err;
  }
  await tmpHandle.close();

  // Recheck live single-writer lease BEFORE publication (zero target mutation on lease loss)
  try {
    if (typeof verifyWriterLease === 'function') {
      await verifyWriterLease();
    }
    if (typeof onBeforePublishStep === 'function') {
      await onBeforePublishStep('before_lock');
    }
  } catch (err) {
    await unlinkAsync(tmpPath).catch(() => {});
    throw err;
  }

  const runtimeDir = options.runtimeDir ?? resolveRuntimeDir(options);
  const sharedLockPath = path.join(runtimeDir, 'path-reservations.lock');
  const journalPath = resolveN7JournalPath(options);
  const journalLockPath = journalPath ? `${resolveN7IdentityRegistryPath(journalPath)}.lock` : null;

  const publishLocked = async () => {
    await verifyDestinationUnprotected();

    // (b) New file creation: atomic non-overwriting link(tmpPath, targetPath) + unlink(tmpPath)
    if (expectedBeforeSha256 === null) {
      if (typeof onBeforePublishStep === 'function') {
        await onBeforePublishStep('before_rename');
      }
      // R15-P1-2: Re-verify live single-writer lease INSIDE the publication locks immediately
      // before the first filesystem mutation so a writer deposed while waiting for locks cannot mutate disk.
      if (typeof verifyWriterLease === 'function') {
        await verifyWriterLease();
      }
      try {
        await linkAsync(tmpPath, resolvedTarget);
      } catch (err) {
        if (err && err.code === 'EEXIST') {
          await unlinkAsync(tmpPath).catch(() => {});
          return {
            status: 'conflict',
            conflictKind: 'created_externally',
            conflictBackupPath: null,
            displacedBackupPath: null,
            canonicalPath: normalizeCanonicalPath(resolvedTarget),
          };
        }
        throw err;
      }
      await unlinkAsync(tmpPath).catch(() => {});
      return {
        status: 'published',
        conflictKind: null,
        conflictBackupPath: null,
        displacedBackupPath: null,
        canonicalPath: normalizeCanonicalPath(resolvedTarget),
      };
    }

    // (c) Overwrite existing file: re-read & check pre-image, displace via rename, publish via link
    let liveBefore;
    try {
      liveBefore = await readUnprotectedFileWithIdentityUnlocked(resolvedTarget, options);
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        await unlinkAsync(tmpPath).catch(() => {});
        return {
          status: 'conflict',
          conflictKind: 'modified_before_rename',
          conflictBackupPath: null,
          displacedBackupPath: null,
          canonicalPath: normalizeCanonicalPath(resolvedTarget),
        };
      }
      throw err;
    }

    const liveSha = sha256HexBuffer(liveBefore.content);
    if (liveSha !== expectedBeforeSha256) {
      await unlinkAsync(tmpPath).catch(() => {});
      return {
        status: 'conflict',
        conflictKind: 'modified_before_rename',
        conflictBackupPath: null,
        displacedBackupPath: null,
        canonicalPath: normalizeCanonicalPath(resolvedTarget),
      };
    }

    if (typeof onBeforePublishStep === 'function') {
      await onBeforePublishStep('before_rename');
    }

    // R15-P1-2: Re-verify live single-writer lease INSIDE the publication locks immediately
    // before the first filesystem mutation (`rename(targetPath, displacedPath)`).
    if (typeof verifyWriterLease === 'function') {
      await verifyWriterLease();
    }

    const displacedPath = path.join(backupsDir, `${safeCommandId}.displaced`);
    try {
      await renameAsync(resolvedTarget, displacedPath);
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        await unlinkAsync(tmpPath).catch(() => {});
        return {
          status: 'conflict',
          conflictKind: 'modified_before_rename',
          conflictBackupPath: null,
          displacedBackupPath: null,
          canonicalPath: normalizeCanonicalPath(resolvedTarget),
        };
      }
      throw err;
    }

    if (typeof onBeforePublishStep === 'function') {
      await onBeforePublishStep('after_rename');
    }

    try {
      await linkAsync(tmpPath, resolvedTarget);
    } catch (err) {
      if (err && err.code === 'EEXIST') {
        // External editor recreated targetPath between rename and link:
        // preserve external targetPath untouched and move displacedPath into conflicts dir!
        const conflictBackupPath = await moveDisplacedToConflict(displacedPath);
        await unlinkAsync(tmpPath).catch(() => {});
        return {
          status: 'conflict',
          conflictKind: 'recreated_during_publish',
          conflictBackupPath,
          displacedBackupPath: null,
          canonicalPath: normalizeCanonicalPath(resolvedTarget),
        };
      }
      // Best-effort non-overwriting restore on unexpected non-EEXIST error
      try {
        await linkAsync(displacedPath, resolvedTarget);
        await unlinkAsync(displacedPath).catch(() => {});
      } catch {
        // Leave displacedPath preserved in backups dir if restore cannot safely proceed
      }
      throw err;
    }

    await unlinkAsync(tmpPath).catch(() => {});
    if (typeof onBeforePublishStep === 'function') {
      await onBeforePublishStep('after_link');
    }

    // Verify displaced pre-image bytes through the unprotected single-handle guard
    const displacedRead = await readUnprotectedFileWithIdentityUnlocked(displacedPath, options);
    const displacedSha = sha256HexBuffer(displacedRead.content);
    if (displacedSha !== expectedBeforeSha256) {
      // External edit 1 landed between re-read and rename:
      // NEVER touch or roll back targetPath (a newer external edit 2 could already be there).
      // Move displacedPath to conflictsDir and report conflict so researcher can review.
      const conflictBackupPath = await moveDisplacedToConflict(displacedPath);
      return {
        status: 'conflict',
        conflictKind: 'displaced_mismatch',
        conflictBackupPath,
        displacedBackupPath: null,
        canonicalPath: normalizeCanonicalPath(resolvedTarget),
      };
    }

    // Keep displacedPath as a named recoverable backup inside .my-researcher-backups/
    return {
      status: 'published',
      conflictKind: null,
      conflictBackupPath: null,
      displacedBackupPath: normalizeCanonicalPath(displacedPath),
      canonicalPath: normalizeCanonicalPath(resolvedTarget),
    };
  };

  try {
    return await withOsFileLock(sharedLockPath, async () => {
      if (journalLockPath && journalLockPath !== sharedLockPath) {
        return withOsFileLock(journalLockPath, publishLocked);
      }
      return publishLocked();
    });
  } catch (err) {
    await unlinkAsync(tmpPath).catch(() => {});
    throw err;
  }
}

export function ensureDirPrivateSync(dirPath) {
  mkdirSync(dirPath, { recursive: true, mode: 0o700 });
  if (process.platform !== 'win32') {
    rawFs.chmodSync(dirPath, 0o700);
  }
  return normalizeCanonicalPath(dirPath);
}
