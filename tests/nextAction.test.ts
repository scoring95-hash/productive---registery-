import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createDefaultState } from '../src/data/defaults';
import { getNextBestAction, rankNextActions } from '../src/utils/nextAction';
import type { StudyOSState } from '../src/types/study';

const DATE = '2026-01-05';

function baseState(): StudyOSState {
  const state = createDefaultState();
  state.dailyLogs = {};
  return state;
}

function twoBlockState(block1Done: boolean, block2Done: boolean): StudyOSState {
  const state = baseState();
  state.settings.customBlocks = [
    {
      id: 'focus1',
      title: 'Block 1 · Deep Work',
      subtitle: '',
      peosLabel: 'Prepare',
      targetHours: 2,
      track: 'main12',
    },
    {
      id: 'break1',
      title: 'Break & Recharge',
      subtitle: '',
      peosLabel: 'Sustain',
      targetHours: 1,
      track: 'langPe',
      isRecovery: true,
    },
    {
      id: 'focus2',
      title: 'Block 2 · Practice',
      subtitle: '',
      peosLabel: 'Evaluate',
      targetHours: 1,
      track: 'main12',
    },
  ];
  state.dailyLogs = {
    [DATE]: {
      date: DATE,
      blocks: {
        focus1: { completed: block1Done, minutesLogged: block1Done ? 60 : 0, subject: '', note: '' },
        break1: { completed: false, minutesLogged: 0, subject: '', note: '' },
        focus2: { completed: block2Done, minutesLogged: block2Done ? 60 : 0, subject: '', note: '' },
      },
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
    },
  };
  return state;
}

test('all-done is reported accurately instead of suggesting Block 1 again', () => {
  const state = twoBlockState(true, true);
  state.scheduledTasks = [
    { id: 't1', date: DATE, slot: 'Morning', title: 'Finished task', done: true },
  ];
  state.chapters = [
    {
      id: 'c1',
      subject: 'Physics',
      classLevel: 12,
      title: 'Optics',
      status: 'Done',
      isBridge: false,
      highRoi: true,
    },
  ];
  state.goals = [
    {
      id: 'g1',
      horizon: 'daily',
      title: 'Finished goal',
      dueDate: DATE,
      done: true,
      createdAt: '2026-01-01T00:00:00.000Z',
    },
  ];

  const summary = getNextBestAction(state, DATE);
  assert.equal(summary.action.kind, 'all-done');
  assert.match(summary.action.title, /All done/);
  assert.match(summary.action.detail, /2\/2 focus blocks done/);
  assert.match(summary.action.detail, /1\/1 tasks done/);
  assert.doesNotMatch(summary.action.title, /Block 1/);
  assert.doesNotMatch(summary.action.assistantPrompt, /Start Block|plan Block 1/);
  assert.deepEqual(summary.alternatives, []);
  assert.equal(summary.tasksToday, 1);
  assert.equal(summary.tasksDoneToday, 1);
});

test('focus-block fallback names the real next unfinished block', () => {
  const state = twoBlockState(true, false);
  state.scheduledTasks = [
    { id: 't1', date: DATE, slot: 'Morning', title: 'Finished task', done: true },
  ];

  const summary = getNextBestAction(state, DATE);
  assert.equal(summary.action.kind, 'focus-block');
  assert.equal(summary.action.entityId, 'focus2');
  assert.match(summary.action.title, /Block 2/);
  assert.doesNotMatch(summary.action.title, /Block 1/);
  assert.match(summary.action.assistantPrompt, /Block 2/);
});

test('a layout with only recovery blocks never invents a focus block', () => {
  const state = baseState();
  state.settings.customBlocks = [
    {
      id: 'break1',
      title: 'Break & Recharge',
      subtitle: '',
      peosLabel: 'Sustain',
      targetHours: 1,
      track: 'langPe',
      isRecovery: true,
    },
  ];
  state.chapters = [
    {
      id: 'c1',
      subject: 'Physics',
      classLevel: 12,
      title: 'Optics',
      status: 'Done',
      isBridge: false,
      highRoi: false,
    },
  ];

  const summary = getNextBestAction(state, DATE);
  assert.equal(summary.action.kind, 'all-done');
  assert.doesNotMatch(summary.action.title, /Block/);
});

test('completed entities are never suggested', () => {
  const state = twoBlockState(true, true);
  state.scheduledTasks = [
    { id: 't1', date: '2026-01-01', slot: 'Morning', title: 'Done overdue', done: true },
  ];
  state.tests = [
    {
      id: 'test1',
      title: 'Done test',
      type: 'Mock',
      scope: 'Optics',
      originalDate: DATE,
      scheduledDate: DATE,
      rescheduleCount: 0,
      status: 'Completed',
    },
  ];
  state.errorLog = [
    {
      id: 'e1',
      date: '2026-01-01',
      subject: 'Physics',
      chapter: 'Optics',
      summary: 'Sign error',
      mistakeType: 'Careless',
      takeaway: 'Check signs',
      status: 'Resolved',
      reviewDueDate: '2026-01-02',
    },
  ];
  state.chapters = [
    {
      id: 'c1',
      subject: 'Physics',
      classLevel: 12,
      title: 'Done topic',
      status: 'Done',
      isBridge: false,
      highRoi: true,
    },
  ];

  assert.deepEqual(rankNextActions(state, DATE), []);
  const summary = getNextBestAction(state, DATE);
  assert.equal(summary.action.kind, 'all-done');
  assert.doesNotMatch(
    `${summary.action.title} ${summary.action.detail}`,
    /Done overdue|Done test|Done topic/
  );
});

