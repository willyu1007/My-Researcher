import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  nativeTheme,
  protocol,
  safeStorage,
  shell,
  type IpcMainInvokeEvent,
  type OpenDialogOptions,
} from 'electron';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  normalizeLoopbackHost,
  resolveDevSnapshotRoot,
  resolvePairingTokenFilePath,
  resolveRuntimeDir,
} from '@paper-engineering-assistant/shared/research-lifecycle/loopback-authority';
import {
  normalizeCanonicalPath,
  pathsOverlap,
  readUnprotectedFileWithInputRevalidation,
} from '@paper-engineering-assistant/shared/research-lifecycle/n7-protected-access-guard';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const desktopRoot = path.resolve(__dirname, '../..');
const repoRoot = path.resolve(desktopRoot, '../..');

const APP_RENDERER_SCHEME = 'app-renderer';
const APP_RENDERER_ORIGIN = `${APP_RENDERER_SCHEME}://bundle`;
const APP_RENDERER_ENTRY_URL = `${APP_RENDERER_ORIGIN}/index.html`;

// MUST be registered synchronously before app.whenReady()
protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_RENDERER_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

const isDevSnapshots = process.env.DESKTOP_RENDERER_MODE === 'dev_snapshots';
const shouldOpenDevTools = process.env.DESKTOP_OPEN_DEVTOOLS === '1';
const preloadPath = path.join(__dirname, 'preload.cjs');
const rawBackendBaseUrl = process.env.DESKTOP_BACKEND_BASE_URL ?? 'http://127.0.0.1:3000';
const isMacOS = process.platform === 'darwin';
const isWindows = process.platform === 'win32';
const responseMessagePreviewMaxLength = 240;

const allowedGovernanceMethods = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
const allowedGovernancePathPrefixes = [
  '/paper-workspaces/',
  '/paper-projects/',
  '/paper-implementation/',
  '/paper-writing/',
  '/topic-selection/',
  '/experiment-foundation/',
  '/literature/',
  '/settings/',
  '/topics/',
  '/auto-pull/',
  '/title-cards/',
] as const;
const allowedGovernanceExactPaths = new Set([
  '/paper-workspaces',
  '/settings/literature-content-processing',
  '/title-cards',
  '/health',
]);

const privilegedWorkspacePathPatterns = [
  /^\/paper-workspaces\/[^/]+\/proposals\/[^/]+\/approve$/,
  /^\/paper-workspaces\/[^/]+\/proposals\/[^/]+\/reject$/,
  /^\/paper-workspaces\/[^/]+\/commands\/[^/]+\/reconcile$/,
  /^\/paper-workspaces\/native-codex-claims\/[^/]+\/reconcile$/,
  /^\/paper-workspaces\/[^/]+\/topic-selection\/n7\/rematerialize-checkpoint$/,
];

const workspaceTurnPathPatterns = [
  /^\/paper-workspaces\/[^/]+\/threads\/[^/]+\/turns$/,
  /^\/paper-workspaces\/[^/]+\/threads\/[^/]+\/interrupt$/,
];

const MIME_TYPES: Record<string, string> = {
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

let mainWindow: BrowserWindow | null = null;
let snapshotWatcher: fs.FSWatcher | null = null;
let lastLoadedBuildId: string | null = null;

type ActiveSseSubscription = {
  subscriptionId: string;
  workspaceId: string;
  threadId: string;
  sender: Electron.WebContents;
  lastSeq: number;
  retryAttempt: number;
  closed: boolean;
  req: http.ClientRequest | null;
  reconnectTimer: NodeJS.Timeout | null;
};

const activeSseSubscriptions = new Map<string, ActiveSseSubscription>();

function closeSseSubscription(subscriptionId: string): void {
  const sub = activeSseSubscriptions.get(subscriptionId);
  if (!sub) return;
  sub.closed = true;
  if (sub.reconnectTimer) {
    clearTimeout(sub.reconnectTimer);
    sub.reconnectTimer = null;
  }
  if (sub.req) {
    sub.req.destroy();
    sub.req = null;
  }
  activeSseSubscriptions.delete(subscriptionId);
}

type GovernanceBridgeRequest = {
  method: string;
  path: string;
  body?: unknown;
  headers?: {
    'X-Coordinator-Attempt-Nonce'?: string;
  };
};

// R34-P2-6: Allowlist strictly the single N2/N5 human-submission deduplication header on the
// generic governance IPC bridge; all other caller-supplied headers are unconditionally dropped.
function extractAllowlistedCoordinatorAttemptNonce(rawHeaders: unknown): string | null {
  if (!rawHeaders || typeof rawHeaders !== 'object' || Array.isArray(rawHeaders)) {
    return null;
  }
  for (const [key, value] of Object.entries(rawHeaders as Record<string, unknown>)) {
    if (key.toLowerCase() !== 'x-coordinator-attempt-nonce') {
      continue;
    }
    if (typeof value !== 'string') {
      return null;
    }
    const trimmed = value.trim();
    if (/^[\x21-\x7e]{1,128}$/.test(trimmed)) {
      return trimmed;
    }
    return null;
  }
  return null;
}

type GovernanceBridgeResponse = {
  ok: boolean;
  status: number;
  payload: unknown;
};

type SelectDirectoryRequest = {
  title?: string;
  defaultPath?: string;
};

type LocalSecretsRecord = {
  openaiApiKey?: {
    encryptedValue: string;
    updatedAt: string;
  };
};

type LiteratureLocalSecretsStatus = {
  openai_api_key_set: boolean;
  updated_at: string | null;
  storage: 'encrypted-file' | 'unavailable';
  error?: string;
};

type SetLiteratureOpenAIKeyRequest = {
  apiKey?: string | null;
};

type SyncLiteratureLocalSecretsResponse = {
  synced: boolean;
  status: LiteratureLocalSecretsStatus;
};

type SetWindowThemeRequest = {
  mode: 'system' | 'light' | 'dark';
  resolvedTheme: 'light' | 'dark';
};

function resolveNormalizedBackendEndpoint() {
  const parsed = new URL(rawBackendBaseUrl);
  const normalized = normalizeLoopbackHost(parsed.hostname);
  const port = Number(parsed.port || (parsed.protocol === 'https:' ? '443' : '80'));
  return {
    bindHost: normalized.bindHost,
    urlHost: normalized.urlHost,
    port,
    baseUrl: `http://${normalized.urlHost}:${port}`,
  };
}

function isAllowedRendererUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === `${APP_RENDERER_SCHEME}:` && parsed.host === 'bundle';
  } catch {
    return false;
  }
}

