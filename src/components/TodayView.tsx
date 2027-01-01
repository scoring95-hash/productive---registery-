import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Pause,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { Subject, TrackCategory } from '../types/study';
import { useStudy } from '../context/StudyContext';
import {
  compute24HourBudget,
  computeDayTotals,
  computeStreak,
  formatMinutesAsClock,
  formatReadableDate,
  formatSecondsTimer,
  getBlockLog,
  getBudgetTrackers,
  getExecutionBlocks,
  getTodayKey,
  getTrackerMinutesUsed,
  getWeekDateKeys,
  isDayStreakComplete,
  isSundayDate,
  shiftDateKey,
} from '../utils/storage';
import { BudgetBar24h } from './BudgetBar24h';
import { NumberInput } from './NumberInput';
import { HabitChecklistPanel } from './HabitChecklistPanel';
import { TodayScheduledTasks } from './TodayScheduledTasks';
import { LocalAiStrip } from './LocalAiStrip';
import { suggestTodayFocus, TodayFocusSuggestion } from '../utils/localAiAssist';

function makeButtonLabel(label: string, fallback: string): string {
  const cleaned = label
    .replace(/^Class\s+\d+\s*/i, '')
    .split(/[/&·]/)[0]
    ?.trim();
  const base = cleaned || label.trim() || fallback;
  return base.length > 14 ? `${base.slice(0, 12)}…` : base;
}