test('same-title tasks stay distinct and the most overdue wins', () => {
  const state = baseState();
  // Both far past the score cap and listed newest-first: only the due
  // date (not title or array order) can pick the right one.
  state.scheduledTasks = [
    { id: 'newer', date: '2025-12-20', slot: 'Morning', title: 'Revision', done: false },
    { id: 'older', date: '2025-12-01', slot: 'Morning', title: 'Revision', done: false },
  ];

  const ranked = rankNextActions(state, DATE);
  assert.equal(ranked.length, 2);
  assert.equal(ranked[0].entityId, 'older');
  assert.equal(ranked[1].entityId, 'newer');
  assert.match(ranked[0].assistantPrompt, /2025-12-01/);
});

test("today's tasks follow plan order, not alphabetical order", () => {
  const state = baseState();
  state.scheduledTasks = [
    { id: 'first', date: DATE, slot: 'Morning', title: 'Zebra drills', done: false },
    { id: 'second', date: DATE, slot: 'Evening', title: 'Algebra set', done: false },
  ];

  const ranked = rankNextActions(state, DATE);
  assert.equal(ranked[0].entityId, 'first');
  assert.equal(ranked[1].entityId, 'second');
});

test('the most overdue recall card is suggested first', () => {
  const state = baseState();
  state.customGrillCards = [
    {
      id: 'card-newer',
      subject: 'Chemistry',
      chapter: 'Thermodynamics',
      level: 'Core',
      question: 'First law?',
      answer: 'Energy is conserved',
      reviewDueDate: '2026-01-04',
    },
    {
      id: 'card-older',
      subject: 'Physics',
      chapter: 'Optics',
      level: 'Core',
      question: 'Lens formula?',
      answer: '1/f = 1/v - 1/u',
      reviewDueDate: '2026-01-01',
    },
  ];

  const ranked = rankNextActions(state, DATE);
  assert.equal(ranked[0].kind, 'card-review');
  assert.equal(ranked[0].entityId, 'card-older');
  assert.match(ranked[0].title, /Optics/);
});

test('an open backlog topic is named instead of a generic block', () => {
  const state = baseState();
  state.chapters = [
    {
      id: 'done',
      subject: 'Physics',
      classLevel: 12,
      title: 'Finished topic',
      status: 'Done',
      isBridge: false,
      highRoi: true,
    },
    {
      id: 'backlog',
      subject: 'Chemistry',
      classLevel: 12,
      title: 'Electrochemistry',
      status: 'Backlog',
      isBridge: false,
      highRoi: false,
    },
  ];

  const summary = getNextBestAction(state, DATE);
  assert.equal(summary.action.kind, 'chapter');
  assert.equal(summary.action.entityId, 'backlog');
  assert.equal(summary.action.title, 'Electrochemistry');
});

test('all-done with future work points ahead without pulling it into today', () => {
  const state = twoBlockState(true, true);
  state.scheduledTasks = [
    { id: 't1', date: DATE, slot: 'Morning', title: 'Finished task', done: true },
    { id: 't2', date: '2026-01-06', slot: 'Morning', title: 'Tomorrow task', done: false },
  ];

  const summary = getNextBestAction(state, DATE);
  assert.equal(summary.action.kind, 'all-done');
  assert.match(summary.action.detail, /next up tomorrow: "Tomorrow task"/);
  assert.doesNotMatch(summary.action.title, /Tomorrow task/);
});

test('a recharge day with nothing due does not suggest a focus block', () => {
  const state = twoBlockState(false, false);
  state.rechargeDates = [DATE];
  state.scheduledTasks = [
    { id: 't1', date: '2026-01-06', slot: 'Morning', title: 'Tomorrow task', done: false },
  ];

  const summary = getNextBestAction(state, DATE);
  assert.equal(summary.action.kind, 'all-done');
  assert.match(summary.action.title, /Recharge day/);
  assert.doesNotMatch(summary.action.detail, /focus blocks done/);
});

test('card uses shared plan counts and never restarts a completed block', () => {
  const card = readFileSync('src/components/NextBestActionCard.tsx', 'utf8');
  // Shared plan-count source preserved, and it now also supplies the
  // next block.
  assert.match(card, /getDailyPlanCounts\(state, selectedDate, dayLog\)/);
  assert.match(card, /planCounts\.nextFocusBlock/);
  assert.match(card, /planCounts\.tasksDone/);
  // No fallback to the first (possibly completed) block.
  assert.doesNotMatch(card, /\|\|\s*blocks\.find/);
  assert.doesNotMatch(card, /getExecutionBlocks/);
  // Template chooser routing preserved.
  assert.match(card, /action\.kind === 'plan'/);
  assert.match(
    card,
    /window\.sessionStorage\.setItem\('pr-overview-section', 'template-chooser'\)/
  );
  // Alternatives keyed by entity identity, not shared titles.
  assert.match(card, /alt\.entityId/);
});
