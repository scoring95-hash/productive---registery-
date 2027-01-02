/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { NavTab } from './types/study';
import { StudyProvider, useStudy } from './context/StudyContext';
import { SidebarNav, TopBar } from './components/TopBar';
import { ScrollFreshness } from './components/ScrollFreshness';
import { FloatingQuickActions } from './components/FloatingQuickActions';
import { Toast } from './components/Toast';
import { AppLockGate } from './components/AppLockGate';
import { getBackupStatus } from './utils/backup';
import { scheduleIdlePrefetch } from './utils/prefetch';
import {
  exportStateAsJson,
  getBlockLog,
  getExecutionBlocks,
  getTodayKey,
} from './utils/storage';

// Heavy tabs, Focus Mode, and modals load on demand so first paint stays light.
const OverviewView = lazy(() =>
  import('./components/OverviewView').then((m) => ({ default: m.OverviewView }))
);
const FocusModeOverlay = lazy(() =>
  import('./components/FocusModeOverlay').then((m) => ({
    default: m.FocusModeOverlay,
  }))
);
const TodayView = lazy(() =>
  import('./components/TodayView').then((m) => ({ default: m.TodayView }))
);
const SyllabusRoadmapView = lazy(() =>
  import('./components/SyllabusRoadmapView').then((m) => ({
    default: m.SyllabusRoadmapView,
  }))
);
const TestsErrorLogView = lazy(() =>
  import('./components/TestsErrorLogView').then((m) => ({
    default: m.TestsErrorLogView,
  }))
);
const GrillMeView = lazy(() =>
  import('./components/GrillMeView').then((m) => ({ default: m.GrillMeView }))
);
const CustomizeView = lazy(() =>
  import('./components/CustomizeView').then((m) => ({ default: m.CustomizeView }))
);
const FreefallAIView = lazy(() =>
  import('./components/FreefallAIView').then((m) => ({ default: m.FreefallAIView }))
);
const QuickLogModal = lazy(() =>
  import('./components/QuickLogModal').then((m) => ({ default: m.QuickLogModal }))
);
const AiPlanImportModal = lazy(() =>
  import('./components/AiPlanImportModal').then((m) => ({
    default: m.AiPlanImportModal,
  }))
);
const FreefallQuickModal = lazy(() =>
  import('./components/FreefallQuickModal').then((m) => ({
    default: m.FreefallQuickModal,
  }))
);
const CommandPalette = lazy(() =>
  import('./components/CommandPalette').then((m) => ({ default: m.CommandPalette }))
);

const VIEW_LABELS: Record<NavTab, string> = {
  overview: 'Overview',
  today: 'Today',
  syllabus: 'Roadmap',
  tests: 'Tests & Log',
  grill: 'Recall',
  ai: 'Personal Assistant',
  customize: 'Customize',
};

function ViewLoading({ label = 'workspace' }: { label?: string }) {
  const loadingLabel = `Loading ${label}…`;
  return (
    <div aria-busy="true" aria-label={loadingLabel} className="pr-ios-loading space-y-4">
      <p role="status" className="text-sm font-medium text-ink-muted">
        {loadingLabel}
      </p>
      <div aria-hidden="true" className="pr-panel h-28 animate-pulse bg-surface-muted/60" />
      <div aria-hidden="true" className="pr-panel h-44 animate-pulse bg-surface-muted/40" />
    </div>
  );
}

function OverlayLoading({ label }: { label: string }) {
  const loadingLabel = `Loading ${label}…`;
  return (
    <div className="pr-modal-loading" aria-busy="true" aria-label={loadingLabel}>
      <div className="pr-modal-loading-sheet pr-panel" role="status">
        <p className="text-sm font-semibold text-ink">{loadingLabel}</p>
        <div aria-hidden="true" className="mt-4 space-y-3">
          <div className="h-4 w-2/3 animate-pulse rounded-full bg-surface-muted" />
          <div className="h-24 animate-pulse rounded-2xl bg-surface-muted/70" />
          <div className="h-11 animate-pulse rounded-full bg-surface-muted/50" />
        </div>
      </div>
    </div>
  );
}
import {
  applyDiscreetModeDom,
  getAutoLockMinutes,
  getPrivacyPrefs,
  hasAppPasscode,
  lockAppVault,
  subscribeCrossTabLock,
  updatePrivacyPrefs,
} from './utils/privacyCrypto';
import { checkGeminiHeliumHealth } from './utils/geminiHelium';
import { applyDepthMode, loadDepthMode } from './data/themes';

