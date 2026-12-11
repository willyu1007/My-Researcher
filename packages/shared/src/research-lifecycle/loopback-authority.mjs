import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Capture pristine fs bindings at load time so guarded build runners that wrap
// process-level fs.readFileSync can never cause recursive interception on .env.local reads.
const rawExistsSync = fs.existsSync.bind(fs);
const rawReadFileSync = fs.readFileSync.bind(fs);

const DEFAULT_REPO_ROOT = (() => {
  const candidate = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
  return rawExistsSync(path.join(candidate, 'package.json')) ? candidate : undefined;
})();

/**
 * Normalizes a loopback host into a canonical triple shared by Fastify, Electron,
 * dev-server.mjs, and dev.mjs so pairing filenames and URLs never drift across IPv4/IPv6.
 */
export function normalizeLoopbackHost(rawHost) {
  const trimmed = String(rawHost ?? '').trim();
  const unwrapped =
    trimmed.startsWith('[') && trimmed.endsWith(']')
      ? trimmed.slice(1, -1).trim()
      : trimmed;
  const lowered = unwrapped.toLowerCase();

  if (lowered === 'localhost' || lowered === '127.0.0.1') {
    return {
      bindHost: '127.0.0.1',
      fileKey: '127.0.0.1',
      urlHost: '127.0.0.1',
    };
  }
  if (lowered === '::1') {
    return {
      bindHost: '::1',
      fileKey: 'ipv6-loopback',
      urlHost: '[::1]',
    };
  }

  const error = new Error(
    `Non-loopback host "${rawHost}" is forbidden in paper-workspace mode. Allowed hosts: 127.0.0.1, localhost, ::1, [::1].`,
  );
  error.code = 'NON_LOOPBACK_HOST_REJECTED';
  throw error;
}

export function isLoopbackRemoteAddress(remoteAddress) {
  if (typeof remoteAddress !== 'string' || remoteAddress.trim().length === 0) {
    return false;
  }
  const normalized = remoteAddress.trim().toLowerCase();
  return (
    normalized === '127.0.0.1'
    || normalized === '::1'
    || normalized === '::ffff:127.0.0.1'
  );
}

/**
 * Parses an HTTP Host / :authority header and verifies it matches one of the
 * allowed loopback hostnames and exact port numbers (DNS-rebinding defense).
 */
export function isAllowedLoopbackHttpAuthority(hostHeader, allowedPorts) {
  if (typeof hostHeader !== 'string' || hostHeader.trim().length === 0) {
    return false;
  }
  const trimmed = hostHeader.trim().toLowerCase();
  if (/[\s/@\\]/.test(trimmed)) {
    return false;
  }

  let hostname;
  let portStr;
  if (trimmed.startsWith('[')) {
    const closingIdx = trimmed.indexOf(']');
    if (closingIdx <= 1) {
      return false;
    }
    hostname = trimmed.slice(1, closingIdx);
    const remainder = trimmed.slice(closingIdx + 1);
    if (!remainder.startsWith(':')) {
      return false;
    }
    portStr = remainder.slice(1);
  } else {
    const colonIdx = trimmed.lastIndexOf(':');
    if (colonIdx <= 0 || trimmed.indexOf(':') !== colonIdx) {
      return false;
    }
    hostname = trimmed.slice(0, colonIdx);
    portStr = trimmed.slice(colonIdx + 1);
  }

  if (hostname !== '127.0.0.1' && hostname !== 'localhost' && hostname !== '::1') {
    return false;
  }
  if (!/^\d+$/.test(portStr)) {
    return false;
  }
  const port = Number(portStr);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    return false;
  }

  return allowedPorts.includes(port);
}

