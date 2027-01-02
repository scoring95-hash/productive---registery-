import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Download,
  Moon,
  Plus,
  RotateCcw,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  ChapterStatus,
  ClassLevel,
  FeatureToggles,
  NavTab,
  Subject,
  TrackCategory,
} from '../types/study';
import { useStudy } from '../context/StudyContext';
import {
  exportStateAsJson,
  getBudgetTrackers,
  getExecutionBlocks,
  getTodayKey,
  isSundayDate,
} from '../utils/storage';
import { getBackupStatus, validateBackupCandidate } from '../utils/backup';
import { MAX_IMPORT_BYTES } from '../utils/privacyCrypto';
import { STATE_VERSION } from '../data/defaults';
import {
  DEPTH_MODES,
  DepthMode,
  isDarkTheme,
  loadDepthMode,
  loadSurfaceFinish,
  normalizeThemeId,
  saveDepthMode,
  saveSurfaceFinish,
  SURFACE_FINISHES,
  SurfaceFinish,
  THEMES,
} from '../data/themes';
import { BlueprintCategory, WORKSPACE_BLUEPRINTS } from '../data/blueprints';
import {
  isQuickStartDismissed,
  recordProfileUsage,
  setQuickStartDismissed,
} from '../utils/profilePrefs';
import { BudgetBar24h } from './BudgetBar24h';
import { ConfirmDialog } from './ConfirmDialog';
import { NumberInput } from './NumberInput';
import { PlanMetaBudgetPanel } from './PlanMetaBudgetPanel';
import { AssistantActionBar } from './AssistantActionBar';
import { getAssistantPageContext } from '../utils/assistantContext';

const MonthlyFilesPanel = lazy(() =>
  import('./MonthlyFilesPanel').then((m) => ({ default: m.MonthlyFilesPanel }))
);
const PrivacySettingsPanel = lazy(() =>
  import('./PrivacySettingsPanel').then((m) => ({
    default: m.PrivacySettingsPanel,
  }))
);

type CustomizeSection =
  | 'all'
  | 'themes'
  | 'profiles'
  | 'plan'
  | 'schedule'
  | 'labels'
  | 'files'
  | 'privacy'
  | 'data';

const SECTION_TABS: { id: CustomizeSection; label: string }[] = [
  { id: 'themes', label: 'Themes' },
  { id: 'profiles', label: 'Profiles' },
  { id: 'plan', label: 'Plan & Budget' },
  { id: 'schedule', label: 'Schedule & Blocks' },
  { id: 'labels', label: 'Modules & Labels' },
  { id: 'files', label: 'Monthly Files' },
  { id: 'privacy', label: 'Privacy' },
  { id: 'data', label: 'Roadmap & Data' },
  { id: 'all', label: 'Show All' },
];

const STATUS_OPTIONS: ChapterStatus[] = [
  'Done',
  'Needs Practice',
  'Priority Pending',
  'Backlog',
];

const SUNDAY_TASK_KEYS: {
  key: 'milestoneTest' | 'errorLogReview' | 'englishPe' | 'weeklyBuffer';
  label: string;
}[] = [
  { key: 'milestoneTest', label: 'Weekly Check / Test' },
  { key: 'errorLogReview', label: 'Error / Lessons Review' },
  { key: 'englishPe', label: 'Bonus Track Target' },
  { key: 'weeklyBuffer', label: 'Planning / Buffer' },
];

const FEATURE_ITEMS: { key: keyof FeatureToggles; title: string; desc: string }[] = [
  { key: 'showPeosStrip', title: '4-Card Summary Strip', desc: 'Quick progress cards at the top of Today.' },
  { key: 'showBudgetBar', title: '24-Hour Budget Bar', desc: 'Visual sleep, recovery, leisure & focus split.' },
  { key: 'showRecoverySlot', title: 'Recovery / Play / Gym Slot', desc: 'Dedicated movement or break block.' },
  { key: 'showSessionDesk', title: 'Session & Check Desk', desc: 'Log classes, work sprints, or lessons with 2 checks.' },
  { key: 'enableSessionCapGate', title: 'Soft Cap Gate Warning', desc: 'Warn before stacking another session with unchecked practice.' },
  { key: 'showTechBudget', title: 'Screen / Leisure Cap', desc: 'Daily reward or distraction minutes tracker.' },
  { key: 'showWeeklyTargets', title: 'Weekly Targets Panel', desc: 'Progress bars & quick +30m buttons.' },
  { key: 'showSundayReset', title: 'Weekly Reset Mode', desc: 'Optional Sunday review checklist.' },
];

const BLUEPRINT_CATEGORIES: ('All' | BlueprintCategory)[] = [
  'All',
  'School (Class 1–12)',
  'Higher Studies',
  'Work & Skills',
  'Personal',
];

const PROFILE_TAG_BY_ID: Record<string, string> = {
  'school-junior': 'Class 1–5',
  'school-middle': 'School',
  'jee-prep': 'JEE',
  'neet-prep': 'NEET',
  'class-11-12': 'Class 11–12',
  'college-higher': 'Higher Studies',
  'skilled-worker': 'Work & Craft',
  'coding-career': 'Coding',
  'personal-goals': 'Personal',
  'blank-custom': 'Custom',
};

const IDENTITY_FIELDS = [
  { key: 'appName' as const, label: 'App / Workspace Name' },
  { key: 'subtitle' as const, label: 'Dashboard Subtitle' },
  { key: 'itemPlural' as const, label: 'Roadmap Item Word (chapters, projects...)' },
  { key: 'groupALabel' as const, label: 'Group A / Foundation Label' },
  { key: 'groupBLabel' as const, label: 'Group B / Main Track Label' },
  { key: 'bridgeTagLabel' as const, label: 'Foundation Tag Name' },
  { key: 'highRoiTagLabel' as const, label: 'Priority Tag Name' },
];

const TRACK_FIELDS = [
  { key: 'succeedLabel' as const, label: '4th Summary Card Title' },
  { key: 'primaryTrackLabel' as const, label: 'Primary Split Bucket Label' },
  { key: 'secondaryTrackLabel' as const, label: 'Secondary Split Bucket Label' },
  { key: 'bonusTrackLabel' as const, label: 'Bonus Weekly Target Label' },
  { key: 'sessionSingular' as const, label: 'Session Word (Singular)' },
  { key: 'sessionPlural' as const, label: 'Session Word (Plural)' },
  { key: 'pairCheck1Label' as const, label: 'Session Check 1 Label' },
  { key: 'pairCheck2Label' as const, label: 'Session Check 2 Label' },
  { key: 'techLabel' as const, label: 'Screen / Leisure Cap Label' },
];

const REVIEW_FIELDS = [
  { key: 'milestoneLabel' as const, label: 'Checkpoint / Test Label' },
  { key: 'errorLogTitle' as const, label: 'Lessons / Error Log Title' },
  { key: 'grillTitle' as const, label: 'Active Recall Tab Title' },
  { key: 'grillSubtitle' as const, label: 'Active Recall Subtitle' },
];

interface StringListEditorProps {
  title: string;
  description: string;
  placeholder: string;
  items: string[];
  onAdd: (val: string) => void;
  onRemove: (val: string) => void;
}

function StringListEditor({
  title,
  description,
  placeholder,
  items,
  onAdd,
  onRemove,
}: StringListEditorProps) {
  const [draft, setDraft] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) return;
    onAdd(trimmed);
    setDraft('');
  };

  return (
    <div className="pr-card space-y-3 bg-canvas/60 p-4">
      <div>
        <h3 className="text-sm font-semibold text-ink">{title}</h3>
        <p className="mt-0.5 text-xs text-ink-muted">{description}</p>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {items.map((item) => (
          <span
            key={item}
            className="pr-pill inline-flex items-center gap-1.5 border border-line bg-surface pl-3 pr-2 py-1 text-xs text-ink"
          >
            {item}
            <button
              type="button"
              onClick={() => onRemove(item)}
              aria-label={`Remove ${item}`}
              className="inline-flex h-[44px] w-[44px] -my-2 -mr-2 shrink-0 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-surface-muted hover:text-alert cursor-pointer"
            >
              ×
            </button>
          </span>
        ))}
      </div>
      <form onSubmit={handleSubmit} className="flex gap-2">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={placeholder}
          className="pr-control flex-1 min-w-0 min-h-[38px] px-3 py-1.5 text-xs"
        />
        <button
          type="submit"
          className="pr-btn-radius inline-flex min-h-[38px] items-center gap-1 border border-line bg-surface px-3.5 py-1.5 text-xs font-medium text-ink transition-colors hover:border-line-strong hover:bg-surface-muted cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add
        </button>
      </form>
    </div>
  );
}

