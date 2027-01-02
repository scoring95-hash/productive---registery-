import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
import {
  getAssistantBrief,
  getComebackSummary,
  getRewardSummary,
  parseVoiceQuickLog,
} from '../src/utils/momentum';
import { daysBetween, getWeekDateKeys, normalizeState, shiftDateKey } from '../src/utils/storage';
import { guardAiAction, isAutoApplySafe } from '../src/utils/aiActionGuard';
import {
  ASSISTANT_TRUST_COPY,
  getAssistantPageContext,
} from '../src/utils/assistantContext';
import { stripDangerousKeys } from '../src/utils/privacyCrypto';
import {
  buildPrivacyChecklist,
  DEFAULT_AI_CONTEXT_FLAGS,
  PRIVACY_MODE_CONFIGS,
  pruneByRetention,
  redactSensitiveText,
  sanitizeForAi,
  sanitizePlaintextStorageValue,
  scopeAiContext,
  stripSecretFields,
} from '../src/utils/privacy';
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
  // Starter focus blocks are a real plan, so next action is the first block,
  // never a contradictory "set up your first plan" beside visible blocks.
  assert.equal(summary.action.kind, 'focus-block');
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

function momentumState(): StudyOSState {
  const state = baseState();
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
  ];
  const makeLog = (
    date: string,
    block1Minutes: number,
    block1Done: boolean
  ): StudyOSState['dailyLogs'][string] => ({
    date,
    blocks: {
      block1: {
        completed: block1Done,
        minutesLogged: block1Minutes,
        subject: 'Physics',
        note: '',
      },
      block2: { completed: false, minutesLogged: 0, subject: '', note: '' },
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
  });
  state.dailyLogs = {
    '2026-01-01': makeLog('2026-01-01', 60, true),
    '2026-01-05': makeLog('2026-01-05', 60, true),
  };
  state.habits = [{ id: 'h1', label: 'Review' }];
  state.habitLogs = { '2026-01-05': { h1: 'done' } };
  state.errorLog = [
    {
      id: 'e1',
      date: '2026-01-01',
      subject: 'Physics',
      chapter: 'Optics',
      summary: 'Sign error',
      mistakeType: 'Careless',
      takeaway: 'Check signs',
      status: 'Revisit',
      reviewDueDate: '2026-01-05',
      reviewCount: 2,
    },
  ];
  return state;
}

test('comeback summary detects a gap and picks the smallest open block', () => {
  const summary = getComebackSummary(momentumState(), '2026-01-05');
  assert.equal(summary.relevant, true);
  assert.equal(summary.returnedToday, true);
  assert.equal(summary.lastActiveDate, '2026-01-01');
  assert.equal(summary.missedDays, 3);
  assert.equal(summary.smallestBlock?.id, 'block2');
  assert.ok(summary.comebackScore > 0);
  assert.match(summary.rebalancePrompt, /preview any changes/i);
});

test('rewards derive XP, level progress, and today milestones from real work', () => {
  const rewards = getRewardSummary(momentumState(), '2026-01-05');
  assert.equal(rewards.todayPct, 33);
  assert.equal(rewards.milestoneReached, 25);
  assert.equal(rewards.nextMilestone, 50);
  assert.equal(rewards.todayXp, 36); // 60m/10 + completed block 25 + habit 5
  assert.ok(rewards.totalXp > rewards.todayXp);
  assert.ok(rewards.level >= 1);
  assert.equal(rewards.bestDayMinutes, 60);
});

test('assistant brief is time-aware and grounded in local state', () => {
  const state = momentumState();
  const morning = getAssistantBrief(state, '2026-01-05', 9);
  assert.equal(morning.mode, 'morning');
  assert.ok(morning.facts.some((fact) => fact.includes('3h target')));
  assert.ok(morning.facts.some((fact) => fact.includes('Physics')));
  assert.ok(morning.facts.some((fact) => fact.includes('Optics')));
  assert.match(morning.prompt, /preview any changes/i);

  const evening = getAssistantBrief(state, '2026-01-05', 19);
  assert.equal(evening.mode, 'evening');
  assert.ok(evening.facts.some((fact) => fact.includes('still open')));
  assert.match(evening.prompt, /tomorrow/i);
});

test('voice quick-log parsing extracts subject, topic, and duration', () => {
  assert.deepEqual(parseVoiceQuickLog('Physics Optics 40 minutes completed', ['Physics', 'Chemistry']), {
    subject: 'Physics',
    chapter: 'Optics',
    durationMin: 40,
  });
  assert.deepEqual(parseVoiceQuickLog('Chemistry Thermodynamics 1.5 hours done', ['Physics', 'Chemistry']), {
    subject: 'Chemistry',
    chapter: 'Thermodynamics',
    durationMin: 90,
  });
  assert.equal(parseVoiceQuickLog('half an hour of revision', ['Physics']).durationMin, 30);
});

