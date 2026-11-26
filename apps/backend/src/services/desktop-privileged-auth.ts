import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import type { FastifyReply, FastifyRequest } from 'fastify';
import {
  isAllowedLoopbackHttpAuthority,
  isAuditedBrowserReadonlyGetPath,
  isLoopbackRemoteAddress,
  normalizeLoopbackHost,
  resolvePairingTokenFilePath,
  resolveRuntimeDir,
} from '@paper-engineering-assistant/shared/research-lifecycle/loopback-authority';
import {
  assertPathOutsideStaticRoots,
  ensureDirPrivateSync,
  type PrivateAclOptions,
  writeUnprotectedFileAtomically,
} from '@paper-engineering-assistant/shared/research-lifecycle/n7-protected-access-guard';
import { AppError } from '../errors/app-error.js';

export const DESKTOP_PRIVILEGED_TOKEN_HEADER = 'x-desktop-privileged-token';

export interface PairingTokenManagerOptions {
  repoRoot?: string;
  staticRoots?: readonly string[];
  env?: NodeJS.ProcessEnv;
  privateAclOptions?: PrivateAclOptions;
}

/**
 * Single-authority pairing token manager:
 * Generates a per-process 256-bit random token and publishes it to:
 *   <PAPER_ENGINEER_LOCAL_DATA_ROOT>/runtime/desktop-privileged.<normalized-host>.<port>.token
 * ONLY after verifying runtimeDir is outside productRepoRoot/static roots.
 */
export class DesktopPrivilegedAuthManager {
  private readonly token: string;
  private publishedPath: string | null = null;

  constructor(private readonly options: PairingTokenManagerOptions = {}) {
    this.token = crypto.randomBytes(32).toString('hex');
  }

  getToken(): string {
    return this.token;
  }

  getPublishedPath(): string | null {
    return this.publishedPath;
  }

  verifyHeader(rawHeader: string | string[] | undefined): boolean {
    if (typeof rawHeader !== 'string' || rawHeader.length === 0) {
      return false;
    }
    const expected = Buffer.from(this.token, 'utf8');
    const actual = Buffer.from(rawHeader.trim(), 'utf8');
    if (expected.length !== actual.length) {
      return false;
    }
    return crypto.timingSafeEqual(expected, actual);
  }

  assertPrivilegedRequest(request: FastifyRequest): void {
    const headerVal = request.headers[DESKTOP_PRIVILEGED_TOKEN_HEADER];
    if (!this.verifyHeader(headerVal)) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'This privileged endpoint requires a valid desktop pairing token.',
      );
    }
  }

  async publishForListener(host: string, port: number): Promise<string> {
    normalizeLoopbackHost(host);
    const runtimeDir = resolveRuntimeDir({
      env: this.options.env ?? process.env,
      repoRoot: this.options.repoRoot,
    });
    const staticRoots = [
      ...(this.options.repoRoot ? [this.options.repoRoot] : []),
      ...(this.options.staticRoots ?? []),
    ];
    if (staticRoots.length > 0) {
      assertPathOutsideStaticRoots(runtimeDir, staticRoots);
    }
    // R34-P2-1: Enforce and verify current-user-only permissions/Windows ACLs on runtimeDir AND
    // on the staging token file BEFORE writing any pairing token bytes (fail-closed on mismatch).
    ensureDirPrivateSync(runtimeDir, this.options.privateAclOptions);

    const tokenPath = resolvePairingTokenFilePath({
      host,
      port,
      env: this.options.env ?? process.env,
      repoRoot: this.options.repoRoot,
    });
    const payload = JSON.stringify(
      {
        version: 1,
        token: this.token,
        pid: process.pid,
        host: normalizeLoopbackHost(host).bindHost,
        port,
        published_at: new Date().toISOString(),
      },
      null,
      2,
    ) + '\n';
    await writeUnprotectedFileAtomically(tokenPath, payload, {
      mode: 0o600,
      enforcePrivateAcl: true,
      ...(this.options.privateAclOptions ? { privateAclOptions: this.options.privateAclOptions } : {}),
      runtimeDir,
      repoRoot: this.options.repoRoot,
    });
    this.publishedPath = tokenPath;
    return tokenPath;
  }

  async revokePublishedFile(): Promise<void> {
    const target = this.publishedPath;
    this.publishedPath = null;
    if (!target) {
      return;
    }
    try {
      const content = await fs.readFile(target, 'utf8');
      const parsed = JSON.parse(content) as { token?: unknown };
      if (parsed.token === this.token) {
        await fs.unlink(target);
      }
    } catch {
      // Already removed or unreadable
    }
  }
}

export interface LoopbackSecurityGuardOptions {
  enabled: boolean;
  getBoundPort: () => number | null;
  devServerPort: number;
  authManager: DesktopPrivilegedAuthManager;
}

const BROWSER_FALLBACK_MUTATING_ROUTE_PATTERNS = [
  /^\/paper-workspaces\/[^/]+\/threads\/[^/]+\/turns$/,
  /^\/paper-workspaces\/[^/]+\/threads\/[^/]+\/interrupt$/,
];

