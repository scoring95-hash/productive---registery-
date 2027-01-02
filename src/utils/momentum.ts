import {
  ExecutionBlockDef,
  HabitMark,
  StudyOSState,
} from '../types/study';
import { isReviewDue } from './reviewSchedule';
import {
  computeDayTotals,
  computeStreak,
  daysBetween,
  getBlockLog,
  getExecutionBlocks,
  shiftDateKey,
  timerMinutesFloor,
} from './storage';
import { getDailyPlanCounts } from './planCounts';

/**
 * Derived momentum signals for comeback, assistant briefs, and rewards.
 * Everything here is computed from real local history; no new persisted
 * schema is introduced and no score can be earned by merely clicking.
 */

export interface ComebackRestartStep {
  block: ExecutionBlockDef;
  /** The deliberately tiny first step; the block target itself is unchanged. */
  minutes: 2;
  targetMin: number;
  loggedMin: number;
  remainingMin: number;
  label: string;
  detail: string;
}

export interface ComebackSummary {
  relevant: boolean;
  returnedToday: boolean;
  lastActiveDate: string | null;
  missedDays: number;
  comebackCount: number;
  comebackScore: number;
  smallestBlock: ExecutionBlockDef | null;
  restartStep: ComebackRestartStep | null;
  /** Focus blocks neither marked complete nor at target yet. */
  openBlockCount: number;
  rebalancePrompt: string;
}

export type FocusFinishActionKind =
  | 'continue-block'
  | 'mark-complete-and-start-next'
  | 'start-next'
  | 'mark-complete'
  | 'review-day';

export interface FocusFinishPlan {
  dateKey: string;
  block: ExecutionBlockDef;
  /** Whole minutes saveTimerToBlock will actually credit (never rounded up). */
  creditableMin: number;
  loggedBeforeMin: number;
  loggedAfterMin: number;
  targetMin: number;
  remainingMin: number;
  overTargetMin: number;
  targetReached: boolean;
  /** The user's explicit completed flag; logging minutes never sets it. */
  blockCompleted: boolean;
  nextBlock: ExecutionBlockDef | null;
  nextBlockRemainingMin: number | null;
  action: FocusFinishActionKind;
  /** One clear next action, named before and after finishing. */
  nextActionLabel: string;
  nextActionDetail: string;
}

export type HabitStreakStatus =
  | 'done-today'
  | 'at-risk'
  | 'rest-today'
  | 'restart'
  | 'new';

export interface HabitStreakRecovery {
  habitId: string;
  label: string;
  status: HabitStreakStatus;
  /** Done days in the current chain (rest days bridge, never count). */
  streak: number;
  /** Done days in the most recent earlier run, when today restarts. */
  previousStreak: number;
  lastDoneDate: string | null;
  todayMark: HabitMark | undefined;
  /** True only when marking *today* done is the honest recovery step. */
  canMarkDoneToday: boolean;
  headline: string;
  detail: string;
}

export interface RewardSummary {
  totalXp: number;
  todayXp: number;
  level: number;
  levelProgressPct: number;
  xpToNextLevel: number;
  todayPct: number;
  milestoneReached: 0 | 25 | 50 | 75 | 100;
  nextMilestone: 25 | 50 | 75 | 100 | null;
  streak: number;
  bestDayMinutes: number;
  bestDayDate: string | null;
  longestStreak: number;
}

export interface AssistantBrief {
  mode: 'night' | 'morning' | 'midday' | 'evening';
  title: string;
  headline: string;
  facts: string[];
  patternSuggestion: string | null;
  prompt: string;
}

export interface VoiceQuickLogDraft {
  subject: string | null;
  chapter: string;
  durationMin: number | null;
}

function focusBlocks(state: StudyOSState): ExecutionBlockDef[] {
  return getExecutionBlocks(state.settings).filter((b) => !b.isRecovery);
}