export function CustomizeView() {
  const {
    state,
    selectedDate,
    updateSettings,
    updateWorkspace,
    updateFeatures,
    updateNavLabels,
    updateStatusLabels,
    addExecutionBlock,
    updateExecutionBlock,
    deleteExecutionBlock,
    moveExecutionBlock,
    setTheme,
    toggleTheme,
    applyBlueprint,
    updateMvdTask,
    addChapter,
    updateChapter,
    deleteChapter,
    addPhase3Milestone,
    deletePhase3Milestone,
    importJsonState,
    markBackupExported,
    resetAllData,
    setActiveTab,
    setPlanImportOpen,
    showToast,
  } = useStudy();

  const ws = state.settings.workspace;
  const executionBlocks = getExecutionBlocks(state.settings);
  const trackers = getBudgetTrackers(state.settings);
  const primaryTracker = trackers.find((t) => t.id === 'tech') ?? trackers[0];
  const activeTheme = normalizeThemeId(state.settings.theme);
  const dark = isDarkTheme(activeTheme);
  const returnLightThemeId = normalizeThemeId(state.settings.lastLightTheme || 'calm');
  const returnLightName =
    THEMES.find((item) => item.id === returnLightThemeId)?.name || 'Minimal Studio';
  const activeThemeName =
    THEMES.find((t) => t.id === activeTheme)?.name || activeTheme;

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [section, setSection] = useState<CustomizeSection>(() => {
    try {
      const requested = window.sessionStorage.getItem('pr-customize-section');
      if (requested) {
        window.sessionStorage.removeItem('pr-customize-section');
        if (
          requested === 'themes' ||
          requested === 'profiles' ||
          requested === 'plan' ||
          requested === 'schedule' ||
          requested === 'labels' ||
          requested === 'files' ||
          requested === 'privacy' ||
          requested === 'data'
        ) {
          return requested;
        }
      }
    } catch {
      // Ignore storage restrictions
    }
    return 'themes';
  });
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [plainExportOpen, setPlainExportOpen] = useState(false);
  const [pendingBlueprintId, setPendingBlueprintId] = useState<string | null>(null);
  const [blueprintCategory, setBlueprintCategory] = useState<'All' | BlueprintCategory>('All');
  const [importError, setImportError] = useState<string | null>(null);
  const [pendingImport, setPendingImport] = useState<{
    text: string;
    summary: string;
  } | null>(null);
  const backupStatus = getBackupStatus(state, getTodayKey());
  const [showSetupCard, setShowSetupCard] = useState<boolean>(() => !isQuickStartDismissed());
  const [surfaceFinish, setSurfaceFinish] = useState<SurfaceFinish>(() => loadSurfaceFinish());
  const [depthMode, setDepthMode] = useState<DepthMode>(() => loadDepthMode());

  useEffect(() => {
    const sync = () => setShowSetupCard(!isQuickStartDismissed());
    const syncFinish = () => setSurfaceFinish(loadSurfaceFinish());
    const syncDepth = () => setDepthMode(loadDepthMode());
    const syncSection = () => {
      try {
        const requested = window.sessionStorage.getItem('pr-customize-section');
        if (
          requested === 'themes' ||
          requested === 'profiles' ||
          requested === 'plan' ||
          requested === 'schedule' ||
          requested === 'labels' ||
          requested === 'files' ||
          requested === 'privacy' ||
          requested === 'data'
        ) {
          window.sessionStorage.removeItem('pr-customize-section');
          setSection(requested);
        }
      } catch {
        // Ignore restricted storage
      }
    };
    window.addEventListener('pr-quick-start-updated', sync);
    window.addEventListener('pr-finish-updated', syncFinish);
    window.addEventListener('pr-depth-updated', syncDepth);
    window.addEventListener('pr-customize-navigate', syncSection);
    window.addEventListener('storage', sync);
    window.addEventListener('storage', syncFinish);
    window.addEventListener('storage', syncDepth);
    return () => {
      window.removeEventListener('pr-quick-start-updated', sync);
      window.removeEventListener('pr-finish-updated', syncFinish);
      window.removeEventListener('pr-depth-updated', syncDepth);
      window.removeEventListener('pr-customize-navigate', syncSection);
      window.removeEventListener('storage', sync);
      window.removeEventListener('storage', syncFinish);
      window.removeEventListener('storage', syncDepth);
    };
  }, []);

  // Add Roadmap Item form
  const [newSubject, setNewSubject] = useState<Subject>(ws.subjects[0] || 'General');
  const [newClass, setNewClass] = useState<ClassLevel>(12);
  const [newTitle, setNewTitle] = useState('');
  const [newStatus, setNewStatus] = useState<ChapterStatus>('Priority Pending');
  const [newIsBridge, setNewIsBridge] = useState(false);
  const [newHighRoi, setNewHighRoi] = useState(false);
  const [newNotes, setNewNotes] = useState('');

  // Add MVD task form
  const [newMvdLabel, setNewMvdLabel] = useState('');
  const [newMvdMin, setNewMvdMin] = useState(30);

  // Add Phase 3 milestone form
  const [newMilestoneLabel, setNewMilestoneLabel] = useState('');
  const [newMilestoneGroup, setNewMilestoneGroup] = useState('');

  useEffect(() => {
    if (!ws.subjects.includes(newSubject) && ws.subjects[0]) {
      setNewSubject(ws.subjects[0]);
    }
  }, [ws.subjects, newSubject]);

  const isSunday = isSundayDate(selectedDate);
  const pendingBlueprint = WORKSPACE_BLUEPRINTS.find((b) => b.id === pendingBlueprintId);
  const visibleBlueprints =
    blueprintCategory === 'All'
      ? WORKSPACE_BLUEPRINTS
      : WORKSPACE_BLUEPRINTS.filter((b) => b.category === blueprintCategory);

  const enabledFeaturesCount = useMemo(
    () => FEATURE_ITEMS.filter((item) => ws.features[item.key]).length,
    [ws.features]
  );

  const show = (target: Exclude<CustomizeSection, 'all'>) =>
    section === 'all' || section === target;

  const handleAddListItem = (
    key: 'subjects' | 'mistakeTypes' | 'testTypes' | 'grillLevels',
    value: string
  ) => {
    const existing = ws[key];
    if (existing.some((x) => x.toLowerCase() === value.toLowerCase())) {
      showToast(`"${value}" is already in the list.`, 'warning');
      return;
    }
    updateWorkspace({ [key]: [...existing, value] });
  };

  const handleRemoveListItem = (
    key: 'subjects' | 'mistakeTypes' | 'testTypes' | 'grillLevels',
    value: string
  ) => {
    const existing = ws[key];
    if (existing.length <= 1) {
      showToast('Keep at least one item in this list.', 'warning');
      return;
    }
    updateWorkspace({ [key]: existing.filter((x) => x !== value) });
  };

  const handleAddChapter = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    addChapter({
      subject: newSubject,
      classLevel: newClass,
      title: newTitle.trim(),
      status: newStatus,
      isBridge: newClass === 11 ? newIsBridge : false,
      highRoi: newHighRoi,
      notes: newNotes.trim() || undefined,
    });
    setNewTitle('');
    setNewNotes('');
    setNewIsBridge(false);
    setNewHighRoi(false);
  };

  const handleAddMvdTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMvdLabel.trim()) return;
    updateSettings({
      mvdTasks: [
        ...state.settings.mvdTasks,
        {
          id: `mvd-${Date.now().toString(36)}`,
          label: newMvdLabel.trim(),
          minutes: Math.max(5, Number(newMvdMin) || 30),
        },
      ],
    });
    setNewMvdLabel('');
  };

  const handleRemoveMvdTask = (id: string) => {
    if (state.settings.mvdTasks.length <= 1) {
      showToast('Keep at least one task in your minimum day floor.', 'warning');
      return;
    }
    updateSettings({
      mvdTasks: state.settings.mvdTasks.filter((t) => t.id !== id),
    });
  };

  const handleAddMilestone = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMilestoneLabel.trim()) return;
    addPhase3Milestone(newMilestoneLabel.trim(), newMilestoneGroup.trim() || 'Final Sprint');
    setNewMilestoneLabel('');
    setNewMilestoneGroup('');
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) {
      setImportError('Backup file is too large (maximum 10 MB).');
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      try {
        const validation = validateBackupCandidate(JSON.parse(text), STATE_VERSION);
        if (!validation.ok || !validation.summary) {
          setImportError(validation.error || 'Import failed.');
          return;
        }
        const sum = validation.summary;
        setImportError(null);
        setPendingImport({
          text,
          summary: `${sum.chapters} roadmap items, ${sum.dailyLogs} daily logs, ${sum.tests} tests, ${sum.errorLog} review entries, ${sum.goals} goals and ${sum.scheduledTasks} scheduled tasks.${validation.warnings.length ? ` ${validation.warnings.join(' ')}` : ''}`,
        });
      } catch {
        setImportError('Could not parse JSON file.');
      }
    };
    reader.onerror = () => setImportError('Unable to read the selected file.');
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="space-y-5 animate-soft-in sm:space-y-7">
      {/* Header + Quick Section Filter */}
      <section className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="pr-heading text-[28px] font-semibold tracking-[-0.025em] text-ink sm:text-[34px]">
              {ws.navLabels.customize}
            </h1>
            <p className="mt-1 text-xs text-ink-muted">
              {activeThemeName}
              {ws.profileTag ? ` · ${ws.profileTag}` : ''}
              {` · ${WORKSPACE_BLUEPRINTS.length} starter tracks · Saved on this device`}
            </p>
          </div>

          <button
            type="button"
            onClick={toggleTheme}
            title={
              dark
                ? `Shift back to ${returnLightName}`
                : 'Shift directly to Obsidian Gold dark mode'
            }
            className="pr-pill inline-flex min-h-[38px] w-fit items-center gap-2 border border-line bg-surface px-4 py-1.5 text-xs font-medium text-ink shadow-xs transition-colors hover:border-line-strong hover:bg-surface-muted cursor-pointer"
          >
            {dark ? (
              <>
                <Sun className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                <span>Back to {returnLightName}</span>
              </>
            ) : (
              <>
                <Moon className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                <span>Shift to Dark Mode</span>
              </>
            )}
          </button>
        </div>

        {/* Section Jump Tabs */}
        <div
          role="tablist"
          aria-label="Customization sections"
          className="pr-scroll-x pr-segmented inline-flex max-w-full items-center gap-0.5 rounded-full p-1"
        >
          {SECTION_TABS.map((tab) => {
            const active = section === tab.id;
            return (
              <button
                key={tab.id}
                id={`customize-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                onClick={() => setSection(tab.id)}
                onKeyDown={(e) => {
                  if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) return;
                  e.preventDefault();
                  const index = SECTION_TABS.findIndex((item) => item.id === tab.id);
                  const next =
                    e.key === 'Home'
                      ? SECTION_TABS[0]
                      : e.key === 'End'
                        ? SECTION_TABS[SECTION_TABS.length - 1]
                        : SECTION_TABS[
                            (index + (e.key === 'ArrowRight' ? 1 : -1) + SECTION_TABS.length) %
                              SECTION_TABS.length
                          ];
                  setSection(next.id);
                  window.requestAnimationFrame(() =>
                    document.getElementById(`customize-tab-${next.id}`)?.focus()
                  );
                }}
                className={`pr-pill min-h-[44px] shrink-0 px-3.5 py-1.5 text-xs whitespace-nowrap transition-all duration-150 cursor-pointer ${
                  active
                    ? 'bg-surface font-semibold text-ink shadow-xs'
                    : 'font-medium text-ink-muted hover:text-ink'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </section>

      <AssistantActionBar
        compact
        context={getAssistantPageContext('customize', {
          subject: newSubject,
          customizeSection: section,
        })}
      />

      {/* 1. Theme Gallery */}
      {show('themes') && (
        <section className="pr-panel p-4 space-y-5 sm:p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="pr-heading-sm text-base font-bold text-ink">Themes</h2>
              <p className="mt-0.5 text-xs text-ink-secondary">
                Five calm light palettes and one dark mode tuned for clarity — click the active theme again to shift between light and dark.
              </p>
            </div>
            <span className="text-xs font-medium text-ink-muted tabular-nums">
              Active: <strong className="font-semibold text-ink">{activeThemeName}</strong>
              <span aria-hidden="true"> · </span>
              <span>{dark ? 'Dark' : 'Light'}</span>
            </span>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {THEMES.map((t) => {
              const selected = t.id === activeTheme;
              const tileIsDark = isDarkTheme(t.id);
              const p = t.preview;
              const toggleHint = selected
                ? tileIsDark
                  ? `Click for ${returnLightName}`
                  : 'Click for Dark'
                : t.isDefault
                  ? 'Default'
                  : tileIsDark
                    ? 'Dark'
                    : 'Light';
              return (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setTheme(t.id)}
                  title={
                    selected
                      ? tileIsDark
                        ? `Shift back to ${returnLightName}`
                        : 'Shift directly to Obsidian Gold dark mode'
                      : `Switch to ${t.name}`
                  }
                  className={`group flex flex-col overflow-hidden rounded-2xl p-0 text-left transition-all duration-200 hover:-translate-y-0.5 active:scale-[0.99] cursor-pointer ${
                    selected
                      ? 'bg-surface ring-2 ring-primary shadow-md'
                      : 'bg-surface ring-1 ring-line/75 hover:ring-line-strong hover:shadow-md'
                  }`}
                >
                  {/* Miniature live workspace preview */}
                  <div
                    className="relative h-28 w-full overflow-hidden border-b p-3.5 transition-transform duration-300"
                    style={{
                      backgroundColor: p.canvas,
                      backgroundImage: `radial-gradient(85% 95% at 10% 0%, ${p.ambient} 0%, transparent 72%)`,
                      borderColor: p.border,
                    }}
                    aria-hidden="true"
                  >
                    <div className="flex h-full gap-2.5">
                      {/* Mini sidebar rail */}
                      <div
                        className="flex w-8 shrink-0 flex-col items-center gap-1.5 rounded-lg border py-2"
                        style={{
                          backgroundColor: p.surface,
                          borderColor: p.border,
                        }}
                      >
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: p.primary }}
                        />
                        <span
                          className="h-1 w-4 rounded-full opacity-35"
                          style={{ backgroundColor: p.ink }}
                        />
                        <span
                          className="h-1 w-4 rounded-full opacity-20"
                          style={{ backgroundColor: p.ink }}
                        />
                        <span
                          className="mt-auto h-1 w-3 rounded-full"
                          style={{ backgroundColor: p.accent }}
                        />
                      </div>

                      {/* Mini main grid */}
                      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                        {/* Mini header bar */}
                        <div className="flex items-center justify-between gap-2 px-0.5">
                          <span
                            className="h-1.5 w-14 rounded-full opacity-75"
                            style={{ backgroundColor: p.ink }}
                          />
                          <div className="flex items-center gap-1">
                            <span
                              className="h-2 w-2 rounded-full"
                              style={{ backgroundColor: p.primary }}
                            />
                            <span
                              className="h-2 w-2 rounded-full"
                              style={{ backgroundColor: p.accent }}
                            />
                          </div>
                        </div>

                        {/* Mini KPI row */}
                        <div className="grid flex-1 grid-cols-3 gap-1.5">
                          {/* Featured lacquered hero card */}
                          <div
                            className="flex flex-col justify-between rounded-lg p-2 shadow-xs"
                            style={{
                              backgroundImage: `linear-gradient(155deg, ${p.hero} 0%, ${p.heroEnd} 100%)`,
                            }}
                          >
                            <span
                              className="h-1 w-5 rounded-full opacity-55"
                              style={{ backgroundColor: p.heroInk }}
                            />
                            <span
                              className="h-2 w-7 rounded-full opacity-90"
                              style={{ backgroundColor: p.heroInk }}
                            />
                          </div>

                          {/* Mini porcelain cards */}
                          <div
                            className="col-span-2 flex flex-col justify-between rounded-lg border p-2"
                            style={{
                              backgroundColor: p.surface,
                              borderColor: p.border,
                            }}
                          >
                            <div className="flex items-center justify-between">
                              <span
                                className="h-1 w-9 rounded-full opacity-35"
                                style={{ backgroundColor: p.ink }}
                              />
                              <span
                                className="h-1.5 w-4 rounded-full"
                                style={{ backgroundColor: p.accent }}
                              />
                            </div>
                            <div className="space-y-1">
                              <span
                                className="block h-1.5 w-full rounded-full opacity-15"
                                style={{ backgroundColor: p.ink }}
                              />
                              <span
                                className="block h-1.5 w-3/4 rounded-full"
                                style={{ backgroundColor: p.primary }}
                              />
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Selected check badge pinned softly inside preview */}
                    {selected && (
                      <span className="absolute top-2.5 right-2.5 inline-flex h-5 w-5 items-center justify-center rounded-full bg-primary text-primary-ink shadow-sm ring-2 ring-surface">
                        <Check className="h-3 w-3" aria-hidden="true" />
                      </span>
                    )}
                  </div>

                  {/* Theme details footer */}
                  <div className="flex flex-1 flex-col gap-1.5 p-4">
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="pr-heading text-[15px] font-semibold tracking-[-0.015em] text-ink">
                        {t.name}
                      </p>
                      <span
                        className={`text-[11px] font-medium whitespace-nowrap ${
                          selected ? 'text-primary' : 'text-ink-muted'
                        }`}
                      >
                        {toggleHint}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="flex items-center -space-x-1" aria-hidden="true">
                        {t.swatches.map((hex, i) => (
                          <span
                            key={i}
                            style={{ backgroundColor: hex }}
                            className="h-3.5 w-3.5 rounded-full ring-2 ring-surface shadow-xs"
                          />
                        ))}
                      </span>
                      <span className="text-[11px] font-medium capitalize text-ink-muted">
                        {t.mode.replace(/^(main|light|dark)\s*·\s*/i, '')}
                      </span>
                    </div>

                    <p className="mt-0.5 text-xs leading-relaxed text-ink-secondary">
                      {t.description}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Surface Finish & Active Palette Bar */}
          <div className="flex flex-col gap-4 border-t border-line/70 pt-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-ink">Surface finish</p>
              <div
                className="pr-segmented inline-flex flex-wrap items-center gap-0.5 rounded-full p-1"
                role="group"
                aria-label="Surface finish"
              >
                {SURFACE_FINISHES.map((item) => {
                  const active = surfaceFinish === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setSurfaceFinish(item.id);
                        saveSurfaceFinish(item.id);
                      }}
                      title={item.hint}
                      className={`pr-pill min-h-[32px] px-3.5 py-1 text-xs transition-all duration-150 cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-surface font-semibold text-ink shadow-xs'
                          : 'font-medium text-ink-muted hover:text-ink'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-ink-muted">
                {SURFACE_FINISHES.find((f) => f.id === surfaceFinish)?.hint}
              </p>
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-ink">3D depth</p>
              <div
                className="pr-segmented inline-flex flex-wrap items-center gap-0.5 rounded-full p-1"
                role="group"
                aria-label="3D depth"
              >
                {DEPTH_MODES.map((item) => {
                  const active = depthMode === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setDepthMode(item.id);
                        saveDepthMode(item.id);
                      }}
                      title={item.hint}
                      className={`pr-pill min-h-[32px] px-3.5 py-1 text-xs transition-all duration-150 cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-surface font-semibold text-ink shadow-xs'
                          : 'font-medium text-ink-muted hover:text-ink'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-ink-muted">
                {DEPTH_MODES.find((d) => d.id === depthMode)?.hint}
              </p>
            </div>

            {/* Active Palette Swatch Trio */}
            <div className="flex flex-wrap items-center gap-3">
              {(
                [
                  { label: 'Canvas', bg: 'var(--bg-canvas)' },
                  { label: 'Surface', bg: 'var(--bg-surface)' },
                  { label: 'Primary', bg: 'var(--accent-primary)' },
                  { label: 'Accent', bg: 'var(--accent-boards)' },
                ] as const
              ).map((sw) => (
                <div key={sw.label} className="flex items-center gap-2">
                  <span
                    className="h-6 w-6 rounded-lg border border-line-strong/60 shadow-xs"
                    style={{ backgroundColor: sw.bg }}
                    aria-hidden="true"
                  />
                  <span className="text-[11px] font-medium text-ink-muted">{sw.label}</span>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* 2. Plan Header, Hour Budget & Protected Recharge Dates */}
      {show('plan') && <PlanMetaBudgetPanel />}

      {/* 3. Starter Profiles (JEE, NEET, Class 11–12 Boards, Higher Studies, Work & Personal) */}
      {show('profiles') && (
        <section className="pr-panel p-4 space-y-4 sm:p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="pr-heading-sm text-base font-bold text-ink">
                Starter Profiles
              </h2>
              <p className="mt-0.5 text-xs text-ink-secondary">
                Pick a clean template to match your track — JEE, NEET, pure Class 11–12 studies, university, work, or personal goals. All profiles start blank with your theme kept intact.
              </p>
            </div>
            <div className="pr-scroll-x pr-segmented inline-flex w-fit max-w-full items-center gap-0.5 rounded-full p-1 sm:shrink-0">
              {BLUEPRINT_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setBlueprintCategory(cat)}
                  className={`pr-pill min-h-[30px] shrink-0 px-3 py-1 text-xs whitespace-nowrap transition-all cursor-pointer ${
                    blueprintCategory === cat
                      ? 'bg-surface font-semibold text-ink shadow-xs'
                      : 'font-medium text-ink-muted hover:text-ink'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {visibleBlueprints.map((bp) => {
              const expectedTag = PROFILE_TAG_BY_ID[bp.id];
              const isCurrent =
                Boolean(expectedTag) &&
                Boolean(ws.profileTag) &&
                ws.profileTag?.toLowerCase() === expectedTag.toLowerCase();
              return (
                <article
                  key={bp.id}
                  className={`pr-card flex flex-col justify-between gap-4 p-4 transition-colors sm:p-5 ${
                    isCurrent
                      ? 'border-primary/60 bg-primary-soft/30'
                      : 'bg-canvas hover:border-line-strong'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-medium text-ink-muted">
                        {bp.category}
                      </p>
                      {isCurrent && (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-ink">
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          Current
                        </span>
                      )}
                    </div>
                    <h3 className="mt-1.5 pr-heading text-[15px] font-bold leading-snug text-ink">
                      {bp.name}
                    </h3>
                    <p className="mt-0.5 text-xs font-medium text-ink-muted">
                      {bp.tagline}
                    </p>
                    <p className="mt-2 text-xs leading-relaxed text-ink-secondary">
                      {bp.description}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPendingBlueprintId(bp.id)}
                    className={`pr-btn-radius min-h-[40px] w-full px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                      isCurrent
                        ? 'border border-line-strong bg-surface text-ink hover:bg-surface-muted'
                        : 'border border-line bg-surface text-ink hover:border-primary hover:bg-primary hover:text-primary-ink'
                    }`}
                  >
                    {isCurrent ? 'Reapply Profile' : 'Use Profile'}
                  </button>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* 4. Schedule, Daily Blocks, Rules & Weekly Reset */}
      {show('schedule') && (
        <>
          <section className="pr-panel p-4 space-y-5 sm:p-6">
            <div>
              <h2 className="pr-heading-sm text-base font-bold text-ink">
                Schedule & Daily Limits
              </h2>
              <p className="mt-0.5 text-xs text-ink-secondary">
                Set sleep, recovery, daily block targets, and screen caps. Watch your 24-hour balance update live.
              </p>
            </div>

            <div className="pr-card bg-canvas p-4">
              <BudgetBar24h settings={state.settings} isSunday={isSunday} />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <label className="space-y-1.5 text-xs font-medium text-ink-secondary">
                <span className="flex justify-between">
                  <span>Sleep Target (hrs)</span>
                  <span className="font-mono tabular-nums text-ink">
                    {state.settings.sleepHours}h
                  </span>
                </span>
                <input
                  type="range"
                  min={5}
                  max={12}
                  step={0.5}
                  value={state.settings.sleepHours}
                  onChange={(e) => updateSettings({ sleepHours: Number(e.target.value) })}
                  className="w-full accent-primary"
                />
              </label>

              <label className="space-y-1.5 text-xs font-medium text-ink-secondary">
                <span className="flex justify-between">
                  <span>Recovery / Play (hrs)</span>
                  <span className="font-mono tabular-nums text-ink">
                    {state.settings.gymHours}h
                  </span>
                </span>
                <input
                  type="range"
                  min={0}
                  max={4}
                  step={0.5}
                  value={state.settings.gymHours}
                  onChange={(e) => updateSettings({ gymHours: Number(e.target.value) })}
                  className="w-full accent-primary"
                />
              </label>

              <div className="space-y-1.5 text-xs font-medium text-ink-secondary">
                <span>Recovery Slot Position</span>
                <div className="pr-card grid grid-cols-2 gap-1 bg-surface-muted/60 p-1">
                  {(['morning', 'evening'] as const).map((win) => (
                    <button
                      key={win}
                      type="button"
                      onClick={() =>
                        updateSettings({
                          gymWindow: win,
                          gymTimeLabel: win === 'morning' ? '6:30–8:00 AM' : '4:30–6:00 PM',
                        })
                      }
                      className={`pr-btn-radius min-h-[34px] py-1.5 text-xs font-medium capitalize transition-colors cursor-pointer ${
                        state.settings.gymWindow === win
                          ? 'bg-primary font-semibold text-primary-ink'
                          : 'text-ink-secondary hover:text-ink'
                      }`}
                    >
                      {win}
                    </button>
                  ))}
                </div>
              </div>

              <label className="space-y-1.5 text-xs font-medium text-ink-secondary">
                <span>Recovery Time Label</span>
                <input
                  type="text"
                  value={state.settings.gymTimeLabel}
                  onChange={(e) => updateSettings({ gymTimeLabel: e.target.value })}
                  className="pr-control min-h-[38px] w-full px-3 py-2 font-mono text-xs"
                />
              </label>

              <label className="space-y-1.5 text-xs font-medium text-ink-secondary">
                <span>Cap Mon–Sat (min)</span>
                <NumberInput
                  min={0}
                  max={480}
                  step={5}
                  value={
                    primaryTracker ? primaryTracker.weekdayCapMin : state.settings.techWeekdayCapMin
                  }
                  onCommit={(val) => {
                    if (primaryTracker) {
                      updateSettings({
                        customTrackers: trackers.map((t) =>
                          t.id === primaryTracker.id ? { ...t, weekdayCapMin: val } : t
                        ),
                        ...(primaryTracker.id === 'tech' ? { techWeekdayCapMin: val } : {}),
                      });
                    } else {
                      updateSettings({ techWeekdayCapMin: val });
                    }
                  }}
                  className="pr-control min-h-[38px] w-full px-3 py-2 font-mono text-xs tabular-nums"
                />
              </label>

              <label className="space-y-1.5 text-xs font-medium text-ink-secondary">
                <span>Cap Sunday (min)</span>
                <NumberInput
                  min={0}
                  max={600}
                  step={15}
                  value={
                    primaryTracker ? primaryTracker.sundayCapMin : state.settings.techSundayCapMin
                  }
                  onCommit={(val) => {
                    if (primaryTracker) {
                      updateSettings({
                        customTrackers: trackers.map((t) =>
                          t.id === primaryTracker.id ? { ...t, sundayCapMin: val } : t
                        ),
                        ...(primaryTracker.id === 'tech' ? { techSundayCapMin: val } : {}),
                      });
                    } else {
                      updateSettings({ techSundayCapMin: val });
                    }
                  }}
                  className="pr-control min-h-[38px] w-full px-3 py-2 font-mono text-xs tabular-nums"
                />
              </label>

              {executionBlocks.map((block) => (
                <label
                  key={block.id}
                  className="space-y-1.5 text-xs font-medium text-ink-secondary"
                >
                  <span className="block truncate" title={block.title}>
                    {block.title.split('·')[0]?.trim() || 'Block'} Target (hrs)
                  </span>
                  <NumberInput
                    min={0.25}
                    max={12}
                    step={0.25}
                    value={block.targetHours}
                    onCommit={(val) =>
                      updateExecutionBlock(block.id, { targetHours: val })
                    }
                    className="pr-control min-h-[38px] w-full px-3 py-2 font-mono text-xs tabular-nums"
                  />
                </label>
              ))}

              <label className="space-y-1.5 text-xs font-medium text-ink-secondary">
                <span>Streak Daily Minimum (min)</span>
                <NumberInput
                  min={15}
                  max={480}
                  step={15}
                  value={state.settings.streakMinStudyMin}
                  onCommit={(val) => updateSettings({ streakMinStudyMin: val })}
                  className="pr-control min-h-[38px] w-full px-3 py-2 font-mono text-xs tabular-nums"
                />
              </label>

              <label className="space-y-1.5 text-xs font-medium text-ink-secondary">
                <span>Default Session Length (min)</span>
                <NumberInput
                  min={5}
                  max={240}
                  step={5}
                  value={ws.defaultSessionDurationMin}
                  onCommit={(val) =>
                    updateWorkspace({ defaultSessionDurationMin: val })
                  }
                  className="pr-control min-h-[38px] w-full px-3 py-2 font-mono text-xs tabular-nums"
                />
              </label>
            </div>
          </section>

          <section className="pr-panel p-4 space-y-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="pr-heading-sm text-base font-bold text-ink">
                  Daily Blocks & Weekly Reset
                </h2>
                <p className="mt-0.5 text-xs text-ink-secondary">
                  Add, reorder, or rename your daily focus and break blocks ({executionBlocks.length} active).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => addExecutionBlock({ isRecovery: false })}
                  className="pr-btn-radius inline-flex min-h-[38px] items-center gap-1.5 bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-ink hover:bg-primary-hover cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add Focus Block
                </button>
                <button
                  type="button"
                  onClick={() => addExecutionBlock({ isRecovery: true })}
                  className="pr-btn-radius inline-flex min-h-[38px] items-center gap-1.5 border border-line bg-surface px-3.5 py-1.5 text-xs font-medium text-ink hover:border-line-strong hover:bg-surface-muted cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add Break
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {executionBlocks.map((block, idx) => (
                <div key={block.id} className="pr-card space-y-2.5 bg-canvas/60 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveExecutionBlock(block.id, 'up')}
                        aria-label={`Move ${block.title} up`}
                        className="pr-btn-radius inline-flex h-8 w-8 items-center justify-center border border-line bg-surface text-ink-secondary hover:text-ink disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                      >
                        <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === executionBlocks.length - 1}
                        onClick={() => moveExecutionBlock(block.id, 'down')}
                        aria-label={`Move ${block.title} down`}
                        className="pr-btn-radius inline-flex h-8 w-8 items-center justify-center border border-line bg-surface text-ink-secondary hover:text-ink disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                      >
                        <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <p className="pl-1 text-xs font-semibold text-ink">
                        Block {idx + 1}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          updateExecutionBlock(block.id, { isRecovery: !block.isRecovery })
                        }
                        className={`pr-pill min-h-[30px] border px-2.5 py-0.5 text-[11px] font-medium cursor-pointer ${
                          block.isRecovery
                            ? 'border-recovery bg-recovery text-recovery-ink'
                            : 'border-line bg-surface text-ink hover:border-line-strong'
                        }`}
                      >
                        {block.isRecovery ? 'Break / Rest' : 'Focus'}
                      </button>
                      {!block.isRecovery && (
                        <select
                          value={block.track}
                          onChange={(e) =>
                            updateExecutionBlock(block.id, {
                              track: e.target.value as TrackCategory,
                            })
                          }
                          aria-label={`${block.title} balance bucket`}
                          className="pr-control min-h-[30px] px-2 py-1 text-[11px]"
                        >
                          <option value="main12" className="bg-surface text-ink">
                            Bucket: {ws.primaryTrackLabel}
                          </option>
                          <option value="bridgeOrBacklog" className="bg-surface text-ink">
                            Bucket: {ws.secondaryTrackLabel}
                          </option>
                          <option value="langPe" className="bg-surface text-ink">
                            Bucket: {ws.bonusTrackLabel}
                          </option>
                        </select>
                      )}
                      <button
                        type="button"
                        disabled={executionBlocks.length <= 1}
                        onClick={() => deleteExecutionBlock(block.id)}
                        aria-label={`Remove ${block.title}`}
                        title={
                          executionBlocks.length <= 1
                            ? 'Keep at least 1 block'
                            : `Remove ${block.title}`
                        }
                        className="pr-btn-radius inline-flex h-8 w-8 items-center justify-center border border-line bg-surface text-ink-secondary hover:border-alert/50 hover:text-alert disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                    <input
                      value={block.title}
                      onChange={(e) =>
                        updateExecutionBlock(block.id, { title: e.target.value })
                      }
                      placeholder="Title"
                      className="pr-control min-h-[36px] px-2.5 py-1.5 text-xs sm:col-span-2"
                    />
                    <input
                      value={block.peosLabel}
                      onChange={(e) =>
                        updateExecutionBlock(block.id, { peosLabel: e.target.value })
                      }
                      placeholder="Tag"
                      className="pr-control min-h-[36px] px-2.5 py-1.5 text-xs"
                    />
                    <div className="flex items-center gap-1">
                      <NumberInput
                        min={0.25}
                        max={12}
                        step={0.25}
                        value={block.targetHours}
                        onCommit={(val) =>
                          updateExecutionBlock(block.id, { targetHours: val })
                        }
                        aria-label={`${block.title} target hours`}
                        className="pr-control min-h-[36px] w-full px-2 py-1.5 text-right font-mono text-xs tabular-nums"
                      />
                      <span className="text-[11px] text-ink-secondary">h</span>
                    </div>
                  </div>
                  <input
                    value={block.subtitle}
                    onChange={(e) =>
                      updateExecutionBlock(block.id, { subtitle: e.target.value })
                    }
                    placeholder="Subtitle / focus description"
                    className="pr-control min-h-[36px] w-full px-2.5 py-1.5 text-xs"
                  />
                </div>
              ))}
            </div>

            <div className="space-y-3 border-t border-line pt-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="space-y-1 text-xs font-medium text-ink-secondary">
                  <span>Weekly Reset Heading</span>
                  <input
                    value={ws.sundayTitle}
                    onChange={(e) => updateWorkspace({ sundayTitle: e.target.value })}
                    className="pr-control min-h-[38px] w-full px-3 py-2 text-xs"
                  />
                </label>
                <label className="space-y-1 text-xs font-medium text-ink-secondary">
                  <span>Weekly Reset Subtitle</span>
                  <input
                    value={ws.sundaySubtitle}
                    onChange={(e) => updateWorkspace({ sundaySubtitle: e.target.value })}
                    className="pr-control min-h-[38px] w-full px-3 py-2 text-xs"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {SUNDAY_TASK_KEYS.map(({ key, label }) => {
                  const task = ws.sundayTasks[key];
                  return (
                    <div key={key} className="pr-card space-y-1.5 bg-canvas/60 p-3.5">
                      <p className="text-xs font-medium text-ink-muted">{label}</p>
                      <input
                        value={task.title}
                        onChange={(e) =>
                          updateWorkspace({
                            sundayTasks: {
                              ...ws.sundayTasks,
                              [key]: { ...task, title: e.target.value },
                            },
                          })
                        }
                        className="pr-control min-h-[36px] w-full px-2.5 py-1.5 text-xs"
                      />
                      <input
                        value={task.meta}
                        onChange={(e) =>
                          updateWorkspace({
                            sundayTasks: {
                              ...ws.sundayTasks,
                              [key]: { ...task, meta: e.target.value },
                            },
                          })
                        }
                        placeholder="Helper note"
                        className="pr-control min-h-[36px] w-full px-2.5 py-1.5 text-xs text-ink-secondary"
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          <section className="pr-panel p-4 space-y-5 sm:p-6">
            <div>
              <h2 className="pr-heading-sm text-base font-bold text-ink">
                Rules & Minimum Day Floor
              </h2>
              <p className="mt-0.5 text-xs text-ink-secondary">
                Tune your daily soft cap, split ratio, review interval, and the light fallback checklist for busy days.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <label className="space-y-1.5 text-xs font-medium text-ink-secondary">
                <span>Daily {ws.sessionSingular} Soft Cap</span>
                <NumberInput
                  min={1}
                  max={12}
                  value={state.settings.pwLectureCap}
                  onCommit={(val) => updateSettings({ pwLectureCap: val })}
                  className="pr-control min-h-[38px] w-full px-3 py-2 font-mono text-xs tabular-nums"
                />
              </label>

              <label className="space-y-1.5 text-xs font-medium text-ink-secondary">
                <span className="flex justify-between">
                  <span>Primary / Secondary Split</span>
                  <span className="font-mono tabular-nums text-ink">
                    {state.settings.main12SplitPct}/{100 - state.settings.main12SplitPct}
                  </span>
                </span>
                <input
                  type="range"
                  min={50}
                  max={95}
                  step={5}
                  value={state.settings.main12SplitPct}
                  onChange={(e) =>
                    updateSettings({ main12SplitPct: Number(e.target.value) })
                  }
                  className="w-full accent-primary"
                />
              </label>

              <label className="space-y-1.5 text-xs font-medium text-ink-secondary">
                <span>Default Time-Box (days)</span>
                <NumberInput
                  min={1}
                  max={60}
                  value={state.settings.defaultTimeBoxDays}
                  onCommit={(val) => updateSettings({ defaultTimeBoxDays: val })}
                  className="pr-control min-h-[38px] w-full px-3 py-2 font-mono text-xs tabular-nums"
                />
              </label>

              <label className="space-y-1.5 text-xs font-medium text-ink-secondary">
                <span>{ws.milestoneLabel} Interval (days)</span>
                <NumberInput
                  min={3}
                  max={90}
                  value={state.settings.testLockIntervalDays}
                  onCommit={(val) => updateSettings({ testLockIntervalDays: val })}
                  className="pr-control min-h-[38px] w-full px-3 py-2 font-mono text-xs tabular-nums"
                />
              </label>

              <label className="space-y-1.5 text-xs font-medium text-ink-secondary">
                <span>Postponement Warning (days)</span>
                <NumberInput
                  min={1}
                  max={30}
                  value={state.settings.maxPostponeDays}
                  onCommit={(val) => updateSettings({ maxPostponeDays: val })}
                  className="pr-control min-h-[38px] w-full px-3 py-2 font-mono text-xs tabular-nums"
                />
              </label>

              <label className="space-y-1.5 text-xs font-medium text-ink-secondary">
                <span>{ws.bonusTrackLabel} Weekly (hrs)</span>
                <NumberInput
                  min={0.5}
                  max={30}
                  step={0.5}
                  value={state.settings.weeklyLangPeTargetHrs}
                  onCommit={(val) => updateSettings({ weeklyLangPeTargetHrs: val })}
                  className="pr-control min-h-[38px] w-full px-3 py-2 font-mono text-xs tabular-nums"
                />
              </label>

              <label className="space-y-1.5 text-xs font-medium text-ink-secondary">
                <span>Minimum Day Target (hrs)</span>
                <NumberInput
                  min={0.25}
                  max={6}
                  step={0.25}
                  value={state.settings.mvdFloorHours}
                  onCommit={(val) => updateSettings({ mvdFloorHours: val })}
                  className="pr-control min-h-[38px] w-full px-3 py-2 font-mono text-xs tabular-nums"
                />
              </label>
            </div>

            <div className="space-y-2.5 border-t border-line pt-4">
              <p className="text-xs font-semibold text-ink">Light Day Checklist</p>
              <div className="space-y-2">
                {state.settings.mvdTasks.map((t) => (
                  <div
                    key={t.id}
                    className="pr-card flex flex-wrap items-center gap-2 bg-canvas px-3 py-2 text-xs"
                  >
                    <input
                      value={t.label}
                      onChange={(e) => updateMvdTask(t.id, { label: e.target.value })}
                      aria-label={`Minimum day task: ${t.label}`}
                      className="pr-control min-h-[36px] flex-1 min-w-[180px] px-2.5 py-1 text-xs"
                    />
                    <div className="flex items-center gap-1.5 shrink-0">
                      <NumberInput
                        min={5}
                        max={240}
                        step={5}
                        value={t.minutes}
                        onCommit={(val) => updateMvdTask(t.id, { minutes: val })}
                        aria-label={`Minutes for ${t.label}`}
                        className="pr-control min-h-[36px] w-16 px-2 py-1 text-right font-mono text-xs tabular-nums"
                      />
                      <span className="font-mono text-ink-muted">m</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveMvdTask(t.id)}
                        aria-label={`Remove ${t.label}`}
                        className="pr-btn-radius inline-flex h-9 w-9 items-center justify-center text-ink-muted hover:bg-surface-muted hover:text-alert cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              <form onSubmit={handleAddMvdTask} className="flex flex-wrap gap-2">
                <input
                  placeholder="Add a quick fallback task..."
                  value={newMvdLabel}
                  onChange={(e) => setNewMvdLabel(e.target.value)}
                  className="pr-control min-h-[38px] flex-1 min-w-[200px] px-3 py-1.5 text-xs"
                />
                <NumberInput
                  min={5}
                  max={240}
                  step={5}
                  value={newMvdMin}
                  onCommit={setNewMvdMin}
                  aria-label="New minimum day task minutes"
                  className="pr-control min-h-[38px] w-20 px-2.5 py-1.5 font-mono text-xs tabular-nums"
                />
                <button
                  type="submit"
                  className="pr-btn-radius min-h-[38px] border border-line bg-surface px-4 py-1.5 text-xs font-medium text-ink hover:border-line-strong hover:bg-surface-muted cursor-pointer"
                >
                  Add Task
                </button>
              </form>
            </div>
          </section>
        </>
      )}

      {/* 5. Modules, Identity, Labels & Dropdown Lists */}
      {show('labels') && (
        <>
          <section className="pr-panel p-4 space-y-4 sm:p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h2 className="pr-heading-sm text-base font-bold text-ink">
                  Show or Hide Modules
                </h2>
                <p className="mt-0.5 text-xs text-ink-secondary">
                  Keep your workspace calm and minimal by turning off any section you don’t use.
                </p>
              </div>
              <span className="text-xs font-medium tabular-nums text-ink-muted">
                {enabledFeaturesCount + (showSetupCard ? 1 : 0)} of {FEATURE_ITEMS.length + 1} enabled
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              <label
                className={`pr-card flex min-h-[60px] items-start gap-3 p-3.5 text-xs cursor-pointer transition-colors ${
                  showSetupCard
                    ? 'border-primary/45 bg-primary-soft/30'
                    : 'bg-canvas/55 hover:border-line-strong'
                }`}
              >
                <input
                  type="checkbox"
                  checked={showSetupCard}
                  onChange={(e) => {
                    const enabled = e.target.checked;
                    setShowSetupCard(enabled);
                    setQuickStartDismissed(!enabled);
                    showToast(
                      enabled
                        ? 'Overview Setup Card is now visible.'
                        : 'Overview Setup Card hidden.',
                      'info'
                    );
                  }}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
                />
                <div>
                  <p className="font-semibold text-ink">Overview Setup Card</p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-ink-secondary">
                    3-step starter card for tracks, plan import, and local AI pace check.
                  </p>
                </div>
              </label>

              {FEATURE_ITEMS.map((item) => {
                const enabled = ws.features[item.key];
                return (
                  <label
                    key={item.key}
                    className={`pr-card flex min-h-[60px] items-start gap-3 p-3.5 text-xs cursor-pointer transition-colors ${
                      enabled
                        ? 'border-primary/45 bg-primary-soft/30'
                        : 'bg-canvas/55 hover:border-line-strong'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={enabled}
                      onChange={(e) => updateFeatures({ [item.key]: e.target.checked })}
                      className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
                    />
                    <div>
                      <p className="font-semibold text-ink">{item.title}</p>
                      <p className="mt-0.5 text-[11px] leading-relaxed text-ink-secondary">
                        {item.desc}
                      </p>
                    </div>
                  </label>
                );
              })}
            </div>
          </section>

          <section className="pr-panel p-4 space-y-6 sm:p-6">
            <div>
              <h2 className="pr-heading-sm text-base font-bold text-ink">
                Identity, Tabs & Vocabulary
              </h2>
              <p className="mt-0.5 text-xs text-ink-secondary">
                Rename tabs, statuses, and headings so every screen uses language that feels natural to you.
              </p>
            </div>

            {/* Group 1: Workspace Identity */}
            <div className="space-y-3">
              <h3 className="text-xs font-semibold text-ink">Workspace Identity</h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <label className="space-y-1 text-xs font-medium text-ink-secondary">
                  <span>Your Name / Callsign</span>
                  <input
                    value={state.settings.studentName}
                    onChange={(e) => updateSettings({ studentName: e.target.value })}
                    placeholder="e.g. Aarav, Priya, Studio"
                    className="pr-control min-h-[38px] w-full px-3 py-2 text-xs"
                  />
                </label>
                <label className="space-y-1 text-xs font-medium text-ink-secondary">
                  <span>Role / Track Label</span>
                  <input
                    value={ws.profileTag || ''}
                    onChange={(e) => updateWorkspace({ profileTag: e.target.value })}
                    placeholder="e.g. JEE, NEET, Class 11–12"
                    className="pr-control min-h-[38px] w-full px-3 py-2 text-xs"
                  />
                </label>
                {IDENTITY_FIELDS.map((field) => (
                  <label
                    key={field.key}
                    className="space-y-1 text-xs font-medium text-ink-secondary"
                  >
                    <span>{field.label}</span>
                    <input
                      value={ws[field.key]}
                      onChange={(e) => updateWorkspace({ [field.key]: e.target.value })}
                      className="pr-control min-h-[38px] w-full px-3 py-2 text-xs"
                    />
                  </label>
                ))}
              </div>
            </div>

            {/* Group 2: Tracks & Sessions */}
            <div className="space-y-3 border-t border-line pt-5">
              <h3 className="text-xs font-semibold text-ink">Tracks & Sessions</h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {TRACK_FIELDS.map((field) => (
                  <label
                    key={field.key}
                    className="space-y-1 text-xs font-medium text-ink-secondary"
                  >
                    <span>{field.label}</span>
                    <input
                      value={ws[field.key]}
                      onChange={(e) => updateWorkspace({ [field.key]: e.target.value })}
                      className="pr-control min-h-[38px] w-full px-3 py-2 text-xs"
                    />
                  </label>
                ))}
              </div>
            </div>

            {/* Group 3: Recall & Review */}
            <div className="space-y-3 border-t border-line pt-5">
              <h3 className="text-xs font-semibold text-ink">Recall & Review</h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {REVIEW_FIELDS.map((field) => (
                  <label
                    key={field.key}
                    className="space-y-1 text-xs font-medium text-ink-secondary"
                  >
                    <span>{field.label}</span>
                    <input
                      value={ws[field.key]}
                      onChange={(e) => updateWorkspace({ [field.key]: e.target.value })}
                      className="pr-control min-h-[38px] w-full px-3 py-2 text-xs"
                    />
                  </label>
                ))}
              </div>
            </div>

            {/* Navigation Tab Names */}
            <div className="space-y-3 border-t border-line pt-5">
              <h3 className="text-xs font-semibold text-ink">Navigation Tab Labels</h3>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7">
                {(
                  ['overview', 'today', 'syllabus', 'tests', 'grill', 'ai', 'customize'] as NavTab[]
                ).map((tab) => (
                  <label
                    key={tab}
                    className="space-y-1 text-xs text-ink-secondary capitalize"
                  >
                    <span>{tab === 'ai' ? 'AI tab' : `${tab} tab`}</span>
                    <input
                      value={
                        ws.navLabels[tab] ||
                        (tab === 'overview' ? 'Overview' : tab === 'ai' ? 'AI' : '')
                      }
                      onChange={(e) => updateNavLabels({ [tab]: e.target.value })}
                      className="pr-control min-h-[38px] w-full px-2.5 py-1.5 text-xs"
                    />
                  </label>
                ))}
              </div>
            </div>

            {/* Status Labels */}
            <div className="space-y-3 border-t border-line pt-5">
              <h3 className="text-xs font-semibold text-ink">Roadmap Status Names</h3>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {STATUS_OPTIONS.map((status) => (
                  <label key={status} className="space-y-1 text-xs text-ink-secondary">
                    <span>{status}</span>
                    <input
                      value={ws.statusLabels[status]}
                      onChange={(e) => updateStatusLabels({ [status]: e.target.value })}
                      className="pr-control min-h-[38px] w-full px-2.5 py-1.5 text-xs"
                    />
                  </label>
                ))}
              </div>
            </div>
          </section>

          <section className="pr-panel p-4 space-y-4 sm:p-6">
            <div>
              <h2 className="pr-heading-sm text-base font-bold text-ink">
                Categories, Types & Recall Levels
              </h2>
              <p className="mt-0.5 text-xs text-ink-secondary">
                Customize the dropdown options shown across your entire workspace.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <StringListEditor
                title="Subjects / Skills / Areas"
                description="Used in daily blocks, roadmap, quick log, error log & recall."
                placeholder="e.g. Physics, Biology, Coding..."
                items={ws.subjects}
                onAdd={(v) => handleAddListItem('subjects', v)}
                onRemove={(v) => handleRemoveListItem('subjects', v)}
              />
              <StringListEditor
                title="Mistake / Friction / Lesson Types"
                description="Used when logging lessons or blockers."
                placeholder="e.g. Calculation Slip, Forgot Rule..."
                items={ws.mistakeTypes}
                onAdd={(v) => handleAddListItem('mistakeTypes', v)}
                onRemove={(v) => handleRemoveListItem('mistakeTypes', v)}
              />
              <StringListEditor
                title="Checkpoint / Test Types"
                description="Used in the milestone scheduler."
                placeholder="e.g. Full Mock, Unit Test..."
                items={ws.testTypes}
                onAdd={(v) => handleAddListItem('testTypes', v)}
                onRemove={(v) => handleRemoveListItem('testTypes', v)}
              />
              <StringListEditor
                title="Recall / Drill Levels"
                description="Used in Active Recall filters and custom card creator."
                placeholder="e.g. Core, Applied, Timed..."
                items={ws.grillLevels}
                onAdd={(v) => handleAddListItem('grillLevels', v)}
                onRemove={(v) => handleRemoveListItem('grillLevels', v)}
              />
            </div>
          </section>
        </>
      )}

      {/* 5b. Private Monthly Files Vault */}
      {show('files') && (
        <Suspense
          fallback={
            <div aria-busy="true" className="pr-panel h-44 animate-pulse bg-surface-muted/50" />
          }
        >
          <MonthlyFilesPanel />
        </Suspense>
      )}

      {/* 5c. Privacy & Security */}
      {show('privacy') && (
        <Suspense
          fallback={
            <div aria-busy="true" className="pr-panel h-44 animate-pulse bg-surface-muted/50" />
          }
        >
          <PrivacySettingsPanel
            onLockNow={() => window.dispatchEvent(new Event('pr-lock-now'))}
          />
        </Suspense>
      )}

      {/* 6. Roadmap Items, Milestones, Countdown Dates & Backups */}
      {show('data') && (
        <>
          <section className="pr-panel p-4 space-y-4 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="pr-heading-sm text-base font-bold text-ink">
                  Roadmap Items Manager
                </h2>
                <p className="mt-0.5 text-xs text-ink-secondary">
                  Add, edit, or recategorize any {ws.groupALabel} or {ws.groupBLabel} item ({state.chapters.length} total).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPlanImportOpen(true)}
                className="pr-pill inline-flex min-h-[36px] items-center gap-1.5 border border-line bg-surface px-3.5 py-1.5 text-xs font-medium text-ink hover:border-line-strong hover:bg-surface-muted cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5 text-ink-secondary" aria-hidden="true" />
                Import Plan with AI
              </button>
            </div>

            <form
              onSubmit={handleAddChapter}
              className="pr-card grid grid-cols-1 gap-2.5 bg-canvas p-4 sm:grid-cols-2 lg:grid-cols-6"
            >
              <select
                value={newSubject}
                onChange={(e) => setNewSubject(e.target.value as Subject)}
                aria-label="New item category"
                className="pr-control min-h-[38px] px-3 py-2 text-xs"
              >
                {ws.subjects.map((s) => (
                  <option key={s} value={s} className="bg-surface text-ink">
                    {s}
                  </option>
                ))}
              </select>

              <select
                value={newClass}
                onChange={(e) => setNewClass(Number(e.target.value) as ClassLevel)}
                aria-label="New item group"
                className="pr-control min-h-[38px] px-3 py-2 text-xs"
              >
                <option value={11} className="bg-surface text-ink">{ws.groupALabel}</option>
                <option value={12} className="bg-surface text-ink">{ws.groupBLabel}</option>
              </select>

              <input
                required
                placeholder="Item title"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                className="pr-control min-h-[38px] px-3 py-2 text-xs lg:col-span-2"
              />

              <select
                value={newStatus}
                onChange={(e) => setNewStatus(e.target.value as ChapterStatus)}
                aria-label="New item status"
                className="pr-control min-h-[38px] px-3 py-2 text-xs"
              >
                {STATUS_OPTIONS.map((s) => (
                  <option key={s} value={s} className="bg-surface text-ink">
                    {ws.statusLabels[s]}
                  </option>
                ))}
              </select>

              <button
                type="submit"
                className="pr-btn-radius inline-flex min-h-[38px] items-center justify-center gap-1 bg-primary px-3 py-2 text-xs font-semibold text-primary-ink hover:bg-primary-hover cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add
              </button>

              <input
                placeholder="Optional note..."
                value={newNotes}
                onChange={(e) => setNewNotes(e.target.value)}
                className="pr-control min-h-[38px] px-3 py-2 text-xs sm:col-span-2 lg:col-span-4"
              />

              <div className="flex flex-wrap items-center gap-4 text-xs text-ink-secondary sm:col-span-2">
                {newClass === 11 && (
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newIsBridge}
                      onChange={(e) => setNewIsBridge(e.target.checked)}
                      className="h-4 w-4 accent-primary"
                    />
                    {ws.bridgeTagLabel}
                  </label>
                )}
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newHighRoi}
                    onChange={(e) => setNewHighRoi(e.target.checked)}
                    className="h-4 w-4 accent-primary"
                  />
                  {ws.highRoiTagLabel}
                </label>
              </div>
            </form>

            {state.chapters.length === 0 ? (
              <div className="pr-card flex flex-col items-center justify-center gap-2 bg-canvas/55 px-4 py-8 text-center">
                <p className="text-sm font-medium text-ink">No roadmap items yet</p>
                <p className="max-w-md text-xs text-ink-muted">
                  Add your first topic above, or paste your syllabus or monthly plan into the AI importer to fill your roadmap automatically.
                </p>
              </div>
            ) : (
              <>
                {/* Mobile Card Layout */}
                <div className="space-y-2.5 md:hidden">
                  {state.chapters.map((ch) => (
                    <div key={ch.id} className="pr-card space-y-2.5 bg-canvas p-3.5 text-xs">
                      <div className="flex items-start gap-2">
                        <input
                          value={ch.title}
                          onChange={(e) => updateChapter(ch.id, { title: e.target.value })}
                          aria-label={`Title for ${ch.title}`}
                          className="pr-control min-h-[38px] flex-1 px-2.5 py-1.5 font-medium text-ink"
                        />
                        <button
                          type="button"
                          onClick={() => deleteChapter(ch.id)}
                          aria-label={`Delete ${ch.title}`}
                          className="pr-btn-radius inline-flex h-9 w-9 shrink-0 items-center justify-center border border-line bg-surface text-ink-muted hover:text-alert cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <select
                          value={ch.subject}
                          onChange={(e) =>
                            updateChapter(ch.id, { subject: e.target.value as Subject })
                          }
                          aria-label={`Category for ${ch.title}`}
                          className="pr-control min-h-[38px] px-2.5 py-1.5"
                        >
                          {ws.subjects.map((s) => (
                            <option key={s} value={s} className="bg-surface text-ink">
                              {s}
                            </option>
                          ))}
                          {!ws.subjects.includes(ch.subject) && (
                            <option value={ch.subject} className="bg-surface text-ink">
                              {ch.subject}
                            </option>
                          )}
                        </select>
                        <select
                          value={ch.classLevel}
                          onChange={(e) =>
                            updateChapter(ch.id, {
                              classLevel: Number(e.target.value) as ClassLevel,
                            })
                          }
                          aria-label={`Track for ${ch.title}`}
                          className="pr-control min-h-[38px] px-2.5 py-1.5"
                        >
                          <option value={11} className="bg-surface text-ink">{ws.groupALabel}</option>
                          <option value={12} className="bg-surface text-ink">{ws.groupBLabel}</option>
                        </select>
                      </div>
                      <select
                        value={ch.status}
                        onChange={(e) =>
                          updateChapter(ch.id, {
                            status: e.target.value as ChapterStatus,
                          })
                        }
                        aria-label={`Status for ${ch.title}`}
                        className="pr-control min-h-[38px] w-full px-2.5 py-1.5"
                      >
                        {STATUS_OPTIONS.map((s) => (
                          <option key={s} value={s} className="bg-surface text-ink">
                            {ws.statusLabels[s]}
                          </option>
                        ))}
                      </select>
                      <div className="flex flex-wrap items-center gap-4 text-ink-secondary">
                        {ch.classLevel === 11 && (
                          <label className="inline-flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={ch.isBridge}
                              onChange={(e) =>
                                updateChapter(ch.id, { isBridge: e.target.checked })
                              }
                              className="h-4 w-4 accent-primary"
                            />
                            {ws.bridgeTagLabel}
                          </label>
                        )}
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={ch.highRoi}
                            onChange={(e) =>
                              updateChapter(ch.id, { highRoi: e.target.checked })
                            }
                            className="h-4 w-4 accent-primary"
                          />
                          {ws.highRoiTagLabel}
                        </label>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Desktop Table Layout */}
                <div className="pr-dense-controls pr-card hidden max-h-[60dvh] overflow-y-auto overflow-x-auto md:block lg:max-h-[420px]">
                  <table className="w-full min-w-[680px] border-collapse text-left text-xs">
                    <thead className="sticky top-0 bg-surface-muted text-xs font-medium text-ink-muted">
                      <tr>
                        <th className="px-3 py-2.5">Title</th>
                        <th className="px-3 py-2.5">Category</th>
                        <th className="px-3 py-2.5">Track</th>
                        <th className="px-3 py-2.5">Status</th>
                        <th className="px-3 py-2.5">Tags</th>
                        <th className="px-3 py-2.5 text-right">Remove</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line bg-surface">
                      {state.chapters.map((ch) => (
                        <tr key={ch.id} className="hover:bg-surface-muted/35">
                          <td className="px-3 py-2">
                            <input
                              value={ch.title}
                              onChange={(e) =>
                                updateChapter(ch.id, { title: e.target.value })
                              }
                              aria-label={`Title for ${ch.title}`}
                              className="pr-btn-radius w-full border border-transparent bg-transparent px-1 py-0.5 font-medium text-ink focus:border-line focus:bg-canvas"
                            />
                          </td>
                          <td className="px-3 py-2">
                            <select
                              value={ch.subject}
                              onChange={(e) =>
                                updateChapter(ch.id, {
                                  subject: e.target.value as Subject,
                                })
                              }
                              aria-label={`Category for ${ch.title}`}
                              className="pr-control px-2 py-1"
                            >
                              {ws.subjects.map((s) => (
                                <option key={s} value={s} className="bg-surface text-ink">
                                  {s}
                                </option>
                              ))}
                              {!ws.subjects.includes(ch.subject) && (
                                <option value={ch.subject} className="bg-surface text-ink">
                                  {ch.subject}
                                </option>
                              )}
                            </select>
                          </td>
                          <td className="px-3 py-2">
                            <select
                              value={ch.classLevel}
                              onChange={(e) =>
                                updateChapter(ch.id, {
                                  classLevel: Number(e.target.value) as ClassLevel,
                                })
                              }
                              aria-label={`Track for ${ch.title}`}
                              className="pr-control px-2 py-1"
                            >
                              <option value={11} className="bg-surface text-ink">
                                {ws.groupALabel}
                              </option>
                              <option value={12} className="bg-surface text-ink">
                                {ws.groupBLabel}
                              </option>
                            </select>
                          </td>
                          <td className="px-3 py-2">
                            <select
                              value={ch.status}
                              onChange={(e) =>
                                updateChapter(ch.id, {
                                  status: e.target.value as ChapterStatus,
                                })
                              }
                              aria-label={`Status for ${ch.title}`}
                              className="pr-control px-2 py-1"
                            >
                              {STATUS_OPTIONS.map((s) => (
                                <option key={s} value={s} className="bg-surface text-ink">
                                  {ws.statusLabels[s]}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="px-3 py-2">
                            <div className="flex items-center gap-3 text-ink-secondary">
                              {ch.classLevel === 11 && (
                                <label className="inline-flex items-center gap-1 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={ch.isBridge}
                                    onChange={(e) =>
                                      updateChapter(ch.id, { isBridge: e.target.checked })
                                    }
                                    className="h-3.5 w-3.5 accent-primary"
                                  />
                                  {ws.bridgeTagLabel}
                                </label>
                              )}
                              <label className="inline-flex items-center gap-1 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={ch.highRoi}
                                  onChange={(e) =>
                                    updateChapter(ch.id, { highRoi: e.target.checked })
                                  }
                                  className="h-3.5 w-3.5 accent-primary"
                                />
                                {ws.highRoiTagLabel}
                              </label>
                            </div>
                          </td>
                          <td className="px-3 py-2 text-right">
                            <button
                              type="button"
                              onClick={() => deleteChapter(ch.id)}
                              aria-label={`Delete ${ch.title}`}
                              className="pr-btn-radius p-1.5 text-ink-muted hover:text-alert cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>

          <section className="pr-panel p-4 space-y-4 sm:p-6">
            <div>
              <h2 className="pr-heading-sm text-base font-bold text-ink">
                {state.settings.phaseCards[2]?.title || 'Stage 3'} Milestones
              </h2>
              <p className="mt-0.5 text-xs text-ink-secondary">
                Customize the final checklist shown at the bottom of{' '}
                <button
                  type="button"
                  onClick={() => setActiveTab('syllabus')}
                  className="font-medium text-ink underline underline-offset-2 hover:opacity-80 cursor-pointer"
                >
                  {ws.navLabels.syllabus}
                </button>
                .
              </p>
            </div>

            {state.phase3Milestones.length === 0 ? (
              <p className="pr-card bg-canvas/55 px-4 py-5 text-center text-xs text-ink-muted">
                No milestones yet. Add final sprint goals, sample papers, or submission checks below.
              </p>
            ) : (
              <div className="space-y-2">
                {state.phase3Milestones.map((m) => (
                  <div
                    key={m.id}
                    className="pr-card flex items-center justify-between gap-3 bg-canvas px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-ink">{m.label}</p>
                      <p className="text-ink-muted">{m.group}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => deletePhase3Milestone(m.id)}
                      aria-label={`Remove ${m.label}`}
                      className="pr-btn-radius inline-flex h-9 w-9 shrink-0 items-center justify-center text-ink-muted hover:bg-surface-muted hover:text-alert cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <form onSubmit={handleAddMilestone} className="grid grid-cols-1 gap-2 sm:grid-cols-4">
              <input
                placeholder="Milestone description..."
                value={newMilestoneLabel}
                onChange={(e) => setNewMilestoneLabel(e.target.value)}
                className="pr-control min-h-[38px] px-3 py-2 text-xs sm:col-span-2"
              />
              <input
                placeholder="Group (e.g. Mock Papers, Finals)"
                value={newMilestoneGroup}
                onChange={(e) => setNewMilestoneGroup(e.target.value)}
                className="pr-control min-h-[38px] px-3 py-2 text-xs"
              />
              <button
                type="submit"
                className="pr-btn-radius min-h-[38px] border border-line bg-surface px-3 py-2 text-xs font-medium text-ink hover:border-line-strong hover:bg-surface-muted cursor-pointer"
              >
                Add Milestone
              </button>
            </form>
          </section>

          <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="pr-panel p-4 space-y-4 sm:p-6">
              <div>
                <h2 className="pr-heading-sm text-base font-bold text-ink">
                  Countdown Dates
                </h2>
                <p className="mt-0.5 text-xs text-ink-secondary">
                  Updates the 3 target countdowns in {ws.navLabels.tests}.
                </p>
              </div>
              <div className="space-y-3">
                {state.settings.examCards.map((card) => (
                  <label
                    key={card.id}
                    className="block space-y-1 text-xs font-medium text-ink-secondary"
                  >
                    <span>{card.label}</span>
                    <input
                      type="date"
                      value={state.settings.examDates[card.id]}
                      onChange={(e) =>
                        updateSettings({
                          examDates: {
                            ...state.settings.examDates,
                            [card.id]: e.target.value,
                          },
                        })
                      }
                      className="pr-control min-h-[38px] w-full px-3 py-2 font-mono text-xs"
                    />
                  </label>
                ))}
              </div>
            </div>

            <div className="pr-panel p-4 space-y-4 sm:p-6">
              <div>
                <h2 className="pr-heading-sm text-base font-bold text-ink">
                  Backup & Local Data
                </h2>
                <p className="mt-0.5 text-xs leading-relaxed text-ink-secondary">
                  Your plan and logs stay on this device. A protected backup is recommended; plain JSON is readable by anyone who gets the file. API keys are never included.
                </p>
                <p
                  className={`mt-2 text-xs font-medium ${backupStatus.due ? 'text-alert' : 'text-ink-muted'}`}
                  role={backupStatus.due ? 'alert' : undefined}
                >
                  {backupStatus.message}
                </p>
              </div>

              {importError && (
                <p className="pr-card border-alert/40 bg-alert-soft px-3 py-2 text-xs text-alert">
                  {importError}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSection('privacy')}
                  className="pr-btn-radius inline-flex min-h-[44px] items-center gap-1.5 bg-primary px-4 py-2 text-xs font-semibold text-primary-ink hover:bg-primary-hover cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Protected backup
                </button>

                <button
                  type="button"
                  onClick={() => setPlainExportOpen(true)}
                  className="pr-btn-radius inline-flex min-h-[44px] items-center gap-1.5 border border-line bg-canvas px-4 py-2 text-xs font-medium text-ink hover:border-line-strong hover:bg-surface-muted cursor-pointer"
                >
                  Export plain JSON
                </button>

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="pr-btn-radius inline-flex min-h-[40px] items-center gap-1.5 border border-line bg-canvas px-4 py-2 text-xs font-medium text-ink hover:border-line-strong hover:bg-surface-muted cursor-pointer"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  Import JSON
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json,.json"
                  onChange={handleFileChange}
                  className="hidden"
                />

                <button
                  type="button"
                  onClick={() => setConfirmResetOpen(true)}
                  className="pr-btn-radius inline-flex min-h-[40px] items-center gap-1.5 border border-alert/40 bg-alert-soft px-4 py-2 text-xs font-semibold text-alert hover:opacity-90 cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  Reset Defaults
                </button>
              </div>
            </div>
          </section>
        </>
      )}

      <ConfirmDialog
        open={plainExportOpen}
        title="Download a plain, readable backup?"
        description="Anyone who can open this JSON file can read your workspace. It contains no API keys, but a protected backup in Privacy is safer for storage or sharing."
        confirmLabel="Download plain JSON"
        destructive
        onCancel={() => setPlainExportOpen(false)}
        onConfirm={() => {
          exportStateAsJson(state);
          markBackupExported();
          setPlainExportOpen(false);
          showToast('Plain JSON backup downloaded. Store it somewhere private.', 'success');
        }}
      />

      <ConfirmDialog
        open={Boolean(pendingBlueprint)}
        title={`Load "${pendingBlueprint?.name || ''}" profile?`}
        description="This replaces your current logs, roadmap items, labels, and settings with this clean starter profile while keeping your active theme. Export a JSON backup first if you want to save your current setup."
        confirmLabel="Apply Profile"
        destructive
        onCancel={() => setPendingBlueprintId(null)}
        onConfirm={() => {
          if (pendingBlueprintId) {
            recordProfileUsage(pendingBlueprintId);
            applyBlueprint(pendingBlueprintId);
          }
          setPendingBlueprintId(null);
        }}
      />

      <ConfirmDialog
        open={Boolean(pendingImport)}
        title="Restore this backup?"
        description={`This replaces your current workspace with the backup: ${pendingImport?.summary || ''} Export your current workspace first if you may want to return to it.`}
        confirmLabel="Restore backup"
        destructive
        onCancel={() => setPendingImport(null)}
        onConfirm={() => {
          if (!pendingImport) return;
          const result = importJsonState(pendingImport.text);
          if (!result.ok) setImportError(result.error || 'Import failed.');
          setPendingImport(null);
        }}
      />

      <ConfirmDialog
        open={confirmResetOpen}
        title="Reset Productive Registry?"
        description="This restores a clean default workspace, clearing your custom logs, roadmap edits, milestones, and settings. Consider exporting a JSON backup first."
        confirmLabel="Reset Defaults"
        destructive
        onCancel={() => setConfirmResetOpen(false)}
        onConfirm={() => {
          resetAllData();
          setConfirmResetOpen(false);
        }}
      />
    </div>
  );
}
