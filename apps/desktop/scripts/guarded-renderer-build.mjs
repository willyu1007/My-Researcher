#!/usr/bin/env node

// Pure-ESM guarded one-shot renderer snapshot builder (T-158 Phase 3).
// Deliberately imports the shared pure-ESM N7 guard via relative file URL
// before importing Vite/React plugins so no unverified package.json/source read occurs.

import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  assertPathOutsideStaticRoots,
  ensureDirPrivateSync,
  N7ProtectedAccessError,
  normalizeCanonicalPath,
  readUnprotectedFileWithIdentity,
  readUnprotectedFileWithIdentitySync,
  writeUnprotectedFileAtomically,
} from '../../../packages/shared/src/research-lifecycle/n7-protected-access-guard.mjs';
import { resolveRuntimeDir } from '../../../packages/shared/src/research-lifecycle/loopback-authority.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const desktopRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(desktopRoot, '../..');

const ALLOWED_SOURCE_ROOTS = [
  path.join(repoRoot, 'apps', 'desktop'),
  path.join(repoRoot, 'ui'),
  path.join(repoRoot, 'packages', 'shared'),
  path.join(repoRoot, 'node_modules'),
  path.join(repoRoot, 'tsconfig.json'),
  path.join(repoRoot, 'package.json'),
].map((p) => normalizeCanonicalPath(p));

const FORBIDDEN_PATH_PATTERNS = [
  /(?:^|[\\/])\.env(?:\.|$)/i,
  /desktop-privileged\.[^\\/]+\.token$/i,
  /\.identities\.json$/i,
  /(?:^|[\\/])\.git(?:[\\/]|$)/,
];

