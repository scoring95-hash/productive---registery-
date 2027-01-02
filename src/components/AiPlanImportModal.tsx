import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  FileText,
  Loader2,
  RotateCcw,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import {
  BudgetPlan,
  ChapterPlanGroup,
  ChapterStatus,
  ClassLevel,
  GoalHorizon,
  PlanMeta,
} from '../types/study';
import { useStudy } from '../context/StudyContext';
import { getTodayKey } from '../utils/storage';
import { getActiveAiInfo, parsePlanLocally } from '../utils/localCatchUp';
import { GEMINI_HELIUM_LABEL, importPlanWithGeminiHelium } from '../utils/geminiHelium';
import { loadOpenJarvisConfig } from '../utils/openJarvis';

interface ParsedChapter {
  title: string;
  subject: string;
  classLevel: ClassLevel;
  status: ChapterStatus;
  planGroup?: ChapterPlanGroup;
  totalUnits?: number;
  completedUnits?: number;
  plannedHours?: number;
  weekTag?: string;
  targetWindow?: string;
  isBridge: boolean;
  highRoi: boolean;
  notes?: string;
}

interface ParsedHabit {
  label: string;
  detail?: string;
}

interface ParsedWeek {
  label: string;
  startDate?: string;
  endDate?: string;
  targetHours?: number;
  habitTarget?: number;
  summary: string;
  done: boolean;
}

interface ParsedTask {
  date: string;
  slot: string;
  title: string;
  hours?: number;
  done: boolean;
  isRest?: boolean;
}

interface ParsedGoal {
  horizon: GoalHorizon;
  title: string;
  subject?: string;
  dueDate?: string;
  targetValue?: number;
  unit?: string;
}

interface ParsedMilestone {
  title: string;
  type: string;
  scope: string;
  scheduledDate: string;
}

interface ImportPreview {
  summary: string;
  planMeta?: PlanMeta;
  budgetPlan?: BudgetPlan;
  rechargeDates: string[];
  habits: ParsedHabit[];
  chapters: ParsedChapter[];
  weeklyPlans: ParsedWeek[];
  scheduledTasks: ParsedTask[];
  goals: ParsedGoal[];
  milestones: ParsedMilestone[];
}

const HORIZON_LABELS: Record<GoalHorizon, string> = {
  daily: 'Daily',
  weekly: 'Weekly',
  monthly: 'Monthly',
};

const GROUP_LABELS: Record<ChapterPlanGroup, string> = {
  core: 'Core',
  recap: 'Recap',
  oneshot: 'One-Shot',
  deferred: 'Deferred',
};

function makeIndexMap(len: number, val = true): Record<number, boolean> {
  const map: Record<number, boolean> = {};
  for (let i = 0; i < len; i++) map[i] = val;
  return map;
}

function formatDayShort(dateKey: string): string {
  const dt = new Date(`${dateKey}T12:00:00`);
  if (Number.isNaN(dt.getTime())) return dateKey;
  return dt.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}


function useBodyScrollLock(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [enabled]);
}

