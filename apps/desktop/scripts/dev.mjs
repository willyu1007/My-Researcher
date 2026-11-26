#!/usr/bin/env node

// Cross-platform desktop dev launcher (macOS + Windows, T-158 Phase 3).
// - Never spawns bare 'pnpm' (uses process.execPath and resolved local JS binaries).
// - Enforces strict single-port alignment between dev-server.mjs and Fastify DESKTOP_DEV_PORT.
// - Launches Electron in app-renderer://bundle/ dev_snapshots mode (no VITE_DEV_SERVER_URL).

import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import process from 'node:process';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  normalizeLoopbackHost,
  resolveConfiguredN7JournalPath,
  resolveDevSnapshotRoot,
  resolveLocalDataRoot,
  resolvePairingTokenFilePath,
} from '../../../packages/shared/src/research-lifecycle/loopback-authority.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const desktopRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(desktopRoot, '../..');
const envFilePath = path.join(repoRoot, '.env.local');
const DEFAULT_DEV_PORT = 5173;
const DEFAULT_BACKEND_BASE_PORT = 3310;
const MAX_PORT_ATTEMPTS = 30;
const DEV_HOST = '127.0.0.1';

function parsePort(value, fallback) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 65535 ? parsed : fallback;
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isPortOpen(port, host = DEV_HOST) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    socket.once('connect', () => {
      socket.end();
      resolve(true);
    });
    socket.once('error', () => {
      socket.destroy();
      resolve(false);
    });
  });
}

async function findFreePort(basePort, excludePorts = new Set()) {
  for (let offset = 0; offset < MAX_PORT_ATTEMPTS; offset += 1) {
    const port = basePort + offset;
    if (excludePorts.has(port)) continue;
    // eslint-disable-next-line no-await-in-loop
    if (!(await isPortOpen(port))) {
      return port;
    }
  }
  throw new Error(`No free loopback port found starting from ${basePort}.`);
}

function readDotEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const values = {};
  for (const rawLine of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const sep = line.indexOf('=');
    if (sep <= 0) continue;
    const key = line.slice(0, sep).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    let value = line.slice(sep + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"'))
      || (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    values[key] = value;
  }
  return values;
}

function probeJsonEndpoint(baseUrl, reqPath, extraHeaders = {}) {
  return new Promise((resolve) => {
    try {
      const target = new URL(reqPath, baseUrl);
      const normalized = normalizeLoopbackHost(target.hostname);
      const port = Number(target.port || '80');
      const req = http.request(
        {
          hostname: normalized.bindHost,
          port,
          method: 'GET',
          path: `${target.pathname}${target.search}`,
          headers: {
            Accept: 'application/json',
            Host: `${normalized.urlHost}:${port}`,
            ...extraHeaders,
          },
          timeout: 1500,
        },
        (res) => {
          let body = '';
          res.setEncoding('utf8');
          res.on('data', (chunk) => {
            body += chunk;
          });
          res.on('end', () => {
            try {
              const parsed = JSON.parse(body);
              resolve({ ok: true, status: res.statusCode ?? 0, body: parsed });
            } catch {
              resolve({ ok: false, status: res.statusCode ?? 0, body: null });
            }
          });
        },
      );
      req.on('error', () => resolve({ ok: false, status: 0, body: null }));
      req.on('timeout', () => {
        req.destroy();
        resolve({ ok: false, status: 0, body: null });
      });
      req.end();
    } catch {
      resolve({ ok: false, status: 0, body: null });
    }
  });
}

function isBackendHealthy(baseUrl) {
  return probeJsonEndpoint(baseUrl, '/health').then(
    (res) => res.ok && res.status === 200 && res.body?.ok === true,
  );
}

/**
 * R17-P2-3 & R21-P2-3: Verify a running backend actually serves the Paper Workspace contract,
 * has a matching desktop privileged pairing token file, AND accepts the selected preview origin
 * (DESKTOP_DEV_PORT) under Fastify's single-port loopback guard before reusing it.
 */
async function checkBackendCompatibility(baseUrl, devPort) {
  const wsProbe = await probeJsonEndpoint(baseUrl, '/paper-workspaces');
  if (!wsProbe.ok || wsProbe.status !== 200 || !Array.isArray(wsProbe.body?.items)) {
    return {
      compatible: false,
      reason: `GET /paper-workspaces returned HTTP ${wsProbe.status || 'unreachable'} instead of the Paper Workspace list contract`,
    };
  }
  if (typeof devPort === 'number' && devPort > 0) {
    const previewOrigin = `http://${DEV_HOST}:${devPort}`;
    const originProbe = await probeJsonEndpoint(baseUrl, '/paper-workspaces', {
      Host: `${DEV_HOST}:${devPort}`,
      Origin: previewOrigin,
      'Sec-Fetch-Site': 'same-origin',
    });
    if (!originProbe.ok || originProbe.status !== 200 || !Array.isArray(originProbe.body?.items)) {
      return {
        compatible: false,
        reason: `backend rejected preview origin ${previewOrigin} (HTTP ${originProbe.status || 'unreachable'}); restart the backend with DESKTOP_DEV_PORT=${devPort} or pass matching DESKTOP_DEV_PORT`,
      };
    }
  }
  try {
    const parsed = new URL(baseUrl);
    const normalized = normalizeLoopbackHost(parsed.hostname);
    const port = Number(parsed.port || (parsed.protocol === 'https:' ? '443' : '80'));
    const tokenPath = resolvePairingTokenFilePath({
      host: normalized.bindHost,
      port,
      repoRoot,
    });
    const raw = fs.readFileSync(tokenPath, 'utf8');
    const tokenObj = JSON.parse(raw);
    if (typeof tokenObj?.token !== 'string' || tokenObj.token.trim().length === 0) {
      return {
        compatible: false,
        reason: `desktop pairing token file "${tokenPath}" is missing a valid token`,
      };
    }
  } catch {
    return {
      compatible: false,
      reason: `desktop pairing token file is missing for ${baseUrl}`,
    };
  }
  return { compatible: true, reason: null };
}

async function waitForBackendReady(baseUrl, backend, timeoutMs = 45_000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (backend.exitCode !== null || backend.signalCode !== null) {
      throw new Error(`backend exited during startup (code=${backend.exitCode})`);
    }
    // eslint-disable-next-line no-await-in-loop
    if (await isBackendHealthy(baseUrl)) return;
    // eslint-disable-next-line no-await-in-loop
    await delay(250);
  }
  throw new Error(`Timed out waiting for backend at ${baseUrl}.`);
}