test('assistant page contexts are simple, grounded, and preview-first', () => {
  const today = getAssistantPageContext('today', {
    subject: 'Physics',
    nextTitle: 'Block 1 · Deep Work',
    remainingBlocks: 2,
    overdueTasks: 1,
  });
  assert.equal(today.primary.label, 'Plan my day');
  assert.match(today.title, /2 blocks/);
  assert.match(today.primary.prompt, /Preview any changes/);
  assert.equal(today.secondary?.label, 'Rebalance missed work');

  const tests = getAssistantPageContext('tests', {
    openErrors: 3,
    dueReviews: 2,
    upcomingTestTitle: 'Physics mock',
    upcomingTestDate: '2027-01-04',
  });
  assert.equal(tests.primary.label, 'Review mistakes');
  assert.equal(tests.secondary?.label, 'Find mistake patterns');
  assert.match(tests.title, /2 mistake reviews due/);
  assert.match(tests.description, /Mon, Jan 4/);
  assert.doesNotMatch(tests.description, /2027-01-04/);

  const grill = getAssistantPageContext('grill', { subject: 'Chemistry', dueCards: 0 });
  assert.equal(grill.primary.label, 'Quiz me');
  assert.match(grill.primary.prompt, /Chemistry/);

  const privacy = getAssistantPageContext('customize', { customizeSection: 'privacy' });
  assert.equal(privacy.primary.label, 'Check my privacy setup');
  const data = getAssistantPageContext('customize', { customizeSection: 'data' });
  assert.equal(data.primary.label, 'Check my backup setup');
  const themes = getAssistantPageContext('customize', { customizeSection: 'themes' });
  assert.equal(themes.primary.label, 'Simplify my workspace');

  for (const tab of ['overview', 'today', 'syllabus', 'tests', 'grill', 'customize', 'ai'] as const) {
    const context = getAssistantPageContext(tab, {});
    assert.ok(context.primary.label.length > 0);
    assert.ok(context.secondary?.label);
    assert.doesNotMatch(context.title, /strict|coach mode/i);
  }
  assert.equal(ASSISTANT_TRUST_COPY, 'Changes preview first. You confirm.');
});

test('privacy defaults minimize AI context and redact secrets', () => {
  assert.deepEqual(DEFAULT_AI_CONTEXT_FLAGS, {
    roadmap: true,
    errors: false,
    youtube: false,
    notes: false,
  });
  assert.equal(PRIVACY_MODE_CONFIGS.private.strictOffline, true);
  assert.equal(PRIVACY_MODE_CONFIGS.private.provider, 'local-coach');
  assert.equal(PRIVACY_MODE_CONFIGS.connected.aiContextFlags.notes, false);

  const fakeKey = ['AIza', '1234567890abcdefghij'].join('');
  const scoped = scopeAiContext(
    {
      pendingChapters: [{ t: 'Optics' }],
      openErrors: [{ sum: 'secret mistake' }],
      videos: [{ t: 'Lecture' }],
      apiKey: fakeKey,
      contact: 'person@example.com',
    },
    DEFAULT_AI_CONTEXT_FLAGS,
    [{ t: 'Note', s: 'Physics', c: 'private note' }]
  );
  assert.equal((scoped.pendingChapters as unknown[]).length, 1);
  assert.deepEqual(scoped.openErrors, []);
  assert.deepEqual(scoped.videos, []);
  assert.deepEqual(scoped.localNotes, []);
  assert.equal('apiKey' in scoped, false);
  assert.equal(scoped.contact, '[redacted email]');

  assert.doesNotMatch(
    redactSensitiveText(`key ${fakeKey} Bearer abcdefghijklmnop`),
    /AIza|abcdefghijklmnop/
  );
  assert.deepEqual(
    sanitizeForAi({ nested: { password: 'x', title: 'Keep' }, __proto__: { polluted: true } }),
    { nested: { title: 'Keep' } }
  );
  assert.deepEqual(stripSecretFields({ title: 'Keep', geminiApiKey: 'x' }), { title: 'Keep' });
});

test('privacy retention and checklist are explicit and accurate', () => {
  const now = Date.parse('2027-01-31T00:00:00Z');
  const items = [
    { id: 'old', updatedAt: '2027-01-01T00:00:00Z' },
    { id: 'new', updatedAt: '2027-01-30T00:00:00Z' },
    { id: 'undated' },
  ];
  assert.deepEqual(
    pruneByRetention(items, 7, now).map((item) => item.id),
    ['new', 'undated']
  );
  assert.equal(pruneByRetention(items, 0, now).length, 3);

  const checklist = buildPrivacyChecklist({
    vaultEncrypted: false,
    strictOffline: false,
    keyMode: 'persistent',
    backupDue: true,
    lastBackupAt: null,
  });
  assert.equal(checklist.find((item) => item.id === 'api-key')?.status, 'attention');
  assert.match(
    checklist.find((item) => item.id === 'api-key')?.detail ?? '',
    /Persistent saving requires the encrypted vault/
  );
  assert.match(
    checklist.find((item) => item.id === 'linked-ai')?.detail ?? '',
    /Private by default/
  );
  const sessionChecklist = buildPrivacyChecklist({
    vaultEncrypted: false,
    strictOffline: false,
    keyMode: 'session',
    backupDue: false,
    lastBackupAt: null,
  });
  assert.match(
    sessionChecklist.find((item) => item.id === 'api-key')?.detail ?? '',
    /current page memory only \(lost on reload\)/
  );
});

