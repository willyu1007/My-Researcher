import { execFileSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import * as rawFs from 'node:fs';
import * as rawFsPromises from 'node:fs/promises';
import path from 'node:path';
import {
  resolveConfiguredLiteratureStorageRoot,
  resolveConfiguredN7JournalPath,
  resolveRuntimeDir,
} from './loopback-authority.mjs';

// Capture pristine fs bindings at load time so build-runner module/fs interception
// can never hijack or recurse into the N7 guard itself.
const fsConstants = rawFs.constants;
const openSync = rawFs.openSync.bind(rawFs);
const fstatSync = rawFs.fstatSync.bind(rawFs);
const readFileSync = rawFs.readFileSync.bind(rawFs);
const readSync = rawFs.readSync.bind(rawFs);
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
    const trailingSegments = [];
    let cursor = resolved;
    while (true) {
      const parent = path.dirname(cursor);
      if (parent === cursor) {
        return resolved;
      }
      trailingSegments.push(path.basename(cursor));
      cursor = parent;
      try {
        const realAncestor = realpathSync(cursor);
        return path.join(realAncestor, ...trailingSegments.reverse());
      } catch {
        // Walk up until the nearest existing ancestor resolves so symlinked
        // roots (e.g. macOS /var -> /private/var) canonicalize consistently
        // for multi-level non-existent paths.
      }
    }
  }
}

function normalizeForOverlapComparison(canonicalPath) {
  const trimmed = canonicalPath.replace(/[\\/]+$/, '') || path.parse(canonicalPath).root;
  return process.platform === 'darwin' || process.platform === 'win32'
    ? trimmed.toLowerCase()
    : trimmed;
}

const PATH_SEP_CODE = path.sep.charCodeAt(0);

function isNormalizedAncestor(ancestor, descendant) {
  if (!ancestor || descendant.length <= ancestor.length) return false;
  if (ancestor.charCodeAt(ancestor.length - 1) === PATH_SEP_CODE) {
    return descendant.startsWith(ancestor);
  }
  return (
    descendant.charCodeAt(ancestor.length) === PATH_SEP_CODE
    && descendant.startsWith(ancestor)
  );
}

function pathsOverlapNormalized(normA, normB) {
  if (normA === normB) return true;
  return isNormalizedAncestor(normA, normB) || isNormalizedAncestor(normB, normA);
}

export function pathsOverlap(pathA, pathB) {
  const normA = normalizeForOverlapComparison(normalizeCanonicalPath(pathA));
  const normB = normalizeForOverlapComparison(normalizeCanonicalPath(pathB));
  return pathsOverlapNormalized(normA, normB);
}

export function formatFileId(statObj) {
  return `${statObj.dev.toString()}:${statObj.ino.toString()}`;
}

export function resolveN7JournalPath(options = {}) {
  const raw = options.journalPath ?? resolveConfiguredN7JournalPath(options);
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
        if (entry && Array.isArray(entry.retiredFileIds)) {
          for (const retiredId of entry.retiredFileIds) {
            if (typeof retiredId === 'string' && retiredId.length > 0) {
              fileIds.add(retiredId);
            }
          }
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
        if (typeof entry.fileId === 'string' && entry.fileId.length > 0) {
          fileIds.add(entry.fileId);
        }
        if (Array.isArray(entry.retiredFileIds)) {
          for (const retiredId of entry.retiredFileIds) {
            if (typeof retiredId === 'string' && retiredId.length > 0) {
              fileIds.add(retiredId);
            }
          }
        }
        // R32-P1-1: Probe lstatSync first so non-existent historical paths skip multi-level
        // realpath parent walk-ups, while live files still canonicalize and capture current inode.
        const storedPath = path.resolve(entry.canonicalPath);
        try {
          const st = lstatSync(storedPath, { bigint: true });
          const canonicalEntryPath = normalizeCanonicalPath(storedPath);
          paths.add(canonicalEntryPath);
          if (st.isFile()) {
            fileIds.add(formatFileId(st));
          }
        } catch {
          paths.add(storedPath);
        }
      }
    }
  }

  return { paths, fileIds };
}

function collectRetiredFileIds(existingEntry, nextFileId) {
  const retired = new Set();
  if (existingEntry && Array.isArray(existingEntry.retiredFileIds)) {
    for (const fid of existingEntry.retiredFileIds) {
      if (typeof fid === 'string' && fid.length > 0) {
        retired.add(fid);
      }
    }
  }
  if (
    existingEntry
    && typeof existingEntry.fileId === 'string'
    && existingEntry.fileId.length > 0
    && nextFileId
    && existingEntry.fileId !== nextFileId
  ) {
    retired.add(existingEntry.fileId);
  }
  return Array.from(retired);
}

async function statFileIdSafe(targetPath) {
  try {
    const st = await statAsync(targetPath, { bigint: true });
    if (st.isFile()) {
      return formatFileId(st);
    }
  } catch {
    // Target may not exist on disk yet
  }
  return null;
}

function resolveDefaultLiteratureStorageRoot(options = {}) {
  return normalizeCanonicalPath(resolveConfiguredLiteratureStorageRoot(options));
}

