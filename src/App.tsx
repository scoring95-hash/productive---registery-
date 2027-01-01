/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { NavTab } from './types/study';
import { StudyProvider, useStudy } from './context/StudyContext';
import { SidebarNav, TopBar } from './components/TopBar';
import { OverviewView } from './components/OverviewView';
import { TodayView } from './components/TodayView';
import { SyllabusRoadmapView } from './components/SyllabusRoadmapView';
import { TestsErrorLogView } from './components/TestsErrorLogView';
import { GrillMeView } from './components/GrillMeView';
import { CustomizeView } from './components/CustomizeView';
import { QuickLogModal } from './components/QuickLogModal';
import { AiPlanImportModal } from './components/AiPlanImportModal';
import { FreefallQuickModal } from './components/FreefallQuickModal';
import { FreefallAIView } from './components/FreefallAIView';
import { Toast } from './components/Toast';
import { AppLockGate } from './components/AppLockGate';
import { CommandPalette } from './components/CommandPalette';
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

function StudyShell() {
  const { state, activeTab, setActiveTab, storageWarning, resetAllData, showToast } = useStudy();
  const [quickAiOpen, setQuickAiOpen] = useState(false);
  const [quickAiPrompt, setQuickAiPrompt] = useState<string | null>(null);
  const [commandOpen, setCommandOpen] = useState(false);
  const [isLocked, setIsLocked] = useState<boolean>(() => hasAppPasscode());
  const ws = state.settings.workspace;
  const appName = ws.appName || 'Productive Registry';

  // Ensure every tab switch lands cleanly at the top
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, [activeTab]);

  // Apply persisted Discreet Mode + 3D Depth mode and probe live Gemini Helium health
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
      const detail = (ev as CustomEvent<string | undefined>).detail;
      if (typeof detail === 'string' && detail.trim()) {
        setQuickAiPrompt(detail.trim());
      } else {
        setQuickAiPrompt(null);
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
        if (e.key.toLowerCase() === 'p') {
          e.preventDefault();
          const current = getPrivacyPrefs().discreetMode;
          updatePrivacyPrefs({ discreetMode: !current });
          showToast(
            !current ? 'Discreet mode on (hover to peek).' : 'Discreet mode off.',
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
  }, [isLocked, setActiveTab, showToast]);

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
    <div className="flex min-h-screen text-ink transition-colors duration-150">
      <a href="#main-content" className="pr-skip-link">
        Skip to main content
      </a>

      <SidebarNav />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          onOpenQuickAi={() => {
            setQuickAiPrompt(null);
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

        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto w-full max-w-[1360px] flex-1 px-4 pb-28 pt-5 sm:px-8 sm:pt-8 lg:px-11 lg:pb-20"
        >
          {activeTab === 'overview' && <OverviewView />}
          {activeTab === 'today' && <TodayView />}
          {activeTab === 'syllabus' && <SyllabusRoadmapView />}
          {activeTab === 'tests' && <TestsErrorLogView />}
          {activeTab === 'grill' && <GrillMeView />}
          {activeTab === 'ai' && <FreefallAIView />}
          {activeTab === 'customize' && <CustomizeView />}
        </main>

        <footer className="hidden lg:block px-11 pb-8 pt-2">
          <div className="mx-auto flex max-w-[1360px] items-center justify-between gap-4 border-t border-line/55 pt-4 text-[11px] tracking-[0.01em] text-ink-muted">
            <span>{appName} · Private &amp; local-first</span>
            <span className="tabular-nums">⌘K search · ⌘J quick AI · Alt+L log · Alt+1–7 views · Alt+P discreet</span>
          </div>
        </footer>
      </div>

      <QuickLogModal />
      <AiPlanImportModal />
      <FreefallQuickModal
        open={quickAiOpen}
        onClose={() => {
          setQuickAiOpen(false);
          setQuickAiPrompt(null);
        }}
        initialPrompt={quickAiPrompt}
        onInitialPromptConsumed={() => setQuickAiPrompt(null)}
      />
      <CommandPalette
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
        onOpenQuickAi={(prompt) => {
          setQuickAiPrompt(prompt || null);
          setQuickAiOpen(true);
        }}
      />
      <Toast />
    </div>
  );
}

export default function App() {
  return (
    <StudyProvider>
      <StudyShell />
    </StudyProvider>
  );
}
