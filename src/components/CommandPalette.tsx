import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  CalendarCheck,
  ClipboardCheck,
  Cpu,
  Eye,
  EyeOff,
  FileArchive,
  History,
  Keyboard,
  LayoutGrid,
  Lock,
  Map,
  Moon,
  Palette,
  Play,
  Plus,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Sunrise,
  Upload,
  WifiOff,
  Brain,
  X,
  Youtube,
} from 'lucide-react';
import { NavTab } from '../types/study';
import { useStudy } from '../context/StudyContext';
import { THEMES, isDarkTheme, normalizeThemeId } from '../data/themes';
import { getBlockLog, getExecutionBlocks, getTodayKey } from '../utils/storage';
import { getAssistantBrief, getComebackSummary } from '../utils/momentum';
import {
  getPrivacyPrefs,
  hasAppPasscode,
  updatePrivacyPrefs,
} from '../utils/privacyCrypto';

import { getActiveAiInfo } from '../utils/localCatchUp';
import { subscribeWebEdge } from '../utils/webEdgeAI';

interface CommandItem {
  id: string;
  group: 'Ask Assistant' | 'Quick Actions' | 'Go To' | 'Appearance' | 'Privacy' | 'Your Items';
  label: string;
  subtitle?: string;
  keywords?: string;
  shortcut?: string;
  icon: React.ComponentType<{ className?: string }>;
  onSelect: () => void;
}

/**
 * Real shortcuts only, verified against their handlers:
 * - ⌘/Ctrl+K, ⌘/Ctrl+J, Alt+F, Alt+P, Alt+1–7: App.tsx global keydown
 *   (Alt+1–7 follows TAB_ORDER: Overview, Today, Syllabus, Tests, Grill,
 *   Assistant, Customize — each Go To command above shows its own number).
 * - Alt+L: StudyContext.tsx global keydown (Quick Log).
 * - ↑↓ / Enter / Esc: this palette's own keydown handler (Esc also closes
 *   the TopBar drawer and Focus Mode).
 * Alt shortcuts are ignored while typing in an input/textarea/select.
 */
const KEYBOARD_SHORTCUTS: ReadonlyArray<{ keys: string; action: string }> = [
  { keys: '⌘/Ctrl+K', action: 'Command palette' },
  { keys: '⌘/Ctrl+J', action: 'Quick Assistant' },
  { keys: 'Alt+F', action: 'Focus' },
  { keys: 'Alt+L', action: 'Quick Log' },
  { keys: 'Alt+1–7', action: 'Switch view' },
  { keys: 'Alt+P', action: 'Discreet mode' },
  { keys: '↑↓ · Enter', action: 'Navigate · open' },
  { keys: 'Esc', action: 'Close' },
];

/** Queries that ask for the shortcuts help section instead of a command. */
const HELP_QUERIES = new Set([
  'help',
  'shortcut',
  'shortcuts',
  'keyboard',
  'keyboard shortcuts',
  'hotkeys',
]);

function isHelpQuery(normalizedQuery: string): boolean {
  return HELP_QUERIES.has(normalizedQuery);
}

/** Strip punctuation/diacritics so “YouTube,” and “révision” still match. */
function normalizeSearchText(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9+]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function commandSearchScore(command: CommandItem, normalizedQuery: string, tokens: string[]): number {
  const label = normalizeSearchText(command.label);
  const subtitle = normalizeSearchText(command.subtitle || '');
  const keywords = normalizeSearchText(command.keywords || '');
  let score = 0;
  if (label === normalizedQuery) score += 120;
  else if (label.startsWith(normalizedQuery)) score += 80;
  else if (label.includes(normalizedQuery)) score += 55;
  for (const token of tokens) {
    if (label.split(' ').some((word) => word.startsWith(token))) score += 18;
    else if (label.includes(token)) score += 12;
    if (keywords.split(' ').some((word) => word.startsWith(token))) score += 7;
    if (subtitle.includes(token)) score += 3;
  }
  // Keep everyday destinations ahead of long user-item lists on ties.
  if (command.group === 'Your Items') score -= 8;
  return score;
}