function assertTrustedSenderOrigin(event: IpcMainInvokeEvent): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    throw new Error('Untrusted IPC sender: main window is not active.');
  }
  if (event.sender !== mainWindow.webContents) {
    throw new Error('Untrusted IPC sender: caller is not the primary main window.');
  }
  const frame = event.senderFrame;
  if (!frame || frame !== mainWindow.webContents.mainFrame) {
    throw new Error('Untrusted IPC sender: caller is not the main top-level frame.');
  }
  const origin = frame.origin ?? '';
  if (origin !== APP_RENDERER_ORIGIN) {
    throw new Error(`Untrusted IPC sender origin "${origin}". Expected "${APP_RENDERER_ORIGIN}".`);
  }
  if (!isAllowedRendererUrl(frame.url ?? '')) {
    throw new Error(`Untrusted IPC sender URL "${frame.url ?? ''}". Expected "${APP_RENDERER_ORIGIN}/...".`);
  }
}

async function readPairingToken(): Promise<string | null> {
  const endpoint = resolveNormalizedBackendEndpoint();
  const tokenPath = resolvePairingTokenFilePath({
    host: endpoint.bindHost,
    port: endpoint.port,
    repoRoot,
  });
  try {
    const raw = await fsp.readFile(tokenPath, 'utf8');
    const parsed = JSON.parse(raw) as { token?: unknown };
    return typeof parsed.token === 'string' && parsed.token.length > 0 ? parsed.token : null;
  } catch {
    return null;
  }
}

/**
 * Node native node:http loopback request helper — NEVER injects browser Fetch metadata
 * headers (Origin, Sec-Fetch-Site, Sec-Fetch-Mode), keeping native desktop bridge traffic
 * cleanly distinguishable from browser requests at Fastify's global onRequest boundary.
 */
function loopbackHttpRequest(options: {
  method: string;
  reqPath: string;
  body?: unknown;
  privilegedToken?: string | null;
  coordinatorAttemptNonce?: string | null;
}): Promise<{ status: number; contentType: string; rawBody: string }> {
  const endpoint = resolveNormalizedBackendEndpoint();
  const headers: Record<string, string> = {
    Accept: 'application/json',
    Host: `${endpoint.urlHost}:${endpoint.port}`,
  };
  let bodyBuffer: Buffer | undefined;
  if (options.body !== undefined) {
    bodyBuffer = Buffer.from(JSON.stringify(options.body), 'utf8');
    headers['Content-Type'] = 'application/json';
    headers['Content-Length'] = String(bodyBuffer.byteLength);
  }
  if (options.privilegedToken) {
    headers['x-desktop-privileged-token'] = options.privilegedToken;
  }
  if (options.coordinatorAttemptNonce) {
    headers['X-Coordinator-Attempt-Nonce'] = options.coordinatorAttemptNonce;
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    let responseEnded = false;
    const finishResolve = (value: { status: number; contentType: string; rawBody: string }) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const finishReject = (err: Error) => {
      if (settled) return;
      settled = true;
      reject(err);
    };
    const req = http.request(
      {
        hostname: endpoint.bindHost,
        port: endpoint.port,
        method: options.method,
        path: options.reqPath,
        headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          responseEnded = true;
          finishResolve({
            status: res.statusCode ?? 500,
            contentType: String(res.headers['content-type'] ?? ''),
            rawBody: Buffer.concat(chunks).toString('utf8'),
          });
        });
        // R11-P2-2: Reject promptly if the backend closes or aborts the stream mid-body
        // so desktop IPC calls never hang indefinitely and the renderer can enter draft recovery.
        res.on('error', (err) => finishReject(err instanceof Error ? err : new Error(String(err))));
        res.on('aborted', () => {
          if (!responseEnded) {
            finishReject(new Error('Backend HTTP response aborted before body completed.'));
          }
        });
        res.on('close', () => {
          if (!responseEnded) {
            finishReject(new Error('Backend HTTP response closed prematurely before body completed.'));
          }
        });
      },
    );
    req.on('error', (err) => finishReject(err instanceof Error ? err : new Error(String(err))));
    if (bodyBuffer) {
      req.write(bodyBuffer);
    }
    req.end();
  });
}

function resolveSnapshotRoot(): string {
  if (isDevSnapshots) {
    if (process.env.DESKTOP_SNAPSHOT_ROOT) {
      return path.resolve(process.env.DESKTOP_SNAPSHOT_ROOT);
    }
    return resolveDevSnapshotRoot({ repoRoot });
  }
  return path.join(desktopRoot, 'dist', 'renderer');
}

