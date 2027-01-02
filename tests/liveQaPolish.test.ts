import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createDefaultState } from '../src/data/defaults.ts';
import { getAssistantBrief, getHonestPaceDisplay } from '../src/utils/momentum.ts';

const read = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

const zeroMetrics = {
  todayHoursDone: 0,
  weekHoursDone: 0,
  roadmapDone: 0,
  dailyGoalsDone: 0,
  weeklyGoalsDone: 0,
  monthlyGoalsDone: 0,
  streak: 0,
};

test('pace with no work logged is honest, not 100/100', () => {
  const display = getHonestPaceDisplay({
    paceLabel: 'Ready to Start',
    paceScore: 100,
    metrics: zeroMetrics,
  });
  assert.equal(display.noWorkYet, true);
  assert.equal(display.label, 'No work logged yet');
  assert.doesNotMatch(display.scoreLabel, /100/);

  const real = getHonestPaceDisplay({
    paceLabel: 'On Track',
    paceScore: 72,
    metrics: { ...zeroMetrics, todayHoursDone: 1.5, weekHoursDone: 4 },
  });
  assert.equal(real.noWorkYet, false);
  assert.equal(real.label, 'On Track');
  assert.equal(real.scoreLabel, '72/100');

  const overview = read('src/components/OverviewView.tsx');
  assert.match(overview, /getHonestPaceDisplay\(lastCatchUp\)\.label/);
  assert.match(overview, /getHonestPaceDisplay\(lastCatchUp\)\.scoreLabel/);
  assert.doesNotMatch(overview, /\{lastCatchUp\.paceScore\}\/100/);
});

test('after-midnight brief uses rest copy, not morning/momentum copy', () => {
  const brief = getAssistantBrief(createDefaultState(), '2027-01-03', 0);
  assert.equal(brief.mode, 'night');
  assert.equal(brief.title, 'Night brief');
  assert.match(brief.headline, /late/i);
  assert.match(brief.headline, /rest/i);
  assert.doesNotMatch(brief.headline, /morning|momentum/i);

  const easy = read('src/components/EasyStartBar.tsx');
  assert.match(easy, /hour < 5[\s\S]*'Still up'/);
  assert.match(easy, /rest counts too/);
  const hub = read('src/components/MomentumHub.tsx');
  assert.match(hub, /brief\.mode === 'night' \? MoonStar/);
});

test('AI tab transition is a labeled skeleton, not a blank card', () => {
  const hub = read('src/components/FreefallAIView.tsx');
  assert.match(hub, /role="status"/);
  assert.match(hub, /aria-busy="true"/);
  assert.match(hub, /animate-pulse/);
  assert.match(hub, /Loading \{tabs\.find/);
  assert.doesNotMatch(hub, /Loading this section/);
});

test('assistant trust copy shows once and duplicate Stop is gone', () => {
  const assistant = read('src/components/ai/AiAssistantTab.tsx');
  assert.equal(
    assistant.split('Changes preview first. You confirm.').length - 1,
    1,
    'trust copy rendered once in the Assistant tab'
  );
  assert.doesNotMatch(assistant, /Changes always wait for your confirmation/);
  assert.equal(
    assistant.split('onClick={stopGeneration}').length - 1,
    1,
    'one Stop action while generating'
  );
  assert.doesNotMatch(assistant, /Chats & advanced \(\$\{threads\.length\}\)/);
});

test('notebook empty state is compact with one canonical New Note', () => {
  const notebook = read('src/components/ai/NotebookLMTab.tsx');
  // Top bar + editor-empty state only; empty Sources/Ask no longer repeat it.
  assert.equal(notebook.split('> New Note').length - 1, 2);
  assert.match(notebook, /allSources\.length === 0 \? 'items-start'/);
  assert.match(
    notebook,
    /allSources\.length === 0 \? '' : 'min-h-\[500px\] lg:min-h-\[560px\]'/
  );
  assert.match(notebook, /activeSources\.length > 0 && \(\s*<div className="space-y-1\.5">/);
  // Preserved accessibility improvements from the parallel lane.
  assert.match(notebook, /aria-pressed=\{viewMode === 'studio'\}/);
  assert.match(notebook, /aria-pressed=\{mobilePane === pane\.id\}/);
  assert.match(notebook, /aria-label="Send question"/);
});

test('setup hides on-device download when unsupported and explains blocked engines', () => {
  const desktop = read('src/components/ai/DesktopAppTab.tsx');
  assert.match(desktop, /const edgeUnsupported = edgeSnap\.webGpuSupported === false/);
  assert.match(desktop, /edgeUnsupported \? \(/);
  assert.match(desktop, /On-Device AI — unsupported in this browser/);
  assert.match(desktop, /model download is hidden/);
  assert.match(desktop, /badge: edgeUnsupported \? 'Unsupported'/);
  assert.match(
    desktop,
    /Selected engine · unsupported here — Local Coach answers now/
  );
  assert.match(desktop, /paused by Shield — Local Coach answers now/);
});