function waitForPortReady(port, timeoutMs = 30_000) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const socket = net.createConnection({ host: DEV_HOST, port });
      socket.once('connect', () => {
        socket.end();
        resolve();
      });
      socket.once('error', () => {
        socket.destroy();
        if (Date.now() - started > timeoutMs) {
          reject(new Error(`Timed out waiting for dev-server on port ${port}.`));
          return;
        }
        setTimeout(attempt, 200);
      });
    };
    attempt();
  });
}

function runNodeScript(scriptPath, args, cwd, env = process.env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [scriptPath, ...args], {
      cwd,
      stdio: 'inherit',
      env,
    });
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`${path.basename(scriptPath)} failed (code=${code}, signal=${signal})`));
    });
  });
}

function resolveElectronBinary() {
  // R16-P3-1: Resolve Electron via its package entrypoint so ELECTRON_OVERRIDE_DIST_PATH is honored
  // while still spawning the resolved executable directly across macOS and Windows.
  const desktopRequire = createRequire(path.join(desktopRoot, 'package.json'));
  return desktopRequire('electron');
}

function resolveTscJs() {
  return path.join(desktopRoot, 'node_modules', 'typescript', 'bin', 'tsc');
}

function resolveTsxImport() {
  const backendTsx = path.join(repoRoot, 'apps', 'backend', 'node_modules', 'tsx', 'dist', 'loader.mjs');
  if (fs.existsSync(backendTsx)) return pathToFileURL(backendTsx).href;
  return 'tsx';
}

function hasChildExited(child) {
  return !child || child.exitCode !== null || child.signalCode !== null;
}

function terminateProcess(child, signal = 'SIGTERM') {
  // R27-P2-4: Check actual exit state rather than child.killed (which becomes true as soon as
  // SIGTERM is sent) so SIGKILL escalation still reaches hung child processes.
  if (hasChildExited(child)) return;
  try {
    child.kill(signal);
  } catch {
    // Process already exited
  }
}