export function shortBlockTitle(block: ExecutionBlockDef): string {
  return block.title.split('·')[0]?.trim() || block.title;
}

function blockTargetMin(block: ExecutionBlockDef): number {
  return Math.max(0, Math.round(block.targetHours * 60));
}

function formatMin(minutes: number): string {
  const rounded = Math.max(0, Math.round(minutes));
  const hrs = Math.floor(rounded / 60);
  const mins = rounded % 60;
  if (hrs === 0) return `${mins}m`;
  if (mins === 0) return `${hrs}h`;
  return `${hrs}h ${mins}m`;
}

/**
 * What finishing a focus session will really log, and the one clear action
 * after it. Creditable minutes are floored exactly like saveTimerToBlock,
 * so the remaining target shown before finishing matches the log after it.
 * `creditableMin` may be supplied by the caller when a midnight split caps
 * the session; otherwise it is derived from the elapsed seconds.
 */
export function getFocusFinishPlan(
  state: StudyOSState,
  dateKey: string,
  blockId: string,
  sessionSec: number,
  creditableMinOverride?: number
): FocusFinishPlan | null {
  const blocks = getExecutionBlocks(state.settings);
  const block = blocks.find((b) => b.id === blockId);
  if (!block) return null;

  const dayLog = state.dailyLogs[dateKey];
  const log = getBlockLog(dayLog, block.id);
  const creditableMin = Math.max(
    0,
    Math.floor(creditableMinOverride ?? timerMinutesFloor(sessionSec))
  );
  const loggedBeforeMin = Math.max(0, Math.round(log.minutesLogged || 0));
  const loggedAfterMin = loggedBeforeMin + creditableMin;
  const targetMin = blockTargetMin(block);
  const remainingMin = Math.max(0, targetMin - loggedAfterMin);
  const overTargetMin = Math.max(0, loggedAfterMin - targetMin);
  const targetReached = targetMin > 0 && loggedAfterMin >= targetMin;
  const blockCompleted = Boolean(log.completed);
  const short = shortBlockTitle(block);

  const nextBlock =
    blocks.find(
      (b) =>
        b.id !== block.id &&
        !b.isRecovery &&
        !(dayLog && getBlockLog(dayLog, b.id).completed)
    ) ?? null;
  const nextBlockRemainingMin = nextBlock
    ? Math.max(
        0,
        blockTargetMin(nextBlock) -
          Math.max(0, Math.round(getBlockLog(dayLog, nextBlock.id).minutesLogged || 0))
      )
    : null;

  let action: FocusFinishActionKind;
  let nextActionLabel: string;
  let nextActionDetail: string;
  if (!blockCompleted && remainingMin > 0) {
    action = 'continue-block';
    nextActionLabel = `Continue ${short} · ${formatMin(remainingMin)} left`;
    nextActionDetail =
      creditableMin === 0
        ? `Nothing is logged yet — a session under 1 minute adds no minutes. ${short} still has ${formatMin(remainingMin)} of its ${formatMin(targetMin)} target left.`
        : `Logging ${formatMin(creditableMin)} leaves ${formatMin(remainingMin)} of the ${formatMin(targetMin)} target. The block stays open until you mark it complete.`;
  } else if (!blockCompleted && targetReached && nextBlock) {
    action = 'mark-complete-and-start-next';
    nextActionLabel = `Mark ${short} complete, start ${shortBlockTitle(nextBlock)}`;
    nextActionDetail =
      overTargetMin > 0
        ? `${short} reaches ${formatMin(loggedAfterMin)} — ${formatMin(overTargetMin)} over its ${formatMin(targetMin)} target. It is not marked complete until you confirm. Next, ${shortBlockTitle(nextBlock)} has ${formatMin(nextBlockRemainingMin ?? 0)} left.`
        : `${short} reaches its ${formatMin(targetMin)} target. It is not marked complete until you confirm. Next, ${shortBlockTitle(nextBlock)} has ${formatMin(nextBlockRemainingMin ?? 0)} left.`;
  } else if (!blockCompleted && targetReached) {
    action = 'mark-complete';
    nextActionLabel = `Mark ${short} complete`;
    nextActionDetail =
      overTargetMin > 0
        ? `${short} reaches ${formatMin(loggedAfterMin)} — ${formatMin(overTargetMin)} over its ${formatMin(targetMin)} target. Confirm completion to close the block; logging alone does not mark it complete.`
        : `${short} reaches its ${formatMin(targetMin)} target. Confirm completion to close the block; logging alone does not mark it complete.`;
  } else if (nextBlock) {
    action = 'start-next';
    nextActionLabel = `Start ${shortBlockTitle(nextBlock)} · ${formatMin(nextBlockRemainingMin ?? 0)} left`;
    nextActionDetail = blockCompleted
      ? `${short} is already marked complete at ${formatMin(loggedAfterMin)} of ${formatMin(targetMin)}. The next open block is ${shortBlockTitle(nextBlock)}.`
      : `The next open block is ${shortBlockTitle(nextBlock)}, with ${formatMin(nextBlockRemainingMin ?? 0)} of its target left.`;
  } else {
    action = 'review-day';
    nextActionLabel = 'Review today';
    nextActionDetail = blockCompleted
      ? `${short} is marked complete at ${formatMin(loggedAfterMin)} of ${formatMin(targetMin)} and no focus blocks remain open. Review the day before planning more.`
      : 'No focus blocks remain open. Review the day before planning more.';
  }

  return {
    dateKey,
    block,
    creditableMin,
    loggedBeforeMin,
    loggedAfterMin,
    targetMin,
    remainingMin,
    overTargetMin,
    targetReached,
    blockCompleted,
    nextBlock,
    nextBlockRemainingMin,
    action,
    nextActionLabel,
    nextActionDetail,
  };
}

