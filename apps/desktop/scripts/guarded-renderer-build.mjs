#!/usr/bin/env node

// Pure-ESM guarded one-shot renderer snapshot builder (T-158 Phase 3).
// Deliberately imports the shared pure-ESM N7 guard via relative file URL
// before importing Vite/React plugins so no unverified package.json/source read occurs.

import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import Module from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { MessageChannel } from 'node:worker_threads';
import {
  assertPathNotN7ProtectedSync,
  assertPathOutsideStaticRoots,
  ensureDirPrivateSync,
  N7ProtectedAccessError,
  normalizeCanonicalPath,
  pathsOverlap,
  readUnprotectedFileWithIdentity,
  readUnprotectedFileWithIdentitySync,
  writeUnprotectedFileAtomically,
} from '../../../packages/shared/src/research-lifecycle/n7-protected-access-guard.mjs';
import { resolveRuntimeDir } from '../../../packages/shared/src/research-lifecycle/loopback-authority.mjs';

const rawWriteFileSync = fs.writeFileSync.bind(fs);
const rawReadFileSync = fs.readFileSync.bind(fs);
const rawReadFile = fs.readFile.bind(fs);
const rawFspReadFile = fsp.readFile.bind(fsp);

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

function createEnoentError(targetPath) {
  const err = new Error(`ENOENT: no such file or directory, open '${targetPath}'`);
  err.code = 'ENOENT';
  err.errno = -2;
  err.syscall = 'open';
  err.path = targetPath;
  return err;
}

function toFsPathString(pathArg) {
  if (typeof pathArg === 'string') return pathArg;
  if (Buffer.isBuffer(pathArg)) return pathArg.toString('utf8');
  if (pathArg instanceof URL && pathArg.protocol === 'file:') return fileURLToPath(pathArg);
  return null;
}

function applyReadFileEncoding(buffer, options) {
  const encoding = typeof options === 'string' ? options : options?.encoding;
  if (!encoding || encoding === 'buffer') {
    return buffer;
  }
  return buffer.toString(encoding);
}

function isWalkupProbeFile(absPath) {
  const base = path.basename(absPath);
  return (
    base === 'package.json'
    || base === 'tsconfig.json'
    || base === 'jsconfig.json'
    || base === 'postcss.config.js'
    || base === 'postcss.config.cjs'
    || base === 'postcss.config.mjs'
    || base === '.postcssrc'
    || base === '.postcssrc.json'
  );
}

function isTransientEsbuildTransferFile(canonicalPath, canonicalBuildTmpDir) {
  if (path.dirname(canonicalPath) !== canonicalBuildTmpDir) {
    return false;
  }
  return /^esbuild-[0-9a-f]{64}(\.code|\.map)?$/i.test(path.basename(canonicalPath));
}

function resolvePlatformEsbuildBinaryPath(requireFromScript) {
  const platformPkgMap = {
    'darwin-arm64': '@esbuild/darwin-arm64/bin/esbuild',
    'darwin-x64': '@esbuild/darwin-x64/bin/esbuild',
    'linux-x64': '@esbuild/linux-x64/bin/esbuild',
    'linux-arm64': '@esbuild/linux-arm64/bin/esbuild',
    'win32-x64': '@esbuild/win32-x64/esbuild.exe',
    'win32-arm64': '@esbuild/win32-arm64/esbuild.exe',
  };
  const key = `${process.platform}-${process.arch}`;
  const candidates = [];
  if (platformPkgMap[key]) {
    candidates.push(platformPkgMap[key]);
  }
  for (const specifier of candidates) {
    try {
      return requireFromScript.resolve(specifier);
    } catch {
      // Try next resolution path (e.g. nested inside vite/node_modules/esbuild)
    }
  }
  try {
    const vitePkg = requireFromScript.resolve('vite/package.json');
    const viteReq = Module.createRequire(vitePkg);
    const esbuildPkg = viteReq.resolve('esbuild/package.json');
    const esbuildReq = Module.createRequire(esbuildPkg);
    for (const specifier of candidates) {
      try {
        return esbuildReq.resolve(specifier);
      } catch {
        // Fallback below
      }
    }
  } catch {
    // Fallback below
  }
  return null;
}