async function resolveBackendAndDevPort() {
  const configuredBaseUrl = process.env.DESKTOP_BACKEND_BASE_URL ?? process.env.VITE_API_BASE_URL;
  const requestedDevPort = parsePort(process.env.DESKTOP_DEV_PORT, DEFAULT_DEV_PORT);

  if (configuredBaseUrl) {
    if (await isBackendHealthy(configuredBaseUrl)) {
      const compat = await checkBackendCompatibility(configuredBaseUrl, requestedDevPort);
      if (!compat.compatible) {
        throw new Error(
          `Incompatible backend detected at configured URL ${configuredBaseUrl}: ${compat.reason}. Stop the older backend or restart it from this workspace branch before launching desktop dev.`,
        );
      }
    }
    return { backend: null, baseUrl: configuredBaseUrl, managed: false, devPort: requestedDevPort };
  }

  const defaultBaseUrl = 'http://127.0.0.1:3000';
  if (await isBackendHealthy(defaultBaseUrl)) {
    const compat = await checkBackendCompatibility(defaultBaseUrl, requestedDevPort);
    if (!compat.compatible) {
      throw new Error(
        `Incompatible backend detected on ${defaultBaseUrl}: ${compat.reason}. Stop the older backend listening on port 3000 (or set DESKTOP_BACKEND_BASE_URL to a compatible backend) and retry.`,
      );
    }
    return { backend: null, baseUrl: defaultBaseUrl, managed: false, devPort: requestedDevPort };
  }

  // R6-P2-9 & R17-P2-3: Probe the managed backend port range for an already-healthy compatible
  // backend before spawning a new process; report an incompatible My-Researcher backend clearly.
  const backendBasePort = parsePort(process.env.DESKTOP_BACKEND_PORT, DEFAULT_BACKEND_BASE_PORT);
  for (let offset = 0; offset < MAX_PORT_ATTEMPTS; offset += 1) {
    const candidatePort = backendBasePort + offset;
    // eslint-disable-next-line no-await-in-loop
    if (!(await isPortOpen(candidatePort))) {
      continue;
    }
    const candidateBaseUrl = `http://${DEV_HOST}:${candidatePort}`;
    // eslint-disable-next-line no-await-in-loop
    if (await isBackendHealthy(candidateBaseUrl)) {
      // eslint-disable-next-line no-await-in-loop
      const compat = await checkBackendCompatibility(candidateBaseUrl, requestedDevPort);
      if (!compat.compatible) {
        throw new Error(
          `Incompatible backend detected on ${candidateBaseUrl}: ${compat.reason}. Stop the older backend on port ${candidatePort} and retry.`,
        );
      }
      console.log(`[desktop-dev] Reusing compatible backend at ${candidateBaseUrl}.`);
      return { backend: null, baseUrl: candidateBaseUrl, managed: false, devPort: requestedDevPort };
    }
  }

  // Managed backend: choose a free devPort FIRST, then choose a DISTINCT free backendPort
  // and inject the exact same DESKTOP_DEV_PORT to both sides (R14-P2-6).
  const devPort = await findFreePort(requestedDevPort);
  const backendPort = await findFreePort(backendBasePort, new Set([devPort]));
  const baseUrl = `http://${DEV_HOST}:${backendPort}`;
  const envFileValues = readDotEnvFile(envFilePath);
  const resolvedN7Journal = resolveConfiguredN7JournalPath({ repoRoot });

  const backend = spawn(
    process.execPath,
    ['--enable-source-maps', '--import', resolveTsxImport(), 'src/server.ts'],
    {
      cwd: path.join(repoRoot, 'apps', 'backend'),
      stdio: 'inherit',
      env: {
        ...envFileValues,
        ...process.env,
        ...(resolvedN7Journal ? { N7_MANAGED_ACCESS_JOURNAL: resolvedN7Journal } : {}),
        HOST: DEV_HOST,
        PORT: String(backendPort),
        DESKTOP_DEV_PORT: String(devPort),
      },
    },
  );

  try {
    await waitForBackendReady(baseUrl, backend);
  } catch (error) {
    terminateProcess(backend);
    setTimeout(() => terminateProcess(backend, 'SIGKILL'), 500).unref();
    throw error;
  }
  console.log(`[desktop-dev] Managed backend ready at ${baseUrl} (aligned devPort=${devPort}).`);
  return { backend, baseUrl, managed: true, devPort };
}

