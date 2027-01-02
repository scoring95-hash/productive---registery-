import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// DOM focus behavior guards. No jsdom/browser test runner in this repo yet, so
// these source guards pin the focus contract each overlay must keep:
// capture trigger -> move focus inside -> trap Tab -> Escape closes -> restore.
// The screenshot matrix (headless Chromium via CDP) covers the visual side;
// replace these with real DOM tests if a browser test runner is adopted.
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('command palette captures, focuses, traps, escapes, and restores focus', () => {
  const palette = read('src/components/CommandPalette.tsx');
  assert.match(palette, /previousFocusRef\.current = document\.activeElement/);
  assert.match(palette, /inputRef\.current\?\.focus\(\)/);
  assert.match(palette, /e\.shiftKey && document\.activeElement === first/);
  assert.match(palette, /!e\.shiftKey && document\.activeElement === last/);
  assert.match(palette, /e\.key === 'Escape'/);
  assert.match(palette, /previousFocusRef\.current\?\.focus\?\.\(\)/);
  assert.match(palette, /role="dialog"/);
  assert.match(palette, /aria-modal="true"/);
});

test('focus mode overlay captures, traps, escapes, and restores focus', () => {
  const focus = read('src/components/FocusModeOverlay.tsx');
  assert.match(focus, /document\.activeElement instanceof HTMLElement/);
  assert.match(focus, /event\.shiftKey && document\.activeElement === first/);
  assert.match(focus, /!event\.shiftKey && document\.activeElement === last/);
  assert.match(focus, /event\.key === 'Escape'/);
  assert.match(focus, /previouslyFocused\?\.focus\(\{ preventScroll: true \}\)/);
  assert.match(focus, /role="dialog"/);
  assert.match(focus, /aria-modal="true"/);
});

test('mobile left sidebar drawer traps focus and closes on Escape', () => {
  const topBar = read('src/components/TopBar.tsx');
  assert.match(topBar, /e\.shiftKey && document\.activeElement === first/);
  assert.match(topBar, /!e\.shiftKey && document\.activeElement === last/);
  assert.match(topBar, /e\.key === 'Escape'/);
  assert.match(topBar, /role="dialog"/);
  assert.match(topBar, /aria-modal="true"/);
});

test('quick log uses native modal dialog semantics', () => {
  const quickLog = read('src/components/QuickLogModal.tsx');
  assert.match(quickLog, /<dialog/);
  assert.match(quickLog, /dialog\.showModal\(\)/);
  assert.match(quickLog, /dialog\.close\(\)/);
});

test('main content is a focusable skip target after tab switches', () => {
  const app = read('src/App.tsx');
  assert.match(app, /id="main-content"/);
  assert.match(app, /tabIndex=\{-1\}/);
});
