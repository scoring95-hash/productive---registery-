import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { getAssistantBrief } from '../src/utils/momentum.ts';
import { createDefaultState } from '../src/data/defaults.ts';

test('after-midnight brief is a night brief, not morning', () => {
  const state = createDefaultState();
  const brief = getAssistantBrief(state, '2027-01-03', 0);
  assert.equal(brief.mode, 'night');
  assert.equal(brief.title, 'Night brief');
  assert.match(brief.prompt, /night brief/);
  assert.equal(getAssistantBrief(state, '2027-01-03', 9).mode, 'morning');
});

test('view and overlay loading states are labeled skeletons', () => {
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  assert.match(app, /Loading \$\{label\}…/);
  assert.match(app, /VIEW_LABELS\[activeTab\]/);
  assert.match(app, /OverlayLoading label="Quick Log"/);
  assert.match(app, /OverlayLoading label="Focus Mode"/);
  assert.doesNotMatch(app, /<Suspense fallback=\{null\}>/);
});

test('easy start greeting does not say good morning after midnight', () => {
  const easy = readFileSync(
    new URL('../src/components/EasyStartBar.tsx', import.meta.url),
    'utf8'
  );
  assert.match(easy, /hour < 5[\s\S]*'Still up'/);
});
