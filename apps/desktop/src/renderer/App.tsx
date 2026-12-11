import { useEffect, useState } from 'react';
import {
  applyTheme,
  readSystemPrefersDark,
  resolveTheme,
  SYSTEM_DARK_MEDIA_QUERY,
  THEME_MODE_STORAGE_KEY,
  type ThemeMode,
} from './theme';
import { detectMacDesktopFromNavigator } from './literature/shared/normalizers';
import { AdvancedLiteratureToolView } from './literature/AdvancedLiteratureToolView';
import { ExperimentFoundationToolView } from './modules/experiment-foundation/ExperimentFoundationToolView';
import type { PaperWritingLaunchContext } from './paper-writing/PaperWritingEntryCard';
import { PaperWritingToolView } from './paper-writing/PaperWritingToolView';
import {
  PaperWorkspaceShell,
  type PaperWorkspaceDraftStore,
} from './paper-workspace/PaperWorkspaceShell';

type AppProps = {
  initialThemeMode: ThemeMode;
};

export type PaperWorkspaceRetainedTool =
  | 'experiment_foundation'
  | 'literature_advanced'
  | 'paper_writing';

function isDesktopShellRuntime(): boolean {
  return typeof window !== 'undefined' && Boolean(window.desktopApi);
}

/**
 * Single desktop application root shell.
 * PaperWorkspaceShell is the sole primary workspace; retained administrative/bulk tools
 * (Experiment Foundation and Advanced Literature Management) open directly as transient
 * full-surface tool views while preserving lifted per-thread composer drafts.
 */
export function App({ initialThemeMode }: AppProps) {
  const desktopShellAvailable = isDesktopShellRuntime();
  const [activeTool, setActiveTool] = useState<PaperWorkspaceRetainedTool | null>(null);
  const [paperWritingLaunchContext, setPaperWritingLaunchContext] =
    useState<PaperWritingLaunchContext | null>(null);
  const [paperWorkspaceDraftStore, setPaperWorkspaceDraftStore] =
    useState<PaperWorkspaceDraftStore>({
      composerDrafts: {},
      deliveryUnknownDrafts: {},
    });
  const [desktopPlatform, setDesktopPlatform] = useState<NodeJS.Platform>(() =>
    detectMacDesktopFromNavigator() ? 'darwin' : 'win32',
  );
  const [themeMode, setThemeMode] = useState<ThemeMode>(initialThemeMode);
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() => readSystemPrefersDark());

  useEffect(() => {
    let unmounted = false;
    const getAppMeta = window.desktopApi?.getAppMeta;
    if (!getAppMeta) return;
    void getAppMeta()
      .then((meta) => {
        if (!unmounted) {
          setDesktopPlatform(meta.platform);
        }
      })
      .catch(() => {
        // Keep navigator-based fallback if desktop bridge meta is unavailable.
      });
    return () => {
      unmounted = true;
    };
  }, []);

  useEffect(() => {
    if (
      themeMode !== 'system'
      || typeof window === 'undefined'
      || typeof window.matchMedia !== 'function'
    ) {
      return;
    }
    const mediaQuery = window.matchMedia(SYSTEM_DARK_MEDIA_QUERY);
    const handleChange = (event: MediaQueryListEvent) => {
      setSystemPrefersDark(event.matches);
    };
    setSystemPrefersDark(mediaQuery.matches);
    mediaQuery.addEventListener('change', handleChange);
    return () => mediaQuery.removeEventListener('change', handleChange);
  }, [themeMode]);

  useEffect(() => {
    const resolved = resolveTheme(themeMode, systemPrefersDark);
    applyTheme(resolved);
    void window.desktopApi?.setWindowTheme?.({
      mode: themeMode,
      resolvedTheme: resolved.endsWith('.dark') ? 'dark' : 'light',
    });
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(THEME_MODE_STORAGE_KEY, themeMode);
    } catch {
      // Ignore storage write failures and keep runtime state.
    }
  }, [themeMode, systemPrefersDark]);

  // Browser preview remains strictly on the audited paper workspace surface.
  if (desktopShellAvailable && activeTool === 'experiment_foundation') {
    return (
      <ExperimentFoundationToolView
        platform={desktopPlatform}
        onBack={() => setActiveTool(null)}
      />
    );
  }

  if (desktopShellAvailable && activeTool === 'literature_advanced') {
    return (
      <AdvancedLiteratureToolView
        platform={desktopPlatform}
        onBack={() => setActiveTool(null)}
      />
    );
  }

  if (activeTool === 'paper_writing') {
    return (
      <PaperWritingToolView
        platform={desktopPlatform}
        launchContext={paperWritingLaunchContext}
        readOnlyBrowserMode={!desktopShellAvailable}
        onBack={() => setActiveTool(null)}
        onReturnToExperiment={() => {
          if (desktopShellAvailable) {
            setActiveTool('experiment_foundation');
          } else {
            setActiveTool(null);
          }
        }}
      />
    );
  }

  return (
    <PaperWorkspaceShell
      platform={desktopPlatform}
      themeMode={themeMode}
      onChangeThemeMode={setThemeMode}
      draftStore={paperWorkspaceDraftStore}
      onDraftStoreChange={setPaperWorkspaceDraftStore}
      onOpenTool={(tool, context) => {
        if (tool === 'paper_writing') {
          setPaperWritingLaunchContext(context ?? null);
          setActiveTool('paper_writing');
          return;
        }
        if (!desktopShellAvailable) return;
        setActiveTool(tool);
      }}
    />
  );
}
