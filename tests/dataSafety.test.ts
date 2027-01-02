import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createDefaultState, STATE_VERSION, STORAGE_KEY } from '../src/data/defaults';
import {
  clearWorkspaceOverwriteBlock,
  getWorkspaceOverwriteBlock,
  inspectStoredWorkspace,
  isValidDateKey,
  loadState,
  saveState,
  splitTimerAtMidnight,
  timerMinutesFloor,
} from '../src/utils/storage';
import {
  cancelPendingProposals,
  defaultAgentAccessSettings,
  defaultAgentAccessStore,
  editPendingProposal,
  importAgentPacket,
  parseAgentPacket,
  setAgentAccessMode,
} from '../src/utils/agentAccess';
import { resolveExactTitleMatch } from '../src/utils/aiActionGuard';

function packet(actions: unknown[]): string {
  return JSON.stringify({
    format: 'productive-registry-action-packet',
    version: 1,
    source: 'Test Linked AI',
    actions,
  });
}

test('corrupt, invalid, and future workspaces are classified, never treated as empty', () => {
  assert.equal(inspectStoredWorkspace(null).status, 'empty');
  assert.equal(inspectStoredWorkspace('{not json').status, 'corrupt');
  assert.equal(inspectStoredWorkspace('{"version":3}').status, 'invalid');
  assert.equal(
    inspectStoredWorkspace(JSON.stringify({ ...createDefaultState(), version: STATE_VERSION + 1 })).status,
    'future'
  );
  assert.equal(inspectStoredWorkspace(JSON.stringify(createDefaultState())).status, 'ok');
  assert.match(inspectStoredWorkspace('{not json').message ?? '', /NOT been overwritten/);
});

test('saveState refuses to overwrite a corrupt workspace until explicit replacement', () => {
  const store = new Map<string, string>([[STORAGE_KEY, '{corrupt-workspace']]);
  const localStorageStub = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
  const g = globalThis as Record<string, unknown>;
  const prevWindow = g.window;
  const prevLocalStorage = g.localStorage;
  g.window = { localStorage: localStorageStub, dispatchEvent: () => true };
  g.localStorage = localStorageStub;
  try {
    loadState();
    assert.ok(getWorkspaceOverwriteBlock());
    const blocked = saveState(createDefaultState());
    assert.equal(blocked.ok, false);
    assert.equal(store.get(STORAGE_KEY), '{corrupt-workspace');

    clearWorkspaceOverwriteBlock();
    assert.equal(saveState(createDefaultState()).ok, true);
    assert.notEqual(store.get(STORAGE_KEY), '{corrupt-workspace');
  } finally {
    clearWorkspaceOverwriteBlock();
    g.window = prevWindow;
    g.localStorage = prevLocalStorage;
  }
});

test('timer minutes floor and midnight split never inflate or credit overnight time', () => {
  assert.equal(timerMinutesFloor(59), 0);
  assert.equal(timerMinutesFloor(91), 1);
  assert.equal(timerMinutesFloor(119), 1);
  assert.equal(isValidDateKey('2027-02-30'), false);
  assert.equal(isValidDateKey('2027-02-28'), true);

  const started = new Date(2027, 0, 2, 23, 30, 0).getTime();
  const timer = {
    dateKey: '2027-01-02',
    slot: 'block1',
    running: true,
    accumulatedSec: 0,
    startedAtMs: started,
  };
  // Reopened next morning: only 23:30–24:00 counts, timer stops.
  const reopened = splitTimerAtMidnight(timer, new Date(2027, 0, 3, 9, 0, 0).getTime(), false);
  assert.equal(reopened?.minutesToLog, 30);
  assert.equal(reopened?.nextTimer, null);

  // App open across midnight: remainder carries into today.
  const carried = splitTimerAtMidnight(timer, new Date(2027, 0, 3, 0, 10, 30).getTime(), true);
  assert.equal(carried?.minutesToLog, 30);
  assert.equal(carried?.nextTimer?.dateKey, '2027-01-03');
  assert.equal(carried?.nextTimer?.accumulatedSec, 630);

  assert.equal(splitTimerAtMidnight({ ...timer, dateKey: '2027-01-03' }, Date.now(), true), null);
});