async function publishSharedN7ProtectedIdentities(records, options = {}) {
  const runtimeDir = options.runtimeDir ?? resolveRuntimeDir(options);
  const lockPath = path.join(runtimeDir, 'path-reservations.lock');
  const dataPath = path.join(runtimeDir, 'path-reservations.json');
  const now = new Date().toISOString();

  await withOsFileLock(lockPath, async (lockLease) => {
    await mkdirAsync(path.dirname(dataPath), { recursive: true });
    const existing = readJsonFileSafeSync(dataPath);
    if (existing !== null && (typeof existing !== 'object' || !Array.isArray(existing.entries))) {
      throw new N7ProtectedAccessError(
        'N7_PROTECTED_PATH_ACCESS_DENIED',
        `Corrupt shared N7 path reservations "${dataPath}": expected an object with an entries array.`,
        { reservations_path: dataPath },
      );
    }
    const entries = (existing ? existing.entries : []).filter(
      (entry) => !isDeadEphemeralReservation(entry),
    );

    // R36-P1-1: Refuse registering any N7-managed target, journal, or identity registry inside
    // mutable literature storage roots (both active reservations and the configured default root)
    // or reserved static roots under the same shared reservation lock.
    const protectedExclusionRoots = new Set();
    for (const entry of entries) {
      if (
        entry
        && typeof entry.canonicalPath === 'string'
        && (entry.kind === 'literature_storage_root' || entry.kind === 'static_root')
      ) {
        protectedExclusionRoots.add(entry.canonicalPath);
      }
    }
    for (const extraRoot of options.storageRoots ?? []) {
      if (typeof extraRoot === 'string' && extraRoot.trim().length > 0) {
        protectedExclusionRoots.add(normalizeCanonicalPath(extraRoot));
      }
    }
    const defaultLitRoot = resolveDefaultLiteratureStorageRoot(options);
    if (defaultLitRoot) {
      protectedExclusionRoots.add(defaultLitRoot);
    }
    for (const item of records) {
      const canonicalTarget = normalizeCanonicalPath(item.canonicalPath);
      for (const rootPath of protectedExclusionRoots) {
        if (pathsOverlap(canonicalTarget, rootPath)) {
          throw new N7ProtectedAccessError(
            'N7_PATH_RESERVATION_CONFLICT',
            `N7-managed path "${canonicalTarget}" overlaps mutable literature storage or static root "${rootPath}".`,
            { target_path: canonicalTarget, conflicting_root: rootPath },
          );
        }
      }
    }

    for (const item of records) {
      const canonicalTarget = normalizeCanonicalPath(item.canonicalPath);
      const ownerId = `n7_identity:${canonicalTarget}`;
      const idx = entries.findIndex(
        (e) => e && e.kind === 'n7_protected' && e.canonicalPath === canonicalTarget,
      );
      const prevEntry = idx >= 0 ? entries[idx] : null;
      const nextFileId = item.fileId ?? (prevEntry?.fileId ?? null);
      // R16-P1-1: Retain prior protected fileIds across target replacements so surviving hardlinks
      // to replaced inodes remain denied by guarded reads until verified removed.
      const retiredFileIds = collectRetiredFileIds(prevEntry, nextFileId);
      const nextRecord = {
        ownerId,
        kind: 'n7_protected',
        canonicalPath: canonicalTarget,
        fileId: nextFileId,
        ...(retiredFileIds.length > 0 ? { retiredFileIds } : {}),
        updatedAt: now,
      };
      if (idx >= 0) {
        entries[idx] = nextRecord;
      } else {
        entries.push(nextRecord);
      }
    }
    const tmpPath = `${dataPath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    lockLease.assertAlive();
    await writeFileAsync(tmpPath, JSON.stringify({ version: 1, entries }, null, 2) + '\n', {
      encoding: 'utf8',
      mode: 0o600,
    });
    try {
      lockLease.assertAlive();
      await renameAsync(tmpPath, dataPath);
    } catch (err) {
      await unlinkAsync(tmpPath).catch(() => {});
      throw err;
    }
  });
}

/**
 * R36-P1-1: Atomically validates and records mutable literature storage roots in the shared
 * path-reservations registry under path-reservations.lock, rejecting any overlap with existing
 * N7-managed targets, journals, or identity registries before mutating reservations or settings.
 */
export async function syncLiteratureStorageRootReservations(ownerPrefix, roots, options = {}) {
  const normalizedPrefix =
    typeof ownerPrefix === 'string' && ownerPrefix.trim().length > 0
      ? ownerPrefix.trim()
      : 'literature_storage';
  const runtimeDir = options.runtimeDir ?? resolveRuntimeDir(options);
  const lockPath = path.join(runtimeDir, 'path-reservations.lock');
  const dataPath = path.join(runtimeDir, 'path-reservations.json');
  const normalizedRoots = [];
  const seen = new Set();
  for (const rawRoot of roots ?? []) {
    if (typeof rawRoot !== 'string' || rawRoot.trim().length === 0) continue;
    const canonical = normalizeCanonicalPath(rawRoot);
    if (!seen.has(canonical)) {
      seen.add(canonical);
      normalizedRoots.push(canonical);
    }
  }

  return withOsFileLock(lockPath, async (lockLease) => {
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
    const { paths: n7Paths } = loadN7ProtectedIdentitiesSync(options);
    for (const entry of entries) {
      if (entry && entry.kind === 'n7_protected' && typeof entry.canonicalPath === 'string') {
        n7Paths.add(entry.canonicalPath);
      }
    }

    for (const candidateRoot of normalizedRoots) {
      for (const protectedPath of n7Paths) {
        if (pathsOverlap(candidateRoot, protectedPath)) {
          throw new N7ProtectedAccessError(
            'N7_PATH_RESERVATION_CONFLICT',
            `Literature storage root "${candidateRoot}" overlaps N7-protected path "${protectedPath}".`,
            { requested_path: candidateRoot, protected_path: protectedPath },
          );
        }
      }
    }

    const prefixWithColon = `${normalizedPrefix}:`;
    const kept = entries.filter(
      (e) =>
        !isDeadEphemeralReservation(e)
        && !(
          e
          && e.kind === 'literature_storage_root'
          && typeof e.ownerId === 'string'
          && e.ownerId.startsWith(prefixWithColon)
        ),
    );
    const ephemeral =
      options.ephemeral === true
      || normalizedPrefix.startsWith('literature_storage:memory:')
      || normalizedPrefix.startsWith('memory:');
    const ownerPid =
      typeof options.ownerPid === 'number'
      && Number.isInteger(options.ownerPid)
      && options.ownerPid > 0
        ? options.ownerPid
        : (ephemeral ? process.pid : null);
    const now = new Date().toISOString();
    for (let idx = 0; idx < normalizedRoots.length; idx += 1) {
      const canonicalPath = normalizedRoots[idx];
      kept.push({
        ownerId: `${prefixWithColon}${idx}`,
        kind: 'literature_storage_root',
        canonicalPath,
        fileId: null,
        storeId: normalizedPrefix,
        ...(ephemeral ? { ephemeral: true, ownerPid } : {}),
        updatedAt: now,
      });
    }
    const tmpPath = `${dataPath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    lockLease.assertAlive();
    await writeFileAsync(tmpPath, JSON.stringify({ version: 1, entries: kept }, null, 2) + '\n', {
      encoding: 'utf8',
      mode: 0o600,
    });
    try {
      lockLease.assertAlive();
      await renameAsync(tmpPath, dataPath);
    } catch (err) {
      await unlinkAsync(tmpPath).catch(() => {});
      throw err;
    }
    return normalizedRoots;
  });
}

export async function registerN7ProtectedIdentity(targetPath, options = {}) {
  const journalPath = resolveN7JournalPath(options);
  if (!journalPath) {
    return null;
  }
  const canonicalTarget = normalizeCanonicalPath(targetPath);
  const registryPath = resolveN7IdentityRegistryPath(journalPath);
  if (options.staticRoots && options.staticRoots.length > 0) {
    assertPathOutsideStaticRoots(canonicalTarget, options.staticRoots);
    assertPathOutsideStaticRoots(journalPath, options.staticRoots);
    assertPathOutsideStaticRoots(registryPath, options.staticRoots);
  }

  const [fileId, journalFileId, registryFileId] = await Promise.all([
    statFileIdSafe(canonicalTarget),
    statFileIdSafe(journalPath),
    statFileIdSafe(registryPath),
  ]);

  // R32-P1-1: Publish the target AND the active N7 journal & sibling identity registry into the
  // shared cross-process reservation authority FIRST so any process using a different N7 journal
  // (desktop, literature pipeline, or another runner) protects the target AND audit files alike.
  await publishSharedN7ProtectedIdentities(
    [
      { canonicalPath: canonicalTarget, fileId },
      { canonicalPath: journalPath, fileId: journalFileId },
      { canonicalPath: registryPath, fileId: registryFileId },
    ],
    options,
  );

  const lockPath = `${registryPath}.lock`;
  const registered = await withOsFileLock(lockPath, async (lockLease) => {
    await mkdirAsync(path.dirname(registryPath), { recursive: true });
    const existing = readJsonFileSafeSync(registryPath) ?? { version: 1, entries: [] };
    const entries = Array.isArray(existing.entries) ? existing.entries : [];
    const now = new Date().toISOString();
    const idx = entries.findIndex((e) => e && e.canonicalPath === canonicalTarget);
    const prevEntry = idx >= 0 ? entries[idx] : null;
    const nextFileId = fileId ?? (prevEntry?.fileId ?? null);
    const retiredFileIds = collectRetiredFileIds(prevEntry, nextFileId);
    const nextEntry = {
      canonicalPath: canonicalTarget,
      fileId: nextFileId,
      ...(retiredFileIds.length > 0 ? { retiredFileIds } : {}),
      updatedAt: now,
    };
    if (idx >= 0) {
      entries[idx] = nextEntry;
    } else {
      entries.push(nextEntry);
    }
    const payload = JSON.stringify({ version: 1, entries }, null, 2) + '\n';
    const tmpPath = `${registryPath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    lockLease.assertAlive();
    await writeFileAsync(tmpPath, payload, { encoding: 'utf8', mode: 0o600 });
    try {
      lockLease.assertAlive();
      await renameAsync(tmpPath, registryPath);
    } catch (err) {
      await unlinkAsync(tmpPath).catch(() => {});
      throw err;
    }
    return nextEntry;
  });

  // Refresh the shared registry with the newly atomically-renamed registryPath (and journalPath)
  // fileIds so inode/hardlink aliasing of the audit files is blocked cross-process as well.
  const [postJournalFileId, postRegistryFileId] = await Promise.all([
    statFileIdSafe(journalPath),
    statFileIdSafe(registryPath),
  ]);
  if (postJournalFileId !== journalFileId || postRegistryFileId !== registryFileId) {
    await publishSharedN7ProtectedIdentities(
      [
        { canonicalPath: journalPath, fileId: postJournalFileId },
        { canonicalPath: registryPath, fileId: postRegistryFileId },
      ],
      options,
    );
  }
  return registered;
}

const POSIX_PERL_FLOCK_HELPER = `
use strict;
use warnings;
use Errno;
use Fcntl qw(:flock O_CREAT O_RDWR);
$| = 1;
my $nofollow = eval { Fcntl::O_NOFOLLOW() } || 0;
my $open_flags = O_CREAT | O_RDWR | $nofollow;
my %handles;
while (my $line = <STDIN>) {
  chomp $line;
  my ($op, $id, $hex) = split(/\\t/, $line, 3);
  if (!defined $op || !defined $id) {
    print "ERR\\t0\\tBAD_CMD\\n";
    next;
  }
  if ($op eq 'A') {
    my $path = pack('H*', defined $hex ? $hex : '');
    my $fh;
    if (!sysopen($fh, $path, $open_flags, 0600)) {
      my $err = "$!";
      $err =~ s/[\\r\\n\\t]+/ /g;
      print "ERR\\t$id\\t$err\\n";
      next;
    }
    if (!flock($fh, LOCK_EX | LOCK_NB)) {
      my $errno = int($!);
      my $err = "$!";
      close($fh);
      if ($!{EWOULDBLOCK} || $!{EAGAIN} || $errno == 35 || $errno == 11) {
        print "BUSY\\t$id\\n";
      } else {
        $err =~ s/[\\r\\n\\t]+/ /g;
        print "ERR\\t$id\\t$err\\n";
      }
      next;
    }
    my @fst = stat($fh);
    my @pst = stat($path);
    if (!@fst || !@pst || $fst[0] != $pst[0] || $fst[1] != $pst[1]) {
      close($fh);
      print "BUSY\\t$id\\n";
      next;
    }
    $handles{$id} = $fh;
    print "OK\\t$id\\n";
  } elsif ($op eq 'R') {
    my $fh = delete $handles{$id};
    if (defined $fh) {
      close($fh);
    }
    print "OK\\t$id\\n";
  } else {
    print "ERR\\t$id\\tUNKNOWN_OP\\n";
  }
}
`;

const POSIX_PYTHON_FLOCK_HELPER = `
import errno, fcntl, os, sys
open_flags = os.O_CREAT | os.O_RDWR | getattr(os, 'O_NOFOLLOW', 0)
handles = {}
for raw_line in sys.stdin:
    parts = raw_line.rstrip('\\r\\n').split('\\t', 2)
    if len(parts) < 2:
        sys.stdout.write('ERR\\t0\\tBAD_CMD\\n')
        sys.stdout.flush()
        continue
    op, req_id = parts[0], parts[1]
    if op == 'A':
        target = bytes.fromhex(parts[2] if len(parts) > 2 else '')
        try:
            fd = os.open(target, open_flags, 0o600)
        except OSError as exc:
            msg = str(exc).replace('\\t', ' ').replace('\\n', ' ').replace('\\r', ' ')
            sys.stdout.write(f'ERR\\t{req_id}\\t{msg}\\n')
            sys.stdout.flush()
            continue
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError as exc:
            os.close(fd)
            if exc.errno in (errno.EWOULDBLOCK, errno.EAGAIN):
                sys.stdout.write(f'BUSY\\t{req_id}\\n')
            else:
                msg = str(exc).replace('\\t', ' ').replace('\\n', ' ').replace('\\r', ' ')
                sys.stdout.write(f'ERR\\t{req_id}\\t{msg}\\n')
            sys.stdout.flush()
            continue
        try:
            fst = os.fstat(fd)
            pst = os.stat(target)
            if fst.st_dev != pst.st_dev or fst.st_ino != pst.st_ino:
                os.close(fd)
                sys.stdout.write(f'BUSY\\t{req_id}\\n')
                sys.stdout.flush()
                continue
        except OSError:
            os.close(fd)
            sys.stdout.write(f'BUSY\\t{req_id}\\n')
            sys.stdout.flush()
            continue
        handles[req_id] = fd
        sys.stdout.write(f'OK\\t{req_id}\\n')
        sys.stdout.flush()
    elif op == 'R':
        fd = handles.pop(req_id, None)
        if fd is not None:
            try:
                os.close(fd)
            except OSError:
                pass
        sys.stdout.write(f'OK\\t{req_id}\\n')
        sys.stdout.flush()
    else:
        sys.stdout.write(f'ERR\\t{req_id}\\tUNKNOWN_OP\\n')
        sys.stdout.flush()
`;

const WIN32_POWERSHELL_LOCK_HELPER = `
$ErrorActionPreference = 'Stop'
$handles = @{}
while ($null -ne ($line = [Console]::In.ReadLine())) {
  $parts = $line.Split([char]9, 3)
  if ($parts.Length -lt 2) {
    [Console]::Out.WriteLine("ERR\`t0\`tBAD_CMD")
    [Console]::Out.Flush()
    continue
  }
  $op = $parts[0]
  $id = $parts[1]
  if ($op -eq 'A') {
    $hex = if ($parts.Length -gt 2) { $parts[2] } else { '' }
    $bytes = New-Object byte[] ($hex.Length / 2)
    for ($i = 0; $i -lt $bytes.Length; $i++) {
      $bytes[$i] = [Convert]::ToByte($hex.Substring($i * 2, 2), 16)
    }
    $target = [System.Text.Encoding]::UTF8.GetString($bytes)
    try {
      $stream = [System.IO.File]::Open(
        $target,
        [System.IO.FileMode]::OpenOrCreate,
        [System.IO.FileAccess]::ReadWrite,
        [System.IO.FileShare]::None
      )
      $handles[$id] = $stream
      [Console]::Out.WriteLine("OK\`t$id")
    } catch [System.IO.IOException] {
      [Console]::Out.WriteLine("BUSY\`t$id")
    } catch {
      $msg = ($_.Exception.Message -replace "[\\r\\n\\t]+", " ")
      [Console]::Out.WriteLine("ERR\`t$id\`t$msg")
    }
    [Console]::Out.Flush()
  } elseif ($op -eq 'R') {
    if ($handles.ContainsKey($id)) {
      try { $handles[$id].Dispose() } catch {}
      $handles.Remove($id)
    }
    [Console]::Out.WriteLine("OK\`t$id")
    [Console]::Out.Flush()
  } else {
    [Console]::Out.WriteLine("ERR\`t$id\`tUNKNOWN_OP")
    [Console]::Out.Flush()
  }
}
`;

let activeKernelLockBroker = null;
let kernelLockExitHookRegistered = false;
const inProcessLockQueues = new Map();

function acquireInProcessLockSlot(canonicalLockPath, deadline) {
  let state = inProcessLockQueues.get(canonicalLockPath);
  if (!state) {
    state = { held: false, waiters: [] };
    inProcessLockQueues.set(canonicalLockPath, state);
  }
  if (!state.held) {
    state.held = true;
    return Promise.resolve();
  }
  const remainingMs = deadline - Date.now();
  if (remainingMs <= 0) {
    return Promise.reject(
      new N7ProtectedAccessError(
        'N7_PATH_RESERVATION_CONFLICT',
        `Timed out acquiring OS file lock "${canonicalLockPath}".`,
      ),
    );
  }
  return new Promise((resolve, reject) => {
    const waiter = { resolve, reject, timer: null, settled: false };
    waiter.timer = setTimeout(() => {
      if (waiter.settled) return;
      waiter.settled = true;
      const idx = state.waiters.indexOf(waiter);
      if (idx >= 0) state.waiters.splice(idx, 1);
      reject(
        new N7ProtectedAccessError(
          'N7_PATH_RESERVATION_CONFLICT',
          `Timed out acquiring OS file lock "${canonicalLockPath}".`,
        ),
      );
    }, remainingMs);
    state.waiters.push(waiter);
  });
}

function releaseInProcessLockSlot(canonicalLockPath) {
  const state = inProcessLockQueues.get(canonicalLockPath);
  if (!state) return;
  while (state.waiters.length > 0) {
    const next = state.waiters.shift();
    if (next && !next.settled) {
      next.settled = true;
      if (next.timer) clearTimeout(next.timer);
      next.resolve();
      return;
    }
  }
  state.held = false;
  inProcessLockQueues.delete(canonicalLockPath);
}

function resolveKernelLockWorkerSpec() {
  if (process.platform === 'win32') {
    return {
      command: 'powershell.exe',
      args: ['-NoProfile', '-NonInteractive', '-Command', WIN32_POWERSHELL_LOCK_HELPER],
    };
  }
  if (rawFs.existsSync('/usr/bin/perl')) {
    return { command: '/usr/bin/perl', args: ['-e', POSIX_PERL_FLOCK_HELPER] };
  }
  if (rawFs.existsSync('/usr/bin/python3')) {
    return { command: '/usr/bin/python3', args: ['-u', '-c', POSIX_PYTHON_FLOCK_HELPER] };
  }
  return { command: 'perl', args: ['-e', POSIX_PERL_FLOCK_HELPER] };
}

/**
 * Persistent crash-released OS kernel file-lock broker (R16-P1-2):
 * - Holds genuine OS-kernel exclusive file locks (POSIX flock(LOCK_EX|LOCK_NB) per open file
 *   description; Windows FileShare.None handles) without ever unlinking the lockfile path.
 * - On parent exit or SIGKILL, the helper's STDIN pipe hits EOF immediately, the helper exits,
 *   and the OS kernel atomically releases every held lock — eliminating stale-lock unlink races.
 */
function getKernelLockBroker() {
  if (activeKernelLockBroker && !activeKernelLockBroker.closed) {
    return activeKernelLockBroker;
  }

  const spec = resolveKernelLockWorkerSpec();
  const child = spawn(spec.command, spec.args, {
    stdio: ['pipe', 'pipe', 'ignore'],
    windowsHide: true,
  });

  const pending = new Map();
  const activeHolders = new Set();
  const abortController = new AbortController();
  let nextReqId = 1;
  let stdoutBuffer = '';
  let exitReason = null;

  const broker = {
    child,
    abortController,
    activeHolders,
    closed: false,
    getExitReason() {
      return exitReason;
    },
    isLockHeld(lockId) {
      return (
        !broker.closed
        && child.exitCode === null
        && child.signalCode === null
        && !child.killed
        && activeHolders.has(lockId)
      );
    },
    updateRefState() {
      if (broker.closed) return;
      if (pending.size > 0 || activeHolders.size > 0) {
        child.stdout.ref();
      } else {
        child.stdout.unref();
        child.stdin.unref();
        child.unref();
      }
    },
    send(op, reqId, payloadHex = '') {
      if (broker.closed) {
        return Promise.reject(
          new N7ProtectedAccessError(
            'N7_PATH_RESERVATION_CONFLICT',
            'OS kernel lock broker is closed.',
          ),
        );
      }
      return new Promise((resolve, reject) => {
        pending.set(reqId, { resolve, reject });
        broker.updateRefState();
        const line = op === 'A' ? `A\t${reqId}\t${payloadHex}\n` : `R\t${reqId}\n`;
        child.stdin.write(line, (writeErr) => {
          if (writeErr) {
            const entry = pending.get(reqId);
            if (entry) {
              pending.delete(reqId);
              broker.updateRefState();
              entry.reject(
                new N7ProtectedAccessError(
                  'N7_PATH_RESERVATION_CONFLICT',
                  `Failed to write to OS kernel lock broker: ${writeErr.message}`,
                ),
              );
            }
          }
        });
      });
    },
    nextId() {
      return String(nextReqId++);
    },
    dispose() {
      if (broker.closed) return;
      broker.closed = true;
      exitReason = exitReason ?? 'disposed';
      activeHolders.clear();
      if (!abortController.signal.aborted) {
        abortController.abort(
          new N7ProtectedAccessError(
            'N7_PATH_RESERVATION_CONFLICT',
            'OS kernel lock broker was disposed while lock was held.',
          ),
        );
      }
      if (activeKernelLockBroker === broker) {
        activeKernelLockBroker = null;
      }
      try {
        child.stdin.end();
      } catch {
        // Ignore
      }
      try {
        child.kill('SIGKILL');
      } catch {
        // Ignore
      }
    },
  };

  const failBroker = (reason) => {
    if (broker.closed) return;
    broker.closed = true;
    exitReason = reason;
    activeHolders.clear();
    const lossError = new N7ProtectedAccessError(
      'N7_PATH_RESERVATION_CONFLICT',
      `OS kernel lock broker terminated unexpectedly: ${reason}`,
    );
    if (!abortController.signal.aborted) {
      abortController.abort(lossError);
    }
    if (activeKernelLockBroker === broker) {
      activeKernelLockBroker = null;
    }
    for (const [, waiter] of pending) {
      waiter.reject(lossError);
    }
    pending.clear();
  };

  child.stdin.on('error', () => {
    // Handled by exit/error listeners
  });
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    stdoutBuffer += chunk;
    let nlIdx = stdoutBuffer.indexOf('\n');
    while (nlIdx >= 0) {
      const line = stdoutBuffer.slice(0, nlIdx).replace(/\r$/, '');
      stdoutBuffer = stdoutBuffer.slice(nlIdx + 1);
      if (line.length > 0) {
        const parts = line.split('\t');
        const status = parts[0] ?? 'ERR';
        const reqId = parts[1] ?? '';
        const detail = parts.slice(2).join('\t');
        const waiter = pending.get(reqId);
        if (waiter) {
          pending.delete(reqId);
          broker.updateRefState();
          waiter.resolve({ status, detail });
        }
      }
      nlIdx = stdoutBuffer.indexOf('\n');
    }
  });
  child.once('error', (err) => failBroker(err?.message ?? String(err)));
  child.once('exit', (code, signal) => failBroker(`code=${code} signal=${signal}`));

  broker.updateRefState();
  activeKernelLockBroker = broker;

  if (!kernelLockExitHookRegistered) {
    kernelLockExitHookRegistered = true;
    process.once('exit', () => {
      if (activeKernelLockBroker) {
        activeKernelLockBroker.dispose();
      }
    });
  }

  return broker;
}

/**
 * Cross-process crash-released OS kernel file lock (POSIX flock / Windows FileShare.None).
 * R17-P2-5: Monitors the lock helper's lifetime across the entire critical section — if the
 * helper exits while `fn` is awaiting I/O, `lockLease.signal` aborts immediately, `assertAlive()`
 * fails closed before any protected write can commit, and `withOsFileLock` rejects promptly.
 */
export async function withOsFileLock(lockPath, fn, options = {}) {
  const timeoutMs = options.timeoutMs ?? 5000;
  const retryDelayMs = options.retryDelayMs ?? 15;
  const deadline = Date.now() + timeoutMs;

  const resolvedLockPath = path.resolve(String(lockPath));
  await mkdirAsync(path.dirname(resolvedLockPath), { recursive: true });
  const canonicalLockPath = normalizeCanonicalPath(resolvedLockPath);
  const pathHex = Buffer.from(canonicalLockPath, 'utf8').toString('hex');

  await acquireInProcessLockSlot(canonicalLockPath, deadline);

  let broker = null;
  let lockId = null;

  try {
    while (lockId === null) {
      broker = getKernelLockBroker();
      const candidateId = broker.nextId();
      const reply = await broker.send('A', candidateId, pathHex);
      if (reply.status === 'OK') {
        lockId = candidateId;
        broker.activeHolders.add(lockId);
        broker.updateRefState();
        break;
      }
      if (reply.status === 'ERR') {
        throw new N7ProtectedAccessError(
          'N7_PATH_RESERVATION_CONFLICT',
          `Failed to acquire OS kernel file lock "${canonicalLockPath}": ${reply.detail || 'unknown error'}`,
        );
      }
      if (Date.now() >= deadline) {
        throw new N7ProtectedAccessError(
          'N7_PATH_RESERVATION_CONFLICT',
          `Timed out acquiring OS file lock "${canonicalLockPath}".`,
        );
      }
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
    }

    const heldBroker = broker;
    const heldLockId = lockId;
    const lockLease = {
      signal: heldBroker.abortController.signal,
      helperPid: typeof heldBroker.child.pid === 'number' ? heldBroker.child.pid : null,
      isAlive() {
        return heldBroker.isLockHeld(heldLockId);
      },
      assertAlive() {
        if (!heldBroker.isLockHeld(heldLockId)) {
          throw new N7ProtectedAccessError(
            'N7_PATH_RESERVATION_CONFLICT',
            `OS kernel file lock "${canonicalLockPath}" was lost because the lock helper exited (${heldBroker.getExitReason() ?? 'closed'}).`,
          );
        }
      },
    };

    let onLockLost = null;
    const lockLostPromise = new Promise((_, reject) => {
      const rejectLost = () => {
        reject(
          new N7ProtectedAccessError(
            'N7_PATH_RESERVATION_CONFLICT',
            `OS kernel file lock "${canonicalLockPath}" was lost because the lock helper exited (${heldBroker.getExitReason() ?? 'closed'}).`,
          ),
        );
      };
      if (heldBroker.abortController.signal.aborted) {
        rejectLost();
        return;
      }
      onLockLost = rejectLost;
      heldBroker.abortController.signal.addEventListener('abort', rejectLost, { once: true });
    });

    try {
      const callbackPromise = Promise.resolve().then(() => fn(lockLease));
      // Prevent unhandled rejection if lockLostPromise wins the race before callback settles.
      callbackPromise.catch(() => {});
      const result = await Promise.race([callbackPromise, lockLostPromise]);
      lockLease.assertAlive();
      return result;
    } finally {
      if (onLockLost) {
        heldBroker.abortController.signal.removeEventListener('abort', onLockLost);
      }
      heldBroker.activeHolders.delete(heldLockId);
      if (!heldBroker.closed) {
        await heldBroker.send('R', heldLockId).catch(() => {});
        heldBroker.updateRefState();
      }
    }
  } finally {
    releaseInProcessLockSlot(canonicalLockPath);
  }
}

function isPidAlive(pid) {
  if (typeof pid !== 'number' || !Number.isInteger(pid) || pid <= 0) {
    return true;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    if (err && err.code === 'ESRCH') {
      return false;
    }
    return true;
  }
}

/**
 * R33-P1-1: Ephemeral in-memory backend workspace_dir reservations carry the owning process PID.
 * Reclaim only ephemeral workspace_dir entries whose owning process is provably dead (ESRCH);
 * live in-memory owners, Prisma/persistent stores, and n7_protected/static_root entries are never touched.
 */
function isDeadEphemeralReservation(entry) {
  if (!entry || (entry.kind !== 'workspace_dir' && entry.kind !== 'literature_storage_root')) {
    return false;
  }
  const isEphemeral =
    entry.ephemeral === true
    || (typeof entry.storeId === 'string'
      && (entry.storeId.startsWith('memory:') || entry.storeId.startsWith('literature_storage:memory:')));
  if (!isEphemeral) {
    return false;
  }
  if (typeof entry.ownerPid !== 'number' || !Number.isInteger(entry.ownerPid) || entry.ownerPid <= 0) {
    return false;
  }
  return !isPidAlive(entry.ownerPid);
}

export async function reservePathInProtocol(entry, options = {}) {
  const runtimeDir = options.runtimeDir ?? resolveRuntimeDir(options);
  const lockPath = path.join(runtimeDir, 'path-reservations.lock');
  const dataPath = path.join(runtimeDir, 'path-reservations.json');
  const canonicalPath = normalizeCanonicalPath(entry.path);

  return withOsFileLock(lockPath, async (lockLease) => {
    const existing = readJsonFileSafeSync(dataPath);
    if (existing !== null && (typeof existing !== 'object' || !Array.isArray(existing.entries))) {
      throw new N7ProtectedAccessError(
        'N7_PROTECTED_PATH_ACCESS_DENIED',
        `Corrupt shared N7 path reservations "${dataPath}": expected an object with an entries array.`,
        { reservations_path: dataPath },
      );
    }
    const rawEntries = existing ? existing.entries : [];
    const entries = rawEntries.filter((other) => !isDeadEphemeralReservation(other));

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

    const prevEntry = entries.find(
      (e) => e && e.ownerId === entry.ownerId && e.kind === entry.kind,
    ) ?? null;
    const filtered = entries.filter(
      (e) => !(e && e.ownerId === entry.ownerId && e.kind === entry.kind),
    );
    const nextFileId = entry.fileId ?? (entry.kind === 'n7_protected' ? prevEntry?.fileId ?? null : null);
    const retiredFileIds =
      entry.kind === 'n7_protected' ? collectRetiredFileIds(prevEntry, nextFileId) : [];
    const storeId = typeof entry.storeId === 'string' && entry.storeId.length > 0 ? entry.storeId : null;
    const ephemeral =
      entry.kind === 'workspace_dir'
      && (entry.ephemeral === true || (typeof storeId === 'string' && storeId.startsWith('memory:')));
    const ownerPid =
      typeof entry.ownerPid === 'number' && Number.isInteger(entry.ownerPid) && entry.ownerPid > 0
        ? entry.ownerPid
        : (ephemeral ? process.pid : null);
    const nextRecord = {
      ownerId: entry.ownerId,
      kind: entry.kind,
      canonicalPath,
      fileId: nextFileId,
      ...(retiredFileIds.length > 0 ? { retiredFileIds } : {}),
      storeId,
      ...(ephemeral ? { ephemeral: true, ownerPid } : {}),
      updatedAt: new Date().toISOString(),
    };
    filtered.push(nextRecord);
    const tmpPath = `${dataPath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    lockLease.assertAlive();
    await writeFileAsync(tmpPath, JSON.stringify({ version: 1, entries: filtered }, null, 2) + '\n', {
      encoding: 'utf8',
      mode: 0o600,
    });
    try {
      lockLease.assertAlive();
      await renameAsync(tmpPath, dataPath);
    } catch (err) {
      await unlinkAsync(tmpPath).catch(() => {});
      throw err;
    }
    return nextRecord;
  });
}

/**
 * R11-P2-5 & R33-P1-1: Reconciles orphaned reservations owned strictly by `storeId` (e.g., after a
 * crash between reserveWorkspaceDir and DB commit), plus any dead-PID ephemeral memory-backend
 * workspace_dir reservations, without ever removing live or persistent reservations belonging to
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

  return withOsFileLock(lockPath, async (lockLease) => {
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
      if (isDeadEphemeralReservation(e)) return false;
      if (e.storeId !== storeId) return true;
      return activeSet.has(e.ownerId);
    });
    const removed = before - kept.length;
    if (removed === 0) {
      return 0;
    }
    const tmpPath = `${dataPath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    lockLease.assertAlive();
    await writeFileAsync(tmpPath, JSON.stringify({ version: 1, entries: kept }, null, 2) + '\n', {
      encoding: 'utf8',
      mode: 0o600,
    });
    try {
      lockLease.assertAlive();
      await renameAsync(tmpPath, dataPath);
    } catch (err) {
      await unlinkAsync(tmpPath).catch(() => {});
      throw err;
    }
    return removed;
  });
}

export async function releasePathReservation(ownerId, kind, options = {}) {
  const runtimeDir = options.runtimeDir ?? resolveRuntimeDir(options);
  const lockPath = path.join(runtimeDir, 'path-reservations.lock');
  const dataPath = path.join(runtimeDir, 'path-reservations.json');

  return withOsFileLock(lockPath, async (lockLease) => {
    const existing = readJsonFileSafeSync(dataPath);
    if (!existing || !Array.isArray(existing.entries)) return;
    const filtered = existing.entries.filter(
      (e) => !(e && e.ownerId === ownerId && (!kind || e.kind === kind)),
    );
    const tmpPath = `${dataPath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    lockLease.assertAlive();
    await writeFileAsync(tmpPath, JSON.stringify({ version: 1, entries: filtered }, null, 2) + '\n', {
      encoding: 'utf8',
      mode: 0o600,
    });
    try {
      lockLease.assertAlive();
      await renameAsync(tmpPath, dataPath);
    } catch (err) {
      await unlinkAsync(tmpPath).catch(() => {});
      throw err;
    }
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

function readBoundedFdPrefixSync(fd, maxBytes, fileSize) {
  const cap = Math.max(0, Math.floor(maxBytes));
  if (cap === 0) {
    return Buffer.alloc(0);
  }
  const targetBytes =
    typeof fileSize === 'number' && Number.isFinite(fileSize) && fileSize >= 0
      ? Math.min(cap, Math.floor(fileSize))
      : cap;
  if (targetBytes === 0) {
    return Buffer.alloc(0);
  }
  const buffer = Buffer.allocUnsafe(targetBytes);
  let offset = 0;
  while (offset < targetBytes) {
    const bytesRead = readSync(fd, buffer, offset, targetBytes - offset, offset);
    if (bytesRead <= 0) {
      break;
    }
    offset += bytesRead;
  }
  return offset === targetBytes ? buffer : buffer.subarray(0, offset);
}

async function readBoundedHandlePrefix(handle, maxBytes, fileSize) {
  const cap = Math.max(0, Math.floor(maxBytes));
  if (cap === 0) {
    return Buffer.alloc(0);
  }
  const targetBytes =
    typeof fileSize === 'number' && Number.isFinite(fileSize) && fileSize >= 0
      ? Math.min(cap, Math.floor(fileSize))
      : cap;
  if (targetBytes === 0) {
    return Buffer.alloc(0);
  }
  const buffer = Buffer.allocUnsafe(targetBytes);
  let offset = 0;
  while (offset < targetBytes) {
    const { bytesRead } = await handle.read(buffer, offset, targetBytes - offset, offset);
    if (bytesRead <= 0) {
      break;
    }
    offset += bytesRead;
  }
  return offset === targetBytes ? buffer : buffer.subarray(0, offset);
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

  const normCanonical = normalizeForOverlapComparison(canonicalPath);
  const normResolved = normalizeForOverlapComparison(resolved);
  for (const protectedPath of paths) {
    const normProtected = normalizeForOverlapComparison(protectedPath);
    if (
      pathsOverlapNormalized(normCanonical, normProtected)
      || pathsOverlapNormalized(normResolved, normProtected)
    ) {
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
    const fileSize = Number(st.size);
    const hasMaxBytes =
      typeof options.maxBytes === 'number'
      && Number.isFinite(options.maxBytes)
      && options.maxBytes >= 0;
    const content = hasMaxBytes
      ? readBoundedFdPrefixSync(fd, options.maxBytes, fileSize)
      : readFileSync(fd);
    return {
      content,
      canonicalPath,
      fileId,
      size: fileSize,
      nlink: st.nlink,
    };
  } finally {
    closeSync(fd);
  }
}

async function readUnprotectedFileWithIdentityUnlocked(filePath, options = {}) {
  const resolved = path.resolve(String(filePath));
  const { paths, fileIds } =
    options._locksHeld && options._preloadedIdentities
      ? options._preloadedIdentities
      : loadN7ProtectedIdentitiesSync(options);

  let canonicalPath;
  try {
    canonicalPath = await realpathAsync(resolved);
  } catch {
    canonicalPath = resolved;
  }

  const normCanonical = normalizeForOverlapComparison(canonicalPath);
  const normResolved = normalizeForOverlapComparison(resolved);
  for (const protectedPath of paths) {
    const normProtected = normalizeForOverlapComparison(protectedPath);
    if (
      pathsOverlapNormalized(normCanonical, normProtected)
      || pathsOverlapNormalized(normResolved, normProtected)
    ) {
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
    if (fileIds.has(fileId)) {
      throw new N7ProtectedAccessError(
        'N7_PROTECTED_PATH_ACCESS_DENIED',
        `Read denied: inode "${fileId}" of "${resolved}" aliases an N7 protected file.`,
        { target_path: canonicalPath, file_id: fileId },
      );
    }
    // Re-load identities after open+fstat only when called without the shared/journal locks held;
    // when _locksHeld is true, no concurrent writer can mutate path-reservations.json or the journal.
    if (!options._locksHeld) {
      const postOpen = loadN7ProtectedIdentitiesSync(options);
      for (const protectedPath of postOpen.paths) {
        const normProtected = normalizeForOverlapComparison(protectedPath);
        if (
          pathsOverlapNormalized(normCanonical, normProtected)
          || pathsOverlapNormalized(normResolved, normProtected)
        ) {
          throw new N7ProtectedAccessError(
            'N7_PROTECTED_PATH_ACCESS_DENIED',
            `Read denied: "${canonicalPath}" became N7-protected during read.`,
            { target_path: canonicalPath },
          );
        }
      }
      if (postOpen.fileIds.has(fileId)) {
        throw new N7ProtectedAccessError(
          'N7_PROTECTED_PATH_ACCESS_DENIED',
          `Read denied: inode "${fileId}" of "${resolved}" aliases an N7 protected file.`,
          { target_path: canonicalPath, file_id: fileId },
        );
      }
    }
    const fileSize = Number(st.size);
    const hasMaxBytes =
      typeof options.maxBytes === 'number'
      && Number.isFinite(options.maxBytes)
      && options.maxBytes >= 0;
    const content = hasMaxBytes
      ? await readBoundedHandlePrefix(handle, options.maxBytes, fileSize)
      : await handle.readFile();
    return {
      content,
      canonicalPath,
      fileId,
      size: fileSize,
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
  const lockOpts = typeof options.lockTimeoutMs === 'number' ? { timeoutMs: options.lockTimeoutMs } : undefined;
  const lockedReadOptions = { ...options, _locksHeld: true };

  return withOsFileLock(sharedLockPath, async () => {
    if (journalLockPath && journalLockPath !== sharedLockPath) {
      return withOsFileLock(journalLockPath, () =>
        readUnprotectedFileWithIdentityUnlocked(filePath, lockedReadOptions),
        lockOpts,
      );
    }
    return readUnprotectedFileWithIdentityUnlocked(filePath, lockedReadOptions);
  }, lockOpts);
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
  const lockOpts = typeof options.lockTimeoutMs === 'number' ? { timeoutMs: options.lockTimeoutMs } : undefined;

  const executeLocked = async (assertLocksAlive) => {
    assertLocksAlive();
    const identities = loadN7ProtectedIdentitiesSync(options);
    const { paths, fileIds } = identities;
    const verified = await readUnprotectedFileWithIdentityUnlocked(filePath, {
      ...options,
      _locksHeld: true,
      _preloadedIdentities: identities,
    });
    const normalizedProtectedPaths = Array.from(paths, (protectedPath) => ({
      protectedPath,
      normProtected: normalizeForOverlapComparison(protectedPath),
    }));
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
        const resolvedInput = path.resolve(input.canonicalPath);
        const normInputCanonical = normalizeForOverlapComparison(
          normalizeCanonicalPath(resolvedInput),
        );
        const normInputResolved = normalizeForOverlapComparison(resolvedInput);
        for (const { protectedPath, normProtected } of normalizedProtectedPaths) {
          if (
            pathsOverlapNormalized(normInputCanonical, normProtected)
            || pathsOverlapNormalized(normInputResolved, normProtected)
          ) {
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
      assertLocksAlive();
      await commitResponse(verified);
    }
    assertLocksAlive();
    return verified;
  };

  return withOsFileLock(sharedLockPath, async (sharedLease) => {
    if (journalLockPath && journalLockPath !== sharedLockPath) {
      return withOsFileLock(
        journalLockPath,
        (journalLease) =>
          executeLocked(() => {
            sharedLease.assertAlive();
            journalLease.assertAlive();
          }),
        lockOpts,
      );
    }
    return executeLocked(() => sharedLease.assertAlive());
  }, lockOpts);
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
    if (options.enforcePrivateAcl) {
      ensureFilePrivateSync(tmpPath, options.privateAclOptions);
    }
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
    return await withOsFileLock(sharedLockPath, async (lockLease) => {
      lockLease.assertAlive();
      await verifyDestinationUnprotected();
      lockLease.assertAlive();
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

  const publishLocked = async (assertLocksAlive) => {
    assertLocksAlive();
    await verifyDestinationUnprotected();

    // (b) New file creation: atomic non-overwriting link(tmpPath, targetPath) + unlink(tmpPath)
    if (expectedBeforeSha256 === null) {
      if (typeof onBeforePublishStep === 'function') {
        await onBeforePublishStep('before_rename');
      }
      // R15-P1-2 & R17-P2-5: Re-verify live single-writer lease AND OS kernel lock liveness
      // immediately before the first filesystem mutation so a deposed writer or lost lock helper
      // cannot mutate disk.
      if (typeof verifyWriterLease === 'function') {
        await verifyWriterLease();
      }
      assertLocksAlive();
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

    // R15-P1-2 & R17-P2-5: Re-verify live single-writer lease AND OS kernel lock liveness
    // immediately before the first filesystem mutation (`rename(targetPath, displacedPath)`).
    if (typeof verifyWriterLease === 'function') {
      await verifyWriterLease();
    }
    assertLocksAlive();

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
    assertLocksAlive();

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
    return await withOsFileLock(sharedLockPath, async (sharedLease) => {
      if (journalLockPath && journalLockPath !== sharedLockPath) {
        return withOsFileLock(journalLockPath, (journalLease) =>
          publishLocked(() => {
            sharedLease.assertAlive();
            journalLease.assertAlive();
          }),
        );
      }
      return publishLocked(() => sharedLease.assertAlive());
    });
  } catch (err) {
    await unlinkAsync(tmpPath).catch(() => {});
    throw err;
  }
}

const WINDOWS_SDDL_WELL_KNOWN_SIDS = {
  WD: 'S-1-1-0',
  CO: 'S-1-3-0',
  CG: 'S-1-3-1',
  OW: 'S-1-3-4',
  NU: 'S-1-5-2',
  IU: 'S-1-5-4',
  SU: 'S-1-5-6',
  AN: 'S-1-5-7',
  AU: 'S-1-5-11',
  RC: 'S-1-5-12',
  SY: 'S-1-5-18',
  LS: 'S-1-5-19',
  NS: 'S-1-5-20',
  BA: 'S-1-5-32-544',
  BU: 'S-1-5-32-545',
  DU: 'S-1-5-32-545',
  BG: 'S-1-5-32-546',
  PU: 'S-1-5-32-547',
  SO: 'S-1-5-32-549',
  PO: 'S-1-5-32-550',
  BO: 'S-1-5-32-551',
  RO: 'S-1-5-32-552',
  RD: 'S-1-5-32-555',
  AC: 'S-1-15-2-1',
};

function decodeWindowsSddlFile(buf) {
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return buf.subarray(2).toString('utf16le');
  }
  if (buf.length >= 2 && buf[1] === 0x00 && buf[0] !== 0x00) {
    return buf.toString('utf16le');
  }
  return buf.toString('utf8');
}

function parseWhoamiUserSid(output) {
  const match = String(output ?? '').match(/\b(S-1-[0-9-]+)\b/i);
  return match ? match[1].toUpperCase() : null;
}

/**
 * R34-P2-1: Verifies a canonical Windows SDDL string represents a protected (inheritance-disabled)
 * DACL that grants access exclusively to `currentUserSid` with zero extraneous Allow ACEs.
 */
export function verifyWindowsPrivateSddl(sddlText, currentUserSid) {
  const normalizedUserSid =
    typeof currentUserSid === 'string' && /^S-1-[0-9-]+$/i.test(currentUserSid.trim())
      ? currentUserSid.trim().toUpperCase()
      : null;
  if (!normalizedUserSid) {
    return {
      ok: false,
      reason: 'Missing or invalid current Windows user SID.',
      isProtected: false,
      hasCurrentUserAllow: false,
      extraneousPrincipals: [],
    };
  }
  const text = String(sddlText ?? '').trim();
  const daclIdx = text.indexOf('D:');
  if (daclIdx < 0) {
    return {
      ok: false,
      reason: 'Missing DACL section in Windows SDDL output.',
      isProtected: false,
      hasCurrentUserAllow: false,
      extraneousPrincipals: [],
    };
  }
  const afterDacl = text.slice(daclIdx + 2);
  const saclIdx = afterDacl.search(/S:/);
  const daclSection = (saclIdx >= 0 ? afterDacl.slice(0, saclIdx) : afterDacl).trim();
  const daclMatch = daclSection.match(/^([A-Z]*)((?:\([^)]*\))*)$/);
  if (!daclMatch) {
    return {
      ok: false,
      reason: `Malformed Windows DACL SDDL section "D:${daclSection}".`,
      isProtected: false,
      hasCurrentUserAllow: false,
      extraneousPrincipals: [],
    };
  }
  const daclFlags = daclMatch[1] ?? '';
  const isProtected = daclFlags.includes('P');
  const daclAcesText = daclMatch[2] ?? '';
  const aceMatches = daclAcesText.match(/\([^)]*\)/g) ?? [];

  let hasCurrentUserAllow = false;
  const extraneousPrincipals = [];

  for (const rawAce of aceMatches) {
    const inner = rawAce.slice(1, -1);
    const parts = inner.split(';');
    if (parts.length < 6) {
      return {
        ok: false,
        reason: `Malformed Windows SDDL ACE "${rawAce}".`,
        isProtected,
        hasCurrentUserAllow,
        extraneousPrincipals,
      };
    }
    const aceType = parts[0].trim().toUpperCase();
    const aceRights = parts[2].trim().toUpperCase();
    const accountRaw = parts[5].trim().toUpperCase();
    const resolvedSid = WINDOWS_SDDL_WELL_KNOWN_SIDS[accountRaw] ?? accountRaw;

    if (aceType === 'A' || aceType === 'OA' || aceType === 'XA') {
      if (resolvedSid === normalizedUserSid) {
        if (aceRights.length > 0) {
          hasCurrentUserAllow = true;
        }
      } else if (!extraneousPrincipals.includes(resolvedSid)) {
        extraneousPrincipals.push(resolvedSid);
      }
    }
  }

  if (!isProtected) {
    return {
      ok: false,
      reason: 'Windows DACL is not protected against parent directory ACL inheritance (missing D:P).',
      isProtected,
      hasCurrentUserAllow,
      extraneousPrincipals,
    };
  }
  if (!hasCurrentUserAllow) {
    return {
      ok: false,
      reason: `Windows DACL does not contain an Allow ACE for current user "${normalizedUserSid}".`,
      isProtected,
      hasCurrentUserAllow,
      extraneousPrincipals,
    };
  }
  if (extraneousPrincipals.length > 0) {
    return {
      ok: false,
      reason: `Windows DACL grants access to extraneous principals: ${extraneousPrincipals.join(', ')}.`,
      isProtected,
      hasCurrentUserAllow,
      extraneousPrincipals,
    };
  }
  return {
    ok: true,
    reason: null,
    isProtected,
    hasCurrentUserAllow,
    extraneousPrincipals,
  };
}

