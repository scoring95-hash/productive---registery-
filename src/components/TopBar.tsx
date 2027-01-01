import React, { useEffect, useRef, useState } from 'react';
import {
  Brain,
  CalendarCheck,
  ClipboardCheck,
  Eye,
  EyeOff,
  LayoutGrid,
  Lock,
  Map,
  Moon,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import { NavTab } from '../types/study';
import { useStudy } from '../context/StudyContext';
import {
  SURFACE_FINISHES,
  SurfaceFinish,
  THEMES,
  isDarkTheme,
  loadSurfaceFinish,
  normalizeThemeId,
  saveSurfaceFinish,
} from '../data/themes';
import {
  formatSecondsTimer,
  getBlockLog,
  getExecutionBlocks,
} from '../utils/storage';
import { getActiveAiInfo } from '../utils/localCatchUp';
import { subscribeWebEdge } from '../utils/webEdgeAI';
import {
  getPrivacyPrefs,
  hasAppPasscode,
  updatePrivacyPrefs,
} from '../utils/privacyCrypto';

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

function getSwatchStyle(themeId: string, fallback: string): React.CSSProperties {
  if (themeId === 'night') {
    return { backgroundColor: '#12100C', boxShadow: 'inset 0 0 0 2px #DFBE7A' };
  }
  if (themeId === 'magenta') {
    return { backgroundColor: '#0E1624', boxShadow: 'inset 0 0 0 2px #CBD9F0' };
  }
  if (themeId === 'lime') {
    return { backgroundColor: '#0E1B14', boxShadow: 'inset 0 0 0 2px #DFBE7A' };
  }
  if (themeId === 'calm') {
    return { backgroundColor: '#9C722F' };
  }
  return { backgroundColor: fallback };
}

export function TopBar({ onOpenQuickAi }: { onOpenQuickAi?: () => void }) {
  const {
    state,
    activeLog,
    activeTab,
    setActiveTab,
    setSelectedDate,
    setTheme,
    setPlanImportOpen,
    openQuickLog,
    toggleTheme,
    timer,
    timerElapsedSec,
    startTimer,
    pauseTimer,
  } = useStudy();

  const [moreOpen, setMoreOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [finish, setFinish] = useState<SurfaceFinish>(() => loadSurfaceFinish());
  const [activeAi, setActiveAi] = useState(() => getActiveAiInfo());
  const [lockEnabled, setLockEnabled] = useState(() => hasAppPasscode());
  const [discreet, setDiscreet] = useState(() => getPrivacyPrefs().discreetMode);
  const menuWrapRef = useRef<HTMLDivElement | null>(null);
  const menuBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const sync = () => setActiveAi(getActiveAiInfo());
    const syncLock = () => setLockEnabled(hasAppPasscode());
    const syncPrefs = () => setDiscreet(getPrivacyPrefs().discreetMode);
    const syncFinish = () => setFinish(loadSurfaceFinish());
    const unsub = subscribeWebEdge(sync);
    window.addEventListener('pr-openjarvis-config-updated', sync);
    window.addEventListener('pr-privacy-lock-updated', syncLock);
    window.addEventListener('pr-privacy-prefs-updated', syncPrefs);
    window.addEventListener('pr-finish-updated', syncFinish);
    window.addEventListener('storage', sync);
    window.addEventListener('storage', syncLock);
    window.addEventListener('storage', syncPrefs);
    window.addEventListener('storage', syncFinish);
    return () => {
      unsub();
      window.removeEventListener('pr-openjarvis-config-updated', sync);
      window.removeEventListener('pr-privacy-lock-updated', syncLock);
      window.removeEventListener('pr-privacy-prefs-updated', syncPrefs);
      window.removeEventListener('pr-finish-updated', syncFinish);
      window.removeEventListener('storage', sync);
      window.removeEventListener('storage', syncLock);
      window.removeEventListener('storage', syncPrefs);
      window.removeEventListener('storage', syncFinish);
    };
  }, []);

  useEffect(() => {
    if (!moreOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMoreOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [moreOpen]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        menuBtnRef.current?.focus();
      }
    };
    const onPointerDown = (e: MouseEvent) => {
      if (menuWrapRef.current && !menuWrapRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [menuOpen]);

  const ws = state.settings.workspace;
  const activeThemeId = normalizeThemeId(state.settings.theme);
  const dark = isDarkTheme(activeThemeId);
  const allBlocks = getExecutionBlocks(state.settings);

  const getLabel = (id: NavTab) =>
    ws.navLabels[id] || (id === 'overview' ? 'Overview' : id === 'ai' ? 'AI' : id);

  const appDisplayName = ws.appName || 'Productive Registry';
  const monogram =
    appDisplayName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() || '')
      .join('') || 'PR';

  const moreActive = MOBILE_MORE_TABS.includes(activeTab);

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

  const handleOpenPrivacy = () => {
    setMenuOpen(false);
    setMoreOpen(false);
    try {
      window.sessionStorage.setItem('pr-customize-section', 'privacy');
    } catch {
      // Ignore restricted storage
    }
    setActiveTab('customize');
    window.dispatchEvent(new Event('pr-customize-navigate'));
  };

  return (
    <>
      <header className="pr-floating-nav-wrap pr-safe-top px-3 pt-2.5 sm:px-6 lg:px-8 lg:pt-3.5">
        {/* Desktop: Single-Row Floating Glass Navigation Capsule */}
        <div className="pr-floating-nav mx-auto hidden h-[60px] max-w-[1380px] items-center justify-between gap-3 rounded-2xl px-3.5 lg:flex xl:px-4">
          {/* Left: Monogram & Editorial Wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className="group flex min-w-0 shrink-0 items-center gap-2.5 pr-1 text-left transition-opacity hover:opacity-90 cursor-pointer"
          >
            <span
              aria-hidden="true"
              className="pr-monogram inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] text-[11px] font-bold tracking-[0.06em] transition-transform duration-200 group-hover:scale-[1.04]"
            >
              {monogram}
            </span>
            <span className="pr-brand hidden min-w-0 max-w-[155px] truncate text-[16px] font-semibold text-ink xl:block">
              {appDisplayName}
            </span>
          </button>

          {/* Center: Recessed Pill Navigation Dock */}
          <nav
            aria-label="Primary"
            className="flex min-w-0 items-center gap-0.5 rounded-full border border-line/65 bg-surface-muted/65 p-1"
          >
            {PRIMARY_TABS.map((id) => {
              const Icon = TAB_ICONS[id];
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setActiveTab(id)}
                  className={`pr-pill inline-flex h-8 items-center gap-1.5 px-3 text-[12.5px] whitespace-nowrap cursor-pointer xl:px-3.5 ${
                    active
                      ? 'bg-surface font-semibold text-ink shadow-xs ring-1 ring-primary/40'
                      : 'font-medium text-ink-secondary hover:bg-surface/45 hover:text-ink'
                  }`}
                >
                  <Icon
                    className={`h-[14px] w-[14px] shrink-0 transition-colors ${
                      active ? 'text-primary' : 'text-ink-muted'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="hidden max-w-[140px] truncate 2xl:inline">{getLabel(id)}</span>
                  <span className="max-w-[120px] truncate 2xl:hidden">
                    {getLabel(id).split('&')[0]?.trim() || getLabel(id)}
                  </span>
                </button>
              );
            })}
          </nav>

          {/* Right: Focused Action Cluster + Atelier Preferences Popover */}
          <div className="flex shrink-0 items-center gap-1.5">
            {timer && (
              <div className="pr-pill inline-flex h-9 items-center gap-1.5 border border-primary/40 bg-primary-soft px-3 text-xs font-mono text-ink">
                <span className="h-1.5 w-1.5 rounded-full bg-primary" aria-hidden="true" />
                <button
                  type="button"
                  onClick={() => {
                    setSelectedDate(timer.dateKey);
                    setActiveTab('today');
                  }}
                  className="inline-flex items-center gap-1.5 font-semibold tabular-nums cursor-pointer hover:underline"
                >
                  <span className="hidden max-w-[80px] truncate font-sans font-medium text-ink-secondary 2xl:inline">
                    {timerSlotTitle}
                  </span>
                  <span>{formatSecondsTimer(timerElapsedSec)}</span>
                </button>
                <button
                  type="button"
                  onClick={() => (timer.running ? pauseTimer() : startTimer(timer.slot))}
                  aria-label={timer.running ? 'Pause active timer' : 'Resume active timer'}
                  className="rounded-full p-0.5 text-ink-secondary hover:bg-surface/60 hover:text-ink cursor-pointer"
                >
                  {timer.running ? (
                    <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => window.dispatchEvent(new Event('pr-open-command-palette'))}
              aria-label="Open command palette"
              title="Search or ask AI (⌘K)"
              className="pr-pill inline-flex h-9 items-center gap-1.5 border border-line/80 bg-surface/60 px-2.5 text-xs text-ink-secondary hover:border-line-strong hover:text-ink cursor-pointer xl:px-3"
            >
              <Search className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden whitespace-nowrap 2xl:inline">Search…</span>
              <span className="hidden font-mono text-[10px] text-ink-muted xl:inline">⌘K</span>
            </button>

            {onOpenQuickAi && (
              <button
                type="button"
                onClick={onOpenQuickAi}
                aria-label={`Ask ${ws.navLabels.ai || 'AI'} (${activeAi.shortLabel})`}
                title={`Ask ${ws.navLabels.ai || 'AI'} · ${activeAi.shortLabel} (⌘J)`}
                className="pr-pill inline-flex h-9 items-center gap-1.5 border border-line/80 bg-surface/60 px-2.5 text-xs font-medium text-ink-secondary hover:border-primary/45 hover:text-ink cursor-pointer whitespace-nowrap xl:px-3"
              >
                <Sparkles className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                <span className="hidden xl:inline">Ask {ws.navLabels.ai || 'AI'}</span>
                {activeAi.provider !== 'local-coach' && activeAi.ready && (
                  <span className="h-1.5 w-1.5 rounded-full bg-recovery" aria-hidden="true" />
                )}
              </button>
            )}

            <button
              type="button"
              onClick={() => openQuickLog('lecture')}
              className="pr-pill inline-flex h-9 items-center gap-1.5 bg-primary px-3.5 text-xs font-semibold text-primary-ink hover:bg-primary-hover whitespace-nowrap cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={2.5} aria-hidden="true" />
              <span className="hidden xl:inline">Quick Log</span>
              <span className="xl:hidden">Log</span>
            </button>

            {/* Appearance & Workspace Controls Popover */}
            <div ref={menuWrapRef} className="relative">
              <button
                ref={menuBtnRef}
                type="button"
                aria-expanded={menuOpen}
                aria-haspopup="menu"
                aria-label="Appearance and workspace controls"
                title="Themes, finish, privacy & customize"
                onClick={() => setMenuOpen((v) => !v)}
                className={`pr-pill inline-flex h-9 w-9 items-center justify-center border transition-colors cursor-pointer ${
                  menuOpen || activeTab === 'customize'
                    ? 'border-primary/50 bg-primary-soft text-primary'
                    : 'border-line/80 bg-surface/60 text-ink-secondary hover:border-line-strong hover:text-ink'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              </button>

              {menuOpen && (
                <div
                  role="menu"
                  aria-label="Appearance and workspace controls"
                  className="pr-popover-menu absolute right-0 top-[calc(100%+10px)] z-50 w-[296px] rounded-2xl p-3.5 space-y-3.5"
                >
                  {/* Up Next / Active Focus Block */}
                  {!timer && nextBlock && (
                    <div className="flex items-center justify-between gap-2.5 rounded-xl border border-line/70 bg-surface-muted/55 px-3 py-2.5">
                      <div className="min-w-0">
                        <p className="text-[10.5px] font-medium text-ink-muted">Up next</p>
                        <p className="truncate text-xs font-semibold text-ink" title={nextBlock.title}>
                          {nextBlockShort}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          startTimer(nextBlock.id);
                          setMenuOpen(false);
                        }}
                        className="pr-pill shrink-0 inline-flex items-center gap-1 bg-primary px-3 py-1.5 text-[11px] font-semibold text-primary-ink hover:bg-primary-hover cursor-pointer"
                      >
                        <Play className="h-3 w-3" aria-hidden="true" />
                        <span>Focus</span>
                      </button>
                    </div>
                  )}

                  {/* Editions (Themes) */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between px-0.5">
                      <span className="text-[11px] font-semibold text-ink">Edition</span>
                      <span className="text-[11px] text-ink-muted">
                        {THEMES.find((t) => t.id === activeThemeId)?.name}
                      </span>
                    </div>
                    <div className="grid grid-cols-6 gap-2 px-0.5" role="group" aria-label="Choose edition">
                      {THEMES.map((t) => {
                        const isActive = t.id === activeThemeId;
                        return (
                          <button
                            key={t.id}
                            type="button"
                            aria-label={`Switch to ${t.name}`}
                            aria-pressed={isActive}
                            title={t.name}
                            onClick={() => setTheme(t.id)}
                            style={getSwatchStyle(t.id, t.swatches[1])}
                            className={`h-7 w-7 rounded-full transition-transform cursor-pointer hover:scale-110 ${
                              isActive
                                ? 'scale-105 ring-2 ring-primary ring-offset-2 ring-offset-surface'
                                : 'ring-1 ring-black/15 dark:ring-white/20 opacity-90 hover:opacity-100'
                            }`}
                          />
                        );
                      })}
                    </div>
                  </div>

                  {/* Surface Finish */}
                  <div className="space-y-2 border-t border-line/65 pt-3">
                    <span className="block px-0.5 text-[11px] font-semibold text-ink">
                      Surface finish
                    </span>
                    <div className="grid grid-cols-3 gap-1 rounded-xl bg-surface-muted/70 p-1">
                      {SURFACE_FINISHES.map((sf) => {
                        const active = finish === sf.id;
                        return (
                          <button
                            key={sf.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() => {
                              saveSurfaceFinish(sf.id);
                              setFinish(sf.id);
                            }}
                            className={`rounded-lg px-2 py-1.5 text-[11px] transition-all cursor-pointer whitespace-nowrap ${
                              active
                                ? 'bg-surface font-semibold text-ink shadow-xs ring-1 ring-primary/35'
                                : 'font-medium text-ink-muted hover:text-ink'
                            }`}
                          >
                            {sf.id === 'porcelain'
                              ? 'Sculpted'
                              : sf.id === 'hairline'
                                ? 'Hairline'
                                : 'Glass'}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Quick Workspace Actions */}
                  <div className="space-y-0.5 border-t border-line/65 pt-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        toggleTheme();
                      }}
                      className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs font-medium text-ink-secondary hover:bg-surface-muted/70 hover:text-ink cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2.5">
                        {dark ? (
                          <Sun className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                        ) : (
                          <Moon className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                        )}
                        <span>{dark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}</span>
                      </span>
                      <span className="font-mono text-[10px] text-ink-muted">
                        {dark ? 'Pearl' : 'Obsidian'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        updatePrivacyPrefs({ discreetMode: !discreet });
                        setMenuOpen(false);
                      }}
                      className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs font-medium text-ink-secondary hover:bg-surface-muted/70 hover:text-ink cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2.5">
                        {discreet ? (
                          <EyeOff className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                        ) : (
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>{discreet ? 'Discreet Mode On' : 'Discreet Mode'}</span>
                      </span>
                      <span className="font-mono text-[10px] text-ink-muted">Alt+P</span>
                    </button>

                    {lockEnabled && (
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          window.dispatchEvent(new Event('pr-lock-now'));
                        }}
                        className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-medium text-ink-secondary hover:bg-surface-muted/70 hover:text-ink cursor-pointer"
                      >
                        <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Lock Workspace</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={handleOpenPrivacy}
                      className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-xs font-medium text-ink-secondary hover:bg-surface-muted/70 hover:text-ink cursor-pointer"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Privacy &amp; Security</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        setActiveTab('customize');
                      }}
                      className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs font-medium text-ink-secondary hover:bg-surface-muted/70 hover:text-ink cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-2.5">
                        <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{getLabel('customize')}</span>
                      </span>
                      <span className="font-mono text-[10px] text-ink-muted">Alt+7</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Mobile & Tablet: Compact Floating Top Capsule */}
        <div className="pr-floating-nav mx-auto flex h-13 items-center justify-between gap-2 rounded-2xl px-3 lg:hidden">
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className="flex min-w-0 items-center gap-2.5 cursor-pointer"
          >
            <span
              aria-hidden="true"
              className="pr-monogram inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[9px] text-[10px] font-bold tracking-[0.06em]"
            >
              {monogram}
            </span>
            <span className="pr-brand min-w-0 truncate text-[15.5px] font-semibold text-ink">
              {appDisplayName}
            </span>
          </button>

          <div className="flex shrink-0 items-center gap-1.5">
            {timer && (
              <button
                type="button"
                onClick={() => {
                  setSelectedDate(timer.dateKey);
                  setActiveTab('today');
                }}
                aria-label={`Active timer: ${formatSecondsTimer(timerElapsedSec)}`}
                className="pr-pill inline-flex h-9 items-center gap-1 border border-primary/40 bg-primary-soft px-2.5 font-mono text-[11px] font-semibold tabular-nums text-ink cursor-pointer"
              >
                {timer.running ? (
                  <Pause className="h-3 w-3 text-primary" aria-hidden="true" />
                ) : (
                  <Play className="h-3 w-3 text-primary" aria-hidden="true" />
                )}
                <span>{formatSecondsTimer(timerElapsedSec)}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => window.dispatchEvent(new Event('pr-open-command-palette'))}
              aria-label="Search commands"
              className="pr-pill inline-flex h-9 w-9 items-center justify-center border border-line bg-surface/65 text-ink-secondary hover:text-ink cursor-pointer"
            >
              <Search className="h-4 w-4" aria-hidden="true" />
            </button>

            {onOpenQuickAi && (
              <button
                type="button"
                onClick={onOpenQuickAi}
                aria-label={`Ask ${ws.navLabels.ai || 'AI'}`}
                className="pr-pill inline-flex h-9 w-9 items-center justify-center border border-line bg-surface/65 text-primary hover:border-primary/45 cursor-pointer"
              >
                <Sparkles className="h-4 w-4" aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              onClick={() => openQuickLog('lecture')}
              aria-label="Quick Log"
              className="pr-pill inline-flex h-9 items-center gap-1 bg-primary px-3 text-xs font-semibold text-primary-ink whitespace-nowrap cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={2.5} aria-hidden="true" />
              <span>Log</span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile & Tablet: Floating Inset Glass Bottom Dock */}
      <div className="pr-safe-bottom pointer-events-none fixed bottom-0 left-0 right-0 z-40 px-3 pb-2.5 lg:hidden">
        <nav
          aria-label="Mobile navigation"
          className="pr-bottom-dock pointer-events-auto mx-auto grid max-w-md grid-cols-5 items-stretch rounded-2xl p-1"
        >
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
                className={`flex min-h-[52px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[10.5px] leading-none transition-colors cursor-pointer ${
                  active ? 'font-semibold text-ink' : 'font-medium text-ink-muted hover:text-ink'
                }`}
              >
                <span
                  className={`inline-flex h-7 w-10 items-center justify-center rounded-full transition-colors ${
                    active ? 'bg-primary text-primary-ink' : 'bg-transparent'
                  }`}
                >
                  <Icon className="h-[17px] w-[17px] shrink-0" aria-hidden="true" />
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
            className={`flex min-h-[52px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[10.5px] leading-none transition-colors cursor-pointer ${
              moreActive || moreOpen
                ? 'font-semibold text-ink'
                : 'font-medium text-ink-muted hover:text-ink'
            }`}
          >
            <span
              className={`inline-flex h-7 w-10 items-center justify-center rounded-full transition-colors ${
                moreActive || moreOpen ? 'bg-primary text-primary-ink' : 'bg-transparent'
              }`}
            >
              <MoreHorizontal className="h-[17px] w-[17px] shrink-0" aria-hidden="true" />
            </span>
            <span className="whitespace-nowrap">More</span>
          </button>
        </nav>
      </div>

      {/* Mobile "More" Bottom Sheet Drawer */}
      {moreOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end bg-black/55 backdrop-blur-xs lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="More navigation and actions"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMoreOpen(false);
          }}
        >
          <div className="pr-safe-bottom w-full rounded-t-[24px] border-t border-line-strong bg-surface px-4 pb-4 pt-2.5 shadow-2xl animate-soft-in">
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-line-strong" aria-hidden="true" />

            <div className="mb-3 flex items-center justify-between px-1">
              <h2 className="pr-heading text-lg font-semibold text-ink">Workspace</h2>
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
                <div className="flex shrink-0 items-center gap-1.5">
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

            {/* Quick Edition Swatches */}
            <div className="mb-3 rounded-2xl border border-line/80 bg-surface-muted/45 p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-ink">Edition</span>
                <span className="text-[11px] text-ink-muted">
                  {THEMES.find((t) => t.id === activeThemeId)?.name}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                {THEMES.map((t) => {
                  const isActive = t.id === activeThemeId;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      aria-label={`Switch to ${t.name}`}
                      aria-pressed={isActive}
                      title={t.name}
                      onClick={() => setTheme(t.id)}
                      style={getSwatchStyle(t.id, t.swatches[1])}
                      className={`h-7 w-7 rounded-full transition-transform cursor-pointer ${
                        isActive
                          ? 'scale-110 ring-2 ring-primary ring-offset-2 ring-offset-surface'
                          : 'ring-1 ring-black/15 dark:ring-white/20 opacity-90'
                      }`}
                    />
                  );
                })}
              </div>
            </div>

            <div className="divide-y divide-line/70 overflow-hidden rounded-2xl border border-line bg-canvas/40">
              {MOBILE_MORE_TABS.map((id) => {
                const Icon = TAB_ICONS[id];
                const active = activeTab === id;
                const subtitle =
                  id === 'ai'
                    ? 'Assistant, YouTube, Notes & Local AI'
                    : id === 'customize'
                      ? 'Editions, tracks & setup card'
                      : 'Active recall practice';
                return (
                  <button
                    key={id}
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    onClick={() => {
                      setActiveTab(id);
                      setMoreOpen(false);
                    }}
                    className={`flex min-h-[54px] w-full items-center justify-between px-4 py-2 text-left transition-colors cursor-pointer ${
                      active
                        ? 'bg-primary-soft font-semibold text-ink'
                        : 'bg-surface font-medium text-ink-secondary hover:bg-surface-muted/60 hover:text-ink'
                    }`}
                  >
                    <span className="inline-flex min-w-0 items-center gap-3">
                      <Icon
                        className={`h-[18px] w-[18px] shrink-0 ${active ? 'text-primary' : ''}`}
                        aria-hidden="true"
                      />
                      <span className="min-w-0">
                        <span className="block text-sm leading-tight">{getLabel(id)}</span>
                        <span className="block truncate text-[11px] font-normal text-ink-muted">
                          {subtitle}
                        </span>
                      </span>
                    </span>
                    {active && (
                      <span className="shrink-0 text-[11px] font-semibold text-primary">Active</span>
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
                className="flex min-h-[48px] w-full items-center gap-3 bg-surface px-4 text-left text-sm font-medium text-ink-secondary hover:bg-surface-muted/60 hover:text-ink cursor-pointer"
              >
                <Upload className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                <span>Import Plan</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  updatePrivacyPrefs({ discreetMode: !discreet });
                  setMoreOpen(false);
                }}
                className="flex min-h-[48px] w-full items-center gap-3 bg-surface px-4 text-left text-sm font-medium text-ink-secondary hover:bg-surface-muted/60 hover:text-ink cursor-pointer"
              >
                {discreet ? (
                  <EyeOff className="h-[18px] w-[18px] shrink-0 text-primary" aria-hidden="true" />
                ) : (
                  <Eye className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                )}
                <span>{discreet ? 'Turn Off Discreet Mode' : 'Discreet Mode (Blur Screen)'}</span>
              </button>

              <button
                type="button"
                onClick={handleOpenPrivacy}
                className="flex min-h-[48px] w-full items-center gap-3 bg-surface px-4 text-left text-sm font-medium text-ink-secondary hover:bg-surface-muted/60 hover:text-ink cursor-pointer"
              >
                <ShieldCheck className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                <span>Privacy &amp; Security</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  toggleTheme();
                  setMoreOpen(false);
                }}
                className="flex min-h-[48px] w-full items-center gap-3 bg-surface px-4 text-left text-sm font-medium text-ink-secondary hover:bg-surface-muted/60 hover:text-ink cursor-pointer"
              >
                {dark ? (
                  <Sun className="h-[18px] w-[18px] shrink-0 text-primary" aria-hidden="true" />
                ) : (
                  <Moon className="h-[18px] w-[18px] shrink-0 text-primary" aria-hidden="true" />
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