export function TodayView() {
  const {
    state,
    selectedDate,
    setSelectedDate,
    sundayPreviewOverride,
    setSundayPreviewOverride,
    activeLog,
    openQuickLog,
    setActiveTab,
    timer,
    timerElapsedSec,
    startTimer,
    pauseTimer,
    resetTimer,
    saveTimerToBlock,
    updateBlock,
    addExecutionBlock,
    updateExecutionBlock,
    deleteExecutionBlock,
    moveExecutionBlock,
    toggleMvdMode,
    toggleMvdCheck,
    toggleSundayCheck,
    addBudgetTracker,
    updateBudgetTracker,
    deleteBudgetTracker,
    moveBudgetTracker,
    adjustTrackerMinutes,
    addExtraStudyMinutes,
    togglePwLectureCheck,
    deletePwLecture,
    updateSettings,
    updateWorkspace,
    updateFeatures,
    addScheduledTask,
    showToast,
  } = useStudy();

  const [editingBlocks, setEditingBlocks] = useState(false);
  const [addingBlock, setAddingBlock] = useState(false);
  const [planView, setPlanView] = useState<'all' | 'blocks' | 'tasks'>('all');
  const [expandedBlockId, setExpandedBlockId] = useState<string | null>(null);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const optionsMenuRef = useRef<HTMLDivElement | null>(null);
  const [budgetExpanded, setBudgetExpanded] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiSuggestion, setAiSuggestion] = useState<TodayFocusSuggestion | null>(null);

  useEffect(() => {
    if (!optionsOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (optionsMenuRef.current && !optionsMenuRef.current.contains(e.target as Node)) {
        setOptionsOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOptionsOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [optionsOpen]);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [newBlockTitle, setNewBlockTitle] = useState('');
  const [newBlockSubtitle, setNewBlockSubtitle] = useState('');
  const [newBlockLabel, setNewBlockLabel] = useState('');
  const [newBlockHours, setNewBlockHours] = useState(1);
  const [newBlockIsRecovery, setNewBlockIsRecovery] = useState(false);
  const [newBlockTrack, setNewBlockTrack] = useState<TrackCategory>('main12');

  const [editingSessionDesk, setEditingSessionDesk] = useState(false);

  const [editingTrackers, setEditingTrackers] = useState(false);
  const [addingTracker, setAddingTracker] = useState(false);
  const [confirmDeleteTrackerId, setConfirmDeleteTrackerId] = useState<string | null>(null);
  const [newTrackerLabel, setNewTrackerLabel] = useState('');
  const [newTrackerWeekdayCap, setNewTrackerWeekdayCap] = useState(60);
  const [newTrackerSundayCap, setNewTrackerSundayCap] = useState(90);
  const [newTrackerStep, setNewTrackerStep] = useState(15);

  const ws = state.settings.workspace;
  const features = ws.features;
  const todayKey = getTodayKey();
  const actualIsSunday = isSundayDate(selectedDate);
  const showSundayMode =
    features.showSundayReset &&
    (sundayPreviewOverride !== null ? sundayPreviewOverride : actualIsSunday);

  const orderedBlocks = useMemo(
    () => getExecutionBlocks(state.settings),
    [state.settings]
  );

  const focusBlocks = useMemo(
    () => orderedBlocks.filter((b) => !b.isRecovery),
    [orderedBlocks]
  );
  const recoveryBlocksCount = orderedBlocks.length - focusBlocks.length;
  const streakRequiredBlocks = Math.min(2, Math.max(1, focusBlocks.length));

  const dayTotals = useMemo(
    () => computeDayTotals(activeLog, ws.blockTracks, orderedBlocks),
    [activeLog, ws.blockTracks, orderedBlocks]
  );

  const weekKeys = useMemo(() => getWeekDateKeys(selectedDate), [selectedDate]);
  const weeklyTotals = useMemo(() => {
    let studyMin = 0;
    let main12Min = 0;
    let bridgeMin = 0;
    let langPeMin = 0;
    let lectures = 0;
    let dppsDone = 0;
    for (const key of weekKeys) {
      const log = state.dailyLogs[key];
      if (!log) continue;
      const t = computeDayTotals(log, ws.blockTracks, orderedBlocks);
      studyMin += t.totalStudyMin;
      main12Min += t.main12Min;
      bridgeMin += t.bridgeMin;
      langPeMin += t.langPeMin;
      lectures += log.pwLectures.length;
      dppsDone += log.pwLectures.filter((l) => l.dppSolved).length;
    }
    return { studyMin, main12Min, bridgeMin, langPeMin, lectures, dppsDone };
  }, [weekKeys, state.dailyLogs, ws.blockTracks, orderedBlocks]);

  const mvdTaskIds = useMemo(
    () => state.settings.mvdTasks.map((t) => t.id),
    [state.settings.mvdTasks]
  );

  const streak = useMemo(
    () =>
      computeStreak(
        state.dailyLogs,
        todayKey,
        mvdTaskIds,
        state.settings.streakMinStudyMin,
        ws.blockTracks,
        orderedBlocks
      ),
    [
      state.dailyLogs,
      todayKey,
      mvdTaskIds,
      state.settings.streakMinStudyMin,
      ws.blockTracks,
      orderedBlocks,
    ]
  );

  const last14Days = useMemo(() => {
    return Array.from({ length: 14 }, (_, idx) => {
      const key = shiftDateKey(todayKey, idx - 13);
      const log = state.dailyLogs[key];
      const mins = log ? computeDayTotals(log, ws.blockTracks, orderedBlocks).totalStudyMin : 0;
      const complete = isDayStreakComplete(
        log,
        mvdTaskIds,
        state.settings.streakMinStudyMin,
        ws.blockTracks,
        orderedBlocks
      );
      return { key, mins, complete, dayNum: key.slice(8) };
    });
  }, [
    todayKey,
    state.dailyLogs,
    ws.blockTracks,
    orderedBlocks,
    mvdTaskIds,
    state.settings.streakMinStudyMin,
  ]);

  const plannedDailyMin = useMemo(
    () => focusBlocks.reduce((sum, b) => sum + b.targetHours * 60, 0),
    [focusBlocks]
  );

  const handleCreateBlock = (e: React.FormEvent) => {
    e.preventDefault();
    addExecutionBlock({
      title: newBlockTitle.trim() || undefined,
      subtitle: newBlockSubtitle.trim() || undefined,
      peosLabel: newBlockLabel.trim() || undefined,
      targetHours: newBlockHours,
      isRecovery: newBlockIsRecovery,
      track: newBlockIsRecovery ? 'langPe' : newBlockTrack,
    });
    setNewBlockTitle('');
    setNewBlockSubtitle('');
    setNewBlockLabel('');
    setNewBlockHours(newBlockIsRecovery ? 0.5 : 1);
    setAddingBlock(false);
  };

  const budgetTrackers = useMemo(
    () => getBudgetTrackers(state.settings),
    [state.settings]
  );

  const handleCreateTracker = (e: React.FormEvent) => {
    e.preventDefault();
    addBudgetTracker({
      label: newTrackerLabel.trim() || undefined,
      weekdayCapMin: newTrackerWeekdayCap,
      sundayCapMin: newTrackerSundayCap,
      stepMin: newTrackerStep,
    });
    setNewTrackerLabel('');
    setNewTrackerWeekdayCap(60);
    setNewTrackerSundayCap(90);
    setNewTrackerStep(15);
    setAddingTracker(false);
  };

  const unfinishedDpps = activeLog.pwLectures.filter((l) => !l.dppSolved).length;
  const lectureCapReached =
    features.enableSessionCapGate &&
    activeLog.pwLectures.length >= state.settings.pwLectureCap;

  const langPeTargetMin = state.settings.weeklyLangPeTargetHrs * 60;
  const langPePct =
    langPeTargetMin > 0 ? Math.min(100, (weeklyTotals.langPeMin / langPeTargetMin) * 100) : 0;

  const weeklyStudyTargetMin = plannedDailyMin * 6;
  const weeklyStudyPct =
    weeklyStudyTargetMin > 0
      ? Math.min(100, (weeklyTotals.studyMin / weeklyStudyTargetMin) * 100)
      : 0;

  const mvdDoneCount = state.settings.mvdTasks.filter(
    (t) => activeLog.mvdChecks[t.id]
  ).length;
  const openErrorsCount = state.errorLog.filter((e) => e.status === 'Revisit').length;
  const bridgeLeftCount = state.chapters.filter(
    (c) => c.classLevel === 11 && c.isBridge && c.status !== 'Done'
  ).length;

  const hasRightColumn =
    features.showSessionDesk || features.showTechBudget || features.showWeeklyTargets;
  const budgetSummary = compute24HourBudget(state.settings, showSundayMode);
  const completedBlocksCount = orderedBlocks.filter(
    (b) => getBlockLog(activeLog, b.id).completed
  ).length;
  const dateTasks = (state.scheduledTasks ?? []).filter((t) => t.date === selectedDate);
  const doneDateTasksCount = dateTasks.filter((t) => t.done || t.isRest).length;

  return (
    <div className="space-y-7 animate-soft-in">
      {/* Status Header */}
      <section className="flex flex-col gap-3.5 md:flex-row md:items-end md:justify-between">
        <div>
          <div className="mt-0.5 flex flex-wrap items-center gap-3">
            <h1 className="pr-heading text-[28px] font-semibold tracking-[-0.025em] text-ink sm:text-[34px]">
              {selectedDate === todayKey ? 'Today’s Desk' : formatReadableDate(selectedDate)}
            </h1>
            <div className="pr-pill pr-segmented inline-flex items-center p-0.5">
              <button
                type="button"
                onClick={() => setSelectedDate(shiftDateKey(selectedDate, -1))}
                aria-label="Previous day"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full text-ink-secondary hover:bg-surface hover:text-ink active:scale-95 cursor-pointer sm:h-7 sm:w-7"
              >
                <ChevronLeft className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setSelectedDate(todayKey)}
                className="px-2.5 py-1 text-xs font-medium tabular-nums text-ink hover:text-ink-secondary whitespace-nowrap cursor-pointer"
              >
                {selectedDate === todayKey ? formatReadableDate(selectedDate) : 'Today'}
              </button>
              <button
                type="button"
                onClick={() => setSelectedDate(shiftDateKey(selectedDate, 1))}
                aria-label="Next day"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full text-ink-secondary hover:bg-surface hover:text-ink active:scale-95 cursor-pointer sm:h-7 sm:w-7"
              >
                <ChevronRight className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
              </button>
            </div>
          </div>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-ink-muted">
            <span
              title={`Counts any day with ${streakRequiredBlocks === 1 ? '1 focus block' : `≥${streakRequiredBlocks} focus blocks`} done, ≥${state.settings.streakMinStudyMin}m logged, or your Light Day checklist`}
              className="tabular-nums font-medium text-ink-secondary"
            >
              {streak}-day streak
            </span>
            {ws.profileTag && <span>· {ws.profileTag}</span>}
            {state.settings.studentName && state.settings.studentName !== 'Independent Learner' && (
              <span>· {state.settings.studentName}</span>
            )}
            {(state.rechargeDates ?? []).includes(selectedDate) && (
              <span className="font-semibold text-boards">· Recharge day</span>
            )}
          </p>
        </div>

        {/* Active Modes + AI Plan + Options Menu */}
        <div className="relative flex flex-wrap items-center gap-2">

          {showSundayMode && features.showSundayReset && (
            <button
              type="button"
              onClick={() => setSundayPreviewOverride(false)}
              className="pr-pill inline-flex items-center gap-1 border border-boards/40 bg-boards-soft px-3 py-1.5 text-xs font-medium text-boards cursor-pointer"
            >
              <span>Reset Mode</span>
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          )}

          {activeLog.mvdActive && (
            <button
              type="button"
              onClick={() => toggleMvdMode(selectedDate)}
              className="pr-pill inline-flex items-center gap-1 bg-primary px-3 py-1.5 text-xs font-semibold text-primary-ink cursor-pointer"
            >
              <span>Light Day {state.settings.mvdFloorHours}h</span>
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            disabled={aiBusy}
            onClick={async () => {
              setAiBusy(true);
              try {
                const res = await suggestTodayFocus(state, selectedDate);
                setAiSuggestion(res);
              } finally {
                setAiBusy(false);
              }
            }}
            className="pr-pill inline-flex min-h-[36px] items-center gap-1.5 bg-primary px-4 py-1.5 text-xs font-semibold text-primary-ink shadow-xs hover:bg-primary-hover disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
          >
            {aiBusy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{aiBusy ? 'Thinking…' : 'AI Plan'}</span>
          </button>

          <div ref={optionsMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setOptionsOpen((v) => !v)}
              aria-expanded={optionsOpen}
              className={`pr-pill inline-flex min-h-[36px] items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                optionsOpen
                  ? 'bg-surface-muted text-ink font-semibold'
                  : 'text-ink-secondary hover:bg-surface-muted/75 hover:text-ink'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Options</span>
            </button>

            {optionsOpen && (
              <div className="absolute left-0 top-full z-20 mt-2 w-60 rounded-2xl border border-line bg-surface p-2 shadow-lg animate-soft-in md:left-auto md:right-0">
                {features.showBudgetBar && (
                  <button
                    type="button"
                    onClick={() => {
                      setBudgetExpanded((v) => !v);
                      setOptionsOpen(false);
                    }}
                    className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-medium text-ink hover:bg-surface-muted cursor-pointer"
                  >
                    <span>24-Hour Budget</span>
                    <span className="text-ink-muted">{budgetExpanded ? 'Hide' : 'Show'}</span>
                  </button>
                )}
                {features.showSundayReset && (
                  <button
                    type="button"
                    onClick={() => {
                      setSundayPreviewOverride(showSundayMode ? false : true);
                      setOptionsOpen(false);
                    }}
                    className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-medium text-ink hover:bg-surface-muted cursor-pointer"
                  >
                    <span>Weekly Reset Mode</span>
                    <span className="text-ink-muted">{showSundayMode ? 'On' : 'Off'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    toggleMvdMode(selectedDate);
                    setOptionsOpen(false);
                  }}
                  className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-medium text-ink hover:bg-surface-muted cursor-pointer"
                >
                  <span>Light Day Mode ({state.settings.mvdFloorHours}h)</span>
                  <span className="text-ink-muted">{activeLog.mvdActive ? 'On' : 'Off'}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </section>

      {aiSuggestion && (
        <LocalAiStrip
          headline={aiSuggestion.headline}
          bullets={aiSuggestion.bullets}
          engineLabel={aiSuggestion.engineLabel}
          onDismiss={() => setAiSuggestion(null)}
          onOpenAiTab={() => setActiveTab('ai')}
          primaryAction={
            aiSuggestion.suggestedTask
              ? {
                  label: `Add "${aiSuggestion.suggestedTask.title.slice(0, 26)}${aiSuggestion.suggestedTask.title.length > 26 ? '…' : ''}"`,
                  onClick: () => {
                    const t = aiSuggestion.suggestedTask!;
                    addScheduledTask({
                      date: selectedDate,
                      slot: t.slot,
                      title: t.title,
                      hours: t.hours,
                      done: false,
                    });
                    showToast('Added to Today’s Plan.', 'success');
                    setAiSuggestion(null);
                  },
                }
              : undefined
          }
        />
      )}

      {/* 4-Card Discipline Strip */}
      {features.showPeosStrip && (
        <section
          aria-label="Progress Summary"
          className="grid grid-cols-2 gap-3.5 sm:grid-cols-4 sm:gap-4"
        >
          {[
            {
              pillar: focusBlocks[0]?.peosLabel || ws.blocks.block1.peosLabel || 'Prepare',
              metric: `${bridgeLeftCount} left`,
              detail: `${ws.bridgeTagLabel} ${ws.itemPlural} in ${ws.groupALabel}`,
              action: () => setActiveTab('syllabus'),
            },
            {
              pillar: focusBlocks[1]?.peosLabel || ws.blocks.block2.peosLabel || 'Evaluate',
              metric: `${activeLog.pwLectures.filter((l) => l.dppSolved).length}/${activeLog.pwLectures.length} paired`,
              detail: `${ws.sessionPlural} & ${ws.milestoneLabel}s`,
              action: () => setActiveTab('tests'),
            },
            {
              pillar: focusBlocks[2]?.peosLabel || ws.blocks.block3.peosLabel || 'Overcome',
              metric: `${openErrorsCount} open`,
              detail: `Revisit in ${ws.errorLogTitle}`,
              action: () => setActiveTab('tests'),
            },
            {
              pillar: ws.succeedLabel || 'Succeed',
              metric: `${formatMinutesAsClock(dayTotals.totalStudyMin)} today`,
              detail: activeLog.mvdActive
                ? 'Light Day mode active'
                : `Min: ${state.settings.streakMinStudyMin}m / day`,
              action: () => setActiveTab('customize'),
            },
          ].map((item) => (
            <button
              key={item.pillar}
              type="button"
              onClick={item.action}
              className="group pr-panel hud-peos-card relative overflow-hidden px-4 py-4 text-left transition-all duration-200 hover:-translate-y-0.5 hover:border-line-strong cursor-pointer sm:px-5 sm:py-5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="pr-kpi-label block text-[11px] font-medium uppercase tracking-[0.07em] text-ink-muted">
                  {item.pillar}
                </span>
                <ArrowUpRight
                  className="h-3.5 w-3.5 shrink-0 text-ink-muted/70 opacity-0 -translate-x-0.5 translate-y-0.5 transition-all duration-200 group-hover:opacity-100 group-hover:translate-x-0 group-hover:translate-y-0"
                  aria-hidden="true"
                />
              </div>
              <span className="pr-kpi-value mt-2 block font-sans text-[22px] font-semibold leading-tight tracking-[-0.025em] tabular-nums text-ink sm:text-[26px]">
                {item.metric}
              </span>
              <p className="pr-kpi-detail mt-1.5 truncate text-[11px] font-normal text-ink-secondary sm:text-xs">
                {item.detail}
              </p>
            </button>
          ))}
        </section>
      )}

      {/* Collapsible 24-Hour Daily Budget (quiet one-line summary until expanded) */}
      {features.showBudgetBar && budgetExpanded && (
        <section className="pr-panel px-5 py-4 animate-soft-in">
          <BudgetBar24h
            settings={state.settings}
            isSunday={showSundayMode}
            onUpdateSettings={updateSettings}
            compact
          />
        </section>
      )}
      {features.showBudgetBar && !budgetExpanded && (
        <button
          type="button"
          onClick={() => setBudgetExpanded(true)}
          className="flex w-full items-center justify-between rounded-2xl border border-line bg-surface/75 px-4 py-2.5 text-xs text-ink-secondary transition-colors hover:border-line-strong hover:bg-surface cursor-pointer"
        >
          <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
            <span className="font-semibold text-ink">24h Budget</span>
            <span>
              {Math.round(budgetSummary.availableStudyHrs * 10) / 10}h focus free
            </span>
            <span className="text-ink-muted">·</span>
            <span>
              {Math.round(budgetSummary.plannedBlocksHrs * 10) / 10}h planned
            </span>
            {budgetSummary.lowStudyWarning && (
              <span className="font-semibold text-alert">· Over budget</span>
            )}
          </span>
          <span className="inline-flex items-center gap-1 text-ink-muted">
            <span>Adjust</span>
            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
        </button>
      )}

      {/* MVD Mode Active Floor Card */}
      {activeLog.mvdActive && (
        <section className="pr-panel border-primary/50 bg-primary-soft/45 p-4 space-y-2.5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="pr-heading text-sm font-bold text-primary">
                Light Day Mode — {state.settings.mvdFloorHours}h Minimum
              </h2>
              <p className="text-xs text-ink-secondary">
                Low-energy or busy day? Finish these essentials to keep your streak alive.
              </p>
            </div>
            <span className="font-mono text-xs font-bold tabular-nums text-primary">
              {mvdDoneCount} / {state.settings.mvdTasks.length} completed
            </span>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {state.settings.mvdTasks.map((task) => {
              const checked = Boolean(activeLog.mvdChecks[task.id]);
              return (
                <label
                  key={task.id}
                  className="flex min-h-[44px] items-center justify-between gap-2.5 rounded-xl bg-surface/85 px-3.5 py-2.5 text-xs shadow-sm transition-colors cursor-pointer hover:bg-surface"
                >
                  <span className="flex items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleMvdCheck(selectedDate, task.id)}
                      className="h-4 w-4 shrink-0 accent-primary"
                    />
                    <span className={checked ? 'line-through text-ink-muted' : 'text-ink'}>
                      {task.label}
                    </span>
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-primary whitespace-nowrap">
                    {task.minutes}m
                  </span>
                </label>
              );
            })}
          </div>
        </section>
      )}

      {/* Main Split Deck */}
      <div
        className={`grid grid-cols-1 gap-5 ${
          hasRightColumn ? 'lg:grid-cols-[1.2fr_0.8fr]' : 'lg:grid-cols-1'
        }`}
      >
        {/* Left Panel: Weekly Reset + Daily Execution Blocks + 14-Day Heatmap */}
        <section className="pr-panel p-5 space-y-4 sm:p-6">
          {showSundayMode && (
            <div className="rounded-2xl bg-boards-soft/75 p-4 space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="flex flex-wrap items-baseline gap-2">
                  <h2 className="pr-heading-sm text-xs font-bold text-boards">
                    {ws.sundayTitle}
                  </h2>
                  <span className="text-[11px] text-ink-secondary">
                    {ws.sundaySubtitle}
                  </span>
                </div>
                <span className="font-mono text-[11px] font-bold tabular-nums text-boards">
                  {Object.values(activeLog.sundayChecks).filter(Boolean).length} / 4 complete
                </span>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {[
                  {
                    key: 'milestoneTest' as const,
                    title: ws.sundayTasks.milestoneTest.title,
                    meta: ws.sundayTasks.milestoneTest.meta,
                  },
                  {
                    key: 'errorLogReview' as const,
                    title: `${ws.sundayTasks.errorLogReview.title} (${openErrorsCount} open)`,
                    meta: ws.sundayTasks.errorLogReview.meta,
                  },
                  {
                    key: 'englishPe' as const,
                    title: `${ws.sundayTasks.englishPe.title} (${state.settings.weeklyLangPeTargetHrs}h/wk)`,
                    meta: `${formatMinutesAsClock(weeklyTotals.langPeMin)} logged this week`,
                  },
                  {
                    key: 'weeklyBuffer' as const,
                    title: ws.sundayTasks.weeklyBuffer.title,
                    meta: ws.sundayTasks.weeklyBuffer.meta,
                  },
                ].map((item) => {
                  const done = activeLog.sundayChecks[item.key];
                  return (
                    <label
                      key={item.key}
                      className="flex items-start gap-2.5 rounded-xl bg-surface/85 px-3 py-2.5 text-xs shadow-sm transition-colors cursor-pointer hover:bg-surface"
                    >
                      <input
                        type="checkbox"
                        checked={done}
                        onChange={() => toggleSundayCheck(selectedDate, item.key)}
                        className="mt-0.5 h-3.5 w-3.5 accent-primary"
                      />
                      <div>
                        <p
                          className={`font-medium leading-tight ${
                            done ? 'line-through text-ink-muted' : 'text-ink'
                          }`}
                        >
                          {item.title}
                        </p>
                        <p className="mt-0.5 text-[11px] text-ink-secondary">{item.meta}</p>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          <div className="space-y-3 pb-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-baseline gap-2.5">
                <h2 className="pr-heading-sm text-base font-semibold tracking-[-0.015em] text-ink">
                  Today’s Plan
                </h2>
                <span className="text-xs text-ink-muted tabular-nums">
                  {completedBlocksCount}/{orderedBlocks.length} blocks
                  {dateTasks.length > 0 ? ` · ${doneDateTasksCount}/${dateTasks.length} tasks` : ''}
                  {' · '}
                  {formatMinutesAsClock(dayTotals.totalStudyMin)}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                {planView !== 'tasks' && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingBlocks((v) => !v);
                        setConfirmDeleteId(null);
                      }}
                      aria-expanded={editingBlocks}
                      aria-label={editingBlocks ? 'Finish editing blocks' : 'Edit blocks'}
                      title={editingBlocks ? 'Done editing' : 'Edit, reorder, or remove blocks'}
                      className={`inline-flex h-9 w-9 items-center justify-center rounded-full transition-colors cursor-pointer sm:h-8 sm:w-8 ${
                        editingBlocks
                          ? 'bg-primary text-primary-ink'
                          : 'text-ink-muted hover:bg-surface-muted hover:text-ink'
                      }`}
                    >
                      {editingBlocks ? (
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setAddingBlock((v) => !v);
                        setConfirmDeleteId(null);
                      }}
                      aria-expanded={addingBlock}
                      className="pr-pill inline-flex min-h-[34px] items-center gap-1 bg-surface-muted px-3 py-1 text-xs font-semibold text-ink transition-colors hover:bg-primary hover:text-primary-ink cursor-pointer whitespace-nowrap"
                    >
                      {addingBlock ? (
                        <>
                          <X className="h-3.5 w-3.5" aria-hidden="true" /> Cancel
                        </>
                      ) : (
                        <>
                          <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add block
                        </>
                      )}
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Quiet All / Blocks / Tasks switcher */}
            <div
              className="pr-segmented inline-flex items-center gap-0.5 rounded-full p-0.5"
              role="group"
              aria-label="Daily plan view"
            >
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'blocks', label: `Blocks (${orderedBlocks.length})` },
                  { id: 'tasks', label: `Tasks (${dateTasks.length})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={planView === tab.id}
                  onClick={() => {
                    setPlanView(tab.id);
                    if (tab.id === 'tasks') {
                      setEditingBlocks(false);
                      setAddingBlock(false);
                    }
                  }}
                  className={`pr-pill min-h-[30px] px-3 py-1 text-xs transition-all cursor-pointer whitespace-nowrap ${
                    planView === tab.id
                      ? 'bg-surface text-ink font-semibold shadow-xs'
                      : 'font-medium text-ink-muted hover:text-ink'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {addingBlock && (
            <form
              onSubmit={handleCreateBlock}
              className="rounded-2xl bg-surface-muted/50 p-4 space-y-3 animate-soft-in"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-ink">
                  Add a new block to your daily plan
                </p>
                <div className="inline-flex items-center gap-0.5 rounded-full bg-surface/80 p-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setNewBlockIsRecovery(false);
                      if (newBlockHours < 0.5) setNewBlockHours(1);
                    }}
                    className={`pr-pill px-3 py-1 text-xs transition-all cursor-pointer ${
                      !newBlockIsRecovery
                        ? 'bg-ink text-surface font-semibold shadow-xs'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    Focus
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setNewBlockIsRecovery(true);
                      if (newBlockHours > 1) setNewBlockHours(0.5);
                    }}
                    className={`pr-pill px-3 py-1 text-xs transition-all cursor-pointer ${
                      newBlockIsRecovery
                        ? 'bg-recovery text-recovery-ink font-semibold shadow-xs'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    Break / Rest
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <input
                  type="text"
                  value={newBlockTitle}
                  onChange={(e) => setNewBlockTitle(e.target.value)}
                  placeholder={
                    newBlockIsRecovery
                      ? 'Name (e.g. Afternoon Walk)'
                      : 'Name (e.g. Reading Practice)'
                  }
                  className="pr-control px-2.5 py-1.5 text-xs sm:col-span-2 placeholder:text-ink-muted"
                />
                <input
                  type="text"
                  value={newBlockLabel}
                  onChange={(e) => setNewBlockLabel(e.target.value)}
                  placeholder={newBlockIsRecovery ? 'Tag (e.g. Recharge)' : 'Tag (e.g. Focus)'}
                  className="pr-control px-2.5 py-1.5 text-xs placeholder:text-ink-muted"
                />
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto_auto] sm:items-center">
                <input
                  type="text"
                  value={newBlockSubtitle}
                  onChange={(e) => setNewBlockSubtitle(e.target.value)}
                  placeholder="Short description (optional)"
                  className="pr-control px-2.5 py-1.5 text-xs placeholder:text-ink-muted"
                />

                {!newBlockIsRecovery && (
                  <select
                    value={newBlockTrack}
                    onChange={(e) => setNewBlockTrack(e.target.value as TrackCategory)}
                    aria-label="Which goal this block counts toward"
                    className="pr-control px-2 py-1.5 text-xs"
                  >
                    <option value="main12" className="bg-surface text-ink">
                      {ws.primaryTrackLabel}
                    </option>
                    <option value="bridgeOrBacklog" className="bg-surface text-ink">
                      {ws.secondaryTrackLabel}
                    </option>
                    <option value="langPe" className="bg-surface text-ink">
                      {ws.bonusTrackLabel}
                    </option>
                  </select>
                )}

                <div className="flex items-center gap-1.5">
                  <NumberInput
                    min={0.25}
                    max={12}
                    step={0.25}
                    value={newBlockHours}
                    onCommit={(val) => setNewBlockHours(val)}
                    aria-label="Target hours"
                    className="pr-control w-16 px-2 py-1.5 text-right font-mono text-xs tabular-nums"
                  />
                  <span className="text-xs text-ink-secondary">hrs</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-ink-muted">Quick length:</span>
                  {[
                    { label: '15m', hrs: 0.25 },
                    { label: '30m', hrs: 0.5 },
                    { label: '1h', hrs: 1 },
                    { label: '1.5h', hrs: 1.5 },
                    { label: '2h', hrs: 2 },
                    { label: '3h', hrs: 3 },
                  ].map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => setNewBlockHours(preset.hrs)}
                      className={`pr-btn-radius border px-2 py-0.5 font-mono text-[11px] cursor-pointer transition-colors ${
                        Math.abs(newBlockHours - preset.hrs) < 0.01
                          ? 'border-primary bg-primary text-primary-ink font-bold'
                          : 'border-line bg-surface text-ink-secondary hover:border-line-strong hover:text-ink'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>

                <button
                  type="submit"
                  className="pr-btn-radius inline-flex items-center gap-1 bg-primary px-3 py-1.5 text-xs font-semibold text-primary-ink hover:opacity-90 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Save Block
                </button>
              </div>
            </form>
          )}

          {editingBlocks && (
            <p className="text-xs text-ink-secondary">
              You can have as many daily blocks as you need. Rename any block, change its time, switch between Focus and Break, reorder with arrows, or remove extras.
            </p>
          )}

          <div className={planView === 'tasks' ? 'hidden' : 'divide-y divide-line/80'}>
            {orderedBlocks.map((meta, idx) => {
              const block = getBlockLog(activeLog, meta.id);
              const isTimerForThis =
                timer && timer.slot === meta.id && timer.dateKey === selectedDate;
              const targetMin = meta.targetHours * 60;
              const pct = targetMin > 0 ? Math.min(100, (block.minutesLogged / targetMin) * 100) : 0;
              const isOnlyBlock = orderedBlocks.length <= 1;
              const isConfirmingDelete = confirmDeleteId === meta.id;
              const isExpanded = expandedBlockId === meta.id || editingBlocks;

              return (
                <article
                  key={meta.id}
                  className={`py-3 first:pt-1 last:pb-1 space-y-2.5 transition-opacity ${
                    block.completed && !isExpanded ? 'opacity-65' : ''
                  }`}
                >
                  {editingBlocks && (
                    <div className="space-y-2 border-b border-line/70 pb-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveExecutionBlock(meta.id, 'up')}
                            aria-label={`Move ${meta.title} up`}
                            className="pr-btn-radius border border-line bg-surface p-1 text-ink-secondary hover:text-ink disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                          >
                            <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === orderedBlocks.length - 1}
                            onClick={() => moveExecutionBlock(meta.id, 'down')}
                            aria-label={`Move ${meta.title} down`}
                            className="pr-btn-radius border border-line bg-surface p-1 text-ink-secondary hover:text-ink disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                          >
                            <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <span className="ml-1 text-[11px] font-medium text-ink-secondary">
                            #{idx + 1}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              updateExecutionBlock(meta.id, {
                                isRecovery: !meta.isRecovery,
                              })
                            }
                            className={`pr-btn-radius border px-2 py-0.5 text-[11px] font-medium cursor-pointer ${
                              meta.isRecovery
                                ? 'border-recovery bg-recovery text-recovery-ink'
                                : 'border-primary/40 bg-primary-soft text-primary'
                            }`}
                          >
                            {meta.isRecovery ? 'Break / Rest' : 'Focus'}
                          </button>

                          {!meta.isRecovery && (
                            <select
                              value={meta.track}
                              onChange={(e) =>
                                updateExecutionBlock(meta.id, {
                                  track: e.target.value as TrackCategory,
                                })
                              }
                              aria-label={`${meta.title} track bucket`}
                              className="pr-control px-2 py-0.5 text-[11px]"
                            >
                              <option value="main12" className="bg-surface text-ink">
                                {ws.primaryTrackLabel}
                              </option>
                              <option value="bridgeOrBacklog" className="bg-surface text-ink">
                                {ws.secondaryTrackLabel}
                              </option>
                              <option value="langPe" className="bg-surface text-ink">
                                {ws.bonusTrackLabel}
                              </option>
                            </select>
                          )}

                          {isConfirmingDelete ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  deleteExecutionBlock(meta.id);
                                  setConfirmDeleteId(null);
                                }}
                                className="pr-btn-radius bg-alert px-2 py-0.5 text-[11px] font-semibold text-white cursor-pointer"
                              >
                                Remove
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="pr-btn-radius border border-line bg-surface px-2 py-0.5 text-[11px] text-ink-secondary cursor-pointer"
                              >
                                Keep
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={isOnlyBlock}
                              onClick={() => setConfirmDeleteId(meta.id)}
                              aria-label={`Remove ${meta.title}`}
                              title={
                                isOnlyBlock
                                  ? 'Keep at least 1 block in your day'
                                  : `Remove ${meta.title}`
                              }
                              className="pr-btn-radius inline-flex items-center gap-1 border border-line bg-surface px-2 py-0.5 text-[11px] text-ink-secondary hover:border-alert/50 hover:text-alert disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                            >
                              <Trash2 className="h-3 w-3" aria-hidden="true" />
                              Remove
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_110px_96px]">
                        <input
                          type="text"
                          value={meta.title}
                          onChange={(e) =>
                            updateExecutionBlock(meta.id, { title: e.target.value })
                          }
                          aria-label="Block name"
                          placeholder="Block name"
                          className="pr-control px-2.5 py-1 text-xs font-medium"
                        />
                        <input
                          type="text"
                          value={meta.peosLabel}
                          onChange={(e) =>
                            updateExecutionBlock(meta.id, { peosLabel: e.target.value })
                          }
                          aria-label="Block tag"
                          placeholder="Tag"
                          className="pr-control px-2.5 py-1 text-xs"
                        />
                        <div className="flex items-center gap-1">
                          <NumberInput
                            min={0.25}
                            max={12}
                            step={0.25}
                            value={meta.targetHours}
                            onCommit={(val) =>
                              updateExecutionBlock(meta.id, { targetHours: val })
                            }
                            aria-label={`${meta.title} target hours`}
                            className="pr-control w-full px-2 py-1 text-right font-mono text-xs tabular-nums"
                          />
                          <span className="text-[11px] text-ink-secondary">hrs</span>
                        </div>
                      </div>

                      <input
                        type="text"
                        value={meta.subtitle}
                        onChange={(e) =>
                          updateExecutionBlock(meta.id, { subtitle: e.target.value })
                        }
                        aria-label="Block description"
                        placeholder="Short description (e.g. Math homework, coding, walk...)"
                        className="pr-control w-full px-2.5 py-1 text-xs placeholder:text-ink-muted"
                      />
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() =>
                          updateBlock(selectedDate, meta.id, {
                            completed: !block.completed,
                            minutesLogged:
                              !block.completed && block.minutesLogged === 0
                                ? Math.round(targetMin)
                                : block.minutesLogged,
                          })
                        }
                        aria-label={`Mark ${meta.title} ${block.completed ? 'incomplete' : 'complete'}`}
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors cursor-pointer ${
                          meta.isRecovery
                            ? block.completed
                              ? 'border-recovery bg-recovery text-recovery-ink'
                              : 'border-recovery/70 bg-surface hover:bg-recovery-soft'
                            : block.completed
                              ? 'border-primary bg-primary text-primary-ink'
                              : 'border-line-strong bg-surface hover:border-primary'
                        }`}
                      >
                        {block.completed && <Check className="h-3 w-3" strokeWidth={3} />}
                      </button>

                      <div className="min-w-0">
                        <h3
                          className={`text-[13.5px] font-semibold leading-tight flex items-center gap-1.5 ${
                            block.completed ? 'line-through text-ink-muted' : 'text-ink'
                          }`}
                        >
                          {meta.isRecovery && (
                            <span
                              className="inline-block h-2 w-2 rounded-full bg-recovery shrink-0"
                              aria-hidden="true"
                            />
                          )}
                          <span className="truncate">{meta.title}</span>
                        </h3>
                        <p className="mt-0.5 text-xs text-ink-muted truncate">
                          {meta.peosLabel} ·{' '}
                          <span className="font-mono tabular-nums">
                            {formatMinutesAsClock(targetMin)}
                          </span>
                          {meta.subtitle ? ` · ${meta.subtitle}` : ''}
                        </p>
                      </div>
                    </div>

                    {/* Focus Timer Controls */}
                    <div className="flex items-center gap-1.5 shrink-0">
                      {isTimerForThis && (
                        <span className="pr-pill bg-surface px-2.5 py-1 font-mono text-xs font-semibold tabular-nums text-ink border border-line">
                          {formatSecondsTimer(timerElapsedSec)}
                        </span>
                      )}
                      {isTimerForThis && timer.running ? (
                        <button
                          type="button"
                          onClick={pauseTimer}
                          className="pr-pill inline-flex items-center gap-1.5 border border-line-strong bg-surface px-3 py-1 text-xs font-semibold text-ink hover:bg-primary hover:text-primary-ink hover:border-primary transition-colors cursor-pointer"
                        >
                          <Pause className="h-3 w-3" /> Pause
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => startTimer(meta.id)}
                          className={`pr-pill inline-flex items-center gap-1.5 border px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                            meta.isRecovery
                              ? 'border-recovery/40 bg-surface text-recovery hover:bg-recovery hover:text-recovery-ink hover:border-recovery'
                              : 'border-line bg-surface text-ink hover:bg-primary hover:text-primary-ink hover:border-primary'
                          }`}
                        >
                          <Play className="h-2.5 w-2.5" />
                          {isTimerForThis ? 'Resume' : 'Start'}
                        </button>
                      )}
                      {isTimerForThis && (
                        <>
                          <button
                            type="button"
                            onClick={saveTimerToBlock}
                            className="pr-pill bg-primary px-3 py-1 text-xs font-semibold text-primary-ink hover:opacity-90 cursor-pointer"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={resetTimer}
                            aria-label="Reset timer"
                            className="rounded-full p-1.5 text-ink-muted hover:bg-surface hover:text-ink cursor-pointer"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedBlockId((prev) => (prev === meta.id ? null : meta.id))
                        }
                        aria-expanded={isExpanded}
                        aria-label={isExpanded ? `Collapse ${meta.title}` : `Expand ${meta.title}`}
                        className="rounded-full p-1.5 text-ink-muted hover:bg-surface-muted hover:text-ink transition-transform cursor-pointer"
                      >
                        <ChevronDown
                          className={`h-4 w-4 transition-transform duration-150 ${
                            isExpanded ? 'rotate-180' : ''
                          }`}
                          aria-hidden="true"
                        />
                      </button>
                    </div>
                  </div>

                  {/* Subtle progress line only when progress exists */}
                  {pct > 0 && (
                    <div className="pr-progress-track h-[3px] w-full bg-surface-muted">
                      <div
                        style={{ width: `${pct}%` }}
                        className={`h-full rounded-full transition-[width] duration-200 ${
                          meta.isRecovery ? 'bg-recovery' : 'bg-primary'
                        }`}
                      />
                    </div>
                  )}

                  {/* Collapsible Inputs Drawer (keeps default list super clean!) */}
                  {isExpanded && !editingBlocks && (
                    <div className="rounded-2xl bg-surface-muted/65 p-3 flex flex-col gap-2 sm:flex-row sm:items-center animate-soft-in">
                      {!meta.isRecovery && (
                        <select
                          value={block.subject}
                          onChange={(e) =>
                            updateBlock(selectedDate, meta.id, {
                              subject: e.target.value as Subject | '',
                            })
                          }
                          aria-label={`${meta.title} category`}
                          className="pr-control bg-surface px-2.5 py-1.5 text-xs sm:w-36"
                        >
                          <option value="" className="bg-surface text-ink">
                            Category...
                          </option>
                          {ws.subjects.map((s) => (
                            <option key={s} value={s} className="bg-surface text-ink">
                              {s}
                            </option>
                          ))}
                          {block.subject && !ws.subjects.includes(block.subject) && (
                            <option value={block.subject} className="bg-surface text-ink">
                              {block.subject}
                            </option>
                          )}
                        </select>
                      )}

                      <input
                        type="text"
                        value={block.note}
                        onChange={(e) =>
                          updateBlock(selectedDate, meta.id, { note: e.target.value })
                        }
                        placeholder={
                          meta.isRecovery
                            ? 'Add a quick note (walk, workout, rest...)'
                            : 'Add a quick note or focus task...'
                        }
                        className="pr-control bg-surface flex-1 px-2.5 py-1.5 text-xs placeholder:text-ink-muted"
                      />

                      <div className="flex items-center gap-1.5 shrink-0">
                        <NumberInput
                          min={0}
                          max={600}
                          step={5}
                          fallback={0}
                          value={block.minutesLogged}
                          onCommit={(val) =>
                            updateBlock(selectedDate, meta.id, { minutesLogged: val })
                          }
                          aria-label={`${meta.title} minutes logged`}
                          className="pr-control bg-surface w-16 px-2 py-1.5 text-right font-mono text-xs tabular-nums"
                        />
                        <span className="text-xs text-ink-muted">min</span>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>

          {planView !== 'blocks' && <TodayScheduledTasks embedded />}

          {/* 14-Day Consistency Strip (capsule calendar strip inspired by Skillset) */}
          <div className="border-t border-line pt-4 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-ink">14-Day Consistency</span>
              <span className="text-ink-muted tabular-nums">
                {last14Days.filter((d) => d.complete).length}/14 days hit
              </span>
            </div>
            <div className="grid grid-cols-7 gap-1.5 sm:grid-cols-[repeat(14,minmax(0,1fr))]">
              {last14Days.map((d) => {
                const isSelected = d.key === selectedDate;
                const intensity =
                  isSelected
                    ? 'bg-primary text-primary-ink shadow-sm'
                    : d.complete
                      ? 'bg-surface-muted text-ink font-semibold'
                      : d.mins > 0
                        ? 'bg-surface-muted/55 text-ink-secondary'
                        : 'bg-transparent text-ink-muted hover:bg-surface-muted/50';
                return (
                  <button
                    key={d.key}
                    type="button"
                    onClick={() => setSelectedDate(d.key)}
                    title={`${formatReadableDate(d.key)} · ${formatMinutesAsClock(d.mins)}${d.complete ? ' (streak hit)' : ''}`}
                    className={`flex h-10 flex-col items-center justify-center rounded-xl font-mono text-[11px] tabular-nums transition-colors cursor-pointer ${intensity}`}
                  >
                    <span>{d.dayNum}</span>
                    {d.complete && !isSelected && (
                      <span
                        className="mt-0.5 h-1 w-1 rounded-full bg-recovery"
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Right Stack: Session Desk + Tech Budget + Weekly Targets */}
        {hasRightColumn && (
          <div className="flex flex-col gap-5">
            {/* Session & Practice Desk */}
            {features.showSessionDesk && (
              <section className="pr-panel p-5 space-y-3.5 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-0.5">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <h2 className="pr-heading-sm text-[15px] font-semibold tracking-[-0.015em] text-ink">
                      {ws.sessionSingular} & Practice
                    </h2>
                    <span
                      className={`font-mono text-xs tabular-nums whitespace-nowrap ${
                        lectureCapReached && unfinishedDpps > 0 ? 'text-boards' : 'text-ink-muted'
                      }`}
                    >
                      {activeLog.pwLectures.length}
                      {features.enableSessionCapGate ? ` / ${state.settings.pwLectureCap}` : ''}
                    </span>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setEditingSessionDesk((v) => !v)}
                      aria-expanded={editingSessionDesk}
                      aria-label={editingSessionDesk ? 'Done editing sessions' : 'Configure session limits'}
                      title={editingSessionDesk ? 'Done' : 'Configure limits & labels'}
                      className={`rounded-full p-2 transition-colors cursor-pointer ${
                        editingSessionDesk
                          ? 'bg-primary text-primary-ink'
                          : 'text-ink-muted hover:bg-surface-muted hover:text-ink'
                      }`}
                    >
                      {editingSessionDesk ? (
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => openQuickLog('lecture')}
                      className="pr-pill inline-flex items-center gap-1 bg-surface-muted px-3 py-1.5 text-xs font-semibold text-ink hover:bg-primary hover:text-primary-ink transition-colors cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Log
                    </button>
                  </div>
                </div>

                {editingSessionDesk && (
                  <div className="pr-card border-primary/35 bg-primary-soft/20 p-3 space-y-2.5 animate-soft-in">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-ink">
                        Daily {ws.sessionSingular.toLowerCase()} limit
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          updateFeatures({
                            enableSessionCapGate: !features.enableSessionCapGate,
                          })
                        }
                        className={`pr-btn-radius border px-2.5 py-0.5 text-[11px] font-medium cursor-pointer ${
                          features.enableSessionCapGate
                            ? 'border-primary bg-primary text-primary-ink'
                            : 'border-line bg-surface text-ink-secondary hover:text-ink'
                        }`}
                      >
                        {features.enableSessionCapGate ? 'Limit On' : 'No Limit'}
                      </button>
                    </div>

                    {features.enableSessionCapGate && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {[1, 2, 3, 4, 5, 6].map((n) => (
                          <button
                            key={n}
                            type="button"
                            onClick={() => updateSettings({ pwLectureCap: n })}
                            className={`pr-btn-radius border px-2.5 py-0.5 font-mono text-xs cursor-pointer ${
                              state.settings.pwLectureCap === n
                                ? 'border-primary bg-primary text-primary-ink font-bold'
                                : 'border-line bg-surface text-ink-secondary hover:border-line-strong hover:text-ink'
                            }`}
                          >
                            {n}
                          </button>
                        ))}
                        <div className="flex items-center gap-1 ml-1">
                          <NumberInput
                            min={1}
                            max={20}
                            step={1}
                            value={state.settings.pwLectureCap}
                            onCommit={(val) => updateSettings({ pwLectureCap: val })}
                            aria-label="Daily session limit"
                            className="pr-control w-14 px-2 py-0.5 text-right font-mono text-xs tabular-nums"
                          />
                          <span className="text-[11px] text-ink-secondary">/ day</span>
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <label className="space-y-1 text-[11px] text-ink-secondary">
                        <span>Name (singular)</span>
                        <input
                          type="text"
                          value={ws.sessionSingular}
                          onChange={(e) =>
                            updateWorkspace({ sessionSingular: e.target.value })
                          }
                          placeholder="Session"
                          className="pr-control w-full px-2 py-1 text-xs"
                        />
                      </label>
                      <label className="space-y-1 text-[11px] text-ink-secondary">
                        <span>Name (plural)</span>
                        <input
                          type="text"
                          value={ws.sessionPlural}
                          onChange={(e) =>
                            updateWorkspace({ sessionPlural: e.target.value })
                          }
                          placeholder="Sessions"
                          className="pr-control w-full px-2 py-1 text-xs"
                        />
                      </label>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <label className="space-y-1 text-[11px] text-ink-secondary">
                        <span>Check 1 label</span>
                        <input
                          type="text"
                          value={ws.pairCheck1Label}
                          onChange={(e) =>
                            updateWorkspace({ pairCheck1Label: e.target.value })
                          }
                          placeholder="Notes done"
                          className="pr-control w-full px-2 py-1 text-xs"
                        />
                      </label>
                      <label className="space-y-1 text-[11px] text-ink-secondary">
                        <span>Check 2 label</span>
                        <input
                          type="text"
                          value={ws.pairCheck2Label}
                          onChange={(e) =>
                            updateWorkspace({ pairCheck2Label: e.target.value })
                          }
                          placeholder="Practice done"
                          className="pr-control w-full px-2 py-1 text-xs"
                        />
                      </label>
                    </div>
                  </div>
                )}

                <p className="text-[11px] text-ink-secondary">
                  Pairs each logged {ws.sessionSingular.toLowerCase()} with quick follow-through checks.
                </p>

                {lectureCapReached && unfinishedDpps > 0 && (
                  <div className="pr-card flex items-start gap-2 border-boards/45 bg-boards-soft px-3 py-2 text-xs text-ink">
                    <AlertTriangle
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-boards"
                      aria-hidden="true"
                    />
                    <span>
                      Daily limit reached with <strong>{unfinishedDpps}</strong> unchecked{' '}
                      {ws.pairCheck2Label}. Finish them before adding another {ws.sessionSingular.toLowerCase()}.
                    </span>
                  </div>
                )}

                {activeLog.pwLectures.length === 0 ? (
                  <p className="rounded-2xl bg-surface-muted/55 px-4 py-4 text-center text-xs text-ink-muted">
                    No {ws.sessionPlural.toLowerCase()} logged today.
                  </p>
                ) : (
                  <div className="divide-y divide-line">
                    {activeLog.pwLectures.map((lec) => (
                      <div key={lec.id} className="py-2.5 first:pt-0 last:pb-0 space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-xs font-semibold text-ink">{lec.chapter}</p>
                            <p className="text-[11px] text-ink-muted">
                              {lec.subject} · {lec.topic} ·{' '}
                              <span className="font-mono tabular-nums">{lec.durationMin}m</span>
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => deletePwLecture(selectedDate, lec.id)}
                            aria-label={`Remove ${lec.chapter}`}
                            className="rounded-full p-1 text-ink-muted hover:text-alert cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-4 text-[11px]">
                          <label className="inline-flex items-center gap-1.5 text-ink-secondary cursor-pointer hover:text-ink">
                            <input
                              type="checkbox"
                              checked={lec.notesRevised}
                              onChange={() =>
                                togglePwLectureCheck(selectedDate, lec.id, 'notesRevised')
                              }
                              className="h-3.5 w-3.5 accent-primary"
                            />
                            <span>{ws.pairCheck1Label}</span>
                          </label>
                          <label className="inline-flex items-center gap-1.5 text-ink-secondary cursor-pointer hover:text-ink">
                            <input
                              type="checkbox"
                              checked={lec.dppSolved}
                              onChange={() =>
                                togglePwLectureCheck(selectedDate, lec.id, 'dppSolved')
                              }
                              className="h-3.5 w-3.5 accent-primary"
                            />
                            <span className={lec.dppSolved ? 'font-semibold text-ink' : ''}>
                              {ws.pairCheck2Label}
                            </span>
                          </label>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}

            {/* Customizable Daily Limit Trackers */}
            {features.showTechBudget && (
              <section className="pr-panel p-5 space-y-3.5 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-0.5">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <h2 className="pr-heading-sm text-[15px] font-semibold tracking-[-0.015em] text-ink">
                      {budgetTrackers.length === 1 ? budgetTrackers[0].label : 'Daily Limits'}
                    </h2>
                    {budgetTrackers.length > 1 && (
                      <span className="text-xs text-ink-muted">
                        {budgetTrackers.length}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingTrackers((v) => !v);
                        setConfirmDeleteTrackerId(null);
                      }}
                      aria-expanded={editingTrackers}
                      aria-label={editingTrackers ? 'Done editing trackers' : 'Edit trackers'}
                      title={editingTrackers ? 'Done' : 'Edit or remove trackers'}
                      className={`rounded-full p-2 transition-colors cursor-pointer ${
                        editingTrackers
                          ? 'bg-primary text-primary-ink'
                          : 'text-ink-muted hover:bg-surface-muted hover:text-ink'
                      }`}
                    >
                      {editingTrackers ? (
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAddingTracker((v) => !v);
                        setConfirmDeleteTrackerId(null);
                      }}
                      aria-expanded={addingTracker}
                      className="pr-pill inline-flex items-center gap-1 bg-surface-muted px-3 py-1.5 text-xs font-semibold text-ink hover:bg-primary hover:text-primary-ink transition-colors cursor-pointer"
                    >
                      {addingTracker ? (
                        <>
                          <X className="h-3.5 w-3.5" aria-hidden="true" /> Cancel
                        </>
                      ) : (
                        <>
                          <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {addingTracker && (
                  <form
                    onSubmit={handleCreateTracker}
                    className="pr-card border-primary/35 bg-primary-soft/20 p-3 space-y-2.5 animate-soft-in"
                  >
                    <p className="text-xs font-bold text-ink">
                      Add a daily limit or time tracker
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { label: 'Gaming', wd: 45, sun: 90, step: 15 },
                        { label: 'Social Media', wd: 30, sun: 45, step: 10 },
                        { label: 'Reading', wd: 30, sun: 60, step: 15 },
                        { label: 'TV / Videos', wd: 45, sun: 90, step: 15 },
                      ].map((p) => (
                        <button
                          key={p.label}
                          type="button"
                          onClick={() => {
                            setNewTrackerLabel(p.label);
                            setNewTrackerWeekdayCap(p.wd);
                            setNewTrackerSundayCap(p.sun);
                            setNewTrackerStep(p.step);
                          }}
                          className="pr-btn-radius border border-line bg-surface px-2 py-0.5 text-[11px] text-ink-secondary hover:border-line-strong hover:text-ink cursor-pointer"
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>

                    <input
                      type="text"
                      value={newTrackerLabel}
                      onChange={(e) => setNewTrackerLabel(e.target.value)}
                      placeholder="Name (e.g. Phone, Gaming, Reading)"
                      className="pr-control w-full px-2.5 py-1.5 text-xs placeholder:text-ink-muted"
                    />

                    <div className="grid grid-cols-3 gap-2">
                      <label className="space-y-1 text-[11px] text-ink-secondary">
                        <span>Mon–Sat (m)</span>
                        <NumberInput
                          min={0}
                          max={720}
                          step={5}
                          value={newTrackerWeekdayCap}
                          onCommit={(val) => setNewTrackerWeekdayCap(val)}
                          className="pr-control w-full px-2 py-1 text-right font-mono text-xs tabular-nums"
                        />
                      </label>
                      <label className="space-y-1 text-[11px] text-ink-secondary">
                        <span>Sunday (m)</span>
                        <NumberInput
                          min={0}
                          max={720}
                          step={5}
                          value={newTrackerSundayCap}
                          onCommit={(val) => setNewTrackerSundayCap(val)}
                          className="pr-control w-full px-2 py-1 text-right font-mono text-xs tabular-nums"
                        />
                      </label>
                      <label className="space-y-1 text-[11px] text-ink-secondary">
                        <span>Step (m)</span>
                        <NumberInput
                          min={1}
                          max={120}
                          step={5}
                          value={newTrackerStep}
                          onCommit={(val) => setNewTrackerStep(val)}
                          className="pr-control w-full px-2 py-1 text-right font-mono text-xs tabular-nums"
                        />
                      </label>
                    </div>

                    <div className="flex justify-end">
                      <button
                        type="submit"
                        className="pr-btn-radius inline-flex items-center gap-1 bg-primary px-3 py-1.5 text-xs font-semibold text-primary-ink hover:opacity-90 cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Save Tracker
                      </button>
                    </div>
                  </form>
                )}

                <div className="space-y-3 divide-y divide-line">
                  {budgetTrackers.map((trk, idx) => {
                    const used = getTrackerMinutesUsed(activeLog, trk.id);
                    const cap = showSundayMode ? trk.sundayCapMin : trk.weekdayCapMin;
                    const pct = cap > 0 ? Math.min(100, (used / cap) * 100) : used > 0 ? 100 : 0;
                    const over = cap > 0 && used > cap;
                    const near = !over && cap > 0 && pct >= 80;
                    const isOnly = budgetTrackers.length <= 1;
                    const confirming = confirmDeleteTrackerId === trk.id;

                    return (
                      <div key={trk.id} className="space-y-2 pt-3 first:pt-0">
                        {editingTrackers && (
                          <div className="space-y-2 rounded-lg border border-line/80 bg-canvas/55 p-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={idx === 0}
                                  onClick={() => moveBudgetTracker(trk.id, 'up')}
                                  aria-label={`Move ${trk.label} up`}
                                  className="pr-btn-radius border border-line bg-surface p-1 text-ink-secondary hover:text-ink disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                                >
                                  <ArrowUp className="h-3 w-3" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === budgetTrackers.length - 1}
                                  onClick={() => moveBudgetTracker(trk.id, 'down')}
                                  aria-label={`Move ${trk.label} down`}
                                  className="pr-btn-radius border border-line bg-surface p-1 text-ink-secondary hover:text-ink disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                                >
                                  <ArrowDown className="h-3 w-3" aria-hidden="true" />
                                </button>
                              </div>

                              {confirming ? (
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      deleteBudgetTracker(trk.id);
                                      setConfirmDeleteTrackerId(null);
                                    }}
                                    className="pr-btn-radius bg-alert px-2 py-0.5 text-[11px] font-semibold text-white cursor-pointer"
                                  >
                                    Remove
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteTrackerId(null)}
                                    className="pr-btn-radius border border-line bg-surface px-2 py-0.5 text-[11px] text-ink-secondary cursor-pointer"
                                  >
                                    Keep
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  disabled={isOnly}
                                  onClick={() => setConfirmDeleteTrackerId(trk.id)}
                                  aria-label={`Remove ${trk.label}`}
                                  title={isOnly ? 'Keep at least 1 tracker' : `Remove ${trk.label}`}
                                  className="pr-btn-radius inline-flex items-center gap-1 border border-line bg-surface px-2 py-0.5 text-[11px] text-ink-secondary hover:border-alert/50 hover:text-alert disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                                >
                                  <Trash2 className="h-3 w-3" aria-hidden="true" /> Remove
                                </button>
                              )}
                            </div>

                            <input
                              type="text"
                              value={trk.label}
                              onChange={(e) =>
                                updateBudgetTracker(trk.id, { label: e.target.value })
                              }
                              aria-label="Tracker name"
                              className="pr-control w-full px-2 py-1 text-xs font-medium"
                            />

                            <div className="grid grid-cols-3 gap-2">
                              <label className="space-y-0.5 text-[10px] text-ink-secondary">
                                <span>Mon–Sat (m)</span>
                                <NumberInput
                                  min={0}
                                  max={720}
                                  step={5}
                                  value={trk.weekdayCapMin}
                                  onCommit={(val) =>
                                    updateBudgetTracker(trk.id, { weekdayCapMin: val })
                                  }
                                  className="pr-control w-full px-2 py-1 text-right font-mono text-xs tabular-nums"
                                />
                              </label>
                              <label className="space-y-0.5 text-[10px] text-ink-secondary">
                                <span>Sunday (m)</span>
                                <NumberInput
                                  min={0}
                                  max={720}
                                  step={5}
                                  value={trk.sundayCapMin}
                                  onCommit={(val) =>
                                    updateBudgetTracker(trk.id, { sundayCapMin: val })
                                  }
                                  className="pr-control w-full px-2 py-1 text-right font-mono text-xs tabular-nums"
                                />
                              </label>
                              <label className="space-y-0.5 text-[10px] text-ink-secondary">
                                <span>Step (m)</span>
                                <NumberInput
                                  min={1}
                                  max={120}
                                  step={5}
                                  value={trk.stepMin}
                                  onCommit={(val) =>
                                    updateBudgetTracker(trk.id, { stepMin: val })
                                  }
                                  className="pr-control w-full px-2 py-1 text-right font-mono text-xs tabular-nums"
                                />
                              </label>
                            </div>
                          </div>
                        )}

                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-ink">{trk.label}</span>
                          <span
                            className={`font-mono text-[11px] font-bold tabular-nums ${
                              over ? 'text-alert' : near ? 'text-boards' : 'text-primary'
                            }`}
                          >
                            {used} / {cap} min
                          </span>
                        </div>

                        <div className="pr-progress-track h-2 w-full">
                          <div
                            style={{ width: `${pct}%` }}
                            className={`h-full rounded-full transition-[width] duration-200 ${
                              over ? 'bg-alert' : near ? 'bg-boards' : 'bg-primary'
                            }`}
                          />
                        </div>

                        {over && (
                          <p className="text-[11px] text-alert">
                            Over limit by {used - cap} min — time to wrap up.
                          </p>
                        )}

                        <div className="flex flex-wrap items-center gap-1">
                          {[trk.stepMin, trk.stepMin * 2].map((m) => (
                            <button
                              key={m}
                              type="button"
                              onClick={() => adjustTrackerMinutes(selectedDate, trk.id, m)}
                              className="pr-pill bg-surface-muted px-2.5 py-1 font-mono text-xs tabular-nums text-ink hover:bg-primary hover:text-primary-ink transition-colors cursor-pointer"
                            >
                              +{m}m
                            </button>
                          ))}
                          <button
                            type="button"
                            onClick={() => adjustTrackerMinutes(selectedDate, trk.id, -trk.stepMin)}
                            className="pr-pill px-2.5 py-1 font-mono text-xs tabular-nums text-ink-secondary hover:bg-surface-muted hover:text-ink transition-colors cursor-pointer"
                          >
                            -{trk.stepMin}m
                          </button>
                          <button
                            type="button"
                            onClick={() => adjustTrackerMinutes(selectedDate, trk.id, 0, true)}
                            className="ml-auto text-xs font-medium text-ink-muted hover:text-ink cursor-pointer"
                          >
                            Reset
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* This Week's Targets with Skillset-style progress ring */}
            {features.showWeeklyTargets && (
              <section className="pr-panel flex-1 p-5 space-y-3.5 sm:p-6">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="pr-heading-sm text-[15px] font-semibold tracking-[-0.015em] text-ink">
                      Weekly Targets
                    </h2>
                    <p className="mt-0.5 text-xs text-ink-muted tabular-nums">
                      {weeklyTotals.dppsDone}/{weeklyTotals.lectures} paired ·{' '}
                      {formatMinutesAsClock(weeklyTotals.studyMin)} /{' '}
                      {formatMinutesAsClock(weeklyStudyTargetMin)}
                    </p>
                  </div>

                  {/* Minimal monochrome circular progress ring */}
                  {(() => {
                    const ringPct = Math.round(Math.min(100, Math.max(0, weeklyStudyPct)));
                    const r = 24;
                    const c = 2 * Math.PI * r;
                    const offset = c - (ringPct / 100) * c;
                    return (
                      <div
                        className="relative inline-flex h-16 w-16 shrink-0 items-center justify-center"
                        role="img"
                        aria-label={`Weekly target progress: ${ringPct}%`}
                      >
                        <svg className="h-16 w-16 -rotate-90" viewBox="0 0 60 60">
                          <circle
                            cx="30"
                            cy="30"
                            r={r}
                            fill="none"
                            stroke="var(--bg-surface-muted)"
                            strokeWidth="6"
                          />
                          <circle
                            cx="30"
                            cy="30"
                            r={r}
                            fill="none"
                            stroke="var(--accent-primary)"
                            strokeWidth="6"
                            strokeLinecap="round"
                            strokeDasharray={c}
                            strokeDashoffset={offset}
                            className="transition-[stroke-dashoffset] duration-300"
                          />
                        </svg>
                        <span className="absolute font-mono text-xs font-bold tabular-nums text-ink">
                          {ringPct}%
                        </span>
                      </div>
                    );
                  })()}
                </div>

                <div className="space-y-3 text-xs">
                  <div className="space-y-1.5">
                    <div className="flex justify-between">
                      <span className="font-medium text-ink">{ws.bonusTrackLabel}</span>
                      <span className="font-mono text-[11px] tabular-nums text-ink-secondary">
                        {formatMinutesAsClock(weeklyTotals.langPeMin)} /{' '}
                        {state.settings.weeklyLangPeTargetHrs}h
                      </span>
                    </div>
                    <div className="pr-progress-track h-1.5">
                      <div
                        style={{ width: `${langPePct}%` }}
                        className="h-full rounded-full bg-boards transition-[width] duration-200"
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => addExtraStudyMinutes(selectedDate, 'langPe', 30)}
                        title={`Add 30m to ${ws.bonusTrackLabel}`}
                        className="pr-pill border border-line bg-surface-muted/70 px-3 py-1 text-xs font-medium text-ink hover:border-line-strong hover:bg-surface-muted cursor-pointer"
                      >
                        +30m {makeButtonLabel(ws.bonusTrackLabel, 'Bonus')}
                      </button>
                      <button
                        type="button"
                        onClick={() => addExtraStudyMinutes(selectedDate, 'bridgeOrBacklog', 30)}
                        title={`Add 30m to ${ws.secondaryTrackLabel}`}
                        className="pr-pill border border-line bg-surface-muted/70 px-3 py-1 text-xs font-medium text-ink hover:border-line-strong hover:bg-surface-muted cursor-pointer"
                      >
                        +30m {makeButtonLabel(ws.secondaryTrackLabel, 'Support')}
                      </button>
                    </div>
                  </div>
                </div>
              </section>
            )}
          </div>
        )}
      </div>

      {/* Daily Habits (full clean row — Scheduled Tasks now live inside Today's Plan above) */}
      <HabitChecklistPanel />
    </div>
  );
}