/**
 * Per-habit streak state from real habit logs only, as of today.
 * Rest / planned-recharge days bridge a streak without counting as done;
 * a miss or an unmarked past day ends it. Future marks are ignored, and
 * the only recovery offered is doing the habit today — past days are
 * never backfilled and no bonus XP is attached to recovery.
 */
export function getHabitStreakRecovery(
  state: StudyOSState,
  todayKey: string
): HabitStreakRecovery[] {
  const habits = state.habits ?? [];
  const habitLogs = state.habitLogs ?? {};
  const recharge = new Set(state.rechargeDates ?? []);

  return habits.map((habit) => {
    const markOn = (dateKey: string): HabitMark | undefined =>
      habitLogs[dateKey]?.[habit.id];
    const isRestDay = (dateKey: string): boolean => {
      const mark = markOn(dateKey);
      return mark === 'rest' || (mark === undefined && recharge.has(dateKey));
    };
    // Done days in the chain ending at endKey, walking back over rest days.
    const chainFrom = (endKey: string): number => {
      let count = 0;
      let cursor = endKey;
      for (let i = 0; i < 370; i += 1) {
        if (markOn(cursor) === 'done') count += 1;
        else if (!isRestDay(cursor)) break;
        cursor = shiftDateKey(cursor, -1);
      }
      return count;
    };
    const lastDoneDate =
      Object.keys(habitLogs)
        .filter((date) => date <= todayKey && markOn(date) === 'done')
        .sort()
        .at(-1) ?? null;
    const todayMark = markOn(todayKey);
    const yesterdayKey = shiftDateKey(todayKey, -1);
    const base = { habitId: habit.id, label: habit.label, lastDoneDate, todayMark };

    if (todayMark === 'done') {
      const streak = chainFrom(todayKey);
      return {
        ...base,
        status: 'done-today' as const,
        streak,
        previousStreak: 0,
        canMarkDoneToday: false,
        headline: `${streak}-day streak`,
        detail: 'Done today, from your real check-in.',
      };
    }

    if (isRestDay(todayKey)) {
      const streak = chainFrom(yesterdayKey);
      return {
        ...base,
        status: 'rest-today' as const,
        streak,
        previousStreak: 0,
        canMarkDoneToday: false,
        headline:
          streak > 0 ? `${streak}-day streak · rest today` : 'Rest today',
        detail:
          streak > 0
            ? 'Planned rest bridges the streak without adding a done day.'
            : 'Planned rest today. The next done day starts the streak.',
      };
    }

    if (todayMark === undefined) {
      const streak = chainFrom(yesterdayKey);
      if (streak > 0) {
        return {
          ...base,
          status: 'at-risk' as const,
          streak,
          previousStreak: 0,
          canMarkDoneToday: true,
          headline: `${streak}-day streak to protect`,
          detail: `Not marked yet today. Do it today and mark it done to reach ${streak + 1} days; past days stay exactly as logged.`,
        };
      }
    }

    // Today is marked miss, or the chain already ended before today.
    const previousStreak = lastDoneDate ? chainFrom(lastDoneDate) : 0;
    if (previousStreak > 0) {
      return {
        ...base,
        status: 'restart' as const,
        streak: 0,
        previousStreak,
        canMarkDoneToday: true,
        headline: 'Restart today',
        detail:
          todayMark === 'miss'
            ? `Marked as a reset today. Your last run was ${previousStreak} day${previousStreak === 1 ? '' : 's'}. If you do it later today, update today's mark — earlier days will not be changed.`
            : `Your last run was ${previousStreak} day${previousStreak === 1 ? '' : 's'}, last done ${lastDoneDate}. Today can be day 1 of a new run; the gap is not backfilled.`,
      };
    }
    return {
      ...base,
      status: 'new' as const,
      streak: 0,
      previousStreak: 0,
      canMarkDoneToday: true,
      headline: 'Start a streak today',
      detail:
        todayMark === 'miss'
          ? 'Marked as a reset today. If you do it later today, update today’s mark.'
          : 'No done days logged yet. Mark today only after you do it.',
    };
  });
}

