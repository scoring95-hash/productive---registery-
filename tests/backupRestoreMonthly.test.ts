import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isValidMonthlyArchive,
  MONTHLY_ARCHIVE_FORMAT,
  parseMonthlyArchiveText,
} from '../src/utils/monthlyArchive';

function validArchive() {
  return {
    format: MONTHLY_ARCHIVE_FORMAT,
    monthKey: '2027-01',
    label: 'January 2027',
    savedAt: '2027-01-03T00:00:00.000Z',
    appName: 'Productive Registry',
    summary: {
      activeDays: 1,
      totalMinutes: 60,
      totalHours: 1,
      sessionsCount: 1,
      completedBlocks: 1,
      tasksDone: 0,
      tasksTotal: 0,
      testsCount: 0,
      errorsLogged: 0,
      errorsResolved: 0,
      habitsLogged: 0,
      goalsDue: 0,
    },
    rechargeDates: [],
    dailyLogs: { '2027-01-02': { date: '2027-01-02' } },
    scheduledTasks: [],
    tests: [],
    errorLog: [],
    habits: [],
    habitLogs: {},
    weeklyPlans: [],
    goals: [],
  };
}

test('monthly archive validation accepts a well-formed archive', () => {
  assert.equal(isValidMonthlyArchive(validArchive()), true);
});

test('monthly archive validation rejects preview-crashing malformed archives', () => {
  const missingSummary = validArchive() as Record<string, unknown>;
  delete missingSummary.summary;
  assert.equal(isValidMonthlyArchive(missingSummary), false);

  const badSummary = validArchive();
  (badSummary.summary as Record<string, unknown>).totalHours = '1';
  assert.equal(isValidMonthlyArchive(badSummary), false);

  const arrayLogs = validArchive() as Record<string, unknown>;
  arrayLogs.dailyLogs = [];
  assert.equal(isValidMonthlyArchive(arrayLogs), false);

  const wrongMonthLog = validArchive();
  wrongMonthLog.dailyLogs = { '2027-02-02': { date: '2027-02-02' } } as never;
  assert.equal(isValidMonthlyArchive(wrongMonthLog), false);

  const badHabitMark = validArchive();
  badHabitMark.habitLogs = { '2027-01-02': { habit1: 'maybe' as never } };
  assert.equal(isValidMonthlyArchive(badHabitMark), false);
});

test('monthly archive parse strips secret-like fields before restore', () => {
  const archive = validArchive() as Record<string, unknown>;
  archive.planMeta = { goal: 'Focus', apiKey: 'should-not-survive' };
  const parsed = parseMonthlyArchiveText(JSON.stringify(archive));
  assert.ok(parsed);
  assert.equal((parsed.planMeta as Record<string, unknown>).goal, 'Focus');
  assert.equal('apiKey' in (parsed.planMeta as Record<string, unknown>), false);
  assert.equal(parseMonthlyArchiveText('{not json'), null);
});