function parseArgs(argv) {
  const args = argv.slice(2);
  const opts = {
    outRoot: path.join(desktopRoot, 'dist', 'renderer'),
    buildId: `b_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
    buildTmpDir: null,
    keepCount: 3,
  };
  while (args.length > 0) {
    const token = args.shift();
    if (token === '--out-root') opts.outRoot = path.resolve(args.shift() ?? opts.outRoot);
    else if (token === '--build-id') opts.buildId = args.shift() ?? opts.buildId;
    else if (token === '--tmp-dir') opts.buildTmpDir = path.resolve(args.shift() ?? '');
    else if (token === '--keep') opts.keepCount = Math.max(1, Number(args.shift()) || 3);
  }
  return opts;
}

function isAllowedBuildInputPath(candidatePath) {
  const canonical = normalizeCanonicalPath(candidatePath);
  for (const forbidden of FORBIDDEN_PATH_PATTERNS) {
    if (forbidden.test(canonical)) {
      return false;
    }
  }
  return ALLOWED_SOURCE_ROOTS.some((root) => {
    if (canonical === root) return true;
    const rel = path.relative(root, canonical);
    return rel.length > 0 && !rel.startsWith('..') && !path.isAbsolute(rel);
  });
}

function recordIdentity(identityMap, result) {
  identityMap.set(result.canonicalPath, {
    canonicalPath: result.canonicalPath,
    fileId: result.fileId,
  });
}

function stripJsonComments(raw) {
  return raw
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
}

async function listSnapshotFiles(dir, prefix = '') {
  const out = [];
  const entries = await fsp.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...(await listSnapshotFiles(abs, rel)));
    } else if (entry.isFile()) {
      out.push(rel);
    }
  }
  return out.sort();
}

async function pruneOldSnapshots(outRoot, activeBuildId, keepCount) {
  const snapshotsRoot = path.join(outRoot, 'snapshots');
  let entries;
  try {
    entries = await fsp.readdir(snapshotsRoot, { withFileTypes: true });
  } catch {
    return;
  }
  const buildDirs = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const abs = path.join(snapshotsRoot, entry.name);
    const st = await fsp.stat(abs).catch(() => null);
    if (st) {
      buildDirs.push({ name: entry.name, abs, mtimeMs: st.mtimeMs });
    }
  }
  buildDirs.sort((a, b) => b.mtimeMs - a.mtimeMs);
  const kept = new Set([activeBuildId]);
  for (const dir of buildDirs) {
    if (kept.size < keepCount) {
      kept.add(dir.name);
      continue;
    }
    if (!kept.has(dir.name)) {
      await fsp.rm(dir.abs, { recursive: true, force: true }).catch(() => {});
      await fsp.rm(path.join(outRoot, `meta-${dir.name}.json`), { force: true }).catch(() => {});
    }
  }
}

async function main() {
  const options = parseArgs(process.argv);
  const runtimeDir = resolveRuntimeDir({ repoRoot });
  const buildInputIdentities = new Map();

  // Fail-closed: runtime dir must never be inside repoRoot or outRoot
  assertPathOutsideStaticRoots(runtimeDir, [repoRoot, options.outRoot]);

  // Verify and record core bootstrap manifests synchronously via single-handle N7 guard
  for (const bootstrapFile of [
    path.join(desktopRoot, 'package.json'),
    path.join(repoRoot, 'package.json'),
    path.join(repoRoot, 'packages', 'shared', 'package.json'),
    __filename,
    path.resolve(repoRoot, 'packages/shared/src/research-lifecycle/n7-protected-access-guard.mjs'),
  ]) {
    if (fs.existsSync(bootstrapFile)) {
      const verified = readUnprotectedFileWithIdentitySync(bootstrapFile);
      recordIdentity(buildInputIdentities, verified);
    }
  }

  // Isolate esbuild temp transfers inside private 0o700 user-owned directory outside repoRoot
  const buildTmpDir =
    options.buildTmpDir
    ?? path.join(runtimeDir, 'renderer-build-tmp', options.buildId);
  assertPathOutsideStaticRoots(buildTmpDir, [repoRoot, options.outRoot]);
  ensureDirPrivateSync(buildTmpDir);

  process.env.TMPDIR = buildTmpDir;
  process.env.TEMP = buildTmpDir;
  process.env.TMP = buildTmpDir;
  process.env.ESBUILD_WORKER_THREADS = '0';

  // Read & verify tsconfig.renderer.json via N7 guard (never let esbuild auto-discover unguarded files)
  const tsconfigPath = path.join(desktopRoot, 'tsconfig.renderer.json');
  const tsconfigRead = await readUnprotectedFileWithIdentity(tsconfigPath);
  recordIdentity(buildInputIdentities, tsconfigRead);
  const verifiedTsconfig = JSON.parse(stripJsonComments(tsconfigRead.content.toString('utf8')));

  const snapshotDir = path.join(options.outRoot, 'snapshots', options.buildId);
  await fsp.mkdir(snapshotDir, { recursive: true });

  const [{ build }, { default: react }] = await Promise.all([
    import('vite'),
    import('@vitejs/plugin-react'),
  ]);

  const verifiedSourceCache = new Map();
  const TEXT_SOURCE_EXTS = new Set([
    '.ts',
    '.tsx',
    '.js',
    '.jsx',
    '.mjs',
    '.cjs',
    '.mts',
    '.cts',
    '.json',
    '.css',
    '.html',
    '.svg',
  ]);

  async function readVerifiedSource(absPath) {
    const canonical = normalizeCanonicalPath(absPath);
    if (!isAllowedBuildInputPath(canonical)) {
      throw new N7ProtectedAccessError(
        'N7_BUILD_UNGUARDED_OPEN_REJECTED',
        `Renderer build blocked read outside allowlisted source roots: "${canonical}".`,
      );
    }
    const cached = verifiedSourceCache.get(canonical);
    if (cached) {
      return cached;
    }
    const verified = await readUnprotectedFileWithIdentity(canonical);
    recordIdentity(buildInputIdentities, verified);
    const entry = {
      canonicalPath: verified.canonicalPath,
      fileId: verified.fileId,
      text: verified.content.toString('utf8'),
    };
    verifiedSourceCache.set(canonical, entry);
    return entry;
  }

  /**
   * Recursively inlines local CSS `@import` directives using the single-handle N7 guard
   * so Vite's CSS processor never re-opens local stylesheets outside `buildInputIdentities`.
   */
  async function loadVerifiedCssWithInlinedImports(cssAbsPath, stack = new Set()) {
    const canonical = normalizeCanonicalPath(cssAbsPath);
    if (stack.has(canonical)) {
      return '';
    }
    stack.add(canonical);
    const entry = await readVerifiedSource(canonical);
    const importRegex =
      /^[ \t]*@import\s+(?:url\(\s*)?['"]([^'"]+)['"]\s*\)?(?:\s+layer\(\s*([^)]+?)\s*\))?\s*;/gm;
    const matches = [...entry.text.matchAll(importRegex)];
    if (matches.length === 0) {
      stack.delete(canonical);
      return entry.text;
    }
    let out = '';
    let cursor = 0;
    for (const match of matches) {
      const idx = match.index ?? 0;
      out += entry.text.slice(cursor, idx);
      const specifier = match[1];
      const layerName = match[2]?.trim() || null;
      if (specifier.startsWith('.') || specifier.startsWith('/')) {
        const importedAbs = path.resolve(path.dirname(canonical), specifier);
        const importedCss = await loadVerifiedCssWithInlinedImports(importedAbs, stack);
        out += layerName ? `@layer ${layerName} {\n${importedCss}\n}\n` : `${importedCss}\n`;
      } else {
        // Leave non-local/package imports untouched (or reject external URLs)
        if (/^https?:\/\//i.test(specifier)) {
          throw new N7ProtectedAccessError(
            'N7_BUILD_UNGUARDED_OPEN_REJECTED',
            `External remote CSS @import is forbidden in guarded renderer build: "${specifier}".`,
          );
        }
        out += match[0];
      }
      cursor = idx + match[0].length;
    }
    out += entry.text.slice(cursor);
    stack.delete(canonical);
    return out;
  }

  // Pre-read and pin index.html through the N7 guard BEFORE invoking Vite build
  const indexHtmlPath = normalizeCanonicalPath(path.join(desktopRoot, 'index.html'));
  const verifiedIndexHtml = await readVerifiedSource(indexHtmlPath);

  const n7GuardedReadPlugin = {
    name: 't158-n7-guarded-input-tracker',
    enforce: 'pre',
    async load(id) {
      const cleanId = id.split('?')[0].split('#')[0];
      if (!path.isAbsolute(cleanId) || cleanId.startsWith('\0')) {
        return null;
      }
      const ext = path.extname(cleanId).toLowerCase();
      if (cleanId === indexHtmlPath || ext === '.html') {
        const htmlEntry = await readVerifiedSource(cleanId);
        return htmlEntry.text;
      }
      if (ext === '.css') {
        return loadVerifiedCssWithInlinedImports(cleanId);
      }
      const entry = await readVerifiedSource(cleanId);
      if (TEXT_SOURCE_EXTS.has(ext)) {
        // Return the exact bytes verified under our single-handle N7 guard so Vite/Rollup
        // never re-opens the file from disk after identity capture.
        return entry.text;
      }
      return null;
    },
    transformIndexHtml: {
      order: 'pre',
      handler() {
        return verifiedIndexHtml.text;
      },
    },
  };

  await build({
    root: desktopRoot,
    base: './',
    configFile: false,
    envFile: false,
    publicDir: false,
    logLevel: 'warn',
    plugins: [n7GuardedReadPlugin, react()],
    resolve: {
      alias: {
        '@renderer': path.join(desktopRoot, 'src', 'renderer'),
      },
    },
    css: {
      postcss: {
        plugins: [],
      },
    },
    esbuild: {
      tsconfigRaw: JSON.stringify(verifiedTsconfig),
    },
    build: {
      outDir: snapshotDir,
      emptyOutDir: true,
      sourcemap: false,
      copyPublicDir: false,
      assetsInlineLimit: 0,
    },
  });

  const files = await listSnapshotFiles(snapshotDir);
  const metaPayload = {
    version: 1,
    buildId: options.buildId,
    builtAt: new Date().toISOString(),
    snapshotDir,
    files,
    buildInputIdentities: Array.from(buildInputIdentities.values()),
  };

  const metaPath = path.join(options.outRoot, `meta-${options.buildId}.json`);
  const pointerPath = path.join(options.outRoot, 'current.json');

  await writeUnprotectedFileAtomically(metaPath, JSON.stringify(metaPayload, null, 2) + '\n');
  await writeUnprotectedFileAtomically(
    pointerPath,
    JSON.stringify(
      {
        version: 1,
        buildId: options.buildId,
        builtAt: metaPayload.builtAt,
        metaFile: `meta-${options.buildId}.json`,
        snapshotRelDir: `snapshots/${options.buildId}`,
      },
      null,
      2,
    ) + '\n',
  );

  await pruneOldSnapshots(options.outRoot, options.buildId, options.keepCount);
  console.log(
    `[guarded-renderer-build] Published snapshot ${options.buildId} (${files.length} files, ${buildInputIdentities.size} verified inputs).`,
  );
}

main().catch((error) => {
  console.error(
    `[guarded-renderer-build] FAILED: ${error instanceof Error ? error.stack ?? error.message : String(error)}`,
  );
  process.exit(1);
});
