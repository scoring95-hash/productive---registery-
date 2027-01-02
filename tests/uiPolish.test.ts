import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path: string) => readFileSync(path, 'utf8');

test('focus dialog scrolls internally with actions outside the scroll area', () => {
  const focus = read('src/components/FocusModeOverlay.tsx');
  assert.match(focus, /pr-focus-shell h-\[100dvh\] max-h-\[100dvh\] overflow-hidden/);
  assert.match(focus, /pr-focus-main min-h-0 flex-1 overflow-y-auto/);
  const mainEnd = focus.indexOf('</main>');
  const actions = focus.indexOf('pr-focus-actions');
  assert.ok(mainEnd > -1 && actions > mainEnd, 'actions render after the scrolling main');
});

test('two-minute focus shows its target and countdown before starting', () => {
  const focus = read('src/components/FocusModeOverlay.tsx');
  assert.match(focus, /Target 02:00/);
  assert.match(focus, /twoMinuteRemainingSec/);
  assert.match(focus, /Start 2-minute focus/);
});

test('notebook right column reflows instead of clipping and empty exports disable', () => {
  const notebook = read('src/components/ai/NotebookLMTab.tsx');
  assert.match(notebook, /lg:col-span-12 xl:col-span-4/);
  assert.match(notebook, /disabled=\{activeSources\.length === 0\}/);
  assert.match(notebook, /Copy YouTube URLs/);
  assert.match(notebook, /save YouTube videos in the/);
});

test('youtube copy names the library and notebook, embed referrer policy preserved', () => {
  const youtube = read('src/components/ai/YouTubeStudioTab.tsx');
  assert.match(youtube, /YouTube Library \(/);
  assert.match(youtube, /feeds into your .*Notebook notes/);
  assert.match(youtube, /referrerPolicy="strict-origin-when-cross-origin"/);
});

test('assistant composer does not stick over the log and send looks disabled when empty', () => {
  const assistant = read('src/components/ai/AiAssistantTab.tsx');
  assert.doesNotMatch(assistant, /sticky bottom-0/);
  assert.match(assistant, /cursor-not-allowed border-line bg-surface-muted text-ink-muted/);
  assert.match(assistant, /visibleMessages/);
});

test('recall cannot start an empty round', () => {
  const grill = read('src/components/GrillMeView.tsx');
  assert.match(grill, /disabled=\{availablePool\.length === 0\}/);
  assert.match(grill, /No cards match this filter yet/);
});

test('toast auto-dismisses and sits below the top bar', () => {
  const toast = read('src/components/Toast.tsx');
  assert.match(toast, /setTimeout\(\(\) => dismissRef\.current\(\), durationMs\)/);
  assert.match(toast, /bottom: 'auto'/);
  assert.match(toast, /aria-label="Dismiss notification"/);
});
