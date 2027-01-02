import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const grill = readFileSync('src/components/GrillMeView.tsx', 'utf8');

test('recall grading cannot double-advance spaced review for one card', () => {
  assert.match(grill, /gradedIndexRef\.current === index/);
  assert.match(grill, /gradedIndexRef\.current = index;/);
  assert.match(grill, /gradedIndexRef\.current = null;/);
});

test('recall keyboard reveal respects focused controls and key repeat', () => {
  assert.match(grill, /if \(e\.repeat\) return;/);
  assert.match(grill, /tag === 'BUTTON' \|\| tag === 'A'/);
  assert.match(grill, /isContentEditable/);
});

test('recall reveal requires an attempt or a deliberate second tap', () => {
  assert.match(grill, /const requestReveal = useCallback/);
  assert.match(grill, /No attempt yet — write your recall, or tap again if you recalled it aloud\./);
  assert.match(grill, /I recalled it aloud — reveal/);
  assert.match(grill, /onClick=\{requestReveal\}/);
});

test('recall inputs and card actions are labelled with 44px targets', () => {
  assert.match(grill, /aria-label="Your recall attempt"/);
  assert.match(grill, /aria-label="Card question"/);
  assert.match(grill, /aria-label="Card reference answer"/);
  assert.match(grill, /min-h-\[44px\] min-w-\[44px\]/);
  assert.match(grill, /Confirm delete/);
});
