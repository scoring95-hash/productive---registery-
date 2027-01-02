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

test('overview order is Easy Start, Assistant head, Progress/metrics, then Momentum', () => {
  const overview = read('src/components/OverviewView.tsx');
  const easy = overview.indexOf('<EasyStartBar />');
  const helium = overview.indexOf('<HeliumCommandHead');
  const metrics = overview.indexOf('aria-label="Key metrics"');
  const momentum = overview.indexOf('<MomentumHub />');
  assert.ok(easy > -1 && helium > easy, 'Assistant head follows Easy Start');
  assert.ok(metrics > helium, 'Progress/metrics follow the Assistant head');
  assert.ok(momentum > metrics, 'Momentum follows Progress/metrics');
  assert.equal(overview.split('<MomentumHub />').length - 1, 1, 'Momentum rendered once');
});

test('momentum has no duplicate log button and backup card only when due', () => {
  const momentum = read('src/components/MomentumHub.tsx');
  assert.doesNotMatch(momentum, /Log in seconds/);
  assert.doesNotMatch(momentum, /openQuickLog/);
  assert.match(momentum, /\{backup\.due && \(/);
  assert.match(momentum, /Protected backup/);
});

test('easy start replaces the 2-minute tile once all blocks are done', () => {
  const easy = read('src/components/EasyStartBar.tsx');
  assert.match(easy, /allBlocksDone && !timer \? \(/);
  assert.match(easy, /Review mistakes/);
  assert.match(easy, /setActiveTab\('tests'\)/);
  assert.match(easy, /Plan tomorrow/);
  assert.match(easy, /openPersonalAssistant\(/);
  // The low-energy tile still exists while blocks remain.
  assert.match(easy, /Just 2 minutes/);
});

test('completing a block with 0 minutes never auto-credits the target', () => {
  const today = read('src/components/TodayView.tsx');
  const overview = read('src/components/OverviewView.tsx');
  assert.doesNotMatch(today, /Math\.round\(targetMin\)/);
  assert.doesNotMatch(overview, /log\.minutesLogged === 0 \? Math\.round/);
  assert.match(today, /completed: !block\.completed,/);
  assert.match(overview, /updateBlock\(selectedDate, b\.id, \{ completed: true \}\)/);
  assert.match(today, /0 minutes logged — add your actual minutes/);
  assert.match(overview, /0 minutes logged — add your actual minutes/);
});

test('app error boundary handles chunk loads with one guarded auto-reload', () => {
  const app = read('src/App.tsx');
  assert.match(app, /class AppErrorBoundary extends React\.Component/);
  assert.match(app, /ChunkLoadError\|Loading chunk\|dynamically imported module/);
  assert.match(app, /pr-chunk-reload-attempted/);
  assert.match(app, /sessionStorage\.getItem\(CHUNK_RELOAD_GUARD_KEY\)/);
  assert.match(app, /Update available/);
  assert.match(app, /Something went wrong/);
  assert.match(app, /window\.location\.reload\(\)/);
  // Around the views (keyed by tab) and around the root.
  assert.match(app, /<AppErrorBoundary key=\{activeTab\}>/);
  assert.ok(
    app.split('<AppErrorBoundary').length - 1 >= 2,
    'boundary wraps both views and root'
  );
});
