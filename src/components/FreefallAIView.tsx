import React, { useCallback, useState } from 'react';
import {
  BookOpen,
  Bot,
  Laptop,
  Sparkles,
  Youtube,
} from 'lucide-react';
import { useStudy } from '../context/StudyContext';
import { AiAssistantTab } from './ai/AiAssistantTab';
import { YouTubeStudioTab } from './ai/YouTubeStudioTab';
import { NotebookLMTab } from './ai/NotebookLMTab';
import { DesktopAppTab } from './ai/DesktopAppTab';

type HubMode = 'chat' | 'youtube' | 'notebooklm' | 'desktop';

export function FreefallAIView() {
  const { state } = useStudy();
  const [mode, setMode] = useState<HubMode>('chat');
  const [briefingSignal, setBriefingSignal] = useState(0);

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
    { id: 'notebooklm', label: 'NotebookLM', icon: BookOpen },
    { id: 'desktop', label: 'Desktop App', icon: Laptop },
  ];

  return (
    <div className="space-y-4">
      <section className="pr-panel p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="pr-heading text-lg font-bold text-ink sm:text-xl">
              {aiLabel}
            </h1>
            <p className="mt-0.5 text-xs text-ink-secondary">
              Plan your day, study with YouTube videos, and prepare NotebookLM study packs.
            </p>
          </div>
          <button
            type="button"
            onClick={handleDailyBriefing}
            className="pr-btn-radius inline-flex items-center gap-1.5 border border-primary bg-primary px-3 py-1.5 text-xs font-semibold text-primary-ink hover:opacity-90 cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Daily Briefing</span>
          </button>
        </div>

        <nav
          aria-label="AI workspace tabs"
          className="flex flex-wrap items-center gap-1.5 border-t border-line pt-3"
        >
          {tabs.map(({ id, label, icon: Icon, count }) => {
            const active = mode === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setMode(id)}
                aria-current={active ? 'page' : undefined}
                className={`pr-btn-radius inline-flex items-center gap-1.5 border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'border-primary bg-primary-soft text-ink font-semibold'
                    : 'border-line bg-surface text-ink-secondary hover:bg-surface-muted/60 hover:text-ink'
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{label}</span>
                {typeof count === 'number' && count > 0 && (
                  <span className="ml-0.5 font-mono text-[10px] text-ink-muted tabular-nums">
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </section>

      {mode === 'chat' && (
        <AiAssistantTab
          briefingSignal={briefingSignal}
          onBriefingConsumed={handleBriefingConsumed}
        />
      )}
      {mode === 'youtube' && (
        <YouTubeStudioTab onOpenNotebookLM={() => setMode('notebooklm')} />
      )}
      {mode === 'notebooklm' && <NotebookLMTab />}
      {mode === 'desktop' && <DesktopAppTab />}
    </div>
  );
}