async function main() {
  const options = parseArgs(process.argv);
  const runtimeDir = resolveRuntimeDir({ repoRoot });
  const guardOptions = { repoRoot, runtimeDir, lockTimeoutMs: 30_000 };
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
      const verified = readUnprotectedFileWithIdentitySync(bootstrapFile, guardOptions);
      recordIdentity(buildInputIdentities, verified);
    }
  }

  // Isolate esbuild temp transfers inside private 0o700 user-owned directory outside repoRoot
  const buildTmpDir =
    options.buildTmpDir
    ?? path.join(runtimeDir, 'renderer-build-tmp', options.buildId);
  assertPathOutsideStaticRoots(buildTmpDir, [repoRoot, options.outRoot]);
  ensureDirPrivateSync(buildTmpDir);
  const canonicalBuildTmpDir = normalizeCanonicalPath(buildTmpDir);

  process.env.TMPDIR = buildTmpDir;
  process.env.TEMP = buildTmpDir;
  process.env.TMP = buildTmpDir;
  process.env.ESBUILD_WORKER_THREADS = '0';

  const snapshotDir = path.join(options.outRoot, 'snapshots', options.buildId);
  await fsp.mkdir(snapshotDir, { recursive: true });
  const canonicalSnapshotDir = normalizeCanonicalPath(snapshotDir);

  function readVerifiedBuildInputSync(candidatePath) {
    const canonical = normalizeCanonicalPath(candidatePath);
    if (isTransientEsbuildTransferFile(canonical, canonicalBuildTmpDir)) {
      const verified = readUnprotectedFileWithIdentitySync(canonical, guardOptions);
      if (verified.nlink !== 1n) {
        throw new N7ProtectedAccessError(
          'N7_BUILD_UNGUARDED_OPEN_REJECTED',
          `Rejected hardlinked transient esbuild transfer file "${canonical}".`,
        );
      }
      return verified;
    }
    if (pathsOverlap(canonical, canonicalSnapshotDir)) {
      return readUnprotectedFileWithIdentitySync(canonical, guardOptions);
    }
    if (!isAllowedBuildInputPath(canonical)) {
      assertPathNotN7ProtectedSync(canonical, guardOptions);
      if (isWalkupProbeFile(canonical)) {
        throw createEnoentError(candidatePath);
      }
      throw new N7ProtectedAccessError(
        'N7_BUILD_UNGUARDED_OPEN_REJECTED',
        `Renderer build blocked read outside allowlisted source roots: "${canonical}".`,
      );
    }
    const verified = readUnprotectedFileWithIdentitySync(canonical, guardOptions);
    recordIdentity(buildInputIdentities, verified);
    return verified;
  }

  async function readVerifiedBuildInputAsync(candidatePath) {
    const canonical = normalizeCanonicalPath(candidatePath);
    if (isTransientEsbuildTransferFile(canonical, canonicalBuildTmpDir)) {
      const verified = await readUnprotectedFileWithIdentity(canonical, guardOptions);
      if (verified.nlink !== 1n) {
        throw new N7ProtectedAccessError(
          'N7_BUILD_UNGUARDED_OPEN_REJECTED',
          `Rejected hardlinked transient esbuild transfer file "${canonical}".`,
        );
      }
      return verified;
    }
    if (pathsOverlap(canonical, canonicalSnapshotDir)) {
      return readUnprotectedFileWithIdentity(canonical, guardOptions);
    }
    if (!isAllowedBuildInputPath(canonical)) {
      assertPathNotN7ProtectedSync(canonical, guardOptions);
      if (isWalkupProbeFile(canonical)) {
        throw createEnoentError(candidatePath);
      }
      throw new N7ProtectedAccessError(
        'N7_BUILD_UNGUARDED_OPEN_REJECTED',
        `Renderer build blocked read outside allowlisted source roots: "${canonical}".`,
      );
    }
    const verified = await readUnprotectedFileWithIdentity(canonical, guardOptions);
    recordIdentity(buildInputIdentities, verified);
    return verified;
  }

  // R7-P1-5: Install toolchain read guards (ESM/CJS loader hooks, verified esbuild binary staging,
  // verified native .node addon staging, and guarded node:fs reads) BEFORE importing Vite or plugins
  // so every toolchain module, manifest, binary, and asset is verified under the N7 guard and
  // recorded into buildInputIdentities.
  const requireFromScript = Module.createRequire(import.meta.url);

  // 1. Verify and stage the platform esbuild binary inside private buildTmpDir
  const esbuildBinPath = resolvePlatformEsbuildBinaryPath(requireFromScript);
  if (esbuildBinPath) {
    const verifiedEsbuild = readVerifiedBuildInputSync(esbuildBinPath);
    const stagedEsbuildPath = path.join(
      buildTmpDir,
      process.platform === 'win32' ? 'esbuild-bin.exe' : 'esbuild-bin',
    );
    rawWriteFileSync(stagedEsbuildPath, verifiedEsbuild.content, { mode: 0o700 });
    process.env.ESBUILD_BINARY_PATH = stagedEsbuildPath;
  }

  // 2. Wrap CJS Module._extensions so .js/.json/.node modules consume single-handle verified bytes
  const moduleExtensions = Module._extensions;
  if (moduleExtensions) {
    moduleExtensions['.js'] = function guardedCjsJs(mod, filename) {
      const verified = readVerifiedBuildInputSync(filename);
      mod._compile(verified.content.toString('utf8'), filename);
    };
    moduleExtensions['.json'] = function guardedCjsJson(mod, filename) {
      const verified = readVerifiedBuildInputSync(filename);
      mod.exports = JSON.parse(verified.content.toString('utf8'));
    };
    moduleExtensions['.node'] = function guardedCjsNode(mod, filename) {
      const verified = readVerifiedBuildInputSync(filename);
      const digest = crypto.createHash('sha256').update(verified.content).digest('hex').slice(0, 16);
      const stagedAddon = path.join(buildTmpDir, `${digest}.node`);
      if (!fs.existsSync(stagedAddon)) {
        rawWriteFileSync(stagedAddon, verified.content, { mode: 0o700 });
      }
      process.dlopen(mod, stagedAddon);
    };
  }

  // 3. Install ESM/CJS single-handle load hook before dynamically importing vite & plugins.
  // R8-P1-5: Require an active ESM load guard (Module.registerHooks on Node >= 22.15/23.5+,
  // or Module.register + MessageChannel on Node >= 20.12); fail closed if neither exists!
  let flushRegisteredLoaderIdentities = null;
  if (typeof Module.registerHooks === 'function') {
    Module.registerHooks({
      load(url, context, nextLoad) {
        if (typeof url === 'string' && url.startsWith('file://')) {
          const filePath = fileURLToPath(url);
          const verified = readVerifiedBuildInputSync(filePath);
          const fmt =
            context.format === 'module'
            || context.format === 'commonjs'
            || context.format === 'json'
              ? context.format
              : path.extname(filePath).toLowerCase() === '.mjs'
                ? 'module'
                : path.extname(filePath).toLowerCase() === '.cjs'
                  ? 'commonjs'
                  : path.extname(filePath).toLowerCase() === '.json'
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
      },
    });
  } else if (typeof Module.register === 'function') {
    const loaderHookPath = path.join(__dirname, 'n7-esm-loader-hook.mjs');
    readVerifiedBuildInputSync(loaderHookPath);
    const { port1, port2 } = new MessageChannel();
    port1.unref();
    Module.register(pathToFileURL(loaderHookPath).href, {
      parentURL: import.meta.url,
      data: {
        port: port2,
        repoRoot,
        runtimeDir,
        canonicalSnapshotDir,
        allowedSourceRoots: ALLOWED_SOURCE_ROOTS,
      },
      transferList: [port2],
    });
    flushRegisteredLoaderIdentities = () =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error('Timed out flushing N7 ESM loader identities.')),
          5000,
        );
        port1.once('message', (msg) => {
          clearTimeout(timer);
          if (msg && msg.type === 'flushed' && Array.isArray(msg.identities)) {
            for (const entry of msg.identities) {
              if (entry && typeof entry.canonicalPath === 'string' && typeof entry.fileId === 'string') {
                buildInputIdentities.set(entry.canonicalPath, entry);
              }
            }
          }
          port1.close();
          resolve();
        });
        port1.postMessage({ type: 'flush' });
      });
  } else {
    throw new N7ProtectedAccessError(
      'N7_BUILD_UNGUARDED_OPEN_REJECTED',
      `Node runtime ${process.version} provides neither Module.registerHooks nor Module.register; refusing unguarded renderer build (Node >= 20.12 required).`,
    );
  }

  // 4. Route process-level fs.readFileSync / fs.readFile / fsp.readFile through single-handle N7 guard
  fs.readFileSync = function guardedReadFileSync(pathOrFd, readOpts) {
    const strPath = toFsPathString(pathOrFd);
    if (strPath === null) {
      return rawReadFileSync(pathOrFd, readOpts);
    }
    const verified = readVerifiedBuildInputSync(strPath);
    return applyReadFileEncoding(verified.content, readOpts);
  };

  fs.readFile = function guardedReadFile(pathOrFd, optsOrCb, maybeCb) {
    const strPath = toFsPathString(pathOrFd);
    if (strPath === null) {
      return typeof maybeCb === 'function'
        ? rawReadFile(pathOrFd, optsOrCb, maybeCb)
        : rawReadFile(pathOrFd, optsOrCb);
    }
    const cb = typeof optsOrCb === 'function' ? optsOrCb : maybeCb;
    const readOpts = typeof optsOrCb === 'function' ? undefined : optsOrCb;
    readVerifiedBuildInputAsync(strPath).then(
      (verified) => cb(null, applyReadFileEncoding(verified.content, readOpts)),
      (err) => cb(err),
    );
  };

  fsp.readFile = async function guardedFspReadFile(pathOrHandle, readOpts) {
    const strPath = toFsPathString(pathOrHandle);
    if (strPath === null) {
      return rawFspReadFile(pathOrHandle, readOpts);
    }
    const verified = await readVerifiedBuildInputAsync(strPath);
    return applyReadFileEncoding(verified.content, readOpts);
  };

  if (typeof Module.syncBuiltinESMExports === 'function') {
    Module.syncBuiltinESMExports();
  }

  // Read & verify tsconfig.renderer.json via N7 guard (never let esbuild auto-discover unguarded files)
  const tsconfigPath = path.join(desktopRoot, 'tsconfig.renderer.json');
  const tsconfigRead = await readUnprotectedFileWithIdentity(tsconfigPath, guardOptions);
  recordIdentity(buildInputIdentities, tsconfigRead);
  const verifiedTsconfig = JSON.parse(stripJsonComments(tsconfigRead.content.toString('utf8')));

  // Explicitly pre-verify vite and @vitejs/plugin-react manifests and entry points before import
  for (const pkgName of ['vite', '@vitejs/plugin-react']) {
    for (const specifier of [`${pkgName}/package.json`, pkgName]) {
      try {
        readVerifiedBuildInputSync(requireFromScript.resolve(specifier));
      } catch {
        // ESM-only entries will be loaded and verified through Module.registerHooks + guarded fs
      }
    }
  }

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

  const inFlightVerifiedReads = new Map();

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
    const existingInFlight = inFlightVerifiedReads.get(canonical);
    if (existingInFlight) {
      return existingInFlight;
    }
    const pending = (async () => {
      const verified = await readUnprotectedFileWithIdentity(canonical, guardOptions);
      recordIdentity(buildInputIdentities, verified);
      const entry = {
        canonicalPath: verified.canonicalPath,
        fileId: verified.fileId,
        buffer: verified.content,
        text: verified.content.toString('utf8'),
      };
      verifiedSourceCache.set(canonical, entry);
      return entry;
    })().finally(() => {
      inFlightVerifiedReads.delete(canonical);
    });
    inFlightVerifiedReads.set(canonical, pending);
    return pending;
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
      const query = id.includes('?') ? id.slice(id.indexOf('?') + 1).split('#')[0] : '';
      const queryParams = new URLSearchParams(query);
      if (queryParams.has('raw')) {
        const entry = await readVerifiedSource(cleanId);
        return `export default ${JSON.stringify(entry.text)};`;
      }
      if (cleanId === indexHtmlPath || ext === '.html') {
        const htmlEntry = await readVerifiedSource(cleanId);
        return htmlEntry.text;
      }
      if (ext === '.css' && !queryParams.has('url')) {
        return loadVerifiedCssWithInlinedImports(cleanId);
      }
      const entry = await readVerifiedSource(cleanId);
      if (TEXT_SOURCE_EXTS.has(ext) && !queryParams.has('url')) {
        // Return the exact bytes verified under our single-handle N7 guard so Vite/Rollup
        // never re-opens the file from disk after identity capture.
        return entry.text;
      }
      // R7-P1-5: Binary/static assets (or ?url imports) MUST consume the exact verified in-memory
      // Buffer via Rollup's emitFile instead of returning null for Vite to re-open from disk.
      const refId = this.emitFile({
        type: 'asset',
        name: path.basename(cleanId),
        source: entry.buffer,
      });
      return `export default import.meta.ROLLUP_FILE_URL_${refId};`;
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
    // R18-P2-2: Pin emitted JS/CSS/asset URLs to this snapshot's buildId so concurrent rebuilds
    // never cause HTML served from snapshot A to request assets against snapshot B.
    base: `/__build/${options.buildId}/`,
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

  if (flushRegisteredLoaderIdentities) {
    await flushRegisteredLoaderIdentities();
  }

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

  await writeUnprotectedFileAtomically(
    metaPath,
    JSON.stringify(metaPayload, null, 2) + '\n',
    guardOptions,
  );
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
    guardOptions,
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
