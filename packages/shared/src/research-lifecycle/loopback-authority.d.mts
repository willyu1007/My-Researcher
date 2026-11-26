export interface NormalizedLoopbackHost {
  bindHost: '127.0.0.1' | '::1';
  fileKey: '127.0.0.1' | 'ipv6-loopback';
  urlHost: '127.0.0.1' | '[::1]';
}

export interface LocalDataRootOptions {
  env?: NodeJS.ProcessEnv;
  repoRoot?: string;
  platform?: NodeJS.Platform;
  homeDir?: string;
}

export interface PairingTokenPathOptions extends LocalDataRootOptions {
  host: string;
  port: number;
}

export function normalizeLoopbackHost(rawHost: string): NormalizedLoopbackHost;
export function isLoopbackRemoteAddress(remoteAddress: string | undefined): boolean;
export function isAllowedLoopbackHttpAuthority(
  hostHeader: string | undefined,
  allowedPorts: readonly number[],
): boolean;
export function resolveLocalDataRoot(options?: LocalDataRootOptions): string;
export function resolveRuntimeDir(options?: LocalDataRootOptions): string;
export function resolveDevSnapshotRoot(options?: LocalDataRootOptions): string;
export function resolveConfiguredN7JournalPath(options?: LocalDataRootOptions): string | null;
export function resolveDefaultPaperEngineerDataRoot(options?: LocalDataRootOptions): string;
export function resolveConfiguredLiteratureStorageRoot(options?: LocalDataRootOptions): string;
export function resolvePairingTokenFilePath(options: PairingTokenPathOptions): string;

export const BROWSER_FALLBACK_READONLY_GET_PATTERNS: readonly RegExp[];
export function isAuditedBrowserReadonlyGetPath(pathname: string): boolean;