export function dayStudyMinutes(state: StudyOSState, dateKey: string): number {
  const log = state.dailyLogs[dateKey];
  if (!log) return 0;
  return computeDayTotals(
    log,
    state.settings.workspace.blockTracks,
    getExecutionBlocks(state.settings)
  ).totalStudyMin;
}

export function isMeaningfullyActive(state: StudyOSState, dateKey: string): boolean {
  const log = state.dailyLogs[dateKey];
  const habitDone = Object.values(state.habitLogs?.[dateKey] ?? {}).some(
    (mark) => mark === 'done'
  );
  if (habitDone) return true;
  if (!log) return false;
  if (dayStudyMinutes(state, dateKey) > 0) return true;
  if ((log.pwLectures?.length ?? 0) > 0) return true;
  return Object.values(log.blocks ?? {}).some(
    (block) => block.completed || block.minutesLogged > 0
  );
}

function activeDates(state: StudyOSState, throughDate: string): string[] {
  const dates = new Set<string>([
    ...Object.keys(state.dailyLogs),
    ...Object.keys(state.habitLogs ?? {}),
  ]);
  return [...dates]
    .filter((date) => date <= throughDate && isMeaningfullyActive(state, date))
    .sort();
}

export function getComebackSummary(
  state: StudyOSState,
  todayKey: string
): ComebackSummary {
  const dates = activeDates(state, todayKey);
  const activeToday = dates.includes(todayKey);
  const previous = [...dates].reverse().find((date) => date < todayKey) ?? null;
  const gap = previous ? daysBetween(previous, todayKey) : null;
  const missedDays = gap === null ? 0 : Math.max(0, gap - 1);

  let comebackCount = 0;
  for (let i = 1; i < dates.length; i += 1) {
    const between = daysBetween(dates[i - 1], dates[i]);
    if (between !== null && between >= 3) comebackCount += 1;
  }
  const currentIsComeback = missedDays >= 1 && previous !== null;
  // Only completed returns count toward the recorded total/XP. A user who
  // has not restarted yet sees the opportunity, not a reward already earned.

  const todayLog = state.dailyLogs[todayKey];
  // Smallest restart = least remaining work today, not merely the smallest
  // target: a nearly-finished block is an easier honest restart than a
  // short block nobody has touched. Blocks already at target need a
  // completion confirmation, not a 2-minute timer, so they are excluded.
  const openBlocks = focusBlocks(state)
    .map((block, index) => {
      const log = getBlockLog(todayLog, block.id);
      const targetMin = blockTargetMin(block);
      const loggedMin = Math.max(0, Math.round(log.minutesLogged || 0));
      return {
        block,
        index,
        targetMin,
        loggedMin,
        remainingMin: Math.max(0, targetMin - loggedMin),
        completed: Boolean(log.completed),
      };
    })
    .filter((entry) => !entry.completed);
  const restartEntry =
    openBlocks
      .filter((entry) => entry.remainingMin > 0)
      .sort(
        (a, b) =>
          a.remainingMin - b.remainingMin ||
          a.targetMin - b.targetMin ||
          a.index - b.index
      )[0] ?? null;
  const smallestBlock = restartEntry?.block ?? null;
  const restartStep: ComebackRestartStep | null = restartEntry
    ? {
        block: restartEntry.block,
        minutes: 2,
        targetMin: restartEntry.targetMin,
        loggedMin: restartEntry.loggedMin,
        remainingMin: restartEntry.remainingMin,
        label: `2 minutes on ${shortBlockTitle(restartEntry.block)}`,
        detail:
          `${shortBlockTitle(restartEntry.block)} has ${formatMin(restartEntry.remainingMin)} left ` +
          `of its ${formatMin(restartEntry.targetMin)} target today. Start with 2 minutes, ` +
          'then choose to continue or stop — the full target stays visible either way.',
      }
    : null;

  const streak = computeStreak(
    state.dailyLogs,
    todayKey,
    state.settings.mvdTasks.map((task) => task.id),
    state.settings.streakMinStudyMin,
    state.settings.workspace.blockTracks,
    getExecutionBlocks(state.settings)
  );
  const returnedToday = currentIsComeback && activeToday;
  // No score for a return that has not happened yet.
  const comebackScore = Math.min(
    100,
    comebackCount * 20 + Math.min(30, streak * 5) + (returnedToday ? 10 : 0)
  );

  return {
    relevant: currentIsComeback,
    returnedToday,
    lastActiveDate: previous,
    missedDays,
    comebackCount,
    comebackScore,
    smallestBlock,
    restartStep,
    openBlockCount: openBlocks.filter((entry) => entry.remainingMin > 0).length,
    rebalancePrompt:
      `Welcome me back after a ${missedDays}-day gap and rebalance my remaining work realistically. ` +
      'Protect today’s visible target, choose the smallest useful first block, move or drop lower-value backlog, and preview any changes before applying them.',
  };
}

