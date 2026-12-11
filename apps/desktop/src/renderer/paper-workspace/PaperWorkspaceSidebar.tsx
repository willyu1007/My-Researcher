import { useEffect, useRef, useState } from 'react';
import type { PaperWorkspaceListItem } from '@paper-engineering-assistant/shared/research-lifecycle/paper-workspace-contracts';
import type { ThemeMode } from '../theme';

export type SidebarActiveSurface = 'chat' | 'literature' | 'settings' | 'experiment_foundation';

export interface PaperWorkspaceSidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  items: PaperWorkspaceListItem[];
  selectedWorkspaceId: string | null;
  selectedThreadId: string | null;
  activeSurface: SidebarActiveSurface;
  platform?: NodeJS.Platform;
  searchFocusSignal?: number;
  readOnlyBrowserMode?: boolean;
  themeMode: ThemeMode;
  onChangeThemeMode: (mode: ThemeMode) => void;
  onSelectWorkspaceThread: (workspaceId: string, threadId: string | null) => void;
  onCreateThread: (workspaceId: string) => void;
  onOpenNewPaperModal: () => void;
  onOpenAdoptPaperModal: () => void;
  onOpenLiteratureView: () => void;
  onOpenQuickAddLiterature: () => void;
  onOpenSettings: () => void;
  onOpenExperimentFoundation: () => void;
  onOpenPaperWriting?: () => void;
  // D12 status actions
  onRequestRename: (item: PaperWorkspaceListItem) => void;
  onParkWorkspace: (item: PaperWorkspaceListItem) => void;
  onReactivateWorkspace: (item: PaperWorkspaceListItem) => void;
  onArchiveHideWorkspace: (item: PaperWorkspaceListItem) => void;
  onRequestDeleteWorkspace: (item: PaperWorkspaceListItem) => void;
  onRequestBranchDirection: (item: PaperWorkspaceListItem) => void;
}

