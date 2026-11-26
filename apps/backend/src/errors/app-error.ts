import type { ErrorCode } from '@paper-engineering-assistant/shared/research-lifecycle/research-lifecycle-core-contracts';

export type AppErrorCode =
  | ErrorCode
  | 'INTERNAL_ERROR'
  | 'FORBIDDEN'
  | 'WORKSPACE_DB_WRITER_ALREADY_ACTIVE'
  | 'WORKSPACE_WRITER_LEASE_LOST'
  | 'PAPER_WORKSPACE_MIXED_STORE_FORBIDDEN'
  | 'WORKSPACE_DELETE_FORBIDDEN_AUDIT_RETAINED'
  | 'WORKSPACE_DIR_OVERLAP'
  | 'WORKSPACE_DIR_RESTRICTED'
  | 'N7_PROTECTED_PATH_ACCESS_DENIED'
  | 'INVALID_DESKTOP_PAIRING_TOKEN'
  | 'WORKSPACE_AMBIGUOUS_COMMAND_BLOCKED'
  | 'PROPOSAL_NOT_PENDING'
  | 'PROPOSAL_STALE'
  | 'NON_LOOPBACK_HOST_REJECTED'
  | 'CONCURRENT_TURN_ACTIVE'
  | 'CODEX_OPERATOR_NOT_CONFIGURED'
  | 'CODEX_OPERATOR_TURN_FAILED'
  | 'CODEX_OPERATOR_UNPARSABLE_OUTPUT'
  | 'WORKFLOW_NODE_TIMEOUT'
  | 'WORKSPACE_FILE_MODIFIED_EXTERNALLY'
  | 'WORKSPACE_HARDLINK_UNSUPPORTED';

export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly errorCode: AppErrorCode,
    message: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'AppError';
  }
}
