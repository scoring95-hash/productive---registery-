import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createDefaultState } from '../src/data/defaults';
import {
  buildExamRevisionTasks,
  DEFAULT_EXAM_REVISION_SETTINGS,
  getExamRevisionPlan,
  normalizeExamRevisionSettings,
} from '../src/utils/examRevision';
import { normalizeState } from '../src/utils/storage';

test('defaults target JEE Main Jan 20 2027 and CBSE Feb 16 2027', () => {
  assert.deepEqual(DEFAULT_EXAM_REVISION_SETTINGS.exams, [
    { id: 'jeeMain', name: 'JEE Main', date: '2027-01-20' },
    { id: 'cbseBoards', name: 'CBSE Boards', date: '2027-02-16' },
  ]);
  const state = createDefaultState();
  const plan = getExamRevisionPlan(state, '2027-01-03');
  assert.equal(plan.countdowns[0].daysLeft, 17);
  assert.equal(plan.countdowns[1].daysLeft, 44);
  assert.equal(plan.nearest?.name, 'JEE Main');
});

test('editable settings normalize names, dates, targets, and toggles', () => {
  const settings = normalizeExamRevisionSettings({
    enabled: false,
    exams: [
      { id: 'jeeMain', name: '  JEE Main Session 1  ', date: '2027-01-21' },
      { id: 'cbseBoards', name: '', date: 'not-a-date' },
    ],
    dailyRevisionMinutes: 999,
    dailyChapterTarget: 0,
    errorReviewEnabled: false,
    dailyErrorReviewCount: 12.6,
    errorReviewDueOnly: false,
  });
  assert.equal(settings.enabled, false);
  assert.equal(settings.exams[0].name, 'JEE Main Session 1');
  assert.equal(settings.exams[0].date, '2027-01-21');
  assert.equal(settings.exams[1].name, 'CBSE Boards');
  assert.equal(settings.exams[1].date, '2027-02-16');
  assert.equal(settings.dailyRevisionMinutes, 480);
  assert.equal(settings.dailyChapterTarget, 1);
  assert.equal(settings.errorReviewEnabled, false);
  assert.equal(settings.dailyErrorReviewCount, 13);
  assert.equal(settings.errorReviewDueOnly, false);
});

test('older saved workspaces receive editable defaults without losing data', () => {
  const legacy = createDefaultState();
  delete legacy.settings.examRevision;
  legacy.settings.studentName = 'Existing Learner';
  const normalized = normalizeState(legacy);
  assert.equal(normalized.settings.studentName, 'Existing Learner');
  assert.deepEqual(
    normalized.settings.examRevision,
    DEFAULT_EXAM_REVISION_SETTINGS
  );
});

test('daily targets derive from logged minutes, reviewed errors, and priority chapters', () => {
  const state = createDefaultState();
  state.dailyLogs = {
    '2027-01-03': {
      date: '2027-01-03',
      blocks: {
        block1: { completed: true, minutesLogged: 75, subject: 'Physics', note: '' },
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
  state.chapters = [
    {
      id: 'c1',
      subject: 'Physics',
      classLevel: 12,
      title: 'Optics',
      status: 'Priority Pending',
      isBridge: false,
      highRoi: true,
    },
    {
      id: 'c2',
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
      date: '2027-01-01',
      subject: 'Physics',
      chapter: 'Optics',
      summary: 'private summary not shown in queue',
      mistakeType: 'Concept',
      takeaway: 'private takeaway not shown in queue',
      status: 'Revisit',
      reviewDueDate: '2027-01-02',
      lastReviewedAt: '2027-01-03',
      reviewCount: 1,
    },
    {
      id: 'e2',
      date: '2027-01-02',
      subject: 'Maths',
      chapter: 'Calculus',
      summary: 'future',
      mistakeType: 'Method',
      takeaway: 'future',
      status: 'Revisit',
      reviewDueDate: '2027-01-10',
    },
  ];

  const plan = getExamRevisionPlan(state, '2027-01-03');
  assert.equal(plan.loggedRevisionMinutes, 75);
  assert.equal(plan.reviewedErrorsToday, 1);
  assert.equal(plan.dueErrorCount, 1);
  assert.deepEqual(plan.errorQueue.map((entry) => entry.id), ['e1']);
  assert.deepEqual(plan.chapterPriorities.map((chapter) => chapter.id), ['c1', 'c2']);

  const tasks = buildExamRevisionTasks(plan, '2027-01-03', []);
  assert.equal(tasks.length, 4);
  assert.ok(tasks.every((task) => task.title.startsWith('Exam revision:')));
  assert.ok(tasks.some((task) => task.title.includes('re-solve 5 error-log items')));
  assert.equal(buildExamRevisionTasks(plan, '2027-01-03', [
    { id: 'x', date: '2027-01-03', slot: 'Revision', title: tasks[0].title, done: false },
  ]).length, 3);
});

test('panel is visible on Overview and exposes editable local settings', () => {
  const overview = readFileSync('src/components/OverviewView.tsx', 'utf8');
  const panel = readFileSync('src/components/ExamCountdownRevisionPanel.tsx', 'utf8');
  assert.match(overview, /<ExamCountdownRevisionPanel \/>/);
  assert.match(panel, /Edit exams & targets/);
  assert.match(panel, /Exam name/);
  assert.match(panel, /Start date/);
  assert.match(panel, /Daily revision minutes/);
  assert.match(panel, /Daily error reviews/);
  assert.match(panel, /No new student data is/);
  assert.match(panel, /No\s+one-click completion here/);
  assert.doesNotMatch(panel, /entry\.summary|entry\.takeaway/);
});
