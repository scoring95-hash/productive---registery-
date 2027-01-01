import React, { useCallback, useEffect, useState } from 'react';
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
import { AiAssistantTab } from './ai/AiAssistantTab';
import { YouTubeStudioTab } from './ai/YouTubeStudioTab';
import { NotebookLMTab } from './ai/NotebookLMTab';
import { DesktopAppTab } from './ai/DesktopAppTab';

type HubMode = 'chat' | 'youtube' | 'notebooklm' | 'openjarvis';

export function FreefallAIView() {
  const { state, setPlanImportOpen } = useStudy();
  const [mode, setMode] = useState<HubMode>('chat');
  const [briefingSignal, setBriefingSignal] = useState(0);
  const [activeAi, setActiveAi] = useState(() => getActiveAiInfo());

  useEffect(() => {
    const sync = () => setActiveAi(getActiveAiInfo());
    const unsub = subscribeWebEdge(sync);
    window.addEventListener('pr-openjarvis-config-updated', sync);
    window.addEventListener('storage', sync);
    return () => {
      unsub();
      window.removeEventListener('pr-openjarvis-config-updated', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const ws = state.settings.workspace;
  const aiLabel = ws.navLabels.ai || 'AI';
  const youtubeCount = state.youtubeSources?.length ?? 0;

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
  }> = [
    { id: 'chat', label: 'Assistant', icon: Bot },
    { id: 'youtube', label: 'YouTube', icon: Youtube, count: youtubeCount },
    { id: 'notebooklm', label: 'Notes', icon: BookOpen },
    { id: 'openjarvis', label: 'Local AI', icon: Cpu },
  ];

  return (
    <div className="space-y-6 animate-soft-in">
      <div className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <h1 className="pr-heading text-[26px] font-bold tracking-[-0.03em] text-ink sm:text-[32px]">
              {aiLabel}
            </h1>
            <p className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-ink-secondary">
              <span>Chat, plan your day, turn videos into notes, or run private AI on this device.</span>
              <button
                type="button"
                onClick={() => setMode('openjarvis')}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-ink underline-offset-4 hover:underline cursor-pointer whitespace-nowrap"
              >
                <Cpu className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                <span>Using {activeAi.shortLabel}</span>
              </button>
            </p>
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
              className="pr-pill inline-flex min-h-[36px] items-center gap-1.5 bg-primary px-4.5 py-1.5 text-xs font-semibold text-primary-ink shadow-xs transition-colors hover:bg-primary-hover cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Daily Briefing</span>
            </button>
          </div>
        </div>

        <nav
          aria-label="AI workspace tabs"
          className="pr-scroll-x inline-flex max-w-full items-center gap-1 rounded-full border border-line/65 bg-surface-muted/65 p-1"
        >
          {tabs.map(({ id, label, icon: Icon, count }) => {
            const active = mode === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setMode(id)}
                aria-current={active ? 'page' : undefined}
                className={`pr-pill shrink-0 inline-flex min-h-[34px] items-center gap-1.5 px-4 py-1.5 text-xs whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-surface text-ink font-semibold shadow-xs ring-1 ring-primary/40'
                    : 'text-ink-secondary font-medium hover:text-ink'
                }`}
              >
                <Icon
                  className={`h-3.5 w-3.5 ${active ? 'text-primary' : 'text-ink-muted'}`}
                  aria-hidden="true"
                />
                <span>{label}</span>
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
  );
}
