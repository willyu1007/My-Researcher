#!/usr/bin/env node

// Parent launcher for production `pnpm build:renderer`:
// Allocates a private per-build 0o700 temp directory under <PAPER_ENGINEER_LOCAL_DATA_ROOT>/runtime/renderer-build-tmp/,
// runs guarded-renderer-build.mjs in a short-lived child process, and cleans up with Windows-safe bounded retries.

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolveRuntimeDir } from '../../../packages/shared/src/research-lifecycle/loopback-authority.mjs';
import {
  assertPathOutsideStaticRoots,
  ensureDirPrivateSync,
} from '../../../packages/shared/src/research-lifecycle/n7-protected-access-guard.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const desktopRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(desktopRoot, '../..');
const outRoot = path.join(desktopRoot, 'dist', 'renderer');
const runtimeDir = resolveRuntimeDir({ repoRoot });
const tmpParentDir = path.join(runtimeDir, 'renderer-build-tmp');

export async function runGuardedRendererBuild({ targetOutRoot = outRoot, keepCount = 3 } = {}) {
  assertPathOutsideStaticRoots(runtimeDir, [repoRoot, targetOutRoot]);
  ensureDirPrivateSync(tmpParentDir);

  const buildId = `b_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const buildTmpDir = path.join(tmpParentDir, buildId);
  ensureDirPrivateSync(buildTmpDir);

  const builderScript = path.join(__dirname, 'guarded-renderer-build.mjs');
  try {
    await new Promise((resolve, reject) => {
      const child = spawn(
        process.execPath,
        [
          builderScript,
          '--out-root',
          targetOutRoot,
          '--build-id',
          buildId,
          '--tmp-dir',
          buildTmpDir,
          '--keep',
          String(keepCount),
        ],
        {
          cwd: desktopRoot,
          stdio: 'inherit',
          env: process.env,
        },
      );
      child.once('error', reject);
      child.once('exit', (code, signal) => {
        if (code === 0) resolve();
        else reject(new Error(`guarded-renderer-build exited with code=${code} signal=${signal}`));
      });
    });
    return buildId;
  } finally {
    await fs
      .rm(buildTmpDir, { recursive: true, force: true, maxRetries: 15, retryDelay: 100 })
      .catch(() => {});
  }
}

async function cleanStaleTempDirs() {
  try {
    const entries = await fs.readdir(tmpParentDir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory() && entry.name.startsWith('b_')) {
        await fs
          .rm(path.join(tmpParentDir, entry.name), {
            recursive: true,
            force: true,
            maxRetries: 5,
            retryDelay: 50,
          })
          .catch(() => {});
      }
    }
  } catch {
    // Directory may not exist yet
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  cleanStaleTempDirs()
    .then(() => runGuardedRendererBuild())
    .catch((err) => {
      console.error(`[build-renderer] ${err instanceof Error ? err.message : String(err)}`);
      process.exit(1);
    });
}