const TAB_ORDER: NavTab[] = ['overview', 'today', 'syllabus', 'tests', 'grill', 'ai', 'customize'];

const CHUNK_RELOAD_GUARD_KEY = 'pr-chunk-reload-attempted';

/** A stale tab after a deploy fails to load the new lazy chunks. */
function isChunkLoadError(error: Error): boolean {
  return /ChunkLoadError|Loading chunk|dynamically imported module|Failed to fetch dynamically|Importing a module script failed|error loading dynamically imported/i.test(
    `${error.name} ${error.message}`
  );
}

/**
 * Simple boundary around the views and the root. A chunk-load error
 * (new deploy, stale tab) auto-reloads exactly once per session —
 * sessionStorage guard prevents a reload loop — then offers a manual
 * "Update available / Reload". Other errors show their message with a
 * Reload button instead of a blank screen.
 */
class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    if (!isChunkLoadError(error)) return;
    try {
      if (window.sessionStorage.getItem(CHUNK_RELOAD_GUARD_KEY) === '1') return;
      window.sessionStorage.setItem(CHUNK_RELOAD_GUARD_KEY, '1');
    } catch {
      // Storage restricted: do not auto-reload blindly; the manual
      // Reload button below still recovers.
      return;
    }
    window.location.reload();
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const chunkError = isChunkLoadError(error);
    return (
      <div className="mx-auto flex min-h-[50dvh] w-full max-w-xl items-center px-4 py-10">
        <div
          role="alert"
          className="pr-panel w-full px-6 py-6 text-center"
        >
          <AlertTriangle
            className="mx-auto h-6 w-6 text-boards"
            aria-hidden="true"
          />
          <h1 className="pr-heading mt-3 text-xl font-semibold text-ink">
            {chunkError ? 'Update available' : 'Something went wrong'}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-secondary">
            {chunkError
              ? 'A newer version of the app is ready and this tab could not load part of it. Reload to get the latest — your data stays on this device.'
              : error.message || 'An unexpected error stopped this view.'}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="pr-pill mt-5 inline-flex min-h-[44px] items-center bg-primary px-5 py-2 text-sm font-semibold text-primary-ink shadow-xs transition-colors hover:bg-primary-hover cursor-pointer"
          >
            Reload
          </button>
        </div>
      </div>
    );
  }
}

