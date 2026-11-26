import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ManualImportSession } from './manual-import-types';
import {
  autoPullHourOptions,
  autoPullLimitHint,
  autoPullLookbackHint,
  autoPullQualityHint,
  autoPullQualityPresetOptions,
  autoPullRunStatusLabels,
  autoPullSortHint,
  autoPullWeekdayOptions,
  emptyLiteratureOverviewData,
  emptyZoteroLinkResult,
  literatureSubTabsByTab,
  literatureTabs,
  manualUploadFormatHint,
  overviewYearDefaultEnd,
  overviewYearDefaultStart,
  querySortPresetOptions,
  topicPresetVenueOptions,
  topicYearMaxBound,
  topicYearMinBound,
  updateHelpTooltipAlignment,
} from './shared/constants';
import {
  asRecord,
  formatManualUploadFileStatusLabel,
  getManualFieldErrorText,
  isOverviewAutomationReady,
  isOverviewCitable,
  isOverviewExcluded,
  isPaperNotFoundMessage,
  mapManualValidationErrors,
  normalizeLiteratureOverviewPayload,
  normalizeTopicScopePayload,
  projectOverviewItems,
  toText,
} from './shared/normalizers';
import { formatTimestamp, resolveRunSortTimestamp } from './shared/formatters';
import { requestGovernance } from './shared/api';
import { LiteratureWorkspace } from './LiteratureWorkspace';
import { useOverviewController } from './overview/useOverviewController';
import { useOverviewActionsController } from './overview/useOverviewActionsController';
import { useMetadataIntakeController } from './intake/useMetadataIntakeController';
import { useAutoImportController } from './auto-import/useAutoImportController';
import { useManualImportController } from './manual-import/useManualImportController';
import type {
  AutoImportSubTabKey,
  AutoPullFrequency,
  AutoPullRule,
  AutoPullRun,
  AutoPullRunStatus,
  AutoPullSortMode,
  AutoPullTopicProfile,
  AutoPullWeekday,
  ContentProcessingSubTabKey,
  InlineFeedbackModel,
  LiteratureOverviewData,
  LiteratureOverviewItem,
  LiteratureTabKey,
  ManualImportSubTabKey,
  ManualUploadFileItem,
  MetadataIntakeOpenContext,
  MetadataIntakeTabKey,
  OverviewScopeFilterInput,
  PanelState,
  QuerySort,
  QuerySortPreset,
  SortDirection,
  TopicScopeItem,
  UiOperationStatus,
  ZoteroAction,
  ZoteroLinkResult,
} from './shared/types';

export interface AdvancedLiteratureToolViewProps {
  platform: NodeJS.Platform;
  onBack: () => void;
}

const emptyMetadataIntakeContext: MetadataIntakeOpenContext = {
  source_url: null,
  doi: null,
  arxiv_id: null,
};

/**
 * Retained Advanced Literature Management surface (auto-pull rules, batch manual import,
 * Zotero sync, overview filters, and content processing operations), launched cleanly from
 * Paper Workspace without any legacy shell or module navigation chrome.
 */
