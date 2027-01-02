import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { buildPrivacyChecklist } from '../src/utils/privacy';

const desktop = readFileSync('src/components/ai/DesktopAppTab.tsx', 'utf8');
const privacyPanel = readFileSync('src/components/PrivacySettingsPanel.tsx', 'utf8');
const agentPanel = readFileSync('src/components/AgentAccessPanel.tsx', 'utf8');

test('Assistant Setup does not claim a blocked/needs-key engine is active everywhere', () => {
  assert.match(desktop, /Selected · blocked by Shield/);
  assert.match(desktop, /Selected · add a key for cloud/);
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
