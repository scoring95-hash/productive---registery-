import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getActionDestination,
  pruneAiThreads,
  WELCOME_MESSAGE,
  type AiChatThread,
} from '../src/utils/aiChatStorage';

const NOW = Date.parse('2027-01-03T00:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;

function thread(updatedAt: string, messages: AiChatThread['messages']): AiChatThread {
  return { id: 't1', title: 'Chat', updatedAt, messages };
}

test('undated messages inherit thread retention instead of living forever', () => {
  const old = thread(new Date(NOW - 40 * DAY).toISOString(), [
    WELCOME_MESSAGE,
    { id: 'm1', role: 'user', content: 'undated old' },
    { id: 'm2', role: 'user', content: 'bad stamp', createdAt: 'not-a-date' },
  ]);
  const fresh = thread(new Date(NOW - DAY).toISOString(), [
    { id: 'm3', role: 'user', content: 'undated fresh' },
  ]);
  // Old thread itself is pruned by updatedAt; fresh undated message is kept.
  const result = pruneAiThreads([old, fresh], 30, NOW);
  assert.equal(result.length, 1);
  assert.deepEqual(result[0].messages.map((m) => m.id), ['m3']);
});

test('dated messages prune by their own stamp, welcome always kept', () => {
  const t = thread(new Date(NOW).toISOString(), [
    WELCOME_MESSAGE,
    { id: 'old', role: 'assistant', content: 'old', createdAt: new Date(NOW - 40 * DAY).toISOString() },
    { id: 'new', role: 'assistant', content: 'new', createdAt: new Date(NOW - DAY).toISOString() },
  ]);
  const [result] = pruneAiThreads([t], 30, NOW);
  assert.deepEqual(result.messages.map((m) => m.id), ['welcome', 'new']);
});

test('retention disabled keeps everything', () => {
  const t = thread(new Date(NOW - 400 * DAY).toISOString(), [
    { id: 'm1', role: 'user', content: 'keep' },
  ]);
  assert.equal(pruneAiThreads([t], 0, NOW)[0].messages.length, 1);
});

test('every proposed action maps to its real destination', () => {
  assert.equal(getActionDestination('completeGoal').tab, 'overview');
  assert.equal(getActionDestination('updateChapterStatus').tab, 'syllabus');
  assert.equal(getActionDestination('generateErrorFlashcards').tab, 'grill');
  assert.equal(getActionDestination('setAppTheme').tab, 'customize');
  assert.equal(getActionDestination('markHabitDone').tab, 'today');
  assert.equal(getActionDestination('rebalanceMissedTasks').tab, 'today');
});