function readWindowsSddlForPathSync(targetPath, execFn) {
  const sddlTmpPath = path.join(
    path.dirname(targetPath),
    `.acl-verify-${process.pid}-${crypto.randomBytes(6).toString('hex')}.sddl`,
  );
  try {
    execFn('icacls', [targetPath, '/save', sddlTmpPath], {
      encoding: 'utf8',
      windowsHide: true,
    });
    const rawBuf = readFileSync(sddlTmpPath);
    const decoded = decodeWindowsSddlFile(rawBuf);
    const lines = decoded
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
    const sddlLine = lines.find((line) => line.includes('D:')) ?? '';
    return sddlLine;
  } finally {
    try {
      unlinkSync(sddlTmpPath);
    } catch {
      // Ignore cleanup failure
    }
  }
}

function enforceAndVerifyWindowsPrivateAclSync(targetPath, options = {}) {
  const isDirectory = options.isDirectory === true;
  const execFn = typeof options.execFileSync === 'function' ? options.execFileSync : execFileSync;

  let currentUserSid =
    typeof options.currentUserSid === 'string' && /^S-1-[0-9-]+$/i.test(options.currentUserSid.trim())
      ? options.currentUserSid.trim().toUpperCase()
      : null;

  if (!currentUserSid) {
    try {
      const whoamiOut = execFn('whoami', ['/user', '/fo', 'csv', '/nh'], {
        encoding: 'utf8',
        windowsHide: true,
      });
      currentUserSid = parseWhoamiUserSid(whoamiOut);
    } catch (err) {
      throw new N7ProtectedAccessError(
        'WINDOWS_ACL_VERIFICATION_FAILED',
        `Failed to resolve current Windows user SID before securing "${targetPath}": ${err instanceof Error ? err.message : String(err)}`,
        { target_path: targetPath },
      );
    }
  }

  if (!currentUserSid) {
    throw new N7ProtectedAccessError(
      'WINDOWS_ACL_VERIFICATION_FAILED',
      `Could not parse current Windows user SID before securing "${targetPath}".`,
      { target_path: targetPath },
    );
  }

  const grantSpec = isDirectory ? `*${currentUserSid}:(OI)(CI)F` : `*${currentUserSid}:F`;
  try {
    execFn('icacls', [targetPath, '/inheritance:r', '/grant:r', grantSpec], {
      encoding: 'utf8',
      windowsHide: true,
    });
  } catch (err) {
    throw new N7ProtectedAccessError(
      'WINDOWS_ACL_VERIFICATION_FAILED',
      `Failed to set private Windows ACL on "${targetPath}": ${err instanceof Error ? err.message : String(err)}`,
      { target_path: targetPath, user_sid: currentUserSid },
    );
  }

  let sddl = '';
  try {
    sddl = readWindowsSddlForPathSync(targetPath, execFn);
  } catch (err) {
    throw new N7ProtectedAccessError(
      'WINDOWS_ACL_VERIFICATION_FAILED',
      `Failed to read back Windows SDDL for "${targetPath}": ${err instanceof Error ? err.message : String(err)}`,
      { target_path: targetPath, user_sid: currentUserSid },
    );
  }

  let verdict = verifyWindowsPrivateSddl(sddl, currentUserSid);
  if (!verdict.ok && verdict.extraneousPrincipals.length > 0) {
    for (const extraSid of verdict.extraneousPrincipals) {
      if (!/^S-1-[0-9-]+$/i.test(extraSid)) {
        continue;
      }
      try {
        execFn('icacls', [targetPath, '/remove', `*${extraSid}`], {
          encoding: 'utf8',
          windowsHide: true,
        });
      } catch {
        // Re-verification below will fail closed if extraneous ACE remains.
      }
    }
    try {
      sddl = readWindowsSddlForPathSync(targetPath, execFn);
    } catch (err) {
      throw new N7ProtectedAccessError(
        'WINDOWS_ACL_VERIFICATION_FAILED',
        `Failed to re-verify Windows SDDL for "${targetPath}": ${err instanceof Error ? err.message : String(err)}`,
        { target_path: targetPath, user_sid: currentUserSid },
      );
    }
    verdict = verifyWindowsPrivateSddl(sddl, currentUserSid);
  }

  if (!verdict.ok) {
    throw new N7ProtectedAccessError(
      'WINDOWS_ACL_VERIFICATION_FAILED',
      `Refused private path "${targetPath}": ${verdict.reason}`,
      {
        target_path: targetPath,
        user_sid: currentUserSid,
        extraneous_principals: verdict.extraneousPrincipals,
      },
    );
  }
}

