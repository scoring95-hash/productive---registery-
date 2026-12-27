import React from 'react';
import {
  Brain,
  CalendarCheck,
  ClipboardCheck,
  Map,
  Moon,
  Pause,
  Play,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Sun,
} from 'lucide-react';
import { NavTab } from '../types/study';
import { useStudy } from '../context/StudyContext';
import { isDarkTheme, normalizeThemeId } from '../data/themes';
import { formatSecondsTimer, getExecutionBlocks } from '../utils/storage';

const TAB_ORDER: NavTab[] = ['today', 'syllabus', 'tests', 'grill', 'ai', 'customize'];

const TAB_ICONS: Record<NavTab, React.ComponentType<{ className?: string }>> = {
  today: CalendarCheck,
  syllabus: Map,
  tests: ClipboardCheck,
  grill: Brain,
  ai: Sparkles,
  customize: SlidersHorizontal,
};

function makeShortLabel(label: string): string {
  const trimmed = label.trim();
  const beforeAmp = trimmed.split('&')[0]?.trim() || trimmed;
  const beforeParen = beforeAmp.split('(')[0]?.trim() || beforeAmp;
  return beforeParen.length > 14 ? `${beforeParen.slice(0, 12)}…` : beforeParen;
}

export function TopBar({ onOpenQuickAi }: { onOpenQuickAi?: () => void }) {
  const {
    state,
    activeTab,
    setActiveTab,
    setSelectedDate,
    openQuickLog,
    toggleTheme,
    timer,
    timerElapsedSec,
    startTimer,
    pauseTimer,
  } = useStudy();

  const ws = state.settings.workspace;
  const dark = isDarkTheme(normalizeThemeId(state.settings.theme));

  const navItems = TAB_ORDER.map((id) => {
    const rawLabel = ws.navLabels[id] || (id === 'ai' ? 'AI' : id);
    return {
      id,
      label: rawLabel,
      shortLabel: makeShortLabel(rawLabel),
      Icon: TAB_ICONS[id],
    };
  });

  const timerSlotTitle = timer
    ? (
        getExecutionBlocks(state.settings).find((b) => b.id === timer.slot)?.title ||
        timer.slot
      )
        .split('·')[0]
        ?.trim()
    : '';

  return (
    <header className="hud-header sticky top-0 z-30 border-b border-line">
      <div className="mx-auto flex h-14 sm:h-15 max-w-[1560px] items-center justify-between gap-2.5 px-3.5 sm:px-7">
        {/* Zone 1: Brand Wordmark */}
        <button
          type="button"
          onClick={() => setActiveTab('today')}
          className="pr-brand hud-glow-text inline-flex items-center gap-2 text-sm font-bold text-ink whitespace-nowrap shrink-0 cursor-pointer sm:text-base"
        >
          <span className="pr-glyph text-primary text-lg leading-none" aria-hidden="true">
            ◈
          </span>
          <span className="max-w-[150px] truncate sm:max-w-none">
            {ws.appName || 'Productive Registry'}
          </span>
        </button>

        {/* Zone 2: Adaptive Nav Rail (desktop) */}
        <nav
          aria-label="Primary"
          className="hidden lg:flex items-center gap-1 pr-card bg-surface-muted/65 p-1"
        >
          {navItems.map(({ id, label, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => setActiveTab(id)}
                className={`pr-btn-radius inline-flex items-center gap-1.5 border px-2.5 xl:px-3 py-1.5 font-sans text-[13px] font-medium whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                  active
                    ? 'hud-glow-btn border-primary bg-primary font-semibold text-primary-ink'
                    : 'border-transparent text-ink-secondary hover:text-ink hover:bg-surface'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Live Timer Pill + Ask AI + Theme + Quick Log */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {timer && (
            <div className="pr-pill inline-flex items-center gap-1.5 border border-primary/50 bg-primary-soft px-2.5 py-1 text-xs font-mono text-primary">
              <button
                type="button"
                onClick={() => {
                  setSelectedDate(timer.dateKey);
                  setActiveTab('today');
                }}
                title="Jump to active timer"
                className="inline-flex items-center gap-1.5 tabular-nums font-bold cursor-pointer hover:underline"
              >
                <span className="hidden xl:inline text-ink-secondary font-sans font-medium">
                  {timerSlotTitle}
                </span>
                <span>{formatSecondsTimer(timerElapsedSec)}</span>
              </button>
              <button
                type="button"
                onClick={() => (timer.running ? pauseTimer() : startTimer(timer.slot))}
                aria-label={timer.running ? 'Pause active timer' : 'Resume active timer'}
                className="rounded p-0.5 hover:bg-primary/20 cursor-pointer"
              >
                {timer.running ? (
                  <Pause className="h-3.5 w-3.5" />
                ) : (
                  <Play className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          )}

          {onOpenQuickAi && (
            <button
              type="button"
              onClick={onOpenQuickAi}
              aria-label={`Ask ${ws.navLabels.ai || 'AI'}`}
              title={`Ask ${ws.navLabels.ai || 'AI'} (Ctrl/Cmd + J)`}
              className="pr-btn-radius inline-flex h-9 items-center justify-center gap-1.5 border border-line bg-surface px-2.5 text-xs font-semibold text-primary transition-colors hover:border-primary hover:bg-primary-soft cursor-pointer"
            >
              <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Ask AI</span>
            </button>
          )}

          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Switch main theme"
            title={`Switch theme (Sky Aura · Bloom Aura · Solace Mint · Cloud White)`}
            className="pr-btn-radius inline-flex h-9 w-9 items-center justify-center border border-line bg-surface text-ink-secondary transition-colors hover:border-line-strong hover:text-ink cursor-pointer"
          >
            {dark ? <Sun className="h-4 w-4" aria-hidden="true" /> : <Moon className="h-4 w-4" aria-hidden="true" />}
          </button>

          <button
            type="button"
            onClick={() => openQuickLog('lecture')}
            className="hud-glow-btn pr-btn-radius inline-flex h-9 items-center gap-1.5 border border-primary bg-primary px-3 font-sans text-xs font-semibold text-primary-ink transition-opacity hover:opacity-90 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-4 w-4" strokeWidth={2.5} aria-hidden="true" />
            <span className="hidden sm:inline">Quick Log</span>
            <span className="sm:hidden">Add</span>
          </button>
        </div>
      </div>

      {/* Friendly tablet / mobile tab strip with clear icons & labels */}
      <nav
        aria-label="Mobile navigation"
        className="flex lg:hidden items-stretch justify-between gap-1 overflow-x-auto border-t border-line px-2 py-1.5"
      >
        {navItems.map(({ id, shortLabel, Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => setActiveTab(id)}
              className={`pr-btn-radius flex-1 min-w-[56px] flex flex-col items-center justify-center gap-0.5 px-2 py-1.5 text-center font-sans text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                active
                  ? 'bg-primary font-semibold text-primary-ink'
                  : 'text-ink-secondary hover:text-ink hover:bg-surface-muted/70'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </header>
  );
}
