import type {
  ChangeEvent,
  DragEvent,
} from 'react';
import { requestGovernance } from '../../shared/api';
import {
  devAutoPullRuleSeeds,
  devInjectedTopicIds,
  devTopicRuleBindingsByTopicId,
  manualImportTestItems,
  manualImportTestTopicProfiles,
} from '../../shared/constants';
import {
  asRecord,
  detectManualUploadFileFormat,
  normalizeAutoPullRulePayload,
  resolveSystemTimezone,
  toText,
} from '../../shared/normalizers';
import {
  convertParsedImportItemsToDraftRows,
  parseManualUploadToDraftRows,
  validateManualDraftRows,
} from '../../manual-import-utils';
import type {
  ManualImportControllerInput,
  ManualImportControllerOutput,
} from '../types';
import { applyManualImportSessionRows } from './manualImportSession';
import { injectTitleCardDemoData } from './titleCardDemoInjection';

type ManualImportUploadOutput = Pick<
  ManualImportControllerOutput,
  | 'handleManualUpload'
  | 'handleManualUploadDrop'
  | 'handleInjectManualImportTestData'
  | 'handleClearInjectedManualImportData'
  | 'handleRemoveManualUploadFile'
>;

export function useManualImportUploadController(input: ManualImportControllerInput): ManualImportUploadOutput {
  const {
    loadAutoPullRules,
    loadAutoPullRuns,
    loadLiteratureOverview,
    loadTopicProfiles,
    loadTopicScope,
    manualImportSession,
    pushLiteratureFeedback,
    setManualDropActive,
    setManualImportSession,
    setManualOpenRowId,
    setManualOpenRowPanel,
    setManualShowErrorOnly,
    setManualShowImportableOnly,
    setManualUploadError,
    setManualUploadFiles,
    setManualUploadLoading,
    setManualUploadStatus,
    setPaperId,
    setPaperIdInput,
    setTopicId,
    setTopicIdInput,
    topicId,
    topicIdInput,
    notifyWorkbenchRefresh,
  } = input;

  const sessionMutators = {
    manualImportSession,
    setManualImportSession,
    setManualShowImportableOnly,
    setManualShowErrorOnly,
    setManualOpenRowId,
    setManualOpenRowPanel,
    setManualUploadStatus,
    setManualUploadError,
    pushLiteratureFeedback,
  } as const;

  const importThroughPrivilegedDesktopPath = async (droppedFiles?: File[] | null) => {
    const parseDropped = window.desktopApi?.parseDroppedLiteratureImportFile;
    const selectAndParse = window.desktopApi?.selectAndParseLiteratureImportFile;
    const hasDroppedBatch = Boolean(droppedFiles && droppedFiles.length > 0);
    if (typeof window === 'undefined' || (hasDroppedBatch ? !parseDropped : !selectAndParse)) {
      const message = '本地文件导入仅在受信任桌面客户端中可用（浏览器回退态已禁用本地文件读取）。';
      setManualUploadStatus('error');
      setManualUploadError(message);
      pushLiteratureFeedback({
        slot: 'manual-import',
        level: 'warning',
        message,
      });
      return;
    }

    setManualUploadLoading(true);
    setManualUploadStatus('loading');
    setManualUploadError(null);
    const batchTs = Date.now();

    try {
      const targets: Array<File | null> = hasDroppedBatch ? droppedFiles! : [null];
      const newBadges: Array<{
        id: string;
        fileName: string;
        format: ReturnType<typeof detectManualUploadFileFormat>;
        status: 'parsed' | 'empty' | 'failed';
        rowCount: number;
      }> = [];
      const mergedRows: ReturnType<typeof convertParsedImportItemsToDraftRows> = [];
      const parsedFileNames: string[] = [];
      const errors: string[] = [];
      let allCanceled = true;

      for (let idx = 0; idx < targets.length; idx += 1) {
        const droppedFile = targets[idx];
        const result =
          droppedFile && parseDropped
            ? await parseDropped(droppedFile)
            : await selectAndParse!();
        if (result.canceled) {
          continue;
        }
        allCanceled = false;
        const badgeId = `manual-upload-${batchTs}-${idx + 1}`;
        const rawPath = result.file_path ?? droppedFile?.name ?? 'selected-file';
        const fileName = rawPath.split(/[\\/]/).pop() || rawPath;
        const format = detectManualUploadFileFormat(fileName);

        if (result.error) {
          newBadges.push({
            id: badgeId,
            fileName,
            format,
            status: 'failed',
            rowCount: 0,
          });
          errors.push(`${fileName}: ${result.error}`);
          continue;
        }

        const items = result.items ?? [];
        if (items.length === 0) {
          newBadges.push({
            id: badgeId,
            fileName,
            format,
            status: 'empty',
            rowCount: 0,
          });
          continue;
        }

        // R41-P2-2 & R43-P2-2: Convert backend N7-guarded parsed items directly while preserving
        // format semantics (for BibTeX/RIS/CSV, prefer canonical DOI / arXiv ID / URL ahead of
        // export-local IDs so unrelated exports never collide on (manual, sourceItemId)).
        const lowerFileName = fileName.toLowerCase();
        const resolvedFormat =
          result.format
          ?? (lowerFileName.endsWith('.ris')
            ? 'ris'
            : format === 'bibtex'
              ? 'bibtex'
              : format === 'csv'
                ? 'csv'
                : format === 'json'
                  ? 'json'
                  : undefined);
        const rows = convertParsedImportItemsToDraftRows(items, resolvedFormat);
        newBadges.push({
          id: badgeId,
          fileName,
          format,
          status: rows.length > 0 ? 'parsed' : 'empty',
          rowCount: rows.length,
        });
        if (rows.length > 0) {
          parsedFileNames.push(fileName);
          mergedRows.push(...rows);
        }
      }

      if (allCanceled) {
        setManualUploadStatus('idle');
        return;
      }

      if (newBadges.length > 0) {
        setManualUploadFiles((current) => [...newBadges, ...current]);
      }

      if (mergedRows.length > 0) {
        const batchFileName =
          parsedFileNames.length === 1
            ? parsedFileNames[0]
            : `${parsedFileNames[0]} 等 ${parsedFileNames.length} 个文件`;
        applyManualImportSessionRows(sessionMutators, {
          fileName: batchFileName,
          rows: mergedRows,
          source: 'upload',
        });
        if (errors.length > 0) {
          const partialMsg = `部分文件解析失败（已导入其余文件）：${errors.join('；')}`;
          setManualUploadError(partialMsg);
          pushLiteratureFeedback({
            slot: 'manual-import',
            level: 'warning',
            message: partialMsg,
          });
        }
        return;
      }

      if (errors.length > 0) {
        const errorMsg = errors.join('；');
        setManualUploadStatus('error');
        setManualUploadError(errorMsg);
        pushLiteratureFeedback({
          slot: 'manual-import',
          level: 'error',
          message: `受保护文件解析失败：${errorMsg}`,
        });
        return;
      }

      const emptyMsg = '未解析到可导入文献，请检查文件格式（JSON/CSV/BibTeX/RIS）。';
      setManualUploadStatus('empty');
      setManualUploadError(emptyMsg);
      pushLiteratureFeedback({
        slot: 'manual-import',
        level: 'warning',
        message: emptyMsg,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : '文件解析失败。';
      setManualUploadStatus('error');
      setManualUploadError(message);
      pushLiteratureFeedback({
        slot: 'manual-import',
        level: 'error',
        message: `文件解析失败：${message}`,
      });
    } finally {
      setManualUploadLoading(false);
      setManualDropActive(false);
    }
  };

  const handleManualUpload = async (event?: ChangeEvent<HTMLInputElement>) => {
    if (event?.target) {
      event.target.value = '';
    }
    await importThroughPrivilegedDesktopPath(null);
  };

  const handleManualUploadDrop = async (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    setManualDropActive(false);
    const droppedFiles = Array.from(event.dataTransfer?.files ?? []);
    if (droppedFiles.length === 0) {
      return;
    }
    // R7-P2-9: Route ALL dropped files through the N7-guarded desktop preload/backend parser
    // and merge them into a single import batch without ever reading file bytes in the renderer.
    await importThroughPrivilegedDesktopPath(droppedFiles);
  };

  const upsertDevTopicProfiles = async (): Promise<{ created: number; updated: number; failed: number }> => {
    let created = 0;
    let updated = 0;
    let failed = 0;

    for (const payload of manualImportTestTopicProfiles) {
      try {
        await requestGovernance({
          method: 'POST',
          path: '/topics/settings',
          body: payload,
        });
        created += 1;
      } catch (error) {
        const message = error instanceof Error ? error.message : '';
        const shouldPatch = message.includes('already exists') || message.includes('VERSION_CONFLICT');
        if (!shouldPatch) {
          failed += 1;
          continue;
        }
        try {
          await requestGovernance({
            method: 'PATCH',
            path: `/topics/settings/${encodeURIComponent(payload.topic_id)}`,
            body: {
              name: payload.name,
              is_active: payload.is_active,
              include_keywords: payload.include_keywords,
              exclude_keywords: payload.exclude_keywords,
              venue_filters: payload.venue_filters,
              default_lookback_days: payload.default_lookback_days,
              default_min_year: payload.default_min_year,
              default_max_year: payload.default_max_year,
              rule_ids: payload.rule_ids,
            },
          });
          updated += 1;
        } catch {
          failed += 1;
        }
      }
    }

    return { created, updated, failed };
  };

  const upsertDevAutoPullRules = async (): Promise<{
    created: number;
    updated: number;
    failed: number;
    ruleIdByName: Map<string, string>;
  }> => {
    let created = 0;
    let updated = 0;
    let failed = 0;
    const ruleIdByName = new Map<string, string>();
    const scheduleTimezone = resolveSystemTimezone();
    const existingRuleIdByName = new Map<string, string>();

    try {
      const payload = await requestGovernance({
        method: 'GET',
        path: '/auto-pull/rules',
      });
      const existingRules = normalizeAutoPullRulePayload(payload);
      existingRules.forEach((rule) => {
        existingRuleIdByName.set(rule.name, rule.rule_id);
      });
    } catch {
      // Best effort: continue and try create flow.
    }

    for (const seed of devAutoPullRuleSeeds) {
      const body = {
        scope: seed.scope,
        name: seed.name,
        query_spec: {
          include_keywords: seed.include_keywords,
          exclude_keywords: seed.exclude_keywords,
          authors: [],
          venues: seed.venues,
          max_results_per_source: 20,
        },
        time_spec: {
          lookback_days: seed.lookback_days,
          min_year: seed.min_year,
          max_year: seed.max_year,
        },
        quality_spec: {
          min_quality_score: seed.min_quality_score,
        },
        sources: [
          {
            source: 'CROSSREF' as const,
            enabled: true,
            priority: 10,
          },
          {
            source: 'ARXIV' as const,
            enabled: true,
            priority: 20,
          },
        ],
        schedules: [
          {
            frequency: 'DAILY' as const,
            days_of_week: [],
            hour: 9,
            minute: 0,
            timezone: scheduleTimezone,
            active: true,
          },
        ],
      };

      const existingRuleId = existingRuleIdByName.get(seed.name);
      if (existingRuleId) {
        try {
          await requestGovernance({
            method: 'PATCH',
            path: `/auto-pull/rules/${encodeURIComponent(existingRuleId)}`,
            body,
          });
          updated += 1;
          ruleIdByName.set(seed.name, existingRuleId);
        } catch {
          failed += 1;
        }
        continue;
      }

      try {
        const createPayload = await requestGovernance({
          method: 'POST',
          path: '/auto-pull/rules',
          body,
        });
        const root = asRecord(createPayload);
        const createdRuleId =
          toText(root?.rule_id)
          ?? toText(asRecord(root?.item)?.rule_id)
          ?? toText(asRecord(root?.rule)?.rule_id)
          ?? null;
        if (!createdRuleId) {
          failed += 1;
          continue;
        }
        created += 1;
        existingRuleIdByName.set(seed.name, createdRuleId);
        ruleIdByName.set(seed.name, createdRuleId);
      } catch (error) {
        const message = error instanceof Error ? error.message : '';
        const shouldResolveAgain = message.includes('already exists') || message.includes('VERSION_CONFLICT');
        if (!shouldResolveAgain) {
          failed += 1;
          continue;
        }
        try {
          const refetchPayload = await requestGovernance({
            method: 'GET',
            path: '/auto-pull/rules',
          });
          const matchedRuleId = normalizeAutoPullRulePayload(refetchPayload).find((rule) => rule.name === seed.name)?.rule_id;
          if (!matchedRuleId) {
            failed += 1;
            continue;
          }
          await requestGovernance({
            method: 'PATCH',
            path: `/auto-pull/rules/${encodeURIComponent(matchedRuleId)}`,
            body,
          });
          existingRuleIdByName.set(seed.name, matchedRuleId);
          ruleIdByName.set(seed.name, matchedRuleId);
          updated += 1;
        } catch {
          failed += 1;
        }
      }
    }

    return {
      created,
      updated,
      failed,
      ruleIdByName,
    };
  };

  const bindDevRulesToTopics = async (
    ruleIdByName: Map<string, string>,
  ): Promise<{ updated: number; failed: number }> => {
    let updated = 0;
    let failed = 0;

    for (const topic of manualImportTestTopicProfiles) {
      const ruleNames = devTopicRuleBindingsByTopicId[topic.topic_id] ?? [];
      const ruleIds = ruleNames
        .map((name) => ruleIdByName.get(name))
        .filter((ruleId): ruleId is string => Boolean(ruleId));
      try {
        await requestGovernance({
          method: 'PATCH',
          path: `/topics/settings/${encodeURIComponent(topic.topic_id)}`,
          body: {
            rule_ids: ruleIds,
          },
        });
        updated += 1;
      } catch {
        failed += 1;
      }
    }

    return { updated, failed };
  };

  const triggerDevRuleRuns = async (
    ruleIds: string[],
  ): Promise<{ triggered: number; failed: number }> => {
    let triggered = 0;
    let failed = 0;
    const uniqueRuleIds = [...new Set(ruleIds)];

    for (const ruleId of uniqueRuleIds) {
      try {
        await requestGovernance({
          method: 'POST',
          path: `/auto-pull/rules/${encodeURIComponent(ruleId)}/runs`,
          body: {
            trigger_type: 'MANUAL',
            full_refresh: false,
          },
        });
        triggered += 1;
      } catch {
        failed += 1;
      }
    }

    return { triggered, failed };
  };

  const handleInjectManualImportTestData = async () => {
    const rows = parseManualUploadToDraftRows('manual-import-test.json', JSON.stringify(manualImportTestItems));
    if (rows.length === 0) {
      pushLiteratureFeedback({
        slot: 'manual-import',
        level: 'error',
        message: '测试数据注入失败，请检查样例数据。',
      });
      return;
    }

    applyManualImportSessionRows(sessionMutators, {
      fileName: 'manual-import-test.json',
      rows,
      source: 'seed',
    });
    const validSeedItems = validateManualDraftRows(rows)
      .filter((entry): entry is typeof entry & { normalized: NonNullable<typeof entry.normalized> } =>
        entry.is_valid && Boolean(entry.normalized),
      )
      .map((entry) => entry.normalized);
    const activeTopicId = topicIdInput.trim() || topicId.trim();
    let seedImportNewCount = 0;
    let seedImportDedupCount = 0;
    let seedImportFailedCount = 0;
    let seedScopedCount = 0;
    let seedImportError: string | null = null;
    let seedScopeError: string | null = null;
    let titleCardSeedError: string | null = null;
    let titleCardSeedResult: Awaited<ReturnType<typeof injectTitleCardDemoData>> | null = null;

    if (validSeedItems.length > 0) {
      try {
        const importPayload = await requestGovernance({
          method: 'POST',
          path: '/literature/collections/import',
          body: {
            items: validSeedItems,
          },
        });
        const importRoot = asRecord(importPayload);
        const importResults = Array.isArray(importRoot?.results) ? importRoot.results : [];
        const normalizedImportResults = importResults
          .map((item) => asRecord(item))
          .filter((item): item is Record<string, unknown> => item !== null);

        seedImportNewCount = normalizedImportResults.filter((item) => item.is_new === true).length;
        seedImportDedupCount = normalizedImportResults.filter((item) => item.is_new === false).length;
        seedImportFailedCount = Math.max(0, validSeedItems.length - normalizedImportResults.length);

        const importedLiteratureIds = normalizedImportResults
          .map((item) => toText(item.literature_id))
          .filter((item): item is string => Boolean(item));

        if (activeTopicId && importedLiteratureIds.length > 0) {
          try {
            await requestGovernance({
              method: 'POST',
              path: `/topics/${encodeURIComponent(activeTopicId)}/literature-scope`,
              body: {
                actions: importedLiteratureIds.map((literatureId) => ({
                  literature_id: literatureId,
                  scope_status: 'in_scope',
                  reason: 'DEV 注入测试数据',
                })),
              },
            });
            seedScopedCount = importedLiteratureIds.length;
            setTopicId(activeTopicId);
            setTopicIdInput(activeTopicId);
            setPaperId('');
            setPaperIdInput('');
            await loadTopicScope(activeTopicId);
            await loadLiteratureOverview(activeTopicId, '');
          } catch (error) {
            seedScopeError = error instanceof Error ? error.message : '注入后写入选题范围失败。';
          }
        }
      } catch (error) {
        seedImportError = error instanceof Error ? error.message : '注入后自动入库失败。';
      }
    }

    try {
      titleCardSeedResult = await injectTitleCardDemoData();
      if (titleCardSeedResult.errors.length > 0) {
        titleCardSeedError = titleCardSeedResult.errors.slice(0, 2).join('；');
      }
    } catch (error) {
      titleCardSeedError = error instanceof Error ? error.message : '题目卡测试数据注入失败。';
    }

    const topicSyncResult = await upsertDevTopicProfiles();
    const ruleSyncResult = await upsertDevAutoPullRules();
    const topicRuleBindingResult = await bindDevRulesToTopics(ruleSyncResult.ruleIdByName);
    const runTriggerResult = await triggerDevRuleRuns([...ruleSyncResult.ruleIdByName.values()]);
    await loadTopicProfiles();
    await loadAutoPullRules();
    await loadAutoPullRuns();
    notifyWorkbenchRefresh();
    pushLiteratureFeedback({
      slot: 'auto-import',
      level:
        topicSyncResult.failed > 0
        || ruleSyncResult.failed > 0
        || topicRuleBindingResult.failed > 0
        || runTriggerResult.failed > 0
        || seedImportFailedCount > 0
        || seedImportError !== null
        || seedScopeError !== null
        || titleCardSeedError !== null
          ? 'warning'
          : 'success',
      message:
        `DEV 注入完成：手动入库 新增 ${seedImportNewCount}/去重 ${seedImportDedupCount}/失败 ${seedImportFailedCount}` +
        `；写入选题范围 ${seedScopedCount}` +
        `${seedImportError ? `（入库异常：${seedImportError}）` : ''}` +
        `${seedScopeError ? `（范围异常：${seedScopeError}）` : ''}` +
        `；题目卡 demo 文献 新增 ${titleCardSeedResult?.literatureCreated ?? 0}/复用 ${titleCardSeedResult?.literatureReused ?? 0}/失败 ${titleCardSeedResult?.literatureFailed ?? 0}` +
        `；题目卡 新建 ${titleCardSeedResult?.titleCardsCreated ?? 0}/复用 ${titleCardSeedResult?.titleCardsReused ?? 0}/失败 ${titleCardSeedResult?.titleCardsFailed ?? 0}` +
        `；证据补链 ${titleCardSeedResult?.evidenceLinksAdded ?? 0}` +
        `；流程记录新建 ${titleCardSeedResult?.workflowRecordsCreated ?? 0}` +
        `；晋升 新触发 ${titleCardSeedResult?.promotionsTriggered ?? 0}/已存在 ${titleCardSeedResult?.promotionsSkipped ?? 0}` +
        `${titleCardSeedError ? `（题目卡异常：${titleCardSeedError}）` : ''}` +
        `；主题 新增 ${topicSyncResult.created}/更新 ${topicSyncResult.updated}/失败 ${topicSyncResult.failed}` +
        `；规则 新增 ${ruleSyncResult.created}/更新 ${ruleSyncResult.updated}/失败 ${ruleSyncResult.failed}` +
        `；主题绑定 成功 ${topicRuleBindingResult.updated}/失败 ${topicRuleBindingResult.failed}` +
        `；运行触发 成功 ${runTriggerResult.triggered}/失败 ${runTriggerResult.failed}。`,
    });
  };

  const handleClearInjectedManualImportData = async () => {
    setManualImportSession(null);
    setManualUploadFiles([]);
    setManualShowImportableOnly(false);
    setManualShowErrorOnly(false);
    setManualOpenRowId(null);
    setManualOpenRowPanel(null);
    setManualUploadStatus('idle');
    setManualUploadError(null);

    let deactivated = 0;
    for (const injectedTopicId of devInjectedTopicIds) {
      try {
        await requestGovernance({
          method: 'PATCH',
          path: `/topics/settings/${encodeURIComponent(injectedTopicId)}`,
          body: {
            is_active: false,
          },
        });
        deactivated += 1;
      } catch {
        // Ignore missing DEV topics on clear.
      }
    }
    if (deactivated > 0) {
      await loadTopicProfiles();
    }

    pushLiteratureFeedback({
      slot: 'manual-import',
      level: 'info',
      message: `已取消注入数据并清空当前手动导入草稿。DEV 主题停用 ${deactivated} 个。`,
    });
  };

  const handleRemoveManualUploadFile = (fileId: string) => {
    setManualUploadFiles((current) => current.filter((item) => item.id !== fileId));
  };

  return {
    handleManualUpload,
    handleManualUploadDrop,
    handleInjectManualImportTestData,
    handleClearInjectedManualImportData,
    handleRemoveManualUploadFile,
  };
}