function xpForDay(state: StudyOSState, dateKey: string): number {
  const log = state.dailyLogs[dateKey];
  const minutes = dayStudyMinutes(state, dateKey);
  const completedBlocks = log
    ? Object.values(log.blocks ?? {}).filter((block) => block.completed).length
    : 0;
  const habitsDone = Object.values(state.habitLogs?.[dateKey] ?? {}).filter(
    (mark) => mark === 'done'
  ).length;
  const lectures = log?.pwLectures?.length ?? 0;
  const tasksDone = (state.scheduledTasks ?? []).filter(
    (task) => task.date === dateKey && task.done && !task.isRest
  ).length;
  return (
    Math.floor(minutes / 10) +
    completedBlocks * 25 +
    habitsDone * 5 +
    lectures * 10 +
    tasksDone * 15
  );
}

export function getRewardSummary(
  state: StudyOSState,
  todayKey: string
): RewardSummary {
  const dates = activeDates(state, todayKey);
  const comeback = getComebackSummary(state, todayKey);
  const reviewXp =
    state.errorLog.reduce((sum, entry) => sum + (entry.reviewCount ?? 0) * 10, 0) +
    (state.customGrillCards ?? []).reduce(
      (sum, card) => sum + (card.reviewCount ?? 0) * 8,
      0
    );
  const completionXp =
    (state.goals ?? []).filter((goal) => goal.done).length * 50 +
    state.chapters.filter((chapter) => chapter.status === 'Done').length * 40 +
    comeback.comebackCount * 30;
  const totalXp =
    dates.reduce((sum, date) => sum + xpForDay(state, date), 0) + reviewXp + completionXp;

  const level = Math.max(1, Math.floor(Math.sqrt(totalXp / 250)) + 1);
  const levelFloor = 250 * (level - 1) ** 2;
  const levelCeiling = 250 * level ** 2;
  const levelProgressPct =
    levelCeiling > levelFloor
      ? Math.min(100, Math.round(((totalXp - levelFloor) / (levelCeiling - levelFloor)) * 100))
      : 0;

  // Canonical plan counts, matching Overview/Today/Easy Start: study
  // minutes include extra/session time, target is focus blocks only.
  const planCounts = getDailyPlanCounts(state, todayKey);
  const todayPct = planCounts.pct;
  const milestoneReached = ([100, 75, 50, 25] as const).find(
    (milestone) => todayPct >= milestone
  ) ?? 0;
  const nextMilestone =
    ([25, 50, 75, 100] as const).find((milestone) => todayPct < milestone) ?? null;

  const streak = computeStreak(
    state.dailyLogs,
    todayKey,
    state.settings.mvdTasks.map((task) => task.id),
    state.settings.streakMinStudyMin,
    state.settings.workspace.blockTracks,
    getExecutionBlocks(state.settings)
  );

  let bestDayMinutes = 0;
  let bestDayDate: string | null = null;
  for (const date of dates) {
    const minutes = dayStudyMinutes(state, date);
    if (minutes > bestDayMinutes) {
      bestDayMinutes = minutes;
      bestDayDate = date;
    }
  }

  let longestStreak = 0;
  let running = 0;
  let previousDate: string | null = null;
  for (const date of dates) {
    const gap = previousDate ? daysBetween(previousDate, date) : null;
    running = gap === 1 ? running + 1 : 1;
    longestStreak = Math.max(longestStreak, running);
    previousDate = date;
  }

  return {
    totalXp,
    todayXp: xpForDay(state, todayKey),
    level,
    levelProgressPct,
    xpToNextLevel: Math.max(0, levelCeiling - totalXp),
    todayPct,
    milestoneReached,
    nextMilestone,
    streak,
    bestDayMinutes,
    bestDayDate,
    longestStreak,
  };
}

