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
