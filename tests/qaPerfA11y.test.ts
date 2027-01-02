import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('lazy views and overlays expose labeled loading skeletons', () => {
  const app = read('src/App.tsx');
  assert.match(app, /function ViewLoading/);
  assert.match(app, /role="status"/);
  assert.match(app, /VIEW_LABELS\[activeTab\]/);
  for (const label of ['Quick Log', 'Plan Import', 'Quick Assistant', 'Search', 'Focus Mode']) {
    assert.match(app, new RegExp(`OverlayLoading label="${label}"`));
  }
  assert.doesNotMatch(app, /<Suspense fallback=\{null\}>/);
});

test('decorative orb pauses offscreen, in hidden tabs, and for reduced motion', () => {
  const orb = read('src/components/HeliumOrb3D.tsx');
  const css = read('src/index.css');
  assert.match(orb, /IntersectionObserver/);
  assert.match(orb, /visibilitychange/);
  assert.match(orb, /effectivelyPaused/);
  assert.match(css, /prefers-reduced-motion: no-preference/);
  assert.match(css, /\.pr-helium-orb:not\(\.pr-orb-paused\)/);
});

test('mobile secondary text and skeleton motion have accessibility guardrails', () => {
  const css = read('src/index.css');
  assert.match(css, /\.pr-modal-loading\{/);
  assert.match(css, /font-size:12px!important/);
  assert.match(css, /\.pr-ios-loading \.animate-pulse/);
  assert.match(css, /min-height: 44px/);
});