async function main() {
  let backend = null;
  let managed = false;
  let devServer = null;
  let electron = null;
  let shuttingDown = false;

  const shutdownAll = (exitCode = 0) => {
    if (shuttingDown) return;
    shuttingDown = true;
    terminateProcess(electron);
    terminateProcess(devServer);
    if (managed) terminateProcess(backend);
    setTimeout(() => {
      terminateProcess(electron, 'SIGKILL');
      terminateProcess(devServer, 'SIGKILL');
      if (managed) terminateProcess(backend, 'SIGKILL');
      process.exit(exitCode);
    }, 500);
  };

  process.on('SIGINT', () => shutdownAll(130));
  process.on('SIGTERM', () => shutdownAll(143));

  // R38-P2-5: Route ALL startup failures (including dev-server port timeout or tsc errors)
  // through shutdownAll so managed backend & devServer processes never linger or hold writer leases.
  try {
    const resolved = await resolveBackendAndDevPort();
    backend = resolved.backend;
    managed = resolved.managed;
    const { baseUrl, devPort } = resolved;

    if (backend) {
      backend.once('exit', (code) => {
        if (!shuttingDown) shutdownAll(code ?? 1);
      });
    }

    const resolvedDataRoot = resolveLocalDataRoot({ repoRoot });
    const configuredN7Journal = resolveConfiguredN7JournalPath({ repoRoot });
    const snapshotRoot = path.resolve(
      process.env.DESKTOP_SNAPSHOT_ROOT ?? resolveDevSnapshotRoot({ repoRoot }),
    );

    // When reusing an external backend, strictly fail if DESKTOP_DEV_PORT is occupied (no silent port drift)
    if (!managed && (await isPortOpen(devPort))) {
      throw new Error(
        `DESKTOP_DEV_PORT=${devPort} is already in use while reusing external backend ${baseUrl}. Free port ${devPort} or restart both with a matching DESKTOP_DEV_PORT.`,
      );
    }

    devServer = spawn(
      process.execPath,
      [
        path.join(__dirname, 'dev-server.mjs'),
        '--watch',
        '--port',
        String(devPort),
        '--snapshot-root',
        snapshotRoot,
        '--backend-url',
        baseUrl,
      ],
      {
        cwd: desktopRoot,
        stdio: 'inherit',
        env: {
          ...process.env,
          PAPER_ENGINEER_LOCAL_DATA_ROOT: resolvedDataRoot,
          ...(configuredN7Journal ? { N7_MANAGED_ACCESS_JOURNAL: configuredN7Journal } : {}),
          DESKTOP_DEV_PORT: String(devPort),
          DESKTOP_BACKEND_BASE_URL: baseUrl,
          DESKTOP_SNAPSHOT_ROOT: snapshotRoot,
        },
      },
    );

    devServer.once('exit', (code) => {
      if (!shuttingDown) shutdownAll(code ?? 1);
    });

    await waitForPortReady(devPort);

    console.log('[desktop-dev] Compiling main & preload...');
    const tscJs = resolveTscJs();
    await runNodeScript(tscJs, ['-p', 'tsconfig.main.json'], desktopRoot);
    await runNodeScript(tscJs, ['-p', 'tsconfig.preload.json'], desktopRoot);
    await runNodeScript(path.join(__dirname, 'rename-preload-cjs.mjs'), [], desktopRoot);

    const electronEnv = {
      ...process.env,
      PAPER_ENGINEER_LOCAL_DATA_ROOT: resolvedDataRoot,
      ...(configuredN7Journal ? { N7_MANAGED_ACCESS_JOURNAL: configuredN7Journal } : {}),
      DESKTOP_BACKEND_BASE_URL: baseUrl,
      DESKTOP_RENDERER_MODE: 'dev_snapshots',
      DESKTOP_SNAPSHOT_ROOT: snapshotRoot,
      DESKTOP_DEV_PORT: String(devPort),
    };
    delete electronEnv.ELECTRON_RUN_AS_NODE;
    delete electronEnv.VITE_DEV_SERVER_URL;

    electron = spawn(resolveElectronBinary(), ['dist/main/main.js'], {
      cwd: desktopRoot,
      stdio: 'inherit',
      env: electronEnv,
    });

    electron.once('exit', (code) => {
      if (!shuttingDown) shutdownAll(code ?? 0);
    });
  } catch (error) {
    console.error(`[desktop-dev] ${error instanceof Error ? error.message : String(error)}`);
    shutdownAll(1);
  }
}

void main();
