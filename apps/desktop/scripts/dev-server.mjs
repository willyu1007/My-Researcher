#!/usr/bin/env node

// Controlled loopback-only HTTP snapshot server + fail-closed audited API proxy (T-158 Phase 3).
// Replaces Vite's exposed dev HTTP server:
//  - Strict single-port bind on 127.0.0.1:<DESKTOP_DEV_PORT> (never silently drifts)
//  - Enforces exact HTTP Host authority (DNS-rebinding defense)
//  - Serves ONLY active guarded snapshot assets via readUnprotectedFileWithInputRevalidation (blocks .map)
//  - Strips inbound x-desktop-privileged-token before proxying audited routes to Fastify
//  - In --watch mode, watches parent directories (immune to macOS atomic-save inode drift)

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  isAllowedLoopbackHttpAuthority,
  isAuditedBrowserReadonlyGetPath,
  isLoopbackRemoteAddress,
  normalizeLoopbackHost,
  resolveDevSnapshotRoot,
  resolveRuntimeDir,
} from '../../../packages/shared/src/research-lifecycle/loopback-authority.mjs';
import {
  readUnprotectedFileWithInputRevalidation,
} from '../../../packages/shared/src/research-lifecycle/n7-protected-access-guard.mjs';
import { runGuardedRendererBuild } from './build-renderer.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const desktopRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(desktopRoot, '../..');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
};

const BROWSER_PROXY_ALLOWED_POST_PATTERNS = [
  /^\/paper-workspaces\/[^/]+\/threads\/[^/]+\/turns$/,
  /^\/paper-workspaces\/[^/]+\/threads\/[^/]+\/interrupt$/,
];

function parseCliArgs(argv) {
  const args = argv.slice(2);
  const opts = {
    watch: args.includes('--watch'),
    prod: args.includes('--prod'),
    port: Number(process.env.DESKTOP_DEV_PORT ?? '5173') || 5173,
    backendBaseUrl:
      process.env.DESKTOP_BACKEND_BASE_URL ?? process.env.VITE_API_BASE_URL ?? 'http://127.0.0.1:3000',
    snapshotRoot: args.includes('--prod')
      ? path.join(desktopRoot, 'dist', 'renderer')
      : path.resolve(
          process.env.DESKTOP_SNAPSHOT_ROOT ?? resolveDevSnapshotRoot({ repoRoot }),
        ),
  };
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--port' && args[i + 1]) opts.port = Number(args[i + 1]);
    if (args[i] === '--snapshot-root' && args[i + 1]) {
      opts.snapshotRoot = path.resolve(args[i + 1]);
    }
    if (args[i] === '--backend-url' && args[i + 1]) opts.backendBaseUrl = args[i + 1];
  }
  return opts;
}

const BUILD_PINNED_ASSET_RE = /^\/__build\/([A-Za-z0-9_.-]+)\/(.+)$/;

async function readActiveSnapshotMeta(snapshotRoot) {
  const pointerRaw = await fsp.readFile(path.join(snapshotRoot, 'current.json'), 'utf8');
  const pointer = JSON.parse(pointerRaw);
  const metaRaw = await fsp.readFile(path.join(snapshotRoot, pointer.metaFile), 'utf8');
  return JSON.parse(metaRaw);
}

async function readBuildSnapshotMeta(snapshotRoot, buildId) {
  if (!/^[A-Za-z0-9_.-]+$/.test(buildId) || buildId.includes('..')) {
    return null;
  }
  const metaPath = path.join(snapshotRoot, `meta-${buildId}.json`);
  try {
    const metaRaw = await fsp.readFile(metaPath, 'utf8');
    return JSON.parse(metaRaw);
  } catch (err) {
    if (err && err.code === 'ENOENT') return null;
    throw err;
  }
}

function isApiPath(pathname) {
  return (
    pathname === '/health'
    || pathname.startsWith('/paper-workspaces')
    || pathname.startsWith('/literature')
    || pathname.startsWith('/title-cards')
    || pathname.startsWith('/topic-selection')
    || pathname.startsWith('/paper-projects')
    || pathname.startsWith('/paper-implementation')
    || pathname.startsWith('/experiment-foundation')
    || pathname.startsWith('/settings')
    || pathname.startsWith('/topics')
    || pathname.startsWith('/auto-pull')
  );
}