test('session Gemini key and YouTube draft are memory-only, never web storage', () => {
  const privacyCrypto = readFileSync('src/utils/privacyCrypto.ts', 'utf8');
  const gemini = readFileSync('src/utils/geminiHelium.ts', 'utf8');
  const youtube = readFileSync('src/components/ai/YouTubeStudioTab.tsx', 'utf8');
  assert.doesNotMatch(privacyCrypto, /sessionStorage\.setItem\(GEMINI_KEY/);
  assert.doesNotMatch(gemini, /sessionStorage|localStorage/);
  assert.match(privacyCrypto, /memoryOnlyGeminiKey/);
  assert.match(privacyCrypto, /migrateLegacyGeminiKeyToMemory/);
  assert.doesNotMatch(youtube, /sessionStorage\.setItem|localStorage\.setItem/);
  assert.match(youtube, /ytSessionMemoryCache/);
  assert.match(youtube, /sessionStorage\.removeItem\(YT_LEGACY_SESSION_KEY\)/);
});

test('persistent Gemini key bypasses generic vault storage and passcode-clear restore loop', () => {
  const privacyCrypto = readFileSync('src/utils/privacyCrypto.ts', 'utf8');
  const gemini = readFileSync('src/utils/geminiHelium.ts', 'utf8');

  // API-key caller uses the dedicated encrypted-vault function only.
  assert.match(gemini, /savePersistentGeminiKeyToEncryptedVault\(clean\)/);
  assert.doesNotMatch(gemini, /vaultSetItem\(GEMINI_KEY_STORAGE_KEY/);

  // Generic setter rejects the Gemini key before any storage branch.
  const genericSetter = privacyCrypto.slice(
    privacyCrypto.indexOf('export function vaultSetItem'),
    privacyCrypto.indexOf('export function vaultRemoveItem')
  );
  assert.match(genericSetter, /key === GEMINI_KEY_STORAGE_KEY/);
  assert.ok(
    genericSetter.indexOf('key === GEMINI_KEY_STORAGE_KEY') <
      genericSetter.indexOf('window.localStorage.setItem')
  );

  // Clearing the passcode extracts/deletes the key before building the
  // entries restored to localStorage.
  const clearPasscode = privacyCrypto.slice(
    privacyCrypto.indexOf('export async function clearAppPasscode'),
    privacyCrypto.indexOf('// ---------- Persistent Cooldown')
  );
  assert.ok(
    clearPasscode.indexOf('vaultMemoryCache.delete(GEMINI_KEY_STORAGE_KEY)') <
      clearPasscode.indexOf('const restorableEntries')
  );
  assert.ok(
    clearPasscode.indexOf('const restorableEntries') <
      clearPasscode.indexOf('window.localStorage.setItem(k, sanitizePlaintextStorageValue(v))')
  );
  assert.match(clearPasscode, /filter\(\s*\(\[k\]\) => k !== GEMINI_KEY_STORAGE_KEY\s*\)/);
});

test('generic plaintext storage strips secret fields and redacts credential text', () => {
  const fakeKey = ['AIza', '1234567890abcdefghij'].join('');
  const stored = sanitizePlaintextStorageValue(
    JSON.stringify({
      title: 'Physics notes',
      apiKey: fakeKey,
      nested: { password: 'hidden', note: `remember ${fakeKey}` },
      messages: [{ content: 'Bearer abcdefghijklmnop', minutes: 25 }],
    })
  );
  assert.deepEqual(JSON.parse(stored), {
    title: 'Physics notes',
    nested: { note: 'remember [redacted API key]' },
    messages: [{ content: 'Bearer [redacted]', minutes: 25 }],
  });
  assert.equal(sanitizePlaintextStorageValue('ordinary note'), 'ordinary note');
  assert.equal(
    sanitizePlaintextStorageValue(`api_key=${fakeKey}`),
    'api_key=[redacted]'
  );

  const privacyCrypto = readFileSync('src/utils/privacyCrypto.ts', 'utf8');
  const genericSetter = privacyCrypto.slice(
    privacyCrypto.indexOf('export function vaultSetItem'),
    privacyCrypto.indexOf('export function vaultRemoveItem')
  );
  assert.match(genericSetter, /sanitizePlaintextStorageValue\(value\)/);
  assert.match(
    genericSetter,
    /codeql\[js\/clear-text-storage-of-sensitive-data\][\s\S]*window\.localStorage\.setItem\(key, safeValue\)/
  );
});