export function PaperWorkspaceSidebar({
  collapsed,
  onToggleCollapse,
  items,
  selectedWorkspaceId,
  selectedThreadId,
  activeSurface,
  platform = 'darwin',
  searchFocusSignal = 0,
  readOnlyBrowserMode = false,
  themeMode,
  onChangeThemeMode,
  onSelectWorkspaceThread,
  onCreateThread,
  onOpenNewPaperModal,
  onOpenAdoptPaperModal,
  onOpenLiteratureView,
  onOpenQuickAddLiterature,
  onOpenSettings,
  onOpenExperimentFoundation,
  onOpenPaperWriting,
  onRequestRename,
  onParkWorkspace,
  onReactivateWorkspace,
  onArchiveHideWorkspace,
  onRequestDeleteWorkspace,
  onRequestBranchDirection,
}: PaperWorkspaceSidebarProps) {
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [openMenuWorkspaceId, setOpenMenuWorkspaceId] = useState<string | null>(null);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const isMac = platform === 'darwin';
  const newPaperShortcutLabel = isMac ? '⌘ N' : 'Ctrl+N';
  const searchShortcutLabel = isMac ? '⌘ K' : 'Ctrl+K';

  useEffect(() => {
    if (searchFocusSignal > 0) {
      setSearchOpen(true);
      queueMicrotask(() => {
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      });
    }
  }, [searchFocusSignal]);

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filtered = normalizedQuery
    ? items.filter(
        (item) =>
          item.workspace.display_title.toLowerCase().includes(normalizedQuery)
          || item.threads.some((t) => t.title.toLowerCase().includes(normalizedQuery)),
      )
    : items;

  const activePapers = filtered.filter((item) => item.workspace.shelf_status === 'active');
  const shelvedPapers = filtered.filter((item) => item.workspace.shelf_status !== 'active');

  const renderPaperGroup = (item: PaperWorkspaceListItem) => {
    const ws = item.workspace;
    const isSelected = ws.id === selectedWorkspaceId && activeSurface === 'chat';
    const isMenuOpen = openMenuWorkspaceId === ws.id;
    const isRejected = ws.shelf_status === 'rejected';
    const isParked = ws.shelf_status === 'parked';
    const canDelete = item.delete_eligibility.can_delete;

    return (
      <div className="pw-paper-group" key={ws.id}>
        <div
          className={`pw-paper-row${isSelected ? ' selected' : ''}${isMenuOpen ? ' menu-open' : ''}`}
        >
          <button
            type="button"
            className="pw-paper-main"
            onClick={() => {
              const visibleLastActiveThread =
                ws.last_active_thread_id
                && item.threads.some((t) => t.id === ws.last_active_thread_id)
                  ? ws.last_active_thread_id
                  : null;
              const targetThread =
                visibleLastActiveThread
                ?? item.threads[0]?.id
                ?? null;
              onSelectWorkspaceThread(ws.id, targetThread);
            }}
          >
            <span className="pw-paper-title">{ws.display_title}</span>
            {(isParked || isRejected || item.has_ambiguous_command || item.has_pending_human_gate) && (
              <span className="pw-paper-sub">
                {isParked && <span className="pw-status-chip">已搁置</span>}
                {isRejected && <span className="pw-status-chip rejected">研究已拒绝</span>}
                {!isRejected && item.has_ambiguous_command && (
                  <span className="pw-status-chip rejected">需核对</span>
                )}
                {!isRejected && !item.has_ambiguous_command && item.has_pending_human_gate && (
                  <span className="pw-status-chip warm">待判断</span>
                )}
              </span>
            )}
          </button>

          <button
            type="button"
            className="pw-paper-more-btn"
            aria-label={`管理论文 ${ws.display_title}`}
            aria-expanded={isMenuOpen}
            onClick={(event) => {
              event.stopPropagation();
              setOpenMenuWorkspaceId((prev) => (prev === ws.id ? null : ws.id));
            }}
          >
            ···
          </button>

          {isMenuOpen && (
            <>
              <div
                className="pw-menu-backdrop"
                onClick={() => setOpenMenuWorkspaceId(null)}
              />
              <div className="pw-paper-menu" role="menu">
                {readOnlyBrowserMode && (
                  <div className="pw-menu-hint">
                    浏览器预览模式为只读，论文状态修改请在桌面客户端执行。
                  </div>
                )}
                {!isRejected && (
                  <button
                    type="button"
                    role="menuitem"
                    className="pw-menu-item"
                    disabled={readOnlyBrowserMode}
                    onClick={() => {
                      setOpenMenuWorkspaceId(null);
                      onRequestRename(item);
                    }}
                  >
                    <span>重命名</span>
                  </button>
                )}

                {!isRejected && !isParked && (
                  <button
                    type="button"
                    role="menuitem"
                    className="pw-menu-item"
                    disabled={readOnlyBrowserMode}
                    onClick={() => {
                      setOpenMenuWorkspaceId(null);
                      onParkWorkspace(item);
                    }}
                  >
                    <span>搁置论文</span>
                  </button>
                )}

                {isParked && (
                  <button
                    type="button"
                    role="menuitem"
                    className="pw-menu-item"
                    disabled={readOnlyBrowserMode}
                    onClick={() => {
                      setOpenMenuWorkspaceId(null);
                      onReactivateWorkspace(item);
                    }}
                  >
                    <span>重新启用</span>
                  </button>
                )}

                {isRejected && (
                  <button
                    type="button"
                    role="menuitem"
                    className="pw-menu-item"
                    disabled={readOnlyBrowserMode}
                    onClick={() => {
                      setOpenMenuWorkspaceId(null);
                      onRequestBranchDirection(item);
                    }}
                  >
                    <span>基于此另起新方向</span>
                  </button>
                )}

                <div className="pw-menu-divider" />

                {canDelete ? (
                  <button
                    type="button"
                    role="menuitem"
                    className="pw-menu-item danger"
                    disabled={readOnlyBrowserMode}
                    onClick={() => {
                      setOpenMenuWorkspaceId(null);
                      onRequestDeleteWorkspace(item);
                    }}
                  >
                    <span>删除论文</span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      className="pw-menu-item"
                      disabled={readOnlyBrowserMode}
                      onClick={() => {
                        setOpenMenuWorkspaceId(null);
                        onArchiveHideWorkspace(item);
                      }}
                    >
                      <span>归档隐藏</span>
                    </button>
                    <div className="pw-menu-hint">
                      {item.delete_eligibility.blocked_reason_codes.includes('HAS_UNSETTLED_COMMANDS')
                        ? '存在尚未结算或结果未明的高影响命令，不可物理删除，可先核对和解或归档隐藏。'
                        : '已有受保护研究/费用或拒绝记录，不可物理删除，归档后仍保留完整溯源。'}
                    </div>
                  </>
                )}
              </div>
            </>
          )}
        </div>

        {isSelected && (
          <div className="pw-thread-list">
            {item.threads.map((thread) => (
              <button
                key={thread.id}
                type="button"
                className={`pw-thread-btn${thread.id === selectedThreadId ? ' active' : ''}`}
                onClick={() => onSelectWorkspaceThread(ws.id, thread.id)}
              >
                <span>{thread.title}</span>
                {thread.thread_status === 'interrupted_recoverable' && (
                  <span className="pw-status-chip warm">续跑</span>
                )}
              </button>
            ))}
            <button
              type="button"
              className="pw-thread-btn pw-thread-add"
              disabled={readOnlyBrowserMode}
              title={readOnlyBrowserMode ? '仅桌面客户端支持新建会话' : '新建会话'}
              onClick={() => onCreateThread(ws.id)}
            >
              <span>+ 新建会话</span>
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <aside className={`pw-sidebar${collapsed ? ' collapsed' : ''}`} aria-label="论文工作台侧栏">
      <div className="pw-sidebar-drag">
        <button
          type="button"
          className="pw-icon-btn"
          title="收起侧栏"
          aria-label="收起侧栏"
          onClick={onToggleCollapse}
        >
          ◧
        </button>
      </div>

      <div className="pw-sidebar-actions">
        <button
          type="button"
          className="pw-nav-action"
          disabled={readOnlyBrowserMode}
          title={
            readOnlyBrowserMode
              ? '仅桌面客户端支持新建论文'
              : `新建论文（${newPaperShortcutLabel}）`
          }
          onClick={onOpenNewPaperModal}
        >
          <span className="pw-nav-action-left">
            <span>＋</span>
            <span>新建论文</span>
          </span>
          <kbd className="pw-shortcut-kbd">{newPaperShortcutLabel}</kbd>
        </button>

        <button
          type="button"
          className={`pw-nav-action${searchOpen ? ' active' : ''}`}
          title={`搜索论文或会话（${searchShortcutLabel}）`}
          onClick={() => {
            setSearchOpen((prev) => {
              const next = !prev;
              if (next) {
                queueMicrotask(() => searchInputRef.current?.focus());
              }
              return next;
            });
          }}
        >
          <span className="pw-nav-action-left">
            <span>⌕</span>
            <span>搜索</span>
          </span>
          <kbd className="pw-shortcut-kbd">{searchShortcutLabel}</kbd>
        </button>

        <div className={`pw-nav-action${activeSurface === 'literature' ? ' active' : ''}`}>
          <button
            type="button"
            className="pw-paper-main"
            onClick={onOpenLiteratureView}
          >
            <span className="pw-nav-action-left">
              <span>▤</span>
              <span>文献库</span>
            </span>
          </button>
          <button
            type="button"
            className="pw-nav-quick-add"
            disabled={readOnlyBrowserMode}
            title={readOnlyBrowserMode ? '仅桌面客户端支持快速添加文献' : '快速添加文献'}
            aria-label="快速添加文献"
            onClick={(event) => {
              event.stopPropagation();
              onOpenQuickAddLiterature();
            }}
          >
            +
          </button>
        </div>
      </div>

      {searchOpen && (
        <div className="pw-search-inline">
          <input
            ref={searchInputRef}
            type="search"
            className="pw-search-input"
            placeholder="筛选论文或会话..."
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            autoFocus
          />
        </div>
      )}

      <div className="pw-sidebar-list pw-scroll">
        <div className="pw-section-label">
          <span>进行中论文</span>
          <span className="pw-num">{activePapers.length}</span>
        </div>

        {activePapers.length === 0 ? (
          <div className="pw-menu-hint">暂无论文，点击上方「新建论文」或从底部纳管存量记录。</div>
        ) : (
          activePapers.map(renderPaperGroup)
        )}

        {shelvedPapers.length > 0 && (
          <details className="pw-archived-group" open>
            <summary>
              <span>搁置与已拒绝</span>
              <span className="pw-num">{shelvedPapers.length}</span>
            </summary>
            <div>{shelvedPapers.map(renderPaperGroup)}</div>
          </details>
        )}
      </div>

      <div className="pw-sidebar-footer">
        {userMenuOpen && (
          <>
            <div className="pw-menu-backdrop" onClick={() => setUserMenuOpen(false)} />
            <div className="pw-user-popover" role="menu">
              <div className="pw-section-label">外观</div>
              <div className="pw-action-row" role="group" aria-label="主题切换">
                {(['system', 'light', 'dark'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    className={`pw-btn${themeMode === mode ? ' primary' : ''}`}
                    onClick={() => onChangeThemeMode(mode)}
                  >
                    {mode === 'system' ? '系统' : mode === 'light' ? '浅色' : '深色'}
                  </button>
                ))}
              </div>
              <div className="pw-menu-divider" />
              <button
                type="button"
                role="menuitem"
                className="pw-menu-item"
                disabled={readOnlyBrowserMode}
                title={readOnlyBrowserMode ? '设置仅在 Electron 桌面客户端中可用' : undefined}
                onClick={() => {
                  setUserMenuOpen(false);
                  onOpenSettings();
                }}
              >
                <span>设置</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="pw-menu-item"
                disabled={readOnlyBrowserMode}
                onClick={() => {
                  setUserMenuOpen(false);
                  onOpenAdoptPaperModal();
                }}
              >
                <span>纳管存量论文 / 选题</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="pw-menu-item"
                disabled={readOnlyBrowserMode}
                title={readOnlyBrowserMode ? '实验底座仅在 Electron 桌面客户端中可用' : undefined}
                onClick={() => {
                  setUserMenuOpen(false);
                  onOpenExperimentFoundation();
                }}
              >
                <span>实验底座</span>
              </button>
              {onOpenPaperWriting && (
                <button
                  type="button"
                  role="menuitem"
                  className="pw-menu-item"
                  onClick={() => {
                    setUserMenuOpen(false);
                    onOpenPaperWriting();
                  }}
                >
                  <span>论文写作与评审</span>
                </button>
              )}
            </div>
          </>
        )}

        <button
          type="button"
          className="pw-user-trigger"
          aria-expanded={userMenuOpen}
          onClick={() => setUserMenuOpen((prev) => !prev)}
        >
          <span className="pw-user-meta">
            <span className="pw-avatar">研</span>
            <span>研究工作台设置</span>
          </span>
          <span>⋯</span>
        </button>
      </div>
    </aside>
  );
}
