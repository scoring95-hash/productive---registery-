import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Brain,
  Check,
  Cpu,
  Palette,
  CalendarCheck,
  ClipboardCheck,
  Eye,
  EyeOff,
  LayoutGrid,
  Lock,
  Map,
  Moon,
  Menu,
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
  Youtube,
} from 'lucide-react';
import { NavTab } from '../types/study';
import { useStudy, useTimerElapsedSec } from '../context/StudyContext';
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

const PRIMARY_TABS: NavTab[] = ['overview', 'today', 'syllabus', 'tests', 'grill'];
const MOBILE_DRAWER_TABS: NavTab[] = ['overview', 'today', 'syllabus', 'tests', 'grill', 'customize'];

type AssistantSection = 'youtube' | 'notebooklm' | 'openjarvis';

const ASSISTANT_TOOLS: Array<{
  section: AssistantSection;
  label: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    section: 'youtube',
    label: 'YouTube study room',
    subtitle: 'Watch, summarize & make recall cards',
    icon: Youtube,
  },
  {
    section: 'notebooklm',
    label: 'Notebook',
    subtitle: 'Notes, sources & study guides',
    icon: BookOpen,
  },
  {
    section: 'openjarvis',
    label: 'Assistant Setup',
    subtitle: 'Server AI, on-device AI & API key',
    icon: Cpu,
  },
];

function openAssistantSection(
  section: AssistantSection,
  setActiveTab: (tab: NavTab) => void
) {
  try {
    window.sessionStorage.setItem('pr-ai-section', section);
  } catch {
    // Ignore restricted storage; the navigate event still opens Assistant.
  }
  setActiveTab('ai');
  window.dispatchEvent(new Event('pr-ai-navigate'));
}

const TAB_ICONS: Record<NavTab, React.ComponentType<{ className?: string }>> = {
  overview: LayoutGrid,
  today: CalendarCheck,
  syllabus: Map,
  tests: ClipboardCheck,
  grill: Brain,
  ai: Sparkles,
  customize: SlidersHorizontal,
};

/**
 * Leaf clock displays: useTimerElapsedSec ticks locally, so only these
 * small components re-render each second — not SidebarNav/TopBar or any
 * other context consumer.
 */
function TimerElapsedText() {
  const timerElapsedSec = useTimerElapsedSec();
  return <>{formatSecondsTimer(timerElapsedSec)}</>;
}

function MobileTimerButton({
  running,
  onOpen,
}: {
  running: boolean;
  onOpen: () => void;
}) {
  const timerElapsedSec = useTimerElapsedSec();
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`Open Focus Mode. Active timer: ${formatSecondsTimer(timerElapsedSec)}`}
      className="pr-pill inline-flex h-9 items-center gap-1 border border-line bg-surface-muted px-2.5 font-mono text-[11px] font-semibold tabular-nums text-ink cursor-pointer"
    >
      {running ? (
        <Pause className="h-3 w-3 text-ink-secondary" aria-hidden="true" />
      ) : (
        <Play className="h-3 w-3 text-ink-secondary" aria-hidden="true" />
      )}
      <span>{formatSecondsTimer(timerElapsedSec)}</span>
    </button>
  );
}

