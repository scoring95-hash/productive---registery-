import assert from 'node:assert/strict';
import test from 'node:test';
import { createDefaultState } from '../src/data/defaults';
import type { StudyOSState } from '../src/types/study';
import {
  computeDayTotals,
  createEmptyDailyLog,
  normalizeState,
} from '../src/utils/storage';

test('normalizeState sanitizes malformed dailyLogs instead of passing them to render', () => {
  const malformed = {
    ...createDefaultState(),
    dailyLogs: {
      '2027-01-02': {
        date: 42,
        blocks: Object.fromEntries([
          [
            'block1',
            {
              completed: 'yes',
              minutesLogged: '90',
              subject: 123,
              note: null,
              legacyFlag: 'keep',
            },
          ],
          [
            'block2',
            { completed: true, minutesLogged: -30, subject: 'Physics', note: 'ok' },
          ],
          ['block3', { completed: true, minutesLogged: Infinity, subject: '', note: '' }],
          ['gym', null],
          [
            'customBlock',
            { completed: true, minutesLogged: 99999, subject: 'Biology', note: '' },
          ],
          // Own __proto__ key, as JSON.parse of a hostile backup produces.
          ['__proto__', { completed: true, minutesLogged: 10, subject: '', note: '' }],
        ]),
        mvdActive: 'true',
        mvdChecks: { taskA: true, taskB: 'yes', taskC: false },
        sundayChecks: { milestoneTest: true, errorLogReview: 'x', legacyCheck: true },
        techMinutesUsed: Number.NaN,
        trackerMinutes: { tech: '45', focus: 30, bad: -10, huge: 99999, nan: Number.NaN },
        pwLectures: [
          null,
          'not-a-lecture',
          42,
          {
            id: 'lec-1',
            subject: 'Physics',
            chapter: 'Optics',
            topic: 'Lenses',
            durationMin: '60',
            track: 'banana',
            notesRevised: 'yes',
            dppSolved: true,
            createdAt: 123,
            legacyField: 'keep',
          },
          {
            subject: 'Chemistry',
            chapter: 'Mole Concept',
            topic: 'Basics',
            durationMin: 45,
            track: 'langPe',
            notesRevised: true,
            dppSolved: false,
            createdAt: '2027-01-02T10:00:00.000Z',
          },
          {
            id: 'lec-1',
            subject: 'Physics',
            chapter: 'Optics',
            topic: 'Mirrors',
            durationMin: -20,
            track: 'main12',
            notesRevised: false,
            dppSolved: false,
            createdAt: '2027-01-02T11:00:00.000Z',
          },
        ],
        extraStudyMinutes: {
          main12: '30',
          bridgeOrBacklog: 45,
          langPe: -15,
          legacyBucket: 12,
        },
        legacyDailyField: { keep: true },
      },
      // Invalid/impossible date keys cannot be filed or rendered; dropped.
      '2027-02-30': createEmptyDailyLog('2027-02-30'),
      'not-a-date': createEmptyDailyLog('not-a-date'),
      // Valid date keys with unusable values rebuild as empty logs.
      '2027-01-03': null,
      '2027-01-04': 'garbage',
    },
  } as unknown as StudyOSState;

  const normalized = normalizeState(malformed);

  assert.deepEqual(Object.keys(normalized.dailyLogs).sort(), [
    '2027-01-02',
    '2027-01-03',
    '2027-01-04',
  ]);
  assert.deepEqual(normalized.dailyLogs['2027-01-03'], createEmptyDailyLog('2027-01-03'));
  assert.deepEqual(normalized.dailyLogs['2027-01-04'], createEmptyDailyLog('2027-01-04'));

  const log = normalized.dailyLogs['2027-01-02'];
  assert.equal(log.date, '2027-01-02');
  assert.deepEqual(log.blocks.block1, {
    completed: false,
    minutesLogged: 0,
    subject: '',
    note: '',
    legacyFlag: 'keep',
  });
  assert.deepEqual(log.blocks.block2, {
    completed: true,
    minutesLogged: 0,
    subject: 'Physics',
    note: 'ok',
  });
  assert.equal(log.blocks.block3.minutesLogged, 0);
  assert.deepEqual(log.blocks.gym, {
    completed: false,
    minutesLogged: 0,
    subject: '',
    note: '',
  });
  // Clamped to the minutes in a day, and no prototype pollution.
  assert.equal(log.blocks.customBlock.minutesLogged, 1440);
  assert.equal(Object.hasOwn(log.blocks, '__proto__'), false);
  assert.equal(({} as Record<string, unknown>).minutesLogged, undefined);

  assert.equal(log.mvdActive, false);
  assert.deepEqual(log.mvdChecks, { taskA: true, taskC: false });
  assert.deepEqual(log.sundayChecks, {
    milestoneTest: true,
    errorLogReview: false,
    englishPe: false,
    weeklyBuffer: false,
    legacyCheck: true,
  });
  assert.equal(log.techMinutesUsed, 0);
  assert.deepEqual(log.trackerMinutes, {
    tech: 0,
    focus: 30,
    bad: 0,
    huge: 1440,
    nan: 0,
  });
  assert.deepEqual(log.extraStudyMinutes, {
    main12: 0,
    bridgeOrBacklog: 45,
    langPe: 0,
    legacyBucket: 12,
  });
  assert.deepEqual(
    (log as unknown as Record<string, unknown>).legacyDailyField,
    { keep: true }
  );

  assert.equal(log.pwLectures.length, 3);
  assert.deepEqual(log.pwLectures[0], {
    id: 'lec-1',
    subject: 'Physics',
    chapter: 'Optics',
    topic: 'Lenses',
    durationMin: 0,
    track: 'main12',
    notesRevised: false,
    dppSolved: true,
    createdAt: '',
    legacyField: 'keep',
  });
  assert.equal(log.pwLectures[1].durationMin, 45);
  assert.equal(log.pwLectures[1].track, 'langPe');
  assert.ok(log.pwLectures[1].id.length > 0);
  assert.notEqual(log.pwLectures[2].id, 'lec-1');
  assert.equal(log.pwLectures[2].durationMin, 0);

  const totals = computeDayTotals(log);
  assert.ok(Number.isFinite(totals.totalStudyMin));
});