function proxyApiRequest(req, res, backendUrl, activeProxyCleanups) {
  const target = new URL(req.url || '/', backendUrl);
  const normalized = normalizeLoopbackHost(target.hostname);
  const port = Number(target.port || '80');
  const pathname = target.pathname;
  const method = (req.method || 'GET').toUpperCase();

  const allowedGet =
    (method === 'GET' || method === 'HEAD') && isAuditedBrowserReadonlyGetPath(pathname);
  const allowedPost =
    method === 'POST' && BROWSER_PROXY_ALLOWED_POST_PATTERNS.some((re) => re.test(pathname));

  if (!allowedGet && !allowedPost) {
    res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(
      JSON.stringify({
        error: {
          code: 'FORBIDDEN',
          message: `Browser fallback dev proxy rejected ${method} ${pathname}.`,
        },
      }),
    );
    return;
  }

  // Strip inbound x-desktop-privileged-token unconditionally so browser fallback can NEVER escalate
  const outboundHeaders = {};
  for (const [key, value] of Object.entries(req.headers)) {
    const lower = key.toLowerCase();
    if (lower === 'x-desktop-privileged-token' || lower === 'connection') {
      continue;
    }
    if (value !== undefined) {
      outboundHeaders[key] = value;
    }
  }
  outboundHeaders.host = `${normalized.urlHost}:${port}`;

  const abortDownstream = (err) => {
    if (res.destroyed || res.writableEnded) {
      return;
    }
    if (!res.headersSent) {
      res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          error: {
            code: 'BAD_GATEWAY',
            message: err ? `Backend proxy error: ${err.message}` : 'Backend upstream closed unexpectedly.',
          },
        }),
      );
    } else {
      // R13-P2-3: Close/destroy downstream browser response once headers are sent so EventSource
      // reconnects immediately and partially delivered turn responses do not hang indefinitely.
      res.destroy(err);
    }
  };

  const proxyReq = http.request(
    {
      hostname: normalized.bindHost,
      port,
      method,
      path: `${target.pathname}${target.search}`,
      headers: outboundHeaders,
    },
    (proxyRes) => {
      res.writeHead(proxyRes.statusCode ?? 502, proxyRes.headers);
      proxyRes.on('aborted', () => abortDownstream());
      proxyRes.on('error', (error) => abortDownstream(error));
      proxyRes.on('close', () => {
        if (!proxyRes.complete) {
          abortDownstream();
        }
      });
      proxyRes.pipe(res);
    },
  );
  const cleanupUpstream = () => {
    if (!proxyReq.destroyed) {
      proxyReq.destroy();
    }
  };
  let closed = false;
  const closeProxy = () => {
    if (closed) return;
    closed = true;
    activeProxyCleanups?.delete(closeProxy);
    cleanupUpstream();
    if (!res.destroyed && !res.writableEnded) {
      res.destroy();
    }
  };
  activeProxyCleanups?.add(closeProxy);
  const detachCleanup = () => {
    activeProxyCleanups?.delete(closeProxy);
  };
  req.on('aborted', () => {
    detachCleanup();
    cleanupUpstream();
  });
  res.on('finish', detachCleanup);
  res.on('close', () => {
    detachCleanup();
    if (!res.writableEnded) {
      cleanupUpstream();
    }
  });
  proxyReq.on('error', (error) => {
    detachCleanup();
    abortDownstream(error);
  });
  req.pipe(proxyReq);
}