async function resolveActiveSnapshotAsset(reqUrl: string): Promise<{
  content: Buffer;
  mimeType: string;
}> {
  const snapshotRoot = resolveSnapshotRoot();
  const parsed = new URL(reqUrl);
  if (parsed.hostname !== 'bundle') {
    throw new Error(`Invalid app-renderer host "${parsed.hostname}".`);
  }
  const pathname = decodeURIComponent(parsed.pathname);

  type SnapshotMeta = {
    snapshotDir: string;
    buildInputIdentities?: Array<{ canonicalPath: string; fileId: string }>;
  };

  // R18-P2-2: Resolve build-pinned asset URLs (/__build/<buildId>/...) directly against that
  // build's own metadata & snapshotDir rather than current.json so concurrent rebuilds never
  // 404 an in-flight HTML load or mix buildInputIdentities across snapshots.
  const pinnedMatch = /^\/__build\/([A-Za-z0-9_.-]+)\/(.+)$/.exec(pathname);
  let meta: SnapshotMeta;
  let relAsset: string;
  if (pinnedMatch) {
    const [, pinnedBuildId, pinnedRel] = pinnedMatch;
    if (!pinnedBuildId || pinnedBuildId.includes('..')) {
      throw new Error(`Invalid snapshot build id "${pinnedBuildId ?? ''}".`);
    }
    const metaRaw = await fsp.readFile(path.join(snapshotRoot, `meta-${pinnedBuildId}.json`), 'utf8');
    meta = JSON.parse(metaRaw) as SnapshotMeta;
    relAsset = pinnedRel!.replace(/^\/+/, '');
  } else {
    const pointerRaw = await fsp.readFile(path.join(snapshotRoot, 'current.json'), 'utf8');
    const pointer = JSON.parse(pointerRaw) as { metaFile: string };
    const metaRaw = await fsp.readFile(path.join(snapshotRoot, pointer.metaFile), 'utf8');
    meta = JSON.parse(metaRaw) as SnapshotMeta;
    relAsset = pathname === '/' || pathname === '' ? 'index.html' : pathname.replace(/^\/+/, '');
  }
  if (relAsset.endsWith('.map') || relAsset.includes('..') || path.isAbsolute(relAsset)) {
    throw new Error(`Forbidden renderer asset path "${relAsset}".`);
  }

  let targetPath = path.resolve(meta.snapshotDir, relAsset);
  const relCheck = path.relative(meta.snapshotDir, targetPath);
  if (relCheck.startsWith('..') || path.isAbsolute(relCheck)) {
    throw new Error('Asset escapes active snapshot directory.');
  }
  if (!fs.existsSync(targetPath) || fs.statSync(targetPath).isDirectory()) {
    if (!path.extname(relAsset)) {
      targetPath = path.join(meta.snapshotDir, 'index.html');
    } else {
      throw new Error(`Snapshot asset not found: ${relAsset}`);
    }
  }

  const runtimeDir = resolveRuntimeDir({ repoRoot });
  const verified = await readUnprotectedFileWithInputRevalidation(
    targetPath,
    meta.buildInputIdentities ?? [],
    { repoRoot, runtimeDir },
  );
  const ext = path.extname(targetPath).toLowerCase();
  return {
    content: verified.content,
    mimeType: MIME_TYPES[ext] ?? 'application/octet-stream',
  };
}

function focusAndCenterWindow(window: BrowserWindow) {
  if (window.isMinimized()) {
    window.restore();
  }
  app.focus({ steal: true });
  window.center();
  window.show();
  window.moveTop();
  window.focus();
  window.webContents.focus();
}

function getTitleBarOverlayForTheme(resolvedTheme: 'light' | 'dark') {
  return resolvedTheme === 'dark'
    ? { color: '#14171d', symbolColor: '#e6ebf2', height: 38 }
    : { color: '#f7f8fa', symbolColor: '#1f2329', height: 38 };
}

function createWindow(): BrowserWindow {
  const initialDark = nativeTheme.shouldUseDarkColors;
  const window = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 760,
    minHeight: 560,
    center: true,
    show: false,
    backgroundColor: isMacOS ? '#00000000' : initialDark ? '#14171d' : '#f7f8fa',
    transparent: isMacOS,
    autoHideMenuBar: true,
    ...(isMacOS
      ? {
          titleBarStyle: 'hidden' as const,
          trafficLightPosition: { x: 14, y: 14 },
          vibrancy: 'under-window' as const,
          visualEffectState: 'active' as const,
          title: '',
        }
      : isWindows
        ? {
            titleBarStyle: 'hidden' as const,
            titleBarOverlay: getTitleBarOverlayForTheme(initialDark ? 'dark' : 'light'),
            title: '',
          }
        : {}),
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Enforce top-frame navigation, popup, and webview lockdown to app-renderer://bundle/.
  // R13-P2-5: Keep app-window popups denied, while opening validated external http(s) links
  // (such as retained literature source links using target="_blank") in the system browser.
  window.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        void shell.openExternal(parsed.toString());
      }
    } catch {
      // Ignore malformed or non-HTTP(S) URLs
    }
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (navEvent, navUrl) => {
    if (!isAllowedRendererUrl(navUrl)) {
      navEvent.preventDefault();
    }
  });
  // R16-P2-5: Capture the numeric WebContents ID while alive — reading window.webContents.id
  // inside BrowserWindow's `closed` callback throws "Object has been destroyed" in Electron 30.
  const webContentsId = window.webContents.id;

  // R14-P3-1: Tear down thread SSE streams & reconnect timers whenever the top-level document
  // reloads or navigates away (e.g. dev snapshot rebuild), because React unmount handlers do not run.
  window.webContents.on('did-start-navigation', (_event, _url, isInPlace, isMainFrame) => {
    if (isMainFrame && !isInPlace) {
      closeSseSubscriptionsForWebContents(webContentsId);
    }
  });
  window.webContents.on('render-process-gone', () => {
    closeSseSubscriptionsForWebContents(webContentsId);
  });
  window.webContents.once('destroyed', () => {
    closeSseSubscriptionsForWebContents(webContentsId);
  });
  window.webContents.on('will-attach-webview', (webviewEvent) => {
    webviewEvent.preventDefault();
  });

  // Always load strictly from guarded app-renderer://bundle/ protocol (zero VITE_DEV_SERVER_URL, zero loadFile)
  void window.loadURL(APP_RENDERER_ENTRY_URL);
  if (shouldOpenDevTools) {
    window.webContents.openDevTools({ mode: 'detach' });
  }

  window.once('ready-to-show', () => {
    window.show();
  });

  window.once('closed', () => {
    closeSseSubscriptionsForWebContents(webContentsId);
    if (mainWindow === window) {
      mainWindow = null;
    }
  });

  window.on('page-title-updated', (event) => {
    event.preventDefault();
    window.setTitle('');
  });

  return window;
}

function normalizeGovernancePath(input: string): string {
  const cleanPath = String(input ?? '').split('?')[0];
  if (
    cleanPath === '/experiment-foundation/v2/provider-identity'
    || cleanPath === '/paper-workspaces/literature-intake/parse-import-file'
    || privilegedWorkspacePathPatterns.some((pattern) => pattern.test(cleanPath))
  ) {
    throw new Error(`Privileged path "${cleanPath}" is excluded from generic desktop:governance-request.`);
  }
  const isAllowedPrefix = allowedGovernancePathPrefixes.some((prefix) =>
    cleanPath.startsWith(prefix),
  );
  const isAllowedExactPath = allowedGovernanceExactPaths.has(cleanPath);

  if (!isAllowedPrefix && !isAllowedExactPath) {
    throw new Error(`Unsupported governance path: "${cleanPath}".`);
  }
  return input;
}

