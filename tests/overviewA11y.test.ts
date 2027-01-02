import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const overview = readFileSync(new URL('../src/components/OverviewView.tsx', import.meta.url), 'utf8');

test('overview metric cards use valid phrasing content inside buttons', () => {
  const start = overview.indexOf('aria-label="Key metrics"');
  const end = overview.indexOf('<MomentumHub />');
  assert.ok(start >= 0 && end > start);
  assert.doesNotMatch(overview.slice(start, end), /<p[\s>]/);
});

test('overview small actions keep 44px targets and named phase progress', () => {
  assert.match(overview, /inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-alert\/10/);
  assert.ok(overview.includes('aria-label={`Open ${phase.title} in Roadmap`}'));
  assert.match(overview, /role="progressbar" aria-label=\{`\$\{phase\.title\} completion`\}/);
});
