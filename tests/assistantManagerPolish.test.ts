import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  ASSISTANT_SCOPE_COPY,
  getProposedActionGroup,
  groupProposedActions,
} from '../src/utils/assistantContext.ts';

const read = (path: string) => readFileSync(path, 'utf8');

test('proposed changes group by destination in manager order', () => {
  assert.equal(getProposedActionGroup('logStudySession'), 'Today & plan');
  assert.equal(getProposedActionGroup('addChapterItem'), 'Roadmap & goals');
  assert.equal(getProposedActionGroup('addErrorLogEntry'), 'Tests & mistakes');
  assert.equal(getProposedActionGroup('generateErrorFlashcards'), 'Recall');
  assert.equal(getProposedActionGroup('markHabitDone'), 'Habits & recovery');
  assert.equal(getProposedActionGroup('setAppTheme'), 'App settings');
  const groups = groupProposedActions([
    { name: 'addGrillCard' },
    { name: 'logStudySession' },
    { name: 'addScheduledTest' },
  ]);
  assert.deepEqual(
    groups.map((entry) => entry.group),
    ['Today & plan', 'Tests & mistakes', 'Recall']
  );
});

test('assistant trust copy appears once per screen, scope copy elsewhere', () => {
  const assistant = read('src/components/ai/AiAssistantTab.tsx');
  const hub = read('src/components/FreefallAIView.tsx');
  assert.equal(ASSISTANT_SCOPE_COPY, 'Plan · log · review · quiz · rebalance');
  assert.equal(assistant.split('Changes preview first. You confirm.').length - 1, 1);
  assert.match(assistant, /ASSISTANT_SCOPE_COPY/);
  assert.doesNotMatch(hub, /Changes preview first\. You confirm\./);
  // Scope list lives once, in the Assistant card; the hub help keeps
  // the central-manager framing without repeating the list.
  assert.match(hub, /Built-in central manager for your whole workspace\./);
  assert.doesNotMatch(hub, /plan · log · review · quiz · rebalance/);
});

test('proposed changes have grouped headings and sticky waiting bar', () => {
  const assistant = read('src/components/ai/AiAssistantTab.tsx');
  assert.match(assistant, /groupProposedActions\(message\.actions\)/);
  assert.match(assistant, /sticky top-0 z-10/);
  assert.match(assistant, /Proposed changes \(\{pendingActions\.length\} waiting\)/);
  assert.match(assistant, /Confirm all \(\{pendingActions\.length\}\)/);
  assert.match(assistant, /Skip all/);
});

test('setup says who answers now when selected cloud engine is paused', () => {
  const setup = read('src/components/ai/DesktopAppTab.tsx');
  assert.match(setup, /paused by Shield — Local Coach answers now/);
  assert.match(setup, /key needed for cloud — Local Coach answers now/);
  assert.match(setup, /Answering now as fallback · click to select/);
  // API setup remains present.
  assert.match(setup, /Assistant Setup/);
});

test('grouping parity in command head and quick assistant, workflow outcomes shown', () => {
  const head = read('src/components/HeliumCommandHead.tsx');
  const quick = read('src/components/FreefallQuickModal.tsx');
  const assistant = read('src/components/ai/AiAssistantTab.tsx');
  assert.match(head, /groupProposedActions\(actionsState\)/);
  assert.match(quick, /groupProposedActions\(turn\.actions\)/);
  assert.match(head, /\{group\} · \{groupActions\.filter/);
  assert.match(quick, /\{group\} · \{groupActions\.filter/);
  assert.match(assistant, /Outcome: a realistic day plan · effort stays yours/);
  assert.match(assistant, /Outcome: active recall, one question at a time/);
  assert.match(assistant, /\{workflow\.outcome\}/);
});

test('wave4: overview quick-start, trust dedupe, server-ai copy, toast, composer', () => {
  const overview = read('src/components/OverviewView.tsx');
  const momentum = read('src/components/MomentumHub.tsx');
  const helium = read('src/components/HeliumCommandHead.tsx');
  const gemini = read('src/utils/geminiHelium.ts');
  const toast = read('src/components/Toast.tsx');
  const css = read('src/index.css');
  // Existing starter plan: optional switch, no numbered steps.
  assert.match(overview, /const hasExistingPlan = planCounts\.focusTotal > 0/);
  assert.match(overview, /const showQuickStartSteps = isFirstRun && !hasExistingPlan/);
  assert.match(overview, /Optional: switch template/);
  assert.match(overview, /\{showQuickStartSteps && \(/);
  // Repeated trust line removed from MomentumHub, kept in Helium.
  assert.doesNotMatch(momentum, /Changes preview first\. You confirm\./);
  assert.match(helium, /Changes preview first\. You confirm\./);
  // Header copy: Server AI default, key optional, Setup tab named;
  // API setup itself remains (asserted in the setup test above).
  assert.doesNotMatch(gemini, /Personal Assistant · Add Key/);
  assert.match(
    gemini,
    /Server AI is the default when configured; a personal key is optional in Assistant → Setup, and the Assistant answers locally meanwhile\./
  );
  // Scope list renders once on the Assistant screen: the shared copy in
  // the Assistant card, never repeated in the hub header/help above it.
  const assistant = read('src/components/ai/AiAssistantTab.tsx');
  const hub = read('src/components/FreefallAIView.tsx');
  assert.equal(assistant.split('{dryRun ? \'Preview only — nothing will be applied.\' : ASSISTANT_SCOPE_COPY}').length - 1, 1);
  assert.doesNotMatch(assistant, /Plan · log · review · quiz · rebalance/);
  assert.doesNotMatch(hub, /ASSISTANT_SCOPE_COPY|Plan · log · review · quiz · rebalance/);
  // Toast no longer top-anchored over the page title.
  assert.doesNotMatch(toast, /4\.75rem/);
  assert.match(css, /\.pr-toast-mobile-offset\{\s*top:auto!important;/);
  // Phone composer in flow, opaque, workflows fully in page flow.
  // Anchor on the final <=430px block so earlier sticky/translucent
  // composer rules cannot satisfy these assertions by accident.
  const phoneBlock = css.slice(css.lastIndexOf('@media (max-width:430px){'));
  assert.match(phoneBlock, /\.pr-ios-assistant-stage,\.pr-assistant-stage\{\s*height:auto!important;max-height:none!important;min-height:0!important;/);
  assert.match(phoneBlock, /\.pr-assistant-workflows\{max-height:none!important;overflow:visible!important\}/);
  assert.match(phoneBlock, /\.pr-assistant-log\{max-height:38dvh\}/);
  assert.match(
    phoneBlock,
    /\.pr-assistant-composer\{\s*position:static!important;box-shadow:none!important;\s*background:var\(--bg-surface\)!important;\s*backdrop-filter:none!important;-webkit-backdrop-filter:none!important;\s*\}/
  );
});
