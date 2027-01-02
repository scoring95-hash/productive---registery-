import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AGENT_PACKET_SCHEMA,
  createAgentPacket,
  getAgentAccessInfo,
  validateAgentPacket,
} from '../server/agentPacket.mjs';

test('MCP agent access info is stateless, private by default, and never auto-applies', () => {
  const info = getAgentAccessInfo('https://example.test');
  assert.equal(info.defaultMode, 'private');
  assert.equal(info.livePersonalDataAccess, false);
  assert.equal(info.liveWrites, false);
  assert.equal(info.autoApply, false);
  assert.equal(info.mcpEndpoint, 'https://example.test/mcp');
  assert.equal(AGENT_PACKET_SCHEMA.maxActions, 10);
});

test('MCP packet creation validates scopes and redacts summaries', () => {
  const created = createAgentPacket({
    source: 'Linked AI',
    proposalScopes: ['tasks', 'habits'],
    actions: [
      {
        name: 'addScheduledTask',
        args: { title: 'Revise optics', date: '2027-01-03', slot: 'Anytime', hours: 1 },
        summary: 'Add task for person@example.com',
      },
      {
        name: 'markHabitDone',
        args: { habitId: 'habit-1', date: '2027-01-02' },
        summary: 'Mark revision done',
      },
    ],
  });
  assert.equal(created.ok, true);
  assert.equal(created.autoApply, false);
  assert.doesNotMatch(JSON.stringify(created), /person@example\.com/);

  const wrongScope = createAgentPacket({
    proposalScopes: ['tasks'],
    actions: [{ name: 'markHabitDone', args: { habitId: 'habit-1' }, summary: 'Mark done' }],
  });
  assert.equal(wrongScope.ok, false);
});

test('MCP packet validation rejects secrets, unknown actions, and invalid dates', () => {
  assert.equal(validateAgentPacket({
    format: 'productive-registry-action-packet',
    version: 1,
    source: 'AI',
    actions: [{ name: 'navigateToTab', args: { tab: 'today' }, summary: 'Open' }],
  }).ok, false);
  assert.equal(validateAgentPacket(JSON.stringify({
    format: 'productive-registry-action-packet',
    version: 1,
    source: 'AI',
    actions: [{
      name: 'addScheduledTask',
      args: { title: 'X', date: '2027-02-30', apiKey: 'secret-value' },
      summary: 'Add X',
    }],
  })).ok, false);
});

test('MCP packet validation matches in-app strict types, enums, and secret fields', () => {
  const base = { format: 'productive-registry-action-packet', version: 1, source: 'AI' };
  const bad = [
    { ...base, actions: [{ name: 'setMvdMode', args: { enabled: 'false' }, summary: 'MVD' }] },
    { ...base, actions: [{ name: 'logStudySession', args: { subject: 'Physics', durationMin: '60' }, summary: 'Log' }] },
    { ...base, actions: [{ name: 'updateChapterStatus', args: { chapterId: 'c1', status: 'Finished' }, summary: 'Done' }] },
    { ...base, actions: [{ name: 'addScheduledTask', args: { title: 'X', date: '2027-01-03', apiKeyValue: 123 }, summary: 'Add' }] },
    { ...base, source: 42, actions: [{ name: 'addGoalItem', args: { title: 'Goal' }, summary: 'Goal' }] },
  ];
  for (const packet of bad) assert.equal(validateAgentPacket(packet).ok, false);
  const redacted = createAgentPacket({
    source: 'AI',
    proposalScopes: ['tasks'],
    actions: [{ name: 'addScheduledTask', args: { title: 'Revise', date: '2027-01-03' }, summary: 'token eyJabcdefghij.abcdefghij.abcdefghij' }],
  });
  assert.equal(redacted.ok, true);
  assert.doesNotMatch(JSON.stringify(redacted), /eyJabcdefghij/);
});