function readEnvLocalNonSecretValue(repoRoot, key) {
  if (!repoRoot) {
    return undefined;
  }
  const envLocalPath = path.join(repoRoot, '.env.local');
  try {
    const raw = rawReadFileSync(envLocalPath, 'utf8');
    for (const rawLine of raw.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) {
        continue;
      }
      const eqIdx = line.indexOf('=');
      if (eqIdx <= 0) {
        continue;
      }
      const candidateKey = line.slice(0, eqIdx).trim();
      if (candidateKey !== key) {
        continue;
      }
      let value = line.slice(eqIdx + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"'))
        || (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (value.length > 0) {
        return value;
      }
    }
  } catch {
    return undefined;
  }
  return undefined;
}

/**
 * Resolves a configured filesystem path independently of process.cwd() (R30-P2-3):
 * expands leading `~` / `~/` / `~\` against homeDir and anchors relative paths
 * consistently against repoRoot so backend, Electron, and dev-server never diverge.
 */
function resolveConfiguredFilesystemPath(rawPath, { homeDir, repoRoot }) {
  const trimmed = rawPath.trim();
  if (trimmed === '~') {
    return path.resolve(homeDir);
  }
  if (trimmed.startsWith('~/') || trimmed.startsWith('~\\')) {
    return path.resolve(path.join(homeDir, trimmed.slice(2)));
  }
  if (path.isAbsolute(trimmed)) {
    return path.resolve(trimmed);
  }
  return repoRoot ? path.resolve(repoRoot, trimmed) : path.resolve(trimmed);
}

/**
 * Single authority resolver for PAPER_ENGINEER_LOCAL_DATA_ROOT shared by Fastify,
 * Electron main.ts, dev-server.mjs, and guarded-renderer-build.mjs.
 */
export function resolveLocalDataRoot(options = {}) {
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  const homeDir = options.homeDir ?? os.homedir();
  const repoRoot = options.repoRoot === undefined ? DEFAULT_REPO_ROOT : options.repoRoot;

  const explicitEnv = typeof env.PAPER_ENGINEER_LOCAL_DATA_ROOT === 'string'
    ? env.PAPER_ENGINEER_LOCAL_DATA_ROOT.trim()
    : '';
  if (explicitEnv.length > 0) {
    return resolveConfiguredFilesystemPath(explicitEnv, { homeDir, repoRoot });
  }

  const fromEnvLocal = readEnvLocalNonSecretValue(repoRoot, 'PAPER_ENGINEER_LOCAL_DATA_ROOT');
  if (fromEnvLocal) {
    return resolveConfiguredFilesystemPath(fromEnvLocal, { homeDir, repoRoot });
  }

  if (platform === 'darwin') {
    return path.join(homeDir, 'Library', 'Application Support', 'My-Researcher');
  }
  if (platform === 'win32') {
    const localAppData = typeof env.LOCALAPPDATA === 'string' && env.LOCALAPPDATA.trim().length > 0
      ? env.LOCALAPPDATA.trim()
      : path.join(homeDir, 'AppData', 'Local');
    return path.join(localAppData, 'My-Researcher');
  }
  const xdgData = typeof env.XDG_DATA_HOME === 'string' && env.XDG_DATA_HOME.trim().length > 0
    ? env.XDG_DATA_HOME.trim()
    : path.join(homeDir, '.local', 'share');
  return path.join(xdgData, 'my-researcher');
}

export function resolveRuntimeDir(options = {}) {
  return path.join(resolveLocalDataRoot(options), 'runtime');
}

export function resolveDevSnapshotRoot(options = {}) {
  // Keep dev renderer snapshots outside runtimeDir so assertPathOutsideStaticRoots never rejects them.
  return path.join(resolveLocalDataRoot(options), 'dev-snapshots');
}

/**
 * Resolves the configured N7 managed access journal path without leaking unrelated .env.local
 * secrets into desktop renderer/preview processes (R26-P1-3).
 */
export function resolveConfiguredN7JournalPath(options = {}) {
  const env = options.env ?? process.env;
  const homeDir = options.homeDir ?? os.homedir();
  const repoRoot = options.repoRoot === undefined ? DEFAULT_REPO_ROOT : options.repoRoot;
  const explicitEnv =
    typeof env.N7_MANAGED_ACCESS_JOURNAL === 'string'
      ? env.N7_MANAGED_ACCESS_JOURNAL.trim()
      : '';
  if (explicitEnv.length > 0) {
    return resolveConfiguredFilesystemPath(explicitEnv, { homeDir, repoRoot });
  }
  if (env.NODE_ENV === 'test' && env.BACKEND_TEST_PRESERVE_REAL_ENV !== '1') {
    return null;
  }
  const fromEnvLocal = readEnvLocalNonSecretValue(repoRoot, 'N7_MANAGED_ACCESS_JOURNAL');
  if (!fromEnvLocal) {
    return null;
  }
  return resolveConfiguredFilesystemPath(fromEnvLocal, { homeDir, repoRoot });
}

const MACOS_DEV_DATA_VOLUME = '/Volumes/DataDisk';

/**
 * Single authority resolver for PAPER_ENGINEER_LOCAL_DATA_ROOT used by the literature
 * content-processing backend and the N7 guard so fresh-install isolation checks match
 * the backend's actual default literature storage root on every platform (R37-P1-2).
 */
export function resolveDefaultPaperEngineerDataRoot(options = {}) {
  const env = options.env ?? process.env;
  const homeDir = options.homeDir ?? os.homedir();
  const repoRoot = options.repoRoot === undefined ? DEFAULT_REPO_ROOT : options.repoRoot;
  const allowEnvLocal = !(env.NODE_ENV === 'test' && env.BACKEND_TEST_PRESERVE_REAL_ENV !== '1');

  const explicitEnv =
    typeof env.PAPER_ENGINEER_LOCAL_DATA_ROOT === 'string'
      ? env.PAPER_ENGINEER_LOCAL_DATA_ROOT.trim()
      : '';
  if (explicitEnv.length > 0) {
    return resolveConfiguredFilesystemPath(explicitEnv, { homeDir, repoRoot });
  }
  if (allowEnvLocal) {
    const fromEnvLocal = readEnvLocalNonSecretValue(repoRoot, 'PAPER_ENGINEER_LOCAL_DATA_ROOT');
    if (fromEnvLocal) {
      return resolveConfiguredFilesystemPath(fromEnvLocal, { homeDir, repoRoot });
    }
  }
  if (rawExistsSync(MACOS_DEV_DATA_VOLUME)) {
    return path.join(MACOS_DEV_DATA_VOLUME, 'Data', 'PaperEngineer');
  }
  const xdgDataHome =
    typeof env.XDG_DATA_HOME === 'string' && env.XDG_DATA_HOME.trim().length > 0
      ? resolveConfiguredFilesystemPath(env.XDG_DATA_HOME, { homeDir, repoRoot })
      : null;
  return path.join(xdgDataHome ?? path.join(homeDir, '.local', 'share'), 'paper-engineer');
}

export function resolveConfiguredLiteratureStorageRoot(options = {}) {
  const env = options.env ?? process.env;
  const homeDir = options.homeDir ?? os.homedir();
  const repoRoot = options.repoRoot === undefined ? DEFAULT_REPO_ROOT : options.repoRoot;
  const allowEnvLocal = !(env.NODE_ENV === 'test' && env.BACKEND_TEST_PRESERVE_REAL_ENV !== '1');

  const explicitEnv =
    typeof env.LITERATURE_CONTENT_PROCESSING_ROOT === 'string'
      ? env.LITERATURE_CONTENT_PROCESSING_ROOT.trim()
      : '';
  if (explicitEnv.length > 0) {
    return resolveConfiguredFilesystemPath(explicitEnv, { homeDir, repoRoot });
  }
  if (allowEnvLocal) {
    const fromEnvLocal = readEnvLocalNonSecretValue(repoRoot, 'LITERATURE_CONTENT_PROCESSING_ROOT');
    if (fromEnvLocal) {
      return resolveConfiguredFilesystemPath(fromEnvLocal, { homeDir, repoRoot });
    }
  }
  return path.join(resolveDefaultPaperEngineerDataRoot(options), 'literature-content-processing');
}

export function resolvePairingTokenFilePath(options) {
  const normalized = normalizeLoopbackHost(options.host);
  const port = Number(options.port);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error(`Invalid loopback port for pairing token file: ${String(options.port)}`);
  }
  return path.join(
    resolveRuntimeDir(options),
    `desktop-privileged.${normalized.fileKey}.${port}.token`,
  );
}

