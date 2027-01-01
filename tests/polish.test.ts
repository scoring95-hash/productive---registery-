import assert from 'node:assert/strict';
import test from 'node:test';
import { createDefaultState, STATE_VERSION } from '../src/data/defaults';
import {
  advanceReview,
  initialReviewSchedule,
  isReviewDue,
  normalizeReviewFields,
  reviewDueLabel,
  shiftDateKeyPure,
} from '../src/utils/reviewSchedule';
import { getNextBestAction, rankNextActions } from '../src/utils/nextAction';
import { buildWeeklyReview, weekStartKey } from '../src/utils/weeklyReview';
import { getBackupStatus, validateBackupCandidate } from '../src/utils/backup';
import { daysBetween, getWeekDateKeys, normalizeState, shiftDateKey } from '../src/utils/storage';
import { guardAiAction, isAutoApplySafe } from '../src/utils/aiActionGuard';
import { stripDangerousKeys } from '../src/utils/privacyCrypto';
import {
  createRateLimiter,
  isAllowedOriginRequest,
  resolvePublicBaseUrl,
} from '../server/security.mjs';
import type { StudyOSState } from '../src/types/study';

function baseState(): StudyOSState {
  const state = createDefaultState();
  state.dailyLogs = {};
  return state;
}

test('date helpers handle month and year boundaries', () => {
  assert.equal(shiftDateKeyPure('2026-01-31', 1), '2026-02-01');
  assert.equal(shiftDateKeyPure('2026-12-31', 1), '2027-01-01');
  assert.equal(shiftDateKey('2026-03-01', -1), '2026-02-28');
  assert.equal(daysBetween('2026-01-01', '2026-01-08'), 7);
  assert.equal(getWeekDateKeys('2026-01-07')[0], '2026-01-05'); // Wednesday -> Monday
  assert.equal(weekStartKey('2026-01-04'), '2025-12-29'); // Sunday -> previous Monday
});

test('spaced review ladder advances 1/3/7/14 and masters at the end', () => {
  const start = initialReviewSchedule('2026-01-01');
  assert.equal(start.reviewDueDate, '2026-01-02');

  const after1 = advanceReview(start, '2026-01-02', true);
  assert.equal(after1.intervalDays, 3);
  assert.equal(after1.reviewDueDate, '2026-01-05');
  assert.equal(after1.mastered, false);

  const after3 = advanceReview(after1, '2026-01-05', true);
  assert.equal(after3.intervalDays, 7);

  const after7 = advanceReview(after3, '2026-01-12', true);
  assert.equal(after7.intervalDays, 14);
  assert.equal(after7.mastered, false);

  const after14 = advanceReview(after7, '2026-01-26', true);
  assert.equal(after14.mastered, true);
});

test('missing a review restarts the ladder for tomorrow', () => {
  const result = advanceReview(
    { reviewStage: 2, reviewDueDate: '2026-01-10', reviewCount: 3 },
    '2026-01-10',
    false
  );
  assert.equal(result.reviewStage, 0);
  assert.equal(result.reviewDueDate, '2026-01-11');
  assert.equal(result.reviewCount, 4);
  assert.equal(result.mastered, false);
});

test('legacy review fields normalize to a due date', () => {
  const normalized = normalizeReviewFields(undefined, '2026-01-01');
  assert.equal(normalized.reviewDueDate, '2026-01-02');
  const immediate = normalizeReviewFields(undefined, '2026-01-01', {
    dueImmediatelyIfLegacy: true,
  });
  assert.equal(immediate.reviewDueDate, '2026-01-01');
  assert.equal(isReviewDue(immediate, '2026-01-01'), true);
  assert.equal(reviewDueLabel({ reviewDueDate: '2026-01-03' }, '2026-01-01'), 'Due in 2d');
  assert.equal(reviewDueLabel({ reviewDueDate: '2025-12-30' }, '2026-01-01'), 'Overdue by 2d');
});

test('next best action prefers overdue tasks, then due reviews', () => {
  const state = baseState();
  state.scheduledTasks = [
    { id: 't1', date: '2026-01-01', slot: 'AM', title: 'Old task', done: false },
  ];
  state.errorLog = [
    {
      id: 'e1',
      date: '2025-12-30',
      subject: 'Physics',
      chapter: 'Optics',
      summary: 'Sign error',
      mistakeType: 'Careless',
      takeaway: 'Check signs',
      status: 'Revisit',
      reviewDueDate: '2026-01-02',
    },
  ];
  const summary = getNextBestAction(state, '2026-01-03');
  assert.equal(summary.action.kind, 'overdue-task');
  assert.equal(summary.dueReviews, 1);
  assert.ok(summary.alternatives.some((a) => a.kind === 'error-review'));

  state.scheduledTasks = [];
  const ranked = rankNextActions(state, '2026-01-03');
  assert.equal(ranked[0].kind, 'error-review');
  assert.match(ranked[0].assistantPrompt, /Optics|Sign error/);
});

