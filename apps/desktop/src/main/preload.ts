import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron';

type DesktopMeta = {
  appName: string;
  appVersion: string;
  platform: NodeJS.Platform;
};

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

const desktopApi = {
  getAppMeta: (): Promise<DesktopMeta> =>
    ipcRenderer.invoke('desktop:get-app-meta') as Promise<DesktopMeta>,
  selectDirectory: (request?: SelectDirectoryRequest): Promise<string | null> =>
    ipcRenderer.invoke('desktop:select-directory', request) as Promise<string | null>,
  selectLocalPdf: (request?: { title?: string }): Promise<string | null> =>
    ipcRenderer.invoke('desktop:select-local-pdf', request) as Promise<string | null>,
  selectAndParseLiteratureImportFile: (): Promise<SelectAndParseLiteratureImportResponse> =>
    ipcRenderer.invoke(
      'desktop:select-and-parse-literature-import',
    ) as Promise<SelectAndParseLiteratureImportResponse>,
  parseDroppedLiteratureImportFile: (file: File): Promise<SelectAndParseLiteratureImportResponse> => {
    const filePath = webUtils.getPathForFile(file);
    if (!filePath) {
      return Promise.resolve({
        canceled: false,
        error: '无法解析拖拽文件的本地路径，请使用文件选择器导入。',
      });
    }
    return ipcRenderer.invoke('desktop:parse-literature-import-path', {
      file_path: filePath,
    }) as Promise<SelectAndParseLiteratureImportResponse>;
  },
  resolveDroppedLocalPdf: (
    file: File,
  ): Promise<{ file_path?: string; error?: string }> => {
    const filePath = webUtils.getPathForFile(file);
    if (!filePath) {
      return Promise.resolve({
        error: '无法解析拖拽 PDF 的本地路径，请使用“选择 PDF”按钮。',
      });
    }
    return ipcRenderer.invoke('desktop:validate-dropped-local-pdf', {
      file_path: filePath,
    }) as Promise<{ file_path?: string; error?: string }>;
  },
  setWindowTheme: (request: SetWindowThemeRequest): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke('desktop:set-window-theme', request) as Promise<{ ok: boolean }>,
  getLiteratureContentProcessingLocalSecrets: (): Promise<LiteratureLocalSecretsStatus> =>
    ipcRenderer.invoke(
      'desktop:get-literature-content-processing-local-secrets',
    ) as Promise<LiteratureLocalSecretsStatus>,
  setLiteratureContentProcessingLocalOpenAIKey: (
    request?: SetLiteratureOpenAIKeyRequest,
  ): Promise<LiteratureLocalSecretsStatus> =>
    ipcRenderer.invoke(
      'desktop:set-literature-content-processing-local-openai-key',
      request,
    ) as Promise<LiteratureLocalSecretsStatus>,
  syncLiteratureContentProcessingLocalSecrets: (): Promise<SyncLiteratureLocalSecretsResponse> =>
    ipcRenderer.invoke(
      'desktop:sync-literature-content-processing-local-secrets',
    ) as Promise<SyncLiteratureLocalSecretsResponse>,
  requestGovernance: (
    request: GovernanceBridgeRequest,
  ): Promise<GovernanceBridgeResponse> =>
    ipcRenderer.invoke('desktop:governance-request', request) as Promise<GovernanceBridgeResponse>,
  requestWorkspacePrivileged: (
    request: WorkspacePrivilegedRequest,
  ): Promise<GovernanceBridgeResponse> =>
    ipcRenderer.invoke(
      'desktop:workspace-privileged-request',
      request,
    ) as Promise<GovernanceBridgeResponse>,
  checkEfProviderIdentity: (): Promise<GovernanceBridgeResponse> =>
    ipcRenderer.invoke('desktop:check-ef-provider-identity') as Promise<GovernanceBridgeResponse>,
  subscribeThreadEvents: (
    input: { workspaceId: string; threadId: string; afterSeq: number },
    onEvent: (event: ThreadStreamEventPayload) => void,
  ): (() => void) => {
    const subscriptionId = `sub_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    const listener = (_evt: IpcRendererEvent, payload: ThreadStreamEventPayload) => {
      if (payload && payload.subscriptionId === subscriptionId) {
        onEvent(payload);
      }
    };
    ipcRenderer.on('desktop:thread-event', listener);
    void ipcRenderer.invoke('desktop:subscribe-thread-events', {
      subscriptionId,
      workspaceId: input.workspaceId,
      threadId: input.threadId,
      afterSeq: input.afterSeq,
    });
    return () => {
      ipcRenderer.removeListener('desktop:thread-event', listener);
      void ipcRenderer.invoke('desktop:unsubscribe-thread-events', { subscriptionId });
    };
  },
};

contextBridge.exposeInMainWorld('desktopApi', desktopApi);