function StudyShell() {
  const {
    state,
    activeTab,
    setActiveTab,
    storageWarning,
    resetAllData,
    showToast,
    markBackupExported,
    quickLogOpen,
    planImportOpen,
    timer,
    startTimer,
    focusModeOpen,
    openFocusMode,
  } = useStudy();
  const [backupBannerDismissed, setBackupBannerDismissed] = useState<boolean>(() => {
    try {
      return window.sessionStorage.getItem('pr-backup-banner-dismissed') === '1';
    } catch {
      return false;
    }
  });
  const backupStatus = useMemo(
    () => getBackupStatus(state, getTodayKey()),
    [state]
  );
  const [quickAiOpen, setQuickAiOpen] = useState(false);
  const [quickAiPrompt, setQuickAiPrompt] = useState<string | null>(null);
  const [quickAiDisplayLabel, setQuickAiDisplayLabel] = useState<string | null>(null);
  const [commandOpen, setCommandOpen] = useState(false);
  const [isLocked, setIsLocked] = useState<boolean>(() => hasAppPasscode());
  const ws = state.settings.workspace;
  const appName = ws.appName || 'Productive Registry';

  // Tab switches land instantly at the top (CSS smooth-scroll must not
  // animate through the new view), update the title, and move focus to main
  // content for keyboard/screen-reader users after the first mount.
  const firstTabRenderRef = useRef(true);
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
    document.documentElement.dataset.activeTab = activeTab;
    const tabLabels: Record<NavTab, string> = {
      overview: 'Overview', today: 'Today', syllabus: 'Roadmap',
      tests: 'Tests & Log', grill: 'Recall', ai: 'Personal Assistant',
      customize: 'Customize',
    };
    if (document.documentElement.getAttribute('data-privacy-blur') !== 'true') {
      document.title = `${tabLabels[activeTab]} · ${appName}`;
    }
    if (firstTabRenderRef.current) {
      firstTabRenderRef.current = false;
    } else {
      document.getElementById('main-content')?.focus({ preventScroll: true });
    }
  }, [activeTab, appName]);

  // Warm the most-opened overlay chunks at idle time (never YouTube/
  // Notebook/Assistant tabs) so first open feels instant; skipped on
  // Data Saver / slow connections inside scheduleIdlePrefetch.
  useEffect(
    () =>
      scheduleIdlePrefetch(() => {
        void import('./components/QuickLogModal');
        void import('./components/CommandPalette');
        void import('./components/FocusModeOverlay');
      }),
    [],
  );

  // Android hardware back returns to Overview before minimizing the app.
  useEffect(() => {
    const onNativeBack = () => setActiveTab('overview');
    window.addEventListener('pr-native-back-overview', onNativeBack);
    return () => window.removeEventListener('pr-native-back-overview', onNativeBack);
  }, [setActiveTab]);

  // Apply persisted Discreet Mode + 3D Depth mode and probe live Personal Assistant health
  useEffect(() => {
    const syncPrefs = () => {
      applyDiscreetModeDom(getPrivacyPrefs().discreetMode);
      void checkGeminiHeliumHealth(true);
    };
    const syncDepth = () => {
      applyDepthMode(loadDepthMode());
    };
    syncPrefs();
    syncDepth();
    window.addEventListener('pr-privacy-prefs-updated', syncPrefs);
    window.addEventListener('pr-depth-updated', syncDepth);
    window.addEventListener('storage', syncPrefs);
    window.addEventListener('storage', syncDepth);
    return () => {
      window.removeEventListener('pr-privacy-prefs-updated', syncPrefs);
      window.removeEventListener('pr-depth-updated', syncDepth);
      window.removeEventListener('storage', syncPrefs);
      window.removeEventListener('storage', syncDepth);
    };
  }, []);

  // Listen for manual lock events, cross-tab lock signals, and lock policy changes
  useEffect(() => {
    const enterLockedState = (broadcast: boolean) => {
      if (!hasAppPasscode()) return;
      lockAppVault({ broadcast });
      setQuickAiOpen(false);
      setQuickAiPrompt(null);
      setQuickAiDisplayLabel(null);
      setCommandOpen(false);
      setIsLocked(true);
    };
    const onLockNow = () => enterLockedState(true);
    const onPolicyChanged = () => {
      if (!hasAppPasscode()) setIsLocked(false);
    };
    const onOpenCmd = () => {
      if (!hasAppPasscode() || !isLocked) setCommandOpen(true);
    };
    const onOpenQuickAi = (ev: Event) => {
      if (hasAppPasscode() && isLocked) return;
      const detail = (
        ev as CustomEvent<
          string | { prompt?: string; displayLabel?: string } | undefined
        >
      ).detail;
      if (typeof detail === 'string' && detail.trim()) {
        setQuickAiPrompt(detail.trim());
        setQuickAiDisplayLabel(null);
      } else if (detail && typeof detail === 'object' && detail.prompt?.trim()) {
        setQuickAiPrompt(detail.prompt.trim());
        setQuickAiDisplayLabel(detail.displayLabel?.trim() || null);
      } else {
        setQuickAiPrompt(null);
        setQuickAiDisplayLabel(null);
      }
      setQuickAiOpen(true);
    };
    const unsubCrossTab = subscribeCrossTabLock(() => {
      enterLockedState(false);
    });
    window.addEventListener('pr-lock-now', onLockNow);
    window.addEventListener('pr-privacy-lock-updated', onPolicyChanged);
    window.addEventListener('pr-open-command-palette', onOpenCmd);
    window.addEventListener('pr-open-quick-ai', onOpenQuickAi);
    return () => {
      unsubCrossTab();
      window.removeEventListener('pr-lock-now', onLockNow);
      window.removeEventListener('pr-privacy-lock-updated', onPolicyChanged);
      window.removeEventListener('pr-open-command-palette', onOpenCmd);
      window.removeEventListener('pr-open-quick-ai', onOpenQuickAi);
    };
  }, [isLocked]);

  // Lock immediately when switching tabs / hiding window if lockOnHide is enabled
  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden && hasAppPasscode() && getPrivacyPrefs().lockOnHide) {
        lockAppVault({ broadcast: true });
        setQuickAiOpen(false);
        setCommandOpen(false);
        setIsLocked(true);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  // Optional idle auto-lock when a local passcode is enabled
  useEffect(() => {
    if (isLocked || !hasAppPasscode()) return;
    const minutes = getAutoLockMinutes();
    if (minutes <= 0) return;

    const triggerIdleLock = () => {
      if (!hasAppPasscode()) return;
      lockAppVault({ broadcast: true });
      setQuickAiOpen(false);
      setCommandOpen(false);
      setIsLocked(true);
    };

    let timerId = window.setTimeout(triggerIdleLock, minutes * 60_000);

    const resetTimer = () => {
      window.clearTimeout(timerId);
      timerId = window.setTimeout(triggerIdleLock, minutes * 60_000);
    };

    const events: Array<keyof WindowEventMap> = ['pointerdown', 'keydown', 'scroll'];
    events.forEach((ev) => window.addEventListener(ev, resetTimer, { passive: true }));
    return () => {
      window.clearTimeout(timerId);
      events.forEach((ev) => window.removeEventListener(ev, resetTimer));
    };
  }, [isLocked]);

  // Quick keyboard shortcuts: Cmd/Ctrl+K for Command & AI Palette, Cmd/Ctrl+J for Quick AI, Alt+P for Discreet Mode, Alt+1..7 to switch tabs
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isLocked) return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        setQuickAiOpen((prev) => !prev);
        return;
      }

      if (e.altKey && !e.metaKey && !e.ctrlKey && !e.shiftKey) {
        const target = e.target as HTMLElement | null;
        const tag = target?.tagName?.toLowerCase();
        if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
          return;
        }
        if (e.key.toLowerCase() === 'f') {
          e.preventDefault();
          if (timer) {
            openFocusMode();
          } else {
            const todayKey = getTodayKey();
            const log = state.dailyLogs[todayKey];
            const nextBlock = getExecutionBlocks(state.settings)
              .filter((block) => !block.isRecovery)
              .find((block) => !(log && getBlockLog(log, block.id).completed));
            if (nextBlock) {
              startTimer(nextBlock.id);
              openFocusMode('two-minute');
            } else {
              setActiveTab('today');
            }
          }
          return;
        }
        if (e.key.toLowerCase() === 'p') {
          e.preventDefault();
          const current = getPrivacyPrefs().discreetMode;
          updatePrivacyPrefs({ discreetMode: !current });
          showToast(
            !current ? 'Discreet mode on (tap or focus an area to peek).' : 'Discreet mode off.',
            'info'
          );
          return;
        }
        const digit = Number(e.key);
        if (digit >= 1 && digit <= TAB_ORDER.length) {
          e.preventDefault();
          setActiveTab(TAB_ORDER[digit - 1]);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isLocked, openFocusMode, setActiveTab, showToast, startTimer, state, timer]);

  if (isLocked) {
    return (
      <AppLockGate
        appName={appName}
        onUnlock={() => setIsLocked(false)}
        onWipeReset={resetAllData}
      />
    );
  }

  return (
    <div className="flex min-h-dvh text-ink transition-colors duration-150">
      <ScrollFreshness />
      <a href="#main-content" className="pr-skip-link">
        Skip to main content
      </a>

      <SidebarNav />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          onOpenQuickAi={() => {
            setQuickAiPrompt(null);
            setQuickAiDisplayLabel(null);
            setQuickAiOpen(true);
          }}
        />

        {storageWarning && (
          <div
            role="alert"
            className="border-b border-alert/40 bg-alert-soft px-4 py-2.5 text-xs text-alert sm:px-8 lg:px-10"
          >
            <div className="mx-auto flex max-w-[1340px] items-center gap-2">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                Unable to save locally ({storageWarning}). Export a backup copy in{' '}
                {ws.navLabels.customize} so you don’t lose your work.
              </span>
            </div>
          </div>
        )}

        {backupStatus.due && !backupBannerDismissed && !storageWarning && (
          <div className="border-b border-line bg-surface px-4 py-2.5 text-xs text-ink-secondary sm:px-8 lg:px-10">
            <div className="mx-auto flex max-w-[1340px] flex-wrap items-center gap-x-3 gap-y-1.5">
              <span className="min-w-0 flex-1">{backupStatus.message}</span>
              <button
                type="button"
                onClick={() => {
                  exportStateAsJson(state);
                  markBackupExported();
                  showToast('Backup downloaded.', 'success');
                }}
                className="inline-flex min-h-[44px] items-center font-semibold text-primary underline-offset-4 hover:underline cursor-pointer"
              >
                Export backup
              </button>
              <button
                type="button"
                aria-label="Dismiss backup reminder"
                onClick={() => {
                  setBackupBannerDismissed(true);
                  try {
                    window.sessionStorage.setItem('pr-backup-banner-dismissed', '1');
                  } catch {
                    // Ignore storage restrictions
                  }
                }}
                className="inline-flex min-h-[44px] items-center px-2 font-medium text-ink-muted hover:text-ink cursor-pointer"
              >
                Later
              </button>
            </div>
          </div>
        )}

        <main
          id="main-content"
          tabIndex={-1}
          className="pr-ios-main mx-auto w-full max-w-[1360px] flex-1 px-4 pb-28 pt-4 sm:px-8 sm:pt-7 lg:px-11 lg:pb-20"
        >
          {/* Keyed by tab so a crashed view does not block the others. */}
          <AppErrorBoundary key={activeTab}>
            <Suspense fallback={<ViewLoading label={VIEW_LABELS[activeTab] ?? 'workspace'} />}>
              {activeTab === 'overview' && <OverviewView />}
              {activeTab === 'today' && <TodayView />}
              {activeTab === 'syllabus' && <SyllabusRoadmapView />}
              {activeTab === 'tests' && <TestsErrorLogView />}
              {activeTab === 'grill' && <GrillMeView />}
              {activeTab === 'ai' && <FreefallAIView />}
              {activeTab === 'customize' && <CustomizeView />}
            </Suspense>
          </AppErrorBoundary>
        </main>

        <footer className="hidden lg:block px-11 pb-8 pt-2">
          <div className="mx-auto flex max-w-[1360px] items-center justify-between gap-4 border-t border-line/55 pt-4 text-[11px] tracking-[0.01em] text-ink-muted">
            <span>{appName} · Private &amp; local-first</span>
            <span className="tabular-nums">⌘K search · ⌘J quick AI · Alt+F focus · Alt+L log · Alt+1–7 views · Alt+P discreet</span>
          </div>
        </footer>
      </div>

      <Suspense fallback={<OverlayLoading label="Quick Log" />}>
        {quickLogOpen && <QuickLogModal />}
      </Suspense>
      <Suspense fallback={<OverlayLoading label="Plan Import" />}>
        {planImportOpen && <AiPlanImportModal />}
      </Suspense>
      <Suspense fallback={<OverlayLoading label="Quick Assistant" />}>
        {quickAiOpen && (
          <FreefallQuickModal
            open={quickAiOpen}
            onClose={() => {
              setQuickAiOpen(false);
              setQuickAiPrompt(null);
              setQuickAiDisplayLabel(null);
            }}
            initialPrompt={quickAiPrompt}
            initialDisplayLabel={quickAiDisplayLabel}
            onInitialPromptConsumed={() => {
              setQuickAiPrompt(null);
              setQuickAiDisplayLabel(null);
            }}
          />
        )}
      </Suspense>
      <Suspense fallback={<OverlayLoading label="Search" />}>
        {commandOpen && (
          <CommandPalette
            open={commandOpen}
            onClose={() => setCommandOpen(false)}
            onOpenQuickAi={(prompt, displayLabel) => {
              setQuickAiPrompt(prompt || null);
              setQuickAiDisplayLabel(displayLabel || null);
              setQuickAiOpen(true);
            }}
          />
        )}
      </Suspense>
      {!quickAiOpen && !commandOpen && <FloatingQuickActions />}
      <Suspense fallback={<OverlayLoading label="Focus Mode" />}>
        {focusModeOpen && <FocusModeOverlay />}
      </Suspense>
      <Toast />
    </div>
  );
}

export default function App() {
  return (
    <AppErrorBoundary>
      <StudyProvider>
        <StudyShell />
      </StudyProvider>
    </AppErrorBoundary>
  );
}
