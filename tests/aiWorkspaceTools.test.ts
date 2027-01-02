import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  AI_ACTION_ALLOWLIST,
  describeAiActionDetail,
  isAutoApplySafe,
} from '../src/utils/aiActionGuard';
import { safeHttpsCitationUrl, sanitizeAiCitations } from '../src/utils/geminiHelium';

const read = (path: string) => readFileSync(path, 'utf8');
const server = read('server.ts');
const byok = read('src/utils/geminiHelium.ts');

function workspaceToolsSegment(source: string): string {
  const start = source.indexOf('const WORKSPACE_TOOLS = [');
  assert.ok(start > -1, 'WORKSPACE_TOOLS present');
  const end = source.indexOf('\n];', start);
  assert.ok(end > start, 'WORKSPACE_TOOLS terminated');
  return source.slice(start, end);
}

function toolBlock(source: string, name: string): string {
  const segment = workspaceToolsSegment(source);
  const nameIdx = segment.indexOf(`name: '${name}'`);
  assert.ok(nameIdx > -1, `${name} tool present`);
  const start = segment.lastIndexOf('  {\n', nameIdx);
  const next = segment.indexOf("\n  {\n    type: 'function'", nameIdx);
  const block = segment.slice(start, next === -1 ? undefined : next);
  // Server marks the literal `as const`; BYOK does not. Everything else
  // (description, properties, required) must be identical.
  return block.replace("type: 'function' as const,", "type: 'function',");
}

const NEW_TOOLS = [
  'addScheduledTask',
  'rebalanceMissedTasks',
  'markHabitDone',
  'removeRechargeDate',
] as const;

test('server and BYOK workspace tools cover the full action allowlist', () => {
  const names = (source: string) =>
    [...workspaceToolsSegment(source).matchAll(/name: '(\w+)'/g)].map((m) => m[1]);
  assert.deepEqual(new Set(names(server)), AI_ACTION_ALLOWLIST);
  assert.deepEqual(new Set(names(byok)), AI_ACTION_ALLOWLIST);
  for (const name of NEW_TOOLS) {
    assert.equal(toolBlock(server, name), toolBlock(byok, name), `${name} schema parity`);
  }
  // BYOK must not filter the new tools back out of proposals.
  const validActions = byok.slice(
    byok.indexOf('const VALID_ACTIONS'),
    byok.indexOf(']);', byok.indexOf('const VALID_ACTIONS'))
  );
  for (const name of NEW_TOOLS) assert.match(validActions, new RegExp(`'${name}'`));
});

