import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { buildPrivacyChecklist } from '../src/utils/privacy';
import { createDefaultState } from '../src/data/defaults';
import {
  buildHeliumAiContext,
  buildHeliumSituationBrief,
  resolveHeliumEngineRoute,
  runHeliumCommand,
} from '../src/utils/heliumBrain';
import { analyzeErrorPatterns } from '../src/utils/localAiAssist';

const desktop = readFileSync('src/components/ai/DesktopAppTab.tsx', 'utf8');
const notebook = readFileSync('src/components/ai/NotebookLMTab.tsx', 'utf8');
const helium = readFileSync('src/utils/heliumBrain.ts', 'utf8');
const localAssist = readFileSync('src/utils/localAiAssist.ts', 'utf8');
const privacyPanel = readFileSync('src/components/PrivacySettingsPanel.tsx', 'utf8');
const agentPanel = readFileSync('src/components/AgentAccessPanel.tsx', 'utf8');

test('Assistant Setup does not claim a blocked/needs-key engine is active everywhere', () => {
  assert.match(desktop, /paused by Shield — Local Coach answers now/);
  assert.match(desktop, /key needed for cloud — Local Coach answers now/);
  assert.match(desktop, /Cloud reasoning is paused by Strict Offline Shield/);
  assert.match(desktop, /page memory only \(lost on reload\)/);
});

test('Save/Test key actions are disabled for empty, short, or Shield-blocked states', () => {
  assert.match(desktop, /const canSaveKey = trimmedKeyLength >= 16/);
  assert.match(desktop, /disabled=\{!canSaveKey\}/);
  assert.match(desktop, /disabled=\{!canTestKey\}/);
  assert.match(desktop, /heliumStatus !== 'offline-shield'/);
  // A saved/server key can still be tested with an empty field, and the
  // just-saved secret is cleared out of the input.
  assert.match(desktop, /savedKeyExists \|\| heliumStatus === 'server-ready'/);
  assert.match(desktop, /setKeyInput\(''\)/);
});

test('Privacy switches are named and empty clear actions are disabled', () => {
  assert.match(privacyPanel, /aria-label="Discreet Mode"/);
  assert.match(privacyPanel, /aria-label="Strict Offline Shield"/);
  assert.match(privacyPanel, /disabled=\{loadingBuckets \|\| !hasAssistantChats\}/);
  assert.match(privacyPanel, /disabled=\{auditCount === 0\}/);
  // The AI-config bucket Clear button actually clears config + API key.
  assert.match(privacyPanel, /bucket\.id === 'config'[\s\S]*clearLocalConfigData\(\)/);
  // Backup scope and passphrase-gated actions are explicit.
  assert.match(privacyPanel, /does not include Assistant chats, notebook notes, monthly files, Linked AI/);
  assert.match(privacyPanel, /backupPassphrase\.trim\(\)\.length < 10/);
  assert.match(privacyPanel, /disabled=\{backupBusy \|\| !restorePassphrase\}/);
});

test('Linked AI controls are inactive while private, paused, or globally blocked', () => {
  assert.match(agentPanel, /const readScopesDisabled = isBlocked/);
  assert.match(agentPanel, /const proposalScopesDisabled = isBlocked \|\| settings\.mode !== 'ask'/);
  assert.match(agentPanel, /checked items are saved choices, not current sharing/);
  assert.match(agentPanel, /const modeDisabled = globalBlocked && mode\.id !== 'private'/);
  assert.match(agentPanel, /disabled=\{globalBlocked \|\| settings\.mode === 'private'\}/);
  assert.match(agentPanel, /No read scopes selected/);
  assert.match(agentPanel, /Select at least one proposal scope above/);
  assert.match(agentPanel, /disabled=\{alreadyDisconnected\}/);
});

test('privacy checklist distinguishes paused from private and lists enabled context', () => {
  const paused = buildPrivacyChecklist({
    vaultEncrypted: false,
    strictOffline: false,
    keyMode: 'session',
    backupDue: false,
    lastBackupAt: null,
    linkedAi: { mode: 'ask', paused: true, readScopes: 2, proposalScopes: 1, pending: 1 },
    aiContextFlags: { roadmap: true, errors: true, youtube: false, notes: false },
  });
  assert.match(paused.find((i) => i.id === 'linked-ai')?.detail ?? '', /Paused — linked AI gets nothing/);
  assert.match(paused.find((i) => i.id === 'linked-ai')?.detail ?? '', /stay queued/);
  assert.match(paused.find((i) => i.id === 'ai-sharing')?.detail ?? '', /roadmap titles, mistake summaries/);
  assert.match(paused.find((i) => i.id === 'backup')?.detail ?? '', /workspace plan\/logs only/);

  const shielded = buildPrivacyChecklist({
    vaultEncrypted: true,
    strictOffline: true,
    keyMode: 'persistent',
    backupDue: false,
    lastBackupAt: '2027-01-01T00:00:00.000Z',
    linkedAi: { mode: 'ask', paused: false, readScopes: 2, proposalScopes: 1, pending: 0 },
    aiContextFlags: { roadmap: true, errors: false, youtube: false, notes: false },
  });
  assert.match(shielded.find((i) => i.id === 'ai-sharing')?.detail ?? '', /checked context categories stay inactive/);
  assert.match(shielded.find((i) => i.id === 'linked-ai')?.detail ?? '', /Private — linked AI gets nothing/);
});