export function AdvancedLiteratureToolView({
  platform,
  onBack,
}: AdvancedLiteratureToolViewProps) {
  const [paperId, setPaperId] = useState<string>('');
  const [, setPaperIdInput] = useState<string>('');
  const [topicIdInput, setTopicIdInput] = useState<string>('TOPIC-001');
  const [topicId, setTopicId] = useState<string>('TOPIC-001');
  const [, setTopicScopeItems] = useState<TopicScopeItem[]>([]);
  const [topicScopeLoading, setTopicScopeLoading] = useState<boolean>(false);
  const [topicScopeError, setTopicScopeError] = useState<string | null>(null);
  const [activeLiteratureTab, setActiveLiteratureTab] = useState<LiteratureTabKey>('overview');
  const [autoImportSubTab, setAutoImportSubTab] = useState<AutoImportSubTabKey>('topic-settings');
  const [manualImportSubTab, setManualImportSubTab] = useState<ManualImportSubTabKey>('file-review');
  const [contentProcessingSubTab, setContentProcessingSubTab] =
    useState<ContentProcessingSubTabKey>('operations');

  const [topicProfiles, setTopicProfiles] = useState<AutoPullTopicProfile[]>([]);
  const [topicProfilesStatus, setTopicProfilesStatus] = useState<UiOperationStatus>('idle');
  const [topicProfilesError, setTopicProfilesError] = useState<string | null>(null);
  const [topicFormTopicId, setTopicFormTopicId] = useState<string>('');
  const [topicFormName, setTopicFormName] = useState<string>('');
  const [topicFormIsActive, setTopicFormIsActive] = useState<boolean>(true);
  const [topicFormInitialPullPending, setTopicFormInitialPullPending] = useState<boolean>(true);
  const [topicFormIncludeKeywords, setTopicFormIncludeKeywords] = useState<string[]>([]);
  const [topicFormIncludeDraft, setTopicFormIncludeDraft] = useState<string>('');
  const [topicFormExcludeKeywords, setTopicFormExcludeKeywords] = useState<string[]>([]);
  const [topicFormExcludeDraft, setTopicFormExcludeDraft] = useState<string>('');
  const [topicFormVenueSelections, setTopicFormVenueSelections] = useState<string[]>([]);
  const [topicVenuePickerOpen, setTopicVenuePickerOpen] = useState<boolean>(false);
  const [topicFormLookbackInput, setTopicFormLookbackInput] = useState<string>('30');
  const [topicFormYearStart, setTopicFormYearStart] = useState<number>(topicYearMinBound);
  const [topicFormYearEnd, setTopicFormYearEnd] = useState<number>(topicYearMaxBound);
  const [topicFormRuleIds, setTopicFormRuleIds] = useState<string[]>([]);
  const [topicFormModalOpen, setTopicFormModalOpen] = useState<boolean>(false);
  const [topicEditingId, setTopicEditingId] = useState<string | null>(null);

  const [autoPullRules, setAutoPullRules] = useState<AutoPullRule[]>([]);
  const [rulesStatus, setRulesStatus] = useState<UiOperationStatus>('idle');
  const [rulesError, setRulesError] = useState<string | null>(null);
  const [ruleEditingId, setRuleEditingId] = useState<string | null>(null);
  const [ruleFormMaxResultsInput, setRuleFormMaxResultsInput] = useState<string>('20');
  const [ruleFormLookbackInput, setRuleFormLookbackInput] = useState<string>('30');
  const [ruleFormMinCompletenessInput, setRuleFormMinCompletenessInput] = useState<string>('70');
  const [ruleFormFrequency, setRuleFormFrequency] = useState<AutoPullFrequency>('DAILY');
  const [ruleFormWeekday, setRuleFormWeekday] = useState<AutoPullWeekday>('MON');
  const [ruleFormHourInput, setRuleFormHourInput] = useState<string>('9');
  const [ruleFormSortMode, setRuleFormSortMode] = useState<AutoPullSortMode>('llm_score');
  const [ruleSourceCrossref, setRuleSourceCrossref] = useState<boolean>(true);
  const [ruleSourceArxiv, setRuleSourceArxiv] = useState<boolean>(true);

  const [autoPullRuns, setAutoPullRuns] = useState<AutoPullRun[]>([]);
  const [runsStatus, setRunsStatus] = useState<UiOperationStatus>('idle');
  const [runsError, setRunsError] = useState<string | null>(null);
  const [runsFilterStatus, setRunsFilterStatus] = useState<'' | AutoPullRunStatus | 'EXCEPTION'>('');
  const [runsPageIndex, setRunsPageIndex] = useState<number>(1);
  const [selectedRunDetail, setSelectedRunDetail] = useState<AutoPullRun | null>(null);
  const [runDetailLoading, setRunDetailLoading] = useState<boolean>(false);
  const [runDetailError, setRunDetailError] = useState<string | null>(null);
  const [topFeedback, setTopFeedback] = useState<InlineFeedbackModel | null>(null);
  const [scopeReasonInput] = useState<string>('初筛保留');
  const [manualUploadLoading, setManualUploadLoading] = useState<boolean>(false);
  const [manualUploadStatus, setManualUploadStatus] = useState<UiOperationStatus>('idle');
  const [manualUploadError, setManualUploadError] = useState<string | null>(null);
  const [manualUploadFiles, setManualUploadFiles] = useState<ManualUploadFileItem[]>([]);
  const [manualImportSession, setManualImportSession] = useState<ManualImportSession | null>(null);
  const [manualShowImportableOnly, setManualShowImportableOnly] = useState<boolean>(false);
  const [manualShowErrorOnly, setManualShowErrorOnly] = useState<boolean>(false);
  const [manualOpenRowId, setManualOpenRowId] = useState<string | null>(null);
  const [manualOpenRowPanel, setManualOpenRowPanel] = useState<'expand' | 'summary' | null>(null);
  const [manualDropActive, setManualDropActive] = useState<boolean>(false);
  const [zoteroLibraryType, setZoteroLibraryType] = useState<'users' | 'groups'>('users');
  const [zoteroLibraryId, setZoteroLibraryId] = useState<string>('');
  const [zoteroApiKey, setZoteroApiKey] = useState<string>('');
  const [zoteroLoading, setZoteroLoading] = useState<boolean>(false);
  const [zoteroAction, setZoteroAction] = useState<ZoteroAction>('idle');
  const [zoteroStatus, setZoteroStatus] = useState<UiOperationStatus>('idle');
  const [zoteroError, setZoteroError] = useState<string | null>(null);
  const [zoteroLinkResult, setZoteroLinkResult] = useState<ZoteroLinkResult>(emptyZoteroLinkResult);

  const [overviewPanel, setOverviewPanel] = useState<PanelState<LiteratureOverviewData>>({
    status: 'idle',
    data: emptyLiteratureOverviewData,
    error: null,
  });
  const [querySort, setQuerySort] = useState<QuerySort>('importance');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');
  const [overviewKeyword, setOverviewKeyword] = useState<string>('');
  const [overviewYearStart, setOverviewYearStart] = useState<number | null>(overviewYearDefaultStart);
  const [overviewYearEnd, setOverviewYearEnd] = useState<number | null>(overviewYearDefaultEnd);
  const [overviewTagKeywords, setOverviewTagKeywords] = useState<string[]>([]);
  const [overviewStatusFilter, setOverviewStatusFilter] = useState<OverviewScopeFilterInput>('all');
  const [overviewKeywordInput, setOverviewKeywordInput] = useState<string>('');
  const [overviewYearStartInput, setOverviewYearStartInput] = useState<string>('');
  const [overviewYearEndInput, setOverviewYearEndInput] = useState<string>('');
  const [overviewTagKeywordsInput, setOverviewTagKeywordsInput] = useState<string[]>([]);
  const [overviewTagPickerOpen, setOverviewTagPickerOpen] = useState<boolean>(false);
  const [overviewScopeFilterInput, setOverviewScopeFilterInput] = useState<OverviewScopeFilterInput>('all');
  const [querySortPresetInput, setQuerySortPresetInput] = useState<QuerySortPreset>('importance|desc');
  const [overviewResultItems, setOverviewResultItems] = useState<LiteratureOverviewItem[]>([]);
  const [overviewPageIndex, setOverviewPageIndex] = useState<number>(1);
  const overviewTagPickerRef = useRef<HTMLDivElement | null>(null);
  const [metadataIntakeLiteratureId, setMetadataIntakeLiteratureId] = useState<string | null>(null);
  const [metadataIntakeTab, setMetadataIntakeTab] = useState<MetadataIntakeTabKey>('abstract');
  const [metadataIntakeContext, setMetadataIntakeContext] =
    useState<MetadataIntakeOpenContext>(emptyMetadataIntakeContext);

  const pushLiteratureFeedback = useCallback((feedback: InlineFeedbackModel) => {
    setTopFeedback(feedback);
  }, []);

  useEffect(() => {
    if (!topFeedback || topFeedback.level === 'warning' || topFeedback.level === 'error') {
      return;
    }
    const timer = window.setTimeout(() => setTopFeedback(null), 3_000);
    return () => window.clearTimeout(timer);
  }, [topFeedback]);

  const loadTopicScope = useCallback(async (targetTopicId: string) => {
    const normalizedTopicId = targetTopicId.trim();
    if (!normalizedTopicId) {
      setTopicScopeItems([]);
      setTopicScopeError('Topic ID 不能为空。');
      return;
    }
    setTopicScopeLoading(true);
    setTopicScopeError(null);
    try {
      const payload = await requestGovernance({
        method: 'GET',
        path: `/topics/${encodeURIComponent(normalizedTopicId)}/literature-scope`,
      });
      setTopicScopeItems(normalizeTopicScopePayload(payload));
    } catch (error) {
      setTopicScopeItems([]);
      setTopicScopeError(error instanceof Error ? error.message : '加载选题文献范围失败。');
    } finally {
      setTopicScopeLoading(false);
    }
  }, []);

  const noopLoadPaperLiterature = useCallback(async () => {}, []);

  const loadLiteratureOverview = useCallback(async (targetTopicId: string, targetPaperId: string) => {
    const normalizedTopicId = targetTopicId.trim();
    const normalizedPaperId = targetPaperId.trim();
    if (!normalizedTopicId && !normalizedPaperId) {
      setOverviewPanel({
        status: 'error',
        data: emptyLiteratureOverviewData,
        error: 'Topic ID 与 Paper ID 至少填写一个。',
      });
      return;
    }

    setOverviewPanel((current) => ({ ...current, status: 'loading', error: null }));
    try {
      const query = new URLSearchParams();
      if (normalizedTopicId) query.set('topic_id', normalizedTopicId);
      if (normalizedPaperId) query.set('paper_id', normalizedPaperId);
      const payload = await requestGovernance({
        method: 'GET',
        path: `/literature/overview?${query.toString()}`,
      });
      const normalized = normalizeLiteratureOverviewPayload(payload);
      if (!normalized) {
        setOverviewPanel({ status: 'empty', data: emptyLiteratureOverviewData, error: null });
        setOverviewResultItems([]);
        return;
      }
      const sortedItems = projectOverviewItems(normalized.items, {
        sort: querySort,
        direction: sortDirection,
        keyword: overviewKeyword,
        yearStart: overviewYearStart,
        yearEnd: overviewYearEnd,
        tagKeywords: overviewTagKeywords,
        statusFilter: overviewStatusFilter,
      });
      setOverviewPanel({
        status: normalized.items.length > 0 ? 'ready' : 'empty',
        data: normalized,
        error: null,
      });
      setOverviewResultItems(sortedItems);
    } catch (error) {
      const message = error instanceof Error ? error.message : '加载文献综览失败。';
      if (isPaperNotFoundMessage(message) && normalizedTopicId) {
        try {
          const topicOnlyPayload = await requestGovernance({
            method: 'GET',
            path: `/literature/overview?topic_id=${encodeURIComponent(normalizedTopicId)}`,
          });
          const topicOnlyNormalized = normalizeLiteratureOverviewPayload(topicOnlyPayload);
          if (topicOnlyNormalized) {
            const topicOnlySortedItems = projectOverviewItems(topicOnlyNormalized.items, {
              sort: querySort,
              direction: sortDirection,
              keyword: overviewKeyword,
              yearStart: overviewYearStart,
              yearEnd: overviewYearEnd,
              tagKeywords: overviewTagKeywords,
              statusFilter: overviewStatusFilter,
            });
            setOverviewPanel({
              status: topicOnlyNormalized.items.length > 0 ? 'ready' : 'empty',
              data: topicOnlyNormalized,
              error: null,
            });
            setOverviewResultItems(topicOnlySortedItems);
            return;
          }
        } catch {
          // fall through to error state
        }
      }
      setOverviewPanel({ status: 'error', data: emptyLiteratureOverviewData, error: message });
      setOverviewResultItems([]);
      pushLiteratureFeedback({
        slot: 'overview',
        level: 'error',
        message: `综览加载失败：${message}`,
        recoveryAction: 'reload-overview',
      });
    }
  }, [
    overviewKeyword,
    overviewStatusFilter,
    overviewTagKeywords,
    overviewYearEnd,
    overviewYearStart,
    pushLiteratureFeedback,
    querySort,
    sortDirection,
  ]);

  useEffect(() => {
    if (overviewPanel.status === 'loading' || overviewPanel.status === 'error') return;
    setOverviewResultItems(
      projectOverviewItems(overviewPanel.data.items, {
        sort: querySort,
        direction: sortDirection,
        keyword: overviewKeyword,
        yearStart: overviewYearStart,
        yearEnd: overviewYearEnd,
        tagKeywords: overviewTagKeywords,
        statusFilter: overviewStatusFilter,
      }),
    );
  }, [
    overviewKeyword,
    overviewStatusFilter,
    overviewPanel.data.items,
    overviewPanel.status,
    overviewTagKeywords,
    overviewYearEnd,
    overviewYearStart,
    querySort,
    sortDirection,
  ]);

  const overviewSummaryStats = useMemo(() => {
    let latestUpdatedAt: string | null = null;
    let latestUpdatedAtMs = 0;
    let automationReadyCount = 0;
    let citableCount = 0;
    let excludedCount = 0;
    overviewResultItems.forEach((item) => {
      if (isOverviewAutomationReady(item)) automationReadyCount += 1;
      if (isOverviewCitable(item)) citableCount += 1;
      if (isOverviewExcluded(item)) excludedCount += 1;
      if (!item.source_updated_at) return;
      const parsedMs = new Date(item.source_updated_at).getTime();
      if (Number.isNaN(parsedMs) || parsedMs <= latestUpdatedAtMs) return;
      latestUpdatedAtMs = parsedMs;
      latestUpdatedAt = item.source_updated_at;
    });
    return {
      totalCount: overviewResultItems.length,
      latestUpdatedLabel: latestUpdatedAt ? formatTimestamp(latestUpdatedAt) : '--',
      automationReadyCount,
      citableCount,
      excludedCount,
    };
  }, [overviewResultItems]);

  const overviewPageSize = 10;
  const overviewTotalPages = Math.max(1, Math.ceil(overviewResultItems.length / overviewPageSize));
  const overviewPageItems = useMemo(() => {
    const start = (overviewPageIndex - 1) * overviewPageSize;
    return overviewResultItems.slice(start, start + overviewPageSize);
  }, [overviewPageIndex, overviewResultItems]);

  useEffect(() => {
    setOverviewPageIndex((current) => Math.max(1, Math.min(current, overviewTotalPages)));
  }, [overviewTotalPages]);

  const overviewTagOptions = useMemo(() => {
    const tagSet = new Set<string>();
    overviewPanel.data.items.forEach((item) => {
      item.tags.forEach((tag) => {
        const normalized = tag.trim();
        if (normalized.length > 0) tagSet.add(normalized);
      });
    });
    return [...tagSet].sort((left, right) => left.localeCompare(right, 'zh-CN'));
  }, [overviewPanel.data.items]);

  const overviewTagSelectionLabel = useMemo(() => {
    if (overviewTagKeywordsInput.length === 0) return '全部标签';
    if (overviewTagKeywordsInput.length <= 2) return overviewTagKeywordsInput.join('、');
    return `已选 ${overviewTagKeywordsInput.length} 个标签`;
  }, [overviewTagKeywordsInput]);

  useEffect(() => {
    if (!overviewTagPickerOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Node) || overviewTagPickerRef.current?.contains(target)) return;
      setOverviewTagPickerOpen(false);
    };
    window.addEventListener('mousedown', handlePointerDown);
    return () => window.removeEventListener('mousedown', handlePointerDown);
  }, [overviewTagPickerOpen]);

  const autoImportController = useAutoImportController({
    runsFilterStatus,
    pushLiteratureFeedback,
    setTopicProfilesStatus,
    setTopicProfilesError,
    setTopicProfiles,
    setRulesStatus,
    setRulesError,
    setAutoPullRules,
    setRunsStatus,
    setRunsError,
    setAutoPullRuns,
    setSelectedRunDetail,
    setRunDetailError,
    setRunDetailLoading,
    setTopicEditingId,
    setTopicFormTopicId,
    setTopicFormName,
    setTopicFormIsActive,
    setTopicFormInitialPullPending,
    setTopicFormIncludeKeywords,
    setTopicFormIncludeDraft,
    setTopicFormExcludeKeywords,
    setTopicFormExcludeDraft,
    setTopicFormVenueSelections,
    setTopicVenuePickerOpen,
    setTopicFormLookbackInput,
    setTopicFormYearStart,
    setTopicFormYearEnd,
    setTopicFormRuleIds,
    setTopicFormModalOpen,
    setAutoImportSubTab,
    setRuleEditingId,
    setRuleFormMaxResultsInput,
    setRuleFormLookbackInput,
    setRuleFormMinCompletenessInput,
    setRuleFormFrequency,
    setRuleFormWeekday,
    setRuleFormHourInput,
    setRuleFormSortMode,
    setRuleSourceCrossref,
    setRuleSourceArxiv,
    autoPullRules,
    autoPullRuns,
    runsPageIndex,
    setRunsPageIndex,
    selectedRunDetail,
    topicFormIncludeDraft,
    topicFormExcludeDraft,
    topicFormYearStart,
    topicFormYearEnd,
    topicFormName,
    topicFormTopicId,
    topicFormRuleIds,
    topicFormIsActive,
    topicFormInitialPullPending,
    topicFormIncludeKeywords,
    topicFormExcludeKeywords,
    topicFormVenueSelections,
    topicFormLookbackInput,
    topicEditingId,
    topicProfiles,
    topicProfilesStatus,
    rulesStatus,
    runsStatus,
    ruleFormHourInput,
    ruleFormMaxResultsInput,
    ruleFormLookbackInput,
    ruleFormMinCompletenessInput,
    ruleFormFrequency,
    ruleFormWeekday,
    ruleFormSortMode,
    ruleSourceCrossref,
    ruleSourceArxiv,
    ruleEditingId,
    topicPresetVenueOptions,
    asRecord,
    toText,
  });

  const manualImportController = useManualImportController({
    manualImportSession,
    setManualImportSession,
    manualUploadFiles,
    setManualUploadFiles,
    manualShowImportableOnly,
    manualShowErrorOnly,
    setManualShowImportableOnly,
    setManualShowErrorOnly,
    setManualOpenRowId,
    setManualOpenRowPanel,
    setManualUploadStatus,
    setManualUploadError,
    setManualUploadLoading,
    setManualDropActive,
    pushLiteratureFeedback,
    topicIdInput,
    topicId,
    paperId,
    setTopicId,
    setTopicIdInput,
    setPaperId,
    setPaperIdInput,
    loadTopicScope,
    loadLiteratureOverview,
    loadTopicProfiles: autoImportController.loadTopicProfiles,
    loadAutoPullRules: autoImportController.loadAutoPullRules,
    loadAutoPullRuns: autoImportController.loadAutoPullRuns,
    zoteroLibraryId,
    zoteroLibraryType,
    zoteroApiKey,
    manualOpenRowId,
    manualOpenRowPanel,
    setZoteroStatus,
    setZoteroError,
    setZoteroLoading,
    setZoteroAction,
    setZoteroLinkResult,
    notifyWorkbenchRefresh: () => {},
  });

  const handleOpenMetadataIntakePanel = useCallback(
    (literatureId: string, tab: MetadataIntakeTabKey = 'abstract', context?: MetadataIntakeOpenContext) => {
      setMetadataIntakeLiteratureId(literatureId);
      setMetadataIntakeTab(tab);
      setMetadataIntakeContext(context ?? emptyMetadataIntakeContext);
    },
    [],
  );

  const {
    handleScopeStatusChange,
    handleTopFeedbackRecovery,
    handleApplyLiteratureFilters,
    handleResetLightweightFilters,
    handleToggleOverviewTagKeyword,
    handleSelectAllOverviewTags,
    handleClearOverviewTagSelection,
    handleRunOverviewContentAction,
    handleDownloadContentAsset,
    handleOpenMetadataIntake,
  } = useOverviewActionsController({
    topicId,
    paperId,
    scopeReasonInput,
    pushLiteratureFeedback,
    loadTopicScope,
    loadLiteratureOverview,
    loadPaperLiterature: noopLoadPaperLiterature,
    setOverviewKeyword,
    overviewKeywordInput,
    setOverviewYearStart,
    overviewYearStartInput,
    setOverviewYearEnd,
    overviewYearEndInput,
    setOverviewTagKeywords,
    overviewTagKeywordsInput,
    setOverviewStatusFilter,
    overviewScopeFilterInput,
    setQuerySort,
    setSortDirection,
    querySortPresetInput,
    setOverviewTagPickerOpen,
    setOverviewPageIndex,
    setOverviewKeywordInput,
    setOverviewYearStartInput,
    setOverviewYearEndInput,
    setOverviewTagKeywordsInput,
    setOverviewScopeFilterInput,
    setQuerySortPresetInput,
    overviewTagOptions,
    topFeedback,
    handleImportFromZotero: manualImportController.handleImportFromZotero,
    openMetadataIntakePanel: handleOpenMetadataIntakePanel,
  });

  const handleCloseMetadataIntakePanel = useCallback(() => {
    setMetadataIntakeLiteratureId(null);
    setMetadataIntakeTab('abstract');
    setMetadataIntakeContext(emptyMetadataIntakeContext);
  }, []);

  const metadataIntakeController = useMetadataIntakeController({
    open: metadataIntakeLiteratureId !== null,
    literatureId: metadataIntakeLiteratureId,
    topicId,
    paperId,
    onClose: handleCloseMetadataIntakePanel,
    loadLiteratureOverview,
    pushLiteratureFeedback,
  });

  useEffect(() => {
    if (topicId.trim()) {
      void loadTopicScope(topicId);
    } else {
      setTopicScopeItems([]);
      setTopicScopeError(null);
    }
    void loadLiteratureOverview(topicId, paperId);
  }, [loadLiteratureOverview, loadTopicScope, paperId, topicId]);

  useEffect(() => {
    if (activeLiteratureTab !== 'auto-import') return;
    void autoImportController.loadTopicProfiles();
    void autoImportController.loadAutoPullRules();
    void autoImportController.loadAutoPullRuns();
  }, [
    activeLiteratureTab,
    autoImportController.loadAutoPullRules,
    autoImportController.loadAutoPullRuns,
    autoImportController.loadTopicProfiles,
  ]);

  useEffect(() => {
    if (activeLiteratureTab !== 'auto-import' || autoImportSubTab !== 'runs-alerts') return;
    if (autoPullRuns.length === 0) return;
    if (selectedRunDetail && autoPullRuns.some((run) => run.run_id === selectedRunDetail.run_id)) return;
    void autoImportController.loadAutoPullRunDetail(autoPullRuns[0].run_id);
  }, [
    activeLiteratureTab,
    autoImportSubTab,
    autoPullRuns,
    autoImportController.loadAutoPullRunDetail,
    selectedRunDetail,
  ]);

  useEffect(() => {
    if (activeLiteratureTab !== 'auto-import' || autoImportSubTab !== 'topic-settings') {
      setTopicFormModalOpen(false);
    }
  }, [activeLiteratureTab, autoImportSubTab]);

  useEffect(() => {
    if (activeLiteratureTab !== 'overview') {
      setMetadataIntakeLiteratureId(null);
    }
  }, [activeLiteratureTab]);

  const overviewController = useOverviewController({
    activeLiteratureTab,
    overviewKeywordInput,
    onOverviewKeywordInputChange: setOverviewKeywordInput,
    overviewYearStartInput,
    onOverviewYearStartInputChange: setOverviewYearStartInput,
    overviewYearEndInput,
    onOverviewYearEndInputChange: setOverviewYearEndInput,
    overviewTagPickerOpen,
    onOverviewTagPickerOpenChange: setOverviewTagPickerOpen,
    overviewTagPickerRef,
    overviewTagSelectionLabel,
    onSelectAllOverviewTags: handleSelectAllOverviewTags,
    onClearOverviewTagSelection: handleClearOverviewTagSelection,
    overviewTagOptions,
    overviewTagKeywordsInput,
    onToggleOverviewTagKeyword: handleToggleOverviewTagKeyword,
    overviewScopeFilterInput,
    onOverviewScopeFilterInputChange: setOverviewScopeFilterInput,
    querySortPresetInput,
    onQuerySortPresetInputChange: setQuerySortPresetInput,
    querySortPresetOptions,
    onResetLightweightFilters: handleResetLightweightFilters,
    onApplyLiteratureFilters: handleApplyLiteratureFilters,
    topicScopeLoading,
    topicScopeError,
    overviewPanel,
    overviewResultItems,
    overviewPageItems,
    onScopeStatusChange: handleScopeStatusChange,
    onRunOverviewContentAction: handleRunOverviewContentAction,
    onDownloadContentAsset: handleDownloadContentAsset,
    onOpenMetadataIntake: handleOpenMetadataIntake,
    overviewSummaryStats,
    overviewPageIndex,
    overviewTotalPages,
    onOverviewPageIndexChange: setOverviewPageIndex,
  });

  const subTabs = literatureSubTabsByTab[activeLiteratureTab] ?? [];
  const activeSubTabKey =
    activeLiteratureTab === 'auto-import'
      ? autoImportSubTab
      : activeLiteratureTab === 'manual-import'
        ? manualImportSubTab
        : activeLiteratureTab === 'content-processing'
          ? contentProcessingSubTab
          : null;

  const handleSelectSubTab = (key: string) => {
    if (activeLiteratureTab === 'auto-import') {
      setAutoImportSubTab(key as AutoImportSubTabKey);
    } else if (activeLiteratureTab === 'manual-import') {
      setManualImportSubTab(key as ManualImportSubTabKey);
    } else if (activeLiteratureTab === 'content-processing') {
      setContentProcessingSubTab(key as ContentProcessingSubTabKey);
    }
  };

  return (
    <div
      className={`pw-tool-shell${platform === 'darwin' ? ' mac' : ' win'}`}
      data-ui="page"
    >
      <header className="pw-tool-header">
        <div className="pw-tool-header-left">
          <button type="button" className="pw-btn" onClick={onBack}>
            ← 返回论文研究工作台
          </button>
          <span className="pw-tool-title">高级文献管理</span>
          <div className="pw-seg-tabs" role="tablist" aria-label="文献管理主标签">
            {literatureTabs.map((tab) => (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={activeLiteratureTab === tab.key}
                className={`pw-seg-tab${activeLiteratureTab === tab.key ? ' active' : ''}`}
                onClick={() => setActiveLiteratureTab(tab.key)}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {subTabs.length > 0 && (
          <div className="pw-seg-tabs" role="tablist" aria-label="文献管理子标签">
            {subTabs.map((sub) => (
              <button
                key={sub.key}
                type="button"
                role="tab"
                aria-selected={activeSubTabKey === sub.key}
                className={`pw-seg-tab${activeSubTabKey === sub.key ? ' active' : ''}`}
                onClick={() => handleSelectSubTab(sub.key)}
              >
                {sub.label}
              </button>
            ))}
          </div>
        )}
      </header>

      <main className="pw-tool-body pw-scroll">
        <LiteratureWorkspace
          activeLiteratureTab={activeLiteratureTab}
          contentProcessingSubTab={contentProcessingSubTab}
          autoImportTabProps={{
            active: activeLiteratureTab === 'auto-import',
            navigation: { activeSubTab: autoImportSubTab },
            controller: autoImportController,
            topicForm: {
              topicProfiles,
              topicProfilesError,
              topicFormModalOpen,
              topicEditingId,
              topicFormTopicId,
              topicFormName,
              setTopicFormName,
              topicFormInitialPullPending,
              setTopicFormInitialPullPending,
              topicFormIncludeDraft,
              setTopicFormIncludeDraft,
              topicFormIncludeKeywords,
              topicFormExcludeDraft,
              setTopicFormExcludeDraft,
              topicFormExcludeKeywords,
              topicFormVenueSelections,
              setTopicFormVenueSelections,
              topicVenuePickerOpen,
              setTopicVenuePickerOpen,
              topicFormYearStart,
              setTopicFormYearStart,
              topicFormYearEnd,
              setTopicFormYearEnd,
              topicFormRuleIds,
            },
            ruleForm: {
              ruleFormFrequency,
              setRuleFormFrequency,
              ruleFormHourInput,
              setRuleFormHourInput,
              ruleFormLookbackInput,
              setRuleFormLookbackInput,
              ruleFormMaxResultsInput,
              setRuleFormMaxResultsInput,
              ruleFormMinCompletenessInput,
              setRuleFormMinCompletenessInput,
              ruleFormSortMode,
              setRuleFormSortMode,
              ruleFormWeekday,
              setRuleFormWeekday,
              ruleSourceArxiv,
              setRuleSourceArxiv,
              ruleSourceCrossref,
              setRuleSourceCrossref,
              rulesError,
            },
            runs: {
              runsFilterStatus,
              setRunsFilterStatus,
              runsPageIndex,
              setRunsPageIndex,
              autoPullRuns,
              runsError,
              runDetailError,
              runDetailLoading,
              selectedRunDetail,
            },
            shared: {
              autoPullStatusDigest: autoImportController.autoPullStatusDigest,
              asRecord,
              autoPullHourOptions,
              autoPullLimitHint,
              autoPullLookbackHint,
              autoPullQualityHint,
              autoPullQualityPresetOptions,
              autoPullRunStatusLabels,
              autoPullSortHint,
              autoPullWeekdayOptions,
              formatTimestamp,
              resolveRunSortTimestamp,
              topicYearMinBound,
              topicYearMaxBound,
              updateHelpTooltipAlignment,
            },
          }}
          manualImportTabProps={{
            active: activeLiteratureTab === 'manual-import',
            navigation: {
              activeSubTab: manualImportSubTab,
              manualDropActive,
              setManualDropActive,
              manualShowImportableOnly,
              setManualShowImportableOnly,
              manualShowErrorOnly,
              setManualShowErrorOnly,
              manualOpenRowId,
              manualOpenRowPanel,
            },
            controller: manualImportController,
            upload: {
              manualUploadStatus,
              manualUploadLoading,
              manualUploadError,
              manualUploadFiles,
            },
            zotero: {
              zoteroLibraryType,
              setZoteroLibraryType,
              zoteroLibraryId,
              setZoteroLibraryId,
              zoteroApiKey,
              setZoteroApiKey,
              zoteroStatus,
              zoteroLoading,
              zoteroAction,
              zoteroLinkResult,
              zoteroError,
            },
            shared: {
              manualUploadFormatHint,
              updateHelpTooltipAlignment,
              formatManualUploadFileStatusLabel,
              mapManualValidationErrors,
              getManualFieldErrorText,
            },
          }}
          overviewTabProps={overviewController}
          metadataIntakePanelProps={{
            open: metadataIntakeLiteratureId !== null,
            literatureId: metadataIntakeLiteratureId,
            initialTab: metadataIntakeTab,
            sourceUrl: metadataIntakeContext.source_url,
            doi: metadataIntakeContext.doi,
            arxivId: metadataIntakeContext.arxiv_id,
            onRunOverviewContentAction: handleRunOverviewContentAction,
            onClose: handleCloseMetadataIntakePanel,
            controller: metadataIntakeController,
          }}
        />

        {topFeedback && (
          <section className={`literature-bottom-alert is-${topFeedback.level}`} role="status" aria-live="polite">
            <p
              data-ui="text"
              data-variant="caption"
              data-tone={topFeedback.level === 'error' ? 'danger' : 'primary'}
              title={topFeedback.message}
            >
              {topFeedback.message}
            </p>
            {topFeedback.recoveryAction && (
              <button
                className="literature-bottom-alert-link"
                type="button"
                onClick={handleTopFeedbackRecovery}
              >
                恢复
              </button>
            )}
            <button
              className="literature-bottom-alert-close"
              type="button"
              aria-label="关闭提示"
              onClick={() => setTopFeedback(null)}
            >
              ×
            </button>
          </section>
        )}
      </main>
    </div>
  );
}
