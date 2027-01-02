import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createDefaultState } from '../src/data/defaults';
import { getDailyPlanCounts } from '../src/utils/planCounts';
import type { StudyOSState } from '../src/types/study';

function planState(): StudyOSState {
  const state = createDefaultState();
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
    '2026-01-05': {
      date: '2026-01-05',
      blocks: {
        focus1: { completed: true, minutesLogged: 60, subject: 'Physics', note: '' },
        break1: { completed: true, minutesLogged: 45, subject: '', note: '' },
        focus2: { completed: false, minutesLogged: 0, subject: '', note: '' },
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
      pwLectures: [
        {
          id: 'lec1',
          subject: 'Physics',
          chapter: 'Optics',
          topic: 'Lenses',
          durationMin: 30,
          track: 'main12',
          notesRevised: false,
          dppSolved: false,
          createdAt: '2026-01-05T10:00:00.000Z',
        },
      ],
      extraStudyMinutes: { main12: 15, bridgeOrBacklog: 0, langPe: 0 },
    },
  };
  state.scheduledTasks = [
    { id: 't1', date: '2026-01-05', slot: 'Morning', title: 'Done task', done: true },
    { id: 't2', date: '2026-01-05', slot: 'Evening', title: 'Open task', done: false },
    {
      id: 't3',
      date: '2026-01-05',
      slot: 'Afternoon',
      title: 'Rest slot',
      done: false,
      isRest: true,
    },
    { id: 't4', date: '2026-01-06', slot: 'Morning', title: 'Tomorrow', done: false },
  ];
  return state;
}

test('daily plan counts separate focus blocks, break blocks, tasks, and rest', () => {
  const counts = getDailyPlanCounts(planState(), '2026-01-05');
  // Focus denominator excludes the recovery block (Overview/Easy Start),
  // while the full block list still adds up for Today (2 focus + 1 break).
  assert.equal(counts.focusDone, 1);
  assert.equal(counts.focusTotal, 2);
  assert.equal(counts.focusLeft, 1);
  assert.equal(counts.recoveryDone, 1);
  assert.equal(counts.recoveryTotal, 1);
  assert.equal(counts.blocksDone, 2);
  assert.equal(counts.blocksTotal, 3);
  assert.equal(counts.nextFocusBlock?.id, 'focus2');
  // Rest slots are never tasks and never count as done.
  assert.equal(counts.tasksDone, 1);
  assert.equal(counts.tasksTotal, 2);
  assert.equal(counts.tasksLeft, 1);
  assert.equal(counts.restTasks, 1);
});

test('daily plan minutes include extra/session time and exclude recovery', () => {
  const counts = getDailyPlanCounts(planState(), '2026-01-05');
  assert.equal(counts.focusBlockMin, 60);
  // 60 focus + 15 extra + 30 session; the 45 recovery minutes are excluded.
  assert.equal(counts.doneMin, 105);
  assert.equal(counts.targetMin, 180);
  assert.equal(counts.remainingMin, 75);
  assert.equal(counts.pct, 58);
});

test('daily plan counts are empty-safe for a date with no log', () => {
  const counts = getDailyPlanCounts(planState(), '2026-02-01');
  assert.equal(counts.focusDone, 0);
  assert.equal(counts.doneMin, 0);
  assert.equal(counts.tasksTotal, 0);
  assert.equal(counts.pct, 0);
});

test('command palette routes YouTube, Notebook, and Setup to Assistant sub-tabs', () => {
  const palette = readFileSync('src/components/CommandPalette.tsx', 'utf8');
  assert.match(palette, /openAssistantSection\(setActiveTab, 'youtube'\)/);
  assert.match(palette, /openAssistantSection\(setActiveTab, 'notebooklm'\)/);
  assert.match(palette, /openAssistantSection\(setActiveTab, 'openjarvis'\)/);
  assert.match(palette, /window\.sessionStorage\.setItem\('pr-ai-section', section\)/);
  assert.match(palette, /window\.dispatchEvent\(new Event\('pr-ai-navigate'\)\)/);
  // The generic Assistant command must not swallow YouTube/Notebook searches.
  assert.doesNotMatch(palette, /keywords: 'notes youtube/);
  // Placeholder matches the accessible name (the sr-only label).
  assert.match(
    palette,
    /Search commands or ask your Personal Assistant\s*<\/label>/
  );
  assert.match(
    palette,
    /placeholder="Search commands or ask your Personal Assistant"/
  );
  // Turning the shield off describes allowing, not blocking.
  assert.match(palette, /Allow external thumbnails, embeds, and downloads again/);
});

test('choose a template opens and scrolls to the Overview template chooser', () => {
  const nextBest = readFileSync('src/components/NextBestActionCard.tsx', 'utf8');
  const overview = readFileSync('src/components/OverviewView.tsx', 'utf8');
  assert.match(nextBest, /action\.kind === 'plan'/);
  assert.match(
    nextBest,
    /window\.sessionStorage\.setItem\('pr-overview-section', 'template-chooser'\)/
  );
  assert.match(overview, /id="template-chooser"/);
  assert.match(overview, /pr-overview-navigate/);
  assert.match(overview, /setTrackMenuOpen\(true\)/);
  assert.match(overview, /scrollIntoView/);
});
