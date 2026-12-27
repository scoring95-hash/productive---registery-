import React, { useEffect, useRef, useState } from 'react';
import { Check, Download, Plus, RotateCcw, Trash2, Upload } from 'lucide-react';
import { ChapterStatus, ClassLevel, Subject } from '../types/study';
import { TimerSlotKey, useStudy } from '../context/StudyContext';
import { exportStateAsJson, isSundayDate } from '../utils/storage';
import { THEMES, normalizeThemeId } from '../data/themes';
import { WORKSPACE_BLUEPRINTS } from '../data/blueprints';
import { BudgetBar24h } from './BudgetBar24h';
import { ConfirmDialog } from './ConfirmDialog';

const STATUS_OPTIONS: ChapterStatus[] = [
  'Done',
  'Needs Practice',
  'Priority Pending',
  'Backlog',
];

const BLOCK_SLOTS: { key: TimerSlotKey; label: string }[] = [
  { key: 'block1', label: 'Block 1' },
  { key: 'block2', label: 'Block 2' },
  { key: 'gym', label: 'Recovery Slot' },
  { key: 'block3', label: 'Block 3' },
];

const SUNDAY_TASK_KEYS: {
  key: 'milestoneTest' | 'errorLogReview' | 'englishPe' | 'weeklyBuffer';
  label: string;
}[] = [
  { key: 'milestoneTest', label: 'Weekly Check / Test' },
  { key: 'errorLogReview', label: 'Error / Friction Review' },
  { key: 'englishPe', label: 'Bonus Track Target' },
  { key: 'weeklyBuffer', label: 'Planning / Buffer' },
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
    <div className="space-y-2.5 rounded-lg border border-line bg-canvas/60 p-4">
      <div>
        <h3 className="text-sm font-semibold text-ink">{title}</h3>
        <p className="text-xs text-ink-muted">{description}</p>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {items.map((item) => (
          <span
            key={item}
            className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 py-1 text-xs text-ink"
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
          className="flex-1 min-w-0 rounded-md border border-line bg-surface px-2.5 py-1.5 text-xs text-ink"
        />
        <button
          type="submit"
          className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-muted cursor-pointer"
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
    updateBlockConfig,
    setTheme,
    applyBlueprint,
    addChapter,
    updateChapter,
    deleteChapter,
    addPhase3Milestone,
    deletePhase3Milestone,
    importJsonState,
    resetAllData,
    showToast,
  } = useStudy();

  const ws = state.settings.workspace;
  const activeTheme = normalizeThemeId(state.settings.theme);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [pendingBlueprintId, setPendingBlueprintId] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  // Add Chapter form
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

  const handleAddListItem = (
    key: 'subjects' | 'mistakeTypes' | 'testTypes',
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
    key: 'subjects' | 'mistakeTypes' | 'testTypes',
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
    <div className="space-y-6 animate-soft-in">
      <section>
        <p className="text-xs text-ink-muted">
          Themes · Starter Blueprints · Custom Labels · Categories · Routine & Backups
        </p>
        <h1 className="font-editorial text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
          Customize
        </h1>
      </section>

      {/* 1. Theme Gallery */}
      <section className="rounded-xl border border-line bg-surface p-5 space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="font-editorial text-lg font-semibold text-ink">
              Themes
            </h2>
            <p className="text-xs text-ink-muted">
              2 minimal palettes and 3 futuristic robotic neon AI themes. Saves instantly in this browser.
            </p>
          </div>
          <span className="font-mono text-xs text-ink-muted capitalize">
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
                className={`group rounded-xl border p-3.5 text-left transition-colors cursor-pointer ${
                  selected
                    ? 'border-primary bg-primary-soft/45'
                    : 'border-line bg-canvas hover:border-line-strong'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    {t.swatches.map((hex, i) => (
                      <span
                        key={i}
                        style={{
                          backgroundColor: hex,
                          boxShadow:
                            t.isNeon && i === 2 ? `0 0 10px ${hex}` : undefined,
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

      {/* 2. Starter Blueprints */}
      <section className="rounded-xl border border-line bg-surface p-5 space-y-4">
        <div>
          <h2 className="font-editorial text-lg font-semibold text-ink">
            Starter Blueprints
          </h2>
          <p className="text-xs text-ink-muted">
            Switch the entire workspace for any study track, career goal, or personal routine. Your chosen theme stays intact.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
          {WORKSPACE_BLUEPRINTS.map((bp) => (
            <article
              key={bp.id}
              className="flex flex-col justify-between gap-3 rounded-lg border border-line bg-canvas p-4"
            >
              <div>
                <p className="text-[11px] font-medium text-ink-muted">{bp.tagline}</p>
                <h3 className="mt-0.5 font-editorial text-base font-semibold text-ink">
                  {bp.name}
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-ink-secondary">
                  {bp.description}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPendingBlueprintId(bp.id)}
                className="w-full rounded-md border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-muted cursor-pointer"
              >
                Use Blueprint
              </button>
            </article>
          ))}
        </div>
      </section>

      {/* 3. Workspace Branding & Labels */}
      <section className="rounded-xl border border-line bg-surface p-5 space-y-4">
        <div>
          <h2 className="font-editorial text-lg font-semibold text-ink">
            Workspace Name & Labels
          </h2>
          <p className="text-xs text-ink-muted">
            Rename every major term so the OS fits your exact exam, job, project, or habit system.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {[
            { key: 'appName' as const, label: 'Workspace / App Name' },
            { key: 'subtitle' as const, label: 'Dashboard Subtitle' },
            { key: 'itemPlural' as const, label: 'Roadmap Item Word (e.g. chapters, tasks)' },
            { key: 'groupALabel' as const, label: 'Track A / Foundation Label' },
            { key: 'groupBLabel' as const, label: 'Track B / Main Focus Label' },
            { key: 'primaryTrackLabel' as const, label: 'Split Primary Label (80%)' },
            { key: 'secondaryTrackLabel' as const, label: 'Split Secondary Label (20%)' },
            { key: 'bonusTrackLabel' as const, label: 'Bonus Weekly Target Label' },
            { key: 'sessionSingular' as const, label: 'Session Word (Singular)' },
            { key: 'sessionPlural' as const, label: 'Session Word (Plural)' },
            { key: 'pairCheck1Label' as const, label: 'Session Gate Check 1' },
            { key: 'pairCheck2Label' as const, label: 'Session Gate Check 2' },
            { key: 'techLabel' as const, label: 'Daily Budget / Screen Cap Label' },
            { key: 'milestoneLabel' as const, label: 'Milestone / Test Label' },
            { key: 'errorLogTitle' as const, label: 'Error / Friction Log Title' },
          ].map((field) => (
            <label
              key={field.key}
              className="space-y-1 text-xs font-medium text-ink-secondary"
            >
              <span>{field.label}</span>
              <input
                value={ws[field.key]}
                onChange={(e) => updateWorkspace({ [field.key]: e.target.value })}
                className="w-full rounded-lg border border-line bg-canvas px-3 py-2 text-xs text-ink"
              />
            </label>
          ))}
        </div>
      </section>

      {/* 4. Categories, Issue Types & Test/Milestone Types */}
      <section className="rounded-xl border border-line bg-surface p-5 space-y-4">
        <div>
          <h2 className="font-editorial text-lg font-semibold text-ink">
            Categories & Dropdown Lists
          </h2>
          <p className="text-xs text-ink-muted">
            Customize subjects/domains, mistake/friction categories, and milestone/test types used across all forms and filters.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <StringListEditor
            title="Subjects / Categories"
            description="Used in blocks, roadmap, quick log, error log & Grill Me."
            placeholder="Add category (e.g. Biology, Design)..."
            items={ws.subjects}
            onAdd={(v) => handleAddListItem('subjects', v)}
            onRemove={(v) => handleRemoveListItem('subjects', v)}
          />
          <StringListEditor
            title="Mistake / Friction Types"
            description="Used when logging mistakes or blockers."
            placeholder="Add type (e.g. Edge Case)..."
            items={ws.mistakeTypes}
            onAdd={(v) => handleAddListItem('mistakeTypes', v)}
            onRemove={(v) => handleRemoveListItem('mistakeTypes', v)}
          />
          <StringListEditor
            title="Test / Milestone Types"
            description="Used in the Test-Lock / checkpoint scheduler."
            placeholder="Add type (e.g. Mock Interview)..."
            items={ws.testTypes}
            onAdd={(v) => handleAddListItem('testTypes', v)}
            onRemove={(v) => handleRemoveListItem('testTypes', v)}
          />
        </div>
      </section>

      {/* 5. Daily 3-Block & Sunday Reset Copy */}
      <section className="rounded-xl border border-line bg-surface p-5 space-y-5">
        <div>
          <h2 className="font-editorial text-lg font-semibold text-ink">
            Daily Blocks & Sunday Reset Copy
          </h2>
          <p className="text-xs text-ink-muted">
            Personalize every block title, subtitle, P.E.O.S. pillar tag, and weekly reset checklist item.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {BLOCK_SLOTS.map(({ key, label }) => {
            const cfg = ws.blocks[key];
            return (
              <div
                key={key}
                className="space-y-2 rounded-lg border border-line bg-canvas/60 p-3.5"
              >
                <p className="text-xs font-semibold text-ink">{label}</p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <input
                    value={cfg.title}
                    onChange={(e) => updateBlockConfig(key, { title: e.target.value })}
                    placeholder="Title"
                    className="rounded-md border border-line bg-surface px-2.5 py-1.5 text-xs text-ink sm:col-span-2"
                  />
                  <input
                    value={cfg.peosLabel}
                    onChange={(e) => updateBlockConfig(key, { peosLabel: e.target.value })}
                    placeholder="Pillar tag"
                    className="rounded-md border border-line bg-surface px-2.5 py-1.5 text-xs text-ink"
                  />
                </div>
                <input
                  value={cfg.subtitle}
                  onChange={(e) => updateBlockConfig(key, { subtitle: e.target.value })}
                  placeholder="Subtitle / focus description"
                  className="w-full rounded-md border border-line bg-surface px-2.5 py-1.5 text-xs text-ink"
                />
              </div>
            );
          })}
        </div>

        <div className="space-y-3 border-t border-line pt-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs font-medium text-ink-secondary">
              <span>Sunday Reset Heading</span>
              <input
                value={ws.sundayTitle}
                onChange={(e) => updateWorkspace({ sundayTitle: e.target.value })}
                className="w-full rounded-lg border border-line bg-canvas px-3 py-2 text-xs text-ink"
              />
            </label>
            <label className="space-y-1 text-xs font-medium text-ink-secondary">
              <span>Sunday Reset Subtitle</span>
              <input
                value={ws.sundaySubtitle}
                onChange={(e) => updateWorkspace({ sundaySubtitle: e.target.value })}
                className="w-full rounded-lg border border-line bg-canvas px-3 py-2 text-xs text-ink"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {SUNDAY_TASK_KEYS.map(({ key, label }) => {
              const task = ws.sundayTasks[key];
              return (
                <div
                  key={key}
                  className="space-y-1.5 rounded-lg border border-line bg-canvas/60 p-3"
                >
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
                    className="w-full rounded-md border border-line bg-surface px-2.5 py-1.5 text-xs text-ink"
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
                    className="w-full rounded-md border border-line bg-surface px-2.5 py-1.5 text-xs text-ink-secondary"
                  />
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 6. Lifestyle & Non-Negotiables + Live 24-Hour Budget Bar */}
      <section className="rounded-xl border border-line bg-surface p-5 space-y-5">
        <div>
          <h2 className="font-editorial text-lg font-semibold text-ink">
            Lifestyle & Non-Negotiables
          </h2>
          <p className="text-xs text-ink-muted">
            Protect sleep, recovery, and daily caps—watch remaining focus capacity live below.
          </p>
        </div>

        <div className="rounded-lg border border-line bg-canvas p-4">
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
              min={6}
              max={10.5}
              step={0.5}
              value={state.settings.sleepHours}
              onChange={(e) =>
                updateSettings({ sleepHours: Number(e.target.value) })
              }
              className="w-full accent-primary"
            />
          </label>

          <label className="space-y-1.5 text-xs font-medium text-ink-secondary">
            <span className="flex justify-between">
              <span>{ws.blocks.gym.title} (hrs)</span>
              <span className="font-mono tabular-nums text-ink">
                {state.settings.gymHours}h
              </span>
            </span>
            <input
              type="range"
              min={0}
              max={3.5}
              step={0.5}
              value={state.settings.gymHours}
              onChange={(e) =>
                updateSettings({ gymHours: Number(e.target.value) })
              }
              className="w-full accent-primary"
            />
          </label>

          <div className="space-y-1.5 text-xs font-medium text-ink-secondary">
            <span>Recovery Slot Position</span>
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-surface-muted p-1">
              {(['morning', 'evening'] as const).map((win) => (
                <button
                  key={win}
                  type="button"
                  onClick={() =>
                    updateSettings({
                      gymWindow: win,
                      gymTimeLabel: win === 'morning' ? '6:30–8:30 AM' : '4:00–6:00 PM',
                    })
                  }
                  className={`rounded-md py-1.5 text-xs font-medium capitalize transition-colors cursor-pointer ${
                    state.settings.gymWindow === win
                      ? 'bg-surface text-ink shadow-xs'
                      : 'text-ink-muted hover:text-ink'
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
              className="w-full rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-xs text-ink"
            />
          </label>

          <label className="space-y-1.5 text-xs font-medium text-ink-secondary">
            <span>Cap Mon–Sat (min)</span>
            <input
              type="number"
              min={0}
              max={360}
              step={5}
              value={state.settings.techWeekdayCapMin}
              onChange={(e) =>
                updateSettings({
                  techWeekdayCapMin: Math.max(0, Number(e.target.value) || 0),
                })
              }
              className="w-full rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-xs tabular-nums text-ink"
            />
          </label>

          <label className="space-y-1.5 text-xs font-medium text-ink-secondary">
            <span>Cap Sunday (min)</span>
            <input
              type="number"
              min={0}
              max={480}
              step={15}
              value={state.settings.techSundayCapMin}
              onChange={(e) =>
                updateSettings({
                  techSundayCapMin: Math.max(0, Number(e.target.value) || 0),
                })
              }
              className="w-full rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-xs tabular-nums text-ink"
            />
          </label>

          <label className="space-y-1.5 text-xs font-medium text-ink-secondary">
            <span>Block 1 Target (hrs)</span>
            <input
              type="number"
              min={0.5}
              max={6}
              step={0.25}
              value={state.settings.block1Hours}
              onChange={(e) =>
                updateSettings({
                  block1Hours: Math.max(0.5, Number(e.target.value) || 3),
                })
              }
              className="w-full rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-xs tabular-nums text-ink"
            />
          </label>

          <label className="space-y-1.5 text-xs font-medium text-ink-secondary">
            <span>Block 2 Target (hrs)</span>
            <input
              type="number"
              min={0.5}
              max={6}
              step={0.25}
              value={state.settings.block2Hours}
              onChange={(e) =>
                updateSettings({
                  block2Hours: Math.max(0.5, Number(e.target.value) || 2.5),
                })
              }
              className="w-full rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-xs tabular-nums text-ink"
            />
          </label>

          <label className="space-y-1.5 text-xs font-medium text-ink-secondary">
            <span>Block 3 Target (hrs)</span>
            <input
              type="number"
              min={0.5}
              max={5}
              step={0.25}
              value={state.settings.block3Hours}
              onChange={(e) =>
                updateSettings({
                  block3Hours: Math.max(0.5, Number(e.target.value) || 1.75),
                })
              }
              className="w-full rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-xs tabular-nums text-ink"
            />
          </label>
        </div>
      </section>

      {/* 7. Rules, Guardrails & MVD Checklist */}
      <section className="rounded-xl border border-line bg-surface p-5 space-y-5">
        <div>
          <h2 className="font-editorial text-lg font-semibold text-ink">
            Rules & Guardrails
          </h2>
          <p className="text-xs text-ink-muted">
            Tune daily {ws.sessionSingular.toLowerCase()} soft cap, split ratio, Time-Box default, milestone intervals, and MVD floor.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <label className="space-y-1.5 text-xs font-medium text-ink-secondary">
            <span>Daily {ws.sessionSingular} Soft Cap</span>
            <input
              type="number"
              min={1}
              max={8}
              value={state.settings.pwLectureCap}
              onChange={(e) =>
                updateSettings({
                  pwLectureCap: Math.max(1, Math.min(8, Number(e.target.value) || 2)),
                })
              }
              className="w-full rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-xs tabular-nums text-ink"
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
            <input
              type="number"
              min={2}
              max={30}
              value={state.settings.defaultTimeBoxDays}
              onChange={(e) =>
                updateSettings({
                  defaultTimeBoxDays: Math.max(2, Number(e.target.value) || 6),
                })
              }
              className="w-full rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-xs tabular-nums text-ink"
            />
          </label>

          <label className="space-y-1.5 text-xs font-medium text-ink-secondary">
            <span>{ws.milestoneLabel} Interval (days)</span>
            <input
              type="number"
              min={7}
              max={60}
              value={state.settings.testLockIntervalDays}
              onChange={(e) =>
                updateSettings({
                  testLockIntervalDays: Math.max(7, Number(e.target.value) || 14),
                })
              }
              className="w-full rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-xs tabular-nums text-ink"
            />
          </label>

          <label className="space-y-1.5 text-xs font-medium text-ink-secondary">
            <span>Postponement Warning (days)</span>
            <input
              type="number"
              min={3}
              max={30}
              value={state.settings.maxPostponeDays}
              onChange={(e) =>
                updateSettings({
                  maxPostponeDays: Math.max(3, Number(e.target.value) || 7),
                })
              }
              className="w-full rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-xs tabular-nums text-ink"
            />
          </label>

          <label className="space-y-1.5 text-xs font-medium text-ink-secondary">
            <span>{ws.bonusTrackLabel} Weekly (hrs)</span>
            <input
              type="number"
              min={0.5}
              max={20}
              step={0.5}
              value={state.settings.weeklyLangPeTargetHrs}
              onChange={(e) =>
                updateSettings({
                  weeklyLangPeTargetHrs: Math.max(0.5, Number(e.target.value) || 2),
                })
              }
              className="w-full rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-xs tabular-nums text-ink"
            />
          </label>

          <label className="space-y-1.5 text-xs font-medium text-ink-secondary">
            <span>MVD Floor Target (hrs)</span>
            <input
              type="number"
              min={0.5}
              max={5}
              step={0.5}
              value={state.settings.mvdFloorHours}
              onChange={(e) =>
                updateSettings({
                  mvdFloorHours: Math.max(0.5, Number(e.target.value) || 2),
                })
              }
              className="w-full rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-xs tabular-nums text-ink"
            />
          </label>
        </div>

        {/* MVD Checklist editor */}
        <div className="space-y-2.5 border-t border-line pt-4">
          <p className="text-xs font-semibold text-ink">Minimum Viable Day Checklist</p>
          <div className="space-y-2">
            {state.settings.mvdTasks.map((t) => (
              <div
                key={t.id}
                className="flex items-center justify-between gap-3 rounded-lg border border-line bg-canvas px-3 py-2 text-xs"
              >
                <span className="text-ink">{t.label}</span>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-mono tabular-nums text-ink-muted">{t.minutes}m</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveMvdTask(t.id)}
                    aria-label={`Remove ${t.label}`}
                    className="rounded p-1 text-ink-muted hover:text-alert cursor-pointer"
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
              className="flex-1 min-w-[200px] rounded-lg border border-line bg-canvas px-3 py-1.5 text-xs text-ink"
            />
            <input
              type="number"
              min={5}
              max={180}
              value={newMvdMin}
              onChange={(e) => setNewMvdMin(Number(e.target.value))}
              className="w-20 rounded-lg border border-line bg-canvas px-2 py-1.5 font-mono text-xs tabular-nums text-ink"
            />
            <button
              type="submit"
              className="rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-muted cursor-pointer"
            >
              Add Task
            </button>
          </form>
        </div>
      </section>

      {/* 8. Roadmap / Syllabus Manager */}
      <section className="rounded-xl border border-line bg-surface p-5 space-y-4">
        <div>
          <h2 className="font-editorial text-lg font-semibold text-ink">
            Roadmap Items Manager
          </h2>
          <p className="text-xs text-ink-muted">
            Add, edit, delete, or change statuses for any {ws.groupALabel} or {ws.groupBLabel} item across your categories.
          </p>
        </div>

        <form
          onSubmit={handleAddChapter}
          className="grid grid-cols-1 gap-3 rounded-lg border border-line bg-canvas p-4 sm:grid-cols-2 lg:grid-cols-6"
        >
          <select
            value={newSubject}
            onChange={(e) => setNewSubject(e.target.value as Subject)}
            aria-label="New item category"
            className="rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink"
          >
            {ws.subjects.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <select
            value={newClass}
            onChange={(e) => setNewClass(Number(e.target.value) as ClassLevel)}
            aria-label="New item group"
            className="rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink"
          >
            <option value={11}>{ws.groupALabel}</option>
            <option value={12}>{ws.groupBLabel}</option>
          </select>

          <input
            required
            placeholder="Item title"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            className="rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink lg:col-span-2"
          />

          <select
            value={newStatus}
            onChange={(e) => setNewStatus(e.target.value as ChapterStatus)}
            aria-label="New item status"
            className="rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink"
          >
            {STATUS_OPTIONS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1 rounded-lg bg-primary px-3 py-2 text-xs font-medium text-primary-ink hover:bg-primary-hover cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" /> Add
          </button>

          <input
            placeholder="Optional note (e.g. High-ROI or prerequisite)"
            value={newNotes}
            onChange={(e) => setNewNotes(e.target.value)}
            className="rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink sm:col-span-2 lg:col-span-4"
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
                Bridge prereq
              </label>
            )}
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={newHighRoi}
                onChange={(e) => setNewHighRoi(e.target.checked)}
                className="h-3.5 w-3.5 accent-primary"
              />
              High-ROI
            </label>
          </div>
        </form>

        <div className="max-h-[420px] overflow-y-auto overflow-x-auto rounded-lg border border-line">
          <table className="w-full min-w-[680px] border-collapse text-left text-xs">
            <thead className="sticky top-0 bg-surface-muted text-ink-muted">
              <tr>
                <th className="px-3 py-2.5 font-medium">Title</th>
                <th className="px-3 py-2.5 font-medium">Category</th>
                <th className="px-3 py-2.5 font-medium">Track</th>
                <th className="px-3 py-2.5 font-medium">Status</th>
                <th className="px-3 py-2.5 font-medium">Tags</th>
                <th className="px-3 py-2.5 text-right font-medium">Remove</th>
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
                      aria-label="Edit item title"
                      className="w-full rounded border border-transparent bg-transparent px-1 py-0.5 font-medium text-ink focus:border-line focus:bg-canvas"
                    />
                  </td>
                  <td className="px-3 py-2">
                    <select
                      value={ch.subject}
                      onChange={(e) =>
                        updateChapter(ch.id, { subject: e.target.value as Subject })
                      }
                      aria-label={`Category for ${ch.title}`}
                      className="rounded border border-line bg-canvas px-2 py-1 text-ink"
                    >
                      {ws.subjects.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                      {!ws.subjects.includes(ch.subject) && (
                        <option value={ch.subject}>{ch.subject}</option>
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
                      className="rounded border border-line bg-canvas px-2 py-1 text-ink"
                    >
                      <option value={11}>{ws.groupALabel}</option>
                      <option value={12}>{ws.groupBLabel}</option>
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
                      className="rounded border border-line bg-canvas px-2 py-1 text-ink"
                    >
                      {STATUS_OPTIONS.map((s) => (
                        <option key={s} value={s}>
                          {s}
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
                          Bridge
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
                        High-ROI
                      </label>
                    </div>
                  </td>
                  <td className="px-3 py-2 text-right">
                    <button
                      type="button"
                      onClick={() => deleteChapter(ch.id)}
                      aria-label={`Delete ${ch.title}`}
                      className="rounded p-1 text-ink-muted hover:text-alert cursor-pointer"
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

      {/* 9. Final Sprint / Phase 3 Milestones Manager */}
      <section className="rounded-xl border border-line bg-surface p-5 space-y-4">
        <div>
          <h2 className="font-editorial text-lg font-semibold text-ink">
            {state.settings.phaseCards[2]?.title || 'Phase 3'} Milestones
          </h2>
          <p className="text-xs text-ink-muted">
            Customize the checklist shown at the bottom of Roadmap & Syllabus.
          </p>
        </div>

        <div className="space-y-2">
          {state.phase3Milestones.map((m) => (
            <div
              key={m.id}
              className="flex items-center justify-between gap-3 rounded-lg border border-line bg-canvas px-3 py-2 text-xs"
            >
              <div>
                <p className="font-medium text-ink">{m.label}</p>
                <p className="text-ink-muted">{m.group}</p>
              </div>
              <button
                type="button"
                onClick={() => deletePhase3Milestone(m.id)}
                aria-label={`Remove ${m.label}`}
                className="rounded p-1 text-ink-muted hover:text-alert cursor-pointer"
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
            className="rounded-lg border border-line bg-canvas px-3 py-2 text-xs text-ink sm:col-span-2"
          />
          <input
            placeholder="Group (e.g. Portfolio, Boards)"
            value={newMilestoneGroup}
            onChange={(e) => setNewMilestoneGroup(e.target.value)}
            className="rounded-lg border border-line bg-canvas px-3 py-2 text-xs text-ink"
          />
          <button
            type="submit"
            className="rounded-lg border border-line bg-surface px-3 py-2 text-xs font-medium text-ink hover:bg-surface-muted cursor-pointer"
          >
            Add Milestone
          </button>
        </form>
      </section>

      {/* 10. Fixed Countdown Dates & JSON Backup */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-line bg-surface p-5 space-y-4">
          <div>
            <h2 className="font-editorial text-lg font-semibold text-ink">
              Fixed Countdown Dates
            </h2>
            <p className="text-xs text-ink-muted">
              Matches the 3 countdown cards in {ws.milestoneLabel}s & {ws.errorLogTitle}.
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
                  className="w-full rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-xs text-ink"
                />
              </label>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-line bg-surface p-5 space-y-4">
          <div>
            <h2 className="font-editorial text-lg font-semibold text-ink">
              JSON Backup & Local Storage
            </h2>
            <p className="mt-0.5 text-xs text-ink-muted">
              Everything is saved automatically in this browser’s localStorage. Export a JSON snapshot before switching blueprints or moving devices.
            </p>
          </div>

          {importError && (
            <p className="rounded-lg border border-alert/30 bg-alert-soft px-3 py-2 text-xs text-alert">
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
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-medium text-primary-ink hover:bg-primary-hover cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              Export JSON
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-canvas px-3.5 py-2 text-xs font-medium text-ink hover:bg-surface-muted cursor-pointer"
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
              className="inline-flex items-center gap-1.5 rounded-lg border border-alert/30 bg-alert-soft px-3.5 py-2 text-xs font-medium text-alert hover:opacity-90 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset Defaults
            </button>
          </div>
        </div>
      </section>

      <ConfirmDialog
        open={Boolean(pendingBlueprint)}
        title={`Load "${pendingBlueprint?.name || ''}" blueprint?`}
        description="This replaces your current logs, roadmap items, labels, and settings with this starter blueprint while keeping your active theme. Export a JSON backup first if you want to keep your current setup."
        confirmLabel="Apply Blueprint"
        destructive
        onCancel={() => setPendingBlueprintId(null)}
        onConfirm={() => {
          if (pendingBlueprintId) applyBlueprint(pendingBlueprintId);
          setPendingBlueprintId(null);
        }}
      />

      <ConfirmDialog
        open={confirmResetOpen}
        title="Reset all Study OS data?"
        description="This replaces your current logs, roadmap edits, scheduled milestones, error log, and settings with the pre-loaded default JEE + Class 12 CBSE state. Consider exporting a JSON backup first."
        confirmLabel="Reset to Defaults"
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
