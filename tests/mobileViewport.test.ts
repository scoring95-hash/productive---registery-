import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { keyboardCoveredHeight } from '../src/utils/mobileViewport.ts';

test('keyboard covered height is clamped and offset-aware', () => {
  assert.equal(keyboardCoveredHeight(800, 500, 0), 300);
  assert.equal(keyboardCoveredHeight(800, 760, 20), 20);
  assert.equal(keyboardCoveredHeight(800, 820, 0), 0);
});

test('mobile viewport sync runs on web and native, not only Capacitor', () => {
  const main = readFileSync('src/main.tsx', 'utf8');
  const native = readFileSync('src/native.ts', 'utf8');
  assert.match(main, /initMobileViewportSync\(\)/);
  assert.doesNotMatch(native, /pr-keyboard-open|pr-scrolling-down/);
});
