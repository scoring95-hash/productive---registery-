import type {
  DailyLog,
  ExecutionBlockDef,
  StudyOSState,
} from '../types/study';
import {
  computeDayTotals,
  createEmptyDailyLog,
  getBlockLog,
  getExecutionBlocks,
} from './storage';

/**
 * Single source of truth for the plan/block/task counts shown on Overview
 * and Today (Easy Start, Momentum brief/rewards, Next Best Action, and the
 * Today's Plan header all read from here so they cannot contradict each
 * other).
 *
 * Canonical definitions:
 * - "Focus blocks" are execution blocks that are not recovery/break blocks.
 *   Recovery blocks are counted separately and never inflate or deflate the
 *   focus-block denominator.
 * - "Tasks" are scheduled tasks for the date that are not rest slots. Rest
 *   slots are counted separately and are never reported as completed tasks.
 * - Study minutes are computeDayTotals().totalStudyMin: focus-block minutes
 *   plus extra study minutes and logged sessions/lectures, excluding
 *   recovery minutes. The target is the sum of focus-block target hours.
 */
export interface DailyPlanCounts {
  dateKey: string;
  /** All execution blocks for the day, focus + recovery, in plan order. */
  blocks: ExecutionBlockDef[];
  focusBlocks: ExecutionBlockDef[];
  recoveryBlocks: ExecutionBlockDef[];
  /** Focus + recovery blocks completed / total (the Today block list). */
  blocksDone: number;
  blocksTotal: number;
  focusDone: number;
  focusTotal: number;
  focusLeft: number;
  recoveryDone: number;
  recoveryTotal: number;
  /** Scheduled tasks for the date, excluding rest slots. */
  tasksDone: number;
  tasksTotal: number;
  tasksLeft: number;
  /** Planned rest slots for the date (never counted as tasks). */
  restTasks: number;
  /** Canonical study minutes done (see definitions above). */
  doneMin: number;
  /** Minutes logged on focus blocks only (subset of doneMin). */
  focusBlockMin: number;
  /** Focus target in minutes. */
  targetMin: number;
  remainingMin: number;
  /** doneMin / targetMin as a capped 0-100 percentage. */
  pct: number;
  /** First unfinished focus block, if any. */
  nextFocusBlock: ExecutionBlockDef | null;
}

type PlanCountState = Pick<StudyOSState, 'settings' | 'dailyLogs' | 'scheduledTasks'>;

export function getDailyPlanCounts(
  state: PlanCountState,
  dateKey: string,
  logOverride?: DailyLog
): DailyPlanCounts {
  const blocks = getExecutionBlocks(state.settings);
  const focusBlocks = blocks.filter((b) => !b.isRecovery);
  const recoveryBlocks = blocks.filter((b) => b.isRecovery);
  const log = logOverride ?? state.dailyLogs[dateKey] ?? createEmptyDailyLog(dateKey);

  const countDone = (list: ExecutionBlockDef[]) =>
    list.filter((b) => getBlockLog(log, b.id).completed).length;

  const focusDone = countDone(focusBlocks);
  const recoveryDone = countDone(recoveryBlocks);

  const dateTasks = (state.scheduledTasks ?? []).filter((t) => t.date === dateKey);
  const realTasks = dateTasks.filter((t) => !t.isRest);
  const tasksDone = realTasks.filter((t) => t.done).length;

  const doneMin = computeDayTotals(
    log,
    state.settings.workspace.blockTracks,
    blocks
  ).totalStudyMin;
  const focusBlockMin = focusBlocks.reduce(
    (sum, b) => sum + getBlockLog(log, b.id).minutesLogged,
    0
  );
  const targetMin = focusBlocks.reduce((sum, b) => sum + b.targetHours * 60, 0);

  return {
    dateKey,
    blocks,
    focusBlocks,
    recoveryBlocks,
    blocksDone: focusDone + recoveryDone,
    blocksTotal: blocks.length,
    focusDone,
    focusTotal: focusBlocks.length,
    focusLeft: Math.max(0, focusBlocks.length - focusDone),
    recoveryDone,
    recoveryTotal: recoveryBlocks.length,
    tasksDone,
    tasksTotal: realTasks.length,
    tasksLeft: Math.max(0, realTasks.length - tasksDone),
    restTasks: dateTasks.length - realTasks.length,
    doneMin,
    focusBlockMin,
    targetMin,
    remainingMin: Math.max(0, targetMin - doneMin),
    pct: targetMin > 0 ? Math.min(100, Math.round((doneMin / targetMin) * 100)) : 0,
    nextFocusBlock:
      focusBlocks.find((b) => !getBlockLog(log, b.id).completed) ?? null,
  };
}
