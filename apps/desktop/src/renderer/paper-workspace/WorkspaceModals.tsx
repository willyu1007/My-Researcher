import { useEffect, useState } from 'react';
import type { PaperWorkspaceListItem } from '@paper-engineering-assistant/shared/research-lifecycle/paper-workspace-contracts';
import type { TitleCardDTO } from '@paper-engineering-assistant/shared/research-lifecycle/title-card-management-contracts';
import { isDesktopClientAvailable, paperWorkspaceApi } from './paper-workspace-api';

const BROWSER_FALLBACK_WRITE_NOTICE =
  '当前处于浏览器只读预览模式，新建、纳管、重命名与删除论文仅在 Electron 桌面客户端中可用。';

export interface NewPaperModalProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (input: { display_title: string; workspace_dir: string; brief: string }) => Promise<void>;
}

export function NewPaperModal({ open, onClose, onSubmit }: NewPaperModalProps) {
  const [title, setTitle] = useState('');
  const [dir, setDir] = useState('');
  const [brief, setBrief] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const desktopWriteReady = isDesktopClientAvailable();

  if (!open) return null;

  const handlePickDir = async () => {
    const picked = await window.desktopApi?.selectDirectory({ title: '选择新论文工作区目录' });
    if (picked) setDir(picked);
  };

  const handleConfirm = async () => {
    if (!desktopWriteReady) {
      setError(BROWSER_FALLBACK_WRITE_NOTICE);
      return;
    }
    setError(null);
    if (!title.trim() || !dir.trim()) {
      setError('请填写论文标题并指定本地工作区绝对目录。');
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit({ display_title: title.trim(), workspace_dir: dir.trim(), brief: brief.trim() });
      setTitle('');
      setDir('');
      setBrief('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="pw-modal-backdrop" role="dialog" aria-modal="true" aria-label="新建论文">
      <div className="pw-modal">
        <div className="pw-modal-head">
          <h3>新建论文工作区</h3>
          <button type="button" className="pw-icon-btn" onClick={onClose} aria-label="关闭">
            ✕
          </button>
        </div>
        <div className="pw-modal-body pw-scroll">
          {!desktopWriteReady && (
            <div className="pw-decision-callout">{BROWSER_FALLBACK_WRITE_NOTICE}</div>
          )}
          {error && <div className="pw-decision-callout danger">{error}</div>}
          <div className="pw-field">
            <label className="pw-field-label" htmlFor="pw-new-title">
              论文工作标题
            </label>
            <input
              id="pw-new-title"
              className="pw-input"
              placeholder="例如：多跳检索中的组合证据对齐"
              disabled={!desktopWriteReady}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div className="pw-field">
            <label className="pw-field-label" htmlFor="pw-new-dir">
              本地工作区目录（绝对路径，不可与已有论文重叠）
            </label>
            <div className="pw-field-row">
              <input
                id="pw-new-dir"
                className="pw-input"
                placeholder="/path/to/my-papers/paper-01"
                disabled={!desktopWriteReady}
                value={dir}
                onChange={(e) => setDir(e.target.value)}
              />
              {window.desktopApi?.selectDirectory && (
                <button type="button" className="pw-btn" onClick={() => void handlePickDir()}>
                  浏览目录
                </button>
              )}
            </div>
          </div>
          <div className="pw-field">
            <label className="pw-field-label" htmlFor="pw-new-brief">
              研究背景与初步想法（可选）
            </label>
            <textarea
              id="pw-new-brief"
              className="pw-textarea"
              placeholder="简要描述你关心的研究问题、评测场景或初步假设..."
              disabled={!desktopWriteReady}
              value={brief}
              onChange={(e) => setBrief(e.target.value)}
            />
          </div>
        </div>
        <div className="pw-modal-foot">
          <button type="button" className="pw-btn" onClick={onClose} disabled={submitting}>
            取消
          </button>
          <button
            type="button"
            className="pw-btn primary"
            disabled={submitting || !desktopWriteReady}
            onClick={() => void handleConfirm()}
          >
            {submitting ? '正在创建...' : '创建并进入会话'}
          </button>
        </div>
      </div>
    </div>
  );
}

export interface AdoptPaperModalProps {
  open: boolean;
  onClose: () => void;
  onAdopted: (adoptedWorkspaceId?: string) => Promise<void>;
}

export function AdoptPaperModal({ open, onClose, onAdopted }: AdoptPaperModalProps) {
  const [titleCards, setTitleCards] = useState<TitleCardDTO[]>([]);
  const [selectedTitleCardId, setSelectedTitleCardId] = useState('');
  const [bridgeId, setBridgeId] = useState('');
  const [paperProjectId, setPaperProjectId] = useState('');
  const [workspaceDir, setWorkspaceDir] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [disambiguation, setDisambiguation] = useState<{
    workspaceId: string;
    candidates: string[];
    selectedRunId: string;
  } | null>(null);
  const desktopWriteReady = isDesktopClientAvailable();

  useEffect(() => {
    if (!open) {
      setDisambiguation(null);
      setError(null);
      return;
    }
    void paperWorkspaceApi
      .listTitleCards()
      .then((res) => setTitleCards(res.items ?? []))
      .catch(() => setTitleCards([]));
  }, [open]);

  if (!open) return null;

  const handleAdopt = async () => {
    if (!desktopWriteReady) {
      setError(BROWSER_FALLBACK_WRITE_NOTICE);
      return;
    }
    setError(null);
    if (!workspaceDir.trim()) {
      setError('请指定要绑定的本地工作区目录。');
      return;
    }
    if (!selectedTitleCardId && !bridgeId.trim() && !paperProjectId.trim()) {
      setError('请至少选择一条存量选题卡，或填写晋升桥接 ID / 存量论文项目 ID。');
      return;
    }
    setSubmitting(true);
    try {
      const res = await paperWorkspaceApi.adoptWorkspace({
        workspace_dir: workspaceDir.trim(),
        title_card_id: selectedTitleCardId || null,
        accepted_bridge_id: bridgeId.trim() || null,
        paper_project_id: paperProjectId.trim() || null,
      });
      if (
        res.waiting_run_disambiguation_required
        && res.candidate_waiting_workflow_run_ids.length > 0
      ) {
        setDisambiguation({
          workspaceId: res.workspace.id,
          candidates: res.candidate_waiting_workflow_run_ids,
          selectedRunId: res.candidate_waiting_workflow_run_ids[0] ?? '',
        });
        await onAdopted(res.workspace.id);
        return;
      }
      await onAdopted(res.workspace.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDisambiguation = async () => {
    if (!disambiguation || !disambiguation.selectedRunId) {
      setError('请先选择一条待继续的选题工作流运行。');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await paperWorkspaceApi.updateWorkspace(disambiguation.workspaceId, {
        adopted_waiting_workflow_run_id: disambiguation.selectedRunId,
      });
      await onAdopted(disambiguation.workspaceId);
      setDisambiguation(null);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="pw-modal-backdrop" role="dialog" aria-modal="true" aria-label="纳管存量论文">
      <div className="pw-modal">
        <div className="pw-modal-head">
          <h3>{disambiguation ? '确认绑定的选题工作流运行' : '纳管存量选题 / 论文'}</h3>
          <button type="button" className="pw-icon-btn" onClick={onClose} aria-label="关闭">
            ✕
          </button>
        </div>
        <div className="pw-modal-body pw-scroll">
          {!desktopWriteReady && (
            <div className="pw-decision-callout">{BROWSER_FALLBACK_WRITE_NOTICE}</div>
          )}
          {error && <div className="pw-decision-callout danger">{error}</div>}
          {disambiguation ? (
            <>
              <div className="pw-decision-callout">
                该存量选题存在多条处于等待人工判断状态的选题工作流运行，请显式选择其中一条作为当前工作区的活跃运行，再启用门控提交。
              </div>
              <div className="pw-field">
                <label className="pw-field-label" htmlFor="pw-adopt-run-select">
                  选择待绑定的工作流运行
                </label>
                <select
                  id="pw-adopt-run-select"
                  className="pw-select"
                  value={disambiguation.selectedRunId}
                  onChange={(e) =>
                    setDisambiguation((prev) =>
                      prev ? { ...prev, selectedRunId: e.target.value } : prev,
                    )
                  }
                >
                  {disambiguation.candidates.map((runId) => (
                    <option key={runId} value={runId}>
                      {runId}
                    </option>
                  ))}
                </select>
              </div>
            </>
          ) : (
            <>
              <div className="pw-field">
                <label className="pw-field-label" htmlFor="pw-adopt-tc">
                  选择已有选题卡
                </label>
                <select
                  id="pw-adopt-tc"
                  className="pw-select"
                  disabled={!desktopWriteReady}
                  value={selectedTitleCardId}
                  onChange={(e) => setSelectedTitleCardId(e.target.value)}
                >
                  <option value="">-- 不选（或改填下方桥接/项目 ID）--</option>
                  {titleCards.map((card) => (
                    <option key={card.title_card_id} value={card.title_card_id}>
                      {card.working_title}（{card.status}）
                    </option>
                  ))}
                </select>
              </div>
              <div className="pw-field">
                <label className="pw-field-label" htmlFor="pw-adopt-bridge">
                  或填写已接受晋升桥接 ID（可选）
                </label>
                <input
                  id="pw-adopt-bridge"
                  className="pw-input"
                  placeholder="bridge_..."
                  disabled={!desktopWriteReady}
                  value={bridgeId}
                  onChange={(e) => setBridgeId(e.target.value)}
                />
              </div>
              <div className="pw-field">
                <label className="pw-field-label" htmlFor="pw-adopt-pp">
                  或填写存量直建论文项目 ID（可选）
                </label>
                <input
                  id="pw-adopt-pp"
                  className="pw-input"
                  placeholder="paper_..."
                  disabled={!desktopWriteReady}
                  value={paperProjectId}
                  onChange={(e) => setPaperProjectId(e.target.value)}
                />
              </div>
              <div className="pw-field">
                <label className="pw-field-label" htmlFor="pw-adopt-dir">
                  绑定本地工作区目录
                </label>
                <div className="pw-field-row">
                  <input
                    id="pw-adopt-dir"
                    className="pw-input"
                    placeholder="/path/to/paper-workspace"
                    disabled={!desktopWriteReady}
                    value={workspaceDir}
                    onChange={(e) => setWorkspaceDir(e.target.value)}
                  />
                  {window.desktopApi?.selectDirectory && (
                    <button
                      type="button"
                      className="pw-btn"
                      onClick={() =>
                        void window.desktopApi
                          ?.selectDirectory({ title: '选择本地工作区目录' })
                          .then((picked) => {
                            if (picked) setWorkspaceDir(picked);
                          })
                      }
                    >
                      浏览
                    </button>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
        <div className="pw-modal-foot">
          <button type="button" className="pw-btn" onClick={onClose} disabled={submitting}>
            {disambiguation ? '稍后选择' : '取消'}
          </button>
          {disambiguation ? (
            <button
              type="button"
              className="pw-btn primary"
              disabled={submitting || !disambiguation.selectedRunId || !desktopWriteReady}
              onClick={() => void handleConfirmDisambiguation()}
            >
              {submitting ? '正在绑定...' : '确认绑定工作流运行'}
            </button>
          ) : (
            <button
              type="button"
              className="pw-btn primary"
              disabled={submitting || !desktopWriteReady}
              onClick={() => void handleAdopt()}
            >
              {submitting ? '正在纳管...' : '纳管到工作台'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export interface RenamePaperModalProps {
  target: PaperWorkspaceListItem | null;
  onClose: () => void;
  onConfirm: (workspaceId: string, newTitle: string) => Promise<void>;
}

export function RenamePaperModal({ target, onClose, onConfirm }: RenamePaperModalProps) {
  const [title, setTitle] = useState(target?.workspace.display_title ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const desktopWriteReady = isDesktopClientAvailable();

  useEffect(() => {
    setTitle(target?.workspace.display_title ?? '');
    setError(null);
  }, [target]);

  if (!target) return null;

  const submit = async () => {
    if (!desktopWriteReady) {
      setError(BROWSER_FALLBACK_WRITE_NOTICE);
      return;
    }
    if (!title.trim()) {
      setError('论文标题不能为空。');
      return;
    }
    setSaving(true);
    try {
      await onConfirm(target.workspace.id, title.trim());
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="pw-modal-backdrop" role="dialog" aria-modal="true" aria-label="重命名论文">
      <div className="pw-modal">
        <div className="pw-modal-head">
          <h3>重命名论文</h3>
          <button type="button" className="pw-icon-btn" onClick={onClose} aria-label="关闭">
            ✕
          </button>
        </div>
        <div className="pw-modal-body">
          {!desktopWriteReady && (
            <div className="pw-decision-callout">{BROWSER_FALLBACK_WRITE_NOTICE}</div>
          )}
          {error && <div className="pw-decision-callout danger">{error}</div>}
          <div className="pw-field">
            <label className="pw-field-label" htmlFor="pw-rename-input">
              新标题（将同步更新选题卡工作标题）
            </label>
            <input
              id="pw-rename-input"
              className="pw-input"
              disabled={!desktopWriteReady}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
        </div>
        <div className="pw-modal-foot">
          <button type="button" className="pw-btn" onClick={onClose} disabled={saving}>
            取消
          </button>
          <button
            type="button"
            className="pw-btn primary"
            disabled={saving || !desktopWriteReady}
            onClick={() => void submit()}
          >
            保存
          </button>
        </div>
      </div>
    </div>
  );
}

export interface ConfirmDeletePaperModalProps {
  target: PaperWorkspaceListItem | null;
  onClose: () => void;
  onConfirm: (workspaceId: string) => Promise<void>;
}

export function ConfirmDeletePaperModal({
  target,
  onClose,
  onConfirm,
}: ConfirmDeletePaperModalProps) {
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const desktopWriteReady = isDesktopClientAvailable();

  if (!target) return null;

  const submit = async () => {
    if (!desktopWriteReady) {
      setError(BROWSER_FALLBACK_WRITE_NOTICE);
      return;
    }
    setDeleting(true);
    setError(null);
    try {
      await onConfirm(target.workspace.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="pw-modal-backdrop" role="dialog" aria-modal="true" aria-label="确认删除论文">
      <div className="pw-modal">
        <div className="pw-modal-head">
          <h3>确认删除论文工作区</h3>
          <button type="button" className="pw-icon-btn" onClick={onClose} aria-label="关闭">
            ✕
          </button>
        </div>
        <div className="pw-modal-body">
          {!desktopWriteReady && (
            <div className="pw-decision-callout">{BROWSER_FALLBACK_WRITE_NOTICE}</div>
          )}
          {error && <div className="pw-decision-callout danger">{error}</div>}
          <p>
            确定要删除「<strong>{target.workspace.display_title}</strong>」的工作区索引与会话记录吗？本地工作区目录中的文件不会被删除。
          </p>
        </div>
        <div className="pw-modal-foot">
          <button type="button" className="pw-btn" onClick={onClose} disabled={deleting}>
            取消
          </button>
          <button
            type="button"
            className="pw-btn danger"
            disabled={deleting || !desktopWriteReady}
            onClick={() => void submit()}
          >
            {deleting ? '正在删除...' : '确认删除'}
          </button>
        </div>
      </div>
    </div>
  );
}