export function AiPlanImportModal() {
  const {
    state,
    planImportOpen,
    setPlanImportOpen,
    setSelectedDate,
    addChaptersBatch,
    addGoalsBatch,
    addTestsBatch,
    setPlanMeta,
    setBudgetPlan,
    addRechargeDatesBatch,
    addHabitsBatch,
    addWeeklyPlansBatch,
    addScheduledTasksBatch,
    showToast,
  } = useStudy();
  useBodyScrollLock(planImportOpen); // pr-body-lock

  const [rawText, setRawText] = useState('');
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [engineNote, setEngineNote] = useState<string | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);

  const [includeMeta, setIncludeMeta] = useState(true);
  const [includeBudget, setIncludeBudget] = useState(true);
  const [includeRecharge, setIncludeRecharge] = useState(true);
  const [selectedHabits, setSelectedHabits] = useState<Record<number, boolean>>({});
  const [selectedWeeks, setSelectedWeeks] = useState<Record<number, boolean>>({});
  const [selectedTasks, setSelectedTasks] = useState<Record<number, boolean>>({});
  const [selectedChapters, setSelectedChapters] = useState<Record<number, boolean>>({});
  const [selectedGoals, setSelectedGoals] = useState<Record<number, boolean>>({});
  const [selectedMilestones, setSelectedMilestones] = useState<Record<number, boolean>>({});

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const ws = state.settings.workspace;

  useEffect(() => {
    if (!planImportOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        setPlanImportOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [planImportOpen, busy, setPlanImportOpen]);

  const totalSelected = useMemo(() => {
    if (!preview) return 0;
    let count = 0;
    if (includeMeta && preview.planMeta) count += 1;
    if (includeBudget && preview.budgetPlan) count += 1;
    if (includeRecharge && preview.rechargeDates.length > 0) count += preview.rechargeDates.length;
    count += preview.habits.filter((_, i) => selectedHabits[i]).length;
    count += preview.weeklyPlans.filter((_, i) => selectedWeeks[i]).length;
    count += preview.scheduledTasks.filter((_, i) => selectedTasks[i]).length;
    count += preview.chapters.filter((_, i) => selectedChapters[i]).length;
    count += preview.goals.filter((_, i) => selectedGoals[i]).length;
    count += preview.milestones.filter((_, i) => selectedMilestones[i]).length;
    return count;
  }, [
    preview,
    includeMeta,
    includeBudget,
    includeRecharge,
    selectedHabits,
    selectedWeeks,
    selectedTasks,
    selectedChapters,
    selectedGoals,
    selectedMilestones,
  ]);

  const groupedTasks = useMemo(() => {
    if (!preview) return [];
    const map = new Map<string, Array<{ task: ParsedTask; idx: number }>>();
    preview.scheduledTasks.forEach((task, idx) => {
      const list = map.get(task.date) ?? [];
      list.push({ task, idx });
      map.set(task.date, list);
    });
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [preview]);

  if (!planImportOpen) return null;

  const resetAll = () => {
    setPreview(null);
    setError(null);
    setEngineNote(null);
    setIncludeMeta(true);
    setIncludeBudget(true);
    setIncludeRecharge(true);
    setSelectedHabits({});
    setSelectedWeeks({});
    setSelectedTasks({});
    setSelectedChapters({});
    setSelectedGoals({});
    setSelectedMilestones({});
  };

  const closeModal = () => setPlanImportOpen(false);

  const loadFile = (file: File) => {
    if (file.size > 512 * 1024) {
      setError('File is too large. Please upload a text or Markdown file under 512 KB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      if (text.trim()) {
        setRawText(text.slice(0, 28000));
        setError(null);
      }
    };
    reader.onerror = () => {
      setError('Could not read that file. Try pasting the text directly.');
    };
    reader.readAsText(file);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) loadFile(file);
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) loadFile(file);
  };

  const handleAnalyze = async () => {
    const trimmed = rawText.trim();
    if (trimmed.length < 5) {
      setError('Paste your plan, syllabus, habits, schedule, or goals first.');
      return;
    }

    setBusy(true);
    setError(null);
    setEngineNote(null);
    const todayDate = getTodayKey();
    try {
      const cfg = loadOpenJarvisConfig();
      let data: Record<string, unknown>;
      if (cfg.provider === 'gemini') {
        try {
          data = await importPlanWithGeminiHelium({
            text: trimmed,
            defaultSubjects: ws.subjects,
            todayDate,
          });
          setEngineNote(`Parsed with ${GEMINI_HELIUM_LABEL}`);
        } catch (aiErr) {
          data = parsePlanLocally(trimmed, ws.subjects, todayDate) as unknown as Record<string, unknown>;
          setEngineNote(
            `Parsed locally (fallback: ${aiErr instanceof Error ? aiErr.message.slice(0, 80) : 'offline'})`
          );
        }
      } else {
        data = parsePlanLocally(trimmed, ws.subjects, todayDate) as unknown as Record<string, unknown>;
        setEngineNote(`Parsed with ${getActiveAiInfo().shortLabel}`);
      }

      const nextPreview: ImportPreview = {
        summary: typeof data.summary === 'string' ? data.summary : 'Plan parsed.',
        planMeta:
          data.planMeta && typeof data.planMeta === 'object'
            ? (data.planMeta as PlanMeta)
            : undefined,
        budgetPlan:
          data.budgetPlan && typeof data.budgetPlan === 'object'
            ? (data.budgetPlan as BudgetPlan)
            : undefined,
        rechargeDates: Array.isArray(data.rechargeDates) ? (data.rechargeDates as string[]) : [],
        habits: Array.isArray(data.habits) ? (data.habits as ParsedHabit[]) : [],
        chapters: Array.isArray(data.chapters) ? (data.chapters as ParsedChapter[]) : [],
        weeklyPlans: Array.isArray(data.weeklyPlans) ? (data.weeklyPlans as ParsedWeek[]) : [],
        scheduledTasks: Array.isArray(data.scheduledTasks) ? (data.scheduledTasks as ParsedTask[]) : [],
        goals: Array.isArray(data.goals) ? (data.goals as ParsedGoal[]) : [],
        milestones: Array.isArray(data.milestones) ? (data.milestones as ParsedMilestone[]) : [],
      };

      setPreview(nextPreview);
      setIncludeMeta(Boolean(nextPreview.planMeta));
      setIncludeBudget(Boolean(nextPreview.budgetPlan));
      setIncludeRecharge(nextPreview.rechargeDates.length > 0);
      setSelectedHabits(makeIndexMap(nextPreview.habits.length));
      setSelectedWeeks(makeIndexMap(nextPreview.weeklyPlans.length));
      setSelectedTasks(makeIndexMap(nextPreview.scheduledTasks.length));
      setSelectedChapters(makeIndexMap(nextPreview.chapters.length));
      setSelectedGoals(makeIndexMap(nextPreview.goals.length));
      setSelectedMilestones(makeIndexMap(nextPreview.milestones.length));

      const totalFound =
        (nextPreview.planMeta ? 1 : 0) +
        (nextPreview.budgetPlan ? 1 : 0) +
        nextPreview.rechargeDates.length +
        nextPreview.habits.length +
        nextPreview.chapters.length +
        nextPreview.weeklyPlans.length +
        nextPreview.scheduledTasks.length +
        nextPreview.goals.length +
        nextPreview.milestones.length;

      if (totalFound === 0) {
        setError('No clear plan items were found. Add a bit more detail and try again.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong while analyzing.');
    } finally {
      setBusy(false);
    }
  };

  const handleInsert = () => {
    if (!preview || totalSelected === 0) return;

    const chosenHabits = preview.habits.filter((_, i) => selectedHabits[i]);
    const chosenWeeks = preview.weeklyPlans.filter((_, i) => selectedWeeks[i]);
    const chosenTasks = preview.scheduledTasks.filter((_, i) => selectedTasks[i]);
    const chosenChapters = preview.chapters.filter((_, i) => selectedChapters[i]);
    const chosenGoals = preview.goals.filter((_, i) => selectedGoals[i]);
    const chosenMilestones = preview.milestones.filter((_, i) => selectedMilestones[i]);

    if (includeMeta && preview.planMeta) setPlanMeta(preview.planMeta);
    if (includeBudget && preview.budgetPlan) setBudgetPlan(preview.budgetPlan);
    if (includeRecharge && preview.rechargeDates.length > 0) {
      addRechargeDatesBatch(preview.rechargeDates);
    }
    if (chosenHabits.length > 0) addHabitsBatch(chosenHabits);
    if (chosenWeeks.length > 0) addWeeklyPlansBatch(chosenWeeks);
    if (chosenTasks.length > 0) {
      addScheduledTasksBatch(chosenTasks);
      const earliestDate = [...chosenTasks]
        .map((t) => t.date)
        .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
        .sort()[0];
      if (earliestDate) setSelectedDate(earliestDate);
    }
    if (chosenChapters.length > 0) addChaptersBatch(chosenChapters);
    if (chosenGoals.length > 0) {
      addGoalsBatch(
        chosenGoals.map((g) => ({
          horizon: g.horizon,
          title: g.title,
          subject: g.subject,
          dueDate: g.dueDate,
          targetValue: g.targetValue,
          unit: g.unit,
          done: false,
        }))
      );
    }
    if (chosenMilestones.length > 0) {
      addTestsBatch(
        chosenMilestones.map((m) => ({
          title: m.title,
          type: m.type || ws.testTypes[0] || 'Checkpoint',
          scope: m.scope || 'Selected topics',
          scheduledDate: m.scheduledDate,
          status: 'Upcoming' as const,
        }))
      );
    }

    const parts: string[] = [];
    if (includeMeta && preview.planMeta) parts.push('plan header');
    if (includeBudget && preview.budgetPlan) parts.push('hour budget');
    if (chosenHabits.length > 0) parts.push(`${chosenHabits.length} habits`);
    if (includeRecharge && preview.rechargeDates.length > 0) {
      parts.push(`${preview.rechargeDates.length} recharge days`);
    }
    if (chosenChapters.length > 0) parts.push(`${chosenChapters.length} roadmap items`);
    if (chosenWeeks.length > 0) parts.push(`${chosenWeeks.length} weeks`);
    if (chosenTasks.length > 0) parts.push(`${chosenTasks.length} daily tasks`);
    if (chosenGoals.length > 0) parts.push(`${chosenGoals.length} goals`);
    if (chosenMilestones.length > 0) parts.push(`${chosenMilestones.length} milestones`);

    showToast(`Imported ${parts.join(', ')}.`, 'success');
    setRawText('');
    resetAll();
    closeModal();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-import-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) closeModal();
      }}
    >
      <div className="pr-panel pr-safe-bottom flex max-h-[100dvh] w-full max-w-2xl flex-col overflow-hidden rounded-b-none rounded-t-3xl bg-surface shadow-xl sm:max-h-[90dvh] sm:rounded-[22px]">
        {/* Mobile drag handle */}
        <div className="mx-auto mt-2.5 h-1.5 w-10 shrink-0 rounded-full bg-line-strong sm:hidden" aria-hidden="true" />

        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3.5 sm:px-6 sm:py-4">
          <div>
            <p className="inline-flex items-center gap-1.5 text-[11px] font-medium text-ink-muted">
              <Sparkles className="h-3.5 w-3.5 text-ink" aria-hidden="true" />
              <span>AI Plan Importer</span>
            </p>
            <h2 id="ai-import-title" className="pr-heading-sm mt-0.5 text-base font-bold text-ink sm:text-lg">
              Import Plan, Habits & Roadmap
            </h2>
          </div>
          <button
            type="button"
            onClick={closeModal}
            aria-label="Close importer"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-surface-muted text-ink-secondary hover:bg-primary hover:text-primary-ink transition-colors cursor-pointer sm:h-8 sm:w-8"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6 space-y-5">
          {error && (
            <div
              id="ai-import-error"
              role="alert"
              className="flex items-start gap-2.5 rounded-2xl border border-alert/35 bg-alert-soft px-3.5 py-2.5 text-xs text-alert"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <p className="leading-relaxed">{error}</p>
            </div>
          )}

          {!preview ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={handleDrop}
              className="space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-ink-secondary leading-relaxed max-w-lg">
                  Paste or drop any monthly plan, topic list, time budget, daily habits, rest days, weekly milestones, or dated tasks.
                </p>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="pr-pill inline-flex items-center gap-1.5 border border-line bg-surface px-3.5 py-1.5 text-[11px] font-medium text-ink hover:bg-surface-muted cursor-pointer whitespace-nowrap"
                >
                  <Upload className="h-3 w-3" aria-hidden="true" />
                  <span>Upload .txt / .md</span>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".txt,.md,.csv,text/plain,text/markdown"
                  className="hidden"
                  onChange={handleFileUpload}
                />
              </div>

              <textarea
                value={rawText}
                onChange={(e) => { setRawText(e.target.value); if (error) setError(null); }}
                aria-label="Plan text to import"
                aria-invalid={Boolean(error)}
                aria-describedby={error ? 'ai-import-error' : undefined}
                rows={6}
                placeholder="Paste your plan, topic list, time budget, habits, rest dates, weekly milestones, or daily tasks here (or drop a .txt / .md file)…"
                className={`pr-control w-full max-h-[42dvh] resize-none sm:max-h-none sm:resize-y rounded-2xl p-3.5 text-xs leading-relaxed text-ink placeholder:text-ink-muted transition-colors ${
                  dragging ? 'border-primary ring-2 ring-primary/25 bg-surface-muted/40' : ''
                }`}
              />
            </div>
          ) : (
            <div className="space-y-5">
              <div className="border-b border-line/70 pb-3 text-xs">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-semibold text-ink">{preview.summary}</p>
                  {engineNote && (
                    <span className="text-[11px] font-medium text-ink-muted">{engineNote}</span>
                  )}
                </div>
                <p className="mt-0.5 text-ink-muted">
                  Review and toggle any individual item before inserting.
                </p>
              </div>

              {/* Meta, Budget & Recharge Toggles */}
              {(preview.planMeta || preview.budgetPlan || preview.rechargeDates.length > 0) && (
                <div className="space-y-2">
                  {preview.planMeta && (
                    <button
                      type="button"
                      onClick={() => setIncludeMeta((v) => !v)}
                      className={`flex w-full items-start gap-3 rounded-xl border p-3 text-left text-xs transition-colors cursor-pointer ${
                        includeMeta ? 'border-primary bg-surface' : 'border-line bg-canvas opacity-60'
                      }`}
                    >
                      <CheckBox checked={includeMeta} />
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="font-semibold text-ink">
                          Plan Header
                          {preview.planMeta.monthLabel ? ` · ${preview.planMeta.monthLabel}` : ''}
                        </p>
                        <p className="text-[11px] text-ink-muted leading-relaxed">
                          {[
                            preview.planMeta.goal,
                            preview.planMeta.motto ? `“${preview.planMeta.motto}”` : null,
                            preview.planMeta.greenZoneMin
                              ? `Green zone ${preview.planMeta.greenZoneMin}+`
                              : null,
                            preview.planMeta.activeHabitBoxes
                              ? `${preview.planMeta.activeHabitBoxes} active boxes`
                              : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      </div>
                    </button>
                  )}

                  {preview.budgetPlan && (
                    <button
                      type="button"
                      onClick={() => setIncludeBudget((v) => !v)}
                      className={`flex w-full items-start gap-3 rounded-xl border p-3 text-left text-xs transition-colors cursor-pointer ${
                        includeBudget ? 'border-primary bg-surface' : 'border-line bg-canvas opacity-60'
                      }`}
                    >
                      <CheckBox checked={includeBudget} />
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="font-semibold text-ink tabular-nums">
                          Hour Budget · {preview.budgetPlan.plannedHours}h planned
                        </p>
                        <p className="text-[11px] text-ink-muted tabular-nums">
                          Regular {preview.budgetPlan.regularDays} × {preview.budgetPlan.regularHours}h · Recharge{' '}
                          {preview.budgetPlan.rechargeDays} × {preview.budgetPlan.rechargeHours}h · Buffer{' '}
                          {preview.budgetPlan.bufferHours}h
                        </p>
                      </div>
                    </button>
                  )}

                  {preview.rechargeDates.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setIncludeRecharge((v) => !v)}
                      className={`flex w-full items-start gap-3 rounded-xl border p-3 text-left text-xs transition-colors cursor-pointer ${
                        includeRecharge ? 'border-primary bg-surface' : 'border-line bg-canvas opacity-60'
                      }`}
                    >
                      <CheckBox checked={includeRecharge} />
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="font-semibold text-ink">
                          Protected Recharge Days ({preview.rechargeDates.length})
                        </p>
                        <p className="font-mono text-[11px] text-ink-muted tabular-nums">
                          {preview.rechargeDates.join(' · ')}
                        </p>
                      </div>
                    </button>
                  )}
                </div>
              )}

              {/* Individual Habits */}
              {preview.habits.length > 0 && (
                <PreviewSection
                  title="Daily Habits"
                  selectedCount={preview.habits.filter((_, i) => selectedHabits[i]).length}
                  totalCount={preview.habits.length}
                  onToggleAll={() => {
                    const allOn = preview.habits.every((_, i) => selectedHabits[i]);
                    setSelectedHabits(makeIndexMap(preview.habits.length, !allOn));
                  }}
                >
                  {preview.habits.map((h, idx) => (
                    <button
                      key={`${h.label}-${idx}`}
                      type="button"
                      onClick={() => setSelectedHabits((p) => ({ ...p, [idx]: !p[idx] }))}
                      className="flex w-full items-center gap-3 px-3.5 py-2 text-left text-xs hover:bg-surface-muted/40 transition-colors cursor-pointer"
                    >
                      <CheckBox checked={Boolean(selectedHabits[idx])} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-ink">{h.label}</p>
                        {h.detail && (
                          <p className="truncate text-[11px] text-ink-muted">{h.detail}</p>
                        )}
                      </div>
                    </button>
                  ))}
                </PreviewSection>
              )}

              {/* Individual Roadmap Chapters */}
              {preview.chapters.length > 0 && (
                <PreviewSection
                  title="Roadmap Items"
                  selectedCount={preview.chapters.filter((_, i) => selectedChapters[i]).length}
                  totalCount={preview.chapters.length}
                  onToggleAll={() => {
                    const allOn = preview.chapters.every((_, i) => selectedChapters[i]);
                    setSelectedChapters(makeIndexMap(preview.chapters.length, !allOn));
                  }}
                >
                  {preview.chapters.map((ch, idx) => {
                    const metaBits = [
                      ch.subject,
                      ch.planGroup ? GROUP_LABELS[ch.planGroup] : null,
                      ch.totalUnits ? `${ch.completedUnits ?? 0}/${ch.totalUnits} units` : null,
                      ch.plannedHours ? `${ch.plannedHours}h` : null,
                      ch.weekTag || ch.targetWindow || null,
                    ]
                      .filter(Boolean)
                      .join(' · ');
                    return (
                      <button
                        key={`${ch.title}-${idx}`}
                        type="button"
                        onClick={() => setSelectedChapters((p) => ({ ...p, [idx]: !p[idx] }))}
                        className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left text-xs hover:bg-surface-muted/40 transition-colors cursor-pointer"
                      >
                        <CheckBox checked={Boolean(selectedChapters[idx])} />
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-semibold text-ink">{ch.title}</p>
                          <p className="truncate text-[11px] text-ink-muted tabular-nums">
                            {metaBits}
                          </p>
                        </div>
                        <span className="text-[11px] text-ink-muted shrink-0">{ch.status}</span>
                      </button>
                    );
                  })}
                </PreviewSection>
              )}

              {/* Individual Weekly Roadmap Items */}
              {preview.weeklyPlans.length > 0 && (
                <PreviewSection
                  title="Weekly Roadmap"
                  selectedCount={preview.weeklyPlans.filter((_, i) => selectedWeeks[i]).length}
                  totalCount={preview.weeklyPlans.length}
                  onToggleAll={() => {
                    const allOn = preview.weeklyPlans.every((_, i) => selectedWeeks[i]);
                    setSelectedWeeks(makeIndexMap(preview.weeklyPlans.length, !allOn));
                  }}
                >
                  {preview.weeklyPlans.map((wk, idx) => (
                    <button
                      key={`${wk.label}-${idx}`}
                      type="button"
                      onClick={() => setSelectedWeeks((p) => ({ ...p, [idx]: !p[idx] }))}
                      className="flex w-full items-start gap-3 px-3.5 py-2.5 text-left text-xs hover:bg-surface-muted/40 transition-colors cursor-pointer"
                    >
                      <CheckBox checked={Boolean(selectedWeeks[idx])} />
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="font-semibold text-ink">
                          {wk.label}
                          {(wk.targetHours || wk.habitTarget) && (
                            <span className="ml-2 font-mono text-[11px] font-normal text-ink-muted tabular-nums">
                              {[
                                wk.targetHours ? `${wk.targetHours}h` : null,
                                wk.habitTarget ? `${wk.habitTarget} habits` : null,
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </span>
                          )}
                        </p>
                        {wk.summary && (
                          <p className="text-[11px] text-ink-muted leading-snug">{wk.summary}</p>
                        )}
                      </div>
                    </button>
                  ))}
                </PreviewSection>
              )}

              {/* Individual Scheduled Daily Tasks grouped by date */}
              {groupedTasks.length > 0 && (
                <PreviewSection
                  title="Dated Sprint Tasks"
                  selectedCount={preview.scheduledTasks.filter((_, i) => selectedTasks[i]).length}
                  totalCount={preview.scheduledTasks.length}
                  onToggleAll={() => {
                    const allOn = preview.scheduledTasks.every((_, i) => selectedTasks[i]);
                    setSelectedTasks(makeIndexMap(preview.scheduledTasks.length, !allOn));
                  }}
                >
                  {groupedTasks.map(([dateKey, items]) => (
                    <div key={dateKey}>
                      <p className="bg-surface-muted/50 px-3.5 py-1.5 text-[11px] font-semibold text-ink-secondary tabular-nums">
                        {formatDayShort(dateKey)} · {dateKey}
                      </p>
                      <div className="divide-y divide-line/50">
                        {items.map(({ task, idx }) => (
                          <button
                            key={`${dateKey}-${task.slot}-${idx}`}
                            type="button"
                            onClick={() => setSelectedTasks((p) => ({ ...p, [idx]: !p[idx] }))}
                            className="flex w-full items-center gap-3 px-3.5 py-2 text-left text-xs hover:bg-surface-muted/35 transition-colors cursor-pointer"
                          >
                            <CheckBox checked={Boolean(selectedTasks[idx])} />
                            <div className="min-w-0 flex-1">
                              <p className="truncate font-medium text-ink">
                                {task.isRest ? `○ ${task.title}` : task.title}
                              </p>
                              <p className="text-[11px] text-ink-muted tabular-nums">
                                {[
                                  task.slot,
                                  !task.isRest && task.hours ? `${task.hours}h` : null,
                                  task.done ? 'Already done' : null,
                                  task.isRest ? 'Planned rest' : null,
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </p>
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </PreviewSection>
              )}

              {/* Goals */}
              {preview.goals.length > 0 && (
                <PreviewSection
                  title="Goals"
                  selectedCount={preview.goals.filter((_, i) => selectedGoals[i]).length}
                  totalCount={preview.goals.length}
                  onToggleAll={() => {
                    const allOn = preview.goals.every((_, i) => selectedGoals[i]);
                    setSelectedGoals(makeIndexMap(preview.goals.length, !allOn));
                  }}
                >
                  {preview.goals.map((gl, idx) => (
                    <button
                      key={`${gl.title}-${idx}`}
                      type="button"
                      onClick={() => setSelectedGoals((p) => ({ ...p, [idx]: !p[idx] }))}
                      className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left text-xs hover:bg-surface-muted/40 transition-colors cursor-pointer"
                    >
                      <CheckBox checked={Boolean(selectedGoals[idx])} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold text-ink">{gl.title}</p>
                        <p className="truncate text-[11px] text-ink-muted tabular-nums">
                          {[
                            HORIZON_LABELS[gl.horizon],
                            gl.subject,
                            gl.targetValue ? `${gl.targetValue}${gl.unit ? ` ${gl.unit}` : ''}` : null,
                            gl.dueDate ? `Due ${gl.dueDate}` : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      </div>
                    </button>
                  ))}
                </PreviewSection>
              )}

              {/* Milestones */}
              {preview.milestones.length > 0 && (
                <PreviewSection
                  title="Milestones & Dates"
                  selectedCount={preview.milestones.filter((_, i) => selectedMilestones[i]).length}
                  totalCount={preview.milestones.length}
                  onToggleAll={() => {
                    const allOn = preview.milestones.every((_, i) => selectedMilestones[i]);
                    setSelectedMilestones(makeIndexMap(preview.milestones.length, !allOn));
                  }}
                >
                  {preview.milestones.map((ms, idx) => (
                    <button
                      key={`${ms.title}-${idx}`}
                      type="button"
                      onClick={() => setSelectedMilestones((p) => ({ ...p, [idx]: !p[idx] }))}
                      className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left text-xs hover:bg-surface-muted/40 transition-colors cursor-pointer"
                    >
                      <CheckBox checked={Boolean(selectedMilestones[idx])} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold text-ink">{ms.title}</p>
                        <p className="truncate text-[11px] text-ink-muted">
                          {ms.type} · {ms.scope}
                        </p>
                      </div>
                      <span className="font-mono text-[11px] text-ink-secondary tabular-nums shrink-0">
                        {ms.scheduledDate}
                      </span>
                    </button>
                  ))}
                </PreviewSection>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-surface px-4 py-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom,0px))] sm:px-6 sm:pb-3.5">
          {preview ? (
            <>
              <button
                type="button"
                onClick={resetAll}
                className="pr-pill inline-flex items-center gap-1.5 border border-line bg-surface px-3.5 py-2 text-xs font-medium text-ink-secondary hover:text-ink cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Edit Text</span>
              </button>
              <button
                type="button"
                disabled={totalSelected === 0}
                onClick={handleInsert}
                className="pr-pill inline-flex items-center gap-1.5 bg-primary px-5 py-2 text-xs font-semibold text-primary-ink hover:opacity-90 disabled:opacity-45 cursor-pointer"
              >
                <Check className="h-3.5 w-3.5" strokeWidth={2.5} aria-hidden="true" />
                <span>Insert Selected ({totalSelected})</span>
              </button>
            </>
          ) : (
            <>
              <span className="inline-flex items-center gap-1.5 text-[11px] text-ink-muted tabular-nums">
                <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {rawText.trim().length > 0
                    ? `${rawText.trim().length.toLocaleString()} / 28,000 chars`
                    : 'Paste or drop any plan'}
                </span>
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={closeModal}
                  className="pr-pill border border-line bg-surface px-4 py-2 text-xs font-medium text-ink-secondary hover:text-ink cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busy || rawText.trim().length < 5}
                  onClick={() => void handleAnalyze()}
                  className="pr-pill inline-flex items-center gap-1.5 bg-primary px-5 py-2 text-xs font-semibold text-primary-ink hover:opacity-90 disabled:opacity-50 cursor-pointer"
                >
                  {busy ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      <span>Analyzing…</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Analyze with AI</span>
                    </>
                  )}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function PreviewSection({
  title,
  selectedCount,
  totalCount,
  onToggleAll,
  children,
}: {
  title: string;
  selectedCount: number;
  totalCount: number;
  onToggleAll: () => void;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-1.5">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-bold text-ink tabular-nums">
          {title} ({selectedCount}/{totalCount})
        </h3>
        <button
          type="button"
          onClick={onToggleAll}
          className="text-[11px] font-medium text-ink-muted hover:text-ink cursor-pointer"
        >
          Toggle all
        </button>
      </div>
      <div className="divide-y divide-line/60 overflow-hidden rounded-xl border border-line">
        {children}
      </div>
    </section>
  );
}

function CheckBox({ checked }: { checked: boolean }) {
  return (
    <span
      className={`mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-md border ${
        checked ? 'border-primary bg-primary text-primary-ink' : 'border-line-strong bg-surface'
      }`}
    >
      {checked && <Check className="h-3 w-3" strokeWidth={3} />}
    </span>
  );
}
