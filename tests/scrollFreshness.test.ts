import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = readFileSync(
  new URL('../src/components/ScrollFreshness.tsx', import.meta.url),
  'utf8'
);

test('scroll reveal registers added panel roots and batches mutations', () => {
  assert.match(source, /root\.matches\('\.pr-panel, \.pr-card'\)/);
  assert.match(source, /pendingRoots/);
  assert.match(source, /requestAnimationFrame\(flushPendingRoots\)/);
  assert.match(source, /cancelAnimationFrame\(registerFrame\)/);
});

test('scroll progress avoids redundant back-to-top state updates', () => {
  assert.match(source, /showBackToTopRef/);
  assert.match(source, /shouldShowBackToTop !== showBackToTopRef\.current/);
  assert.match(source, /aria-hidden=\{!showBackToTop\}/);
  assert.match(source, /\{ passive: true \}/);
});