test('Helium freeform routing only uses cloud for selected Gemini outside Private/Shield', () => {
  const balanced = { mode: 'balanced' as const, strictOffline: false };
  const priv = { mode: 'private' as const, strictOffline: true };
  const shielded = { mode: 'balanced' as const, strictOffline: true };
  assert.equal(
    resolveHeliumEngineRoute({ provider: 'gemini', privacy: balanced, cloudReady: true, edgeReady: false }),
    'cloud-gemini'
  );
  // Needs-key Gemini, Private, and Shield all stay local — never cloud.
  assert.equal(
    resolveHeliumEngineRoute({ provider: 'gemini', privacy: balanced, cloudReady: false, edgeReady: false }),
    'local-coach'
  );
  assert.equal(
    resolveHeliumEngineRoute({ provider: 'gemini', privacy: priv, cloudReady: true, edgeReady: false }),
    'local-coach'
  );
  assert.equal(
    resolveHeliumEngineRoute({ provider: 'gemini', privacy: shielded, cloudReady: true, edgeReady: false }),
    'local-coach'
  );
  // Non-Gemini providers use their own engine route, not cloud.
  assert.equal(
    resolveHeliumEngineRoute({ provider: 'browser-edge', privacy: balanced, cloudReady: true, edgeReady: true }),
    'browser-edge'
  );
  assert.equal(
    resolveHeliumEngineRoute({ provider: 'browser-edge', privacy: priv, cloudReady: true, edgeReady: true }),
    'browser-edge'
  );
  assert.equal(
    resolveHeliumEngineRoute({ provider: 'browser-edge', privacy: balanced, cloudReady: true, edgeReady: false }),
    'local-coach'
  );
  assert.equal(
    resolveHeliumEngineRoute({ provider: 'openjarvis', privacy: balanced, cloudReady: true, edgeReady: false }),
    'openjarvis'
  );
  assert.equal(
    resolveHeliumEngineRoute({ provider: 'openjarvis', privacy: priv, cloudReady: true, edgeReady: false }),
    'local-coach'
  );
  assert.equal(
    resolveHeliumEngineRoute({ provider: 'local-coach', privacy: balanced, cloudReady: true, edgeReady: true }),
    'local-coach'
  );
  // Context is built through scopeAiContext with the user's flags.
  assert.match(helium, /scopeAiContext\(/);
  assert.match(helium, /privacy\.aiContextFlags/);
});

test('Helium AI context respects aiContextFlags categories', () => {
  const state = createDefaultState();
  const today = Object.keys(state.dailyLogs)[0] ?? '2027-01-02';
  state.chapters.push({
    id: 'ch-1',
    subject: 'Physics',
    classLevel: 12,
    title: 'Rotational Mechanics',
    status: 'Priority Pending',
    isBridge: false,
    highRoi: true,
  });
  state.errorLog.push({
    id: 'err-1',
    date: today,
    subject: 'Physics',
    chapter: 'Rotational Mechanics',
    summary: 'Sign error in torque direction',
    mistakeType: 'Conceptual',
    takeaway: 'Fix the axis first',
    status: 'Revisit',
  });
  state.youtubeSources = [
    {
      id: 'yt-1',
      videoId: 'abc',
      url: 'https://example.invalid/watch',
      title: 'Torque Masterclass',
      author: 'Creator',
      thumbnailUrl: '',
      subject: 'Physics',
      chapter: 'Rotational Mechanics',
      userNotes: '',
      summary: '',
      keyConcepts: [],
      actionPlan: [],
      notebookNotes: '',
      flashcards: [],
      citations: [],
      watched: false,
      createdAt: `${today}T00:00:00.000Z`,
    },
  ];
  const brief = buildHeliumSituationBrief(state, today);

  const allOff = buildHeliumAiContext(state, today, brief, {
    roadmap: false,
    errors: false,
    youtube: false,
    notes: false,
  });
  assert.deepEqual(allOff.pendingChapters, []);
  assert.deepEqual(allOff.openErrors, []);
  assert.deepEqual(allOff.videos, []);
  assert.deepEqual(allOff.localNotes, []);
  assert.doesNotMatch(JSON.stringify(allOff), /Rotational Mechanics|Torque Masterclass/);

  const allOn = buildHeliumAiContext(state, today, brief, {
    roadmap: true,
    errors: true,
    youtube: true,
    notes: false,
  });
  assert.match(JSON.stringify(allOn.pendingChapters), /Rotational Mechanics/);
  assert.match(JSON.stringify(allOn.openErrors), /Sign error/);
  assert.match(JSON.stringify(allOn.videos), /Torque Masterclass/);
});

test('freeform Helium command and error analysis make no fetch when cloud is not allowed', async () => {
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = (async () => {
    fetchCalls += 1;
    throw new Error('network must not be used in this test');
  }) as typeof fetch;
  try {
    const state = createDefaultState();
    const today = Object.keys(state.dailyLogs)[0] ?? '2027-01-02';
    state.errorLog.push({
      id: 'err-1',
      date: today,
      subject: 'Physics',
      chapter: 'Optics',
      summary: 'Lens sign convention mix-up',
      mistakeType: 'Conceptual',
      takeaway: 'Draw the ray diagram first',
      status: 'Revisit',
    });
    // Default prefs in Node: balanced, errors category off, no key/server.
    const insight = await analyzeErrorPatterns(state);
    assert.equal(insight.engineLabel, 'Local Coach · On-device');
    const res = await runHeliumCommand({
      prompt: 'Explain how photosynthesis works in simple words',
      state,
      selectedDate: today,
    });
    assert.equal(res.usedCloud, false);
    assert.equal(fetchCalls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
  // Error-pattern engine call is gated on the errors flag.
  assert.match(localAssist, /flags\.errors\s*\?\s*await runActiveLocalModel/);
});

test('Notebook checked/export defaults follow aiContextFlags and Ask shows its destination', () => {
  assert.match(notebook, /id\.startsWith\('note:'\)\) return aiContextFlags\.notes/);
  assert.match(notebook, /id\.startsWith\('yt:'\)\) return aiContextFlags\.youtube/);
  assert.match(notebook, /id === 'ws:errors'\) return aiContextFlags\.errors/);
  assert.match(notebook, /id === 'ws:roadmap'\) return aiContextFlags\.roadmap/);
  assert.match(notebook, /useState\(\s*\(\) => getPrivacyPrefs\(\)\.aiContextFlags\.errors\s*\)/);
  assert.match(notebook, /useState\(\s*\(\) => getPrivacyPrefs\(\)\.aiContextFlags\.youtube\s*\)/);
  assert.match(notebook, /useState\(\s*\(\) => getPrivacyPrefs\(\)\.aiContextFlags\.notes\s*\)/);
  // Visible destination line rendered before the Ask form.
  assert.match(notebook, /\{askDestination\}/);
  assert.match(notebook, /Destination: cloud Personal Assistant/);
  assert.match(notebook, /Destination: this device only/);
  assert.match(notebook, /Destination: your local server/);
  assert.ok(
    notebook.indexOf('{askDestination}') < notebook.indexOf('void handleStudioAsk();'),
    'destination line must appear before the Ask submit handler in the form'
  );
});

test('Desktop saving a key does not switch engine, headline is truthful, MCP is a pointer', () => {
  const saveBlock = desktop.slice(
    desktop.indexOf('const handleSaveGeminiKey'),
    desktop.indexOf('const handleClearGeminiKey')
  );
  assert.doesNotMatch(saveBlock, /setActiveProvider\('gemini'\)/);
  assert.doesNotMatch(saveBlock, /provider: 'gemini'/);
  assert.match(saveBlock, /selected engine is unchanged/);
  // Headline claims server readiness only in the server-ready branch.
  assert.match(desktop, /heliumStatus === 'server-ready'\s*\?\s*'Server AI is ready by default/);
  assert.match(desktop, /Server AI is not configured yet and no personal key is saved/);
  assert.doesNotMatch(desktop, /central manager everywhere\. Server AI is ready by default/);
  // Linked AI/MCP is a one-line pointer; no MCP copy-link remains here.
  assert.match(desktop, /Linked AI \(MCP\) is managed separately in Customize → Privacy → Linked AI \(MCP\)\./);
  assert.doesNotMatch(desktop, /mcpLiveUrl|mcp-url|MCP Server URL|External AI apps \(MCP link\)/);
});