test('next best action falls back calmly with no data', () => {
  const summary = getNextBestAction(baseState(), '2026-01-03');
  assert.equal(summary.action.kind, 'plan');
  assert.equal(summary.dueReviews, 0);
});

test('weekly review aggregates planned vs completed and mistakes', () => {
  const state = baseState();
  state.settings.workspace.subjects = ['Physics', 'Chemistry'];
  state.dailyLogs = {
    '2026-01-05': {
      date: '2026-01-05',
      blocks: {
        block1: { completed: true, minutesLogged: 60, subject: 'Physics', note: '' },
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
  state.errorLog = [1, 2, 3].map((n) => ({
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
  assert.equal(review.weekStart, '2026-01-05');
  assert.equal(review.completedMinutes, 60);
  assert.equal(review.activeDays, 1);
  assert.equal(review.strongestSubject?.subject, 'Physics');
  assert.equal(review.weakestSubject?.subject, 'Chemistry');
  assert.deepEqual(review.recurringMistakes[0], { type: 'Careless', count: 3 });
  assert.match(review.recommendation, /Careless|third|smaller|light/);
});

test('backup validation accepts older formats and rejects corruption/future', () => {
  const state = baseState();
  const ok = validateBackupCandidate(state, STATE_VERSION);
  assert.equal(ok.ok, true);
  assert.equal(ok.summary?.chapters, 0);

  const older = validateBackupCandidate({ ...state, version: 1 }, STATE_VERSION);
  assert.equal(older.ok, true);
  assert.ok(older.warnings.length > 0);

  const future = validateBackupCandidate(
    { ...state, version: STATE_VERSION + 1 },
    STATE_VERSION
  );
  assert.equal(future.ok, false);
  assert.match(future.error ?? '', /newer version/);

  const corrupt = validateBackupCandidate(
    { ...state, dailyLogs: [] },
    STATE_VERSION
  );
  assert.equal(corrupt.ok, false);

  const notBackup = validateBackupCandidate({ hello: 'world' }, STATE_VERSION);
  assert.equal(notBackup.ok, false);
});

test('backup reminder only fires with real data and an old backup', () => {
  const empty = baseState();
  assert.equal(getBackupStatus(empty, '2026-01-20').due, false);

  const state = baseState();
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
  ];
  state.dailyLogs = { '2026-01-01': createDefaultState().dailyLogs[Object.keys(createDefaultState().dailyLogs)[0]] };
  assert.equal(getBackupStatus(state, '2026-01-20').due, true);

  state.lastBackupAt = '2026-01-19T10:00:00.000Z';
  assert.equal(getBackupStatus(state, '2026-01-20').due, false);

  state.lastBackupAt = '2026-01-01T10:00:00.000Z';
  const status = getBackupStatus(state, '2026-01-20');
  assert.equal(status.due, true);
  assert.equal(status.daysSinceBackup, 19);
});

test('normalizeState migrates legacy errors and cards with review schedules', () => {
  const legacy = baseState() as unknown as Record<string, unknown>;
  legacy.version = 2;
  legacy.errorLog = [
    {
      id: 'e1',
      date: '2026-01-01',
      subject: 'Physics',
      chapter: 'Optics',
      summary: 'Sign error',
      mistakeType: 'Careless',
      takeaway: 'Check signs',
      status: 'Revisit',
    },
    { id: 'bad', summary: 42 },
  ];
  legacy.customGrillCards = [
    {
      id: 'g1',
      subject: 'Physics',
      chapter: 'Optics',
      level: 'Core',
      question: 'Lens formula?',
      answer: '1/f = 1/v - 1/u',
    },
  ];
  const normalized = normalizeState(legacy as unknown as StudyOSState);
  assert.equal(normalized.version, STATE_VERSION);
  assert.equal(normalized.errorLog.length, 1);
  assert.equal(normalized.errorLog[0].reviewDueDate, '2026-01-02');
  assert.equal(normalized.customGrillCards.length, 1);
  assert.ok(normalized.customGrillCards[0].reviewDueDate);
});

test('rate limiter caps per-client requests', () => {
  const check = createRateLimiter({ windowMs: 60000, max: 3 });
  assert.equal(check('1.2.3.4').allowed, true);
  assert.equal(check('1.2.3.4').allowed, true);
  assert.equal(check('1.2.3.4').allowed, true);
  const blocked = check('1.2.3.4');
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSec >= 1);
  assert.equal(check('5.6.7.8').allowed, true);
});

test('same-origin check rejects cross-site browser requests', () => {
  const same = { headers: { origin: 'https://app.example', host: 'app.example' } };
  const cross = { headers: { origin: 'https://evil.example', host: 'app.example' } };
  const noOrigin = { headers: { host: 'app.example' } };
  const fetchSite = {
    headers: { origin: 'https://app.example', host: 'app.example', 'sec-fetch-site': 'cross-site' },
  };
  assert.equal(isAllowedOriginRequest(same), true);
  assert.equal(isAllowedOriginRequest(cross), false);
  assert.equal(isAllowedOriginRequest(noOrigin), true);
  assert.equal(isAllowedOriginRequest(fetchSite), false);
  assert.equal(
    isAllowedOriginRequest(cross, { allowedOrigins: ['https://evil.example'] }),
    true
  );
});

test('public base URL ignores spoofed forwarded host unless trusted', () => {
  const req = {
    headers: { host: 'app.example', 'x-forwarded-host': 'evil.example', 'x-forwarded-proto': 'https' },
    protocol: 'https',
  };
  assert.equal(resolvePublicBaseUrl(req, { fallback: 'https://fallback.example' }), 'https://app.example');
  assert.equal(
    resolvePublicBaseUrl(req, { trustProxy: true, fallback: 'https://fallback.example' }),
    'https://evil.example'
  );
  assert.equal(
    resolvePublicBaseUrl(req, { configured: 'https://canonical.example/path' }),
    'https://canonical.example'
  );
  const badHost = { headers: { host: 'evil.example@attacker' }, protocol: 'https' };
  assert.equal(
    resolvePublicBaseUrl(badHost, { fallback: 'https://fallback.example' }),
    'https://fallback.example'
  );
});

test('AI action guard allowlists, sanitizes, and gates auto-apply', () => {
  assert.equal(guardAiAction('deleteEverything', {}).ok, false);
  const guarded = guardAiAction('addScheduledTask', {
    title: 'x'.repeat(5000),
    __proto__: { polluted: true },
    moves: Array.from({ length: 100 }, () => ({ taskId: 't' })),
  });
  assert.equal(guarded.ok, true);
  assert.equal((guarded.args.title as string).length, 2000);
  assert.equal(Object.prototype.hasOwnProperty.call(guarded.args, '__proto__'), false);
  assert.equal((guarded.args.moves as unknown[]).length, 50);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  assert.equal(isAutoApplySafe('addScheduledTask'), true);
  assert.equal(isAutoApplySafe('rebalanceMissedTasks'), false);
  assert.equal(isAutoApplySafe('completeTask'), false);
  assert.equal(isAutoApplySafe('removeRechargeDate'), false);
});

test('backup validation rejects secrets, unsafe URLs, and deep nesting', () => {
  const state = baseState() as unknown as Record<string, unknown>;
  assert.equal(validateBackupCandidate(state, 99).ok, true);

  const withSecret = JSON.parse(JSON.stringify(state));
  withSecret.settings.geminiApiKey = 'AIza-not-a-real-key';
  assert.equal(validateBackupCandidate(withSecret, 99).ok, false);

  const withUnsafeUrl = JSON.parse(JSON.stringify(state));
  withUnsafeUrl.youtubeSources = [{ id: 'y1', url: 'javascript:alert(1)' }];
  assert.equal(validateBackupCandidate(withUnsafeUrl, 99).ok, false);

  let deep: Record<string, unknown> = {};
  let cursor = deep;
  for (let i = 0; i < 20; i += 1) {
    cursor.next = {};
    cursor = cursor.next as Record<string, unknown>;
  }
  const withDeep = JSON.parse(JSON.stringify(state));
  withDeep.settings.deep = deep;
  assert.equal(validateBackupCandidate(withDeep, 99).ok, false);
});

test('stripDangerousKeys blocks prototype pollution and deep nesting', () => {
  const hostile = JSON.parse('{"a":1,"__proto__":{"polluted":true},"b":{"constructor":{"x":1}}}');
  const cleaned = stripDangerousKeys(hostile) as Record<string, unknown>;
  assert.equal(cleaned.a, 1);
  assert.equal(Object.prototype.hasOwnProperty.call(cleaned, '__proto__'), false);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  let deep: Record<string, unknown> = { leaf: true };
  for (let i = 0; i < 60; i += 1) deep = { next: deep };
  assert.doesNotThrow(() => stripDangerousKeys(deep));
});