export function SidebarNav() {
  const {
    state,
    activeLog,
    activeTab,
    setActiveTab,
    setTheme,
    toggleTheme,
    timer,
    startTimer,
    pauseTimer,
    openFocusMode,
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

  const getLabel = (id: NavTab) => {
    const label = ws.navLabels[id];
    if (id === 'ai' && (!label || label.trim().toLowerCase() === 'ai')) return 'Assistant';
    return label || (id === 'overview' ? 'Overview' : id);
  };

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
      className="pr-ios-sidebar pr-sidebar hidden lg:flex lg:w-[248px] lg:shrink-0 lg:flex-col lg:justify-between gap-5 sticky top-0 h-dvh overflow-y-auto overscroll-contain pr-scroll-subtle border-r border-line/75 bg-surface/95 px-5 py-7 backdrop-blur-xl"
    >
      <div className="pr-sidebar-top shrink-0 space-y-8">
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
            onClick={() => setActiveTab('ai')}
            aria-current={activeTab === 'ai' ? 'page' : undefined}
            title={activeAi.statusHint || activeAi.label}
            className={`pr-hero-card flex w-full items-center gap-2.5 px-3 py-2.5 text-left hover:brightness-110 cursor-pointer ${
              activeTab === 'ai' ? 'ring-2 ring-primary/50' : ''
            }`}
          >
            <HeliumOrb3D size="sm" tone={activeAi.statusTone} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[12.5px] font-bold tracking-tight">
                Personal Assistant
              </span>
              <span className="pr-hero-card-muted block truncate text-[10px]">
                {activeAi.provider === 'gemini' && activeAi.ready ? 'Live · runs entire app' : 'Autopilot head · ⌘K'}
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

          <nav aria-label="Assistant tools" className="space-y-1 pt-2">
            <p className="px-3.5 pb-1 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
              Assistant tools
            </p>
            {ASSISTANT_TOOLS.map((tool) => {
              const Icon = tool.icon;
              return (
                <button
                  key={tool.section}
                  type="button"
                  onClick={() => openAssistantSection(tool.section, setActiveTab)}
                  className="flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3.5 py-2 text-left text-[13.5px] font-medium text-ink-muted transition-colors hover:bg-surface-muted/45 hover:text-ink cursor-pointer"
                >
                  <Icon className="h-[17px] w-[17px] shrink-0 text-ink-muted/80" aria-hidden="true" />
                  <span className="min-w-0">
                    <span className="block truncate">{tool.label}</span>
                    <span className="block truncate text-[11px] font-normal text-ink-muted">
                      {tool.subtitle}
                    </span>
                  </span>
                </button>
              );
            })}
          </nav>
        </div>
      </div>

      <div className="pr-sidebar-bottom shrink-0 space-y-5">
        {/* Quiet Focus Strip when idle; elevated lacquered Hero Card only while timer runs */}
        {timer ? (
          <div className="pr-hero-card p-4 text-center space-y-2.5">
            <p className="text-[11px] font-medium pr-hero-card-muted truncate">
              {timerSlotTitle || 'Active Timer'}
            </p>
            <p className="font-mono text-2xl font-bold tabular-nums tracking-tight">
              <TimerElapsedText />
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
                onClick={() => openFocusMode()}
                className="pr-hero-card-btn-subtle inline-flex items-center justify-center px-2.5 py-1.5 text-xs font-medium cursor-pointer"
              >
                Focus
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
                if (!nextBlock) return;
                startTimer(nextBlock.id);
                openFocusMode();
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
          <section aria-label="Theme" className="pr-theme-widget">
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-2">
                <span className="pr-theme-widget__icon"><Palette className="h-3.5 w-3.5" aria-hidden="true" /></span>
                <div className="min-w-0">
                  <p className="text-[12px] font-semibold leading-tight text-ink">Theme</p>
                  <p className="truncate text-[11px] leading-tight text-ink-muted">{THEMES.find((t) => t.id === activeThemeId)?.name}</p>
                </div>
              </div>
              <span className="pr-theme-widget__mode">{dark ? 'Dark' : 'Light'}</span>
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2" role="group" aria-label="Quick theme switcher">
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
                    className={`pr-theme-tile ${isActive ? 'is-active' : ''}`}
                    style={{ background: `linear-gradient(145deg, ${t.preview.canvas}, ${t.preview.surface})`, borderColor: t.preview.border }}
                  >
                    <span className="pr-theme-tile__hero" style={{ background: `linear-gradient(135deg, ${t.preview.hero}, ${t.preview.heroEnd})` }} />
                    <span className="pr-theme-tile__line" style={{ background: t.preview.primary }} />
                    <span className="pr-theme-tile__line is-short" style={{ background: t.preview.accent }} />
                    {isActive && <span className="pr-theme-tile__check"><Check className="h-3 w-3" aria-hidden="true" /></span>}
                  </button>
                );
              })}
            </div>
          </section>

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