/**
 * Synonyms so natural words find the right command even when the label
 * uses different wording (custom nav labels included). A token matches a
 * command when any of its alternatives matches the command's haystack.
 */
const QUERY_SYNONYMS: Record<string, string[]> = {
  ai: ['ai', 'assistant', 'gemini'],
  assistant: ['assistant', 'ai'],
  chatbot: ['assistant', 'chat'],
  gemini: ['gemini', 'assistant'],
  yt: ['youtube'],
  youtube: ['youtube', 'video'],
  videos: ['youtube', 'video'],
  lecture: ['youtube', 'video', 'lecture'],
  notebooklm: ['notebook'],
  notes: ['notebook', 'notes'],
  recall: ['recall', 'grill', 'flashcards'],
  grill: ['grill', 'recall', 'flashcards'],
  flashcards: ['flashcards', 'recall', 'grill'],
  cards: ['flashcards', 'recall'],
  memorize: ['recall', 'flashcards'],
  revision: ['recall', 'review'],
  roadmap: ['roadmap', 'syllabus', 'chapters'],
  syllabus: ['syllabus', 'roadmap', 'chapters'],
  curriculum: ['syllabus', 'roadmap'],
  privacy: ['privacy', 'discreet', 'offline', 'passcode'],
  private: ['privacy', 'discreet', 'offline'],
  lock: ['lock', 'passcode', 'privacy'],
  theme: ['theme', 'appearance', 'dark', 'light'],
  themes: ['theme', 'appearance'],
  appearance: ['appearance', 'theme'],
  color: ['theme', 'palette', 'color'],
  colour: ['theme', 'palette', 'color'],
  backup: ['backup', 'export', 'restore'],
  backups: ['backup', 'export', 'restore'],
  export: ['export', 'backup', 'archive'],
  restore: ['restore', 'backup', 'archive'],
  download: ['export', 'backup', 'archive'],
  exam: ['exam', 'countdown', 'jee', 'cbse', 'tests'],
  exams: ['exam', 'countdown', 'jee', 'cbse', 'tests'],
  countdown: ['countdown', 'exam', 'jee', 'cbse'],
  jee: ['jee', 'exam', 'countdown'],
  cbse: ['cbse', 'exam', 'countdown', 'boards'],
  boards: ['cbse', 'exam', 'countdown'],
  settings: ['settings', 'setup', 'customize', 'preferences'],
  focus: ['focus', 'timer', 'block'],
  timer: ['timer', 'focus', 'block'],
};

function tokenMatchesHaystack(token: string, haystack: string, hayWords: string[]): boolean {
  const alternatives = QUERY_SYNONYMS[token] ?? [token];
  return alternatives.some((alt) =>
    // Short alternatives ('ai') must start a word, so 'ai' does not match
    // 'daily'/'available'; longer ones keep substring matching for
    // partial typing ('note' → 'notebook', 'assist' → 'assistant').
    alt.length <= 2
      ? hayWords.some((word) => word.startsWith(alt))
      : haystack.includes(alt)
  );
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onOpenQuickAi: (initialPrompt?: string, displayLabel?: string) => void;
}

function getContextPrompt(tab: NavTab): string {
  switch (tab) {
    case 'today':
      return 'Plan my day';
    case 'syllabus':
      return 'Pick my next topic';
    case 'tests':
      return 'Review mistakes';
    case 'grill':
      return 'Quiz me';
    case 'ai':
      return 'Help me start';
    case 'customize':
      return 'Make my routine calmer';
    case 'overview':
    default:
      return 'Plan my day';
  }
}

function openCustomizeSection(
  setActiveTab: (tab: NavTab) => void,
  section: string
) {
  try {
    window.sessionStorage.setItem('pr-customize-section', section);
  } catch {
    // Ignore restricted storage
  }
  setActiveTab('customize');
  window.dispatchEvent(new Event('pr-customize-navigate'));
}

type AssistantSection = 'chat' | 'youtube' | 'notebooklm' | 'openjarvis';

