/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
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

function StudyShell() {
  const { state, activeTab, storageWarning } = useStudy();
  const [quickAiOpen, setQuickAiOpen] = useState(false);
  const ws = state.settings.workspace;
  const appName = ws.appName || 'Productive Registry';

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        setQuickAiOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="flex min-h-screen text-ink transition-colors duration-150">
      <a href="#main-content" className="pr-skip-link">
        Skip to main content
      </a>

      <SidebarNav />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar onOpenQuickAi={() => setQuickAiOpen(true)} />

        {storageWarning && (
          <div
            role="alert"
            className="border-b border-alert/40 bg-alert-soft px-4 py-2 text-xs text-alert sm:px-7"
          >
            <div className="mx-auto flex max-w-[1380px] items-center gap-2">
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
          className="mx-auto w-full max-w-[1380px] flex-1 px-3.5 pb-6 pt-3 sm:px-7 lg:pt-0"
        >
          {activeTab === 'overview' && <OverviewView />}
          {activeTab === 'today' && <TodayView />}
          {activeTab === 'syllabus' && <SyllabusRoadmapView />}
          {activeTab === 'tests' && <TestsErrorLogView />}
          {activeTab === 'grill' && <GrillMeView />}
          {activeTab === 'ai' && <FreefallAIView />}
          {activeTab === 'customize' && <CustomizeView />}
        </main>

        <footer className="hud-footer border-t border-line/70 px-4 pt-3 pb-[calc(5rem+env(safe-area-inset-bottom,0px))] text-xs text-ink-muted sm:px-7 lg:py-3">
          <div className="mx-auto flex max-w-[1380px] flex-wrap items-center justify-between gap-2">
            <span>
              {appName}
              {ws.profileTag ? ` · ${ws.profileTag}` : ''}
            </span>
            <span>Saved locally on this device</span>
          </div>
        </footer>
      </div>

      <QuickLogModal />
      <AiPlanImportModal />
      <FreefallQuickModal open={quickAiOpen} onClose={() => setQuickAiOpen(false)} />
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
