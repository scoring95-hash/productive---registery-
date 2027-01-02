import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { scheduleIdlePrefetch, shouldPrefetch } from '../src/utils/prefetch';

const read = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('prefetch respects Data Saver and slow connections', () => {
  assert.equal(shouldPrefetch(undefined), true);
  assert.equal(shouldPrefetch({ effectiveType: '4g' }), true);
  assert.equal(shouldPrefetch({ saveData: true, effectiveType: '4g' }), false);
  assert.equal(shouldPrefetch({ effectiveType: '2g' }), false);
  assert.equal(shouldPrefetch({ effectiveType: 'slow-2g' }), false);
});

test('idle prefetch schedules once and can be cancelled', () => {
  const scheduledRef: { current: (() => void) | null } = { current: null };
  let cancelled = false;
  const fakeWindow = {
    navigator: {},
    requestIdleCallback: (cb: () => void) => {
      scheduledRef.current = cb;
      return 7;
    },
    cancelIdleCallback: () => {
      cancelled = true;
    },
  } as unknown as Window;
  let loads = 0;
  const cancel = scheduleIdlePrefetch(() => {
    loads += 1;
  }, fakeWindow);
  assert.equal(loads, 0);
  scheduledRef.current?.();
  assert.equal(loads, 1);
  cancel();
  assert.equal(cancelled, true);
});

test('only Quick Log, Search, and Focus chunks are idle-prefetched', () => {
  const app = read('src/App.tsx');
  const block = app.match(/scheduleIdlePrefetch\(\(\) => \{([\s\S]*?)\}\)/)?.[1] ?? '';
  assert.match(block, /QuickLogModal/);
  assert.match(block, /CommandPalette/);
  assert.match(block, /FocusModeOverlay/);
  assert.doesNotMatch(block, /YouTube|Notebook|FreefallAIView/);
  assert.match(read('package.json'), /"budget": "node scripts\/check-chunk-budget\.mjs"/);
});