function looksLikeHtmlResponse(value: string): boolean {
  return /<(?:!doctype|html|head|body|script|div)\b/i.test(value.trim().slice(0, 512));
}

function compactResponseMessage(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function buildUnexpectedResponsePayload(status: number, contentType: string, body: string): unknown {
  const endpoint = resolveNormalizedBackendEndpoint();
  const contentTypeLabel = contentType.trim() ? `，Content-Type: ${contentType.trim()}` : '';
  const preview = compactResponseMessage(body).slice(0, responseMessagePreviewMaxLength);
  const previewSuffix = preview && !looksLikeHtmlResponse(body) ? ` 响应摘要：${preview}` : '';

  return {
    error: {
      code: 'API_RESPONSE_FORMAT',
      message: [
        `API 服务返回了非 JSON 响应（HTTP ${status}${contentTypeLabel}）。`,
        `请确认后端服务已启动，且 DESKTOP_BACKEND_BASE_URL=${endpoint.baseUrl} 指向本项目 Fastify 后端。`,
        previewSuffix,
      ].join(''),
    },
  };
}

function localSecretsFilePath(): string {
  return path.join(app.getPath('userData'), 'literature-content-processing-secrets.json');
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error;
}

async function readLocalSecrets(): Promise<LocalSecretsRecord> {
  try {
    const raw = await fsp.readFile(localSecretsFilePath(), 'utf8');
    const parsed = JSON.parse(raw) as LocalSecretsRecord;
    return typeof parsed === 'object' && parsed !== null ? parsed : {};
  } catch (error) {
    if (isNodeError(error) && error.code === 'ENOENT') {
      return {};
    }
    throw error;
  }
}

async function writeLocalSecrets(record: LocalSecretsRecord): Promise<void> {
  const filePath = localSecretsFilePath();
  await fsp.mkdir(path.dirname(filePath), { recursive: true });
  await fsp.writeFile(filePath, `${JSON.stringify(record, null, 2)}\n`, {
    encoding: 'utf8',
    mode: 0o600,
  });
  if (!isWindows) {
    await fsp.chmod(filePath, 0o600);
  }
}

async function getLiteratureLocalSecretsStatus(): Promise<LiteratureLocalSecretsStatus> {
  if (!safeStorage.isEncryptionAvailable()) {
    return {
      openai_api_key_set: false,
      updated_at: null,
      storage: 'unavailable',
      error: 'Local encrypted storage is not available on this system.',
    };
  }
  const record = await readLocalSecrets();
  return {
    openai_api_key_set: Boolean(record.openaiApiKey?.encryptedValue),
    updated_at: record.openaiApiKey?.updatedAt ?? null,
    storage: 'encrypted-file',
  };
}

async function setLiteratureLocalOpenAIKey(
  apiKey: string | null,
): Promise<LiteratureLocalSecretsStatus> {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Local encrypted storage is not available on this system.');
  }
  const record = await readLocalSecrets();
  if (apiKey === null) {
    delete record.openaiApiKey;
  } else {
    const trimmed = apiKey.trim();
    if (!trimmed) {
      throw new Error('OpenAI API key cannot be blank.');
    }
    record.openaiApiKey = {
      encryptedValue: safeStorage.encryptString(trimmed).toString('base64'),
      updatedAt: new Date().toISOString(),
    };
  }
  await writeLocalSecrets(record);
  return getLiteratureLocalSecretsStatus();
}

async function readLiteratureLocalOpenAIKey(): Promise<string | null> {
  if (!safeStorage.isEncryptionAvailable()) {
    return null;
  }
  const record = await readLocalSecrets();
  const encryptedValue = record.openaiApiKey?.encryptedValue;
  if (!encryptedValue) {
    return null;
  }
  return safeStorage.decryptString(Buffer.from(encryptedValue, 'base64'));
}

function normalizeSetLiteratureOpenAIKeyRequest(
  request?: SetLiteratureOpenAIKeyRequest,
): string | null {
  if (!request || !Object.prototype.hasOwnProperty.call(request, 'apiKey')) {
    throw new Error('apiKey must be provided as a string or null.');
  }
  if (request.apiKey === null) return null;
  if (typeof request.apiKey === 'string') return request.apiKey;
  throw new Error('apiKey must be provided as a string or null.');
}

function readBackendErrorMessage(payload: unknown, status: number): string {
  if (payload && typeof payload === 'object' && 'error' in payload) {
    const error = (payload as { error?: { code?: unknown; message?: unknown } }).error;
    const code = typeof error?.code === 'string' ? error.code : null;
    const message = typeof error?.message === 'string' ? error.message : null;
    if (code && message) return `${code}: ${message}`;
    if (message) return message;
  }
  if (payload && typeof payload === 'object' && 'message' in payload) {
    const message = (payload as { message?: unknown }).message;
    if (typeof message === 'string') return message;
  }
  return `Request failed with status ${status}.`;
}

async function syncLiteratureLocalSecretsToBackend(): Promise<SyncLiteratureLocalSecretsResponse> {
  const apiKey = await readLiteratureLocalOpenAIKey();
  const status = await getLiteratureLocalSecretsStatus();
  if (!apiKey) {
    return { synced: false, status };
  }

  const res = await loopbackHttpRequest({
    method: 'PATCH',
    reqPath: '/settings/literature-content-processing',
    body: { providers: [{ provider: 'openai', api_key: apiKey }] },
  });
  if (res.status < 200 || res.status >= 300) {
    const payload = res.contentType.includes('application/json')
      ? JSON.parse(res.rawBody)
      : { message: res.rawBody };
    throw new Error(readBackendErrorMessage(payload, res.status));
  }
  return { synced: true, status };
}

