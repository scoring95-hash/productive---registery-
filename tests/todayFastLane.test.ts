import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../src/components/TodayView.tsx', import.meta.url), 'utf8');
test('today header controls are touch-sized and labelled', () => {
  assert.match(src, /h-11 w-11/);
  assert.match(src, /aria-label="Turn off Weekly Reset Mode"/);
  assert.match(src, /aria-label=\{`Turn off Light Day Mode/);
  assert.match(src, /aria-haspopup="menu"/);
  assert.match(src, /aria-label="Expand 24-hour budget"/);
  assert.match(src, /-day streak\. Counts any day/);
});
