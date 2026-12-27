import React, { useMemo } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { Subject } from '../types/study';
import { TimerSlotKey, useStudy } from '../context/StudyContext';
import {
  computeDayTotals,
  computeStreak,
  formatMinutesAsClock,
  formatReadableDate,
  formatSecondsTimer,
  getTodayKey,
  getWeekDateKeys,
  isDayStreakComplete,
  isSundayDate,
  shiftDateKey,
} from '../utils/storage';
import { BudgetBar24h } from './BudgetBar24h';
import { NumberInput } from './NumberInput';

interface BlockMeta {
  key: TimerSlotKey;
  title: string;
  subtitle: string;
  peosLabel: string;
  targetHours: number;
  isRecovery?: boolean;
}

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
    toggleMvdMode,
    toggleMvdCheck,
    toggleSundayCheck,
    adjustTechMinutes,
    addExtraStudyMinutes,
    togglePwLectureCheck,
    deletePwLecture,
    updateSettings,
  } = useStudy();

  const ws = state.settings.workspace;
  const features = ws.features;
  const todayKey = getTodayKey();
  const actualIsSunday = isSundayDate(selectedDate);
  const showSundayMode =
    features.showSundayReset &&
    (sundayPreviewOverride !== null ? sundayPreviewOverride : actualIsSunday);

  const dayTotals = useMemo(
    () => computeDayTotals(activeLog, ws.blockTracks),
    [activeLog, ws.blockTracks]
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
      const t = computeDayTotals(log, ws.blockTracks);
      studyMin += t.totalStudyMin;
      main12Min += t.main12Min;
      bridgeMin += t.bridgeMin;
      langPeMin += t.langPeMin;
      lectures += log.pwLectures.length;
      dppsDone += log.pwLectures.filter((l) => l.dppSolved).length;
    }
    return { studyMin, main12Min, bridgeMin, langPeMin, lectures, dppsDone };
  }, [weekKeys, state.dailyLogs, ws.blockTracks]);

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
        ws.blockTracks
      ),
    [state.dailyLogs, todayKey, mvdTaskIds, state.settings.streakMinStudyMin, ws.blockTracks]
  );

  const last14Days = useMemo(() => {
    return Array.from({ length: 14 }, (_, idx) => {
      const key = shiftDateKey(todayKey, idx - 13);
      const log = state.dailyLogs[key];
      const mins = log ? computeDayTotals(log, ws.blockTracks).totalStudyMin : 0;
      const complete = isDayStreakComplete(
        log,
        mvdTaskIds,
        state.settings.streakMinStudyMin,
        ws.blockTracks
      );
      return { key, mins, complete, dayNum: key.slice(8) };
    });
  }, [todayKey, state.dailyLogs, ws.blockTracks, mvdTaskIds, state.settings.streakMinStudyMin]);

  const plannedDailyMin =
    (state.settings.block1Hours + state.settings.block2Hours + state.settings.block3Hours) * 60;

  const orderedBlocks: BlockMeta[] = useMemo(() => {
    const b1: BlockMeta = {
      key: 'block1',
      title: ws.blocks.block1.title,
      subtitle: ws.blocks.block1.subtitle,
      peosLabel: ws.blocks.block1.peosLabel,
      targetHours: state.settings.block1Hours,
    };
    const b2: BlockMeta = {
      key: 'block2',
      title: ws.blocks.block2.title,
      subtitle: ws.blocks.block2.subtitle,
      peosLabel: ws.blocks.block2.peosLabel,
      targetHours: state.settings.block2Hours,
    };
    const gym: BlockMeta = {
      key: 'gym',
      title: ws.blocks.gym.title,
      subtitle: `${state.settings.gymTimeLabel} · ${ws.blocks.gym.subtitle} (${state.settings.sleepHours}h sleep)`,
      peosLabel: ws.blocks.gym.peosLabel,
      targetHours: state.settings.gymHours,
      isRecovery: true,
    };
    const b3: BlockMeta = {
      key: 'block3',
      title: ws.blocks.block3.title,
      subtitle: ws.blocks.block3.subtitle,
      peosLabel: ws.blocks.block3.peosLabel,
      targetHours: state.settings.block3Hours,
    };

    if (!features.showRecoverySlot) {
      return [b1, b2, b3];
    }

    return state.settings.gymWindow === 'morning'
      ? [gym, b1, b2, b3]
      : [b1, b2, gym, b3];
  }, [state.settings, ws, features.showRecoverySlot]);

  const techCapMin = showSundayMode
    ? state.settings.techSundayCapMin
    : state.settings.techWeekdayCapMin;
  const techPct = techCapMin > 0 ? Math.min(100, (activeLog.techMinutesUsed / techCapMin) * 100) : 0;
  const techOver = activeLog.techMinutesUsed > techCapMin;
  const techNear = !techOver && techPct >= 80;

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

  return (
    <div className="space-y-3.5 animate-soft-in">
      {/* Status Header */}
      <section className="flex flex-col gap-3 border-l-2 border-primary pl-3.5 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.1em] text-primary">
            {ws.subtitle} · Stage {state.settings.activePhase}
            {state.settings.studentName && state.settings.studentName !== 'Independent Learner'
              ? ` · ${state.settings.studentName}`
              : ''}
          </p>
          <div className="mt-0.5 flex flex-wrap items-center gap-3">
            <h1 className="pr-heading text-xl font-bold text-ink sm:text-2xl">
              {selectedDate === todayKey ? 'Today’s Desk' : formatReadableDate(selectedDate)}
            </h1>
            <div className="pr-card inline-flex items-center bg-surface">
              <button
                type="button"
                onClick={() => setSelectedDate(shiftDateKey(selectedDate, -1))}
                aria-label="Previous day"
                className="px-2 py-1 text-ink-secondary hover:text-primary cursor-pointer"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setSelectedDate(todayKey)}
                className="px-2 py-1 font-mono text-[11px] tabular-nums text-ink hover:text-primary cursor-pointer"
              >
                {selectedDate === todayKey ? formatReadableDate(selectedDate) : 'Jump to Today'}
              </button>
              <button
                type="button"
                onClick={() => setSelectedDate(shiftDateKey(selectedDate, 1))}
                aria-label="Next day"
                className="px-2 py-1 text-ink-secondary hover:text-primary cursor-pointer"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Streak + Mode Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <div
            title={`Counts any day with ≥2 blocks done, ≥${state.settings.streakMinStudyMin}m logged, or full MVD floor`}
            className="pr-btn-radius inline-flex items-center gap-1.5 border border-line bg-primary-soft/50 px-3 py-1.5 font-mono text-[11px] text-ink"
          >
            <span className="text-ink-secondary">Streak</span>
            <strong className="tabular-nums text-primary">
              {streak} {streak === 1 ? 'day' : 'days'}
            </strong>
          </div>

          {features.showSundayReset && (
            <button
              type="button"
              onClick={() => setSundayPreviewOverride(showSundayMode ? false : true)}
              className={`pr-btn-radius border px-3 py-1.5 font-mono text-[11px] whitespace-nowrap transition-colors cursor-pointer ${
                showSundayMode
                  ? 'hud-glow-amber border-boards bg-boards-soft text-boards'
                  : 'border-line bg-primary-soft/35 text-ink-secondary hover:text-ink'
              }`}
            >
              Weekly Reset {showSundayMode ? 'On' : 'Off'}
            </button>
          )}

          <button
            type="button"
            onClick={() => toggleMvdMode(selectedDate)}
            className={`pr-btn-radius border px-3 py-1.5 font-mono text-[11px] whitespace-nowrap transition-colors cursor-pointer ${
              activeLog.mvdActive
                ? 'hud-glow-btn border-primary bg-primary font-bold text-primary-ink'
                : 'border-line bg-primary-soft/35 text-ink-secondary hover:text-ink'
            }`}
          >
            MVD Floor ({state.settings.mvdFloorHours}h) {activeLog.mvdActive ? 'Active' : 'Off'}
          </button>
        </div>
      </section>

      {/* 4-Card Discipline Strip */}
      {features.showPeosStrip && (
        <section
          aria-label="Progress Summary"
          className="grid grid-cols-2 gap-2.5 sm:grid-cols-4"
        >
          {[
            {
              pillar: ws.blocks.block1.peosLabel || 'Prepare',
              metric: `${bridgeLeftCount} left`,
              detail: `${ws.bridgeTagLabel} ${ws.itemPlural} in ${ws.groupALabel}`,
              action: () => setActiveTab('syllabus'),
            },
            {
              pillar: ws.blocks.block2.peosLabel || 'Evaluate',
              metric: `${activeLog.pwLectures.filter((l) => l.dppSolved).length}/${activeLog.pwLectures.length} paired`,
              detail: `${ws.sessionPlural} & ${ws.milestoneLabel}s`,
              action: () => setActiveTab('tests'),
            },
            {
              pillar: ws.blocks.block3.peosLabel || 'Overcome',
              metric: `${openErrorsCount} open`,
              detail: `Revisit in ${ws.errorLogTitle}`,
              action: () => setActiveTab('tests'),
            },
            {
              pillar: ws.succeedLabel || 'Succeed',
              metric: `${formatMinutesAsClock(dayTotals.totalStudyMin)} today`,
              detail: activeLog.mvdActive
                ? 'MVD streak mode active'
                : `Floor: ${state.settings.streakMinStudyMin}m / day`,
              action: () => setActiveTab('customize'),
            },
          ].map((item) => (
            <button
              key={item.pillar}
              type="button"
              onClick={item.action}
              className="pr-panel hud-peos-card relative overflow-hidden px-3.5 py-2.5 text-left transition-colors hover:border-line-strong cursor-pointer"
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="pr-heading-sm text-xs font-bold text-ink">
                  {item.pillar}
                </span>
                <span className="hud-glow-text font-mono text-xs font-bold tabular-nums text-primary">
                  {item.metric}
                </span>
              </div>
              <p className="mt-1 truncate text-[11px] text-ink-secondary">{item.detail}</p>
            </button>
          ))}
        </section>
      )}

      {/* 24-Hour Daily Budget Bar */}
      {features.showBudgetBar && (
        <section className="pr-panel px-4 py-2.5">
          <BudgetBar24h
            settings={state.settings}
            isSunday={showSundayMode}
            onUpdateSettings={updateSettings}
            compact
          />
        </section>
      )}

      {/* MVD Mode Active Floor Card */}
      {activeLog.mvdActive && (
        <section className="pr-panel border-primary/50 bg-primary-soft/45 p-4 space-y-2.5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="pr-heading text-sm font-bold text-primary">
                Minimum Viable Day — {state.settings.mvdFloorHours}h Floor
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
                  className="pr-card flex items-center justify-between gap-2.5 bg-canvas/70 px-3 py-2 text-xs cursor-pointer hover:border-line-strong"
                >
                  <span className="flex items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleMvdCheck(selectedDate, task.id)}
                      className="h-3.5 w-3.5 accent-primary"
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
        className={`grid grid-cols-1 gap-3 ${
          hasRightColumn ? 'lg:grid-cols-[1.15fr_0.85fr]' : 'lg:grid-cols-1'
        }`}
      >
        {/* Left Panel: Weekly Reset + 3-Block Execution + 14-Day Heatmap */}
        <section className="pr-panel p-3.5 space-y-3 sm:p-4">
          {showSundayMode && (
            <div className="pr-card border-boards/45 bg-boards-soft p-3 space-y-2">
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
                      className="pr-card flex items-start gap-2.5 bg-canvas/60 px-2.5 py-2 text-xs cursor-pointer hover:border-line-strong"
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

          <div className="flex items-center justify-between border-b border-line pb-1.5">
            <h2 className="pr-heading-sm text-xs font-bold text-ink sm:text-[13px]">
              Daily 3-Block Execution
            </h2>
            <span className="font-mono text-[11px] tabular-nums text-primary">
              {formatMinutesAsClock(dayTotals.totalStudyMin)} logged today
            </span>
          </div>

          <div className="space-y-2.5">
            {orderedBlocks.map((meta) => {
              const block = activeLog.blocks[meta.key];
              const isTimerForThis =
                timer && timer.slot === meta.key && timer.dateKey === selectedDate;
              const targetMin = meta.targetHours * 60;
              const pct = targetMin > 0 ? Math.min(100, (block.minutesLogged / targetMin) * 100) : 0;

              return (
                <article
                  key={meta.key}
                  className={`pr-card px-3 py-2.5 space-y-2 ${
                    meta.isRecovery
                      ? 'border-recovery/45 bg-recovery-soft'
                      : block.completed
                        ? 'border-primary/45 bg-primary-soft/55'
                        : 'bg-canvas/55'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() =>
                          updateBlock(selectedDate, meta.key, {
                            completed: !block.completed,
                            minutesLogged:
                              !block.completed && block.minutesLogged === 0
                                ? Math.round(targetMin)
                                : block.minutesLogged,
                          })
                        }
                        aria-label={`Mark ${meta.title} ${block.completed ? 'incomplete' : 'complete'}`}
                        className={`pr-btn-radius flex h-5 w-5 shrink-0 items-center justify-center border transition-colors cursor-pointer ${
                          meta.isRecovery
                            ? block.completed
                              ? 'border-recovery bg-recovery text-recovery-ink'
                              : 'border-recovery bg-recovery-soft'
                            : block.completed
                              ? 'border-primary bg-primary text-primary-ink'
                              : 'border-primary bg-primary-soft/60 hover:bg-primary-soft'
                        }`}
                      >
                        {block.completed && <Check className="h-3.5 w-3.5" />}
                      </button>

                      <div>
                        <h3
                          className={`text-xs font-bold leading-tight sm:text-[13px] ${
                            meta.isRecovery
                              ? 'text-recovery'
                              : block.completed
                                ? 'line-through text-ink-muted'
                                : 'text-ink'
                          }`}
                        >
                          {meta.title}
                        </h3>
                        <p className="mt-0.5 text-[11px] text-ink-secondary">
                          {meta.peosLabel} · Target{' '}
                          <span className="font-mono tabular-nums">
                            {formatMinutesAsClock(targetMin)}
                          </span>{' '}
                          · {meta.subtitle}
                        </p>
                      </div>
                    </div>

                    {/* Focus Timer Controls */}
                    <div className="flex items-center gap-1.5">
                      {isTimerForThis && (
                        <span className="pr-btn-radius bg-surface-muted px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums text-primary">
                          {formatSecondsTimer(timerElapsedSec)}
                        </span>
                      )}
                      {isTimerForThis && timer.running ? (
                        <button
                          type="button"
                          onClick={pauseTimer}
                          className="pr-btn-radius inline-flex items-center gap-1 border border-primary bg-primary-soft px-2 py-1 font-mono text-[11px] text-primary hover:bg-primary hover:text-primary-ink cursor-pointer"
                        >
                          <Pause className="h-3 w-3" /> Pause
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => startTimer(meta.key)}
                          className={`pr-btn-radius inline-flex items-center gap-1 border px-2 py-1 font-mono text-[11px] transition-colors cursor-pointer ${
                            meta.isRecovery
                              ? 'border-recovery bg-recovery-soft text-recovery hover:bg-recovery hover:text-recovery-ink'
                              : 'border-primary bg-primary-soft text-primary hover:bg-primary hover:text-primary-ink'
                          }`}
                        >
                          <Play className="h-2.5 w-2.5" />
                          {isTimerForThis ? 'Resume' : 'Focus'}
                        </button>
                      )}
                      {isTimerForThis && (
                        <>
                          <button
                            type="button"
                            onClick={saveTimerToBlock}
                            className="pr-btn-radius bg-primary px-2 py-1 font-mono text-[11px] font-bold text-primary-ink hover:bg-primary-hover cursor-pointer"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={resetTimer}
                            aria-label="Reset timer"
                            className="pr-btn-radius p-1 text-ink-secondary hover:text-ink cursor-pointer"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Inputs Row */}
                  <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center">
                    {!meta.isRecovery && (
                      <select
                        value={block.subject}
                        onChange={(e) =>
                          updateBlock(selectedDate, meta.key, {
                            subject: e.target.value as Subject | '',
                          })
                        }
                        aria-label={`${meta.title} category`}
                        className="pr-control px-2 py-1 text-xs sm:w-40"
                      >
                        <option value="" className="bg-surface text-ink">
                          Select category...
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
                        updateBlock(selectedDate, meta.key, { note: e.target.value })
                      }
                      placeholder={
                        meta.isRecovery
                          ? 'Workout, sport, walk, or rest note...'
                          : 'Active task, chapter, skill, or target note...'
                      }
                      className="pr-control flex-1 px-2 py-1 text-xs placeholder:text-ink-muted"
                    />

                    <div className="flex items-center gap-1.5">
                      <NumberInput
                        min={0}
                        max={600}
                        step={5}
                        fallback={0}
                        value={block.minutesLogged}
                        onCommit={(val) =>
                          updateBlock(selectedDate, meta.key, { minutesLogged: val })
                        }
                        aria-label={`${meta.title} minutes logged`}
                        className="pr-control w-16 px-2 py-1 text-right font-mono text-xs tabular-nums"
                      />
                      <span className="font-mono text-[11px] text-ink-secondary">min</span>
                    </div>
                  </div>

                  {/* Progress rail */}
                  <div className="pr-progress-track h-[3px] w-full">
                    <div
                      style={{ width: `${pct}%` }}
                      className={`h-full transition-[width] duration-200 ${
                        meta.isRecovery ? 'bg-recovery' : 'hud-glow-bar bg-primary'
                      }`}
                    />
                  </div>
                </article>
              );
            })}
          </div>

          {/* 14-Day Consistency Strip */}
          <div className="border-t border-line pt-3 space-y-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="pr-heading-sm font-bold text-ink">14-Day Consistency</span>
              <span className="font-mono text-ink-secondary">
                {last14Days.filter((d) => d.complete).length}/14 days hit · Click any day
              </span>
            </div>
            <div className="grid grid-cols-7 gap-1.5 sm:grid-cols-[repeat(14,minmax(0,1fr))]">
              {last14Days.map((d) => {
                const isSelected = d.key === selectedDate;
                const intensity =
                  d.complete
                    ? 'bg-primary text-primary-ink border-primary'
                    : d.mins > 0
                      ? 'bg-primary-soft text-primary border-primary/40'
                      : 'bg-surface-muted/60 text-ink-muted border-line';
                return (
                  <button
                    key={d.key}
                    type="button"
                    onClick={() => setSelectedDate(d.key)}
                    title={`${formatReadableDate(d.key)} · ${formatMinutesAsClock(d.mins)}${d.complete ? ' (streak hit)' : ''}`}
                    className={`pr-btn-radius flex h-8 flex-col items-center justify-center border font-mono text-[10px] tabular-nums transition-colors cursor-pointer ${intensity} ${
                      isSelected ? 'ring-2 ring-offset-1 ring-offset-canvas ring-primary' : ''
                    }`}
                  >
                    <span>{d.dayNum}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Right Stack: Session Desk + Tech Budget + Weekly Targets */}
        {hasRightColumn && (
          <div className="flex flex-col gap-3">
            {/* Session & Practice Desk */}
            {features.showSessionDesk && (
              <section className="pr-panel p-3.5 space-y-2.5 sm:p-4">
                <div className="flex items-center justify-between border-b border-line pb-1.5">
                  <h2 className="pr-heading-sm text-xs font-bold text-ink sm:text-[13px]">
                    {ws.sessionSingular} & Practice Desk
                  </h2>
                  <span
                    className={`font-mono text-[11px] tabular-nums whitespace-nowrap ${
                      lectureCapReached && unfinishedDpps > 0 ? 'text-boards' : 'text-primary'
                    }`}
                  >
                    {activeLog.pwLectures.length}
                    {features.enableSessionCapGate ? ` / ${state.settings.pwLectureCap}` : ''}{' '}
                    {ws.sessionPlural.toLowerCase()}
                  </span>
                </div>

                <p className="text-[11px] text-ink-secondary">
                  Pairs each logged {ws.sessionSingular.toLowerCase()} with follow-through checks.
                </p>

                {lectureCapReached && unfinishedDpps > 0 && (
                  <div className="pr-card flex items-start gap-2 border-boards/45 bg-boards-soft px-3 py-2 text-xs text-ink">
                    <AlertTriangle
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-boards"
                      aria-hidden="true"
                    />
                    <span>
                      Soft cap reached with <strong>{unfinishedDpps}</strong> unchecked{' '}
                      {ws.pairCheck2Label.toLowerCase()}. Wrap up before stacking another{' '}
                      {ws.sessionSingular.toLowerCase()}.
                    </span>
                  </div>
                )}

                {activeLog.pwLectures.length === 0 ? (
                  <div className="pr-card border-dashed bg-primary-soft/15 px-4 py-4 text-center">
                    <p className="text-xs text-ink-secondary">
                      No {ws.sessionPlural.toLowerCase()} logged for this date yet.
                    </p>
                    <button
                      type="button"
                      onClick={() => openQuickLog('lecture')}
                      className="hud-glow-btn pr-btn-radius mt-2.5 inline-flex items-center gap-1 bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-ink hover:bg-primary-hover cursor-pointer"
                    >
                      <Plus className="h-3 w-3" /> Log First {ws.sessionSingular}
                    </button>
                  </div>
                ) : (
                  <div className="divide-y divide-line">
                    {activeLog.pwLectures.map((lec) => (
                      <div key={lec.id} className="py-2.5 first:pt-0 last:pb-0 space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-xs font-semibold text-ink">{lec.chapter}</p>
                            <p className="font-mono text-[11px] text-ink-secondary">
                              {lec.subject} · {lec.topic} · {lec.durationMin}m
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => deletePwLecture(selectedDate, lec.id)}
                            aria-label={`Remove ${lec.chapter}`}
                            className="pr-btn-radius p-1 text-ink-muted hover:text-alert cursor-pointer"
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
                            <span className={lec.dppSolved ? 'font-semibold text-primary' : ''}>
                              {ws.pairCheck2Label}
                            </span>
                          </label>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex items-center justify-between border-t border-line pt-2 font-mono text-[11px]">
                  <button
                    type="button"
                    onClick={() => openQuickLog('lecture')}
                    className="text-primary hover:underline cursor-pointer"
                  >
                    + Log {ws.sessionSingular}
                  </button>
                  <button
                    type="button"
                    onClick={() => openQuickLog('error')}
                    className="text-ink-secondary hover:text-ink hover:underline cursor-pointer"
                  >
                    + {ws.errorLogTitle}
                  </button>
                </div>
              </section>
            )}

            {/* Leisure / Screen Cap Tracker */}
            {features.showTechBudget && (
              <section className="pr-panel p-3.5 space-y-2.5 sm:p-4">
                <div className="flex items-center justify-between border-b border-line pb-1.5">
                  <h2 className="pr-heading-sm text-xs font-bold text-ink sm:text-[13px]">
                    {ws.techLabel}
                  </h2>
                  <span
                    className={`font-mono text-[11px] font-bold tabular-nums ${
                      techOver ? 'text-alert' : techNear ? 'text-boards' : 'text-primary'
                    }`}
                  >
                    {activeLog.techMinutesUsed} / {techCapMin} min
                  </span>
                </div>

                <p className="text-[11px] text-ink-secondary">
                  {showSundayMode ? 'Sunday extended cap limit' : 'Mon–Sat reward / screen cap'}
                </p>

                <div className="pr-progress-track h-1.5 w-full">
                  <div
                    style={{ width: `${techPct}%` }}
                    className={`h-full transition-[width] duration-200 ${
                      techOver ? 'bg-alert' : techNear ? 'bg-boards' : 'hud-glow-bar bg-primary'
                    }`}
                  />
                </div>

                {techOver && (
                  <p className="text-[11px] text-alert">
                    Over cap by {activeLog.techMinutesUsed - techCapMin} min — wrap up and protect rest.
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-1.5">
                  {[15, 30].map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => adjustTechMinutes(selectedDate, m)}
                      className="pr-btn-radius border border-line bg-primary-soft/45 px-2.5 py-1 font-mono text-[11px] tabular-nums text-primary hover:border-line-strong cursor-pointer"
                    >
                      +{m}m
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => adjustTechMinutes(selectedDate, -15)}
                    className="pr-btn-radius border border-line bg-primary-soft/45 px-2.5 py-1 font-mono text-[11px] tabular-nums text-primary hover:border-line-strong cursor-pointer"
                  >
                    -15m
                  </button>
                  <button
                    type="button"
                    onClick={() => adjustTechMinutes(selectedDate, 0, true)}
                    className="ml-auto font-mono text-[11px] text-ink-muted hover:text-ink cursor-pointer"
                  >
                    Reset
                  </button>
                </div>
              </section>
            )}

            {/* This Week's Targets */}
            {features.showWeeklyTargets && (
              <section className="pr-panel flex-1 p-3.5 space-y-3 sm:p-4">
                <div className="flex items-center justify-between border-b border-line pb-1.5">
                  <h2 className="pr-heading-sm text-xs font-bold text-ink sm:text-[13px]">
                    This Week’s Targets
                  </h2>
                  <span className="font-mono text-[11px] tabular-nums text-primary">
                    {weeklyTotals.dppsDone}/{weeklyTotals.lectures} paired
                  </span>
                </div>

                <div className="space-y-2.5 text-xs">
                  <div className="space-y-1">
                    <div className="flex justify-between">
                      <span className="text-ink">Total Logged Hours</span>
                      <span className="font-mono text-[11px] tabular-nums text-primary">
                        {formatMinutesAsClock(weeklyTotals.studyMin)} /{' '}
                        {formatMinutesAsClock(weeklyStudyTargetMin)}
                      </span>
                    </div>
                    <div className="pr-progress-track h-[3px]">
                      <div
                        style={{ width: `${weeklyStudyPct}%` }}
                        className="hud-glow-bar h-full bg-primary transition-[width] duration-200"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between">
                      <span className="text-ink">{ws.bonusTrackLabel}</span>
                      <span className="font-mono text-[11px] tabular-nums text-boards">
                        {formatMinutesAsClock(weeklyTotals.langPeMin)} /{' '}
                        {state.settings.weeklyLangPeTargetHrs}h
                      </span>
                    </div>
                    <div className="pr-progress-track h-[3px] bg-boards-soft">
                      <div
                        style={{ width: `${langPePct}%` }}
                        className="h-full bg-boards transition-[width] duration-200"
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => addExtraStudyMinutes(selectedDate, 'langPe', 30)}
                        title={`Add 30m to ${ws.bonusTrackLabel}`}
                        className="pr-btn-radius border border-line bg-primary-soft/45 px-2.5 py-1 font-mono text-[11px] tabular-nums text-primary hover:border-line-strong cursor-pointer"
                      >
                        +30m {makeButtonLabel(ws.bonusTrackLabel, 'Bonus')}
                      </button>
                      <button
                        type="button"
                        onClick={() => addExtraStudyMinutes(selectedDate, 'bridgeOrBacklog', 30)}
                        title={`Add 30m to ${ws.secondaryTrackLabel}`}
                        className="pr-btn-radius border border-line bg-primary-soft/45 px-2.5 py-1 font-mono text-[11px] tabular-nums text-primary hover:border-line-strong cursor-pointer"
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
    </div>
  );
}