function parseJsonBridgeResponse(res: {
  status: number;
  contentType: string;
  rawBody: string;
}): GovernanceBridgeResponse {
  if (res.status >= 200 && res.status < 300 && res.contentType.includes('text/csv')) {
    return {
      ok: true,
      status: res.status,
      payload: {
        content_type: res.contentType,
        csv: res.rawBody,
      },
    };
  }
  if (!res.contentType.includes('application/json')) {
    return {
      ok: false,
      status: res.status,
      payload: buildUnexpectedResponsePayload(res.status, res.contentType, res.rawBody),
    };
  }
  const payload = res.rawBody.trim() ? JSON.parse(res.rawBody) : null;
  return {
    ok: res.status >= 200 && res.status < 300,
    status: res.status,
    payload,
  };
}

// ---------------------------------------------------------------------------
// Trusted IPC Handlers (ALL enforce event.senderFrame.origin === app-renderer://bundle)
// ---------------------------------------------------------------------------

ipcMain.handle('desktop:get-app-meta', (event) => {
  assertTrustedSenderOrigin(event);
  return {
    appName: 'My-Researcher',
    appVersion: app.getVersion(),
    platform: process.platform,
  };
});

ipcMain.handle(
  'desktop:select-directory',
  async (event, request?: SelectDirectoryRequest): Promise<string | null> => {
    assertTrustedSenderOrigin(event);
    const owner = BrowserWindow.fromWebContents(event.sender) ?? mainWindow ?? undefined;
    const defaultPath =
      typeof request?.defaultPath === 'string' && request.defaultPath.trim()
        ? request.defaultPath.trim()
        : undefined;
    const title =
      typeof request?.title === 'string' && request.title.trim()
        ? request.title.trim()
        : '选择论文工作区目录';
    const options: OpenDialogOptions = {
      title,
      defaultPath,
      properties: ['openDirectory', 'createDirectory'],
    };
    const result = owner
      ? await dialog.showOpenDialog(owner, options)
      : await dialog.showOpenDialog(options);
    return result.canceled ? null : (result.filePaths[0] ?? null);
  },
);

ipcMain.handle(
  'desktop:select-local-pdf',
  async (event, request?: { title?: string }): Promise<string | null> => {
    assertTrustedSenderOrigin(event);
    const owner = BrowserWindow.fromWebContents(event.sender) ?? mainWindow ?? undefined;
    const options: OpenDialogOptions = {
      title: request?.title?.trim() || '选择本地论文 PDF',
      properties: ['openFile'],
      filters: [{ name: 'PDF 文档', extensions: ['pdf'] }],
    };
    const result = owner
      ? await dialog.showOpenDialog(owner, options)
      : await dialog.showOpenDialog(options);
    return result.canceled ? null : (result.filePaths[0] ?? null);
  },
);

const ALLOWED_IMPORT_EXTENSIONS = new Set(['.bib', '.bibtex', '.ris', '.json', '.csv', '.txt']);
const FORBIDDEN_IMPORT_SEGMENTS = new Set([
  '.git',
  '.ssh',
  '.aws',
  '.gnupg',
  '.kube',
  '.codex',
  '.secrets-store',
  '.my-researcher-backups',
  '.my-researcher-conflicts',
]);

async function validateDesktopImportFilePath(filePath: string): Promise<string | null> {
  const cleanPath = typeof filePath === 'string' ? filePath.trim() : '';
  if (!cleanPath || !path.isAbsolute(cleanPath)) {
    return '无效的本地导入文件路径。';
  }
  const ext = path.extname(cleanPath).toLowerCase();
  if (!ALLOWED_IMPORT_EXTENSIONS.has(ext)) {
    return `不支持的文献导入文件扩展名（${ext || '无扩展名'}），仅允许 .bib / .bibtex / .ris / .json / .csv / .txt。`;
  }
  let canonicalPath: string;
  try {
    const st = await fsp.lstat(cleanPath);
    if (st.isSymbolicLink()) {
      return '出于安全限制，不允许导入符号链接文件。';
    }
    canonicalPath = await fsp.realpath(cleanPath);
  } catch {
    canonicalPath = normalizeCanonicalPath(cleanPath);
  }
  if (!ALLOWED_IMPORT_EXTENSIONS.has(path.extname(canonicalPath).toLowerCase())) {
    return '解析后的本地导入文件扩展名不受支持。';
  }
  const segments = canonicalPath
    .split(/[\\/]/)
    .filter(Boolean)
    .map((s) => s.toLowerCase());
  if (segments.some((s) => FORBIDDEN_IMPORT_SEGMENTS.has(s))) {
    return '拒绝读取受限目录中的敏感或内部文件。';
  }
  const baseLower = path.basename(canonicalPath).toLowerCase();
  if (
    baseLower === '.env'
    || baseLower.startsWith('.env.')
    || baseLower.endsWith('.token')
    || baseLower.endsWith('.pem')
    || baseLower.endsWith('.key')
    || baseLower.endsWith('.identities.json')
    || baseLower === 'path-reservations.json'
    || baseLower.startsWith('desktop-privileged.')
    || baseLower === 'auth.json'
    || baseLower.includes('credential')
    || baseLower.includes('secret')
    || baseLower.includes('keychain')
  ) {
    return '拒绝读取敏感凭据或运行期配置文件。';
  }
  const restrictedRoots: string[] = [resolveRuntimeDir({ repoRoot })];
  if (process.env.TOPIC_SELECTION_CODEX_HOME?.trim()) {
    restrictedRoots.push(process.env.TOPIC_SELECTION_CODEX_HOME.trim());
  }
  const homeDir = os.homedir();
  if (homeDir) {
    restrictedRoots.push(
      path.join(homeDir, '.ssh'),
      path.join(homeDir, '.aws'),
      path.join(homeDir, '.gnupg'),
      path.join(homeDir, '.kube'),
      path.join(homeDir, '.codex'),
      path.join(homeDir, '.config', 'gh'),
      path.join(homeDir, '.config', 'gcloud'),
      path.join(homeDir, '.docker'),
      path.join(homeDir, 'Library', 'Keychains'),
    );
  }
  if (restrictedRoots.some((root) => pathsOverlap(canonicalPath, root))) {
    return '拒绝读取运行期目录或系统凭据目录中的文件。';
  }
  return null;
}

