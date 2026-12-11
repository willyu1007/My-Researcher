import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from 'react';
import type {
  PaperWorkspaceAutonomyMode,
  PaperWorkspaceListItem,
  PaperWorkspaceMaterialDiffResponse,
  PaperWorkspaceMaterialEntry,
  PaperWorkspaceOrchestratorTraceStep,
  PaperWorkspaceProjection,
  PaperWorkspaceProvider,
  PaperWorkspaceThreadSnapshot,
} from '@paper-engineering-assistant/shared/research-lifecycle/paper-workspace-contracts';
import type { ThemeMode } from '../theme';
import {
  GovernanceApiError,
  isDesktopClientAvailable,
  paperWorkspaceApi,
} from './paper-workspace-api';
import {
  PaperWorkspaceSidebar,
  type SidebarActiveSurface,
} from './PaperWorkspaceSidebar';
import {
  PaperWorkspaceRightPanel,
  type RightPanelTab,
} from './PaperWorkspaceRightPanel';
import { InlineDecisionCards } from './InlineDecisionCards';
import { ExperimentAndWritingCards } from './ExperimentAndWritingCards';
import {
  PaperWritingEntryCard,
  type PaperWritingLaunchContext,
} from '../paper-writing/PaperWritingEntryCard';
import { QuickAddLiteratureModal } from './QuickAddLiteratureModal';
import { WorkspaceLiteratureView } from './WorkspaceLiteratureView';
import { LiteratureContentProcessingSettingsPanel } from '../literature/settings/LiteratureContentProcessingSettingsPanel';
import {
  AdoptPaperModal,
  ConfirmDeletePaperModal,
  NewPaperModal,
  RenamePaperModal,
} from './WorkspaceModals';

function renderInlineMarkdown(text: string): ReactNode[] {
  const tokens = text.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/g);
  return tokens.map((token, idx) => {
    if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
      return <strong key={idx}>{token.slice(2, -2)}</strong>;
    }
    if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
      return <code key={idx}>{token.slice(1, -1)}</code>;
    }
    return <Fragment key={idx}>{token}</Fragment>;
  });
}

function renderAssistantMarkdown(markdown: string): ReactNode {
  const blocks = markdown.trim().split(/\n{2,}/);
  return blocks.map((block, bIdx) => {
    const lines = block.split('\n');
    const isList = lines.length > 0 && lines.every((line) => /^\s*[-*]\s+/.test(line));
    if (isList) {
      return (
        <ul className="pw-md-list" key={bIdx}>
          {lines.map((line, lIdx) => (
            <li key={lIdx}>{renderInlineMarkdown(line.replace(/^\s*[-*]\s+/, ''))}</li>
          ))}
        </ul>
      );
    }
    return (
      <p className="pw-md-p" key={bIdx}>
        {lines.map((line, lIdx) => (
          <Fragment key={lIdx}>
            {lIdx > 0 && <br />}
            {renderInlineMarkdown(line)}
          </Fragment>
        ))}
      </p>
    );
  });
}

export interface PaperWorkspaceDeliveryUnknownDraft {
  id: string;
  clientSubmissionId: string;
  text: string;
  priorMessageCount: number;
  autonomyMode: PaperWorkspaceAutonomyMode;
  provider: PaperWorkspaceProvider;
  status: 'unknown' | 'confirmed_undelivered';
}

export interface PaperWorkspaceDraftStore {
  composerDrafts: Record<string, string>;
  deliveryUnknownDrafts: Record<string, PaperWorkspaceDeliveryUnknownDraft[]>;
}

export interface PaperWorkspaceShellProps {
  platform: NodeJS.Platform;
  themeMode: ThemeMode;
  onChangeThemeMode: (mode: ThemeMode) => void;
  onOpenTool: (
    tool: 'literature_advanced' | 'experiment_foundation' | 'paper_writing',
    context?: PaperWritingLaunchContext,
  ) => void;
  draftStore?: PaperWorkspaceDraftStore;
  onDraftStoreChange?: Dispatch<SetStateAction<PaperWorkspaceDraftStore>>;
}

// R41-P2-5: Strictness ordering used to clamp retried uncertain drafts so retries never escalate
// above the original turn's autonomy mode while still honoring any stricter current mode/limit.
const AUTONOMY_MODE_PERMISSIVENESS: Record<PaperWorkspaceAutonomyMode, number> = {
  discuss_only: 0,
  confirm_each_step: 1,
  stop_at_human_gates: 2,
  auto_safe: 3,
};

function stricterAutonomyMode(
  a: PaperWorkspaceAutonomyMode,
  b: PaperWorkspaceAutonomyMode,
): PaperWorkspaceAutonomyMode {
  return AUTONOMY_MODE_PERMISSIVENESS[a] <= AUTONOMY_MODE_PERMISSIVENESS[b] ? a : b;
}