export function TopBar(_props: { onOpenQuickAi?: () => void }) {
  // Quick-ask stays on ⌘J / command palette; the top bar no longer
  // repeats an assistant prompt next to the sidebar entry.
  const {
    state,
    activeTab,
    setActiveTab,
    setPlanImportOpen,
    openQuickLog,
    toggleTheme,
    timer,
    startTimer,
    pauseTimer,
    openFocusMode,
  } = useStudy();

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [activeAi, setActiveAi] = useState(() => getActiveAiInfo());
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const restoreFocusRef = useRef(true);
  const [lockEnabled, setLockEnabled] = useState(() => hasAppPasscode());
  const [discreet, setDiscreet] = useState(() => getPrivacyPrefs().discreetMode);

  useEffect(() => {
    const syncLock = () => setLockEnabled(hasAppPasscode());
    const syncPrefs = () => {
      setDiscreet(getPrivacyPrefs().discreetMode);
    };
    window.addEventListener('pr-privacy-lock-updated', syncLock);
    window.addEventListener('pr-privacy-prefs-updated', syncPrefs);
    window.addEventListener('storage', syncLock);
    window.addEventListener('storage', syncPrefs);
    return () => {
      window.removeEventListener('pr-privacy-lock-updated', syncLock);
      window.removeEventListener('pr-privacy-prefs-updated', syncPrefs);
      window.removeEventListener('storage', syncLock);
      window.removeEventListener('storage', syncPrefs);
    };
  }, []);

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

  const closeDrawer = (restoreFocus = true) => {
    restoreFocusRef.current = restoreFocus;
    setDrawerOpen(false);
  };

  const selectTab = (id: NavTab) => {
    closeDrawer(false);
    setActiveTab(id);
    window.requestAnimationFrame(() => {
      document.getElementById('main-content')?.focus({ preventScroll: true });
    });
  };

  useEffect(() => {
    if (!drawerOpen) return;

    const previousBodyOverflow = document.body.style.overflow;
    const previousRootOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    closeButtonRef.current?.focus({ preventScroll: true });

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeDrawer();
        return;
      }
      if (e.key !== 'Tab' || !drawerRef.current) return;
      const focusable = Array.from(
        drawerRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter((el) => !el.hasAttribute('disabled') && el.offsetParent !== null);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    const onResize = () => {
      if (window.innerWidth >= 1024) closeDrawer(false);
    };

    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    return () => {
      document.body.style.overflow = previousBodyOverflow;
      document.documentElement.style.overflow = previousRootOverflow;
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
      if (restoreFocusRef.current) {
        menuButtonRef.current?.focus({ preventScroll: true });
      }
      restoreFocusRef.current = true;
    };
  }, [drawerOpen]);

  const ws = state.settings.workspace;
  const dark = isDarkTheme(normalizeThemeId(state.settings.theme));

  const getLabel = (id: NavTab) => {
    const label = ws.navLabels[id];
    if (id === 'ai' && (!label || label.trim().toLowerCase() === 'ai')) return 'Assistant';
    return label || (id === 'overview' ? 'Overview' : id);
  };

  const activeLabel = getLabel(activeTab);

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
        <div className="hidden lg:flex h-[68px] max-w-[1360px] mx-auto items-center justify-between gap-4 px-6 min-[1180px]:gap-6 min-[1180px]:px-11">
          <div className="flex min-w-0 flex-1 items-baseline gap-2.5">
            <span className="pr-heading truncate text-[17px] font-semibold text-ink">
              {activeLabel}
            </span>
            {ws.profileTag && (
              <span className="hidden min-w-0 truncate text-xs text-ink-muted min-[1180px]:block">
                · {ws.profileTag}
              </span>
            )}
          </div>

          <div className="flex min-w-0 items-center gap-2.5 shrink-0">
            {timer && (
              <div className="pr-pill inline-flex min-w-0 max-w-[240px] items-center gap-1.5 border border-line bg-surface px-3.5 py-1.5 text-xs font-mono text-ink shadow-xs min-[1440px]:max-w-[300px]">
                <button
                  type="button"
                  onClick={() => openFocusMode()}
                  aria-label="Open Focus Mode for the active timer"
                  className="inline-flex min-w-0 items-center gap-1.5 tabular-nums font-semibold cursor-pointer hover:underline"
                >
                  <span className="min-w-0 truncate font-sans font-medium text-ink-muted" title={timerSlotTitle}>{timerSlotTitle}</span>
                  <span className="shrink-0"><TimerElapsedText /></span>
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
              className="pr-pill inline-flex h-9 shrink-0 items-center gap-2 border border-line/80 bg-surface/80 px-3 text-xs text-ink-muted transition-colors hover:border-line-strong hover:text-ink cursor-pointer"
            >
              <Search className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {/* Full label only once the bar (minus the 248px sidebar) can
                  hold it beside a running timer without clipping. */}
              <span className="hidden whitespace-nowrap min-[1440px]:inline">Search or ask…</span>
              <span className="shrink-0 font-mono text-[10px] opacity-80">⌘K</span>
            </button>

            <button
              type="button"
              onClick={() => updatePrivacyPrefs({ discreetMode: !discreet })}
              aria-pressed={discreet}
              aria-label={discreet ? 'Turn off discreet mode' : 'Turn on discreet mode'}
              title={discreet ? 'Discreet mode on — click to show (Alt+P)' : 'Discreet mode — blur screen (Alt+P)'}
              className={`pr-pill inline-flex h-11 w-11 items-center justify-center transition-colors cursor-pointer ${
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
                className="pr-pill inline-flex h-11 w-11 items-center justify-center text-ink-secondary transition-colors hover:bg-surface-muted/80 hover:text-ink cursor-pointer"
              >
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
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
        <div className="pr-ios-topbar pr-mobile-topbar flex items-center justify-between gap-2 bg-surface/85 px-4 backdrop-blur-xl lg:hidden">
          <div className="flex min-w-0 items-center gap-1.5">
            <button
              ref={menuButtonRef}
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open navigation menu"
              aria-haspopup="dialog"
              aria-expanded={drawerOpen}
              aria-controls="pr-mobile-navigation-drawer"
              className="pr-pill inline-flex h-11 w-11 shrink-0 items-center justify-center border border-line bg-surface text-ink shadow-xs transition-colors hover:bg-surface-muted active:scale-95 cursor-pointer"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            aria-label={`${ws.appName || 'Productive Registry'} home`}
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
            <span className="pr-brand pr-mobile-brand-name min-w-0 truncate text-[15.5px] font-bold tracking-[-0.025em] text-ink">
              {ws.appName || 'Productive Registry'}
            </span>
          </button>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {timer && (
              <MobileTimerButton
                running={timer.running}
                onOpen={() => openFocusMode()}
              />
            )}

            <button
              type="button"
              onClick={() => window.dispatchEvent(new Event('pr-open-command-palette'))}
              aria-label="Search commands"
              className="pr-pill inline-flex h-11 w-11 items-center justify-center border border-line bg-surface text-ink-secondary active:scale-95 hover:text-ink cursor-pointer"
            >
              <Search className="h-4 w-4" aria-hidden="true" />
            </button>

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

      {/* Mobile & Tablet: desktop-like left sidebar drawer */}
      {drawerOpen && (
        <div
          className="pr-mobile-drawer-backdrop fixed inset-0 z-[60] bg-black/45 backdrop-blur-[1px] lg:hidden"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeDrawer();
          }}
        >
          <div
            ref={drawerRef}
            id="pr-mobile-navigation-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Workspace navigation"
            className="pr-ios-drawer pr-mobile-drawer flex h-full flex-col border-r border-line bg-surface shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3 border-b border-line/70 px-4 py-3">
              <button
                type="button"
                onClick={() => selectTab('overview')}
                className="flex min-w-0 items-center gap-2.5 text-left cursor-pointer"
              >
                <span
                  aria-hidden="true"
                  className="pr-monogram inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-[11px] font-bold tracking-[0.04em]"
                >
                  {(ws.appName || 'Productive Registry')
                    .split(/\s+/)
                    .filter(Boolean)
                    .slice(0, 2)
                    .map((w) => w[0]?.toUpperCase() || '')
                    .join('') || 'PR'}
                </span>
                <span className="pr-brand min-w-0 truncate text-[15px] font-bold tracking-[-0.025em] text-ink">
                  {ws.appName || 'Productive Registry'}
                </span>
              </button>
              <button
                ref={closeButtonRef}
                type="button"
                onClick={() => closeDrawer()}
                aria-label="Close navigation menu"
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-surface-muted text-ink-secondary hover:text-ink cursor-pointer"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="pr-mobile-drawer-scroll min-h-0 flex-1 overflow-y-auto px-4 py-4">
              <button
                type="button"
                onClick={() => selectTab('ai')}
                aria-current={activeTab === 'ai' ? 'page' : undefined}
                title={activeAi.statusHint || activeAi.label}
                className={`pr-hero-card flex w-full items-center gap-2.5 px-3.5 py-3 text-left hover:brightness-110 cursor-pointer ${
                  activeTab === 'ai' ? 'ring-2 ring-primary/50' : ''
                }`}
              >
                <HeliumOrb3D size="sm" tone={activeAi.statusTone} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-bold tracking-tight">
                    Personal Assistant
                  </span>
                  <span className="pr-hero-card-muted block truncate text-[11px]">
                    {activeAi.provider === 'gemini' && activeAi.ready
                      ? 'Live · runs entire app'
                      : 'Autopilot head · ⌘K'}
                  </span>
                </span>
                {activeTab === 'ai' && (
                  <span className="shrink-0 text-[11px] font-semibold">Active</span>
                )}
              </button>

              {timer && (
                <div className="pr-hero-card mt-3 flex items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0">
                    <p className="pr-hero-card-muted truncate text-[11px] font-medium">
                      {timerSlotTitle || 'Active Timer'}
                    </p>
                    <p className="font-mono text-lg font-bold tabular-nums leading-tight">
                      <TimerElapsedText />
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => (timer.running ? pauseTimer() : startTimer(timer.slot))}
                      className="pr-hero-card-btn inline-flex min-h-[44px] items-center gap-1.5 px-3.5 text-xs font-semibold cursor-pointer"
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
                        closeDrawer(false);
                        openFocusMode();
                      }}
                      className="pr-hero-card-btn-subtle inline-flex min-h-[44px] items-center px-3 text-xs font-medium cursor-pointer"
                    >
                      Focus
                    </button>
                  </div>
                </div>
              )}

              <nav aria-label="Primary" className="pr-ios-nav-list mt-4 space-y-1">
                {MOBILE_DRAWER_TABS.map((id) => {
                  const Icon = TAB_ICONS[id];
                  const active = activeTab === id;
                  const subtitle =
                    id === 'overview'
                      ? 'Command center & weekly review'
                      : id === 'today'
                        ? 'Blocks, budget, habits & targets'
                        : id === 'syllabus'
                          ? 'Roadmap, chapters & weekly plan'
                          : id === 'tests'
                            ? 'Tests, mistakes & spaced review'
                            : id === 'grill'
                              ? 'Active recall practice'
                              : 'Themes, templates, privacy & setup';
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-current={active ? 'page' : undefined}
                      onClick={() => selectTab(id)}
                      className={`flex min-h-[52px] w-full items-center gap-3 rounded-2xl px-3.5 py-2 text-left transition-colors cursor-pointer ${
                        active
                          ? 'bg-surface-muted font-semibold text-ink'
                          : 'font-medium text-ink-secondary hover:bg-surface-muted/60 hover:text-ink'
                      }`}
                    >
                      <Icon
                        className={`h-[18px] w-[18px] shrink-0 ${active ? 'text-primary' : ''}`}
                        aria-hidden="true"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm leading-tight">{getLabel(id)}</span>
                        <span className="block truncate text-[11px] font-normal text-ink-muted">
                          {subtitle}
                        </span>
                      </span>
                      {active && (
                        <span className="shrink-0 text-[11px] font-medium text-ink-muted">Active</span>
                      )}
                    </button>
                  );
                })}
              </nav>

              <nav aria-label="Assistant tools" className="mt-5 space-y-1">
                <p className="px-3.5 pb-1 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
                  Assistant tools
                </p>
                {ASSISTANT_TOOLS.map((tool) => {
                  const Icon = tool.icon;
                  return (
                    <button
                      key={tool.section}
                      type="button"
                      onClick={() => {
                        closeDrawer(false);
                        openAssistantSection(tool.section, setActiveTab);
                        window.requestAnimationFrame(() => {
                          document
                            .getElementById('main-content')
                            ?.focus({ preventScroll: true });
                        });
                      }}
                      className="flex min-h-[52px] w-full items-center gap-3 rounded-2xl px-3.5 py-2 text-left font-medium text-ink-secondary transition-colors hover:bg-surface-muted/60 hover:text-ink cursor-pointer"
                    >
                      <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm leading-tight">{tool.label}</span>
                        <span className="block truncate text-[11px] font-normal text-ink-muted">
                          {tool.subtitle}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </nav>

              <div className="pr-ios-nav-utility mt-5 space-y-1 border-t border-line/70 pt-4">
                <button
                  type="button"
                  onClick={() => {
                    closeDrawer(false);
                    setPlanImportOpen(true);
                  }}
                  className="flex min-h-[50px] w-full items-center gap-3 rounded-2xl px-3.5 text-left text-sm font-medium text-ink-secondary hover:bg-surface-muted/60 hover:text-ink cursor-pointer"
                >
                  <Upload className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                  <span>Import Plan</span>
                </button>

                <button
                  type="button"
                  aria-pressed={discreet}
                  onClick={() => {
                    updatePrivacyPrefs({ discreetMode: !discreet });
                    closeDrawer();
                  }}
                  className="flex min-h-[50px] w-full items-center gap-3 rounded-2xl px-3.5 text-left text-sm font-medium text-ink-secondary hover:bg-surface-muted/60 hover:text-ink cursor-pointer"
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
                    closeDrawer(false);
                    try {
                      window.sessionStorage.setItem('pr-customize-section', 'privacy');
                    } catch {
                      // Ignore restricted storage
                    }
                    setActiveTab('customize');
                    window.dispatchEvent(new Event('pr-customize-navigate'));
                    window.requestAnimationFrame(() => {
                      document.getElementById('main-content')?.focus({ preventScroll: true });
                    });
                  }}
                  className="flex min-h-[50px] w-full items-center gap-3 rounded-2xl px-3.5 text-left text-sm font-medium text-ink-secondary hover:bg-surface-muted/60 hover:text-ink cursor-pointer"
                >
                  <ShieldCheck className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                  <span>Privacy &amp; Security</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    toggleTheme();
                    closeDrawer();
                  }}
                  className="flex min-h-[50px] w-full items-center gap-3 rounded-2xl px-3.5 text-left text-sm font-medium text-ink-secondary hover:bg-surface-muted/60 hover:text-ink cursor-pointer"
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
        </div>
      )}
    </>
  );
}