test('normalizeState sanitizes malformed habitLogs and monthNotes', () => {
  const malformed = {
    ...createDefaultState(),
    habitLogs: {
      '2027-01-02': {
        h1: 'done',
        h2: 'rest',
        h3: 'miss',
        h4: 'banana',
        h5: true,
        h6: 1,
      },
      '2027-13-01': { h1: 'done' },
      garbage: { h1: 'done' },
      '2027-01-03': 'done',
      '2027-01-04': null,
      '2027-01-05': {},
    },
    monthNotes: {
      '2027-01': { target1: 'Finish optics', target2: 42, reflection: { x: 1 }, legacy: 'keep' },
      '2027-02': 'legacy bare-string note',
      '2027-13': { target1: 'bad month' },
      garbage: { target1: 'x' },
      '2027-03': null,
      '2027-04': 42,
    },
  } as unknown as StudyOSState;

  const normalized = normalizeState(malformed);

  assert.deepEqual(normalized.habitLogs, {
    '2027-01-02': { h1: 'done', h2: 'rest', h3: 'miss' },
    '2027-01-05': {},
  });
  assert.deepEqual(normalized.monthNotes, {
    '2027-01': { target1: 'Finish optics', legacy: 'keep' },
    '2027-02': { reflection: 'legacy bare-string note' },
  });
});

test('normalizeState replaces wholly malformed log sections with safe defaults', () => {
  const malformed = {
    ...createDefaultState(),
    dailyLogs: 'not-a-record',
    habitLogs: [],
    monthNotes: 'not-a-record',
  } as unknown as StudyOSState;

  const normalized = normalizeState(malformed);
  assert.deepEqual(normalized.dailyLogs, createDefaultState().dailyLogs);
  assert.deepEqual(normalized.habitLogs, {});
  assert.deepEqual(normalized.monthNotes, {});
});

test('normalizeState round-trips valid dailyLogs, habitLogs, and monthNotes unchanged', () => {
  const valid: StudyOSState = {
    ...createDefaultState(),
    dailyLogs: {
      '2027-01-02': {
        date: '2027-01-02',
        blocks: {
          block1: { completed: true, minutesLogged: 90, subject: 'Physics', note: 'Optics' },
          block2: { completed: false, minutesLogged: 25, subject: 'Chemistry', note: '' },
          gym: { completed: true, minutesLogged: 30, subject: '', note: 'Walk' },
          block3: { completed: false, minutesLogged: 0, subject: '', note: '' },
          customBlock: { completed: true, minutesLogged: 45, subject: 'Biology', note: 'NCERT' },
        },
        mvdActive: true,
        mvdChecks: { taskA: true, taskB: false },
        sundayChecks: {
          milestoneTest: true,
          errorLogReview: false,
          englishPe: true,
          weeklyBuffer: false,
        },
        techMinutesUsed: 35,
        trackerMinutes: { tech: 35, focus: 10 },
        pwLectures: [
          {
            id: 'lec-1',
            subject: 'Physics',
            chapter: 'Optics',
            topic: 'Lenses',
            durationMin: 60,
            track: 'main12',
            notesRevised: true,
            dppSolved: false,
            createdAt: '2027-01-02T10:00:00.000Z',
          },
        ],
        extraStudyMinutes: { main12: 20, bridgeOrBacklog: 15, langPe: 5 },
      },
      // Legacy log without trackerMinutes stays without it.
      '2027-01-01': createEmptyDailyLog('2027-01-01'),
    },
    habitLogs: {
      '2027-01-02': { h1: 'done', h2: 'miss', h3: 'rest' },
      '2027-01-01': { h1: 'done' },
    },
    monthNotes: {
      '2027-01': { target1: 'Finish optics', target2: 'Revise mole concept', reflection: 'Good' },
      '2026-12': { reflection: 'Slow start' },
    },
  };

  // Direct normalize and a JSON backup round-trip both preserve the slices.
  for (const candidate of [valid, JSON.parse(JSON.stringify(valid)) as StudyOSState]) {
    const normalized = normalizeState(candidate);
    assert.deepEqual(normalized.dailyLogs, valid.dailyLogs);
    assert.deepEqual(normalized.habitLogs, valid.habitLogs);
    assert.deepEqual(normalized.monthNotes, valid.monthNotes);
  }

  const defaults = createDefaultState();
  assert.deepEqual(normalizeState(defaults).dailyLogs, defaults.dailyLogs);
});
