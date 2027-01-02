import assert from 'node:assert/strict';
import test from 'node:test';
import { createDefaultState } from '../src/data/defaults';
import {
  buildAgentSummary,
  canImportAgentPacket,
  canShareAgentSummary,
  decideProposal,
  defaultAgentAccessSettings,
  defaultAgentAccessStore,
  disconnectAllAgents,
  editPendingProposal,
  enforceGlobalPrivacyGate,
  importAgentPacket,
  normalizeAgentAccessStore,
  parseAgentPacket,
  setAgentAccessMode,
  shouldAutoApplyPacket,
} from '../src/utils/agentAccess';
import { stripSecretFields } from '../src/utils/privacy';

function packet(actions: unknown[], extra: Record<string, unknown> = {}): string {
  return JSON.stringify({
    format: 'productive-registry-action-packet',
    version: 1,
    source: 'Test Linked AI',
    reason: 'Plan today',
    actions,
    ...extra,
  });
}

test('linked AI defaults Private and global Private overrides connected settings', () => {
  const settings = defaultAgentAccessSettings();
  assert.equal(settings.mode, 'private');
  assert.equal(canShareAgentSummary(settings), false);
  assert.equal(canImportAgentPacket(settings), false);
  assert.equal(shouldAutoApplyPacket(), false);

  const ask = { ...settings, mode: 'ask' as const };
  assert.equal(canShareAgentSummary(ask), true);
  assert.equal(canImportAgentPacket(ask), true);
  assert.equal(canShareAgentSummary(ask, { privacyMode: 'private' }), false);
  assert.equal(canImportAgentPacket(ask, { strictOffline: true }), false);
});

test('scoped summary includes only enabled categories, actionable IDs, and no answers/secrets', () => {
  const state = createDefaultState();
  state.habits = [{ id: 'habit-1', label: 'Revise person@example.com' }];
  state.habitLogs = {};
  state.customGrillCards = [{
    id: 'card-1', subject: 'Physics', chapter: 'Optics', level: 'Core',
    question: 'What is focal length?', answer: 'SECRET ANSWER', reviewDueDate: '2027-01-01',
  }];
  const settings = {
    ...defaultAgentAccessSettings(),
    mode: 'ask' as const,
    readScopes: ['habits', 'recall'] as const,
  };
  const summary = buildAgentSummary(state, { ...settings, readScopes: [...settings.readScopes] }, '2027-01-02');
  assert.ok(summary);
  const text = JSON.stringify(summary);
  assert.match(text, /habit-1/);
  assert.match(text, /card-1/);
  assert.doesNotMatch(text, /SECRET ANSWER|person@example\.com/);
  assert.equal((summary.categories as Record<string, unknown>).today, undefined);
});

test('packet validation enforces format, scopes, unknown/secret fields, dates, and references', () => {
  const state = createDefaultState();
  state.scheduledTasks = [{ id: 'task-1', date: '2027-01-02', slot: 'Anytime', title: 'Revise optics', done: false }];
  const settings = { ...defaultAgentAccessSettings(), mode: 'ask' as const };

  const ok = parseAgentPacket(packet([
    { name: 'completeTask', args: { taskId: 'task-1' }, summary: 'Complete optics' },
  ]), settings, {}, state);
  assert.equal(ok.ok, true);

  assert.equal(parseAgentPacket(packet([
    { name: 'navigateToTab', args: { tab: 'today' }, summary: 'Open today' },
  ]), settings, {}, state).ok, false);
  assert.equal(parseAgentPacket(packet([
    { name: 'addScheduledTest', args: { title: 'Mock', scheduledDate: '2027-02-30' }, summary: 'Add mock' },
  ]), { ...settings, proposalScopes: ['tests'] }, {}, state).ok, false);
  assert.equal(parseAgentPacket(packet([
    { name: 'completeTask', args: { taskId: 'missing' }, summary: 'Complete missing' },
  ]), settings, {}, state).ok, false);
  assert.equal(parseAgentPacket(packet([
    { name: 'addScheduledTask', args: { title: 'X', date: '2027-01-03', apiKey: 'secret-value' }, summary: 'Add X' },
  ]), settings, {}, state).ok, false);
  assert.equal(parseAgentPacket(packet([
    { name: 'addScheduledTask', args: { title: 'X', date: '2027-01-03', surprise: true }, summary: 'Add X' },
  ]), settings, {}, state).ok, false);
});

test('import queues once, edit revalidates, Private cancels, disconnect clears scopes', () => {
  const state = createDefaultState();
  let store = setAgentAccessMode(defaultAgentAccessStore(), 'ask');
  const text = packet([
    { name: 'addScheduledTask', args: { title: 'Revise optics', date: '2027-01-03', slot: 'Anytime', hours: 1 }, summary: 'Add optics task' },
    { name: 'addGrillCard', args: { subject: 'Physics', chapter: 'Optics', question: 'Q?', answer: 'A' }, summary: 'Add recall card' },
  ]);
  const imported = importAgentPacket(store, text, {}, state);
  assert.equal(imported.error, undefined);
  assert.ok(imported.proposal);
  store = imported.store;
  assert.equal(store.proposals[0].status, 'pending');
  assert.equal(importAgentPacket(store, text, {}, state).error, 'This exact packet is already waiting for approval.');

  const edited = editPendingProposal(
    store,
    imported.proposal.id,
    [{ ...imported.proposal.actions[0], summary: 'Add one focused optics task' }],
    {},
    state
  );
  assert.equal(edited.error, undefined);
  store = edited.store;
  assert.equal(store.proposals[0].actions.length, 1);

  store = enforceGlobalPrivacyGate(store, { privacyMode: 'private' });
  assert.equal(store.proposals[0].status, 'cancelled-private-mode');

  store = disconnectAllAgents(store);
  assert.equal(store.settings.mode, 'private');
  assert.deepEqual(store.settings.readScopes, []);
  assert.deepEqual(store.settings.proposalScopes, []);
});

test('expired proposals normalize closed and backup stripping excludes agent store', () => {
  const store = normalizeAgentAccessStore({
    version: 1,
    settings: { mode: 'trusted', readScopes: ['today', 'bogus'], proposalScopes: ['log'] },
    proposals: [{
      id: 'p1', createdAt: '2027-01-01T00:00:00Z', expiresAt: '2027-01-02T00:00:00Z',
      source: 'AI', fingerprint: 'x', status: 'pending',
      actions: [{ id: 'a1', name: 'addScheduledTask', args: { title: 'X', date: '2027-01-03' }, summary: 'Add X' }],
    }],
    audit: [],
  }, Date.parse('2027-01-03T00:00:00Z'));
  assert.equal(store.settings.mode, 'ask');
  assert.deepEqual(store.settings.readScopes, ['today']);
  assert.equal(store.proposals[0].status, 'expired');

  const decided = decideProposal(store, 'p1', 'rejected', 'Rejected.');
  assert.equal(decided.proposals[0].status, 'rejected');
  assert.deepEqual(
    stripSecretFields({ title: 'Keep', pr_agent_access_v1: { mode: 'ask' }, nested: { agentAccess: {} } }),
    { title: 'Keep', nested: {} }
  );
});
