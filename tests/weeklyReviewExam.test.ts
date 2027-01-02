import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createDefaultState } from '../src/data/defaults';
import {
  buildExamReadiness,
  buildWeeklyReview,
  formatWeeklyReviewMarkdown,
  weeklyReviewMarkdownFilename,
} from '../src/utils/weeklyReview';
import type { StudyOSState } from '../src/types/study';

function baseState(): StudyOSState {
  const state = createDefaultState();
  state.dailyLogs = {};
  state.chapters = [];
  state.errorLog = [];
  state.tests = [];
  state.customGrillCards = [];
  state.scheduledTasks = [];
  state.goals = [];
  return state;
}

test('weekly review markdown exports only the aggregated real data', () => {
  const state = baseState();
  state.settings.workspace.subjects = ['Physics', 'Chemistry'];
  state.dailyLogs = {
    '2026-01-05': {
      date: '2026-01-05',
      blocks: {
        block1: { completed: true, minutesLogged: 90, subject: 'Physics', note: '' },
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
  state.errorLog = [1, 2].map((n) => ({
    id: `e${n}`,
    date: '2026-01-05',
    subject: 'Physics',
    chapter: 'Optics',
    summary: `Mistake ${n}`,
    mistakeType: 'Careless',
    takeaway: 'Slow down',
    status: 'Revisit' as const,
  }));

  const review = buildWeeklyReview(state, '2026-01-07');
  const markdown = formatWeeklyReviewMarkdown(review);

  assert.match(markdown, /^# Weekly review/);
  assert.match(markdown, /\*\*Week:\*\* 2026-01-05 to 2026-01-11/);
  assert.match(markdown, /Focus time: 1h 30m of/);
  assert.match(markdown, /Active days: 1\/7/);
  assert.match(markdown, /Strongest subject: Physics \(1h 30m\)/);
  assert.match(markdown, /Needs attention: Chemistry \(0m\)/);
  assert.match(markdown, /Open error reviews: 2/);
  assert.match(markdown, /- Physics: 1h 30m \(1 session\)/);
  assert.match(markdown, /- Careless: 2 open/);
  assert.doesNotMatch(markdown, /\bXP\b/);
  assert.equal(
    weeklyReviewMarkdownFilename(review),
    'weekly-review-2026-01-05-to-2026-01-11.md'
  );
});

test('weekly review markdown is honest when nothing was logged', () => {
  const review = buildWeeklyReview(baseState(), '2026-01-07');
  const markdown = formatWeeklyReviewMarkdown(review);
  assert.match(markdown, /no tasks were scheduled this week/);
  assert.match(markdown, /No sessions logged this week yet\./);
  assert.match(markdown, /No open mistake patterns\./);
});

test('weekly review markdown cannot be injected through user labels', () => {
  const review = buildWeeklyReview(baseState(), '2026-01-07');
  review.subjectStats = [{ subject: 'Physics\n# Fake heading', minutes: 30, sessions: 1 }];
  review.recurringMistakes = [{ type: '[link](https://example.com)', count: 1 }];
  const markdown = formatWeeklyReviewMarkdown(review);
  assert.doesNotMatch(markdown, /\n# Fake heading/);
  assert.match(markdown, /Physics \\# Fake heading/);
  assert.match(markdown, /\\\[link\\\]/);
});

test('exam readiness picks the nearest upcoming exam or test date', () => {
  const state = baseState();
  state.settings.examCards = [
    { id: 'halfYearly', label: 'Half Yearly', note: '', accent: 'primary' },
    { id: 'cbseBoards', label: 'Boards', note: '', accent: 'boards' },
    { id: 'jeeMain', label: 'JEE Main', note: '', accent: 'jee' },
  ];
  state.settings.examDates = {
    halfYearly: '2026-01-01', // past
    cbseBoards: '2026-03-01',
    jeeMain: 'not-a-date',
  };
  state.tests = [
    {
      id: 't1',
      title: 'Physics mock',
      type: 'Mock',
      scope: 'Optics',
      originalDate: '2026-01-20',
      scheduledDate: '2026-01-20',
      rescheduleCount: 0,
      status: 'Upcoming',
    },
    {
      id: 't2',
      title: 'Old mock',
      type: 'Mock',
      scope: 'Mechanics',
      originalDate: '2026-01-05',
      scheduledDate: '2026-01-05',
      rescheduleCount: 0,
      status: 'Completed',
    },
  ];

  const readiness = buildExamReadiness(state, '2026-01-10');
  assert.equal(readiness.nearest?.label, 'Physics mock');
  assert.equal(readiness.nearest?.kind, 'test');
  assert.equal(readiness.nearest?.daysLeft, 10);
  assert.equal(readiness.nearest?.detail, 'Optics');
  assert.equal(readiness.upcomingCount, 2);
});

test('exam readiness reports no countdown when no upcoming date exists', () => {
  const state = baseState();
  state.settings.examDates = { halfYearly: '', cbseBoards: '', jeeMain: '2025-12-31' };
  const readiness = buildExamReadiness(state, '2026-01-10');
  assert.equal(readiness.nearest, null);
  assert.equal(readiness.upcomingCount, 0);
});

test('chapters at risk rank pending work with due reviews and open errors first', () => {
  const state = baseState();
  state.settings.examDates = {
    halfYearly: '2026-02-01',
    cbseBoards: '',
    jeeMain: '',
  };
  state.chapters = [
    {
      id: 'c-backlog',
      subject: 'Chemistry',
      classLevel: 12,
      title: 'Mole Concept',
      status: 'Backlog',
      isBridge: false,
      highRoi: false,
    },
    {
      id: 'c-optics',
      subject: 'Physics',
      classLevel: 12,
      title: 'Optics',
      status: 'Priority Pending',
      isBridge: false,
      highRoi: true,
      planGroup: 'core',
      totalUnits: 10,
      completedUnits: 4,
    },
    {
      id: 'c-done',
      subject: 'Physics',
      classLevel: 12,
      title: 'Units',
      status: 'Done',
      isBridge: false,
      highRoi: false,
    },
  ];
  state.errorLog = [
    {
      id: 'e1',
      date: '2026-01-02',
      subject: 'Physics',
      chapter: 'Optics',
      summary: 'Sign error',
      mistakeType: 'Careless',
      takeaway: 'Check signs',
      status: 'Revisit',
      reviewDueDate: '2026-01-09',
    },
    {
      id: 'e2',
      date: '2026-01-03',
      subject: 'Physics',
      chapter: 'Optics',
      summary: 'Formula mix-up',
      mistakeType: 'Conceptual',
      takeaway: 'Revise lens formula',
      status: 'Revisit',
      reviewDueDate: '2026-01-15',
    },
  ];

  const readiness = buildExamReadiness(state, '2026-01-10');
  assert.equal(readiness.pendingChapters, 2);
  assert.equal(readiness.totalChapters, 3);
  assert.equal(readiness.dueReviews, 1);
  assert.equal(readiness.openErrors, 2);
  assert.equal(readiness.chaptersAtRisk[0].chapterId, 'c-optics');
  assert.ok(readiness.chaptersAtRisk[0].reasons.includes('1 review due'));
  assert.ok(readiness.chaptersAtRisk[0].reasons.includes('2 open errors'));
  assert.ok(readiness.chaptersAtRisk[0].reasons.includes('6/10 units left'));
  assert.ok(!readiness.chaptersAtRisk.some((r) => r.chapterId === 'c-done'));
});

test('revision priority includes done chapters and unmatched error chapters', () => {
  const state = baseState();
  state.chapters = [
    {
      id: 'c-done',
      subject: 'Physics',
      classLevel: 12,
      title: 'Optics',
      status: 'Done',
      isBridge: false,
      highRoi: false,
    },
    {
      id: 'c-practice',
      subject: 'Chemistry',
      classLevel: 12,
      title: 'Equilibrium',
      status: 'Needs Practice',
      isBridge: false,
      highRoi: false,
    },
  ];
  state.errorLog = [
    {
      id: 'e1',
      date: '2026-01-02',
      subject: 'Physics',
      chapter: 'Optics',
      summary: 'Sign error',
      mistakeType: 'Careless',
      takeaway: 'Check signs',
      status: 'Revisit',
      reviewDueDate: '2026-01-10',
    },
    {
      id: 'e2',
      date: '2026-01-02',
      subject: 'Maths',
      chapter: 'Trigonometry',
      summary: 'Identity slip',
      mistakeType: 'Careless',
      takeaway: 'Drill identities',
      status: 'Revisit',
      reviewDueDate: '2026-01-08',
    },
  ];
  state.customGrillCards = [
    {
      id: 'g1',
      subject: 'Chemistry',
      chapter: 'Equilibrium',
      level: 'Recall',
      question: 'Q',
      answer: 'A',
      reviewDueDate: '2026-01-20', // not due yet
    },
  ];

  const readiness = buildExamReadiness(state, '2026-01-10');
  assert.equal(readiness.dueReviews, 2);
  const titles = readiness.revisionPriorities.map((p) => p.title);
  assert.ok(titles.includes('Optics'));
  assert.ok(titles.includes('Trigonometry'));
  assert.ok(titles.includes('Equilibrium'));
  const unmatched = readiness.revisionPriorities.find((p) => p.title === 'Trigonometry');
  assert.equal(unmatched?.chapterId, null);
  const practice = readiness.revisionPriorities.find((p) => p.title === 'Equilibrium');
  assert.equal(practice?.dueReviews, 0);
  assert.ok(practice?.reasons.includes('Needs practice'));
});

test('panels wire export helpers and honest empty guidance', () => {
  const weekly = readFileSync('src/components/WeeklyReviewPanel.tsx', 'utf8');
  assert.match(weekly, /copyTextWithFallback\(markdown\)/);
  assert.match(weekly, /downloadTextFile\(weeklyReviewMarkdownFilename\(review\), markdown\)/);
  assert.match(weekly, /Download \.md/);

  const syllabus = readFileSync('src/components/SyllabusRoadmapView.tsx', 'utf8');
  assert.match(syllabus, /buildExamReadiness\(state, todayKey\)/);
  assert.match(syllabus, /Chapters at risk/);
  assert.match(syllabus, /Revision priority/);
  assert.match(syllabus, /No upcoming exam or test date is recorded yet/);
  assert.doesNotMatch(syllabus, /\bXP\b/);
});

test('weekly review canonicalizes labels and ignores non-finite minutes', () => {
  const state = baseState();
  state.settings.workspace.subjects = ['Physics', 'Chemistry'];
  state.dailyLogs = {
    '2026-01-05': {
      date: '2026-01-05',
      blocks: {
        block1: { completed: true, minutesLogged: 60, subject: ' physics ', note: '' },
        block2: { completed: false, minutesLogged: Number.NaN, subject: 'Chemistry', note: '' },
      },
      mvdActive: false,
      mvdChecks: {},
      sundayChecks: { milestoneTest: false, errorLogReview: false, englishPe: false, weeklyBuffer: false },
      techMinutesUsed: 0,
      pwLectures: [{ id: 'l1', subject: 'PHYSICS', title: 'Optics', durationMin: 30 } as never],
      extraStudyMinutes: { main12: Number.POSITIVE_INFINITY, bridgeOrBacklog: -20, langPe: 15 },
    },
  };
  state.errorLog = ['Careless', ' careless '].map((mistakeType, i) => ({
    id: `e${i}`, date: '2026-01-05', subject: 'Physics', chapter: 'Optics',
    summary: 'x', mistakeType, takeaway: 'y', status: 'Revisit' as const,
  }));
  const review = buildWeeklyReview(state, '2026-01-07');
  assert.equal(review.completedMinutes, 105);
  assert.deepEqual(review.subjectStats, [{ subject: 'Physics', minutes: 90, sessions: 2 }]);
  assert.equal(review.weakestSubject?.subject, 'Chemistry');
  assert.deepEqual(review.recurringMistakes, [{ type: 'Careless', count: 2 }]);
});
