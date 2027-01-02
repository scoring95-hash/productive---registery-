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

test('toast auto-dismisses and sits above the floating actions, not over the title', () => {
  const toast = read('src/components/Toast.tsx');
  const css = read('src/index.css');
  assert.match(toast, /setTimeout\(\(\) => dismissRef\.current\(\), durationMs\)/);
  // Wave4: the old top offset covered the Overview page title.
  assert.doesNotMatch(toast, /4\.75rem|bottom: 'auto'/);
  assert.match(css, /\.pr-toast-mobile-offset\{\s*top:auto!important;/);
  assert.match(css, /bottom:calc\(var\(--pr-mobile-dock-clearance/);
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

test('command palette shortcuts help lists only shortcuts with real handlers', () => {
  const palette = read('src/components/CommandPalette.tsx');
  const app = read('src/App.tsx');
  const studyContext = read('src/context/StudyContext.tsx');

  // The help list itself: exactly these keys, nothing invented.
  const block = palette.match(/const KEYBOARD_SHORTCUTS[^=]*= \[([\s\S]*?)\];/)?.[1] ?? '';
  const listed = [...block.matchAll(/keys: '([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(listed, [
    '⌘/Ctrl+K',
    '⌘/Ctrl+J',
    'Alt+F',
    'Alt+L',
    'Alt+1–7',
    'Alt+P',
    '↑↓ · Enter',
    'Esc',
  ]);

  // Each listed shortcut has a real handler behind it.
  assert.match(app, /\(e\.metaKey \|\| e\.ctrlKey\) && e\.key\.toLowerCase\(\) === 'k'/);
  assert.match(app, /\(e\.metaKey \|\| e\.ctrlKey\) && e\.key\.toLowerCase\(\) === 'j'/);
  assert.match(app, /e\.altKey && !e\.metaKey && !e\.ctrlKey && !e\.shiftKey/);
  assert.match(app, /e\.key\.toLowerCase\(\) === 'f'/);
  assert.match(app, /e\.key\.toLowerCase\(\) === 'p'/);
  assert.match(app, /digit >= 1 && digit <= TAB_ORDER\.length/);
  assert.match(studyContext, /isPlainAltShortcut\(e, 'l'\)/);
  assert.match(palette, /e\.key === 'ArrowDown'/);
  assert.match(palette, /e\.key === 'ArrowUp'/);
  assert.match(palette, /e\.key === 'Enter'/);
  assert.match(palette, /e\.key === 'Escape'/);
  // Alt shortcuts really are ignored while typing, as the help notes.
  assert.match(palette, /Alt shortcuts pause while typing/);

  // Visible on an empty query and for shortcuts/help queries only,
  // rendered as a labelled section outside the listbox options.
  assert.match(palette, /const showShortcuts = !normalizedQuery \|\| isHelpQuery\(normalizedQuery\)/);
  assert.match(palette, /'shortcuts'/);
  assert.match(palette, /'help'/);
  assert.match(palette, /\{showShortcuts && \(/);
  assert.match(palette, /aria-labelledby="command-palette-shortcuts-heading"/);
  assert.match(palette, /id="command-palette-shortcuts-heading"/);
  assert.ok(
    palette.indexOf('pr-command-palette-shortcuts') > palette.indexOf('id="command-palette-list"'),
    'shortcuts section renders after (outside) the listbox'
  );
  // A help query shows shortcut-bearing commands, not an Assistant ask.
  assert.match(palette, /if \(isHelpQuery\(q\)\) \{[\s\S]*?return commands\.filter\(\(c\) => c\.shortcut\);/);
});

test('command palette search matches synonyms and keeps instant scrolling', () => {
  const palette = read('src/components/CommandPalette.tsx');
  // Synonym pairs for the main destinations.
  assert.match(palette, /ai: \['ai', 'assistant', 'gemini'\]/);
  assert.match(palette, /assistant: \['assistant', 'ai'\]/);
  assert.match(palette, /yt: \['youtube'\]/);
  assert.match(palette, /youtube: \['youtube', 'video'\]/);
  assert.match(palette, /notebooklm: \['notebook'\]/);
  assert.match(palette, /recall: \['recall', 'grill', 'flashcards'\]/);
  assert.match(palette, /grill: \['grill', 'recall', 'flashcards'\]/);
  assert.match(palette, /roadmap: \['roadmap', 'syllabus', 'chapters'\]/);
  assert.match(palette, /syllabus: \['syllabus', 'roadmap', 'chapters'\]/);
  assert.match(palette, /privacy: \['privacy', 'discreet', 'offline', 'passcode'\]/);
  assert.match(palette, /theme: \['theme', 'appearance', 'dark', 'light'\]/);
  assert.match(palette, /backup: \['backup', 'export', 'restore'\]/);
  // Matching goes through the synonym-aware helper, and short tokens like
  // 'ai' must start a word so they do not match 'daily'.
  assert.match(palette, /tokens\.every\(\(tk\) => tokenMatchesHaystack\(tk, hay, hayWords\)\)/);
  assert.match(palette, /hayWords\.some\(\(word\) => word\.startsWith\(alt\)\)/);
  // Active option still scrolls instantly, never smoothly.
  assert.match(palette, /scrollIntoView\(\{ block: 'nearest' \}\)/);
  assert.doesNotMatch(palette, /behavior: 'smooth'/);
  // Combobox a11y wiring is preserved.
  assert.match(palette, /role="combobox"/);
  assert.match(palette, /aria-activedescendant=/);
  assert.match(palette, /role="listbox"/);
  assert.match(palette, /aria-selected=\{active\}/);
});

test('focus mode never substitutes a block for an orphaned timer or traps focus behind a disabled start', () => {
  const focus = read('src/components/FocusModeOverlay.tsx');
  assert.match(focus, /blocks\.find\(\(b\) => b\.id === timer\.slot && !b\.isRecovery\) \?\? null/);
  assert.match(focus, /timerBlockMissing/);
  assert.match(focus, /Saved focus timer/);
  assert.match(focus, /still log the whole minutes/);
  assert.match(focus, /primaryRef\.current && !primaryRef\.current\.disabled/);
  assert.match(focus, /View Today to add a block/);
  assert.match(focus, /No focus block yet/);
});

test('discreet mode title cannot be unmasked by title sync', () => {
  const ctx = read('src/context/StudyContext.tsx');
  assert.match(ctx, /data-privacy-blur'\) === 'true'\) return;/);
  for (const p of ['src/App.tsx','src/components/CommandPalette.tsx','src/components/FreefallQuickModal.tsx','src/components/PrivacySettingsPanel.tsx']) {
    assert.doesNotMatch(read(p), /hover to peek|Hover any area to peek/);
  }
});