/**
 * Open a specific Personal Assistant sub-tab (Assistant / YouTube /
 * Notebook / Setup). Uses the existing mechanism FreefallAIView already
 * listens for: the target section in sessionStorage plus a
 * 'pr-ai-navigate' event, so it works whether the Assistant view is
 * already mounted (event) or mounts fresh (stored section).
 */
function openAssistantSection(
  setActiveTab: (tab: NavTab) => void,
  section: AssistantSection
) {
  try {
    window.sessionStorage.setItem('pr-ai-section', section);
  } catch {
    // Ignore restricted storage; the event still covers a mounted view.
  }
  setActiveTab('ai');
  window.dispatchEvent(new Event('pr-ai-navigate'));
}


function useBodyScrollLock(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [enabled]);
}

export function CommandPalette({
  open,
  onClose,
  onOpenQuickAi,
}: CommandPaletteProps) {
  useBodyScrollLock(open); // pr-body-lock
  const {
    state,
    activeTab,
    activeLog,
    setActiveTab,
    openQuickLog,
    setPlanImportOpen,
    setTheme,
    toggleTheme,
    startTimer,
    timer,
    openFocusMode,
    showToast,
  } = useStudy();

  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [activeAi, setActiveAi] = useState(() => getActiveAiInfo());
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const ws = state.settings.workspace;
  const aiLabel =
    !ws.navLabels.ai || ws.navLabels.ai.trim().toLowerCase() === 'ai'
      ? 'Personal Assistant'
      : ws.navLabels.ai;
  const dark = isDarkTheme(normalizeThemeId(state.settings.theme));

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    setQuery('');
    setActiveIndex(0);
    setActiveAi(getActiveAiInfo());
    const sync = () => setActiveAi(getActiveAiInfo());
    const unsub = subscribeWebEdge(sync);
    window.addEventListener('pr-gemini-status-updated', sync);
    window.addEventListener('pr-gemini-config-updated', sync);
    window.addEventListener('pr-openjarvis-config-updated', sync);
    const t = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => {
      unsub();
      window.removeEventListener('pr-gemini-status-updated', sync);
      window.removeEventListener('pr-gemini-config-updated', sync);
      window.removeEventListener('pr-openjarvis-config-updated', sync);
      window.clearTimeout(t);
      previousFocusRef.current?.focus?.();
    };
  }, [open]);

  const commands = useMemo<CommandItem[]>(() => {
    if (!open) return [];
    const privacy = getPrivacyPrefs();
    const lockActive = hasAppPasscode();
    const allBlocks = getExecutionBlocks(state.settings);
    const nextBlock =
      allBlocks.find((b) => !b.isRecovery && !getBlockLog(activeLog, b.id).completed) ||
      allBlocks.find((b) => !b.isRecovery) ||
      allBlocks[0];
    const ctxPrompt = getContextPrompt(activeTab);
    const brief = getAssistantBrief(state, getTodayKey(), new Date().getHours());
    const comeback = getComebackSummary(state, getTodayKey());

    const list: CommandItem[] = [
      {
        id: 'ai-context',
        group: 'Ask Assistant',
        label: ctxPrompt,
        subtitle: `Ask ${aiLabel} · changes preview first`,
        keywords: `ask ai coach plan help assistant gemini helium ${aiLabel}`,
        shortcut: '⌘J',
        icon: Sparkles,
        onSelect: () => onOpenQuickAi(ctxPrompt, ctxPrompt),
      },
      {
        id: 'ai-brief',
        group: 'Ask Assistant',
        label: brief.title,
        subtitle: brief.facts.join(' · '),
        keywords: 'morning brief evening wrap up assistant plan today tomorrow',
        icon: Sunrise,
        onSelect: () => onOpenQuickAi(brief.prompt, brief.title),
      },
      ...(comeback.relevant
        ? [
            {
              id: 'ai-comeback',
              group: 'Ask Assistant' as const,
              label: 'Rebalance missed work',
              subtitle: `Welcome back after ${comeback.missedDays} missed day${comeback.missedDays === 1 ? '' : 's'}`,
              keywords: 'comeback missed days restart rebalance catch up',
              icon: History,
              onSelect: () => onOpenQuickAi(comeback.rebalancePrompt, 'Rebalance missed work'),
            },
          ]
        : []),
      {
        id: 'ai-engines',
        group: 'Ask Assistant',
        label: 'Setup · Assistant API key & engine',
        subtitle: 'Opens the Setup tab: connect Gemini/API, choose local/server, or keep the local fallback',
        keywords:
          'setup settings configure gemini helium api key byok engines local coach ollama webgpu assistant',
        icon: Cpu,
        onSelect: () => openAssistantSection(setActiveTab, 'openjarvis'),
      },
      {
        id: 'act-quick-log',
        group: 'Quick Actions',
        label: 'Quick Log a Session',
        subtitle: 'Record study time, notes, or progress',
        keywords: 'add log session track time',
        shortcut: 'Alt+L',
        icon: Plus,
        onSelect: () => openQuickLog('lecture'),
      },
      ...(nextBlock
        ? [
            {
              id: 'act-start-focus',
              group: 'Quick Actions' as const,
              label: timer
                ? 'Open Focus Mode'
                : `Start Focus · ${nextBlock.title.split('·')[0]?.trim() || 'Next Block'}`,
              subtitle: 'One calm task, real timer, visible target',
              keywords: 'timer focus start pomodoro block two minutes',
              shortcut: 'Alt+F',
              icon: Play,
              onSelect: () => {
                if (!timer) startTimer(nextBlock.id);
                openFocusMode(timer ? 'standard' : 'two-minute');
              },
            },
          ]
        : []),
      {
        id: 'act-import-plan',
        group: 'Quick Actions',
        label: 'Import Plan',
        subtitle: 'Turn a pasted schedule or note into tasks',
        keywords: 'import schedule paste plan',
        icon: Upload,
        onSelect: () => setPlanImportOpen(true),
      },
      {
        id: 'act-log-mistake',
        group: 'Quick Actions',
        label: 'Log a Mistake or Lesson',
        subtitle: 'Capture it now so spaced review can fix it later',
        keywords: 'error mistake lesson review log',
        icon: ClipboardCheck,
        onSelect: () => openQuickLog('error'),
      },
      {
        id: 'act-protected-backup',
        group: 'Quick Actions',
        label: 'Protected Backup & Privacy',
        subtitle: 'Last backup, encrypted export, restore, and local-data controls',
        keywords: 'backup export restore download encrypted privacy private data device api key',
        icon: ShieldCheck,
        onSelect: () => openCustomizeSection(setActiveTab, 'privacy'),
      },

      // Navigation
      {
        id: 'nav-overview',
        group: 'Go To',
        label: ws.navLabels.overview || 'Overview',
        shortcut: 'Alt+1',
        keywords: 'home dashboard summary phases',
        icon: LayoutGrid,
        onSelect: () => setActiveTab('overview'),
      },
      {
        id: 'nav-exam-countdown',
        group: 'Go To',
        label: 'Exam Countdown & Revision',
        subtitle: 'JEE Main and CBSE dates, daily targets, and error review on Overview',
        keywords: 'exam countdown jee cbse boards revision daily targets error review',
        icon: CalendarCheck,
        onSelect: () => setActiveTab('overview'),
      },
      {
        id: 'nav-today',
        group: 'Go To',
        label: ws.navLabels.today,
        shortcut: 'Alt+2',
        keywords: 'schedule daily blocks habits tasks timer',
        icon: CalendarCheck,
        onSelect: () => setActiveTab('today'),
      },
      {
        id: 'nav-roadmap',
        group: 'Go To',
        label: ws.navLabels.syllabus,
        shortcut: 'Alt+3',
        keywords: 'chapters roadmap syllabus curriculum subjects topics phases milestones',
        icon: Map,
        onSelect: () => setActiveTab('syllabus'),
      },
      {
        id: 'nav-tests',
        group: 'Go To',
        label: ws.navLabels.tests,
        shortcut: 'Alt+4',
        keywords: 'tests scores error log mistakes review',
        icon: ClipboardCheck,
        onSelect: () => setActiveTab('tests'),
      },
      {
        id: 'nav-grill',
        group: 'Go To',
        label: ws.navLabels.grill,
        shortcut: 'Alt+5',
        keywords: 'grill flashcards cards active recall memorize revision spaced repetition quiz drill',
        icon: Brain,
        onSelect: () => setActiveTab('grill'),
      },
      {
        id: 'nav-ai',
        group: 'Go To',
        label: aiLabel,
        shortcut: 'Alt+6',
        keywords: 'assistant chatbot chat ai gemini personal manager plan',
        icon: Sparkles,
        onSelect: () => setActiveTab('ai'),
      },
      {
        id: 'nav-ai-youtube',
        group: 'Go To',
        label: 'YouTube',
        subtitle: `${aiLabel} · turn videos into notes and recall cards`,
        keywords: 'youtube yt video videos studio assistant watch lecture lectures notes recall',
        icon: Youtube,
        onSelect: () => openAssistantSection(setActiveTab, 'youtube'),
      },
      {
        id: 'nav-ai-notebook',
        group: 'Go To',
        label: 'Notebook',
        subtitle: `${aiLabel} · study guides from your own notes`,
        keywords: 'notebook notebooklm notes study guide guides assistant sources documents',
        icon: BookOpen,
        onSelect: () => openAssistantSection(setActiveTab, 'notebooklm'),
      },
      {
        id: 'nav-files',
        group: 'Go To',
        label: 'Monthly Files',
        subtitle: 'Browse, save, export, or restore any month',
        keywords: 'archive month export csv markdown storage',
        icon: FileArchive,
        onSelect: () => openCustomizeSection(setActiveTab, 'files'),
      },
      {
        id: 'nav-customize',
        group: 'Go To',
        label: ws.navLabels.customize,
        shortcut: 'Alt+7',
        keywords: 'settings preferences customize themes schedule',
        icon: SlidersHorizontal,
        onSelect: () => setActiveTab('customize'),
      },

      // Privacy
      {
        id: 'priv-discreet',
        group: 'Privacy',
        label: privacy.discreetMode ? 'Turn Off Discreet Mode' : 'Turn On Discreet Mode',
        subtitle: privacy.discreetMode
          ? 'Stop blurring screen content on shared displays'
          : 'Blur screen content on shared displays',
        shortcut: 'Alt+P',
        keywords: 'blur privacy hide discreet screen',
        icon: privacy.discreetMode ? Eye : EyeOff,
        onSelect: () => {
          updatePrivacyPrefs({ discreetMode: !privacy.discreetMode });
          showToast(
            !privacy.discreetMode ? 'Discreet mode on (tap or focus an area to peek).' : 'Discreet mode off.',
            'info'
          );
        },
      },
      {
        id: 'priv-offline',
        group: 'Privacy',
        label: privacy.strictOffline
          ? 'Turn Off Strict Offline Shield'
          : 'Turn On Strict Offline Shield',
        subtitle: privacy.strictOffline
          ? 'Allow external thumbnails, embeds, and downloads again'
          : 'Block external thumbnails, embeds, and downloads',
        keywords: 'offline shield network block privacy',
        icon: WifiOff,
        onSelect: () => {
          updatePrivacyPrefs({
            strictOffline: !privacy.strictOffline,
            mode: !privacy.strictOffline ? 'private' : 'balanced',
          });
          showToast(
            !privacy.strictOffline
              ? 'Strict Offline Shield on.'
              : 'Strict Offline Shield off.',
            'info'
          );
        },
      },
      {
        id: 'priv-center',
        group: 'Privacy',
        label: 'Open Privacy & Security',
        subtitle: 'Passcode lock, stored data inspector, and protected backup',
        keywords: 'privacy private security lock passcode clear wipe backup data',
        icon: ShieldCheck,
        onSelect: () => openCustomizeSection(setActiveTab, 'privacy'),
      },
      ...(lockActive
        ? [
            {
              id: 'priv-lock-now',
              group: 'Privacy' as const,
              label: 'Lock Workspace Now',
              subtitle: 'Require your passcode immediately',
              keywords: 'lock pin passcode now',
              icon: Lock,
              onSelect: () => window.dispatchEvent(new Event('pr-lock-now')),
            },
          ]
        : []),

      // Appearance
      {
        id: 'theme-toggle',
        group: 'Appearance',
        label: dark ? 'Switch to Light Mode' : 'Switch to Dark Mode',
        keywords: 'dark light mode appearance theme color colour palette',
        icon: dark ? Sun : Moon,
        onSelect: () => toggleTheme(),
      },
      ...THEMES.map((t) => ({
        id: `theme-${t.id}`,
        group: 'Appearance' as const,
        label: `Theme · ${t.name}`,
        subtitle: t.description,
        keywords: `theme color palette ${t.name} ${t.id}`,
        icon: Palette,
        onSelect: () => {
          setTheme(t.id);
          showToast(`Switched theme to ${t.name}.`, 'info');
        },
      })),
    ];

    // Add live user chapters. Empty-query results exclude Your Items, and
    // search results are ranked/capped below, so no chapter is unfindable.
    state.chapters.forEach((ch) => {
      list.push({
        id: `ch-${ch.id}`,
        group: 'Your Items',
        label: ch.title,
        subtitle: `${ch.subject} · ${ch.status}`,
        keywords: `chapter roadmap ${ch.subject} ${ch.status}`,
        icon: ArrowUpRight,
        onSelect: () => setActiveTab('syllabus'),
      });
    });

    // Add upcoming tests
    state.tests
      .filter((t) => t.status === 'Upcoming')
      .forEach((t) => {
        list.push({
          id: `test-${t.id}`,
          group: 'Your Items',
          label: t.title,
          subtitle: `Upcoming · ${t.scheduledDate}`,
          keywords: `test exam milestone ${t.scope}`,
          icon: ClipboardCheck,
          onSelect: () => setActiveTab('tests'),
        });
      });

    return list;
  }, [
    open,
    activeTab,
    activeAi.shortLabel,
    aiLabel,
    activeLog,
    state,
    ws.navLabels,
    dark,
    openQuickLog,
    startTimer,
    timer,
    openFocusMode,
    setActiveTab,
    onOpenQuickAi,
    setPlanImportOpen,
    setTheme,
    toggleTheme,
    showToast,
  ]);

  const filtered = useMemo(() => {
    const trimmed = query.trim();
    const q = normalizeSearchText(trimmed);
    if (!q) {
      // Enough room for Ask/Quick Actions/Go To (incl. Assistant sub-tabs)
      // and Privacy before Appearance themes; the list scrolls.
      return commands.filter((c) => c.group !== 'Your Items').slice(0, 24);
    }
    if (isHelpQuery(q)) {
      // Asking for help: show the commands that have shortcuts (the help
      // section below explains them) instead of asking the Assistant.
      return commands.filter((c) => c.shortcut);
    }
    const tokens = q.split(/\s+/).filter(Boolean);
    const matches = commands
      .map((c, index) => {
        const hay = normalizeSearchText(
          `${c.label} ${c.subtitle || ''} ${c.group} ${c.keywords || ''} ${c.shortcut || ''}`
        );
        const hayWords = hay.split(' ').filter(Boolean);
        return { c, index, matched: tokens.every((tk) => tokenMatchesHaystack(tk, hay, hayWords)) };
      })
      .filter((entry) => entry.matched)
      .sort((a, b) =>
        commandSearchScore(b.c, q, tokens) - commandSearchScore(a.c, q, tokens) || a.index - b.index
      )
      .map((entry) => entry.c)
      .slice(0, 19);

    const askLive: CommandItem = {
      id: 'ai-ask-live',
      group: 'Ask Assistant',
      label: `Ask Assistant: “${trimmed}”`,
      subtitle: 'Changes preview first. You confirm.',
      keywords: trimmed,
      shortcut: 'Enter',
      icon: Sparkles,
      onSelect: () => onOpenQuickAi(trimmed, trimmed),
    };

    return matches.length === 0 ? [askLive] : [...matches, askLive];
  }, [commands, query, aiLabel, activeAi.shortLabel, onOpenQuickAi]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    setActiveIndex((i) => Math.min(i, Math.max(0, filtered.length - 1)));
  }, [filtered.length]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const fromCombobox = target === inputRef.current;
      if (e.key === 'Tab' && panelRef.current) {
        const focusable = Array.from(
          panelRef.current.querySelectorAll<HTMLElement>(
            'input, button:not([disabled])'
          )
        ).filter((el) => el.tabIndex >= 0 && el.offsetParent !== null);
        if (focusable.length > 0) {
          const first = focusable[0];
          const last = focusable[focusable.length - 1];
          if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
          } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown' && fromCombobox) {
        e.preventDefault();
        setActiveIndex((i) => (filtered.length > 0 ? (i + 1) % filtered.length : 0));
      } else if (e.key === 'Home' && fromCombobox) {
        e.preventDefault();
        setActiveIndex(0);
      } else if (e.key === 'End' && fromCombobox) {
        e.preventDefault();
        setActiveIndex(Math.max(0, filtered.length - 1));
      } else if (e.key === 'PageDown' && fromCombobox) {
        e.preventDefault();
        setActiveIndex((i) => Math.min(Math.max(0, filtered.length - 1), i + 5));
      } else if (e.key === 'PageUp' && fromCombobox) {
        e.preventDefault();
        setActiveIndex((i) => Math.max(0, i - 5));
      } else if (e.key === 'ArrowUp' && fromCombobox) {
        e.preventDefault();
        setActiveIndex((i) =>
          filtered.length > 0 ? (i - 1 + filtered.length) % filtered.length : 0
        );
      } else if (e.key === 'Enter' && fromCombobox && filtered[activeIndex]) {
        e.preventDefault();
        const chosen = filtered[activeIndex];
        onClose();
        chosen.onSelect();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, filtered, activeIndex, onClose]);

  useEffect(() => {
    const activeEl = listRef.current?.querySelector<HTMLButtonElement>(
      `[data-cmd-idx="${activeIndex}"]`
    );
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  if (!open) return null;

  const normalizedQuery = normalizeSearchText(query);
  const showShortcuts = !normalizedQuery || isHelpQuery(normalizedQuery);

  // Group filtered items preserving order
  const groups: Array<{ name: string; items: Array<{ item: CommandItem; flatIdx: number }> }> = [];
  filtered.forEach((item, flatIdx) => {
    let g = groups.find((x) => x.name === item.group);
    if (!g) {
      g = { name: item.group, items: [] };
      groups.push(g);
    }
    g.items.push({ item, flatIdx });
  });

  return (
    <div
      className="pr-command-palette fixed inset-0 z-50 flex items-start justify-center bg-black/40 backdrop-blur-xs px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-[max(12vh,env(safe-area-inset-top))]"
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div ref={panelRef} className="pr-command-palette-panel pr-panel flex max-h-[80dvh] w-full max-w-xl flex-col overflow-hidden shadow-2xl animate-soft-in">
        {/* Search Input */}
        <div className="flex shrink-0 items-center gap-3 border-b border-line/70 px-4 py-3.5">
          <Search className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true" />
          <label htmlFor="command-palette-search" className="sr-only">
            Search commands or ask your Personal Assistant
          </label>
          <input
            ref={inputRef}
            id="command-palette-search"
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls="command-palette-list"
            aria-activedescendant={
              filtered[activeIndex] ? `command-option-${filtered[activeIndex].id}` : undefined
            }
            aria-autocomplete="list"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search commands or ask your Personal Assistant"
            className="min-h-[44px] min-w-0 flex-1 bg-transparent text-base text-ink placeholder:text-ink-muted focus:outline-none sm:text-sm"
          />
          {query && (
            <button
              type="button"
              onClick={() => { setQuery(''); inputRef.current?.focus(); }}
              aria-label="Clear search"
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-muted hover:bg-surface-muted hover:text-ink cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close command palette"
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full bg-surface-muted px-2 font-mono text-[10px] font-medium text-ink-muted hover:text-ink cursor-pointer"
          >
            <X className="h-4 w-4 sm:hidden" aria-hidden="true" />
            <span className="hidden sm:inline">Esc</span>
          </button>
        </div>

        {/* Results */}
        <div ref={listRef} id="command-palette-list" role="listbox" aria-label="Commands" className="pr-command-palette-list max-h-[54dvh] min-h-0 flex-1 overflow-y-auto p-2 space-y-2 pr-scroll-subtle">
          {filtered.length === 0 ? (
            <p className="px-4 py-8 text-center text-xs text-ink-muted">
              No matching commands. Press Enter to ask your Personal Assistant instead.
            </p>
          ) : (
            groups.map((group) => (
              <div key={group.name} role="group" aria-labelledby={`command-group-${group.name.replace(/\s+/g, '-').toLowerCase()}`} className="space-y-0.5">
                <p id={`command-group-${group.name.replace(/\s+/g, '-').toLowerCase()}`} className="px-3 pt-1.5 pb-1 text-[11px] font-medium text-ink-muted">
                  {group.name}
                </p>
                {group.items.map(({ item, flatIdx }) => {
                  const Icon = item.icon;
                  const active = flatIdx === activeIndex;
                  return (
                    <button
                      key={item.id}
                      id={`command-option-${item.id}`}
                      type="button"
                      role="option"
                      tabIndex={-1}
                      aria-selected={active}
                      data-cmd-idx={flatIdx}
                      onMouseEnter={() => setActiveIndex(flatIdx)}
                      onClick={() => {
                        onClose();
                        item.onSelect();
                      }}
                      className={`flex min-h-[52px] w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors cursor-pointer ${
                        active
                          ? 'bg-primary-soft/75 text-ink'
                          : 'text-ink-secondary hover:bg-surface-muted/60 hover:text-ink'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-3">
                        <Icon
                          className={`h-4 w-4 shrink-0 ${
                            active ? 'text-primary' : 'text-ink-muted'
                          }`}
                          aria-hidden="true"
                        />
                        <span className="min-w-0">
                          <span className="block truncate text-[13px] font-medium text-ink">
                            {item.label}
                          </span>
                          {item.subtitle && (
                            <span className="block truncate text-[11px] text-ink-muted">
                              {item.subtitle}
                            </span>
                          )}
                        </span>
                      </span>
                      {item.shortcut && (
                        <span className="pr-keyboard-hint shrink-0 font-mono text-[10px] text-ink-muted">
                          {item.shortcut}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>

        {/* Keyboard shortcuts help: visible on an empty query and for
            'shortcuts'/'help' queries. Kept outside the listbox so screen
            readers do not treat it as selectable options. */}
        {showShortcuts && (
          <section
            aria-labelledby="command-palette-shortcuts-heading"
            className="pr-command-palette-shortcuts shrink-0 border-t border-line/60 px-4 py-2.5"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
              <h2
                id="command-palette-shortcuts-heading"
                className="flex items-center gap-1.5 text-[11px] font-medium text-ink-muted"
              >
                <Keyboard className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Keyboard shortcuts
              </h2>
              <p className="text-[11px] text-ink-muted">Alt shortcuts pause while typing</p>
            </div>
            <ul className="mt-1.5 grid grid-cols-2 gap-x-4 gap-y-1">
              {KEYBOARD_SHORTCUTS.map((shortcut) => (
                <li key={shortcut.keys} className="flex min-w-0 items-center gap-2">
                  <kbd className="pr-keyboard-hint shrink-0 rounded-md bg-surface-muted px-1.5 py-0.5 font-mono text-[10px] font-medium text-ink-muted">
                    {shortcut.keys}
                  </kbd>
                  <span className="truncate text-[11px] text-ink-secondary">
                    {shortcut.action}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Footer hint */}
        <div className="pr-keyboard-hint flex shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-line/60 bg-surface-muted/30 px-4 py-2 text-[11px] leading-snug text-ink-muted">
          {!showShortcuts && (
            <span className="min-w-0">↑↓ navigate · Home/End jump · Enter to open or ask Assistant</span>
          )}
          <span className="min-w-0">Central Assistant · changes preview first</span>
        </div>
      </div>
    </div>
  );
}
