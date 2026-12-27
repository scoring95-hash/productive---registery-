/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense, useEffect, useState } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { StudyProvider, useStudy } from './context/StudyContext';
import { TopBar } from './components/TopBar';
import { TodayView } from './components/TodayView';
import { SyllabusRoadmapView } from './components/SyllabusRoadmapView';
import { TestsErrorLogView } from './components/TestsErrorLogView';
import { GrillMeView } from './components/GrillMeView';
import { CustomizeView } from './components/CustomizeView';
import { QuickLogModal } from './components/QuickLogModal';
import { FreefallQuickModal } from './components/FreefallQuickModal';
import { Toast } from './components/Toast';

const FreefallAIView = React.lazy(() =>
  import('./components/FreefallAIView').then((m) => ({ default: m.FreefallAIView }))
);

class AiErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="pr-panel p-8 text-center space-y-3">
          <p className="text-sm font-semibold text-ink">Could not load the AI tab right now.</p>
          <p className="text-xs text-ink-secondary">
            Check your connection and tap below to try again.
          </p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false })}
            className="pr-btn-radius border border-primary bg-primary px-4 py-2 text-xs font-semibold text-primary-ink cursor-pointer"
          >
            Try Again
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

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

  useEffect(() => {
    const tabTitle = ws.navLabels[activeTab] || activeTab;
    document.title = `${tabTitle} | ${appName}`;
  }, [activeTab, appName, ws.navLabels]);

  return (
    <div className="flex min-h-screen flex-col text-ink transition-colors duration-200">
      <a
        href="#main-content"
        className="visually-hidden fixed left-3 top-3 z-50 pr-btn-radius border border-primary bg-primary px-3 py-2 text-xs font-semibold text-primary-ink shadow-md"
      >
        Skip to main content
      </a>

      <TopBar onOpenQuickAi={() => setQuickAiOpen(true)} />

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

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-[1560px] flex-1 px-4 py-4 sm:px-7 sm:py-5 outline-none"
      >
        {activeTab === 'today' && <TodayView />}
        {activeTab === 'syllabus' && <SyllabusRoadmapView />}
        {activeTab === 'tests' && <TestsErrorLogView />}
        {activeTab === 'grill' && <GrillMeView />}
        {activeTab === 'ai' && (
          <AiErrorBoundary>
            <Suspense
              fallback={
                <div className="pr-panel flex items-center justify-center gap-2 p-10 text-xs text-ink-secondary">
                  <Loader2 className="h-4 w-4 animate-spin text-primary" aria-hidden="true" />
                  <span>Loading {ws.navLabels.ai || 'AI'}…</span>
                </div>
              }
            >
              <FreefallAIView />
            </Suspense>
          </AiErrorBoundary>
        )}
        {activeTab === 'customize' && <CustomizeView />}
      </main>

      <footer className="hud-footer border-t border-line px-4 py-2.5 font-mono text-[10px] uppercase tracking-[0.08em] text-ink-secondary sm:px-7">
        <div className="mx-auto flex max-w-[1560px] flex-wrap items-center justify-between gap-2">
          <span>
            <span className="pr-glyph" aria-hidden="true">◈ </span>
            {appName}
            {ws.profileTag ? ` · ${ws.profileTag}` : ''}
            {ws.features.showPeosStrip ? ' · Discipline Active' : ''}
          </span>
          <span>Stored locally · Ctrl/Cmd + K Quick Log · Ctrl/Cmd + J Ask AI</span>
        </div>
      </footer>

      <QuickLogModal />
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
