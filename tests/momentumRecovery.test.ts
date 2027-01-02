import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createDefaultState } from '../src/data/defaults';
import {
  getComebackSummary,
  getFocusFinishPlan,
  getHabitStreakRecovery,
} from '../src/utils/momentum';
import type { StudyOSState } from '../src/types/study';

const read = (path: string) => readFileSync(path, 'utf8');

function makeState(): StudyOSState {
  const state = createDefaultState();
  state.dailyLogs = {};
  state.habits = [];
  state.habitLogs = {};
  state.rechargeDates = [];
  state.settings.customBlocks = [
    {
      id: 'block1',
      title: 'Block 1 · Deep Work',
      subtitle: 'Main session',
      peosLabel: 'Prepare',
      targetHours: 2,
      track: 'main12',
    },
    {
      id: 'block2',
      title: 'Block 2 · Practice',
      subtitle: 'Short session',
      peosLabel: 'Evaluate',
      targetHours: 1,
      track: 'main12',
    },
    {
      id: 'gym',
      title: 'Break & Recharge',
      subtitle: 'Movement',
      peosLabel: 'Recharge',
      targetHours: 1,
      track: 'langPe',
      isRecovery: true,
    },
  ];
  return state;
}

function logDay(
  state: StudyOSState,
  date: string,
  blocks: Record<string, { completed: boolean; minutesLogged: number }>
) {
  state.dailyLogs[date] = {
    date,
    blocks: Object.fromEntries(
      Object.entries(blocks).map(([id, log]) => [
        id,
        { ...log, subject: '' as const, note: '' },
      ])
    ),
    mvdActive: false,
    mvdChecks: {},
    sundayChecks: {
      milestoneTest: false,
      errorLogReview: false,
      englishPe: false,
      weeklyBuffer: false,
    },
    techMinutesUsed: 0,
    pwLectures: [],
    extraStudyMinutes: { main12: 0, bridgeOrBacklog: 0, langPe: 0 },
  };
}

test('focus finish plan floors creditable minutes so remaining stays truthful', () => {
  const state = makeState();
  logDay(state, '2026-01-05', {
    block1: { completed: false, minutesLogged: 30 },
    block2: { completed: false, minutesLogged: 0 },
  });
  // 90 seconds logs 1 whole minute, not 1.5.
  const plan = getFocusFinishPlan(state, '2026-01-05', 'block1', 90);
  assert.equal(plan?.creditableMin, 1);
  assert.equal(plan?.loggedAfterMin, 31);
  assert.equal(plan?.remainingMin, 89);
  assert.equal(plan?.action, 'continue-block');
  assert.match(plan?.nextActionLabel ?? '', /Continue Block 1 · 1h 29m left/);

  const underMinute = getFocusFinishPlan(state, '2026-01-05', 'block1', 45);
  assert.equal(underMinute?.creditableMin, 0);
  assert.equal(underMinute?.remainingMin, 90);
  assert.match(underMinute?.nextActionDetail ?? '', /under 1 minute adds no minutes/);

  // A midnight-capped session credits only the capped minutes.
  const capped = getFocusFinishPlan(state, '2026-01-05', 'block1', 7200, 10);
  assert.equal(capped?.creditableMin, 10);
  assert.equal(capped?.remainingMin, 80);
});

test('focus finish plan names the next action at and over target without auto-completing', () => {
  const state = makeState();
  logDay(state, '2026-01-05', {
    block1: { completed: false, minutesLogged: 115 },
    block2: { completed: false, minutesLogged: 15 },
  });
  const plan = getFocusFinishPlan(state, '2026-01-05', 'block1', 600);
  assert.equal(plan?.loggedAfterMin, 125);
  assert.equal(plan?.remainingMin, 0);
  assert.equal(plan?.overTargetMin, 5);
  assert.equal(plan?.blockCompleted, false, 'logging never marks complete');
  assert.equal(plan?.action, 'mark-complete-and-start-next');
  assert.match(plan?.nextActionLabel ?? '', /Mark Block 1 complete, start Block 2/);
  assert.equal(plan?.nextBlockRemainingMin, 45);

  logDay(state, '2026-01-05', {
    block1: { completed: true, minutesLogged: 60 },
    block2: { completed: true, minutesLogged: 60 },
  });
  const done = getFocusFinishPlan(state, '2026-01-05', 'block1', 0);
  assert.equal(done?.action, 'review-day');
  assert.equal(done?.nextBlock, null, 'recovery block is not a focus next step');
  assert.match(done?.nextActionDetail ?? '', /marked complete at 1h of 2h/);
});