function patternSuggestion(state: StudyOSState, todayKey: string): string | null {
  const blocks = focusBlocks(state);
  let weakest: { title: string; rate: number; chances: number } | null = null;
  for (const block of blocks) {
    let chances = 0;
    let completed = 0;
    for (let offset = 1; offset <= 28; offset += 1) {
      const date = shiftDateKey(todayKey, -offset);
      const log = state.dailyLogs[date];
      if (!log || !isMeaningfullyActive(state, date)) continue;
      chances += 1;
      if (getBlockLog(log, block.id).completed) completed += 1;
    }
    if (chances < 5) continue;
    const rate = completed / chances;
    if (!weakest || rate < weakest.rate) {
      weakest = { title: block.title, rate, chances };
    }
  }
  if (!weakest || weakest.rate > 0.4) return null;
  const short = weakest.title.split('·')[0]?.trim() || weakest.title;
  return `${short} was completed on ${Math.round(weakest.rate * 100)}% of your last ${weakest.chances} active days. Try moving it earlier or shrinking its first step.`;
}

export interface HonestPaceDisplay {
  label: string;
  scoreLabel: string;
  /** True when no work is logged yet, so a numeric pace would mislead. */
  noWorkYet: boolean;
}

/**
 * A brand-new / untouched workspace has no pace yet. Showing "100/100"
 * for 0 progress reads as perfect performance, so callers display an
 * honest not-started label and no score until real work is logged.
 */
