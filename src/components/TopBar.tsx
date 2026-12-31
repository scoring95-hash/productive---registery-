import React, { useEffect, useState } from 'react';
import {
  Brain,
  CalendarCheck,
  ClipboardCheck,
  LayoutGrid,
  Map,
  Moon,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import { NavTab } from '../types/study';
import { useStudy } from '../context/StudyContext';
import { THEMES, isDarkTheme, normalizeThemeId } from '../data/themes';
import {
  formatSecondsTimer,
  getBlockLog,
  getExecutionBlocks,
} from '../utils/storage';

const PRIMARY_TABS: NavTab[] = ['overview', 'today', 'syllabus', 'tests', 'grill', 'ai'];
const MOBILE_PRIMARY_TABS: NavTab[] = ['overview', 'today', 'syllabus', 'tests'];
const MOBILE_MORE_TABS: NavTab[] = ['grill', 'ai', 'customize'];

const TAB_ICONS: Record<NavTab, React.ComponentType<{ className?: string }>> = {
  overview: LayoutGrid,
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
  return beforeParen.length > 10 ? `${beforeParen.slice(0, 9)}…` : beforeParen;
}

export function SidebarNav() {
  const {
    state,
    activeLog,
    activeTab,
    setActiveTab,
    setSelectedDate,
    toggleTheme,
    timer,
    timerElapsedSec,
    startTimer,
    pauseTimer,
  } = useStudy();

  const ws = state.settings.workspace;
  const dark = isDarkTheme(normalizeThemeId(state.settings.theme));
  const allBlocks = getExecutionBlocks(state.settings);
  const timerSlotTitle = timer
    ? (allBlocks.find((b) => b.id === timer.slot)?.title || timer.slot)
        .split('·')[0]
        ?.trim()
    : '';

  const nextBlock =
    allBlocks.find((b) => !b.isRecovery && !getBlockLog(activeLog, b.id).completed) ||
    allBlocks.find((b) => !b.isRecovery) ||
    allBlocks[0];
  const nextBlockShort = nextBlock
    ? nextBlock.title.split('·')[0]?.trim() || 'Focus Block'
    : 'Focus Session';

  const getLabel = (id: NavTab) =>
    ws.navLabels[id] || (id === 'overview' ? 'Overview' : id === 'ai' ? 'AI' : id);

  return (
    <aside
      aria-label="Workspace navigation"
      className="hidden lg:flex lg:w-[228px] lg:shrink-0 lg:flex-col lg:justify-between sticky top-0 h-screen border-r border-line bg-surface px-4 py-6"
    >
      <div className="space-y-6">
        {/* Clean Minimal Wordmark */}
        <button
          type="button"
          onClick={() => setActiveTab('overview')}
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
              <p className="text-[11px] font-medium pr-hero-card-muted">Up Next</p>
              <p className="text-[13.5px] font-semibold truncate" title={nextBlock?.title}>
                {nextBlockShort}
              </p>
              <button
                type="button"
                disabled={!nextBlock}
                onClick={() => {
                  if (nextBlock) startTimer(nextBlock.id);
                }}
                className="pr-hero-card-btn mt-0.5 inline-flex w-full items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                <Play className="h-3 w-3" aria-hidden="true" />
                <span>Start Focus</span>
              </button>
            </>
          )}
        </div>

        {/* Bottom Utility Links */}
        <div className="space-y-1 border-t border-line pt-3">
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
            title={
              dark
                ? `Switch back to ${
                    THEMES.find(
                      (t) =>
                        t.id === normalizeThemeId(state.settings.lastLightTheme || 'calm')
                    )?.name || 'Minimal Studio'
                  }`
                : 'Shift directly to Soft Charcoal dark mode'
            }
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
    setPlanImportOpen,
    openQuickLog,
    toggleTheme,
    timer,
    timerElapsedSec,
    startTimer,
    pauseTimer,
  } = useStudy();

  const [moreOpen, setMoreOpen] = useState(false);

  useEffect(() => {
    if (!moreOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [moreOpen]);

  const ws = state.settings.workspace;
  const dark = isDarkTheme(normalizeThemeId(state.settings.theme));

  const getLabel = (id: NavTab) =>
    ws.navLabels[id] || (id === 'overview' ? 'Overview' : id === 'ai' ? 'AI' : id);

  const activeLabel = getLabel(activeTab);
  const moreActive = MOBILE_MORE_TABS.includes(activeTab);

  const timerSlotTitle = timer
    ? (
        getExecutionBlocks(state.settings).find((b) => b.id === timer.slot)?.title ||
        timer.slot
      )
        .split('·')[0]
        ?.trim()
    : '';

  return (
    <>
      <header className="hud-header pr-safe-top sticky top-0 z-30 border-b border-line lg:static lg:border-b-0">
        {/* Desktop: clean minimal top bar */}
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

        {/* Mobile & Tablet: ultra-compact single-row sticky top bar (48px) */}
        <div className="flex h-12 items-center justify-between gap-2 bg-surface/95 px-3.5 backdrop-blur-md lg:hidden">
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className="pr-brand min-w-0 truncate text-[16px] font-extrabold tracking-tight text-ink cursor-pointer"
          >
            {ws.appName || 'Productive Registry'}
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            {timer && (
              <button
                type="button"
                onClick={() => {
                  setSelectedDate(timer.dateKey);
                  setActiveTab('today');
                }}
                aria-label={`Active timer: ${formatSecondsTimer(timerElapsedSec)}`}
                className="pr-pill inline-flex h-9 items-center gap-1 border border-line bg-surface-muted px-2.5 font-mono text-[11px] font-semibold tabular-nums text-ink cursor-pointer"
              >
                {timer.running ? (
                  <Pause className="h-3 w-3 text-ink-secondary" aria-hidden="true" />
                ) : (
                  <Play className="h-3 w-3 text-ink-secondary" aria-hidden="true" />
                )}
                <span>{formatSecondsTimer(timerElapsedSec)}</span>
              </button>
            )}

            {onOpenQuickAi && (
              <button
                type="button"
                onClick={onOpenQuickAi}
                aria-label={`Ask ${ws.navLabels.ai || 'AI'}`}
                className="pr-pill inline-flex h-9 w-9 items-center justify-center border border-line bg-surface text-ink-secondary active:scale-95 hover:text-ink cursor-pointer"
              >
                <Sparkles className="h-4 w-4" aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              onClick={() => openQuickLog('lecture')}
              aria-label="Quick Log"
              className="pr-pill inline-flex h-9 items-center gap-1 bg-primary px-3 text-xs font-semibold text-primary-ink active:scale-95 whitespace-nowrap cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={2.5} aria-hidden="true" />
              <span>Log</span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile & Tablet: Fixed Thumb-Zone Bottom Tab Bar */}
      <nav
        aria-label="Mobile navigation"
        className="pr-safe-bottom fixed bottom-0 left-0 right-0 z-40 border-t border-line bg-surface/95 backdrop-blur-md lg:hidden"
      >
        <div className="mx-auto grid max-w-xl grid-cols-5 items-stretch px-1">
          {MOBILE_PRIMARY_TABS.map((id) => {
            const Icon = TAB_ICONS[id];
            const active = activeTab === id;
            const shortLabel = makeShortLabel(getLabel(id));
            return (
              <button
                key={id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => {
                  setMoreOpen(false);
                  setActiveTab(id);
                }}
                className={`flex min-h-[56px] flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[10.5px] leading-none transition-colors active:scale-95 cursor-pointer ${
                  active ? 'font-semibold text-ink' : 'font-medium text-ink-muted'
                }`}
              >
                <span
                  className={`inline-flex h-7 w-11 items-center justify-center rounded-full transition-colors ${
                    active ? 'bg-primary text-primary-ink' : 'bg-transparent'
                  }`}
                >
                  <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                </span>
                <span className="max-w-full truncate whitespace-nowrap">{shortLabel}</span>
              </button>
            );
          })}

          <button
            type="button"
            aria-expanded={moreOpen}
            aria-label="More workspace options"
            onClick={() => setMoreOpen((v) => !v)}
            className={`flex min-h-[56px] flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[10.5px] leading-none transition-colors active:scale-95 cursor-pointer ${
              moreActive || moreOpen ? 'font-semibold text-ink' : 'font-medium text-ink-muted'
            }`}
          >
            <span
              className={`inline-flex h-7 w-11 items-center justify-center rounded-full transition-colors ${
                moreActive || moreOpen ? 'bg-primary text-primary-ink' : 'bg-transparent'
              }`}
            >
              <MoreHorizontal className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
            </span>
            <span className="whitespace-nowrap">More</span>
          </button>
        </div>
      </nav>

      {/* Mobile "More" Bottom Sheet Drawer */}
      {moreOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end bg-black/45 backdrop-blur-[1px] lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="More navigation and actions"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMoreOpen(false);
          }}
        >
          <div className="pr-safe-bottom w-full rounded-t-3xl border-t border-line bg-surface px-4 pt-2.5 pb-4 shadow-2xl animate-soft-in">
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-line-strong" aria-hidden="true" />

            <div className="mb-3 flex items-center justify-between px-1">
              <h2 className="pr-heading-sm text-sm font-bold text-ink">More</h2>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                aria-label="Close menu"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-surface-muted text-ink-secondary hover:text-ink cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {timer && (
              <div className="pr-hero-card mb-3 flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="pr-hero-card-muted truncate text-[11px] font-medium">
                    {timerSlotTitle || 'Active Timer'}
                  </p>
                  <p className="font-mono text-lg font-bold tabular-nums leading-tight">
                    {formatSecondsTimer(timerElapsedSec)}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => (timer.running ? pauseTimer() : startTimer(timer.slot))}
                    className="pr-hero-card-btn inline-flex h-9 items-center gap-1.5 px-3.5 text-xs font-semibold cursor-pointer"
                  >
                    {timer.running ? (
                      <>
                        <Pause className="h-3.5 w-3.5" aria-hidden="true" /> Pause
                      </>
                    ) : (
                      <>
                        <Play className="h-3.5 w-3.5" aria-hidden="true" /> Resume
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedDate(timer.dateKey);
                      setActiveTab('today');
                      setMoreOpen(false);
                    }}
                    className="pr-hero-card-btn-subtle inline-flex h-9 items-center px-3 text-xs font-medium cursor-pointer"
                  >
                    Open
                  </button>
                </div>
              </div>
            )}

            <div className="divide-y divide-line/70 overflow-hidden rounded-2xl border border-line bg-canvas/40">
              {MOBILE_MORE_TABS.map((id) => {
                const Icon = TAB_ICONS[id];
                const active = activeTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    onClick={() => {
                      setActiveTab(id);
                      setMoreOpen(false);
                    }}
                    className={`flex min-h-[50px] w-full items-center justify-between px-4 text-left text-sm transition-colors cursor-pointer ${
                      active
                        ? 'bg-surface-muted font-semibold text-ink'
                        : 'bg-surface font-medium text-ink-secondary hover:bg-surface-muted/60 hover:text-ink'
                    }`}
                  >
                    <span className="inline-flex items-center gap-3">
                      <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                      <span>{getLabel(id)}</span>
                    </span>
                    {active && (
                      <span className="text-[11px] font-medium text-ink-muted">Active</span>
                    )}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  setPlanImportOpen(true);
                }}
                className="flex min-h-[50px] w-full items-center gap-3 bg-surface px-4 text-left text-sm font-medium text-ink-secondary hover:bg-surface-muted/60 hover:text-ink cursor-pointer"
              >
                <Upload className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                <span>Import Plan</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  toggleTheme();
                  setMoreOpen(false);
                }}
                className="flex min-h-[50px] w-full items-center gap-3 bg-surface px-4 text-left text-sm font-medium text-ink-secondary hover:bg-surface-muted/60 hover:text-ink cursor-pointer"
              >
                {dark ? (
                  <Sun className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                ) : (
                  <Moon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                )}
                <span>{dark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