test('comeback restart step is the least remaining work, named with its full target', () => {
  const state = makeState();
  logDay(state, '2026-01-01', {
    block1: { completed: true, minutesLogged: 120 },
    block2: { completed: false, minutesLogged: 0 },
  });
  // Today: Block 1 (2h target) has only 10m left; Block 2 (1h) is untouched.
  // The smallest honest restart is Block 1, despite its larger target.
  logDay(state, '2026-01-05', {
    block1: { completed: false, minutesLogged: 110 },
    block2: { completed: false, minutesLogged: 0 },
  });
  const summary = getComebackSummary(state, '2026-01-05');
  assert.equal(summary.relevant, true);
  assert.equal(summary.restartStep?.block.id, 'block1');
  assert.equal(summary.smallestBlock?.id, 'block1');
  assert.equal(summary.restartStep?.minutes, 2);
  assert.equal(summary.restartStep?.remainingMin, 10);
  assert.match(summary.restartStep?.label ?? '', /2 minutes on Block 1/);
  assert.match(summary.restartStep?.detail ?? '', /10m left of its 2h target/);
  assert.match(summary.restartStep?.detail ?? '', /full target stays visible/);
});

test('comeback score is not earned before the return happens', () => {
  const state = makeState();
  logDay(state, '2026-01-01', {
    block1: { completed: true, minutesLogged: 120 },
    block2: { completed: false, minutesLogged: 0 },
  });
  const notYet = getComebackSummary(state, '2026-01-05');
  assert.equal(notYet.relevant, true);
  assert.equal(notYet.returnedToday, false);
  assert.equal(notYet.comebackCount, 0);
  assert.equal(notYet.comebackScore, 0, 'no points for a return not yet made');
  assert.ok(notYet.restartStep, 'the restart step is still offered');

  logDay(state, '2026-01-05', {
    block1: { completed: false, minutesLogged: 5 },
    block2: { completed: false, minutesLogged: 0 },
  });
  const returned = getComebackSummary(state, '2026-01-05');
  assert.equal(returned.returnedToday, true);
  assert.ok(returned.comebackScore > 0);
});

test('comeback offers no restart timer when blocks are only awaiting completion', () => {
  const state = makeState();
  logDay(state, '2026-01-01', {
    block1: { completed: true, minutesLogged: 120 },
    block2: { completed: false, minutesLogged: 0 },
  });
  logDay(state, '2026-01-05', {
    block1: { completed: false, minutesLogged: 120 },
    block2: { completed: true, minutesLogged: 60 },
  });
  const summary = getComebackSummary(state, '2026-01-05');
  assert.equal(summary.restartStep, null);
  assert.equal(summary.openBlockCount, 0);
});

test('habit streak at risk counts real done days and bridges planned rest', () => {
  const state = makeState();
  state.habits = [{ id: 'h1', label: 'Review' }];
  state.habitLogs = {
    '2026-01-01': { h1: 'done' },
    '2026-01-02': { h1: 'rest' },
    '2026-01-03': { h1: 'done' },
    '2026-01-04': { h1: 'done' },
    // A future mark must not inflate today's streak.
    '2026-01-06': { h1: 'done' },
  };
  const [entry] = getHabitStreakRecovery(state, '2026-01-05');
  assert.equal(entry.status, 'at-risk');
  assert.equal(entry.streak, 3, 'rest bridges but does not count as done');
  assert.equal(entry.canMarkDoneToday, true);
  assert.match(entry.headline, /3-day streak to protect/);
  assert.match(entry.detail, /reach 4 days/);
  assert.match(entry.detail, /past days stay exactly as logged/);
});

