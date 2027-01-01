import React, { useEffect, useState } from 'react';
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
import { THEMES, isDarkTheme, normalizeThemeId } from '../data/themes';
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
import { HeliumOrb3D } from './HeliumOrb3D';

function openAiEngines(setActiveTab: (tab: NavTab) => void): void {
  try {
    window.sessionStorage.setItem('pr-ai-section', 'openjarvis');
  } catch {
    // Ignore restricted storage
  }
  setActiveTab('ai');
  window.dispatchEvent(new Event('pr-ai-navigate'));
}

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
    setTheme,
    toggleTheme,
    timer,
    timerElapsedSec,
    startTimer,
    pauseTimer,
  } = useStudy();

  const [activeAi, setActiveAi] = useState(() => getActiveAiInfo());

  useEffect(() => {
    const sync = () => setActiveAi(getActiveAiInfo());
    const unsub = subscribeWebEdge(sync);
    window.addEventListener('pr-openjarvis-config-updated', sync);
    window.addEventListener('pr-gemini-status-updated', sync);
    window.addEventListener('pr-gemini-config-updated', sync);
    window.addEventListener('pr-privacy-prefs-updated', sync);
    window.addEventListener('storage', sync);
    return () => {
      unsub();
      window.removeEventListener('pr-openjarvis-config-updated', sync);
      window.removeEventListener('pr-gemini-status-updated', sync);
      window.removeEventListener('pr-gemini-config-updated', sync);
      window.removeEventListener('pr-privacy-prefs-updated', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const ws = state.settings.workspace;
  const activeThemeId = normalizeThemeId(state.settings.theme);
  const dark = isDarkTheme(activeThemeId);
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

  const appDisplayName = ws.appName || 'Productive Registry';
  const monogram = appDisplayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('') || 'PR';

  return (
    <aside
      aria-label="Workspace navigation"
      className="hidden lg:flex lg:w-[248px] lg:shrink-0 lg:flex-col lg:justify-between sticky top-0 h-screen border-r border-line/75 bg-surface/95 px-5 py-7 backdrop-blur-xl"
    >
      <div className="space-y-8">
        {/* Bespoke Monogram & Minimal Wordmark */}
        <button
          type="button"
          onClick={() => setActiveTab('overview')}
          className="group flex w-full items-center gap-3 px-1.5 text-left transition-opacity hover:opacity-90 cursor-pointer"
        >
          <span
            aria-hidden="true"
            className="pr-monogram inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-[11px] font-bold tracking-[0.04em] transition-transform duration-200 group-hover:scale-[1.04]"
          >
            {monogram}
          </span>
          <span className="pr-brand block min-w-0 truncate text-[15px] font-bold tracking-[-0.025em] text-ink">
            {appDisplayName}
          </span>
        </button>

        {/* Quiet Stacked Primary Navigation */}
        <div className="space-y-2.5">
          <button
            type="button"
            onClick={() => {
              setActiveTab('overview');
              window.setTimeout(() => {
                window.dispatchEvent(new Event('pr-focus-helium-head'));
              }, 80);
            }}
            className="pr-hero-card flex w-full items-center gap-2.5 px-3 py-2.5 text-left hover:brightness-110 cursor-pointer"
          >
            <HeliumOrb3D size="sm" tone={activeAi.statusTone} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[12.5px] font-bold tracking-tight">
                Helium Command
              </span>
              <span className="pr-hero-card-muted block truncate text-[10px]">
                {activeAi.provider === 'gemini' && activeAi.ready
                  ? 'Live · runs entire app'
                  : 'Autopilot head · ⌘K'}
              </span>
            </span>
          </button>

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
                className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-[13.5px] transition-all duration-150 whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-surface-muted/85 font-semibold text-ink'
                    : 'font-medium text-ink-muted hover:bg-surface-muted/45 hover:text-ink'
                }`}
              >
                <Icon
                  className={`h-[17px] w-[17px] shrink-0 transition-colors ${
                    active ? 'text-primary' : 'text-ink-muted/80'
                  }`}
                  aria-hidden="true"
                />
                <span className="truncate">{getLabel(id)}</span>
              </button>
            );
          })}
          </nav>
        </div>
      </div>

      <div className="space-y-5">
        {/* Quiet Focus Strip when idle; elevated lacquered Hero Card only while timer runs */}
        {timer ? (
          <div className="pr-hero-card p-4 text-center space-y-2.5">
            <p className="text-[11px] font-medium pr-hero-card-muted truncate">
              {timerSlotTitle || 'Active Timer'}
            </p>
            <p className="font-mono text-2xl font-bold tabular-nums tracking-tight">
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
          </div>
        ) : (
          <div className="rounded-2xl border border-line/60 bg-surface-muted/45 px-4 py-3.5 space-y-2.5">
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-ink-muted">Up next</p>
              <p className="truncate text-[13px] font-semibold text-ink" title={nextBlock?.title}>
                {nextBlockShort}
              </p>
            </div>
            <button
              type="button"
              disabled={!nextBlock}
              onClick={() => {
                if (nextBlock) startTimer(nextBlock.id);
              }}
              className="pr-pill inline-flex w-full items-center justify-center gap-1.5 border border-line/75 bg-surface px-3 py-2 text-xs font-semibold text-ink transition-all hover:border-line-strong hover:bg-primary hover:text-primary-ink cursor-pointer disabled:opacity-50"
            >
              <Play className="h-3 w-3" aria-hidden="true" />
              <span>Start focus</span>
            </button>
          </div>
        )}

        {/* Bottom Utility Links */}
        <div className="space-y-1.5 border-t border-line/70 pt-3">
          <button
            type="button"
            onClick={() => openAiEngines(setActiveTab)}
            title={activeAi.statusHint || activeAi.label}
            className="pr-card flex w-full items-center gap-2.5 bg-surface-muted/45 px-2.5 py-2 text-left hover:border-line-strong cursor-pointer"
          >
            <HeliumOrb3D size="sm" tone={activeAi.statusTone} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[12px] font-semibold text-ink">
                {activeAi.provider === 'gemini' ? 'Gemini Helium' : activeAi.shortLabel}
              </span>
              <span
                className={`block truncate text-[10.5px] font-medium ${
                  activeAi.statusTone === 'ready'
                    ? 'text-recovery'
                    : activeAi.statusTone === 'warning'
                      ? 'text-boards'
                      : 'text-ink-muted'
                }`}
              >
                {activeAi.provider === 'gemini'
                  ? activeAi.ready
                    ? 'Ready · tap for settings'
                    : 'Add key · tap to set up'
                  : 'Tap to switch engine'}
              </span>
            </span>
          </button>

          <div className="flex items-center justify-between gap-2 px-2.5 py-1.5">
            <span className="text-[11px] font-medium text-ink-muted">Theme</span>
            <div className="flex items-center gap-1.5" role="group" aria-label="Quick theme switcher">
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
                    style={{
                      backgroundColor:
                        t.id === 'night'
                          ? '#18140F'
                          : t.id === 'calm'
                            ? '#1B2A41'
                            : t.swatches[1],
                      backgroundImage:
                        t.id === 'calm'
                          ? 'linear-gradient(135deg, #1B2A41 52%, #C9A052 52%)'
                          : undefined,
                      boxShadow:
                        t.id === 'night'
                          ? 'inset 0 0 0 2px #E2BD75'
                          : undefined,
                    }}
                    className={`h-4 w-4 rounded-full transition-all duration-150 cursor-pointer hover:scale-115 ${
                      isActive
                        ? 'scale-110 ring-2 ring-primary ring-offset-2 ring-offset-surface'
                        : 'ring-1 ring-black/15 dark:ring-white/20 opacity-90 hover:opacity-100'
                    }`}
                  />
                );
              })}
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              try {
                window.sessionStorage.setItem('pr-customize-section', 'privacy');
              } catch {
                // Ignore restricted storage
              }
              setActiveTab('customize');
              window.dispatchEvent(new Event('pr-customize-navigate'));
            }}
            className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-[13px] font-medium text-ink-muted transition-colors hover:bg-surface-muted/60 hover:text-ink cursor-pointer"
          >
            <ShieldCheck className="h-[17px] w-[17px] shrink-0" aria-hidden="true" />
            <span className="truncate">Privacy &amp; Security</span>
          </button>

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
                : 'Shift directly to Obsidian Gold dark mode'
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
  const [activeAi, setActiveAi] = useState(() => getActiveAiInfo());
  const [lockEnabled, setLockEnabled] = useState(() => hasAppPasscode());
  const [discreet, setDiscreet] = useState(() => getPrivacyPrefs().discreetMode);

  useEffect(() => {
    const sync = () => setActiveAi(getActiveAiInfo());
    const syncLock = () => setLockEnabled(hasAppPasscode());
    const syncPrefs = () => {
      setDiscreet(getPrivacyPrefs().discreetMode);
      sync();
    };
    const unsub = subscribeWebEdge(sync);
    window.addEventListener('pr-openjarvis-config-updated', sync);
    window.addEventListener('pr-gemini-status-updated', sync);
    window.addEventListener('pr-gemini-config-updated', sync);
    window.addEventListener('pr-privacy-lock-updated', syncLock);
    window.addEventListener('pr-privacy-prefs-updated', syncPrefs);
    window.addEventListener('storage', sync);
    window.addEventListener('storage', syncLock);
    window.addEventListener('storage', syncPrefs);
    return () => {
      unsub();
      window.removeEventListener('pr-openjarvis-config-updated', sync);
      window.removeEventListener('pr-gemini-status-updated', sync);
      window.removeEventListener('pr-gemini-config-updated', sync);
      window.removeEventListener('pr-privacy-lock-updated', syncLock);
      window.removeEventListener('pr-privacy-prefs-updated', syncPrefs);
      window.removeEventListener('storage', sync);
      window.removeEventListener('storage', syncLock);
      window.removeEventListener('storage', syncPrefs);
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
      <header className="hud-header pr-safe-top sticky top-0 z-30 border-b border-line/65 lg:static lg:border-b lg:border-line/55">
        {/* Desktop: calm architectural top bar */}
        <div className="hidden lg:flex h-[68px] max-w-[1360px] mx-auto items-center justify-between gap-6 px-11">
          <div className="flex min-w-0 items-baseline gap-2.5">
            <span className="pr-heading truncate text-[17px] font-semibold text-ink">
              {activeLabel}
            </span>
            {ws.profileTag && (
              <span className="truncate text-xs text-ink-muted">
                · {ws.profileTag}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {timer && (
              <div className="pr-pill inline-flex items-center gap-1.5 border border-line bg-surface px-3.5 py-1.5 text-xs font-mono text-ink shadow-xs">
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

            <button
              type="button"
              onClick={() => window.dispatchEvent(new Event('pr-open-command-palette'))}
              aria-label="Open command palette"
              title="Search commands or ask AI (⌘K)"
              className="pr-pill inline-flex h-9 items-center gap-2 border border-line/80 bg-surface/80 px-3 text-xs text-ink-muted transition-colors hover:border-line-strong hover:text-ink cursor-pointer"
            >
              <Search className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden xl:inline whitespace-nowrap">Search or ask…</span>
              <span className="font-mono text-[10px] opacity-80">⌘K</span>
            </button>

            <button
              type="button"
              onClick={() => updatePrivacyPrefs({ discreetMode: !discreet })}
              aria-pressed={discreet}
              aria-label={discreet ? 'Turn off discreet mode' : 'Turn on discreet mode'}
              title={discreet ? 'Discreet mode on — click to show (Alt+P)' : 'Discreet mode — blur screen (Alt+P)'}
              className={`pr-pill inline-flex h-9 w-9 items-center justify-center transition-colors cursor-pointer ${
                discreet
                  ? 'bg-primary-soft text-primary'
                  : 'text-ink-secondary hover:bg-surface-muted/80 hover:text-ink'
              }`}
            >
              {discreet ? (
                <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>

            {lockEnabled && (
              <button
                type="button"
                onClick={() => window.dispatchEvent(new Event('pr-lock-now'))}
                aria-label="Lock workspace"
                title="Lock workspace"
                className="pr-pill inline-flex h-9 w-9 items-center justify-center text-ink-secondary transition-colors hover:bg-surface-muted/80 hover:text-ink cursor-pointer"
              >
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}

            {onOpenQuickAi && (
              <button
                type="button"
                onClick={onOpenQuickAi}
                aria-label={`Ask ${activeAi.provider === 'gemini' ? 'Gemini Helium' : ws.navLabels.ai || 'AI'} (${activeAi.label})`}
                title={`${activeAi.label} (⌘J)`}
                className="pr-pill inline-flex h-9 items-center gap-2 border border-line/70 bg-surface/85 px-3 text-xs font-medium text-ink transition-all hover:border-line-strong hover:bg-surface cursor-pointer whitespace-nowrap"
              >
                <HeliumOrb3D size="xs" tone={activeAi.statusTone} />
                <span>{activeAi.provider === 'gemini' ? 'Gemini Helium' : `Ask ${ws.navLabels.ai || 'AI'}`}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => openQuickLog('lecture')}
              className="pr-pill inline-flex h-9 items-center gap-1.5 bg-primary px-4.5 text-xs font-semibold text-primary-ink transition-all hover:bg-primary-hover active:scale-[0.985] whitespace-nowrap cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={2.5} aria-hidden="true" />
              <span>Quick Log</span>
            </button>
          </div>
        </div>

        {/* Mobile & Tablet: ultra-compact single-row sticky top bar (56px) */}
        <div className="flex h-14 items-center justify-between gap-2 bg-surface/85 px-4 backdrop-blur-xl lg:hidden">
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className="flex min-w-0 items-center gap-2.5 cursor-pointer"
          >
            <span
              aria-hidden="true"
              className="pr-monogram inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[10px] font-bold tracking-[0.04em]"
            >
              {(ws.appName || 'Productive Registry')
                .split(/\s+/)
                .filter(Boolean)
                .slice(0, 2)
                .map((w) => w[0]?.toUpperCase() || '')
                .join('') || 'PR'}
            </span>
            <span className="pr-brand min-w-0 truncate text-[15.5px] font-bold tracking-[-0.025em] text-ink">
              {ws.appName || 'Productive Registry'}
            </span>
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

            <button
              type="button"
              onClick={() => window.dispatchEvent(new Event('pr-open-command-palette'))}
              aria-label="Search commands"
              className="pr-pill inline-flex h-9 w-9 items-center justify-center border border-line bg-surface text-ink-secondary active:scale-95 hover:text-ink cursor-pointer"
            >
              <Search className="h-4 w-4" aria-hidden="true" />
            </button>

            {onOpenQuickAi && (
              <button
                type="button"
                onClick={onOpenQuickAi}
                aria-label={`Ask ${activeAi.provider === 'gemini' ? 'Gemini Helium' : ws.navLabels.ai || 'AI'}`}
                className="pr-pill relative inline-flex h-9 w-9 items-center justify-center border border-line bg-surface text-ink-secondary active:scale-95 hover:text-ink cursor-pointer"
              >
                <HeliumOrb3D size="xs" tone={activeAi.statusTone} />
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
        className="pr-safe-bottom fixed bottom-0 left-0 right-0 z-40 border-t border-line/70 bg-surface/85 backdrop-blur-xl lg:hidden"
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
                const subtitle =
                  id === 'ai'
                    ? 'Gemini Helium, YouTube, Notes & Engines'
                    : id === 'customize'
                      ? 'Themes, 3D depth, tracks & setup'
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
                    className={`flex min-h-[56px] w-full items-center justify-between px-4 py-2 text-left transition-colors cursor-pointer ${
                      active
                        ? 'bg-surface-muted font-semibold text-ink'
                        : 'bg-surface font-medium text-ink-secondary hover:bg-surface-muted/60 hover:text-ink'
                    }`}
                  >
                    <span className="inline-flex items-center gap-3 min-w-0">
                      <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                      <span className="min-w-0">
                        <span className="block text-sm leading-tight">{getLabel(id)}</span>
                        <span className="block text-[11px] font-normal text-ink-muted truncate">
                          {subtitle}
                        </span>
                      </span>
                    </span>
                    {active && (
                      <span className="shrink-0 text-[11px] font-medium text-ink-muted">Active</span>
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
                  updatePrivacyPrefs({ discreetMode: !discreet });
                  setMoreOpen(false);
                }}
                className="flex min-h-[50px] w-full items-center gap-3 bg-surface px-4 text-left text-sm font-medium text-ink-secondary hover:bg-surface-muted/60 hover:text-ink cursor-pointer"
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
                onClick={() => {
                  setMoreOpen(false);
                  try {
                    window.sessionStorage.setItem('pr-customize-section', 'privacy');
                  } catch {
                    // Ignore restricted storage
                  }
                  setActiveTab('customize');
                  window.dispatchEvent(new Event('pr-customize-navigate'));
                }}
                className="flex min-h-[50px] w-full items-center gap-3 bg-surface px-4 text-left text-sm font-medium text-ink-secondary hover:bg-surface-muted/60 hover:text-ink cursor-pointer"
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