export function PaperWorkspaceShell({
  platform,
  themeMode,
  onChangeThemeMode,
  onOpenTool,
  draftStore: externalDraftStore,
  onDraftStoreChange,
}: PaperWorkspaceShellProps) {
  const desktopWriteReady = isDesktopClientAvailable();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [rightPanelOpen, setRightPanelOpen] = useState(true);
  const [rightPanelTab, setRightPanelTab] = useState<RightPanelTab>('progress');
  const [activeSurface, setActiveSurface] = useState<SidebarActiveSurface>('chat');

  const [workspaces, setWorkspaces] = useState<PaperWorkspaceListItem[]>([]);
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string | null>(null);
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<PaperWorkspaceThreadSnapshot | null>(null);
  const [projection, setProjection] = useState<PaperWorkspaceProjection | null>(null);
  const [materials, setMaterials] = useState<PaperWorkspaceMaterialEntry[]>([]);
  const [materialsLoadedForWsId, setMaterialsLoadedForWsId] = useState<string | null>(null);
  const [loadingMaterials, setLoadingMaterials] = useState(false);
  const [selectedDiff, setSelectedDiff] = useState<PaperWorkspaceMaterialDiffResponse | null>(null);
  const [loadingDiff, setLoadingDiff] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [listBannerError, setListBannerError] = useState<string | null>(null);

  // R44-P2-4 & R45-P2-2: Support a single atomic lifted draft store from App.tsx so opening
  // legacy tools never drops unsent drafts or retries, and late 4xx rejections after remount
  // decide restore-vs-queue against the current lifted state rather than a stale unmounted ref.
  const [localDraftStore, setLocalDraftStore] = useState<PaperWorkspaceDraftStore>({
    composerDrafts: {},
    deliveryUnknownDrafts: {},
  });
  const draftStore = externalDraftStore ?? localDraftStore;
  const setDraftStore = onDraftStoreChange ?? setLocalDraftStore;
  const composerDrafts = draftStore.composerDrafts;
  const deliveryUnknownDrafts = draftStore.deliveryUnknownDrafts;
  const setComposerDrafts = useCallback<Dispatch<SetStateAction<Record<string, string>>>>(
    (updater) => {
      setDraftStore((prev) => {
        const next = typeof updater === 'function' ? updater(prev.composerDrafts) : updater;
        return next === prev.composerDrafts ? prev : { ...prev, composerDrafts: next };
      });
    },
    [setDraftStore],
  );
  const setDeliveryUnknownDrafts = useCallback<
    Dispatch<SetStateAction<Record<string, PaperWorkspaceDeliveryUnknownDraft[]>>>
  >(
    (updater) => {
      setDraftStore((prev) => {
        const next = typeof updater === 'function' ? updater(prev.deliveryUnknownDrafts) : updater;
        return next === prev.deliveryUnknownDrafts ? prev : { ...prev, deliveryUnknownDrafts: next };
      });
    },
    [setDraftStore],
  );
  const [searchFocusSignal, setSearchFocusSignal] = useState(0);
  const [provider, setProvider] = useState<PaperWorkspaceProvider>('codex');
  const [autonomyMode, setAutonomyMode] = useState<PaperWorkspaceAutonomyMode>(
    desktopWriteReady ? 'stop_at_human_gates' : 'discuss_only',
  );
  const [sendingByThread, setSendingByThread] = useState<Record<string, boolean>>({});
  const [stoppingByThread, setStoppingByThread] = useState<Record<string, boolean>>({});
  const [activeSseRunByThread, setActiveSseRunByThread] = useState<Record<string, string>>({});
  const [liveUserMessages, setLiveUserMessages] = useState<Array<{ id: string; content_markdown: string }>>([]);
  const [liveTraceSteps, setLiveTraceSteps] = useState<PaperWorkspaceOrchestratorTraceStep[]>([]);
  const [streamingText, setStreamingText] = useState('');

  // Modals
  const [newPaperOpen, setNewPaperOpen] = useState(false);
  const [adoptPaperOpen, setAdoptPaperOpen] = useState(false);
  const [quickAddLitOpen, setQuickAddLitOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<PaperWorkspaceListItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PaperWorkspaceListItem | null>(null);
  const [branchSource, setBranchSource] = useState<PaperWorkspaceListItem | null>(null);
  const [litRefreshSignal, setLitRefreshSignal] = useState(0);

  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const selectedWorkspaceIdRef = useRef<string | null>(selectedWorkspaceId);
  selectedWorkspaceIdRef.current = selectedWorkspaceId;
  const selectedThreadIdRef = useRef<string | null>(selectedThreadId);
  selectedThreadIdRef.current = selectedThreadId;
  const fetchGenerationRef = useRef(0);
  const materialsRequestGenRef = useRef(0);
  const materialDiffRequestSeqRef = useRef(0);
  const selectedDiffPathRef = useRef<string | null>(null);
  const rightPanelOpenRef = useRef(rightPanelOpen);
  rightPanelOpenRef.current = rightPanelOpen;
  const rightPanelTabRef = useRef(rightPanelTab);
  rightPanelTabRef.current = rightPanelTab;
  // R47-P1-1: Track preference revision counters per-thread (`wsId:threadId`) so saving a
  // preference on thread A never invalidates a concurrent snapshot load on thread B.
  const threadPrefSeqByThreadRef = useRef<Record<string, number>>({});
  const getThreadPrefSeq = (threadKey: string): number =>
    threadPrefSeqByThreadRef.current[threadKey] ?? 0;
  const bumpThreadPrefSeq = (threadKey: string): number => {
    const next = (threadPrefSeqByThreadRef.current[threadKey] ?? 0) + 1;
    threadPrefSeqByThreadRef.current[threadKey] = next;
    return next;
  };
  const pendingAutonomyModeRef = useRef<
    Record<string, { mode: PaperWorkspaceAutonomyMode; seq: number; failed?: boolean }>
  >({});
  const pendingProviderRef = useRef<
    Record<string, { provider: PaperWorkspaceProvider; seq: number; failed?: boolean }>
  >({});
  // R46-P1-1: Retain server-acknowledged mode/provider timestamps until a snapshot known to be
  // at least as new arrives, preventing an older in-flight snapshot from restoring a permissive mode.
  const acknowledgedAutonomyModeRef = useRef<
    Record<string, { mode: PaperWorkspaceAutonomyMode; updatedAt: string }>
  >({});
  const acknowledgedProviderRef = useRef<
    Record<string, { provider: PaperWorkspaceProvider; updatedAt: string }>
  >({});
  const activeSubmissionByThreadRef = useRef<Record<string, string>>({});
  const activeRunIdByThreadRef = useRef<Record<string, string>>({});
  const snapshotRef = useRef<PaperWorkspaceThreadSnapshot | null>(null);
  snapshotRef.current = snapshot;
  const lastAppliedSeqRef = useRef(0);

  // R37-P2-2: Keep rendered state synchronized with SSE-observed active runs so turns admitted
  // by another client immediately switch this window's composer from Send to Stop.
  const setObservedActiveRun = useCallback((threadKey: string, runId: string | null) => {
    if (!threadKey) return;
    if (runId) {
      if (runId !== '__sse_active__') {
        activeRunIdByThreadRef.current[threadKey] = runId;
      }
      setActiveSseRunByThread((prev) =>
        prev[threadKey] === runId ? prev : { ...prev, [threadKey]: runId },
      );
    } else {
      delete activeRunIdByThreadRef.current[threadKey];
      setActiveSseRunByThread((prev) => {
        if (!(threadKey in prev)) return prev;
        const next = { ...prev };
        delete next[threadKey];
        return next;
      });
    }
  }, []);

  const activeDraftKey =
    selectedWorkspaceId && selectedThreadId ? `${selectedWorkspaceId}:${selectedThreadId}` : '';
  const composerText = activeDraftKey ? (composerDrafts[activeDraftKey] ?? '') : '';
  const activeDeliveryUnknownDrafts = activeDraftKey
    ? (deliveryUnknownDrafts[activeDraftKey] ?? [])
    : [];
  const visibleBannerError = bannerError ?? listBannerError;
  const updateComposerText = (next: string) => {
    if (!activeDraftKey) return;
    setComposerDrafts((prev) => ({ ...prev, [activeDraftKey]: next }));
  };

  const activeListItem = useMemo(
    () => workspaces.find((w) => w.workspace.id === selectedWorkspaceId) ?? null,
    [workspaces, selectedWorkspaceId],
  );
  const activeWorkspace =
    activeListItem?.workspace
    ?? (snapshot?.workspace.id === selectedWorkspaceId ? snapshot.workspace : null);

  const refreshWorkspaceList = useCallback(async () => {
    try {
      const res = await paperWorkspaceApi.listWorkspaces(false);
      setWorkspaces(res.items);
      // R10-P2-3: Clear only list-loading errors on a successful sidebar refresh so turn/action
      // errors remain visible until the user starts another action or switches workspace.
      setListBannerError(null);
      const currentId = selectedWorkspaceIdRef.current;
      const stillPresent = currentId
        ? res.items.some((item) => item.workspace.id === currentId)
        : false;
      if (!stillPresent) {
        const next =
          res.items.find((item) => item.workspace.shelf_status === 'active') ?? res.items[0] ?? null;
        setSelectedWorkspaceId(next ? next.workspace.id : null);
        const visibleLastThread =
          next?.workspace.last_active_thread_id
          && next.threads.some((t) => t.id === next.workspace.last_active_thread_id)
            ? next.workspace.last_active_thread_id
            : null;
        setSelectedThreadId(next ? (visibleLastThread ?? next.threads[0]?.id ?? null) : null);
      }
    } catch (err) {
      setListBannerError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  // R35-P2-6: Fetch workspace materials independently so opening/refreshing a thread or subscribing
  // to live SSE never blocks on a potentially large directory scan & SHA-256 hash pass.
  const refreshWorkspaceMaterials = useCallback(async (wsId: string | null) => {
    if (!wsId || selectedWorkspaceIdRef.current !== wsId) {
      return;
    }
    const reqGen = ++materialsRequestGenRef.current;
    const isStillCurrent = () =>
      materialsRequestGenRef.current === reqGen && selectedWorkspaceIdRef.current === wsId;

    setLoadingMaterials(true);
    try {
      const mat = await paperWorkspaceApi.listMaterials(wsId);
      if (!isStillCurrent()) {
        return;
      }
      setMaterials(mat.entries);
      setMaterialsLoadedForWsId(wsId);
      // R23-P2-5: Revalidate any open material diff against the refreshed directory listing so
      // external edits or new workspace writes never leave stale diff contents or disk hashes.
      const openDiffPath = selectedDiffPathRef.current;
      if (openDiffPath) {
        const stillPresent = mat.entries.some((entry) => entry.rel_path === openDiffPath);
        if (!stillPresent) {
          materialDiffRequestSeqRef.current += 1;
          selectedDiffPathRef.current = null;
          setSelectedDiff(null);
          setLoadingDiff(false);
        } else {
          const diffSeq = ++materialDiffRequestSeqRef.current;
          setLoadingDiff(true);
          void paperWorkspaceApi
            .getMaterialDiff(wsId, openDiffPath)
            .then((freshDiff) => {
              if (
                materialDiffRequestSeqRef.current === diffSeq
                && selectedWorkspaceIdRef.current === wsId
              ) {
                setSelectedDiff(freshDiff);
              }
            })
            .catch(() => {
              if (
                materialDiffRequestSeqRef.current === diffSeq
                && selectedWorkspaceIdRef.current === wsId
              ) {
                selectedDiffPathRef.current = null;
                setSelectedDiff(null);
              }
            })
            .finally(() => {
              if (
                materialDiffRequestSeqRef.current === diffSeq
                && selectedWorkspaceIdRef.current === wsId
              ) {
                setLoadingDiff(false);
              }
            });
        }
      }
    } catch (err) {
      if (isStillCurrent()) {
        setBannerError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (isStillCurrent()) {
        setLoadingMaterials(false);
      }
    }
  }, []);

  const refreshActiveWorkspaceDetails = useCallback(
    async (wsId: string | null, thId: string | null) => {
      // R8-P2-5: Ignore stale refreshes for previously-selected workspaces/threads BEFORE
      // incrementing fetchGenerationRef so a late callback from thread A never cancels thread B's load.
      if (selectedWorkspaceIdRef.current !== wsId || selectedThreadIdRef.current !== thId) {
        return;
      }
      const requestGen = ++fetchGenerationRef.current;
      const targetDraftKey = wsId && thId ? `${wsId}:${thId}` : null;
      const startedPrefSeq = targetDraftKey ? getThreadPrefSeq(targetDraftKey) : 0;
      const isCurrentTarget = () =>
        requestGen === fetchGenerationRef.current
        && selectedWorkspaceIdRef.current === wsId
        && selectedThreadIdRef.current === thId;

      if (!wsId) {
        materialsRequestGenRef.current += 1;
        materialDiffRequestSeqRef.current += 1;
        selectedDiffPathRef.current = null;
        setSnapshot(null);
        setProjection(null);
        setMaterials([]);
        setMaterialsLoadedForWsId(null);
        setLoadingMaterials(false);
        setSelectedDiff(null);
        setLoadingDiff(false);
        setStreamingText('');
        return;
      }
      if (rightPanelOpenRef.current && rightPanelTabRef.current === 'materials') {
        void refreshWorkspaceMaterials(wsId);
      }
      try {
        const [proj, snap] = await Promise.all([
          paperWorkspaceApi.getProjection(wsId),
          thId ? paperWorkspaceApi.getThreadSnapshot(wsId, thId) : Promise.resolve(null),
        ]);
        if (!isCurrentTarget()) {
          return;
        }
        setProjection(proj);
        if (snap) {
          // R38-P2-2 & R40-P1-1: Compare against the live SSE cursor BEFORE updating it.
          // Apply recovery snapshots even when snapshot_seq is unchanged (e.g. backend restart
          // reconciled running -> interrupted_recoverable without appending a new event), while
          // still preserving live SSE overlays whenever prevAppliedSeq > snap.snapshot_seq.
          const prevAppliedSeq = lastAppliedSeqRef.current;
          const currentSnap = snapshotRef.current;
          const sameThreadLoaded =
            currentSnap?.workspace.id === snap.workspace.id
            && currentSnap?.thread.id === snap.thread.id;
          const snapshotBehindLiveSse = sameThreadLoaded && prevAppliedSeq > snap.snapshot_seq;
          lastAppliedSeqRef.current = Math.max(prevAppliedSeq, snap.snapshot_seq);
          if (
            !sameThreadLoaded
            || (!snapshotBehindLiveSse && snap.snapshot_seq >= (currentSnap?.snapshot_seq ?? -1))
            || snap.snapshot_seq > (currentSnap?.snapshot_seq ?? -1)
          ) {
            setSnapshot(snap);
            snapshotRef.current = snap;
          }
          const snapshotDraftKey = `${snap.workspace.id}:${snap.thread.id}`;
          // R23-P1-3, R24-P1-2, R46-P1-1 & R47-P1-1: Preserve any explicit local mode/provider
          // choice for THIS exact thread that is pending, failed, changed/acknowledged AFTER this
          // thread's snapshot fetch began, OR acknowledged at a newer updated_at than this snapshot.
          const currentThreadPrefSeq = getThreadPrefSeq(snapshotDraftKey);
          const pendingProv = pendingProviderRef.current[snapshotDraftKey];
          const ackProv = acknowledgedProviderRef.current[snapshotDraftKey];
          if (pendingProv) {
            setProvider(pendingProv.provider);
          } else if (startedPrefSeq === currentThreadPrefSeq) {
            if (ackProv && snap.thread.updated_at < ackProv.updatedAt) {
              setProvider(ackProv.provider);
            } else {
              if (ackProv && snap.thread.updated_at >= ackProv.updatedAt) {
                delete acknowledgedProviderRef.current[snapshotDraftKey];
              }
              setProvider(snap.thread.provider);
            }
          }
          const pendingMode = pendingAutonomyModeRef.current[snapshotDraftKey];
          const ackMode = acknowledgedAutonomyModeRef.current[snapshotDraftKey];
          if (pendingMode) {
            setAutonomyMode(desktopWriteReady ? pendingMode.mode : 'discuss_only');
          } else if (startedPrefSeq === currentThreadPrefSeq) {
            if (ackMode && snap.thread.updated_at < ackMode.updatedAt) {
              setAutonomyMode(desktopWriteReady ? ackMode.mode : 'discuss_only');
            } else {
              if (ackMode && snap.thread.updated_at >= ackMode.updatedAt) {
                delete acknowledgedAutonomyModeRef.current[snapshotDraftKey];
              }
              setAutonomyMode(desktopWriteReady ? snap.thread.autonomy_mode : 'discuss_only');
            }
          }
          const runIsActive = snap.active_run?.run_status === 'running';
          if (!snapshotBehindLiveSse) {
            if (runIsActive) {
              setObservedActiveRun(snapshotDraftKey, snap.active_run?.id ?? '__sse_active__');
            } else {
              setObservedActiveRun(snapshotDraftKey, null);
            }
            setStreamingText(runIsActive ? snap.active_run?.partial_assistant_text ?? '' : '');
            setLiveUserMessages([]);
            setLiveTraceSteps(runIsActive ? (snap.active_run?.orchestrator_trace ?? []) : []);
            // R6-P2-6 & R7-P2-8: Reconcile local stopping/sending flags with snapshot state using the
            // exact composite workspaceId:threadId key so reopening a settled thread never leaves
            // the composer permanently stuck on "stopping".
            if (!runIsActive) {
              setStoppingByThread((prev) =>
                prev[snapshotDraftKey] ? { ...prev, [snapshotDraftKey]: false } : prev,
              );
              setSendingByThread((prev) =>
                prev[snapshotDraftKey] ? { ...prev, [snapshotDraftKey]: false } : prev,
              );
            }
          } else if (runIsActive && snap.active_run?.id && !activeRunIdByThreadRef.current[snapshotDraftKey]) {
            setObservedActiveRun(snapshotDraftKey, snap.active_run.id);
          }
          // R10-P2-2, R12-P2-6, R17-P2-2, R40-P2-1 & R45-P2-2: Reconcile preserved delivery-unknown
          // drafts strictly by persisted client_submission_id against the live lifted store (never
          // a stale component ref), and never auto-downgrade transport-dropped 'unknown' drafts.
          setDraftStore((prev) => {
            const pendingList = prev.deliveryUnknownDrafts[snapshotDraftKey];
            if (!pendingList || pendingList.length === 0) return prev;
            const remaining = pendingList.filter(
              (entry) =>
                !snap.messages.some(
                  (msg) =>
                    msg.role === 'user'
                    && msg.bound_action_ref?.client_submission_id === entry.clientSubmissionId,
                ),
            );
            if (remaining.length === pendingList.length) return prev;
            const nextDelivery = { ...prev.deliveryUnknownDrafts };
            if (remaining.length === 0) {
              delete nextDelivery[snapshotDraftKey];
            } else {
              nextDelivery[snapshotDraftKey] = remaining;
            }
            return {
              ...prev,
              deliveryUnknownDrafts: nextDelivery,
            };
          });
        } else {
          setSnapshot(null);
          lastAppliedSeqRef.current = 0;
          setStreamingText('');
          setLiveUserMessages([]);
          setLiveTraceSteps([]);
        }
      } catch (err) {
        if (!isCurrentTarget()) {
          return;
        }
        setBannerError(err instanceof Error ? err.message : String(err));
      }
    },
    [refreshWorkspaceMaterials, setObservedActiveRun],
  );

  useEffect(() => {
    void refreshWorkspaceList();
  }, [refreshWorkspaceList]);

  // R12-P3-1: Wire platform-specific Cmd/Ctrl+N (New Paper, disabled in read-only browser preview)
  // and Cmd/Ctrl+K (open sidebar & focus paper search) matching approved Panel B.
  useEffect(() => {
    const isMac = platform === 'darwin';
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.altKey || event.shiftKey) return;
      const primaryMod = isMac
        ? event.metaKey && !event.ctrlKey
        : event.ctrlKey && !event.metaKey;
      if (!primaryMod) return;
      const key = event.key.toLowerCase();
      if (key === 'k') {
        event.preventDefault();
        setSidebarCollapsed(false);
        setSearchFocusSignal((n) => n + 1);
      } else if (key === 'n') {
        event.preventDefault();
        if (desktopWriteReady) {
          setNewPaperOpen(true);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [platform, desktopWriteReady]);

  useEffect(() => {
    // Clear paper/thread-scoped state immediately on selection change so Paper A's
    // transcript or decision card can never render under Paper B's title.
    materialsRequestGenRef.current += 1;
    materialDiffRequestSeqRef.current += 1;
    selectedDiffPathRef.current = null;
    lastAppliedSeqRef.current = 0;
    snapshotRef.current = null;
    setSnapshot(null);
    setProjection(null);
    setMaterials([]);
    setMaterialsLoadedForWsId(null);
    setLoadingMaterials(false);
    setSelectedDiff(null);
    setLoadingDiff(false);
    setStreamingText('');
    setLiveUserMessages([]);
    setLiveTraceSteps([]);
    setBannerError(null);
    void refreshActiveWorkspaceDetails(selectedWorkspaceId, selectedThreadId);
  }, [selectedWorkspaceId, selectedThreadId, refreshActiveWorkspaceDetails]);

  // R36-P2-4: Revalidate materials & any open diff whenever the Materials tab becomes visible
  // (including reopening the right panel or switching back from Progress/Experiment), while
  // keeping directory scanning completely decoupled from chat snapshot & SSE loading.
  useEffect(() => {
    if (rightPanelOpen && rightPanelTab === 'materials' && selectedWorkspaceId) {
      void refreshWorkspaceMaterials(selectedWorkspaceId);
    }
  }, [
    rightPanelOpen,
    rightPanelTab,
    selectedWorkspaceId,
    refreshWorkspaceMaterials,
  ]);

  // Live SSE subscription (via Electron main-process bridge or browser EventSource fallback)
  useEffect(() => {
    if (
      !selectedWorkspaceId
      || !selectedThreadId
      || !snapshot
      || snapshot.workspace.id !== selectedWorkspaceId
      || snapshot.thread.id !== selectedThreadId
    ) {
      return;
    }

    const subscribedWsId = selectedWorkspaceId;
    const subscribedThreadId = selectedThreadId;
    const subscribedThreadKey = `${subscribedWsId}:${subscribedThreadId}`;
    const afterSeq = snapshot.snapshot_seq;
    lastAppliedSeqRef.current = Math.max(lastAppliedSeqRef.current, afterSeq);
    const handleEvent = (eventType: string, data: unknown) => {
      if (
        selectedWorkspaceIdRef.current !== subscribedWsId
        || selectedThreadIdRef.current !== subscribedThreadId
      ) {
        return;
      }
      if (eventType === 'reset_required') {
        void refreshActiveWorkspaceDetails(subscribedWsId, subscribedThreadId);
        return;
      }
      const seq =
        data && typeof data === 'object' && typeof (data as { seq?: unknown }).seq === 'number'
          ? (data as { seq: number }).seq
          : null;
      if (seq !== null) {
        if (seq <= lastAppliedSeqRef.current) {
          return;
        }
        lastAppliedSeqRef.current = seq;
      }
      const payload =
        data && typeof data === 'object'
          ? ((data as { payload?: Record<string, unknown> }).payload ?? {})
          : {};
      const eventRunId =
        data && typeof data === 'object' && typeof (data as { operator_run_id?: unknown }).operator_run_id === 'string'
          ? (data as { operator_run_id: string }).operator_run_id
          : (typeof payload.run_id === 'string' ? payload.run_id : null);
      const settledInSnapshot =
        Boolean(eventRunId)
        && snapshotRef.current?.workspace.id === subscribedWsId
        && snapshotRef.current?.thread.id === subscribedThreadId
        && snapshotRef.current?.active_run?.id === eventRunId
        && snapshotRef.current.active_run.run_status !== 'running';
      if (
        eventType === 'turn_started'
        || eventType === 'user_message_committed'
        || eventType === 'trace_step'
        || eventType === 'assistant_delta'
        || (eventType === 'turn_interrupt_requested' && !settledInSnapshot)
      ) {
        setObservedActiveRun(
          subscribedThreadKey,
          eventRunId ?? activeRunIdByThreadRef.current[subscribedThreadKey] ?? '__sse_active__',
        );
      }
      if (eventType === 'user_message_committed') {
        const msgId = typeof payload.message_id === 'string' ? payload.message_id : `live_${Date.now()}`;
        const contentMd = typeof payload.content_markdown === 'string' ? payload.content_markdown : '';
        if (contentMd) {
          setLiveUserMessages((prev) =>
            prev.some((m) => m.id === msgId) ? prev : [...prev, { id: msgId, content_markdown: contentMd }],
          );
        }
      } else if (eventType === 'trace_step') {
        const step = payload.step as PaperWorkspaceOrchestratorTraceStep | undefined;
        if (step && typeof step.id === 'string' && typeof step.label === 'string') {
          setLiveTraceSteps((prev) =>
            prev.some((s) => s.id === step.id) ? prev : [...prev, step],
          );
        }
      } else if (eventType === 'turn_interrupt_requested') {
        if (!settledInSnapshot) {
          setStoppingByThread((prev) => ({ ...prev, [subscribedThreadKey]: true }));
        }
      } else if (eventType === 'assistant_delta') {
        if (typeof payload.delta === 'string') {
          setStreamingText((prev) => prev + payload.delta);
        }
      } else if (
        eventType === 'turn_completed'
        || eventType === 'turn_failed'
        || eventType === 'turn_cancelled'
        || eventType === 'turn_interrupted'
        || eventType === 'proposal_created'
        || eventType === 'proposal_approved'
        || eventType === 'proposal_rejected'
        || eventType === 'proposal_failed'
        || eventType === 'command_ambiguous'
        || eventType === 'command_reconciled'
        || eventType === 'workspace_file_written'
      ) {
        if (
          eventType === 'turn_completed'
          || eventType === 'turn_failed'
          || eventType === 'turn_cancelled'
          || eventType === 'turn_interrupted'
        ) {
          setObservedActiveRun(subscribedThreadKey, null);
        }
        setStreamingText('');
        setLiveUserMessages([]);
        setLiveTraceSteps([]);
        setStoppingByThread((prev) => {
          if (!prev[subscribedThreadKey]) return prev;
          const next = { ...prev };
          delete next[subscribedThreadKey];
          return next;
        });
        void refreshActiveWorkspaceDetails(subscribedWsId, subscribedThreadId);
        void refreshWorkspaceList();
      }
    };

    if (window.desktopApi?.subscribeThreadEvents) {
      return window.desktopApi.subscribeThreadEvents(
        { workspaceId: subscribedWsId, threadId: subscribedThreadId, afterSeq },
        (evt) => handleEvent(evt.eventType, evt.data),
      );
    }

    if (typeof EventSource !== 'undefined') {
      // R30-P2-5 & R31-P2-3: Reload thread snapshot & workspace list on EventSource reconnect,
      // and reopen with bounded backoff when a backend restart returns 502 and Chrome moves the
      // EventSource to CLOSED (cancelling any pending timer when the user switches threads).
      let cancelled = false;
      let es: EventSource | null = null;
      let reconnectTimer: number | null = null;
      let reconnectAttempt = 0;
      let latestSeq = afterSeq;
      let hasOpenedOnce = false;
      const MAX_RECONNECT_ATTEMPTS = 12;

      const eventTypes = [
        'reset_required',
        'turn_started',
        'user_message_committed',
        'trace_step',
        'turn_interrupt_requested',
        'assistant_delta',
        'turn_completed',
        'turn_failed',
        'turn_cancelled',
        'turn_interrupted',
        'proposal_created',
        'proposal_approved',
        'proposal_rejected',
        'proposal_failed',
        'command_ambiguous',
        'command_reconciled',
        'workspace_file_written',
      ];

      // R39-P2-4: Preserve existing streamed text, trace steps, and active-run state across
      // SSE reconnect until the fresh snapshot arrives so no already-received prefix is wiped
      // when a new delta arrives while the snapshot request is in flight.
      const triggerReconnectRefresh = () => {
        void refreshActiveWorkspaceDetails(subscribedWsId, subscribedThreadId);
        void refreshWorkspaceList();
      };

      const scheduleReopen = () => {
        if (cancelled || reconnectTimer !== null || reconnectAttempt >= MAX_RECONNECT_ATTEMPTS) {
          return;
        }
        const delayMs = Math.min(500 * 2 ** reconnectAttempt, 8000);
        reconnectAttempt += 1;
        reconnectTimer = window.setTimeout(() => {
          reconnectTimer = null;
          if (!cancelled) {
            connect(true);
          }
        }, delayMs);
      };

      const connect = (isReopen: boolean) => {
        if (cancelled) return;
        const url = `/paper-workspaces/${encodeURIComponent(subscribedWsId)}/threads/${encodeURIComponent(subscribedThreadId)}/events?after_seq=${latestSeq}`;
        const currentEs = new EventSource(url);
        es = currentEs;

        currentEs.addEventListener('open', () => {
          if (cancelled || es !== currentEs) return;
          reconnectAttempt = 0;
          if (hasOpenedOnce || isReopen) {
            triggerReconnectRefresh();
          }
          hasOpenedOnce = true;
        });

        currentEs.addEventListener('error', () => {
          if (cancelled || es !== currentEs) return;
          if (currentEs.readyState === EventSource.CLOSED) {
            currentEs.close();
            es = null;
            scheduleReopen();
          }
        });

        eventTypes.forEach((type) => {
          currentEs.addEventListener(type, (msgEvent) => {
            if (cancelled || es !== currentEs) return;
            const rawEvent = msgEvent as MessageEvent;
            let parsed: unknown = null;
            try {
              parsed = JSON.parse(rawEvent.data);
            } catch {
              parsed = null;
            }
            if (
              parsed
              && typeof parsed === 'object'
              && typeof (parsed as { seq?: unknown }).seq === 'number'
              && (parsed as { seq: number }).seq > latestSeq
            ) {
              latestSeq = (parsed as { seq: number }).seq;
            } else if (rawEvent.lastEventId) {
              const idNum = Number(rawEvent.lastEventId);
              if (Number.isFinite(idNum) && idNum > latestSeq) {
                latestSeq = idNum;
              }
            }
            handleEvent(type, parsed);
          });
        });
      };

      connect(false);
      return () => {
        cancelled = true;
        if (reconnectTimer !== null) {
          window.clearTimeout(reconnectTimer);
          reconnectTimer = null;
        }
        if (es) {
          es.close();
          es = null;
        }
      };
    }
    return undefined;
  }, [
    selectedWorkspaceId,
    selectedThreadId,
    snapshot?.workspace.id,
    snapshot?.thread.id,
    snapshot?.snapshot_seq,
    refreshActiveWorkspaceDetails,
    refreshWorkspaceList,
    setObservedActiveRun,
  ]);

  // Auto-scroll chat stream when new messages or live trace steps arrive
  useEffect(() => {
    const el = chatScrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [snapshot?.messages.length, liveUserMessages.length, liveTraceSteps.length, streamingText]);

  const handleSendTurn = async (
    overrideText?: string,
    retryOptions?: {
      clientSubmissionId?: string;
      autonomyMode?: PaperWorkspaceAutonomyMode;
      provider?: PaperWorkspaceProvider;
    },
  ) => {
    const isOverride = typeof overrideText === 'string';
    const isRetrySubmission = Boolean(retryOptions?.clientSubmissionId?.trim());
    const text = (isOverride ? overrideText : composerText).trim();
    const targetWsId = selectedWorkspaceId;
    const targetThId = selectedThreadId;
    if (!targetWsId || !targetThId) return;
    const submittedDraftKey = `${targetWsId}:${targetThId}`;
    // R39-P3-1: Share the exact active-run guard (including cross-client SSE-observed runs)
    // across both keyboard Enter submission and the Send/Stop button so Enter never wipes the
    // composer or live streaming text while another client owns the active turn.
    if (
      !text
      || sendingByThread[submittedDraftKey]
      || stoppingByThread[submittedDraftKey]
      || Boolean(activeSseRunByThread[submittedDraftKey])
      || Boolean(activeRunIdByThreadRef.current[submittedDraftKey])
      || !snapshot
      || snapshot.workspace.id !== targetWsId
      || snapshot.thread.id !== targetThId
      || snapshot.active_run?.run_status === 'running'
    ) {
      return;
    }
    // R47-P1-1: Fall back to the loaded thread's own persisted snapshot preference (never stale
    // cross-thread React state from a previously viewed thread).
    const currentExplicitMode =
      pendingAutonomyModeRef.current[submittedDraftKey]?.mode
      ?? acknowledgedAutonomyModeRef.current[submittedDraftKey]?.mode
      ?? snapshot.thread.autonomy_mode;
    const currentAllowedMode: PaperWorkspaceAutonomyMode = desktopWriteReady
      ? currentExplicitMode
      : 'discuss_only';
    // R41-P2-5: Preserve the original turn's autonomy mode on retries while still clamping to any
    // stricter current mode (e.g., user switched to discuss_only or dropped to read-only preview).
    const originAutonomyMode: PaperWorkspaceAutonomyMode =
      retryOptions?.autonomyMode ?? currentAllowedMode;
    const effectiveMode: PaperWorkspaceAutonomyMode = retryOptions?.autonomyMode
      ? stricterAutonomyMode(retryOptions.autonomyMode, currentAllowedMode)
      : currentAllowedMode;
    const explicitProvider: PaperWorkspaceProvider =
      retryOptions?.provider
      ?? pendingProviderRef.current[submittedDraftKey]?.provider
      ?? acknowledgedProviderRef.current[submittedDraftKey]?.provider
      ?? snapshot.thread.provider;
    const clientSubmissionId =
      retryOptions?.clientSubmissionId?.trim()
      || `sub_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    const removeRecoveryEntryBySubmissionId = (draftKey: string, submissionId: string) => {
      setDeliveryUnknownDrafts((prev) => {
        const list = prev[draftKey];
        if (!list || list.length === 0) return prev;
        const remaining = list.filter((item) => item.clientSubmissionId !== submissionId);
        if (remaining.length === list.length) return prev;
        const next = { ...prev };
        if (remaining.length === 0) {
          delete next[draftKey];
        } else {
          next[draftKey] = remaining;
        }
        return next;
      });
    };
    activeSubmissionByThreadRef.current[submittedDraftKey] = clientSubmissionId;
    const priorMessageCount = snapshot.messages.length;
    setSendingByThread((prev) => ({ ...prev, [submittedDraftKey]: true }));
    setBannerError(null);
    if (!isOverride) {
      setComposerDrafts((prev) => ({ ...prev, [submittedDraftKey]: '' }));
    }
    setStreamingText('');
    try {
      await paperWorkspaceApi.startTurn(targetWsId, targetThId, {
        content_markdown: text,
        provider: explicitProvider,
        autonomy_mode: effectiveMode,
        client_submission_id: clientSubmissionId,
      });
      // R41-P2-6: Remove the uncertain recovery entry only after delivery is confirmed.
      removeRecoveryEntryBySubmissionId(submittedDraftKey, clientSubmissionId);
      if (
        selectedWorkspaceIdRef.current === targetWsId
        && selectedThreadIdRef.current === targetThId
      ) {
        await refreshActiveWorkspaceDetails(targetWsId, targetThId);
      }
      await refreshWorkspaceList();
    } catch (err) {
      // R9-P2-6, R10-P2-2, R12-P2-6, R40-P2-1 & R41-P2-4: Always reconcile rejected/errored sends
      // (including 4xx such as Stop arriving right after user_message_committed -> 409) against
      // the authoritative thread snapshot by client_submission_id BEFORE restoring any draft.
      const errorStatus =
        err instanceof GovernanceApiError
          ? err.status
          : (typeof (err as { status?: unknown })?.status === 'number'
            ? (err as { status: number }).status
            : null);
      const isExplicit4xx = errorStatus !== null && errorStatus >= 400 && errorStatus < 500;
      let deliveryState: 'committed' | 'not_committed' | 'unknown' = 'unknown';
      try {
        const latestSnap = await paperWorkspaceApi.getThreadSnapshot(targetWsId, targetThId);
        const committedById = latestSnap.messages.some(
          (msg) =>
            msg.role === 'user'
            && msg.bound_action_ref?.client_submission_id === clientSubmissionId,
        );
        if (committedById) {
          deliveryState = 'committed';
        } else if (isExplicit4xx) {
          deliveryState = 'not_committed';
        }
      } catch {
        deliveryState = 'unknown';
      }
      if (deliveryState === 'committed') {
        removeRecoveryEntryBySubmissionId(submittedDraftKey, clientSubmissionId);
      } else if (deliveryState === 'not_committed') {
        // R45-P2-2: Decide restore-vs-queue atomically against the CURRENT lifted draft store so
        // if this shell unmounted during a shell switch and a remounted composer now holds a new
        // draft for the same thread, the rejected message is queued as confirmed_undelivered
        // instead of being silently dropped.
        const entryId = `draft_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        setDraftStore((prev) => {
          const currentDraft = prev.composerDrafts[submittedDraftKey] ?? '';
          if (!isRetrySubmission && !currentDraft.trim()) {
            return {
              ...prev,
              composerDrafts: {
                ...prev.composerDrafts,
                [submittedDraftKey]: text,
              },
            };
          }
          const existingList = prev.deliveryUnknownDrafts[submittedDraftKey] ?? [];
          return {
            ...prev,
            deliveryUnknownDrafts: {
              ...prev.deliveryUnknownDrafts,
              [submittedDraftKey]: [
                ...existingList.filter((item) => item.clientSubmissionId !== clientSubmissionId),
                {
                  id: entryId,
                  clientSubmissionId,
                  text,
                  priorMessageCount,
                  autonomyMode: originAutonomyMode,
                  provider: explicitProvider,
                  status: 'confirmed_undelivered',
                },
              ],
            },
          };
        });
      } else {
        const entryId = `draft_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        setDeliveryUnknownDrafts((prev) => ({
          ...prev,
          [submittedDraftKey]: [
            ...(prev[submittedDraftKey] ?? []).filter(
              (item) => item.clientSubmissionId !== clientSubmissionId,
            ),
            {
              id: entryId,
              clientSubmissionId,
              text,
              priorMessageCount,
              autonomyMode: originAutonomyMode,
              provider: explicitProvider,
              status: 'unknown',
            },
          ],
        }));
      }
      if (
        selectedWorkspaceIdRef.current === targetWsId
        && selectedThreadIdRef.current === targetThId
      ) {
        setBannerError(err instanceof Error ? err.message : String(err));
        await refreshActiveWorkspaceDetails(targetWsId, targetThId).catch(() => {});
      }
      await refreshWorkspaceList().catch(() => {});
    } finally {
      if (activeSubmissionByThreadRef.current[submittedDraftKey] === clientSubmissionId) {
        delete activeSubmissionByThreadRef.current[submittedDraftKey];
      }
      setSendingByThread((prev) => {
        const next = { ...prev };
        delete next[submittedDraftKey];
        return next;
      });
    }
  };

  const handleInterrupt = async () => {
    const targetWsId = selectedWorkspaceId;
    const targetThId = selectedThreadId;
    if (!targetWsId || !targetThId) return;
    const targetKey = `${targetWsId}:${targetThId}`;
    // R23-P2-4: Bind Stop to the exact run_id and/or client_submission_id currently observed on
    // this thread so a delayed Stop for turn A can never cancel a newer turn B.
    const expectedRunId =
      activeRunIdByThreadRef.current[targetKey]
      ?? (snapshot?.workspace.id === targetWsId
        && snapshot?.thread.id === targetThId
        && snapshot.active_run?.run_status === 'running'
        ? snapshot.active_run.id
        : undefined);
    const expectedSubmissionId = activeSubmissionByThreadRef.current[targetKey];
    setStoppingByThread((prev) => ({ ...prev, [targetKey]: true }));
    try {
      const res = await paperWorkspaceApi.interruptThread(targetWsId, targetThId, {
        ...(expectedRunId ? { expected_run_id: expectedRunId } : {}),
        ...(expectedSubmissionId ? { expected_submission_id: expectedSubmissionId } : {}),
      });
      if (res.stop_confirmed) {
        setStoppingByThread((prev) => {
          const next = { ...prev };
          delete next[targetKey];
          return next;
        });
      }
      if (
        selectedWorkspaceIdRef.current === targetWsId
        && selectedThreadIdRef.current === targetThId
      ) {
        await refreshActiveWorkspaceDetails(targetWsId, targetThId);
      }
    } catch (err) {
      setStoppingByThread((prev) => {
        const next = { ...prev };
        delete next[targetKey];
        return next;
      });
      if (
        selectedWorkspaceIdRef.current === targetWsId
        && selectedThreadIdRef.current === targetThId
      ) {
        setBannerError(err instanceof Error ? err.message : String(err));
      }
    }
  };

  const handleCreatePaper = async (input: {
    display_title: string;
    workspace_dir: string;
    brief: string;
  }) => {
    const created = await paperWorkspaceApi.createWorkspace(input);
    await refreshWorkspaceList();
    setSelectedWorkspaceId(created.workspace.id);
    setSelectedThreadId(created.thread.id);
    setActiveSurface('chat');
  };

  const handleBranchDirection = async (input: {
    display_title: string;
    workspace_dir: string;
    brief: string;
  }) => {
    if (!branchSource) return;
    const created = await paperWorkspaceApi.branchNewDirection(branchSource.workspace.id, input);
    await refreshWorkspaceList();
    setSelectedWorkspaceId(created.workspace.id);
    setSelectedThreadId(created.thread.id);
    setActiveSurface('chat');
  };

  const handleSelectMaterial = async (relPath: string) => {
    const targetWsId = selectedWorkspaceId;
    if (!targetWsId) return;
    // R22-P3-1 & R23-P2-5: Track material diff request sequence & active path so slower responses
    // cannot overwrite newer selections and directory refreshes revalidate the open diff.
    selectedDiffPathRef.current = relPath;
    const requestSeq = ++materialDiffRequestSeqRef.current;
    const isLatestRequest = () =>
      materialDiffRequestSeqRef.current === requestSeq
      && selectedWorkspaceIdRef.current === targetWsId;
    setLoadingDiff(true);
    try {
      const diff = await paperWorkspaceApi.getMaterialDiff(targetWsId, relPath);
      if (!isLatestRequest()) return;
      setSelectedDiff(diff);
    } catch (err) {
      if (!isLatestRequest()) return;
      setBannerError(err instanceof Error ? err.message : String(err));
    } finally {
      if (isLatestRequest()) {
        setLoadingDiff(false);
      }
    }
  };

  const isCurrentSending = Boolean(activeDraftKey && sendingByThread[activeDraftKey]);
  const isCurrentStopping = Boolean(activeDraftKey && stoppingByThread[activeDraftKey]);
  const isCurrentSseRunning = Boolean(activeDraftKey && activeSseRunByThread[activeDraftKey]);
  const snapshotMatchesSelection =
    snapshot?.workspace.id === selectedWorkspaceId && snapshot?.thread.id === selectedThreadId;
  const isRunning =
    isCurrentSending
    || isCurrentStopping
    || isCurrentSseRunning
    || (snapshotMatchesSelection && snapshot?.active_run?.run_status === 'running');
  const interruptedRecoverableRun =
    snapshotMatchesSelection && snapshot?.active_run?.run_status === 'interrupted_recoverable'
      ? snapshot.active_run
      : null;
  const showRecoverableInterruption =
    !isRunning
    && snapshotMatchesSelection
    && (Boolean(interruptedRecoverableRun)
      || snapshot?.thread.thread_status === 'interrupted_recoverable');
  const interruptedPartialAlreadyMaterialized =
    Boolean(interruptedRecoverableRun)
    && Boolean(
      snapshot?.messages.some(
        (m) => m.role === 'assistant' && m.operator_run_id === interruptedRecoverableRun?.id,
      ),
    );

  return (
    <div className="pw-shell" data-platform={platform}>
      <PaperWorkspaceSidebar
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
        items={workspaces}
        selectedWorkspaceId={selectedWorkspaceId}
        selectedThreadId={selectedThreadId}
        activeSurface={activeSurface}
        platform={platform}
        searchFocusSignal={searchFocusSignal}
        readOnlyBrowserMode={!desktopWriteReady}
        themeMode={themeMode}
        onChangeThemeMode={onChangeThemeMode}
        onSelectWorkspaceThread={(wsId, thId) => {
          setSelectedWorkspaceId(wsId);
          setSelectedThreadId(thId);
          setActiveSurface('chat');
          // R19-P3-1: Persist the user's selected conversation on the workspace so switching
          // papers or reopening the desktop app restores where they left off.
          const currentWs = workspaces.find((entry) => entry.workspace.id === wsId)?.workspace;
          if (thId && currentWs && currentWs.last_active_thread_id !== thId) {
            setWorkspaces((prev) =>
              prev.map((entry) =>
                entry.workspace.id === wsId
                  ? {
                      ...entry,
                      workspace: {
                        ...entry.workspace,
                        last_active_thread_id: thId,
                      },
                    }
                  : entry,
              ),
            );
            if (desktopWriteReady) {
              void paperWorkspaceApi
                .updateWorkspace(wsId, { last_active_thread_id: thId })
                .catch(() => {
                  // Non-fatal persistence failure; active selection stays in renderer state.
                });
            }
          }
        }}
        onCreateThread={async (wsId) => {
          try {
            const created = await paperWorkspaceApi.createThread(wsId, {});
            await refreshWorkspaceList();
            setSelectedWorkspaceId(wsId);
            setSelectedThreadId(created.thread.id);
            setActiveSurface('chat');
          } catch (err) {
            setBannerError(err instanceof Error ? err.message : String(err));
          }
        }}
        onOpenNewPaperModal={() => setNewPaperOpen(true)}
        onOpenAdoptPaperModal={() => setAdoptPaperOpen(true)}
        onOpenLiteratureView={() => setActiveSurface('literature')}
        onOpenQuickAddLiterature={() => setQuickAddLitOpen(true)}
        onOpenSettings={() => {
          if (!desktopWriteReady) return;
          setActiveSurface('settings');
        }}
        onOpenExperimentFoundation={() => onOpenTool('experiment_foundation')}
        onOpenPaperWriting={() =>
          onOpenTool('paper_writing', {
            workspaceId: activeWorkspace?.id ?? null,
            workspaceTitle: activeWorkspace?.display_title ?? null,
            workspaceRoot: activeWorkspace?.workspace_dir ?? null,
            projectId: null,
            initialViewMode: 'overview',
          })
        }
        onRequestRename={(item) => setRenameTarget(item)}
        onParkWorkspace={async (item) => {
          await paperWorkspaceApi.updateWorkspace(item.workspace.id, { shelf_status: 'parked' });
          await refreshWorkspaceList();
          if (item.workspace.id === selectedWorkspaceId) {
            await refreshActiveWorkspaceDetails(selectedWorkspaceId, selectedThreadId);
          }
        }}
        onReactivateWorkspace={async (item) => {
          await paperWorkspaceApi.updateWorkspace(item.workspace.id, { shelf_status: 'active' });
          await refreshWorkspaceList();
          if (item.workspace.id === selectedWorkspaceId) {
            await refreshActiveWorkspaceDetails(selectedWorkspaceId, selectedThreadId);
          }
        }}
        onArchiveHideWorkspace={async (item) => {
          await paperWorkspaceApi.updateWorkspace(item.workspace.id, { archived: true });
          if (item.workspace.id === selectedWorkspaceId) {
            setSelectedWorkspaceId(null);
            setSelectedThreadId(null);
          }
          await refreshWorkspaceList();
        }}
        onRequestDeleteWorkspace={(item) => setDeleteTarget(item)}
        onRequestBranchDirection={(item) => setBranchSource(item)}
      />

      <main className={`pw-main${rightPanelOpen && activeSurface === 'chat' ? ' panel-open' : ''}`}>
        <header className="pw-topbar">
          <div className="pw-topbar-left">
            {sidebarCollapsed && (
              <button
                type="button"
                className="pw-icon-btn"
                title="展开侧栏"
                aria-label="展开侧栏"
                onClick={() => setSidebarCollapsed(false)}
              >
                ◧
              </button>
            )}
            <span className="pw-topbar-title">
              {activeSurface === 'literature'
                ? '文献库'
                : activeSurface === 'settings'
                  ? '设置'
                  : activeWorkspace?.display_title ?? '论文研究工作台'}
            </span>
            {activeSurface === 'chat' && snapshot?.thread && (
              <span className="pw-topbar-thread">/ {snapshot.thread.title}</span>
            )}
          </div>

          <div className="pw-topbar-right">
            {activeSurface === 'settings' && activeWorkspace && (
              <button
                type="button"
                className="pw-btn"
                onClick={() => setActiveSurface('chat')}
              >
                返回论文对话
              </button>
            )}
            {activeSurface === 'chat' && projection && (
              <button
                type="button"
                className="pw-status-pill"
                onClick={() => setRightPanelOpen((prev) => !prev)}
                aria-expanded={rightPanelOpen}
              >
                <span
                  className={`pw-dot${
                    projection.active_gate.gate_kind === 'ambiguous_command_reconcile'
                    || projection.shelf_status === 'rejected'
                      ? ' danger'
                      : projection.active_gate.gate_kind !== 'none'
                        ? ' warm'
                        : projection.shelf_status === 'parked'
                          ? ' muted'
                          : ' green'
                  }`}
                />
                <span>{projection.status_badge}</span>
                <span className="pw-num">
                  {projection.completed_leaf_count}/{projection.total_leaf_count}
                </span>
              </button>
            )}
          </div>
        </header>

        {/* Compact <=930px stage bar (auto-shown when right panel hides) */}
        {activeSurface === 'chat' && projection && (
          <details className="pw-compact-bar">
            <summary>
              <strong>{projection.current_stage_label}</strong> · {projection.status_badge}（
              <span className="pw-num">
                {projection.completed_leaf_count}/{projection.total_leaf_count}
              </span>
              ）
            </summary>
            <div className="pw-decision-sub">下一停顿点：{projection.next_stop_label}</div>
            {projection.experiment && (
              <div className="pw-decision-sub">
                实验批次：
                {projection.experiment.has_ambiguous_ef_attempt
                  ? '存在远端未核验/歧义状态（需人工核查）'
                  : projection.experiment.latest_run
                    ? `共 ${projection.experiment.latest_run.cells.length} 单元 · 有效授权 ${projection.experiment.authorization_state.active_count} 条`
                    : `尚未启动批次 · 有效授权 ${projection.experiment.authorization_state.active_count} 条`}
              </div>
            )}
            {projection.writing_delivery && (
              <div className="pw-decision-sub">
                写作交付：
                {projection.writing_delivery.available
                  ? `已锁定不可变快照${projection.writing_delivery.comparison_verdict ? `（${projection.writing_delivery.comparison_verdict}）` : ''} · 确证资格：${projection.writing_delivery.n7_confirmation_qualification ?? '未确立'}`
                  : (projection.writing_delivery.unavailable_reason ?? '暂不可用')}
              </div>
            )}
          </details>
        )}

        {!desktopWriteReady && (
          <div className="pw-decision-callout" role="status">
            当前在浏览器只读预览模式下运行：可查看论文进度、文献与对话讨论；新建/纳管论文、文献入库、审批提案、门控提交与本地文件写入请在 Electron 桌面客户端中执行。
          </div>
        )}

        {visibleBannerError && (
          <div className="pw-decision-callout danger" role="alert">
            {visibleBannerError}
          </div>
        )}

        {activeSurface === 'literature' ? (
          <WorkspaceLiteratureView
            activeWorkspace={activeWorkspace}
            refreshSignal={litRefreshSignal}
            onOpenQuickAdd={() => setQuickAddLitOpen(true)}
            onOpenAdvancedLiterature={() => onOpenTool('literature_advanced')}
          />
        ) : activeSurface === 'settings' ? (
          <div className="pw-settings-view pw-scroll">
            <LiteratureContentProcessingSettingsPanel />
          </div>
        ) : !activeWorkspace ? (
          <div className="pw-empty-state">
            <h2>以论文为中心推进你的研究</h2>
            <p>
              新建一篇论文工作区，或纳管数据库中已有的选题卡 / 晋升桥接 / 论文项目，以对话方式完成选题、实验与写作材料沉淀。
            </p>
            <div className="pw-action-row">
              <button
                type="button"
                className="pw-btn primary"
                disabled={!desktopWriteReady}
                title={desktopWriteReady ? '新建论文' : '仅桌面客户端支持新建论文'}
                onClick={() => setNewPaperOpen(true)}
              >
                ＋ 新建论文
              </button>
              <button
                type="button"
                className="pw-btn"
                disabled={!desktopWriteReady}
                title={desktopWriteReady ? '纳管存量论文' : '仅桌面客户端支持纳管存量论文'}
                onClick={() => setAdoptPaperOpen(true)}
              >
                纳管存量论文
              </button>
            </div>
          </div>
        ) : (
          <div className="pw-canvas-wrap">
            <div className="pw-chat-scroll pw-scroll" ref={chatScrollRef}>
              <div className="pw-chat-inner">
                {snapshot?.messages.length === 0
                  && liveUserMessages.length === 0
                  && !streamingText && (
                  <div className="pw-assistant-turn">
                    <div className="pw-assistant-body">
                      <p className="pw-md-p">
                        已进入论文「<strong>{activeWorkspace.display_title}</strong>」的研究会话。你可以直接描述当前研究想法、让我比较候选问题，或起草工作区材料文件。
                      </p>
                    </div>
                  </div>
                )}

                {snapshot?.messages.map((msg) =>
                  msg.role === 'user' ? (
                    <div className="pw-user-row" key={msg.id}>
                      <div className="pw-user-message">{msg.content_markdown}</div>
                    </div>
                  ) : (
                    <section className="pw-assistant-turn" key={msg.id}>
                      {msg.orchestrator_trace && msg.orchestrator_trace.length > 0 && (
                        <details className="pw-trace-fold">
                          <summary>
                            <span>✓ 已完成 {msg.orchestrator_trace.length} 步研究核查 ▸</span>
                          </summary>
                          <div className="pw-trace-body">
                            {msg.orchestrator_trace.map((step) => (
                              <div className="pw-trace-line" key={step.id}>
                                <span>{step.label}</span>
                                <span>{step.detail ?? ''}</span>
                              </div>
                            ))}
                          </div>
                        </details>
                      )}
                      <div className="pw-assistant-body">
                        {renderAssistantMarkdown(msg.content_markdown)}
                      </div>
                    </section>
                  ),
                )}

                {liveUserMessages
                  .filter((live) => !snapshot?.messages.some((m) => m.id === live.id))
                  .map((live) => (
                    <div className="pw-user-row" key={live.id}>
                      <div className="pw-user-message">{live.content_markdown}</div>
                    </div>
                  ))}

                {(liveTraceSteps.length > 0 || streamingText) && (
                  <section className="pw-assistant-turn" aria-live="polite">
                    {liveTraceSteps.length > 0 && (
                      <details className="pw-trace-fold" open>
                        <summary>
                          <span>正在推进（已记录 {liveTraceSteps.length} 步）▸</span>
                        </summary>
                        <div className="pw-trace-body">
                          {liveTraceSteps.map((step) => (
                            <div className="pw-trace-line" key={step.id}>
                              <span>{step.label}</span>
                              <span>{step.detail ?? ''}</span>
                            </div>
                          ))}
                        </div>
                      </details>
                    )}
                    {streamingText && (
                      <div className="pw-assistant-body">{renderAssistantMarkdown(streamingText)}</div>
                    )}
                  </section>
                )}

                {showRecoverableInterruption && (
                  <section className="pw-assistant-turn" aria-label="中断恢复">
                    <div className="pw-recovery-notice" role="status">
                      <div className="pw-recovery-title">可安全从保存位置继续</div>
                      <p className="pw-md-p">
                        {interruptedRecoverableRun?.error_message
                          || '上一轮对话在服务中断或手动停止时已保存检查点，未检测到结果未明的高影响命令，可安全继续推进。'}
                      </p>
                      {interruptedRecoverableRun && interruptedRecoverableRun.orchestrator_trace.length > 0 && (
                        <div className="pw-recovery-worklog">
                          {interruptedRecoverableRun.orchestrator_trace.map((step) => (
                            <div className="pw-trace-line" key={step.id}>
                              <span>{step.label}</span>
                              <span>{step.detail ?? (step.status === 'completed' ? '已保存' : '待继续')}</span>
                            </div>
                          ))}
                        </div>
                      )}
                      {interruptedRecoverableRun?.partial_assistant_text?.trim()
                        && !interruptedPartialAlreadyMaterialized && (
                        <div className="pw-assistant-body">
                          {renderAssistantMarkdown(interruptedRecoverableRun.partial_assistant_text)}
                        </div>
                      )}
                      <div className="pw-action-row">
                        <button
                          type="button"
                          className="pw-btn primary"
                          disabled={isRunning}
                          onClick={() =>
                            void handleSendTurn(
                              '请核对已保存的检查点状态，并从中断位置安全继续推进上一轮未完成的研究步骤。',
                            )
                          }
                        >
                          继续上一轮
                        </button>
                      </div>
                    </div>
                  </section>
                )}

                {projection
                  && snapshot
                  && projection.workspace_id === activeWorkspace.id
                  && snapshot.workspace.id === activeWorkspace.id
                  && snapshot.thread.id === selectedThreadId && (
                    <>
                      <InlineDecisionCards
                        key={`${activeWorkspace.id}:${snapshot.thread.id}`}
                        workspace={activeWorkspace}
                        activeGate={projection.active_gate}
                        pendingProposals={snapshot.pending_proposals}
                        ambiguousCommands={snapshot.ambiguous_commands}
                        onRefreshAll={async () => {
                          await refreshActiveWorkspaceDetails(selectedWorkspaceId, selectedThreadId);
                          await refreshWorkspaceList();
                        }}
                        onTriggerLoopbackTurn={
                          desktopWriteReady && !isRunning
                            ? (promptText) => handleSendTurn(promptText)
                            : undefined
                        }
                      />
                      <ExperimentAndWritingCards
                        key={`exp:${activeWorkspace.id}:${snapshot.thread.id}`}
                        workspace={activeWorkspace}
                        projection={projection}
                        activeGate={projection.active_gate}
                        pendingProposals={snapshot.pending_proposals}
                        onRefreshAll={async () => {
                          await refreshActiveWorkspaceDetails(selectedWorkspaceId, selectedThreadId);
                          await refreshWorkspaceList();
                        }}
                        onOpenExperimentFoundation={() => onOpenTool('experiment_foundation')}
                      />
                      <PaperWritingEntryCard
                        key={`writing:${activeWorkspace.id}`}
                        workspace={activeWorkspace}
                        forceVisible={Boolean(projection.writing_delivery)}
                        onOpenPaperWriting={(ctx) => onOpenTool('paper_writing', ctx)}
                      />
                    </>
                  )}
              </div>
            </div>

            <div className="pw-composer-dock">
              <div className="pw-composer-box">
                {/* R11-P2-8, R12-P2-6 & R17-P2-2: Keep ALL preserved draft recovery callouts inside
                    pointer-enabled .pw-composer-box so subsequent failed sends never overwrite earlier drafts */}
                {activeDeliveryUnknownDrafts.map((preservedEntry) => {
                  const removePreservedEntry = () => {
                    if (!activeDraftKey) return;
                    setDeliveryUnknownDrafts((prev) => {
                      const remaining = (prev[activeDraftKey] ?? []).filter(
                        (item) => item.id !== preservedEntry.id,
                      );
                      const next = { ...prev };
                      if (remaining.length === 0) {
                        delete next[activeDraftKey];
                      } else {
                        next[activeDraftKey] = remaining;
                      }
                      return next;
                    });
                  };
                  return (
                    <div key={preservedEntry.id} className="pw-decision-callout" role="status">
                      {preservedEntry.status === 'confirmed_undelivered' ? (
                        <>
                          <div>
                            已确认该条消息未送达服务端；为避免覆盖当前草稿，已单独保留：
                            「{preservedEntry.text.slice(0, 120)}
                            {preservedEntry.text.length > 120 ? '…' : ''}」
                          </div>
                          <div className="pw-action-row">
                            <button
                              type="button"
                              className="pw-btn primary"
                              onClick={() => {
                                if (!activeDraftKey) return;
                                const preserved = preservedEntry.text;
                                setComposerDrafts((prev) => ({
                                  ...prev,
                                  [activeDraftKey]: prev[activeDraftKey]?.trim()
                                    ? `${prev[activeDraftKey]}\n\n${preserved}`
                                    : preserved,
                                }));
                                removePreservedEntry();
                              }}
                            >
                              追加到输入框
                            </button>
                            <button
                              type="button"
                              className="pw-btn"
                              onClick={() => {
                                if (!activeDraftKey) return;
                                const preserved = preservedEntry.text;
                                setComposerDrafts((prev) => ({
                                  ...prev,
                                  [activeDraftKey]: preserved,
                                }));
                                removePreservedEntry();
                              }}
                            >
                              替换输入框
                            </button>
                            <button
                              type="button"
                              className="pw-btn"
                              onClick={removePreservedEntry}
                            >
                              放弃此草稿
                            </button>
                          </div>
                        </>
                      ) : (
                        <>
                          <div>
                            该条消息因连接中断暂时无法确认是否已送达，已保留原提交标识以便幂等重试（不会重复发送）：
                            「{preservedEntry.text.slice(0, 120)}
                            {preservedEntry.text.length > 120 ? '…' : ''}」
                          </div>
                          <div className="pw-action-row">
                            <button
                              type="button"
                              className="pw-btn primary"
                              disabled={
                                isRunning
                                || !snapshotMatchesSelection
                                || !preservedEntry.text.trim()
                              }
                              onClick={() => {
                                void handleSendTurn(preservedEntry.text, {
                                  clientSubmissionId: preservedEntry.clientSubmissionId,
                                  autonomyMode: preservedEntry.autonomyMode,
                                  provider: preservedEntry.provider,
                                });
                              }}
                            >
                              按原提交幂等重试
                            </button>
                            <button
                              type="button"
                              className="pw-btn"
                              onClick={() =>
                                void refreshActiveWorkspaceDetails(selectedWorkspaceId, selectedThreadId)
                              }
                            >
                              重新核对状态
                            </button>
                            <button
                              type="button"
                              className="pw-btn"
                              onClick={removePreservedEntry}
                            >
                              放弃草稿
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
                <textarea
                  data-ui="textarea"
                  className="pw-composer-input"
                  placeholder={
                    desktopWriteReady
                      ? '继续推进研究、讨论问题边界，或让我起草工作区笔记（Enter 发送，Shift+Enter 换行）...'
                      : '浏览器预览仅支持「仅讨论」模式对话（Enter 发送，Shift+Enter 换行）...'
                  }
                  value={composerText}
                  onChange={(e) => updateComposerText(e.target.value)}
                  onKeyDown={(e) => {
                    if (
                      e.key === 'Enter'
                      && !e.shiftKey
                      && !e.nativeEvent.isComposing
                      && e.keyCode !== 229
                    ) {
                      e.preventDefault();
                      void handleSendTurn();
                    }
                  }}
                />
                <div className="pw-composer-bar">
                  <div className="pw-composer-controls">
                    <select
                      className="pw-pill-select"
                      aria-label="执行模式"
                      value={desktopWriteReady ? autonomyMode : 'discuss_only'}
                      disabled={!desktopWriteReady}
                      onChange={(e) => {
                        const nextMode = e.target.value as PaperWorkspaceAutonomyMode;
                        const targetWsId = selectedWorkspaceId;
                        const targetThId = selectedThreadId;
                        setAutonomyMode(nextMode);
                        if (targetWsId && targetThId && desktopWriteReady) {
                          const targetKey = `${targetWsId}:${targetThId}`;
                          const prefSeq = bumpThreadPrefSeq(targetKey);
                          delete acknowledgedAutonomyModeRef.current[targetKey];
                          pendingAutonomyModeRef.current[targetKey] = {
                            mode: nextMode,
                            seq: prefSeq,
                            failed: false,
                          };
                          void paperWorkspaceApi
                            .updateThread(targetWsId, targetThId, {
                              autonomy_mode: nextMode,
                            })
                            .then((updated) => {
                              if (pendingAutonomyModeRef.current[targetKey]?.seq === prefSeq) {
                                // R46-P1-1 & R47-P1-1: Bump ONLY this thread's preference revision
                                // on acknowledgment so in-flight refreshes for THIS thread cannot
                                // overwrite the saved mode while other threads stay unaffected.
                                bumpThreadPrefSeq(targetKey);
                                acknowledgedAutonomyModeRef.current[targetKey] = {
                                  mode: updated.thread.autonomy_mode,
                                  updatedAt: updated.thread.updated_at,
                                };
                                delete pendingAutonomyModeRef.current[targetKey];
                                if (
                                  selectedWorkspaceIdRef.current === targetWsId
                                  && selectedThreadIdRef.current === targetThId
                                ) {
                                  setAutonomyMode(desktopWriteReady ? updated.thread.autonomy_mode : 'discuss_only');
                                }
                              }
                            })
                            .catch((err) => {
                              if (pendingAutonomyModeRef.current[targetKey]?.seq === prefSeq) {
                                // R23-P1-3: Keep the explicit user choice active locally and
                                // surface the save failure instead of silently reverting.
                                pendingAutonomyModeRef.current[targetKey] = {
                                  mode: nextMode,
                                  seq: prefSeq,
                                  failed: true,
                                };
                                if (
                                  selectedWorkspaceIdRef.current === targetWsId
                                  && selectedThreadIdRef.current === targetThId
                                ) {
                                  setBannerError(
                                    `执行模式保存失败（已保留你当前选择的模式）：${err instanceof Error ? err.message : String(err)}`,
                                  );
                                }
                              }
                            });
                        }
                      }}
                    >
                      <option value="stop_at_human_gates">自动推进（关键节点停顿）</option>
                      <option value="confirm_each_step">每步确认</option>
                      <option value="discuss_only">仅讨论</option>
                      <option value="auto_safe">安全自动</option>
                    </select>
                    <select
                      className="pw-pill-select"
                      aria-label="模型引擎"
                      value={provider}
                      onChange={(e) => {
                        const nextProvider = e.target.value as PaperWorkspaceProvider;
                        const targetWsId = selectedWorkspaceId;
                        const targetThId = selectedThreadId;
                        setProvider(nextProvider);
                        if (targetWsId && targetThId && desktopWriteReady) {
                          const targetKey = `${targetWsId}:${targetThId}`;
                          const prefSeq = bumpThreadPrefSeq(targetKey);
                          delete acknowledgedProviderRef.current[targetKey];
                          pendingProviderRef.current[targetKey] = {
                            provider: nextProvider,
                            seq: prefSeq,
                            failed: false,
                          };
                          void paperWorkspaceApi
                            .updateThread(targetWsId, targetThId, {
                              provider: nextProvider,
                            })
                            .then((updated) => {
                              if (pendingProviderRef.current[targetKey]?.seq === prefSeq) {
                                bumpThreadPrefSeq(targetKey);
                                acknowledgedProviderRef.current[targetKey] = {
                                  provider: updated.thread.provider,
                                  updatedAt: updated.thread.updated_at,
                                };
                                delete pendingProviderRef.current[targetKey];
                                if (
                                  selectedWorkspaceIdRef.current === targetWsId
                                  && selectedThreadIdRef.current === targetThId
                                ) {
                                  setProvider(updated.thread.provider);
                                }
                              }
                            })
                            .catch((err) => {
                              if (pendingProviderRef.current[targetKey]?.seq === prefSeq) {
                                pendingProviderRef.current[targetKey] = {
                                  provider: nextProvider,
                                  seq: prefSeq,
                                  failed: true,
                                };
                                if (
                                  selectedWorkspaceIdRef.current === targetWsId
                                  && selectedThreadIdRef.current === targetThId
                                ) {
                                  setBannerError(
                                    `模型引擎保存失败（已保留你当前选择）：${err instanceof Error ? err.message : String(err)}`,
                                  );
                                }
                              }
                            });
                        }
                      }}
                    >
                      <option value="codex">Codex</option>
                      <option value="claude" disabled>
                        Claude（即将支持）
                      </option>
                      <option value="cursor" disabled>
                        Cursor（即将支持）
                      </option>
                    </select>
                  </div>

                  <div className="pw-composer-controls">
                    {isRunning ? (
                      <button
                        type="button"
                        className="pw-btn danger"
                        disabled={isCurrentStopping}
                        onClick={() => void handleInterrupt()}
                      >
                        {isCurrentStopping ? '正在停止…' : '停止本轮'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="pw-btn primary"
                        disabled={
                          !composerText.trim()
                          || !snapshot
                          || snapshot.workspace.id !== selectedWorkspaceId
                          || snapshot.thread.id !== selectedThreadId
                        }
                        onClick={() => void handleSendTurn()}
                      >
                        发送
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>

            <PaperWorkspaceRightPanel
              open={rightPanelOpen}
              activeTab={rightPanelTab}
              onChangeTab={setRightPanelTab}
              projection={projection}
              materials={materials}
              materialsLoaded={
                selectedWorkspaceId !== null && materialsLoadedForWsId === selectedWorkspaceId
              }
              loadingMaterials={loadingMaterials}
              selectedDiff={selectedDiff}
              loadingDiff={loadingDiff}
              onSelectMaterialPath={(relPath) => void handleSelectMaterial(relPath)}
              onRefreshMaterials={() => void refreshWorkspaceMaterials(selectedWorkspaceId)}
              onOpenExperimentFoundation={() => onOpenTool('experiment_foundation')}
            />
          </div>
        )}
      </main>

      {/* Modals */}
      <NewPaperModal
        open={newPaperOpen}
        onClose={() => setNewPaperOpen(false)}
        onSubmit={handleCreatePaper}
      />

      <NewPaperModal
        open={Boolean(branchSource)}
        onClose={() => setBranchSource(null)}
        onSubmit={handleBranchDirection}
      />

      <AdoptPaperModal
        open={adoptPaperOpen}
        onClose={() => setAdoptPaperOpen(false)}
        onAdopted={async (adoptedWorkspaceId) => {
          await refreshWorkspaceList();
          // R39-P2-1: Refresh the currently open workspace's projection & snapshot when adopting
          // or binding a waiting workflow run on the already-selected workspace.
          const currentWsId = selectedWorkspaceIdRef.current;
          const currentThId = selectedThreadIdRef.current;
          if (currentWsId && (!adoptedWorkspaceId || currentWsId === adoptedWorkspaceId)) {
            await refreshActiveWorkspaceDetails(currentWsId, currentThId);
          }
        }}
      />

      <RenamePaperModal
        target={renameTarget}
        onClose={() => setRenameTarget(null)}
        onConfirm={async (wsId, newTitle) => {
          await paperWorkspaceApi.updateWorkspace(wsId, { display_title: newTitle });
          await refreshWorkspaceList();
          if (wsId === selectedWorkspaceId) {
            await refreshActiveWorkspaceDetails(selectedWorkspaceId, selectedThreadId);
          }
        }}
      />

      <ConfirmDeletePaperModal
        target={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={async (wsId) => {
          await paperWorkspaceApi.deleteWorkspace(wsId);
          if (wsId === selectedWorkspaceId) {
            setSelectedWorkspaceId(null);
            setSelectedThreadId(null);
          }
          await refreshWorkspaceList();
        }}
      />

      <QuickAddLiteratureModal
        open={quickAddLitOpen}
        activeWorkspace={activeWorkspace}
        onClose={() => setQuickAddLitOpen(false)}
        onCompleted={async () => {
          setLitRefreshSignal((n) => n + 1);
          await refreshActiveWorkspaceDetails(selectedWorkspaceId, selectedThreadId);
        }}
      />
    </div>
  );
}
