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

const PRIMARY_TABS: NavTab[] = ['today', 'syllabus', 'tests', 'grill', 'ai'];
const ALL_TABS: NavTab[] = ['today', 'syllabus', 'tests', 'grill', 'ai', 'customize'];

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

export function SidebarNav({ onOpenQuickAi }: { onOpenQuickAi?: () => void }) {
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
  const timerSlotTitle = timer
    ? (
        getExecutionBlocks(state.settings).find((b) => b.id === timer.slot)?.title ||
        timer.slot
      )
        .split('·')[0]
        ?.trim()
    : '';

  const getLabel = (id: NavTab) => ws.navLabels[id] || (id === 'ai' ? 'AI' : id);

  return (
    <aside
      aria-label="Workspace navigation"
      className="hidden lg:flex lg:w-[228px] lg:shrink-0 lg:flex-col lg:justify-between sticky top-0 h-screen border-r border-line bg-surface px-4 py-6"
    >
      <div className="space-y-6">
        {/* Clean Minimal Wordmark */}
        <button
          type="button"
          onClick={() => setActiveTab('today')}
          className="pr-brand block w-full px-2.5 text-left text-[19px] font-extrabold tracking-tight text-ink cursor-pointer"
        >
          <span className="block truncate">{ws.appName || 'Productive Registry'}</span>
        </button>

        {/* Quiet Stacked Primary Navigation */}
        <nav aria-label="Primary" className="space-y-1">
          {PRIMARY_TABS.map((id) => {
            const Icon = TAB_ICONS[id];
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => setActiveTab(id)}
                className={`flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-[13.5px] transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-surface-muted font-semibold text-ink'
                    : 'font-medium text-ink-muted hover:bg-surface-muted/60 hover:text-ink'
                }`}
              >
                <Icon
                  className={`h-[18px] w-[18px] shrink-0 ${
                    active ? 'text-ink' : 'text-ink-muted'
                  }`}
                  aria-hidden="true"
                />
                <span className="truncate">{getLabel(id)}</span>
              </button>
            );
          })}
        </nav>
      </div>

      <div className="space-y-5">
        {/* Compact Matte Charcoal Action Card (wired to live timer or Quick Log) */}
        <div className="pr-hero-card p-4 text-center space-y-2.5">
          {timer ? (
            <>
              <p className="text-[11px] font-medium pr-hero-card-muted truncate">
                {timerSlotTitle || 'Active Timer'}
              </p>
              <p className="font-mono text-xl font-bold tabular-nums tracking-tight">
                {formatSecondsTimer(timerElapsedSec)}
              </p>
              <div className="flex items-center justify-center gap-1.5 pt-0.5">
                <button
                  type="button"
                  onClick={() => (timer.running ? pauseTimer() : startTimer(timer.slot))}
                  className="pr-hero-card-btn inline-flex flex-1 items-center justify-center gap-1 px-3 py-1.5 text-xs font-semibold cursor-pointer"
                >
                  {timer.running ? (
                    <>
                      <Pause className="h-3 w-3" aria-hidden="true" /> Pause
                    </>
                  ) : (
                    <>
                      <Play className="h-3 w-3" aria-hidden="true" /> Resume
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedDate(timer.dateKey);
                    setActiveTab('today');
                  }}
                  className="pr-hero-card-btn-subtle inline-flex items-center justify-center px-2.5 py-1.5 text-xs font-medium cursor-pointer"
                >
                  Open
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="text-[13px] font-semibold">Quick Log</p>
              <p className="text-[11px] leading-relaxed pr-hero-card-muted">
                Capture a session, note, or review in seconds.
              </p>
              <button
                type="button"
                onClick={() => openQuickLog('lecture')}
                className="pr-hero-card-btn mt-0.5 inline-flex w-full items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Log Entry</span>
              </button>
            </>
          )}
        </div>

        {/* Bottom Utility Links */}
        <div className="space-y-1 border-t border-line pt-3">
          {onOpenQuickAi && (
            <button
              type="button"
              onClick={onOpenQuickAi}
              className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-[13px] font-medium text-ink-muted transition-colors hover:bg-surface-muted/60 hover:text-ink cursor-pointer"
            >
              <Sparkles className="h-[17px] w-[17px] shrink-0" aria-hidden="true" />
              <span>Ask AI</span>
            </button>
          )}
          <button
            type="button"
            aria-current={activeTab === 'customize' ? 'page' : undefined}
            onClick={() => setActiveTab('customize')}
            className={`flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-[13px] transition-colors cursor-pointer ${
              activeTab === 'customize'
                ? 'bg-surface-muted font-semibold text-ink'
                : 'font-medium text-ink-muted hover:bg-surface-muted/60 hover:text-ink'
            }`}
          >
            <SlidersHorizontal className="h-[17px] w-[17px] shrink-0" aria-hidden="true" />
            <span className="truncate">{getLabel('customize')}</span>
          </button>
          <button
            type="button"
            onClick={toggleTheme}
            className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-[13px] font-medium text-ink-muted transition-colors hover:bg-surface-muted/60 hover:text-ink cursor-pointer"
          >
            {dark ? (
              <Sun className="h-[17px] w-[17px] shrink-0" aria-hidden="true" />
            ) : (
              <Moon className="h-[17px] w-[17px] shrink-0" aria-hidden="true" />
            )}
            <span>{dark ? 'Light Mode' : 'Dark Mode'}</span>
          </button>
        </div>
      </div>
    </aside>
  );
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

  const navItems = ALL_TABS.map((id) => {
    const rawLabel = ws.navLabels[id] || (id === 'ai' ? 'AI' : id);
    return {
      id,
      label: rawLabel,
      shortLabel: makeShortLabel(rawLabel),
      Icon: TAB_ICONS[id],
    };
  });

  const activeLabel = ws.navLabels[activeTab] || (activeTab === 'ai' ? 'AI' : activeTab);

  const timerSlotTitle = timer
    ? (
        getExecutionBlocks(state.settings).find((b) => b.id === timer.slot)?.title ||
        timer.slot
      )
        .split('·')[0]
        ?.trim()
    : '';

  return (
    <header className="hud-header sticky top-0 z-30 border-b border-line lg:static lg:border-b-0">
      {/* Desktop: clean minimal top bar matching inspo */}
      <div className="hidden lg:flex h-15 max-w-[1380px] mx-auto items-center justify-between gap-4 px-7">
        <span className="text-xs font-medium text-ink-muted truncate">
          {activeLabel}
          {ws.profileTag ? ` · ${ws.profileTag}` : ''}
        </span>

        <div className="flex items-center gap-2 shrink-0">
          {timer && (
            <div className="pr-pill inline-flex items-center gap-1.5 border border-line bg-surface px-3 py-1.5 text-xs font-mono text-ink">
              <button
                type="button"
                onClick={() => {
                  setSelectedDate(timer.dateKey);
                  setActiveTab('today');
                }}
                className="inline-flex items-center gap-1.5 tabular-nums font-semibold cursor-pointer hover:underline"
              >
                <span className="font-sans font-medium text-ink-muted">{timerSlotTitle}</span>
                <span>{formatSecondsTimer(timerElapsedSec)}</span>
              </button>
              <button
                type="button"
                onClick={() => (timer.running ? pauseTimer() : startTimer(timer.slot))}
                aria-label={timer.running ? 'Pause active timer' : 'Resume active timer'}
                className="rounded-full p-0.5 text-ink-secondary hover:bg-surface-muted hover:text-ink cursor-pointer"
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
              className="pr-pill inline-flex h-9 items-center gap-1.5 border border-line bg-surface px-3.5 text-xs font-medium text-ink transition-colors hover:border-line-strong hover:bg-surface-muted cursor-pointer whitespace-nowrap"
            >
              <Sparkles className="h-3.5 w-3.5 text-ink-secondary" aria-hidden="true" />
              <span>Ask AI</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => openQuickLog('lecture')}
            className="pr-pill inline-flex h-9 items-center gap-1.5 bg-primary px-4 text-xs font-semibold text-primary-ink transition-opacity hover:opacity-90 whitespace-nowrap cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={2.5} aria-hidden="true" />
            <span>Quick Log</span>
          </button>
        </div>
      </div>

      {/* Tablet / Mobile: crisp single-row white header + clean horizontal nav */}
      <div className="lg:hidden bg-surface">
        <div className="flex h-14 items-center justify-between gap-2 px-3.5">
          <button
            type="button"
            onClick={() => setActiveTab('today')}
            className="pr-brand text-[16px] font-extrabold tracking-tight text-ink whitespace-nowrap truncate cursor-pointer"
          >
            {ws.appName || 'Productive Registry'}
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            {onOpenQuickAi && (
              <button
                type="button"
                onClick={onOpenQuickAi}
                aria-label={`Ask ${ws.navLabels.ai || 'AI'}`}
                className="pr-pill inline-flex h-8 w-8 items-center justify-center border border-line bg-surface text-ink-secondary hover:text-ink cursor-pointer"
              >
                <Sparkles className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
              className="pr-pill inline-flex h-8 w-8 items-center justify-center border border-line bg-surface text-ink-secondary hover:text-ink cursor-pointer"
            >
              {dark ? (
                <Sun className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              onClick={() => openQuickLog('lecture')}
              className="pr-pill inline-flex h-8 items-center gap-1 bg-primary px-3 text-xs font-semibold text-primary-ink whitespace-nowrap cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={2.5} aria-hidden="true" />
              <span>Add</span>
            </button>
          </div>
        </div>

        <nav
          aria-label="Mobile navigation"
          className="flex items-stretch justify-between gap-1 overflow-x-auto border-t border-line px-2 py-1.5"
        >
          {navItems.map(({ id, shortLabel, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => setActiveTab(id)}
                className={`flex-1 min-w-[54px] flex flex-col items-center justify-center gap-0.5 rounded-xl px-2 py-1.5 text-[11px] whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? 'bg-primary font-semibold text-primary-ink'
                    : 'font-medium text-ink-muted hover:text-ink hover:bg-surface-muted'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{shortLabel}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
