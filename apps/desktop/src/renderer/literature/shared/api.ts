import type { GovernanceRequest } from './types';
import { asRecord, toText } from './normalizers';

export const defaultApiBaseUrl = (import.meta.env.VITE_API_BASE_URL ?? 'http://127.0.0.1:3000').trim();

export class GovernanceApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly details?: Record<string, unknown>;

  constructor(
    message: string,
    status: number,
    code?: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'GovernanceApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function readErrorCode(payload: unknown): string | undefined {
  const root = asRecord(payload);
  const error = root ? asRecord(root.error) : null;
  return error ? toText(error.code) : undefined;
}

function readErrorDetails(payload: unknown): Record<string, unknown> | undefined {
  const root = asRecord(payload);
  const error = root ? asRecord(root.error) : null;
  const details = error ? asRecord(error.details) : null;
  return details ?? undefined;
}

const messagePreviewMaxLength = 240;

function looksLikeHtmlResponse(value: string): boolean {
  return /<(?:!doctype|html|head|body|script|div)\b/i.test(value.trim().slice(0, 512));
}

function compactMessage(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function formatUnexpectedResponseMessage(status: number, contentType?: string): string {
  const contentTypeLabel = contentType?.trim() ? `，Content-Type: ${contentType.trim()}` : '';
  return [
    `API 服务返回了非 JSON 响应（HTTP ${status}${contentTypeLabel}）。`,
    `请确认后端服务已启动，且 API 地址 ${defaultApiBaseUrl} 指向本项目 Fastify 后端。`,
  ].join('');
}

function sanitizeResponseMessage(message: string, status: number): string {
  if (looksLikeHtmlResponse(message)) {
    return formatUnexpectedResponseMessage(status, 'text/html');
  }

  const compacted = compactMessage(message);
  if (!compacted) {
    return `Request failed with status ${status}.`;
  }

  return compacted.length > messagePreviewMaxLength
    ? `${compacted.slice(0, messagePreviewMaxLength)}...`
    : compacted;
}

export function readErrorMessage(payload: unknown, status: number): string {
  const root = asRecord(payload);
  const error = root ? asRecord(root.error) : null;
  if (error) {
    const code = toText(error.code);
    const rawMessage = toText(error.message);
    const message = rawMessage ? sanitizeResponseMessage(rawMessage, status) : undefined;
    if (code && message) {
      return `${code}: ${message}`;
    }
    if (message) {
      return message;
    }
  }

  const rawMessage = root ? toText(root.message) : undefined;
  const message = rawMessage ? sanitizeResponseMessage(rawMessage, status) : undefined;
  if (message) {
    return message;
  }

  return `Request failed with status ${status}.`;
}

async function readJsonPayload(response: Response): Promise<unknown> {
  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    return response.json();
  }

  await response.text();
  throw new Error(formatUnexpectedResponseMessage(response.status, contentType));
}

export async function requestGovernance<T>(request: GovernanceRequest): Promise<T> {
  const desktopBridge = window.desktopApi?.requestGovernance;

  if (desktopBridge) {
    const bridgeResponse = await desktopBridge(request);
    if (!bridgeResponse.ok) {
      throw new GovernanceApiError(
        readErrorMessage(bridgeResponse.payload, bridgeResponse.status),
        bridgeResponse.status,
        readErrorCode(bridgeResponse.payload),
        readErrorDetails(bridgeResponse.payload),
      );
    }
    return bridgeResponse.payload as T;
  }

  const requestHeaders: Record<string, string> = {
    Accept: 'application/json',
  };
  const attemptNonce = request.headers?.['X-Coordinator-Attempt-Nonce']?.trim();
  if (attemptNonce) {
    requestHeaders['X-Coordinator-Attempt-Nonce'] = attemptNonce;
  }

  const init: RequestInit = {
    method: request.method,
    headers: requestHeaders,
  };

  if (request.body !== undefined) {
    requestHeaders['Content-Type'] = 'application/json';
    init.body = JSON.stringify(request.body);
  }

  const targetUrl =
    typeof window !== 'undefined' && window.location?.protocol?.startsWith('http')
      ? new URL(request.path, window.location.origin)
      : new URL(request.path, defaultApiBaseUrl);
  const response = await fetch(targetUrl, init);
  const payload = await readJsonPayload(response);

  if (!response.ok) {
    throw new GovernanceApiError(
      readErrorMessage(payload, response.status),
      response.status,
      readErrorCode(payload),
      readErrorDetails(payload),
    );
  }

  return payload as T;
}
