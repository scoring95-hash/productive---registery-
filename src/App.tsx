/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { StudyProvider, useStudy } from './context/StudyContext';
import { TopBar } from './components/TopBar';
import { TodayView } from './components/TodayView';
import { SyllabusRoadmapView } from './components/SyllabusRoadmapView';
import { TestsErrorLogView } from './components/TestsErrorLogView';
import { GrillMeView } from './components/GrillMeView';
import { CustomizeView } from './components/CustomizeView';
import { QuickLogModal } from './components/QuickLogModal';
import { Toast } from './components/Toast';

function StudyShell() {
  const { state, activeTab } = useStudy();
  const appName = state.settings.workspace.appName || 'My own Registery';

  return (
    <div className="flex min-h-screen flex-col text-ink transition-colors duration-200">
      <TopBar />

      <main className="mx-auto w-full max-w-[1560px] flex-1 px-4 py-4 sm:px-7">
        {activeTab === 'today' && <TodayView />}
        {activeTab === 'syllabus' && <SyllabusRoadmapView />}
        {activeTab === 'tests' && <TestsErrorLogView />}
        {activeTab === 'grill' && <GrillMeView />}
        {activeTab === 'customize' && <CustomizeView />}
      </main>

      <footer className="hud-footer border-t border-line px-4 py-2 font-mono text-[10px] uppercase tracking-[0.08em] text-ink-secondary sm:px-7">
        <div className="mx-auto flex max-w-[1560px] flex-wrap items-center justify-between gap-2">
          <span>◈ {appName} :: P.E.O.S. PROTOCOL ACTIVE</span>
          <span>Stored locally in browser · Ctrl/Cmd + K for Quick Log</span>
        </div>
      </footer>

      <QuickLogModal />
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
