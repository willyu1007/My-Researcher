import type { LocalDataRootOptions } from './loopback-authority.mjs';

export class N7ProtectedAccessError extends Error {
  readonly code: string;
  readonly details?: Record<string, unknown>;
  constructor(code: string, message: string, details?: Record<string, unknown>);
}

export interface PrivateAclOptions {
  platform?: NodeJS.Platform;
  currentUserSid?: string;
  execFileSync?: (
    command: string,
    args: readonly string[],
    options?: { encoding?: BufferEncoding; windowsHide?: boolean },
  ) => string;
}

export interface WindowsPrivateSddlVerdict {
  ok: boolean;
  reason: string | null;
  isProtected: boolean;
  hasCurrentUserAllow: boolean;
  extraneousPrincipals: string[];
}

export interface N7GuardOptions extends LocalDataRootOptions {
  journalPath?: string;
  runtimeDir?: string;
  staticRoots?: readonly string[];
  storageRoots?: readonly string[];
  extraProtectedPaths?: readonly string[];
  extraProtectedFileIds?: readonly string[];
  allowSymlink?: boolean;
  mode?: number;
  maxBytes?: number;
  lockTimeoutMs?: number;
  enforcePrivateAcl?: boolean;
  privateAclOptions?: PrivateAclOptions;
}

export interface UnprotectedFileReadResult {
  content: Buffer;
  canonicalPath: string;
  fileId: string;
  size: number;
  nlink: bigint;
}

export interface BuildInputIdentity {
  canonicalPath: string;
  fileId: string;
}

export interface PathReservationInput {
  ownerId: string;
  kind: 'workspace_dir' | 'n7_protected' | 'static_root' | 'literature_storage_root';
  path: string;
  fileId?: string | null;
  storeId?: string | null;
  ephemeral?: boolean;
  ownerPid?: number | null;
}

export interface PathReservationRecord {
  ownerId: string;
  kind: string;
  canonicalPath: string;
  fileId: string | null;
  retiredFileIds?: string[];
  storeId?: string | null;
  ephemeral?: boolean;
  ownerPid?: number | null;
  updatedAt: string;
}

export function normalizeCanonicalPath(inputPath: string): string;
export function pathsOverlap(pathA: string, pathB: string): boolean;
export function formatFileId(statObj: { dev: bigint; ino: bigint }): string;
export function resolveN7JournalPath(options?: N7GuardOptions): string | null;
export function resolveN7IdentityRegistryPath(journalPath: string): string;
export function assertPathOutsideStaticRoots(
  targetPath: string,
  staticRoots?: readonly string[],
): void;
export function loadN7ProtectedIdentitiesSync(options?: N7GuardOptions): {
  paths: Set<string>;
  fileIds: Set<string>;
};
export function registerN7ProtectedIdentity(
  targetPath: string,
  options?: N7GuardOptions,
): Promise<{
  canonicalPath: string;
  fileId: string | null;
  retiredFileIds?: string[];
  updatedAt: string;
} | null>;
export interface OsFileLockLease {
  readonly signal: AbortSignal;
  readonly helperPid: number | null;
  isAlive(): boolean;
  assertAlive(): void;
}

export function withOsFileLock<T>(
  lockPath: string,
  fn: (lockLease: OsFileLockLease) => Promise<T>,
  options?: { timeoutMs?: number; retryDelayMs?: number; staleMs?: number },
): Promise<T>;
export function reservePathInProtocol(
  entry: PathReservationInput,
  options?: N7GuardOptions,
): Promise<PathReservationRecord>;
export function releasePathReservation(
  ownerId: string,
  kind?: string,
  options?: N7GuardOptions,
): Promise<void>;
export function reconcileStorePathReservations(
  storeId: string,
  kind: 'workspace_dir' | 'n7_protected' | 'static_root' | 'literature_storage_root',
  activeOwnerIds: readonly string[],
  options?: N7GuardOptions,
): Promise<number>;
export function syncLiteratureStorageRootReservations(
  ownerPrefix: string,
  roots: readonly string[],
  options?: N7GuardOptions & { ephemeral?: boolean; ownerPid?: number },
): Promise<string[]>;
export function assertPathNotN7ProtectedSync(targetPath: string, options?: N7GuardOptions): string;
export function assertPathNotN7Protected(
  targetPath: string,
  options?: N7GuardOptions,
): Promise<string>;
export function readUnprotectedFileWithIdentitySync(
  filePath: string,
  options?: N7GuardOptions,
): UnprotectedFileReadResult;
export function readUnprotectedFileWithIdentity(
  filePath: string,
  options?: N7GuardOptions,
): Promise<UnprotectedFileReadResult>;
export function readUnprotectedFile(filePath: string, options?: N7GuardOptions): Promise<Buffer>;
export function readUnprotectedFileWithInputRevalidation(
  filePath: string,
  buildInputIdentities?: readonly BuildInputIdentity[],
  options?: N7GuardOptions,
  commitResponse?: (verified: UnprotectedFileReadResult) => Promise<void> | void,
): Promise<UnprotectedFileReadResult>;
export interface PublishWorkspaceFileSafelyInput {
  targetPath: string;
  workspaceRoot: string;
  relPath: string;
  commandId: string;
  content: Buffer | string;
  expectedBeforeSha256?: string | null;
  verifyWriterLease?: () => Promise<void>;
  onBeforePublishStep?: (
    phase: 'before_lock' | 'before_rename' | 'after_rename' | 'after_link',
  ) => Promise<void>;
  options?: N7GuardOptions;
}

export interface PublishWorkspaceFileSafelyResult {
  status: 'published' | 'conflict';
  conflictKind:
    | 'created_externally'
    | 'modified_before_rename'
    | 'recreated_during_publish'
    | 'displaced_mismatch'
    | null;
  conflictBackupPath: string | null;
  displacedBackupPath: string | null;
  canonicalPath: string;
}

export function writeUnprotectedFileAtomically(
  targetPath: string,
  content: Buffer | string,
  options?: N7GuardOptions,
): Promise<string>;
export function publishUnprotectedWorkspaceFileSafely(
  input: PublishWorkspaceFileSafelyInput,
): Promise<PublishWorkspaceFileSafelyResult>;
export function verifyWindowsPrivateSddl(
  sddlText: string,
  currentUserSid: string,
): WindowsPrivateSddlVerdict;
export function ensureFilePrivateSync(filePath: string, options?: PrivateAclOptions): string;
export function ensureDirPrivateSync(dirPath: string, options?: PrivateAclOptions): string;