test('habit recovery after a gap restarts at day 1 and never backfills', () => {
  const state = makeState();
  state.habits = [
    { id: 'h1', label: 'Review' },
    { id: 'h2', label: 'Walk' },
    { id: 'h3', label: 'Read' },
  ];
  state.habitLogs = {
    '2026-01-01': { h1: 'done', h2: 'done' },
    '2026-01-02': { h1: 'done', h2: 'done' },
    '2026-01-03': { h2: 'miss' },
    '2026-01-05': { h2: 'miss' },
  };
  const [gap, missedToday, fresh] = getHabitStreakRecovery(state, '2026-01-05');
  assert.equal(gap.status, 'restart');
  assert.equal(gap.streak, 0);
  assert.equal(gap.previousStreak, 2);
  assert.equal(gap.lastDoneDate, '2026-01-02');
  assert.match(gap.detail, /day 1 of a new run; the gap is not backfilled/);

  assert.equal(missedToday.status, 'restart');
  assert.equal(missedToday.previousStreak, 2);
  assert.match(missedToday.detail, /update today's mark/);
  assert.match(missedToday.detail, /earlier days will not be changed/);

  assert.equal(fresh.status, 'new');
  assert.match(fresh.detail, /Mark today only after you do it/);
});

test('habit rest today protects the streak without adding a done day', () => {
  const state = makeState();
  state.habits = [{ id: 'h1', label: 'Review' }];
  state.habitLogs = {
    '2026-01-03': { h1: 'done' },
    '2026-01-04': { h1: 'done' },
  };
  state.rechargeDates = ['2026-01-05'];
  const [entry] = getHabitStreakRecovery(state, '2026-01-05');
  assert.equal(entry.status, 'rest-today');
  assert.equal(entry.streak, 2);
  assert.equal(entry.canMarkDoneToday, false);
  assert.match(entry.detail, /without adding a done day/);

  state.habitLogs['2026-01-05'] = { h1: 'done' };
  const [done] = getHabitStreakRecovery(state, '2026-01-05');
  assert.equal(done.status, 'done-today');
  assert.equal(done.streak, 3);
});

test('focus, comeback and habit recovery UI stay truthful and shame-free', () => {
  const focus = read('src/components/FocusModeOverlay.tsx');
  assert.match(focus, /After you finish:/);
  assert.match(focus, /Next action:/);
  assert.match(focus, /setFinishedPlan\(plan\)/);
  assert.match(focus, /splitTimerAtMidnight/);
  assert.match(focus, /does not mark the block complete/);
  assert.match(focus, /nothing to log yet/);

  const momentum = read('src/components/MomentumHub.tsx');
  assert.match(momentum, /Smallest restart:/);
  assert.match(momentum, /Start \$\{comeback\.restartStep\.label\}/);
  assert.match(momentum, /Nothing to repay/);
  assert.doesNotMatch(momentum, /missed days|catch-up marathon/i);

  const habits = read('src/components/HabitChecklistPanel.tsx');
  assert.match(habits, /Streak recovery — today/);
  assert.match(habits, /I did it today/);
  assert.match(habits, /setHabitMark\(todayKey, entry\.habitId, 'done'\)/);
  assert.match(habits, /past days are never backfilled/);
  assert.match(habits, /no bonus XP/);
  // Bulk-done can only claim today, never a browsed past/future date.
  assert.match(habits, /selectedDate === todayKey/);
  assert.match(habits, /All ✓ today/);

  for (const source of [focus, momentum, habits]) {
    assert.doesNotMatch(
      source,
      /\b(failed|fell behind|broken streak|you should have)\b/i
    );
  }
});

test('habits cannot be pre-marked for future dates', () => {
  const context = read('src/context/StudyContext.tsx');
  assert.match(context, /cycleHabitMark[\s\S]*?dateKey > getTodayKey\(\)/);
  assert.match(context, /setHabitMark[\s\S]*?dateKey > getTodayKey\(\)/);
});