test('new tool schemas match the executor/agent-validation arg shapes', () => {
  const addTask = toolBlock(server, 'addScheduledTask');
  for (const field of ['title', 'date', 'slot', 'hours', 'isRest']) {
    assert.match(addTask, new RegExp(`\\b${field}: \\{ type:`), `addScheduledTask.${field}`);
  }
  assert.match(addTask, /required: \['title', 'date'\]/);

  const rebalance = toolBlock(server, 'rebalanceMissedTasks');
  assert.match(rebalance, /moves: \{\s+type: 'array'/);
  for (const field of ['taskId', 'title', 'toDate', 'toSlot', 'hours', 'isSplitPart']) {
    assert.match(rebalance, new RegExp(`\\b${field}: \\{ type:`), `move.${field}`);
  }
  assert.match(rebalance, /required: \['taskId', 'toDate'\]/);
  assert.match(rebalance, /required: \['moves'\]/);
  assert.match(rebalance, /1-10/);

  const habit = toolBlock(server, 'markHabitDone');
  for (const field of ['habitId', 'titleMatch', 'date']) {
    assert.match(habit, new RegExp(`\\b${field}: \\{ type:`), `markHabitDone.${field}`);
  }
  // habitId OR titleMatch: neither is individually required.
  assert.doesNotMatch(habit, /required:/);

  const remove = toolBlock(server, 'removeRechargeDate');
  assert.match(remove, /\bdate: \{ type:/);
  assert.match(remove, /required: \['date'\]/);
});

test('accountability metrics never auto-apply', () => {
  assert.equal(isAutoApplySafe('logStudySession'), false);
  assert.equal(isAutoApplySafe('logTechMinutes'), false);
  assert.equal(isAutoApplySafe('rebalanceMissedTasks'), false);
  assert.equal(isAutoApplySafe('markHabitDone'), false);
  assert.equal(isAutoApplySafe('removeRechargeDate'), false);
  assert.equal(isAutoApplySafe('addScheduledTask'), true);
});

test('canonical detail is generated from validated name and args', () => {
  assert.equal(
    describeAiActionDetail(
      'addScheduledTask',
      { title: 'Revise optics', date: '2027-01-03', slot: 'Anytime', hours: 1 },
      '2027-01-02'
    ),
    'addScheduledTask · "Revise optics" · 2027-01-03 · Anytime · 1h'
  );
  assert.equal(
    describeAiActionDetail('markHabitDone', { habitId: 'habit-1' }, '2027-01-02'),
    'markHabitDone · id habit-1 · 2027-01-02'
  );
  assert.equal(
    describeAiActionDetail(
      'markHabitDone',
      { titleMatch: 'Read', date: '2027-01-04' },
      '2027-01-02'
    ),
    'markHabitDone · exact title "Read" · 2027-01-04'
  );
  assert.equal(
    describeAiActionDetail('removeRechargeDate', { date: '2027-01-05' }),
    'removeRechargeDate · 2027-01-05'
  );
  // Plain moves ignore title/hours in the executor; split parts use them.
  assert.equal(
    describeAiActionDetail(
      'rebalanceMissedTasks',
      {
        moves: [
          { taskId: 't1', title: 'Ignored', hours: 9, toDate: '2027-01-06', toSlot: 'Off-Day' },
          {
            taskId: 't2',
            title: 'Optics part',
            hours: 1.5,
            toDate: '2027-01-07',
            toSlot: 'Morning',
            isSplitPart: true,
          },
        ],
      },
      '2027-01-02'
    ),
    'rebalanceMissedTasks · 2 moves · id t1 → 2027-01-06 Off-Day; ' +
      'id t2 split part "Optics part" 1.5h → 2027-01-07 Morning'
  );
});

test('canonical detail mirrors executor clamps for accountability logs', () => {
  assert.match(
    describeAiActionDetail(
      'logStudySession',
      { subject: 'Physics', chapter: 'Optics', topic: 'Lenses', durationMin: 9999 },
      '2027-01-02'
    ) ?? '',
    /^logStudySession · 2027-01-02 · 600m · Physics · Optics · Lenses · track main12/
  );
  assert.equal(
    describeAiActionDetail('logTechMinutes', { minutes: 44.6, mode: 'set' }, '2027-01-02'),
    'logTechMinutes · 2027-01-02 · set 45m'
  );
  assert.equal(describeAiActionDetail('deleteEverything', {}), null);
  assert.equal(describeAiActionDetail('addScheduledTask', null, '2027-01-02')?.includes('2027-01-02'), true);
});

test('confirmation cards show the canonical detail under the summary', () => {
  const assistant = read('src/components/ai/AiAssistantTab.tsx');
  const head = read('src/components/HeliumCommandHead.tsx');
  for (const source of [assistant, head]) {
    assert.match(source, /describeAiActionDetail\(/);
    assert.match(source, /Exact change: \{detail\}/);
    // Summary still renders, detail line comes after it in the card.
    assert.ok(source.indexOf('.summary}') < source.indexOf('Exact change: {detail}'));
  }
});

test('citations are https-only at extraction, passthrough, and render', () => {
  assert.equal(safeHttpsCitationUrl('https://example.com/a b'), 'https://example.com/a%20b');
  for (const bad of [
    'http://example.com',
    'javascript:alert(1)',
    'data:text/html,hi',
    'https://user:pass@example.com',
    '//example.com',
    'not a url',
    '',
    42,
    null,
  ]) {
    assert.equal(safeHttpsCitationUrl(bad), null, String(bad));
  }
  assert.deepEqual(
    sanitizeAiCitations([
      { url: 'https://example.com', title: 'Example' },
      { url: 'https://example.com', title: 'Duplicate' },
      { url: 'http://example.com', title: 'Insecure' },
      { url: 'javascript:alert(1)' },
      'junk',
      null,
    ]),
    [{ url: 'https://example.com/', title: 'Example' }]
  );
  assert.deepEqual(sanitizeAiCitations(undefined), []);

  // BYOK extraction and server-response passthrough both sanitize.
  assert.match(byok, /return sanitizeAiCitations\(raw\)/);
  assert.match(byok, /sources: sanitizeAiCitations\(data\.sources\)/);
  assert.match(byok, /sanitizeYouTubeAnalysis\(data, data\.citations,/);
  assert.match(byok, /citations: sanitizeAiCitations\(citations\)/);
  // Server extraction was already https-only; keep it that way.
  assert.match(server, /parsed\.protocol !== 'https:' \|\| parsed\.username \|\| parsed\.password/);
  // Stored threads render only sanitized sources.
  const assistant = read('src/components/ai/AiAssistantTab.tsx');
  assert.match(assistant, /const safeSources = sanitizeAiCitations\(message\.sources\)/);
  assert.match(assistant, /\{safeSources\.map\(\(source\)/);
  assert.doesNotMatch(assistant, /href=\{message\.sources/);
});
