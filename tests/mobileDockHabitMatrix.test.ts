import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path: string) => readFileSync(path, 'utf8');

test('mobile main content reserves full floating-dock clearance', () => {
  const css = read('src/index.css');
  // Dock footprint token includes the safe-area inset.
  assert.match(css, /--pr-mobile-dock-clearance: calc\(6\.75rem \+ var\(--pr-safe-bottom\)\)/);
  // The unlayered mobile #main-content rule (which beats Tailwind pb-28)
  // must use that clearance, not the old 2rem that left content covered.
  assert.match(css, /#main-content \{[^}]*padding-bottom: var\(--pr-mobile-dock-clearance\)/s);
  assert.doesNotMatch(css, /#main-content \{[^}]*padding-bottom: calc\(var\(--pr-safe-bottom\) \+ 2rem\)/s);
  // Dock remains mobile-only; no bottom tab bar replaces the sidebar.
  assert.match(css, /@media \(min-width: 1024px\) \{\s*\.pr-floating-actions \{\s*display: none;/);
  const dock = read('src/components/FloatingQuickActions.tsx');
  assert.match(dock, /pr-floating-actions lg:hidden/);
});

test('coarse-pointer 44px targets do not inflate dense habit matrices', () => {
  const css = read('src/index.css');
  assert.match(css, /button:not\(\.pr-dense-controls button\)[^{]*\{\s*min-height: 44px !important;/);
  assert.match(css, /button:not\(\.pr-dense-controls button\)[^{]*\{\s*min-width: 44px !important;/);
});

test('week day selector buttons can shrink inside their seven columns', () => {
  const css = read('src/index.css');
  assert.match(css, /\.pr-day-selector > button \{\s*min-width: 0 !important;/);
  const panel = read('src/components/HabitChecklistPanel.tsx');
  assert.match(panel, /pr-day-selector grid grid-cols-7/);
  assert.match(panel, /min-h-\[46px\] w-full min-w-0/);
});

test('habit matrix sticky layers are opaque, ordered, and isolated', () => {
  const css = read('src/index.css');
  assert.match(css, /\.pr-habit-matrix-scroll \{[^}]*isolation: isolate;/s);
  assert.match(css, /\.pr-habit-sticky-day \{[^}]*background-color: var\(--bg-surface\);/s);

  const matrix = read('src/components/MonthlyHabitMatrix.tsx');
  assert.match(matrix, /pr-dense-controls pr-habit-matrix-scroll/);
  // Corner above habit headers above day column.
  assert.match(matrix, /sticky left-0 top-0 z-30/);
  assert.match(matrix, /sticky top-0 z-20 w-\[42px\]/);
  assert.match(matrix, /pr-habit-sticky-day sticky left-0 z-10/);
  // No translucent sticky day backgrounds for cells to show through.
  assert.doesNotMatch(matrix, /bg-(boards|primary)-soft\/75/);
  // Momentum graph header sticks opaquely with the habit headers.
  assert.match(matrix, /sticky top-0 z-20 flex h-\[39px\][^"]*bg-surface-muted px-3/);
  // Select and recharge are separate equal hit areas with pressed state.
  assert.match(matrix, /aria-label=\{`Select \$\{row\.dateKey\}`\}/);
  assert.match(matrix, /aria-pressed=\{row\.isRecharge\}/);
});