/**
 * Audited browser-readable GET/HEAD route patterns (zero DB materialization).
 * Shared between Fastify's onRequest browser guard and apps/desktop/scripts/dev-server.mjs.
 */
export const BROWSER_FALLBACK_READONLY_GET_PATTERNS = Object.freeze([
  /^\/health$/,
  /^\/paper-workspaces$/,
  /^\/paper-workspaces\/[^/]+$/,
  /^\/paper-workspaces\/[^/]+\/projection$/,
  /^\/paper-workspaces\/[^/]+\/materials$/,
  /^\/paper-workspaces\/[^/]+\/materials\/diff$/,
  /^\/paper-workspaces\/[^/]+\/threads$/,
  /^\/paper-workspaces\/[^/]+\/threads\/[^/]+\/snapshot$/,
  /^\/paper-workspaces\/[^/]+\/threads\/[^/]+\/events$/,
  /^\/paper-workspaces\/[^/]+\/proposals$/,
  /^\/paper-workspaces\/[^/]+\/commands$/,
  /^\/literature\/overview$/,
  /^\/literature\/catalog$/,
  /^\/literature\/[^/]+\/content-processing\/key-content-curation-bundle$/,
  /^\/title-cards\/[^/]+\/evidence-basket$/,
  /^\/topic-selection\/title-cards\/[^/]+\/state$/,
  /^\/topic-selection\/checkpoints\/[^/]+\/packet$/,
  /^\/topic-selection\/v1b\/workflow-runs\/[^/]+\/state$/,
  /^\/topic-selection\/v1b\/research-slice-option-sets\/[^/]+\/options$/,
  /^\/topic-selection\/v1c\/title-cards\/[^/]+\/promotion-gate-checks$/,
  /^\/topic-selection\/v1c\/promotion-gate-checks\/[^/]+$/,
  /^\/topic-selection\/v1c\/promotion-input-snapshots\/[^/]+$/,
  /^\/paper-projects\/[^/]+\/timeline$/,
  /^\/paper-projects\/[^/]+\/resource-metrics$/,
  /^\/paper-projects\/[^/]+\/artifact-bundle$/,
  /^\/paper-projects\/[^/]+\/literature$/,
  /^\/paper-writing\/projects$/,
  /^\/paper-writing\/projects\/[^/]+$/,
  /^\/paper-writing\/projects\/[^/]+\/knowledge$/,
  /^\/paper-writing\/projects\/[^/]+\/rounds$/,
  /^\/paper-writing\/projects\/[^/]+\/escalation$/,
]);

export function isAuditedBrowserReadonlyGetPath(pathname) {
  if (typeof pathname !== 'string') {
    return false;
  }
  const cleanPath = pathname.split('?')[0];
  return BROWSER_FALLBACK_READONLY_GET_PATTERNS.some((pattern) => pattern.test(cleanPath));
}