async function parseLiteratureImportPathWithPairing(filePath: string): Promise<{
  canceled: boolean;
  file_path?: string;
  format?: 'bibtex' | 'ris' | 'json' | 'csv';
  items?: unknown[];
  error?: string;
}> {
  const cleanPath = typeof filePath === 'string' ? filePath.trim() : '';
  const validationError = await validateDesktopImportFilePath(cleanPath);
  if (validationError) {
    return {
      canceled: false,
      file_path: cleanPath,
      error: validationError,
    };
  }
  const token = await readPairingToken();
  if (!token) {
    return {
      canceled: false,
      file_path: cleanPath,
      error: '桌面配对令牌缺失，请确认本地后端已启动并重新打开窗口。',
    };
  }
  try {
    const res = await loopbackHttpRequest({
      method: 'POST',
      reqPath: '/paper-workspaces/literature-intake/parse-import-file',
      body: { file_path: cleanPath },
      privilegedToken: token,
    });
    const parsed = parseJsonBridgeResponse(res);
    if (!parsed.ok) {
      return {
        canceled: false,
        file_path: cleanPath,
        error: readBackendErrorMessage(parsed.payload, parsed.status),
      };
    }
    const payload = parsed.payload as {
      format: 'bibtex' | 'ris' | 'json' | 'csv';
      items: unknown[];
    };
    return {
      canceled: false,
      file_path: cleanPath,
      format: payload.format,
      items: payload.items,
    };
  } catch (error) {
    return {
      canceled: false,
      file_path: cleanPath,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

ipcMain.handle('desktop:select-and-parse-literature-import', async (event) => {
  assertTrustedSenderOrigin(event);
  const owner = BrowserWindow.fromWebContents(event.sender) ?? mainWindow ?? undefined;
  const options: OpenDialogOptions = {
    title: '选择文献导入文件（BibTeX / RIS / JSON / CSV / TXT）',
    properties: ['openFile'],
    filters: [{ name: '文献文件', extensions: ['bib', 'bibtex', 'ris', 'json', 'csv', 'txt'] }],
  };
  const result = owner
    ? await dialog.showOpenDialog(owner, options)
    : await dialog.showOpenDialog(options);
  if (result.canceled || !result.filePaths[0]) {
    return { canceled: true };
  }
  return parseLiteratureImportPathWithPairing(result.filePaths[0]);
});

async function validateDroppedLocalPdfPath(
  filePath: string,
): Promise<{ file_path?: string; error?: string }> {
  const cleanPath = typeof filePath === 'string' ? filePath.trim() : '';
  if (!cleanPath || !path.isAbsolute(cleanPath)) {
    return { error: '无效的本地 PDF 文件路径。' };
  }
  if (path.extname(cleanPath).toLowerCase() !== '.pdf') {
    return { error: '仅支持挂载 .pdf 格式的本地全文文件。' };
  }
  let canonicalPath: string;
  try {
    const st = await fsp.lstat(cleanPath);
    if (st.isSymbolicLink()) {
      return { error: '出于安全限制，不允许拖拽导入符号链接 PDF 文件。' };
    }
    if (!st.isFile()) {
      return { error: '拖入的路径不是有效的本地 PDF 文件。' };
    }
    canonicalPath = await fsp.realpath(cleanPath);
  } catch {
    return { error: '无法读取拖入的本地 PDF 文件，请确认文件存在且有读取权限。' };
  }
  if (path.extname(canonicalPath).toLowerCase() !== '.pdf') {
    return { error: '解析后的本地 PDF 文件扩展名无效。' };
  }
  const segments = canonicalPath
    .split(/[\\/]/)
    .filter(Boolean)
    .map((s) => s.toLowerCase());
  if (segments.some((s) => FORBIDDEN_IMPORT_SEGMENTS.has(s))) {
    return { error: '拒绝读取受限目录中的敏感或内部文件。' };
  }
  const restrictedRoots: string[] = [resolveRuntimeDir({ repoRoot })];
  if (process.env.TOPIC_SELECTION_CODEX_HOME?.trim()) {
    restrictedRoots.push(process.env.TOPIC_SELECTION_CODEX_HOME.trim());
  }
  const homeDir = os.homedir();
  if (homeDir) {
    restrictedRoots.push(
      path.join(homeDir, '.ssh'),
      path.join(homeDir, '.aws'),
      path.join(homeDir, '.gnupg'),
      path.join(homeDir, '.kube'),
      path.join(homeDir, '.codex'),
      path.join(homeDir, '.config', 'gh'),
      path.join(homeDir, '.config', 'gcloud'),
      path.join(homeDir, '.docker'),
      path.join(homeDir, 'Library', 'Keychains'),
    );
  }
  if (restrictedRoots.some((root) => pathsOverlap(canonicalPath, root))) {
    return { error: '拒绝读取运行期目录或系统凭据目录中的文件。' };
  }
  return { file_path: canonicalPath };
}

ipcMain.handle(
  'desktop:parse-literature-import-path',
  async (event, request: { file_path?: string }) => {
    assertTrustedSenderOrigin(event);
    return parseLiteratureImportPathWithPairing(request?.file_path ?? '');
  },
);

ipcMain.handle(
  'desktop:validate-dropped-local-pdf',
  async (event, request: { file_path?: string }) => {
    assertTrustedSenderOrigin(event);
    return validateDroppedLocalPdfPath(request?.file_path ?? '');
  },
);

ipcMain.handle('desktop:set-window-theme', (event, request: SetWindowThemeRequest) => {
  assertTrustedSenderOrigin(event);
  if (request.mode === 'light' || request.mode === 'dark' || request.mode === 'system') {
    nativeTheme.themeSource = request.mode;
  }
  const win = BrowserWindow.fromWebContents(event.sender) ?? mainWindow;
  if (win && !win.isDestroyed() && isWindows) {
    win.setTitleBarOverlay(getTitleBarOverlayForTheme(request.resolvedTheme));
  }
  return { ok: true };
});

ipcMain.handle('desktop:get-literature-content-processing-local-secrets', async (event) => {
  assertTrustedSenderOrigin(event);
  return getLiteratureLocalSecretsStatus();
});

ipcMain.handle(
  'desktop:set-literature-content-processing-local-openai-key',
  async (event, request?: SetLiteratureOpenAIKeyRequest) => {
    assertTrustedSenderOrigin(event);
    return setLiteratureLocalOpenAIKey(normalizeSetLiteratureOpenAIKeyRequest(request));
  },
);

ipcMain.handle('desktop:sync-literature-content-processing-local-secrets', async (event) => {
  assertTrustedSenderOrigin(event);
  return syncLiteratureLocalSecretsToBackend();
});

ipcMain.handle(
  'desktop:governance-request',
  async (event, request: GovernanceBridgeRequest): Promise<GovernanceBridgeResponse> => {
    assertTrustedSenderOrigin(event);
    const method = String(request.method ?? '').toUpperCase();
    const targetPath = normalizeGovernancePath(request.path);
    const cleanPath = targetPath.split('?')[0];

    if (!allowedGovernanceMethods.has(method)) {
      return {
        ok: false,
        status: 405,
        payload: {
          error: {
            code: 'METHOD_NOT_ALLOWED',
            message: `Unsupported method ${method}.`,
          },
        },
      };
    }

    // Attach desktop pairing token for turns/interrupt so backend tags originChannel='desktop_privileged'
    const needsTurnToken =
      method === 'POST' && workspaceTurnPathPatterns.some((pattern) => pattern.test(cleanPath));
    const token = needsTurnToken ? await readPairingToken() : null;
    if (needsTurnToken && !token) {
      return {
        ok: false,
        status: 403,
        payload: {
          error: {
            code: 'INVALID_DESKTOP_PAIRING_TOKEN',
            message: 'Desktop pairing token file is missing; refusing to send unauthenticated desktop turn.',
          },
        },
      };
    }

    const coordinatorAttemptNonce =
      method === 'POST' ? extractAllowlistedCoordinatorAttemptNonce(request.headers) : null;

    try {
      const res = await loopbackHttpRequest({
        method,
        reqPath: targetPath,
        body: request.body,
        privilegedToken: token,
        coordinatorAttemptNonce,
      });
      return parseJsonBridgeResponse(res);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Desktop governance request failed.';
      return {
        ok: false,
        status: 500,
        payload: { error: { code: 'DESKTOP_PROXY_ERROR', message } },
      };
    }
  },
);

ipcMain.handle(
  'desktop:check-ef-provider-identity',
  async (event): Promise<GovernanceBridgeResponse> => {
    assertTrustedSenderOrigin(event);
    const token = await readPairingToken();
    if (!token) {
      return {
        ok: false,
        status: 403,
        payload: {
          error: {
            code: 'INVALID_DESKTOP_PAIRING_TOKEN',
            message: 'Desktop pairing token file is missing; refusing EF provider identity check.',
          },
        },
      };
    }
    try {
      const res = await loopbackHttpRequest({
        method: 'GET',
        reqPath: '/experiment-foundation/v2/provider-identity',
        privilegedToken: token,
      });
      return parseJsonBridgeResponse(res);
    } catch (error) {
      return {
        ok: false,
        status: 500,
        payload: {
          error: {
            code: 'DESKTOP_PROXY_ERROR',
            message: error instanceof Error ? error.message : String(error),
          },
        },
      };
    }
  },
);

ipcMain.handle(
  'desktop:workspace-privileged-request',
  async (
    event,
    request: { method: string; path: string; body?: unknown },
  ): Promise<GovernanceBridgeResponse> => {
    assertTrustedSenderOrigin(event);
    const method = String(request.method ?? '').toUpperCase();
    const cleanPath = String(request.path ?? '').split('?')[0];
    if (
      method !== 'POST'
      || !privilegedWorkspacePathPatterns.some((pattern) => pattern.test(cleanPath))
    ) {
      return {
        ok: false,
        status: 403,
        payload: {
          error: {
            code: 'FORBIDDEN',
            message: `Path "${cleanPath}" is not permitted on privileged workspace channel.`,
          },
        },
      };
    }
    const token = await readPairingToken();
    if (!token) {
      return {
        ok: false,
        status: 403,
        payload: {
          error: {
            code: 'INVALID_DESKTOP_PAIRING_TOKEN',
            message: 'Desktop pairing token file is missing; refusing privileged workspace request.',
          },
        },
      };
    }
    try {
      const res = await loopbackHttpRequest({
        method: 'POST',
        reqPath: request.path,
        body: request.body ?? {},
        privilegedToken: token,
      });
      return parseJsonBridgeResponse(res);
    } catch (error) {
      return {
        ok: false,
        status: 500,
        payload: {
          error: {
            code: 'DESKTOP_PROXY_ERROR',
            message: error instanceof Error ? error.message : String(error),
          },
        },
      };
    }
  },
);

function closeSseSubscriptionsForWebContents(webContentsId: number): void {
  for (const [id, sub] of Array.from(activeSseSubscriptions.entries())) {
    if (sub.sender.isDestroyed() || sub.sender.id === webContentsId) {
      closeSseSubscription(id);
    }
  }
}

function connectSseSubscription(sub: ActiveSseSubscription, isReconnect: boolean): void {
  if (sub.closed || sub.sender.isDestroyed()) {
    closeSseSubscription(sub.subscriptionId);
    return;
  }

  const endpoint = resolveNormalizedBackendEndpoint();
  const reqPath = `/paper-workspaces/${encodeURIComponent(sub.workspaceId)}/threads/${encodeURIComponent(sub.threadId)}/events?after_seq=${Math.max(0, sub.lastSeq)}`;

  const scheduleReconnect = (reason: string) => {
    if (sub.closed || sub.sender.isDestroyed()) {
      closeSseSubscription(sub.subscriptionId);
      return;
    }
    sub.req = null;
    sub.sender.send('desktop:thread-event', {
      subscriptionId: sub.subscriptionId,
      eventType: 'reset_required',
      data: { reason, last_seq: sub.lastSeq },
    });
    const delayMs = Math.min(4_000, 500 * 2 ** Math.min(sub.retryAttempt, 3));
    sub.retryAttempt += 1;
    if (sub.reconnectTimer) {
      clearTimeout(sub.reconnectTimer);
    }
    sub.reconnectTimer = setTimeout(() => {
      sub.reconnectTimer = null;
      connectSseSubscription(sub, true);
    }, delayMs);
    sub.reconnectTimer.unref();
  };

  let disconnected = false;
  const onDisconnect = (reason: string) => {
    if (disconnected) return;
    disconnected = true;
    scheduleReconnect(reason);
  };

  const req = http.request(
    {
      hostname: endpoint.bindHost,
      port: endpoint.port,
      method: 'GET',
      path: reqPath,
      headers: {
        Accept: 'text/event-stream',
        Host: `${endpoint.urlHost}:${endpoint.port}`,
      },
    },
    (res) => {
      if ((res.statusCode ?? 500) !== 200) {
        res.resume();
        onDisconnect(`http_status_${res.statusCode ?? 500}`);
        return;
      }
      sub.retryAttempt = 0;
      if (isReconnect && !sub.sender.isDestroyed()) {
        sub.sender.send('desktop:thread-event', {
          subscriptionId: sub.subscriptionId,
          eventType: 'reset_required',
          data: { reason: 'reconnected', last_seq: sub.lastSeq },
        });
      }
      let buffer = '';
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => {
        if (sub.closed) return;
        buffer += chunk;
        const blocks = buffer.split('\n\n');
        buffer = blocks.pop() ?? '';
        for (const block of blocks) {
          if (!block.trim() || block.trim().startsWith(':')) continue;
          let eventType = 'message';
          let seq: number | undefined;
          const dataLines: string[] = [];
          for (const line of block.split('\n')) {
            if (line.startsWith('event:')) eventType = line.slice(6).trim();
            else if (line.startsWith('id:')) seq = Number(line.slice(3).trim()) || undefined;
            else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
          }
          if (dataLines.length === 0 || sub.sender.isDestroyed()) continue;
          let parsedData: unknown = dataLines.join('\n');
          try {
            parsedData = JSON.parse(parsedData as string);
          } catch {
            // Keep raw string
          }
          if (typeof seq === 'number' && seq > sub.lastSeq) {
            sub.lastSeq = seq;
          } else if (
            parsedData
            && typeof parsedData === 'object'
            && 'seq' in parsedData
            && typeof (parsedData as { seq?: unknown }).seq === 'number'
            && (parsedData as { seq: number }).seq > sub.lastSeq
          ) {
            sub.lastSeq = (parsedData as { seq: number }).seq;
          }
          sub.sender.send('desktop:thread-event', {
            subscriptionId: sub.subscriptionId,
            eventType,
            seq,
            data: parsedData,
          });
        }
      });
      res.on('end', () => onDisconnect('stream_ended'));
      res.on('close', () => onDisconnect('stream_closed'));
    },
  );

  req.on('error', () => onDisconnect('request_error'));
  req.end();
  sub.req = req;
}

ipcMain.handle(
  'desktop:subscribe-thread-events',
  (
    event,
    input: { subscriptionId: string; workspaceId: string; threadId: string; afterSeq: number },
  ) => {
    assertTrustedSenderOrigin(event);
    closeSseSubscription(input.subscriptionId);
    const sub: ActiveSseSubscription = {
      subscriptionId: input.subscriptionId,
      workspaceId: input.workspaceId,
      threadId: input.threadId,
      sender: event.sender,
      lastSeq: Math.max(0, Number(input.afterSeq) || 0),
      retryAttempt: 0,
      closed: false,
      req: null,
      reconnectTimer: null,
    };
    activeSseSubscriptions.set(input.subscriptionId, sub);
    connectSseSubscription(sub, false);
    return { ok: true };
  },
);

ipcMain.handle('desktop:unsubscribe-thread-events', (event, input: { subscriptionId: string }) => {
  assertTrustedSenderOrigin(event);
  closeSseSubscription(input.subscriptionId);
  return { ok: true };
});

function startDevSnapshotReloadWatcher(): void {
  if (!isDevSnapshots) return;
  const snapshotRoot = resolveSnapshotRoot();
  const pointerPath = path.join(snapshotRoot, 'current.json');

  const readBuildId = (): string | null => {
    try {
      const parsed = JSON.parse(fs.readFileSync(pointerPath, 'utf8')) as { buildId?: unknown };
      return typeof parsed.buildId === 'string' ? parsed.buildId : null;
    } catch {
      return null;
    }
  };

  lastLoadedBuildId = readBuildId();
  try {
    fs.mkdirSync(snapshotRoot, { recursive: true });
    let debounce: NodeJS.Timeout | null = null;
    snapshotWatcher = fs.watch(snapshotRoot, (_eventType, filename) => {
      if (filename && filename !== 'current.json') return;
      if (debounce) clearTimeout(debounce);
      debounce = setTimeout(() => {
        debounce = null;
        const nextBuildId = readBuildId();
        if (nextBuildId && nextBuildId !== lastLoadedBuildId) {
          lastLoadedBuildId = nextBuildId;
          if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
            closeSseSubscriptionsForWebContents(mainWindow.webContents.id);
            mainWindow.webContents.reloadIgnoringCache();
          }
        }
      }, 120);
    });
  } catch {
    // Non-fatal if snapshot directory cannot be watched on this host
  }
}

app.whenReady().then(() => {
  protocol.handle(APP_RENDERER_SCHEME, async (request) => {
    try {
      const asset = await resolveActiveSnapshotAsset(request.url);
      return new Response(new Uint8Array(asset.content), {
        status: 200,
        headers: {
          'Content-Type': asset.mimeType,
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Asset blocked or missing';
      return new Response(msg, {
        status: msg.includes('Forbidden') || msg.includes('denied') ? 403 : 404,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
    }
  });

  mainWindow = createWindow();
  startDevSnapshotReloadWatcher();

  app.on('will-quit', () => {
    if (snapshotWatcher) {
      snapshotWatcher.close();
      snapshotWatcher = null;
    }
    for (const id of Array.from(activeSseSubscriptions.keys())) {
      closeSseSubscription(id);
    }
  });

  app.on('activate', () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      mainWindow = createWindow();
    }
    focusAndCenterWindow(mainWindow);
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