function isAllowedDevOrigin(originHeader: string, devServerPort: number): boolean {
  const normalized = originHeader.trim().toLowerCase();
  return (
    normalized === `http://127.0.0.1:${devServerPort}`
    || normalized === `http://localhost:${devServerPort}`
  );
}

/**
 * Global Fastify onRequest security boundary:
 * 1. Verifies loopback socket peer (never trusts X-Forwarded-For).
 * 2. Verifies HTTP Host / :authority against exact allowed loopback ports (DNS-rebinding defense).
 * 3. Blocks browser-initiated mutations across all native routes and non-turn/interrupt workspace routes.
 * 4. Restricts browser-marked GET/HEAD requests to the shared audited zero-write read-only whitelist.
 */
export function createLoopbackSecurityGuardHook(options: LoopbackSecurityGuardOptions) {
  return async function loopbackSecurityGuard(
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> {
    if (!options.enabled) {
      return;
    }

    const remoteAddress = request.socket?.remoteAddress;
    if (remoteAddress && !isLoopbackRemoteAddress(remoteAddress)) {
      reply.status(403).send({
        error: {
          code: 'FORBIDDEN',
          message: 'Non-loopback peer address rejected.',
        },
      });
      return;
    }

    const boundPort = options.getBoundPort();
    const allowedPorts: number[] = [];
    if (boundPort !== null && boundPort > 0) {
      allowedPorts.push(boundPort);
    }
    if (options.devServerPort > 0 && !allowedPorts.includes(options.devServerPort)) {
      allowedPorts.push(options.devServerPort);
    }

    const rawHost =
      (typeof request.headers[':authority'] === 'string'
        ? request.headers[':authority']
        : undefined)
      ?? (typeof request.headers.host === 'string' ? request.headers.host : undefined);

    if (allowedPorts.length > 0 && !isAllowedLoopbackHttpAuthority(rawHost, allowedPorts)) {
      reply.status(403).send({
        error: {
          code: 'FORBIDDEN',
          message: 'HTTP Host authority is not an allowed loopback endpoint.',
        },
      });
      return;
    }

    const originHeader =
      typeof request.headers.origin === 'string' ? request.headers.origin : undefined;
    const secFetchSite =
      typeof request.headers['sec-fetch-site'] === 'string'
        ? request.headers['sec-fetch-site'].trim().toLowerCase()
        : undefined;
    const secFetchMode =
      typeof request.headers['sec-fetch-mode'] === 'string'
        ? request.headers['sec-fetch-mode'].trim().toLowerCase()
        : undefined;

    const hasBrowserOriginOrSite = originHeader !== undefined || secFetchSite !== undefined;
    const hasAnyBrowserMarker = hasBrowserOriginOrSite || secFetchMode !== undefined;
    const pathname = (request.url || '/').split('?')[0];
    const method = request.method.toUpperCase();

    if (method === 'OPTIONS') {
      reply.status(403).send({
        error: {
          code: 'FORBIDDEN',
          message: 'Cross-origin preflight is not enabled on loopback workspace API.',
        },
      });
      return;
    }

    if (method === 'GET' || method === 'HEAD') {
      if (!hasAnyBrowserMarker) {
        return;
      }
      if (pathname === '/health') {
        return;
      }
      if (
        (originHeader !== undefined && !isAllowedDevOrigin(originHeader, options.devServerPort))
        || secFetchSite === 'cross-site'
        || secFetchSite === 'same-site'
      ) {
        reply.status(403).send({
          error: {
            code: 'FORBIDDEN',
            message: 'Cross-origin or cross-port browser read rejected.',
          },
        });
        return;
      }
      if (!isAuditedBrowserReadonlyGetPath(pathname)) {
        reply.status(403).send({
          error: {
            code: 'FORBIDDEN',
            message: `Browser GET access to "${pathname}" is outside the audited zero-write whitelist.`,
          },
        });
        return;
      }
      return;
    }

    // Mutating requests (POST / PATCH / PUT / DELETE) with browser headers
    if (hasBrowserOriginOrSite) {
      const isAllowedFallbackRoute = BROWSER_FALLBACK_MUTATING_ROUTE_PATTERNS.some((pattern) =>
        pattern.test(pathname),
      );
      if (!isAllowedFallbackRoute) {
        reply.status(403).send({
          error: {
            code: 'FORBIDDEN',
            message: `Browser-originated mutation on "${pathname}" is forbidden; use the trusted desktop shell.`,
          },
        });
        return;
      }

      if (
        originHeader === undefined
        || !isAllowedDevOrigin(originHeader, options.devServerPort)
        || secFetchSite !== 'same-origin'
      ) {
        reply.status(403).send({
          error: {
            code: 'FORBIDDEN',
            message:
              'Browser fallback turn/interrupt requests must originate same-origin from the configured local dev server.',
          },
        });
        return;
      }
    }
  };
}
