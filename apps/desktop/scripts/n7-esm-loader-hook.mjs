// Pure-ESM Node 20.12+ Module.register loader hook for guarded-renderer-build.mjs (R8-P1-5).
// Intercepts every file:// module load in the ESM loader thread via the shared N7 guard,
// records its canonicalPath + dev:ino fileId, and flushes all recorded identities to the
// main build thread before meta-<buildId>.json is published.

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  assertPathNotN7ProtectedSync,
  N7ProtectedAccessError,
  normalizeCanonicalPath,
  pathsOverlap,
  readUnprotectedFileWithIdentitySync,
} from '../../../packages/shared/src/research-lifecycle/n7-protected-access-guard.mjs';

const FORBIDDEN_PATH_PATTERNS = [
  /(?:^|[\\/])\.env(?:\.|$)/i,
  /desktop-privileged\.[^\\/]+\.token$/i,
  /\.identities\.json$/i,
  /(?:^|[\\/])\.git(?:[\\/]|$)/,
];

let config = null;
const recordedIdentities = new Map();

function isAllowed(canonicalPath) {
  if (!config) return false;
  for (const forbidden of FORBIDDEN_PATH_PATTERNS) {
    if (forbidden.test(canonicalPath)) return false;
  }
  return config.allowedSourceRoots.some((root) => {
    if (canonicalPath === root) return true;
    const rel = path.relative(root, canonicalPath);
    return rel.length > 0 && !rel.startsWith('..') && !path.isAbsolute(rel);
  });
}

export async function initialize(data) {
  config = data;
  if (config?.port) {
    config.port.on('message', (msg) => {
      if (msg && msg.type === 'flush') {
        config.port.postMessage({
          type: 'flushed',
          identities: Array.from(recordedIdentities.values()),
        });
      }
    });
  }
}

export async function load(url, context, nextLoad) {
  if (typeof url === 'string' && url.startsWith('file://') && config) {
    const filePath = fileURLToPath(url);
    const canonical = normalizeCanonicalPath(filePath);
    const guardOptions = { repoRoot: config.repoRoot, runtimeDir: config.runtimeDir };
    if (!pathsOverlap(canonical, config.canonicalSnapshotDir) && !isAllowed(canonical)) {
      assertPathNotN7ProtectedSync(canonical, guardOptions);
      throw new N7ProtectedAccessError(
        'N7_BUILD_UNGUARDED_OPEN_REJECTED',
        `Renderer ESM loader blocked read outside allowlisted source roots: "${canonical}".`,
      );
    }
    const verified = readUnprotectedFileWithIdentitySync(canonical, guardOptions);
    if (!pathsOverlap(canonical, config.canonicalSnapshotDir)) {
      recordedIdentities.set(verified.canonicalPath, {
        canonicalPath: verified.canonicalPath,
        fileId: verified.fileId,
      });
    }
    const ext = path.extname(filePath).toLowerCase();
    const fmt =
      context.format === 'module'
      || context.format === 'commonjs'
      || context.format === 'json'
        ? context.format
        : ext === '.mjs'
          ? 'module'
          : ext === '.cjs'
            ? 'commonjs'
            : ext === '.json'
              ? 'json'
              : null;
    if (fmt) {
      return {
        format: fmt,
        source: verified.content,
        shortCircuit: true,
      };
    }
  }
  return nextLoad(url, context);
}
