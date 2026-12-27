/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { StudyProvider, useStudy } from './context/StudyContext';
import { TopBar } from './components/TopBar';
import { TodayView } from './components/TodayView';
import { SyllabusRoadmapView } from './components/SyllabusRoadmapView';
import { TestsErrorLogView } from './components/TestsErrorLogView';
import { GrillMeView } from './components/GrillMeView';
import { CustomizeView } from './components/CustomizeView';
import { QuickLogModal } from './components/QuickLogModal';
import { JarvisModal } from './components/JarvisModal';
import { Toast } from './components/Toast';

function StudyShell() {
  const { state, activeTab, storageWarning, jarvisConfig } = useStudy();
  const ws = state.settings.workspace;
  const appName = ws.appName || 'Productive Registry';

  return (
    <div className="flex min-h-screen flex-col text-ink transition-colors duration-200">
      <TopBar />

      {storageWarning && (
        <div
          role="alert"
          className="border-b border-alert/40 bg-alert-soft px-4 py-2 text-xs text-alert sm:px-7"
        >
          <div className="mx-auto flex max-w-[1560px] items-center gap-2">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              Unable to save locally ({storageWarning}). Export a JSON backup in{' '}
              {ws.navLabels.customize} so you don’t lose changes.
            </span>
          </div>
        </div>
      )}

      <main className="mx-auto w-full max-w-[1560px] flex-1 px-4 py-4 sm:px-7 sm:py-5">
        {activeTab === 'today' && <TodayView />}
        {activeTab === 'syllabus' && <SyllabusRoadmapView />}
        {activeTab === 'tests' && <TestsErrorLogView />}
        {activeTab === 'grill' && <GrillMeView />}
        {activeTab === 'customize' && <CustomizeView />}
      </main>

      <footer className="hud-footer border-t border-line px-4 py-2.5 font-mono text-[10px] uppercase tracking-[0.08em] text-ink-secondary sm:px-7">
        <div className="mx-auto flex max-w-[1560px] flex-wrap items-center justify-between gap-2">
          <span>
            ◈ {appName}
            {ws.profileTag ? ` · ${ws.profileTag}` : ''}
            {ws.features.showPeosStrip ? ' · Discipline Active' : ''}
          </span>
          <span>
            Stored locally in browser · Ctrl/Cmd + K for Quick Log
            {jarvisConfig.enabled ? ' · Ctrl/Cmd + J for OpenJarvis' : ''}
          </span>
        </div>
      </footer>

      <QuickLogModal />
      <JarvisModal />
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