export function ensureFilePrivateSync(filePath, options = {}) {
  const canonicalPath = normalizeCanonicalPath(filePath);
  const platform = options.platform ?? process.platform;
  if (platform === 'win32') {
    enforceAndVerifyWindowsPrivateAclSync(canonicalPath, { ...options, isDirectory: false });
    return canonicalPath;
  }
  rawFs.chmodSync(canonicalPath, 0o600);
  const st = statSync(canonicalPath);
  if ((st.mode & 0o077) !== 0) {
    throw new N7ProtectedAccessError(
      'PRIVATE_ACL_VERIFICATION_FAILED',
      `Refused private file "${canonicalPath}": permissions ${(st.mode & 0o777).toString(8)} remain group/other accessible.`,
      { target_path: canonicalPath, mode: st.mode & 0o777 },
    );
  }
  return canonicalPath;
}

export function ensureDirPrivateSync(dirPath, options = {}) {
  mkdirSync(dirPath, { recursive: true, mode: 0o700 });
  const canonicalPath = normalizeCanonicalPath(dirPath);
  const platform = options.platform ?? process.platform;
  if (platform === 'win32') {
    enforceAndVerifyWindowsPrivateAclSync(canonicalPath, { ...options, isDirectory: true });
    return canonicalPath;
  }
  rawFs.chmodSync(canonicalPath, 0o700);
  const st = statSync(canonicalPath);
  if ((st.mode & 0o077) !== 0) {
    throw new N7ProtectedAccessError(
      'PRIVATE_ACL_VERIFICATION_FAILED',
      `Refused private directory "${canonicalPath}": permissions ${(st.mode & 0o777).toString(8)} remain group/other accessible.`,
      { target_path: canonicalPath, mode: st.mode & 0o777 },
    );
  }
  return canonicalPath;
}
