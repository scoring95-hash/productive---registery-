import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Bot,
  Cpu,
  Upload,
  Youtube,
} from 'lucide-react';
import { useStudy } from '../context/StudyContext';
import { getActiveAiInfo } from '../utils/localCatchUp';
import { subscribeWebEdge } from '../utils/webEdgeAI';
import { HeliumOrb3D } from './HeliumOrb3D';
import { getNextBestAction } from '../utils/nextAction';
import { formatReadableDate, getTodayKey } from '../utils/storage';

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
        // Peek only: the mount effect consumes it. Removing here loses the
        // requested section if this view remounts before effects run
        // (drawer YouTube/Notebook/Setup landed on Assistant chat).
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
    onNav(); // consume a section requested before this view mounted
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
    { id: 'notebooklm', label: 'Notebook', icon: BookOpen },
    { id: 'openjarvis', label: 'Setup', icon: Cpu, badgeTone: activeAi.statusTone },
  ];

  return (
    <div className="pr-ios-ai-hub pr-ai-hub space-y-5 animate-soft-in sm:space-y-6">
      <div className="space-y-4">
        <div className="pr-ai-hub-header flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex items-start gap-3 min-w-0">
            <HeliumOrb3D size="md" tone={activeAi.statusTone} label="Personal Assistant" className="mt-1" />
            <div className="min-w-0">
              <h1 className="pr-heading text-[28px] font-semibold tracking-[-0.025em] text-ink sm:text-[34px]">
                {aiLabel}
              </h1>
              <p className="mt-0.5 text-sm text-ink-secondary">
                {activeAi.label} · {activeAi.statusHint || 'Chat, plan your day, analyze videos, or run private AI.'}
              </p>
              <div className="pr-ai-hub-chips mt-2.5 flex flex-wrap gap-1.5 text-xs">
                <button
                  type="button"
                  onClick={() => setActiveTab(contextSummary.action.tab)}
                  className="pr-pill inline-flex min-h-[44px] items-center border border-line bg-surface px-3.5 py-2 font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-ink cursor-pointer"
                >
                  Next: {contextSummary.action.title}
                </button>
                {contextSummary.dueReviews > 0 && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('tests')}
                    className="pr-pill inline-flex min-h-[44px] items-center border border-line bg-surface px-3.5 py-2 font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-ink cursor-pointer"
                  >
                    {contextSummary.dueReviews} review{contextSummary.dueReviews === 1 ? '' : 's'} due
                  </button>
                )}
                {nextTest && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('tests')}
                    className="pr-pill inline-flex min-h-[44px] items-center border border-line bg-surface px-3.5 py-2 font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-ink cursor-pointer"
                  >
                    {nextTest.title} · {formatReadableDate(nextTest.scheduledDate)}
                  </button>
                )}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setPlanImportOpen(true)}
              className="pr-pill inline-flex min-h-[44px] items-center gap-1.5 border border-line bg-surface px-4 py-2 text-sm font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-ink cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Import Plan</span>
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div
            role="tablist"
            aria-label="Personal Assistant workspace"
            className="pr-ai-tabs pr-segmented grid w-full max-w-full grid-cols-4 items-center gap-1 rounded-[28px] p-1 min-[430px]:inline-flex min-[430px]:w-auto min-[430px]:rounded-full"
          >
            {tabs.map(({ id, label, icon: Icon, count, badgeTone }) => {
              const active = mode === id;
              return (
                <button
                  key={id}
                  id={`assistant-tab-${id}`}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-active={active ? 'true' : undefined}
                  aria-controls={`assistant-panel-${id}`}
                  tabIndex={active ? 0 : -1}
                  onClick={() => setMode(id)}
                  onKeyDown={(e) => {
                    if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) return;
                    e.preventDefault();
                    const index = tabs.findIndex((tab) => tab.id === id);
                    const next =
                      e.key === 'Home'
                        ? tabs[0]
                        : e.key === 'End'
                          ? tabs[tabs.length - 1]
                          : tabs[(index + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
                    setMode(next.id);
                    window.requestAnimationFrame(() =>
                      document.getElementById(`assistant-tab-${next.id}`)?.focus()
                    );
                  }}
                  className={`pr-pill inline-flex min-h-[44px] min-w-0 items-center justify-center gap-1 px-1.5 py-1.5 text-xs min-[430px]:shrink-0 min-[430px]:gap-1.5 min-[430px]:px-4 min-[430px]:text-xs transition-all whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-surface text-ink font-semibold shadow-sm'
                      : 'text-ink-secondary font-medium hover:text-ink'
                  }`}
                >
                  <Icon
                    className={`hidden h-3.5 w-3.5 min-[430px]:block ${active ? 'text-primary' : 'text-ink-muted'}`}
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
                    <span className="ml-0.5 hidden font-mono text-[11px] tabular-nums text-ink-muted min-[430px]:inline">
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <p className="pr-ai-mode-help max-w-md text-xs leading-relaxed text-ink-muted lg:text-right">
            {mode === 'chat'
              ? 'Built-in central manager for your whole workspace.'
              : mode === 'youtube'
                ? 'More tools: turn videos into notes and recall cards.'
                : mode === 'notebooklm'
                  ? 'More tools: study guides from your own notes.'
                  : 'Setup: Server AI by default when configured. Optionally add your own Gemini/API key, switch to on-device AI, or use a local server. Linked external AI stays separate through MCP.'}
          </p>
        </div>
      </div>

      <Suspense
        fallback={
          <div
            role="status"
            aria-busy="true"
            aria-label={`Loading ${tabs.find((tab) => tab.id === mode)?.label ?? 'Assistant'}…`}
            className="pr-panel space-y-4 p-4 sm:p-6"
          >
            <span className="sr-only">
              Loading {tabs.find((tab) => tab.id === mode)?.label ?? 'Assistant'}…
            </span>
            <div aria-hidden="true" className="animate-pulse space-y-4">
              <div className="h-5 w-40 max-w-full rounded-full bg-surface-muted" />
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                <div className="space-y-2.5 lg:col-span-3">
                  <div className="h-11 rounded-2xl bg-surface-muted/80" />
                  <div className="h-11 rounded-2xl bg-surface-muted/60" />
                  <div className="h-11 rounded-2xl bg-surface-muted/40" />
                </div>
                <div className="space-y-3 lg:col-span-9">
                  <div className="h-24 rounded-2xl bg-surface-muted/70" />
                  <div className="h-4 w-3/4 rounded-full bg-surface-muted/60" />
                  <div className="h-4 w-1/2 rounded-full bg-surface-muted/50" />
                  <div className="h-12 rounded-2xl bg-surface-muted/60" />
                </div>
              </div>
            </div>
          </div>
        }
      >
      <div
        id={`assistant-panel-${mode}`}
        role="tabpanel"
        aria-labelledby={`assistant-tab-${mode}`}
        tabIndex={0}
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
      </div>
      </Suspense>
    </div>
  );
}
