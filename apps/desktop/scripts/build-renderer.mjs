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

const OWNER_META_FILE = '.owner.json';
const STALE_UNOWNED_TTL_MS = 10 * 60 * 1000;

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return Boolean(err && typeof err === 'object' && err.code === 'EPERM');
  }
}

async function writeBuildOwnerMeta(buildTmpDir, { parentPid, childPid = null, createdAt }) {
  const payload = JSON.stringify({ parentPid, childPid, createdAt });
  await fs.writeFile(path.join(buildTmpDir, OWNER_META_FILE), payload, {
    encoding: 'utf8',
    mode: 0o600,
  });
}

async function isBuildTmpDirAbandoned(dirPath) {
  const ownerPath = path.join(dirPath, OWNER_META_FILE);
  try {
    const raw = await fs.readFile(ownerPath, 'utf8');
    const parsed = JSON.parse(raw);
    const parentPid = typeof parsed?.parentPid === 'number' ? parsed.parentPid : null;
    const childPid = typeof parsed?.childPid === 'number' ? parsed.childPid : null;
    if (parentPid !== null || childPid !== null) {
      const parentAlive = parentPid !== null && isPidAlive(parentPid);
      const childAlive = childPid !== null && isPidAlive(childPid);
      return !parentAlive && !childAlive;
    }
  } catch {
    // Missing or malformed owner marker (e.g., mid-creation window or legacy temp dir):
    // fall back to a conservative mtime age check so an active concurrent build is never deleted.
  }

  try {
    const stat = await fs.stat(dirPath);
    return Date.now() - stat.mtimeMs > STALE_UNOWNED_TTL_MS;
  } catch {
    return false;
  }
}

export async function runGuardedRendererBuild({ targetOutRoot = outRoot, keepCount = 3 } = {}) {
  assertPathOutsideStaticRoots(runtimeDir, [repoRoot, targetOutRoot]);
  ensureDirPrivateSync(tmpParentDir);

  const createdAt = Date.now();
  const buildId = `b_${createdAt}_${crypto.randomBytes(4).toString('hex')}`;
  const buildTmpDir = path.join(tmpParentDir, buildId);
  ensureDirPrivateSync(buildTmpDir);
  await writeBuildOwnerMeta(buildTmpDir, { parentPid: process.pid, childPid: null, createdAt });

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
      if (typeof child.pid === 'number') {
        void writeBuildOwnerMeta(buildTmpDir, {
          parentPid: process.pid,
          childPid: child.pid,
          createdAt,
        }).catch(() => {});
      }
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

export async function cleanStaleTempDirs(targetTmpParentDir = tmpParentDir) {
  try {
    const entries = await fs.readdir(targetTmpParentDir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isDirectory() && entry.name.startsWith('b_')) {
        const candidateDir = path.join(targetTmpParentDir, entry.name);
        if (!(await isBuildTmpDirAbandoned(candidateDir))) {
          continue;
        }
        await fs
          .rm(candidateDir, {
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
