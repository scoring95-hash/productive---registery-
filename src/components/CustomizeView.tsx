import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Download,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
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
import { TimerSlotKey, useStudy } from '../context/StudyContext';
import { exportStateAsJson, isSundayDate } from '../utils/storage';
import { testOpenJarvisConnection } from '../utils/openJarvis';
import { THEMES, normalizeThemeId } from '../data/themes';
import { BlueprintCategory, WORKSPACE_BLUEPRINTS } from '../data/blueprints';
import { BudgetBar24h } from './BudgetBar24h';
import { ConfirmDialog } from './ConfirmDialog';
import { NumberInput } from './NumberInput';

const STATUS_OPTIONS: ChapterStatus[] = [
  'Done',
  'Needs Practice',
  'Priority Pending',
  'Backlog',
];

const BLOCK_SLOTS: { key: TimerSlotKey; label: string; hasTrack?: boolean }[] = [
  { key: 'block1', label: 'Block 1', hasTrack: true },
  { key: 'block2', label: 'Block 2', hasTrack: true },
  { key: 'gym', label: 'Recovery / Break Slot' },
  { key: 'block3', label: 'Block 3', hasTrack: true },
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
    <div className="pr-card space-y-2.5 bg-canvas/60 p-4">
      <div>
        <h3 className="text-sm font-semibold text-ink">{title}</h3>
        <p className="text-xs text-ink-muted">{description}</p>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {items.map((item) => (
          <span
            key={item}
            className="pr-btn-radius inline-flex items-center gap-1.5 border border-line bg-surface px-2.5 py-1 text-xs text-ink"
          >
            {item}
            <button
              type="button"
              onClick={() => onRemove(item)}
              aria-label={`Remove ${item}`}
              className="text-ink-muted hover:text-alert cursor-pointer"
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
          className="pr-control flex-1 min-w-0 px-2.5 py-1.5 text-xs"
        />
        <button
          type="submit"
          className="pr-btn-radius inline-flex items-center gap-1 border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-muted cursor-pointer"
        >
          <Plus className="h-3 w-3" /> Add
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
    updateBlockTrack,
    updateBlockConfig,
    setTheme,
    applyBlueprint,
    updateMvdTask,
    addChapter,
    updateChapter,
    deleteChapter,
    addPhase3Milestone,
    deletePhase3Milestone,
    importJsonState,
    resetAllData,
    showToast,
    jarvisConfig,
    updateJarvisConfig,
    setJarvisOpen,
  } = useStudy();

  const ws = state.settings.workspace;
  const activeTheme = normalizeThemeId(state.settings.theme);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [pendingBlueprintId, setPendingBlueprintId] = useState<string | null>(null);
  const [blueprintCategory, setBlueprintCategory] = useState<'All' | BlueprintCategory>('All');
  const [importError, setImportError] = useState<string | null>(null);
  const [jarvisTesting, setJarvisTesting] = useState(false);
  const [jarvisStatus, setJarvisStatus] = useState<{ ok: boolean; text: string } | null>(null);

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
      showToast('Keep at least one task in your MVD floor.', 'warning');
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
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      const result = importJsonState(text);
      if (!result.ok) {
        setImportError(result.error || 'Import failed.');
      } else {
        setImportError(null);
      }
    };
    reader.onerror = () => setImportError('Unable to read the selected file.');
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="space-y-4 animate-soft-in">
      <section className="border-l-2 border-primary pl-3.5">
        <p className="font-mono text-[11px] uppercase tracking-[0.1em] text-primary">
          Themes · Profiles (Class 1–12, Degree & Work) · Modules · Labels · Backups
        </p>
        <h1 className="pr-heading text-xl font-bold text-ink sm:text-2xl">
          {ws.navLabels.customize}
        </h1>
      </section>

      {/* 1. Theme Gallery */}
      <section className="pr-panel p-4 space-y-4 sm:p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="pr-heading-sm text-sm font-bold text-ink">Adaptive Themes</h2>
            <p className="text-xs text-ink-secondary">
              Minimal palettes use clean soft-rounded styling; Neon AI themes switch the whole app into a sharp glowing HUD.
            </p>
          </div>
          <span className="font-mono text-xs text-primary">
            Active: {THEMES.find((t) => t.id === activeTheme)?.name || activeTheme}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {THEMES.map((t) => {
            const selected = t.id === activeTheme;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTheme(t.id)}
                className={`pr-card p-3.5 text-left transition-colors cursor-pointer ${
                  selected
                    ? 'border-primary bg-primary-soft/45'
                    : 'bg-canvas hover:border-line-strong'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    {t.swatches.map((hex, i) => (
                      <span
                        key={i}
                        style={{
                          backgroundColor: hex,
                          boxShadow: t.isNeon && i === 2 ? `0 0 10px ${hex}` : undefined,
                        }}
                        className="h-4 w-4 rounded-full border border-line-strong/40"
                        aria-hidden="true"
                      />
                    ))}
                  </div>
                  {selected && (
                    <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-primary text-primary-ink">
                      <Check className="h-3 w-3" />
                    </span>
                  )}
                </div>
                <p className="mt-3 text-sm font-semibold text-ink">{t.name}</p>
                <p
                  className={`mt-0.5 font-mono text-[10px] uppercase tracking-wider ${
                    t.isNeon ? 'text-primary' : 'text-ink-muted'
                  }`}
                >
                  {t.mode}
                </p>
                <p className="mt-1 text-xs leading-snug text-ink-secondary">
                  {t.description}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {/* 2. Life-Stage & Skill Starter Profiles */}
      <section className="pr-panel p-4 space-y-4 sm:p-5">
        <div className="flex flex-col gap-3">
          <div>
            <h2 className="pr-heading-sm text-sm font-bold text-ink">
              Starter Profiles (For Everyone)
            </h2>
            <p className="text-xs text-ink-secondary">
              One click adapts routines, timings, categories, and tone — from Class 1 kids to PhD researchers to non-study skilled workers. Your theme stays intact.
            </p>
          </div>
          <div className="pr-card inline-flex w-fit max-w-full flex-nowrap gap-1 overflow-x-auto bg-surface-muted/60 p-1">
            {BLUEPRINT_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setBlueprintCategory(cat)}
                className={`pr-btn-radius shrink-0 px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  blueprintCategory === cat
                    ? 'bg-primary font-semibold text-primary-ink'
                    : 'text-ink-secondary hover:text-ink'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {visibleBlueprints.map((bp) => (
            <article
              key={bp.id}
              className="pr-card flex flex-col justify-between gap-3 bg-canvas p-4"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <p className="font-mono text-[10px] uppercase tracking-wider text-primary">
                    {bp.category}
                  </p>
                </div>
                <h3 className="mt-1 pr-heading text-sm font-bold text-ink">{bp.name}</h3>
                <p className="mt-0.5 text-[11px] font-medium text-ink-muted">{bp.tagline}</p>
                <p className="mt-1.5 text-xs leading-relaxed text-ink-secondary">
                  {bp.description}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPendingBlueprintId(bp.id)}
                className="pr-btn-radius w-full border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:border-primary hover:text-primary cursor-pointer"
              >
                Use Profile
              </button>
            </article>
          ))}
        </div>
      </section>

      {/* 3. Modular Feature Toggles */}
      <section className="pr-panel p-4 space-y-4 sm:p-5">
        <div>
          <h2 className="pr-heading-sm text-sm font-bold text-ink">
            Show or Hide Modules
          </h2>
          <p className="text-xs text-ink-secondary">
            Simplify the screen for younger kids or build a lean discipline deck by toggling off anything you don’t need.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURE_ITEMS.map((item) => {
            const enabled = ws.features[item.key];
            return (
              <label
                key={item.key}
                className={`pr-card flex items-start gap-2.5 p-3 text-xs cursor-pointer transition-colors ${
                  enabled ? 'border-primary/45 bg-primary-soft/30' : 'bg-canvas/55'
                }`}
              >
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={(e) => updateFeatures({ [item.key]: e.target.checked })}
                  className="mt-0.5 h-4 w-4 accent-primary"
                />
                <div>
                  <p className="font-semibold text-ink">{item.title}</p>
                  <p className="mt-0.5 text-[11px] text-ink-secondary">{item.desc}</p>
                </div>
              </label>
            );
          })}
        </div>
      </section>

      {/* 4. Branding, Personal Info & All Labels */}
      <section className="pr-panel p-4 space-y-5 sm:p-5">
        <div>
          <h2 className="pr-heading-sm text-sm font-bold text-ink">
            Identity, Tabs & Vocabulary
          </h2>
          <p className="text-xs text-ink-secondary">
            Rename every tab, status, tag, and term so the app speaks your exact language — school, university, trade, art, or business.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="space-y-1 text-xs font-medium text-ink-secondary">
            <span>Your Name / Callsign</span>
            <input
              value={state.settings.studentName}
              onChange={(e) => updateSettings({ studentName: e.target.value })}
              placeholder="e.g. Aarav, Priya, Studio Craft"
              className="pr-control w-full px-3 py-2 text-xs"
            />
          </label>
          <label className="space-y-1 text-xs font-medium text-ink-secondary">
            <span>Role / Stage Badge</span>
            <input
              value={ws.profileTag || ''}
              onChange={(e) => updateWorkspace({ profileTag: e.target.value })}
              placeholder="e.g. Class 4, M.Sc, Woodworker"
              className="pr-control w-full px-3 py-2 text-xs"
            />
          </label>
          {[
            { key: 'appName' as const, label: 'App / Workspace Name' },
            { key: 'subtitle' as const, label: 'Dashboard Subtitle' },
            { key: 'itemPlural' as const, label: 'Roadmap Item Word (chapters, projects...)' },
            { key: 'groupALabel' as const, label: 'Group A / Foundation Label' },
            { key: 'groupBLabel' as const, label: 'Group B / Main Track Label' },
            { key: 'bridgeTagLabel' as const, label: 'Foundation Tag Name' },
            { key: 'highRoiTagLabel' as const, label: 'Priority Tag Name' },
            { key: 'succeedLabel' as const, label: '4th Summary Card Title' },
            { key: 'primaryTrackLabel' as const, label: 'Primary Split Bucket Label' },
            { key: 'secondaryTrackLabel' as const, label: 'Secondary Split Bucket Label' },
            { key: 'bonusTrackLabel' as const, label: 'Bonus Weekly Target Label' },
            { key: 'sessionSingular' as const, label: 'Session Word (Singular)' },
            { key: 'sessionPlural' as const, label: 'Session Word (Plural)' },
            { key: 'pairCheck1Label' as const, label: 'Session Check 1 Label' },
            { key: 'pairCheck2Label' as const, label: 'Session Check 2 Label' },
            { key: 'techLabel' as const, label: 'Screen / Leisure Cap Label' },
            { key: 'milestoneLabel' as const, label: 'Checkpoint / Test Label' },
            { key: 'errorLogTitle' as const, label: 'Lessons / Error Log Title' },
            { key: 'grillTitle' as const, label: 'Active Recall Tab Title' },
            { key: 'grillSubtitle' as const, label: 'Active Recall Subtitle' },
          ].map((field) => (
            <label
              key={field.key}
              className="space-y-1 text-xs font-medium text-ink-secondary"
            >
              <span>{field.label}</span>
              <input
                value={ws[field.key]}
                onChange={(e) => updateWorkspace({ [field.key]: e.target.value })}
                className="pr-control w-full px-3 py-2 text-xs"
              />
            </label>
          ))}
        </div>

        {/* Navigation Tab Names */}
        <div className="border-t border-line pt-4 space-y-2.5">
          <p className="text-xs font-semibold text-ink">Navigation Tab Labels</p>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
            {(['today', 'syllabus', 'tests', 'grill', 'customize'] as NavTab[]).map((tab) => (
              <label key={tab} className="space-y-1 text-[11px] text-ink-secondary capitalize">
                <span>{tab} tab</span>
                <input
                  value={ws.navLabels[tab]}
                  onChange={(e) => updateNavLabels({ [tab]: e.target.value })}
                  className="pr-control w-full px-2.5 py-1.5 text-xs"
                />
              </label>
            ))}
          </div>
        </div>

        {/* Status Labels */}
        <div className="border-t border-line pt-4 space-y-2.5">
          <p className="text-xs font-semibold text-ink">Roadmap Status Names</p>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {STATUS_OPTIONS.map((status) => (
              <label key={status} className="space-y-1 text-[11px] text-ink-secondary">
                <span>{status}</span>
                <input
                  value={ws.statusLabels[status]}
                  onChange={(e) => updateStatusLabels({ [status]: e.target.value })}
                  className="pr-control w-full px-2.5 py-1.5 text-xs"
                />
              </label>
            ))}
          </div>
        </div>
      </section>

      {/* 5. Categories, Issue Types, Milestone Types & Recall Levels */}
      <section className="pr-panel p-4 space-y-4 sm:p-5">
        <div>
          <h2 className="pr-heading-sm text-sm font-bold text-ink">
            Categories, Types & Recall Levels
          </h2>
          <p className="text-xs text-ink-secondary">
            Tailor every dropdown list across your whole workspace.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <StringListEditor
            title="Subjects / Skills / Areas"
            description="Used in daily blocks, roadmap, quick log, error log & recall."
            placeholder="e.g. Painting, Welding, Biology..."
            items={ws.subjects}
            onAdd={(v) => handleAddListItem('subjects', v)}
            onRemove={(v) => handleRemoveListItem('subjects', v)}
          />
          <StringListEditor
            title="Mistake / Friction / Lesson Types"
            description="Used when logging lessons or blockers."
            placeholder="e.g. Quality Slip, Forgot Rule..."
            items={ws.mistakeTypes}
            onAdd={(v) => handleAddListItem('mistakeTypes', v)}
            onRemove={(v) => handleRemoveListItem('mistakeTypes', v)}
          />
          <StringListEditor
            title="Checkpoint / Test Types"
            description="Used in the milestone scheduler."
            placeholder="e.g. Client Delivery, Midsem..."
            items={ws.testTypes}
            onAdd={(v) => handleAddListItem('testTypes', v)}
            onRemove={(v) => handleRemoveListItem('testTypes', v)}
          />
          <StringListEditor
            title="Recall / Drill Levels"
            description="Used in Active Recall filters and custom card creator."
            placeholder="e.g. Easy, Viva, Edge Case..."
            items={ws.grillLevels}
            onAdd={(v) => handleAddListItem('grillLevels', v)}
            onRemove={(v) => handleRemoveListItem('grillLevels', v)}
          />
        </div>
      </section>

      {/* 6. Daily Blocks, Track Buckets & Weekly Reset Copy */}
      <section className="pr-panel p-4 space-y-5 sm:p-5">
        <div>
          <h2 className="pr-heading-sm text-sm font-bold text-ink">
            Daily Blocks, Track Mapping & Weekly Reset Copy
          </h2>
          <p className="text-xs text-ink-secondary">
            Customize each block’s title, pillar tag, description, and which balance bucket it counts toward.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {BLOCK_SLOTS.map(({ key, label, hasTrack }) => {
            const cfg = ws.blocks[key];
            return (
              <div key={key} className="pr-card space-y-2 bg-canvas/60 p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-ink">{label}</p>
                  {hasTrack && (
                    <select
                      value={ws.blockTracks[key as 'block1' | 'block2' | 'block3']}
                      onChange={(e) =>
                        updateBlockTrack(
                          key as 'block1' | 'block2' | 'block3',
                          e.target.value as TrackCategory
                        )
                      }
                      aria-label={`${label} balance bucket`}
                      className="pr-control px-2 py-1 text-[11px]"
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
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <input
                    value={cfg.title}
                    onChange={(e) => updateBlockConfig(key, { title: e.target.value })}
                    placeholder="Title"
                    className="pr-control px-2.5 py-1.5 text-xs sm:col-span-2"
                  />
                  <input
                    value={cfg.peosLabel}
                    onChange={(e) => updateBlockConfig(key, { peosLabel: e.target.value })}
                    placeholder="Pillar tag"
                    className="pr-control px-2.5 py-1.5 text-xs"
                  />
                </div>
                <input
                  value={cfg.subtitle}
                  onChange={(e) => updateBlockConfig(key, { subtitle: e.target.value })}
                  placeholder="Subtitle / focus description"
                  className="pr-control w-full px-2.5 py-1.5 text-xs"
                />
              </div>
            );
          })}
        </div>

        <div className="space-y-3 border-t border-line pt-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs font-medium text-ink-secondary">
              <span>Weekly Reset Heading</span>
              <input
                value={ws.sundayTitle}
                onChange={(e) => updateWorkspace({ sundayTitle: e.target.value })}
                className="pr-control w-full px-3 py-2 text-xs"
              />
            </label>
            <label className="space-y-1 text-xs font-medium text-ink-secondary">
              <span>Weekly Reset Subtitle</span>
              <input
                value={ws.sundaySubtitle}
                onChange={(e) => updateWorkspace({ sundaySubtitle: e.target.value })}
                className="pr-control w-full px-3 py-2 text-xs"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {SUNDAY_TASK_KEYS.map(({ key, label }) => {
              const task = ws.sundayTasks[key];
              return (
                <div key={key} className="pr-card space-y-1.5 bg-canvas/60 p-3">
                  <p className="text-[11px] font-medium text-ink-muted">{label}</p>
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
                    className="pr-control w-full px-2.5 py-1.5 text-xs"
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
                    className="pr-control w-full px-2.5 py-1.5 text-xs text-ink-secondary"
                  />
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 7. Lifestyle, Schedule & Live 24-Hour Budget Bar */}
      <section className="pr-panel p-4 space-y-5 sm:p-5">
        <div>
          <h2 className="pr-heading-sm text-sm font-bold text-ink">
            Schedule & Daily Limits
          </h2>
          <p className="text-xs text-ink-secondary">
            Works for 30-minute kid sessions or full 8-hour workdays. Watch your 24-hour budget live below.
          </p>
        </div>

        <div className="pr-card bg-canvas p-4">
          <BudgetBar24h settings={state.settings} isSunday={isSunday} />
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <label className="space-y-1.5 text-xs font-medium text-ink-secondary">
            <span className="flex justify-between">
              <span>Sleep Target (hrs)</span>
              <span className="font-mono tabular-nums text-ink">{state.settings.sleepHours}h</span>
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
              <span className="font-mono tabular-nums text-ink">{state.settings.gymHours}h</span>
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
                  className={`pr-btn-radius py-1.5 text-xs font-medium capitalize transition-colors cursor-pointer ${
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
              className="pr-control w-full px-3 py-2 font-mono text-xs"
            />
          </label>

          <label className="space-y-1.5 text-xs font-medium text-ink-secondary">
            <span>Cap Mon–Sat (min)</span>
            <NumberInput
              min={0}
              max={480}
              step={5}
              value={state.settings.techWeekdayCapMin}
              onCommit={(val) => updateSettings({ techWeekdayCapMin: val })}
              className="pr-control w-full px-3 py-2 font-mono text-xs tabular-nums"
            />
          </label>

          <label className="space-y-1.5 text-xs font-medium text-ink-secondary">
            <span>Cap Sunday (min)</span>
            <NumberInput
              min={0}
              max={600}
              step={15}
              value={state.settings.techSundayCapMin}
              onCommit={(val) => updateSettings({ techSundayCapMin: val })}
              className="pr-control w-full px-3 py-2 font-mono text-xs tabular-nums"
            />
          </label>

          <label className="space-y-1.5 text-xs font-medium text-ink-secondary">
            <span>Block 1 Target (hrs)</span>
            <NumberInput
              min={0.25}
              max={8}
              step={0.25}
              value={state.settings.block1Hours}
              onCommit={(val) => updateSettings({ block1Hours: val })}
              className="pr-control w-full px-3 py-2 font-mono text-xs tabular-nums"
            />
          </label>

          <label className="space-y-1.5 text-xs font-medium text-ink-secondary">
            <span>Block 2 Target (hrs)</span>
            <NumberInput
              min={0.25}
              max={8}
              step={0.25}
              value={state.settings.block2Hours}
              onCommit={(val) => updateSettings({ block2Hours: val })}
              className="pr-control w-full px-3 py-2 font-mono text-xs tabular-nums"
            />
          </label>

          <label className="space-y-1.5 text-xs font-medium text-ink-secondary">
            <span>Block 3 Target (hrs)</span>
            <NumberInput
              min={0.25}
              max={8}
              step={0.25}
              value={state.settings.block3Hours}
              onCommit={(val) => updateSettings({ block3Hours: val })}
              className="pr-control w-full px-3 py-2 font-mono text-xs tabular-nums"
            />
          </label>

          <label className="space-y-1.5 text-xs font-medium text-ink-secondary">
            <span>Streak Daily Minimum (min)</span>
            <NumberInput
              min={15}
              max={480}
              step={15}
              value={state.settings.streakMinStudyMin}
              onCommit={(val) => updateSettings({ streakMinStudyMin: val })}
              className="pr-control w-full px-3 py-2 font-mono text-xs tabular-nums"
            />
          </label>

          <label className="space-y-1.5 text-xs font-medium text-ink-secondary">
            <span>Default Session Length (min)</span>
            <NumberInput
              min={5}
              max={240}
              step={5}
              value={ws.defaultSessionDurationMin}
              onCommit={(val) => updateWorkspace({ defaultSessionDurationMin: val })}
              className="pr-control w-full px-3 py-2 font-mono text-xs tabular-nums"
            />
          </label>
        </div>
      </section>

      {/* 8. Rules, Guardrails & Editable MVD Checklist */}
      <section className="pr-panel p-4 space-y-5 sm:p-5">
        <div>
          <h2 className="pr-heading-sm text-sm font-bold text-ink">Rules & Guardrails</h2>
          <p className="text-xs text-ink-secondary">
            Tune daily soft cap, split ratio, Time-Box duration, milestone cycles, and Minimum Viable Day floor.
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
              className="pr-control w-full px-3 py-2 font-mono text-xs tabular-nums"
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
              onChange={(e) => updateSettings({ main12SplitPct: Number(e.target.value) })}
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
              className="pr-control w-full px-3 py-2 font-mono text-xs tabular-nums"
            />
          </label>

          <label className="space-y-1.5 text-xs font-medium text-ink-secondary">
            <span>{ws.milestoneLabel} Interval (days)</span>
            <NumberInput
              min={3}
              max={90}
              value={state.settings.testLockIntervalDays}
              onCommit={(val) => updateSettings({ testLockIntervalDays: val })}
              className="pr-control w-full px-3 py-2 font-mono text-xs tabular-nums"
            />
          </label>

          <label className="space-y-1.5 text-xs font-medium text-ink-secondary">
            <span>Postponement Warning (days)</span>
            <NumberInput
              min={1}
              max={30}
              value={state.settings.maxPostponeDays}
              onCommit={(val) => updateSettings({ maxPostponeDays: val })}
              className="pr-control w-full px-3 py-2 font-mono text-xs tabular-nums"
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
              className="pr-control w-full px-3 py-2 font-mono text-xs tabular-nums"
            />
          </label>

          <label className="space-y-1.5 text-xs font-medium text-ink-secondary">
            <span>MVD Floor Target (hrs)</span>
            <NumberInput
              min={0.25}
              max={6}
              step={0.25}
              value={state.settings.mvdFloorHours}
              onCommit={(val) => updateSettings({ mvdFloorHours: val })}
              className="pr-control w-full px-3 py-2 font-mono text-xs tabular-nums"
            />
          </label>
        </div>

        {/* Editable MVD Checklist */}
        <div className="space-y-2.5 border-t border-line pt-4">
          <p className="text-xs font-semibold text-ink">Minimum Viable Day Checklist</p>
          <div className="space-y-2">
            {state.settings.mvdTasks.map((t) => (
              <div
                key={t.id}
                className="pr-card flex flex-wrap items-center gap-2 bg-canvas px-3 py-2 text-xs"
              >
                <input
                  value={t.label}
                  onChange={(e) => updateMvdTask(t.id, { label: e.target.value })}
                  aria-label={`MVD task: ${t.label}`}
                  className="pr-control flex-1 min-w-[180px] px-2 py-1 text-xs"
                />
                <div className="flex items-center gap-1.5 shrink-0">
                  <NumberInput
                    min={5}
                    max={240}
                    step={5}
                    value={t.minutes}
                    onCommit={(val) => updateMvdTask(t.id, { minutes: val })}
                    aria-label={`Minutes for ${t.label}`}
                    className="pr-control w-16 px-2 py-1 text-right font-mono text-xs tabular-nums"
                  />
                  <span className="font-mono text-ink-muted">m</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveMvdTask(t.id)}
                    aria-label={`Remove ${t.label}`}
                    className="pr-btn-radius p-1 text-ink-muted hover:text-alert cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
          <form onSubmit={handleAddMvdTask} className="flex flex-wrap gap-2">
            <input
              placeholder="Add MVD floor task..."
              value={newMvdLabel}
              onChange={(e) => setNewMvdLabel(e.target.value)}
              className="pr-control flex-1 min-w-[200px] px-3 py-1.5 text-xs"
            />
            <NumberInput
              min={5}
              max={240}
              step={5}
              value={newMvdMin}
              onCommit={setNewMvdMin}
              aria-label="New MVD task minutes"
              className="pr-control w-20 px-2 py-1.5 font-mono text-xs tabular-nums"
            />
            <button
              type="submit"
              className="pr-btn-radius border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-muted cursor-pointer"
            >
              Add Task
            </button>
          </form>
        </div>
      </section>

      {/* 9. Roadmap Items Manager */}
      <section className="pr-panel p-4 space-y-4 sm:p-5">
        <div>
          <h2 className="pr-heading-sm text-sm font-bold text-ink">
            Roadmap Items Manager
          </h2>
          <p className="text-xs text-ink-secondary">
            Add, edit, delete, or recategorize any {ws.groupALabel} or {ws.groupBLabel} item.
          </p>
        </div>

        <form
          onSubmit={handleAddChapter}
          className="pr-card grid grid-cols-1 gap-2.5 bg-canvas p-4 sm:grid-cols-2 lg:grid-cols-6"
        >
          <select
            value={newSubject}
            onChange={(e) => setNewSubject(e.target.value as Subject)}
            aria-label="New item category"
            className="pr-control px-3 py-2 text-xs"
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
            className="pr-control px-3 py-2 text-xs"
          >
            <option value={11} className="bg-surface text-ink">{ws.groupALabel}</option>
            <option value={12} className="bg-surface text-ink">{ws.groupBLabel}</option>
          </select>

          <input
            required
            placeholder="Item title"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            className="pr-control px-3 py-2 text-xs lg:col-span-2"
          />

          <select
            value={newStatus}
            onChange={(e) => setNewStatus(e.target.value as ChapterStatus)}
            aria-label="New item status"
            className="pr-control px-3 py-2 text-xs"
          >
            {STATUS_OPTIONS.map((s) => (
              <option key={s} value={s} className="bg-surface text-ink">
                {ws.statusLabels[s]}
              </option>
            ))}
          </select>

          <button
            type="submit"
            className="pr-btn-radius inline-flex items-center justify-center gap-1 bg-primary px-3 py-2 text-xs font-semibold text-primary-ink hover:bg-primary-hover cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" /> Add
          </button>

          <input
            placeholder="Optional note..."
            value={newNotes}
            onChange={(e) => setNewNotes(e.target.value)}
            className="pr-control px-3 py-2 text-xs sm:col-span-2 lg:col-span-4"
          />

          <div className="flex items-center gap-4 text-xs text-ink-secondary sm:col-span-2">
            {newClass === 11 && (
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={newIsBridge}
                  onChange={(e) => setNewIsBridge(e.target.checked)}
                  className="h-3.5 w-3.5 accent-primary"
                />
                {ws.bridgeTagLabel}
              </label>
            )}
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={newHighRoi}
                onChange={(e) => setNewHighRoi(e.target.checked)}
                className="h-3.5 w-3.5 accent-primary"
              />
              {ws.highRoiTagLabel}
            </label>
          </div>
        </form>

        <div className="pr-card max-h-[420px] overflow-y-auto overflow-x-auto">
          <table className="w-full min-w-[680px] border-collapse text-left text-xs">
            <thead className="sticky top-0 bg-surface-muted font-mono text-[11px] uppercase tracking-wider text-ink-muted">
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
                      onChange={(e) => updateChapter(ch.id, { title: e.target.value })}
                      aria-label={`Title for ${ch.title}`}
                      className="pr-btn-radius w-full border border-transparent bg-transparent px-1 py-0.5 font-medium text-ink focus:border-line focus:bg-canvas"
                    />
                  </td>
                  <td className="px-3 py-2">
                    <select
                      value={ch.subject}
                      onChange={(e) =>
                        updateChapter(ch.id, { subject: e.target.value as Subject })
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
                      <option value={11} className="bg-surface text-ink">{ws.groupALabel}</option>
                      <option value={12} className="bg-surface text-ink">{ws.groupBLabel}</option>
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
                            className="h-3 w-3 accent-primary"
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
                          className="h-3 w-3 accent-primary"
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
                      className="pr-btn-radius p-1 text-ink-muted hover:text-alert cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 10. Stage 3 Milestones */}
      <section className="pr-panel p-4 space-y-4 sm:p-5">
        <div>
          <h2 className="pr-heading-sm text-sm font-bold text-ink">
            {state.settings.phaseCards[2]?.title || 'Stage 3'} Milestones
          </h2>
          <p className="text-xs text-ink-secondary">
            Customize the checklist shown at the bottom of {ws.navLabels.syllabus}.
          </p>
        </div>

        <div className="space-y-2">
          {state.phase3Milestones.map((m) => (
            <div
              key={m.id}
              className="pr-card flex items-center justify-between gap-3 bg-canvas px-3 py-2 text-xs"
            >
              <div>
                <p className="font-medium text-ink">{m.label}</p>
                <p className="text-ink-muted">{m.group}</p>
              </div>
              <button
                type="button"
                onClick={() => deletePhase3Milestone(m.id)}
                aria-label={`Remove ${m.label}`}
                className="pr-btn-radius p-1 text-ink-muted hover:text-alert cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>

        <form onSubmit={handleAddMilestone} className="grid grid-cols-1 gap-2 sm:grid-cols-4">
          <input
            placeholder="Milestone description..."
            value={newMilestoneLabel}
            onChange={(e) => setNewMilestoneLabel(e.target.value)}
            className="pr-control px-3 py-2 text-xs sm:col-span-2"
          />
          <input
            placeholder="Group (e.g. Portfolio, Finals)"
            value={newMilestoneGroup}
            onChange={(e) => setNewMilestoneGroup(e.target.value)}
            className="pr-control px-3 py-2 text-xs"
          />
          <button
            type="submit"
            className="pr-btn-radius border border-line bg-surface px-3 py-2 text-xs font-medium text-ink hover:bg-surface-muted cursor-pointer"
          >
            Add Milestone
          </button>
        </form>
      </section>

      {/* 11. Countdown Dates & JSON Backup */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="pr-panel p-4 space-y-4 sm:p-5">
          <div>
            <h2 className="pr-heading-sm text-sm font-bold text-ink">
              Countdown Dates
            </h2>
            <p className="text-xs text-ink-secondary">
              Matches the 3 countdown cards in {ws.navLabels.tests}.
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
                  className="pr-control w-full px-3 py-2 font-mono text-xs"
                />
              </label>
            ))}
          </div>
        </div>

        <div className="pr-panel p-4 space-y-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="pr-heading-sm inline-flex items-center gap-1.5 text-sm font-bold text-ink">
                <Sparkles className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                OpenJarvis Local AI (Optional)
              </h2>
              <p className="mt-0.5 text-xs text-ink-secondary">
                Connect your local OpenJarvis server (<code className="font-mono">http://localhost:8000</code>) for context-aware coaching and automatic <span className="font-medium text-ink">{ws.navLabels.grill}</span> card generation. Settings stay strictly on this browser and are excluded from JSON exports.
              </p>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-medium text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={jarvisConfig.enabled}
                onChange={(e) => {
                  updateJarvisConfig({ enabled: e.target.checked });
                  showToast(
                    e.target.checked
                      ? 'OpenJarvis enabled (Ctrl/Cmd + J).'
                      : 'OpenJarvis hidden.',
                    'info'
                  );
                }}
                className="h-4 w-4 accent-primary"
              />
              Enable
            </label>
          </div>

          {jarvisConfig.enabled && (
            <div className="space-y-3 border-t border-line pt-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block space-y-1">
                  <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-ink-muted">
                    Server URL
                  </span>
                  <input
                    type="url"
                    value={jarvisConfig.endpoint}
                    onChange={(e) => updateJarvisConfig({ endpoint: e.target.value })}
                    placeholder="http://localhost:8000"
                    className="pr-control w-full px-3 py-2 font-mono text-xs"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-ink-muted">
                    Model Override (optional)
                  </span>
                  <input
                    type="text"
                    value={jarvisConfig.model}
                    onChange={(e) => updateJarvisConfig({ model: e.target.value })}
                    placeholder="Server default"
                    className="pr-control w-full px-3 py-2 font-mono text-xs"
                  />
                </label>
              </div>
              <label className="block space-y-1">
                <span className="font-mono text-[10px] uppercase tracking-[0.06em] text-ink-muted">
                  Bearer Token (optional, local only)
                </span>
                <input
                  type="password"
                  value={jarvisConfig.apiKey}
                  onChange={(e) => updateJarvisConfig({ apiKey: e.target.value })}
                  placeholder="Leave blank if local auth is disabled"
                  className="pr-control w-full px-3 py-2 font-mono text-xs"
                />
              </label>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={jarvisTesting}
                  onClick={async () => {
                    setJarvisTesting(true);
                    setJarvisStatus(null);
                    const res = await testOpenJarvisConnection(jarvisConfig);
                    setJarvisTesting(false);
                    if (res.ok) {
                      setJarvisStatus({
                        ok: true,
                        text: res.models.length
                          ? `Connected · ${res.models.length} model${res.models.length === 1 ? '' : 's'}`
                          : 'Connected',
                      });
                      if (!jarvisConfig.model && res.models[0]) {
                        updateJarvisConfig({ model: res.models[0] });
                      }
                    } else {
                      setJarvisStatus({ ok: false, text: res.error || 'Unreachable' });
                    }
                  }}
                  className="pr-btn-radius inline-flex items-center gap-1.5 border border-line bg-canvas px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-muted disabled:opacity-50 cursor-pointer"
                >
                  {jarvisTesting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  Test Connection
                </button>
                <button
                  type="button"
                  onClick={() => setJarvisOpen(true)}
                  className="pr-btn-radius inline-flex items-center gap-1.5 bg-primary px-3 py-1.5 text-xs font-semibold text-primary-ink hover:bg-primary-hover cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Open Jarvis Coach
                </button>
                {jarvisStatus && (
                  <span
                    className={`pr-pill px-2.5 py-1 text-[11px] font-medium ${
                      jarvisStatus.ok
                        ? 'bg-recovery-soft text-recovery'
                        : 'bg-alert-soft text-alert'
                    }`}
                  >
                    {jarvisStatus.text}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-ink-muted">
                Also includes an installable <code className="font-mono text-ink">skills/productive-registry</code> helper for using OpenJarvis CLI with exported JSON backups. On mobile over HTTPS, point Server URL to an HTTPS tunnel (Cloudflare Tunnel or Tailscale).
              </p>
            </div>
          )}
        </div>

        <div className="pr-panel p-4 space-y-4 sm:p-5">
          <div>
            <h2 className="pr-heading-sm text-sm font-bold text-ink">
              JSON Backup & Local Storage
            </h2>
            <p className="mt-0.5 text-xs text-ink-secondary">
              Everything is saved automatically in your browser. Export a JSON snapshot before switching profiles or moving devices.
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
              onClick={() => {
                exportStateAsJson(state);
                showToast('JSON backup downloaded.', 'success');
              }}
              className="pr-btn-radius inline-flex items-center gap-1.5 bg-primary px-3.5 py-2 text-xs font-semibold text-primary-ink hover:bg-primary-hover cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              Export JSON
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="pr-btn-radius inline-flex items-center gap-1.5 border border-line bg-canvas px-3.5 py-2 text-xs font-medium text-ink hover:bg-surface-muted cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" />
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
              className="pr-btn-radius inline-flex items-center gap-1.5 border border-alert/40 bg-alert-soft px-3.5 py-2 text-xs font-semibold text-alert hover:opacity-90 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset Defaults
            </button>
          </div>
        </div>
      </section>

      <ConfirmDialog
        open={Boolean(pendingBlueprint)}
        title={`Load "${pendingBlueprint?.name || ''}" profile?`}
        description="This replaces your current logs, roadmap items, labels, and settings with this starter profile while keeping your active theme. Export a JSON backup first if you want to save your current setup."
        confirmLabel="Apply Profile"
        destructive
        onCancel={() => setPendingBlueprintId(null)}
        onConfirm={() => {
          if (pendingBlueprintId) applyBlueprint(pendingBlueprintId);
          setPendingBlueprintId(null);
        }}
      />

      <ConfirmDialog
        open={confirmResetOpen}
        title="Reset Productive Registry?"
        description="This restores the default starter workspace, clearing your custom logs, roadmap edits, milestones, and settings. Consider exporting a JSON backup first."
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
