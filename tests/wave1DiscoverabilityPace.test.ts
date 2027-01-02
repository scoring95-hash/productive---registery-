import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createDefaultState } from '../src/data/defaults.ts';
import { getNextBestAction } from '../src/utils/nextAction.ts';
import { getDailyPlanCounts } from '../src/utils/planCounts.ts';

const read = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('starter blocks are an existing plan, not a set-up-your-first-plan state', () => {
  const state = createDefaultState();
  const today = Object.keys(state.dailyLogs)[0];
  const counts = getDailyPlanCounts(state, today);
  assert.equal(counts.focusTotal, 3);
  assert.equal(counts.targetMin, 390);

  const next = getNextBestAction(state, today);
  assert.notEqual(next.action.title, 'Set up your first plan');
  assert.equal(next.action.kind, 'focus-block');
  assert.match(next.action.title, /Start Block 1/);
});

test('YouTube, Notebook, and Assistant Setup are plain-label nav destinations', () => {
  const topBar = read('src/components/TopBar.tsx');
  assert.match(topBar, /label: 'YouTube study room'/);
  assert.match(topBar, /label: 'Notebook'/);
  assert.match(topBar, /label: 'Assistant Setup'/);
  assert.equal(topBar.split('aria-label="Assistant tools"').length - 1, 2);
  assert.match(topBar, /window\.sessionStorage\.setItem\('pr-ai-section', section\)/);
  assert.match(topBar, /window\.dispatchEvent\(new Event\('pr-ai-navigate'\)\)/);
});

test('Pace ring is visibly labelled and summary does not repeat the pace label', () => {
  const head = read('src/components/HeliumCommandHead.tsx');
  assert.match(head, />\s*Pace\s*<\/p>/);
  assert.match(head, /noWorkYet \? 'No pace yet'/);
  assert.doesNotMatch(
    head,
    /todayHoursTarget\}h today · \{paceDisplayLabel\}/
  );
});
