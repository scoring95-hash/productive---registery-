import React from 'react';
import { Moon, Pause, Play, Plus, Sparkles, Sun } from 'lucide-react';
import { NavTab } from '../types/study';
import { useStudy } from '../context/StudyContext';
import { isDarkTheme, normalizeThemeId } from '../data/themes';
import { formatSecondsTimer } from '../utils/storage';

const TAB_ORDER: NavTab[] = ['today', 'syllabus', 'tests', 'grill', 'customize'];

function makeShortLabel(label: string): string {
  const trimmed = label.trim();
  const beforeAmp = trimmed.split('&')[0]?.trim() || trimmed;
  const beforeParen = beforeAmp.split('(')[0]?.trim() || beforeAmp;
  return beforeParen.length > 14 ? `${beforeParen.slice(0, 12)}…` : beforeParen;
}

export function TopBar() {
  const {
    state,
    activeTab,
    setActiveTab,
    setSelectedDate,
    openQuickLog,
    jarvisConfig,
    setJarvisOpen,
    toggleTheme,
    timer,
    timerElapsedSec,
    startTimer,
    pauseTimer,
  } = useStudy();

  const ws = state.settings.workspace;
  const dark = isDarkTheme(normalizeThemeId(state.settings.theme));

  const navItems = TAB_ORDER.map((id) => ({
    id,
    label: ws.navLabels[id] || id,
    shortLabel: makeShortLabel(ws.navLabels[id] || id),
  }));

  const timerSlotTitle = timer ? ws.blocks[timer.slot]?.title.split('·')[0]?.trim() : '';

  return (
    <header className="hud-header sticky top-0 z-30 border-b border-line">
      <div className="mx-auto flex h-14 max-w-[1560px] items-center justify-between gap-3 px-4 sm:px-7">
        {/* Zone 1: Brand Wordmark */}
        <button
          type="button"
          onClick={() => setActiveTab('today')}
          className="pr-brand hud-glow-text inline-flex items-center gap-2 text-sm font-bold text-ink whitespace-nowrap shrink-0 cursor-pointer sm:text-base"
        >
          <span className="text-primary text-lg leading-none" aria-hidden="true">
            ◈
          </span>
          <span className="max-w-[180px] truncate sm:max-w-none">
            {ws.appName || 'Productive Registry'}
          </span>
        </button>

        {/* Zone 2: Adaptive Nav Rail (desktop) */}
        <nav
          aria-label="Primary"
          className="hidden lg:flex items-center gap-1 pr-card bg-surface-muted/60 p-[3px]"
        >
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => setActiveTab(item.id)}
                className={`pr-btn-radius border px-3 py-1.5 font-mono text-[11px] tracking-[0.04em] whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                  active
                    ? 'hud-glow-btn border-primary bg-primary font-bold text-primary-ink'
                    : 'border-transparent text-ink-secondary hover:text-ink hover:bg-surface'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Live Timer Pill + Jarvis + Theme Toggle + Quick Log */}
        <div className="flex items-center gap-2 shrink-0">
          {timer && (
            <div className="pr-pill inline-flex items-center gap-1.5 border border-primary/50 bg-primary-soft px-2 py-1 text-[11px] font-mono text-primary">
              <button
                type="button"
                onClick={() => {
                  setSelectedDate(timer.dateKey);
                  setActiveTab('today');
                }}
                title="Jump to active timer"
                className="inline-flex items-center gap-1.5 tabular-nums font-bold cursor-pointer hover:underline"
              >
                <span className="hidden xl:inline text-ink-secondary font-normal">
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
                  <Pause className="h-3 w-3" />
                ) : (
                  <Play className="h-3 w-3" />
                )}
              </button>
            </div>
          )}

          {jarvisConfig.enabled && (
            <button
              type="button"
              onClick={() => setJarvisOpen(true)}
              aria-label="Open OpenJarvis AI Coach"
              title="OpenJarvis Local AI (Ctrl/Cmd + J)"
              className="pr-btn-radius inline-flex h-8 items-center gap-1.5 border border-line bg-surface px-2.5 text-xs font-medium text-ink-secondary transition-colors hover:border-primary hover:text-primary cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden md:inline">Jarvis</span>
            </button>
          )}

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
            title={dark ? 'Switch to Minimal Paper (light)' : 'Switch to Neural Cyan (dark)'}
            className="pr-btn-radius inline-flex h-8 w-8 items-center justify-center border border-line bg-surface text-ink-secondary transition-colors hover:border-line-strong hover:text-ink cursor-pointer"
          >
            {dark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </button>

          <button
            type="button"
            onClick={() => openQuickLog('lecture')}
            className="hud-glow-btn pr-btn-radius inline-flex items-center gap-1.5 border border-primary bg-primary-soft px-3 py-1.5 font-sans text-xs font-semibold text-primary transition-colors hover:bg-primary hover:text-primary-ink whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={2.5} aria-hidden="true" />
            <span className="hidden sm:inline">Quick Log</span>
          </button>
        </div>
      </div>

      {/* Compact mobile / tablet tab strip */}
      <nav
        aria-label="Mobile navigation"
        className="flex lg:hidden items-center justify-between gap-1 overflow-x-auto border-t border-line px-2 py-1"
      >
        {navItems.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => setActiveTab(item.id)}
              className={`pr-btn-radius flex-1 px-2.5 py-1.5 text-center font-mono text-[10px] tracking-[0.04em] whitespace-nowrap transition-colors cursor-pointer ${
                active
                  ? 'bg-primary font-bold text-primary-ink'
                  : 'text-ink-secondary hover:text-ink'
              }`}
            >
              {item.shortLabel}
            </button>
          );
        })}
      </nav>
    </header>
  );
}