test('linked AI rejects coerced/invalid field types and enums', () => {
  const state = createDefaultState();
  const settings = {
    ...defaultAgentAccessSettings(),
    mode: 'ask' as const,
    proposalScopes: ['log', 'tasks', 'plan', 'roadmap', 'goals', 'errors', 'recall'] as const,
  };
  const ask = { ...settings, proposalScopes: [...settings.proposalScopes] };
  const bad: unknown[][] = [
    [{ name: 'setMvdMode', args: { enabled: 'false' }, summary: 'x' }],
    [{ name: 'updateChapterStatus', args: { titleMatch: 'Optics', status: 'Banana' }, summary: 'x' }],
    [{ name: 'addScheduledTask', args: { title: 123, date: '2027-01-03' }, summary: 'x' }],
    [{ name: 'logStudySession', args: { subject: 'Physics', durationMin: '60' }, summary: 'x' }],
    [{ name: 'logStudySession', args: { subject: 'Physics', durationMin: 60, track: 'everything' }, summary: 'x' }],
    [{ name: 'addGoalItem', args: { title: 'Goal', horizon: 'yearly' }, summary: 'x' }],
    [{ name: 'addChapterItem', args: { title: 'Optics', classLevel: 9 }, summary: 'x' }],
    [{ name: 'rescheduleTask', args: { titleMatch: 'Optics' }, summary: 'x' }],
    [{ name: 'generateErrorFlashcards', args: { limit: 2.5 }, summary: 'x' }],
  ];
  for (const actions of bad) {
    assert.equal(parseAgentPacket(packet(actions), ask, {}, state).ok, false, JSON.stringify(actions));
  }
});

test('exact title resolution is shared and substring matches are rejected', () => {
  const state = createDefaultState();
  state.scheduledTasks = [
    { id: 't1', date: '2027-01-02', slot: 'Anytime', title: 'Optics revision', done: false },
    { id: 't2', date: '2027-01-02', slot: 'Anytime', title: 'Optics', done: false },
    { id: 't3', date: '2027-01-02', slot: 'Anytime', title: 'Done thing', done: true },
  ];
  const settings = { ...defaultAgentAccessSettings(), mode: 'ask' as const };

  const exact = parseAgentPacket(
    packet([{ name: 'completeTask', args: { titleMatch: ' optics ' }, summary: 'x' }]),
    settings,
    {},
    state
  );
  assert.equal(exact.ok, true);
  assert.equal(
    resolveExactTitleMatch(state.scheduledTasks.filter((t) => !t.done), 'Optics').match?.id,
    't2'
  );
  assert.equal(
    parseAgentPacket(
      packet([{ name: 'completeTask', args: { titleMatch: 'Optic' }, summary: 'x' }]),
      settings,
      {},
      state
    ).ok,
    false
  );
  // Already-done records cannot be completed again by ID.
  assert.equal(
    parseAgentPacket(
      packet([{ name: 'completeTask', args: { taskId: 't3' }, summary: 'x' }]),
      settings,
      {},
      state
    ).ok,
    false
  );
});

test('expired proposals cannot be edited and workspace replacement cancels pending', () => {
  const state = createDefaultState();
  let store = setAgentAccessMode(defaultAgentAccessStore(), 'ask');
  const imported = importAgentPacket(
    store,
    packet([{ name: 'addScheduledTask', args: { title: 'Revise', date: '2027-01-03' }, summary: 'x' }]),
    {},
    state
  );
  assert.ok(imported.proposal);
  store = imported.store;

  const expiredStore = {
    ...store,
    proposals: store.proposals.map((p) => ({ ...p, expiresAt: '2020-01-01T00:00:00.000Z' })),
  };
  const edited = editPendingProposal(expiredStore, imported.proposal.id, imported.proposal.actions, {}, state);
  assert.match(edited.error ?? '', /expired/);
  assert.equal(edited.store.proposals[0].status, 'expired');

  const cancelled = cancelPendingProposals(store, 'Workspace replaced by backup restore.');
  assert.equal(cancelled.proposals[0].status, 'cancelled-private-mode');
});

test('approval queue shows validated arguments and all pending proposals', () => {
  const panel = readFileSync('src/components/AgentAccessPanel.tsx', 'utf8');
  assert.match(panel, /JSON\.stringify\(action\.args\)/);
  assert.doesNotMatch(panel, /store\.proposals\.slice\(0, 10\)/);
  assert.match(panel, /expiresAt\) <= Date\.now\(\)/);

  const privacyPanel = readFileSync('src/components/PrivacySettingsPanel.tsx', 'utf8');
  assert.match(privacyPanel, /setRestorePreview\(null\)/);
  assert.match(privacyPanel, /setRestorePassphrase\(''\)/);
  assert.match(privacyPanel, /removal\.ok/);

  const quickAsk = readFileSync('src/components/FreefallQuickModal.tsx', 'utf8');
  assert.match(quickAsk, /generationRef/);
  assert.match(quickAsk, /updateAiThreadActionStatuses/);
});
