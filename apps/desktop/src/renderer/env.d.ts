export {};

type GovernanceBridgeRequest = {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  body?: unknown;
  headers?: {
    'X-Coordinator-Attempt-Nonce'?: string;
  };
};

type GovernanceBridgeResponse = {
  ok: boolean;
  status: number;
  payload: unknown;
};

type SelectDirectoryRequest = {
  title?: string;
  defaultPath?: string;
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

type WorkspacePrivilegedRequest = {
  method: 'POST';
  path: string;
  body?: unknown;
};

type ParsedLiteratureImportItem = {
  title: string;
  authors: string[];
  year: number | null;
  doi?: string;
  arxiv_id?: string;
  source_url: string;
  abstract?: string;
};

type SelectAndParseLiteratureImportResponse = {
  canceled: boolean;
  file_path?: string;
  format?: 'bibtex' | 'ris' | 'json' | 'csv';
  items?: ParsedLiteratureImportItem[];
  error?: string;
};

type SetWindowThemeRequest = {
  mode: 'system' | 'light' | 'dark';
  resolvedTheme: 'light' | 'dark';
};

type ThreadStreamEventPayload = {
  subscriptionId: string;
  eventType: string;
  seq?: number;
  data: unknown;
};

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_ENABLE_GOVERNANCE_PANELS?: string;
  readonly VITE_TOPIC_WORKBENCH_V1ABC?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare global {
  interface Window {
    desktopApi?: {
      getAppMeta: () => Promise<{
        appName: string;
        appVersion: string;
        platform: NodeJS.Platform;
      }>;
      selectDirectory: (request?: SelectDirectoryRequest) => Promise<string | null>;
      selectLocalPdf?: (request?: { title?: string }) => Promise<string | null>;
      selectAndParseLiteratureImportFile?: () => Promise<SelectAndParseLiteratureImportResponse>;
      parseDroppedLiteratureImportFile?: (file: File) => Promise<SelectAndParseLiteratureImportResponse>;
      resolveDroppedLocalPdf?: (file: File) => Promise<{ file_path?: string; error?: string }>;
      setWindowTheme?: (request: SetWindowThemeRequest) => Promise<{ ok: boolean }>;
      getLiteratureContentProcessingLocalSecrets: () => Promise<LiteratureLocalSecretsStatus>;
      setLiteratureContentProcessingLocalOpenAIKey: (
        request?: SetLiteratureOpenAIKeyRequest,
      ) => Promise<LiteratureLocalSecretsStatus>;
      syncLiteratureContentProcessingLocalSecrets: () => Promise<SyncLiteratureLocalSecretsResponse>;
      requestGovernance: (
        request: GovernanceBridgeRequest,
      ) => Promise<GovernanceBridgeResponse>;
      requestWorkspacePrivileged?: (
        request: WorkspacePrivilegedRequest,
      ) => Promise<GovernanceBridgeResponse>;
      checkEfProviderIdentity?: () => Promise<GovernanceBridgeResponse>;
      subscribeThreadEvents?: (
        input: { workspaceId: string; threadId: string; afterSeq: number },
        onEvent: (event: ThreadStreamEventPayload) => void,
      ) => () => void;
    };
  }
}