export function getHonestPaceDisplay(snapshot: {
  paceLabel: string;
  paceScore: number;
  metrics: {
    todayHoursDone: number;
    weekHoursDone: number;
    roadmapDone: number;
    dailyGoalsDone: number;
    weeklyGoalsDone: number;
    monthlyGoalsDone: number;
    streak: number;
  };
}): HonestPaceDisplay {
  const m = snapshot.metrics;
  const noWorkYet =
    m.todayHoursDone === 0 &&
    m.weekHoursDone === 0 &&
    m.roadmapDone === 0 &&
    m.dailyGoalsDone === 0 &&
    m.weeklyGoalsDone === 0 &&
    m.monthlyGoalsDone === 0 &&
    m.streak === 0;
  if (noWorkYet) {
    return {
      label: 'No work logged yet',
      scoreLabel: 'No pace score yet — log your first session',
      noWorkYet: true,
    };
  }
  return {
    label: snapshot.paceLabel,
    scoreLabel: `${snapshot.paceScore}/100`,
    noWorkYet: false,
  };
}

export function getAssistantBrief(
  state: StudyOSState,
  todayKey: string,
  hour: number
): AssistantBrief {
  const mode = hour < 5 ? 'night' : hour < 12 ? 'morning' : hour >= 17 ? 'evening' : 'midday';
  const blocks = focusBlocks(state);
  const log = state.dailyLogs[todayKey];
  // Same count source as Overview/Today so the brief cannot contradict them.
  const planCounts = getDailyPlanCounts(state, todayKey);
  const targetMin = planCounts.targetMin;
  const doneMin = planCounts.doneMin;
  const nextBlock =
    blocks.find((block) => !(log && getBlockLog(log, block.id).completed)) ?? null;
  const slippedBlocks = blocks.filter(
    (block) => !(log && getBlockLog(log, block.id).completed)
  );
  const dueMistake = state.errorLog
    .filter((entry) => entry.status === 'Revisit' && isReviewDue(entry, todayKey))
    .sort((a, b) => (a.reviewDueDate ?? '').localeCompare(b.reviewDueDate ?? ''))[0];
  const weakCounts = new Map<string, number>();
  for (const entry of state.errorLog) {
    if (entry.status === 'Revisit') {
      weakCounts.set(entry.subject, (weakCounts.get(entry.subject) ?? 0) + 1);
    }
  }
  for (const chapter of state.chapters) {
    if (chapter.status === 'Needs Practice') {
      weakCounts.set(chapter.subject, (weakCounts.get(chapter.subject) ?? 0) + 1);
    }
  }
  const weakSubject = [...weakCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const tomorrowKey = shiftDateKey(todayKey, 1);
  const tomorrowTask = (state.scheduledTasks ?? []).find(
    (task) => task.date === tomorrowKey && !task.done && !task.isRest
  );
  const pattern = patternSuggestion(state, todayKey);
  const hours = (minutes: number) => `${Math.round((minutes / 60) * 10) / 10}h`;

  if (mode === 'evening') {
    const facts = [
      `${hours(doneMin)} done of ${hours(targetMin)} target`,
      slippedBlocks.length
        ? `${slippedBlocks.length} focus block${slippedBlocks.length === 1 ? '' : 's'} still open`
        : 'All focus blocks complete',
      tomorrowTask
        ? `Tomorrow starts with ${tomorrowTask.title}`
        : nextBlock
          ? `Tomorrow can start with ${nextBlock.title.split('·')[0]?.trim()}`
          : 'Tomorrow is clear to plan',
    ];
    if (dueMistake) facts.push(`Review waiting: ${dueMistake.chapter || dueMistake.summary}`);
    return {
      mode,
      title: 'Evening wrap-up',
      headline:
        doneMin > 0
          ? 'Close the day with a clear next step.'
          : 'A small log now still makes tomorrow easier.',
      facts,
      patternSuggestion: pattern,
      prompt:
        `Give me an evening wrap-up from my real local data. I logged ${hours(doneMin)} of ${hours(targetMin)} today; ` +
        `${slippedBlocks.length} focus block(s) remain open. Tell me what was done, what slipped, and tomorrow’s first small step. ` +
        'Preview any changes before applying them.',
    };
  }

  const facts = [
    `${hours(targetMin)} target today`,
    nextBlock
      ? `First/next: ${nextBlock.title.split('·')[0]?.trim()}`
      : 'All focus blocks complete',
  ];
  if (weakSubject) facts.push(`Watch: ${weakSubject}`);
  if (dueMistake) facts.push(`Review: ${dueMistake.chapter || dueMistake.summary}`);
  return {
    mode,
    title: mode === 'night' ? 'Night brief' : mode === 'morning' ? 'Morning brief' : 'Midday check-in',
    headline:
      mode === 'night'
        ? doneMin > 0
          ? 'It’s late — wrap up, rest, and let today start clear.'
          : 'It’s late. Rest first; today’s target will be ready when you are.'
        : doneMin > 0
          ? 'You have momentum. Keep the next step obvious.'
          : 'Here is the shortest path into today.',
    facts,
    patternSuggestion: pattern,
    prompt:
      `Give me a ${mode === 'night' ? 'night brief' : mode === 'morning' ? 'morning brief' : 'midday check-in'} from my real local data. ` +
      `Today’s target is ${hours(targetMin)}, I have logged ${hours(doneMin)}, and my next block is ${nextBlock?.title ?? 'complete'}. ` +
      `${weakSubject ? `My current weak area looks like ${weakSubject}. ` : ''}` +
      `${dueMistake ? `A mistake review is due: ${dueMistake.chapter || dueMistake.summary}. ` : ''}` +
      'Give me one first small step and preview any changes before applying them.',
  };
}

export function parseVoiceQuickLog(
  transcript: string,
  subjects: string[]
): VoiceQuickLogDraft {
  const clean = transcript.replace(/\s+/g, ' ').trim();
  const lower = clean.toLowerCase();
  const subject =
    subjects.find((candidate) => lower.includes(candidate.toLowerCase())) ?? null;

  let durationMin: number | null = null;
  const hourMatch = lower.match(/(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h)\b/);
  const minuteMatch = lower.match(/(\d+)\s*(?:minutes?|mins?|min)\b/);
  if (hourMatch) durationMin = Math.round(Number(hourMatch[1]) * 60);
  if (minuteMatch) durationMin = (durationMin ?? 0) + Number(minuteMatch[1]);
  if (/\bhalf an hour\b/.test(lower)) durationMin = 30;
  if (/\ban hour\b/.test(lower) && durationMin === null) durationMin = 60;

  let chapter = clean
    .replace(/\b\d+(?:\.\d+)?\s*(?:hours?|hrs?|h|minutes?|mins?|min)\b/gi, ' ')
    .replace(/\b(?:half an hour|an hour|completed|complete|done|finished|studied|study|logged|log)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (subject) {
    chapter = chapter
      .replace(new RegExp(subject.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), ' ')
      .replace(/^[\s,.:-]+|[\s,.:-]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }
  return {
    subject,
    chapter: chapter || subject || '',
    durationMin:
      durationMin !== null && Number.isFinite(durationMin)
        ? Math.min(360, Math.max(5, durationMin))
        : null,
  };
}
