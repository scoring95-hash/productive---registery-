import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  ASSISTANT_SCOPE_COPY,
  getProposedActionGroup,
  groupProposedActions,
} from '../src/utils/assistantContext.ts';

const read = (path: string) => readFileSync(path, 'utf8');

test('proposed changes group by destination in manager order', () => {
  assert.equal(getProposedActionGroup('logStudySession'), 'Today & plan');
  assert.equal(getProposedActionGroup('addChapterItem'), 'Roadmap & goals');
  assert.equal(getProposedActionGroup('addErrorLogEntry'), 'Tests & mistakes');
  assert.equal(getProposedActionGroup('generateErrorFlashcards'), 'Recall');
  assert.equal(getProposedActionGroup('markHabitDone'), 'Habits & recovery');
  assert.equal(getProposedActionGroup('setAppTheme'), 'App settings');
  const groups = groupProposedActions([
    { name: 'addGrillCard' },
    { name: 'logStudySession' },
    { name: 'addScheduledTest' },
  ]);
  assert.deepEqual(
    groups.map((entry) => entry.group),
    ['Today & plan', 'Tests & mistakes', 'Recall']
  );
});

test('assistant trust copy appears once per screen, scope copy elsewhere', () => {
  const assistant = read('src/components/ai/AiAssistantTab.tsx');
  const hub = read('src/components/FreefallAIView.tsx');
  assert.equal(ASSISTANT_SCOPE_COPY, 'Plan · log · review · quiz · rebalance');
  assert.equal(assistant.split('Changes preview first. You confirm.').length - 1, 1);
  assert.match(assistant, /ASSISTANT_SCOPE_COPY/);
  assert.doesNotMatch(hub, /Changes preview first\. You confirm\./);
  assert.match(hub, /Built-in central manager: plan · log · review · quiz · rebalance\./);
});

test('proposed changes have grouped headings and sticky waiting bar', () => {
  const assistant = read('src/components/ai/AiAssistantTab.tsx');
  assert.match(assistant, /groupProposedActions\(message\.actions\)/);
  assert.match(assistant, /sticky top-0 z-10/);
  assert.match(assistant, /Proposed changes \(\{pendingActions\.length\} waiting\)/);
  assert.match(assistant, /Confirm all \(\{pendingActions\.length\}\)/);
  assert.match(assistant, /Skip all/);
});

test('setup says who answers now when selected cloud engine is paused', () => {
  const setup = read('src/components/ai/DesktopAppTab.tsx');
  assert.match(setup, /paused by Shield — Local Coach answers now/);
  assert.match(setup, /key needed for cloud — Local Coach answers now/);
  assert.match(setup, /Answering now as fallback · click to select/);
  // API setup remains present.
  assert.match(setup, /Assistant Setup/);
});

test('grouping parity in command head and quick assistant, workflow outcomes shown', () => {
  const head = read('src/components/HeliumCommandHead.tsx');
  const quick = read('src/components/FreefallQuickModal.tsx');
  const assistant = read('src/components/ai/AiAssistantTab.tsx');
  assert.match(head, /groupProposedActions\(actionsState\)/);
  assert.match(quick, /groupProposedActions\(turn\.actions\)/);
  assert.match(head, /\{group\} · \{groupActions\.filter/);
  assert.match(quick, /\{group\} · \{groupActions\.filter/);
  assert.match(assistant, /Outcome: a realistic day plan · effort stays yours/);
  assert.match(assistant, /Outcome: active recall, one question at a time/);
  assert.match(assistant, /\{workflow\.outcome\}/);
});
