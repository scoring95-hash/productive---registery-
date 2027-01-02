import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Bot,
  Cpu,
  Sparkles,
  Upload,
  Youtube,
} from 'lucide-react';
import { useStudy } from '../context/StudyContext';
import { getActiveAiInfo } from '../utils/localCatchUp';
import { subscribeWebEdge } from '../utils/webEdgeAI';
import { HeliumOrb3D } from './HeliumOrb3D';
import { getNextBestAction } from '../utils/nextAction';
import { getTodayKey } from '../utils/storage';

// Heavy assistant and studios load only when opened.
const AiAssistantTab = lazy(() =>
  import('./ai/AiAssistantTab').then((m) => ({ default: m.AiAssistantTab }))
);
const YouTubeStudioTab = lazy(() =>
  import('./ai/YouTubeStudioTab').then((m) => ({ default: m.YouTubeStudioTab }))
);
const NotebookLMTab = lazy(() =>
  import('./ai/NotebookLMTab').then((m) => ({ default: m.NotebookLMTab }))
);
const DesktopAppTab = lazy(() =>
  import('./ai/DesktopAppTab').then((m) => ({ default: m.DesktopAppTab }))
);

type HubMode = 'chat' | 'youtube' | 'notebooklm' | 'openjarvis';

export function FreefallAIView() {
  const { state, selectedDate, setActiveTab, setPlanImportOpen } = useStudy();
  const [mode, setMode] = useState<HubMode>(() => {
    try {
      const target = window.sessionStorage.getItem('pr-ai-section');
      if (target === 'openjarvis' || target === 'youtube' || target === 'notebooklm' || target === 'chat') {
        window.sessionStorage.removeItem('pr-ai-section');
        return target;
      }
    } catch {
      // Ignore storage restrictions
    }
    return 'chat';
  });
  const [briefingSignal, setBriefingSignal] = useState(0);
  const [activeAi, setActiveAi] = useState(() => getActiveAiInfo());

  useEffect(() => {
    const sync = () => setActiveAi(getActiveAiInfo());
    const onNav = () => {
      try {
        const target = window.sessionStorage.getItem('pr-ai-section');
        if (target === 'openjarvis' || target === 'youtube' || target === 'notebooklm' || target === 'chat') {
          window.sessionStorage.removeItem('pr-ai-section');
          setMode(target);
        }
      } catch {
        // Ignore
      }
    };
    const unsub = subscribeWebEdge(sync);
    window.addEventListener('pr-openjarvis-config-updated', sync);
    window.addEventListener('pr-gemini-status-updated', sync);
    window.addEventListener('pr-gemini-config-updated', sync);
    window.addEventListener('pr-privacy-prefs-updated', sync);
    window.addEventListener('pr-ai-navigate', onNav);
    window.addEventListener('storage', sync);
    return () => {
      unsub();
      window.removeEventListener('pr-openjarvis-config-updated', sync);
      window.removeEventListener('pr-gemini-status-updated', sync);
      window.removeEventListener('pr-gemini-config-updated', sync);
      window.removeEventListener('pr-privacy-prefs-updated', sync);
      window.removeEventListener('pr-ai-navigate', onNav);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const ws = state.settings.workspace;
  const aiLabel =
    !ws.navLabels.ai || ws.navLabels.ai.trim().toLowerCase() === 'ai'
      ? 'Personal Assistant'
      : ws.navLabels.ai;
  const youtubeCount = state.youtubeSources?.length ?? 0;
  const contextSummary = useMemo(
    () => getNextBestAction(state, selectedDate || getTodayKey()),
    [state, selectedDate]
  );
  const nextTest = useMemo(
    () =>
      [...state.tests]
        .filter((t) => t.status === 'Upcoming')
        .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate))[0],
    [state.tests]
  );

  const handleDailyBriefing = useCallback(() => {
    setMode('chat');
    setBriefingSignal(Date.now());
  }, []);

  const handleBriefingConsumed = useCallback(() => {
    setBriefingSignal(0);
  }, []);

  const tabs: Array<{
    id: HubMode;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    count?: number;
    badgeTone?: 'ready' | 'warning' | 'offline' | 'local';
  }> = [
    { id: 'chat', label: 'Assistant', icon: Bot },
    { id: 'youtube', label: 'YouTube', icon: Youtube, count: youtubeCount },
    { id: 'notebooklm', label: 'Notes', icon: BookOpen },
    { id: 'openjarvis', label: 'Engines', icon: Cpu, badgeTone: activeAi.statusTone },
  ];

  return (
    <div className="space-y-5 animate-soft-in sm:space-y-6">
      <div className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex items-start gap-3 min-w-0">
            <HeliumOrb3D size="md" tone={activeAi.statusTone} label="Personal Assistant" className="mt-1" />
            <div className="min-w-0">
              <h1 className="pr-heading text-[28px] font-semibold tracking-[-0.025em] text-ink sm:text-[34px]">
                {aiLabel}
              </h1>
              <p className="mt-0.5 text-sm text-ink-secondary">
                {activeAi.label} · {activeAi.statusHint || 'Chat, plan your day, analyze videos, or run private AI.'}
              </p>
              <div className="mt-2.5 flex flex-wrap gap-1.5 text-xs">
                <button
                  type="button"
                  onClick={() => setActiveTab(contextSummary.action.tab)}
                  className="pr-pill border border-line bg-surface px-3 py-1.5 font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-ink cursor-pointer"
                >
                  Next: {contextSummary.action.title}
                </button>
                {contextSummary.dueReviews > 0 && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('tests')}
                    className="pr-pill border border-line bg-surface px-3 py-1.5 font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-ink cursor-pointer"
                  >
                    {contextSummary.dueReviews} review{contextSummary.dueReviews === 1 ? '' : 's'} due
                  </button>
                )}
                {nextTest && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('tests')}
                    className="pr-pill border border-line bg-surface px-3 py-1.5 font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-ink cursor-pointer"
                  >
                    {nextTest.title} · {nextTest.scheduledDate}
                  </button>
                )}
                <span className="pr-pill inline-flex items-center gap-1.5 bg-surface-muted/70 px-3 py-1.5 font-medium text-ink-muted">
                  <span
                    aria-hidden="true"
                    className={`h-1.5 w-1.5 rounded-full ${activeAi.ready ? 'bg-recovery' : 'bg-boards'}`}
                  />
                  {activeAi.shortLabel}
                </span>
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setPlanImportOpen(true)}
              className="pr-pill inline-flex min-h-[36px] items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-ink-secondary transition-colors hover:bg-surface-muted/80 hover:text-ink cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Import Plan</span>
            </button>
            <button
              type="button"
              onClick={handleDailyBriefing}
              className="pr-pill inline-flex min-h-[36px] items-center gap-1.5 bg-primary px-4.5 py-1.5 text-xs font-semibold text-primary-ink cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Daily Briefing</span>
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <nav
            aria-label="AI workspace tabs"
            className="pr-segmented grid w-full max-w-full grid-cols-4 items-center gap-1 rounded-[28px] p-1 min-[430px]:inline-flex min-[430px]:w-auto min-[430px]:rounded-full"
          >
            {tabs.map(({ id, label, icon: Icon, count, badgeTone }) => {
              const active = mode === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setMode(id)}
                  aria-current={active ? 'page' : undefined}
                  className={`pr-pill inline-flex min-h-[44px] min-w-0 items-center justify-center gap-1 px-1.5 py-1.5 text-[11px] min-[430px]:shrink-0 min-[430px]:gap-1.5 min-[430px]:px-4 min-[430px]:text-xs transition-all whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-surface text-ink font-semibold shadow-sm'
                      : 'text-ink-secondary font-medium hover:text-ink'
                  }`}
                >
                  <Icon
                    className={`h-3.5 w-3.5 ${active ? 'text-primary' : 'text-ink-muted'}`}
                    aria-hidden="true"
                  />
                  <span>{label}</span>
                  {badgeTone && (
                    <span
                      aria-hidden="true"
                      className={`h-1.5 w-1.5 rounded-full ${
                        badgeTone === 'ready'
                          ? 'bg-recovery'
                          : badgeTone === 'warning'
                            ? 'bg-boards'
                            : 'bg-ink-muted/60'
                      }`}
                    />
                  )}
                  {typeof count === 'number' && count > 0 && (
                    <span className="ml-0.5 font-mono text-[11px] tabular-nums text-ink-muted">
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

        </div>
      </div>

      <Suspense
        fallback={
          <div aria-busy="true" className="pr-panel h-44 animate-pulse bg-surface-muted/50" />
        }
      >
      {mode === 'chat' && (
        <AiAssistantTab
          briefingSignal={briefingSignal}
          onBriefingConsumed={handleBriefingConsumed}
          onOpenOpenJarvis={() => setMode('openjarvis')}
          onOpenNotebookLM={() => setMode('notebooklm')}
        />
      )}
      {mode === 'youtube' && (
        <YouTubeStudioTab
          onOpenNotebookLM={() => setMode('notebooklm')}
          onOpenOpenJarvis={() => setMode('openjarvis')}
        />
      )}
      {mode === 'notebooklm' && (
        <NotebookLMTab onOpenOpenJarvis={() => setMode('openjarvis')} />
      )}
      {mode === 'openjarvis' && (
        <DesktopAppTab onOpenAssistant={() => setMode('chat')} />
      )}
      </Suspense>
    </div>
  );
}