function isPathInsideDir(targetPath, parentDir) {
  const rel = path.relative(path.resolve(parentDir), path.resolve(targetPath));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/**
 * R34-P2-4: Collect non-recursive parent-directory watch targets (immune to macOS atomic-save
 * inode drift) covering root/desktop config manifests plus any extra non-node_modules inputs
 * recorded in buildInputIdentities outside the recursive source trees.
 */
export function collectBuildInputParentWatches({
  desktopRoot: targetDesktopRoot,
  repoRoot: targetRepoRoot,
  recursiveDirs = [],
  buildInputIdentities = [],
}) {
  const map = new Map();
  const addEntry = (dir, fileName) => {
    const resolvedDir = path.resolve(dir);
    let set = map.get(resolvedDir);
    if (!set) {
      set = new Set();
      map.set(resolvedDir, set);
    }
    set.add(fileName);
  };

  addEntry(targetDesktopRoot, 'index.html');
  addEntry(targetDesktopRoot, 'tsconfig.renderer.json');
  addEntry(targetDesktopRoot, 'package.json');

  addEntry(targetRepoRoot, 'tsconfig.json');
  addEntry(targetRepoRoot, 'package.json');
  addEntry(targetRepoRoot, 'pnpm-lock.yaml');

  for (const identity of buildInputIdentities ?? []) {
    const canonicalPath =
      typeof identity === 'string'
        ? identity
        : typeof identity?.canonicalPath === 'string'
          ? identity.canonicalPath
          : null;
    if (!canonicalPath) continue;
    const normalized = path.resolve(canonicalPath);
    if (normalized.split(path.sep).includes('node_modules')) continue;
    if (recursiveDirs.some((dir) => isPathInsideDir(normalized, dir))) continue;
    addEntry(path.dirname(normalized), path.basename(normalized));
  }

  return map;
}

export function shouldTriggerParentDirRebuild(allowedFilenames, eventFilename) {
  if (!eventFilename) {
    return true;
  }
  return allowedFilenames.has(path.basename(String(eventFilename)));
}

async function main() {
  const opts = parseCliArgs(process.argv);
  const runtimeDir = resolveRuntimeDir({ repoRoot });
  const guardOptions = { repoRoot, runtimeDir };
  const reloadClients = new Set();
  const activeProxyCleanups = new Set();

  if (opts.watch) {
    await runGuardedRendererBuild({ targetOutRoot: opts.snapshotRoot, keepCount: 3 });
  }

  const server = http.createServer(async (req, res) => {
    try {
      if (!isLoopbackRemoteAddress(req.socket?.remoteAddress)) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden: non-loopback peer');
        return;
      }

      if (!isAllowedLoopbackHttpAuthority(req.headers.host, [opts.port])) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden: invalid Host authority');
        return;
      }

      const urlObj = new URL(req.url || '/', `http://127.0.0.1:${opts.port}`);
      const pathname = decodeURIComponent(urlObj.pathname);

      if (pathname === '/__dev_reload' && opts.watch) {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
        });
        res.write(': connected\n\n');
        reloadClients.add(res);
        req.once('close', () => reloadClients.delete(res));
        return;
      }

      if (isApiPath(pathname)) {
        proxyApiRequest(req, res, opts.backendBaseUrl, activeProxyCleanups);
        return;
      }

      if ((req.method || 'GET').toUpperCase() !== 'GET' && (req.method || 'GET').toUpperCase() !== 'HEAD') {
        res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Method Not Allowed');
        return;
      }

      // R18-P2-2: Resolve build-pinned asset URLs (/__build/<buildId>/...) against that build's
      // own metadata and snapshot directory rather than current.json so in-flight page loads
      // survive concurrent dev rebuilds without 404 or cross-build identity confusion.
      const pinnedMatch = BUILD_PINNED_ASSET_RE.exec(pathname);
      let meta;
      let relAsset;
      if (pinnedMatch) {
        const [, pinnedBuildId, pinnedRel] = pinnedMatch;
        meta = await readBuildSnapshotMeta(opts.snapshotRoot, pinnedBuildId);
        if (!meta) {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Snapshot build not found');
          return;
        }
        relAsset = pinnedRel.replace(/^\/+/, '');
      } else {
        meta = await readActiveSnapshotMeta(opts.snapshotRoot);
        relAsset = pathname === '/' || pathname === '' ? 'index.html' : pathname.replace(/^\/+/, '');
      }
      if (relAsset.endsWith('.map') || relAsset.includes('..') || path.isAbsolute(relAsset)) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden asset path');
        return;
      }

      const candidatePath = path.resolve(meta.snapshotDir, relAsset);
      const relativeCheck = path.relative(meta.snapshotDir, candidatePath);
      if (relativeCheck.startsWith('..') || path.isAbsolute(relativeCheck)) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden path escape');
        return;
      }

      let targetFile = candidatePath;
      if (!fs.existsSync(targetFile) || fs.statSync(targetFile).isDirectory()) {
        // SPA fallback to index.html for client-side routes without file extension
        if (!path.extname(relAsset)) {
          targetFile = path.join(meta.snapshotDir, 'index.html');
        } else {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Not Found');
          return;
        }
      }

      const ext = path.extname(targetFile).toLowerCase();
      await readUnprotectedFileWithInputRevalidation(
        targetFile,
        meta.buildInputIdentities ?? [],
        guardOptions,
        (verified) => {
          let responseBody = verified.content;
          if (opts.watch && ext === '.html') {
            const reloadSnippet =
              `<script>try{new EventSource('/__dev_reload').addEventListener('reload',function(){window.location.reload();});}catch(e){}</script>`;
            const html = verified.content.toString('utf8');
            const patched = html.includes('</body>')
              ? html.replace('</body>', `${reloadSnippet}</body>`)
              : `${html}${reloadSnippet}`;
            responseBody = Buffer.from(patched, 'utf8');
          }
          res.writeHead(200, {
            'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
          });
          res.end((req.method || 'GET').toUpperCase() === 'HEAD' ? undefined : responseBody);
        },
      );
    } catch (error) {
      const status = error && error.code === 'N7_PROTECTED_PATH_ACCESS_DENIED' ? 403 : 500;
      if (!res.headersSent) {
        res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(error instanceof Error ? error.message : 'Internal error');
      }
    }
  });

  // Strict single-port bind: fail explicitly on conflict (never silently drift)
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(opts.port, '127.0.0.1', resolve);
  });

  console.log(
    `[desktop-dev-server] Serving guarded snapshots from ${opts.snapshotRoot} at http://127.0.0.1:${opts.port}`,
  );

  // Watch parent directories (never single files, preventing macOS atomic-save inode drift)
  const recursiveWatchers = [];
  const parentWatchers = new Map();
  if (opts.watch) {
    let rebuildTimer = null;
    let rebuilding = false;
    let pendingRebuild = false;

    const scheduleRebuild = () => {
      if (rebuildTimer) clearTimeout(rebuildTimer);
      rebuildTimer = setTimeout(() => {
        void triggerRebuild();
      }, 180);
    };

    const recursiveWatchDirs = [
      path.join(desktopRoot, 'src', 'renderer'),
      path.join(repoRoot, 'ui', 'styles'),
      path.join(repoRoot, 'packages', 'shared', 'src'),
    ];

    const syncParentWatchers = async () => {
      let identities = [];
      try {
        const activeMeta = await readActiveSnapshotMeta(opts.snapshotRoot);
        if (Array.isArray(activeMeta?.buildInputIdentities)) {
          identities = activeMeta.buildInputIdentities;
        }
      } catch {
        // Initial snapshot meta may not exist yet; static desktopRoot/repoRoot targets still apply.
      }
      const nextTargets = collectBuildInputParentWatches({
        desktopRoot,
        repoRoot,
        recursiveDirs: recursiveWatchDirs,
        buildInputIdentities: identities,
      });

      for (const [watchedDir, entry] of Array.from(parentWatchers.entries())) {
        if (!nextTargets.has(watchedDir)) {
          entry.watcher.close();
          parentWatchers.delete(watchedDir);
        }
      }
      for (const [dir, allowedFilenames] of nextTargets.entries()) {
        if (!fs.existsSync(dir)) continue;
        const existing = parentWatchers.get(dir);
        if (existing) {
          existing.allowedFilenames = allowedFilenames;
          continue;
        }
        const entry = {
          allowedFilenames,
          watcher: null,
        };
        entry.watcher = fs.watch(dir, { recursive: false }, (_eventType, filename) => {
          if (shouldTriggerParentDirRebuild(entry.allowedFilenames, filename)) {
            scheduleRebuild();
          }
        });
        entry.watcher.on('error', () => {
          parentWatchers.delete(dir);
        });
        parentWatchers.set(dir, entry);
      }
    };

    const triggerRebuild = async () => {
      if (rebuilding) {
        pendingRebuild = true;
        return;
      }
      rebuilding = true;
      try {
        const buildId = await runGuardedRendererBuild({
          targetOutRoot: opts.snapshotRoot,
          keepCount: 3,
        });
        await syncParentWatchers();
        for (const client of reloadClients) {
          client.write(`event: reload\ndata: ${JSON.stringify({ buildId })}\n\n`);
        }
      } catch (error) {
        console.error(
          `[desktop-dev-server] Rebuild failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      } finally {
        rebuilding = false;
        if (pendingRebuild) {
          pendingRebuild = false;
          void triggerRebuild();
        }
      }
    };

    for (const dir of recursiveWatchDirs) {
      if (!fs.existsSync(dir)) continue;
      const watcher = fs.watch(dir, { recursive: true }, () => {
        scheduleRebuild();
      });
      recursiveWatchers.push(watcher);
    }
    await syncParentWatchers();
  }

  const shutdown = () => {
    for (const watcher of recursiveWatchers) watcher.close();
    for (const entry of parentWatchers.values()) entry.watcher.close();
    parentWatchers.clear();
    for (const client of reloadClients) {
      try {
        client.end();
      } catch {
        // Ignore already-closed SSE client
      }
    }
    // R27-P2-4: Destroy all open proxied streams (e.g. thread SSE streams) so server.close()
    // releases the loopback port immediately when Electron quits.
    for (const closeProxy of Array.from(activeProxyCleanups)) {
      closeProxy();
    }
    server.close(() => process.exit(0));
    server.closeIdleConnections?.();
    server.closeAllConnections?.();
    setTimeout(() => process.exit(0), 1000).unref();
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

const isMain =
  typeof process.argv[1] === 'string'
  && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  main().catch((error) => {
    console.error(
      `[desktop-dev-server] Fatal: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exit(1);
  });
}
