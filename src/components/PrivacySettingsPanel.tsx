import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import {
  Download,
  Eye,
  EyeOff,
  HardDrive,
  Lock,
  ShieldCheck,
  Trash2,
  Unlock,
  Upload,
  WifiOff,
} from 'lucide-react';
import { useStudy } from '../context/StudyContext';
import {
  AutoLockMinutes,
  clearAgentAccessData,
  clearAiChatHistory,
  clearAppPasscode,
  clearCachedModelsData,
  clearLocalConfigData,
  clearLocalNotesData,
  clearMonthlyVaultFiles,
  decryptWorkspaceBackup,
  encryptWorkspaceBackup,
  EncryptedWorkspaceBackup,
  getAutoLockMinutes,
  getLocalDataInventory,
  getPrivacyPrefs,
  hasAppPasscode,
  isEncryptedWorkspaceBackup,
  isVaultEncryptionEnabled,
  isWebCryptoAvailable,
  LocalDataBucket,
  MAX_IMPORT_BYTES,
  PrivacyPrefs,
  setAppPasscode,
  setAutoLockMinutes,
  stripDangerousKeys,
  updatePrivacyPrefs,
  verifyAppPasscode,
  wipeAllLocalData,
} from '../utils/privacyCrypto';
import { formatBytes } from '../utils/monthlyArchive';
import { getBackupStatus, validateBackupCandidate } from '../utils/backup';
import { STATE_VERSION } from '../data/defaults';
import { getTodayKey } from '../utils/storage';
import {
  clearGeminiApiKey,
  getGeminiKeyStorageMode,
  hasGeminiApiKey,
} from '../utils/geminiHelium';
import {
  buildPrivacyChecklist,
  ChatRetentionDays,
  PRIVACY_MODE_CONFIGS,
  PrivacyMode,
} from '../utils/privacy';
import { clearAiActionAudit, loadAiActionAudit } from '../utils/aiActionGuard';
import { loadOpenJarvisConfig, saveOpenJarvisConfig } from '../utils/openJarvis';
import { ConfirmDialog } from './ConfirmDialog';
import { loadAgentAccessStore } from '../utils/agentAccess';

const AgentAccessPanel = lazy(() =>
  import('./AgentAccessPanel').then((m) => ({ default: m.AgentAccessPanel }))
);

interface PrivacySettingsPanelProps {
  onLockNow?: () => void;
}

const AUTO_LOCK_OPTIONS: Array<{ value: AutoLockMinutes; label: string }> = [
  { value: 0, label: 'Off' },
  { value: 5, label: '5 min' },
  { value: 15, label: '15 min' },
  { value: 30, label: '30 min' },
];

export function PrivacySettingsPanel({ onLockNow }: PrivacySettingsPanelProps) {
  const { state, importJsonState, markBackupExported, resetAllData, showToast } = useStudy();
  const [lockedEnabled, setLockedEnabled] = useState<boolean>(() => hasAppPasscode());
  const [vaultEncrypted, setVaultEncrypted] = useState<boolean>(() => isVaultEncryptionEnabled());
  const [autoLockMin, setAutoLockMinState] = useState<AutoLockMinutes>(() => getAutoLockMinutes());
  const [prefs, setPrefs] = useState<PrivacyPrefs>(() => getPrivacyPrefs());
  const [cryptoOk] = useState<boolean>(() => isWebCryptoAvailable());
  const backupStatus = getBackupStatus(state, getTodayKey());
  const [keyMode, setKeyMode] = useState(() =>
    hasGeminiApiKey() ? getGeminiKeyStorageMode() : null
  );

  const [formOpen, setFormOpen] = useState(false);
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [removingPin, setRemovingPin] = useState(false);
  const [removeCurrentPin, setRemoveCurrentPin] = useState('');

  // Full-workspace encrypted backup (lives here in Privacy, NOT inside Monthly Files)
  const [backupOpen, setBackupOpen] = useState(false);
  const [backupPassphrase, setBackupPassphrase] = useState('');
  const [backupBusy, setBackupBusy] = useState(false);
  const [restoreEnvelope, setRestoreEnvelope] = useState<EncryptedWorkspaceBackup | null>(null);
  const [restorePassphrase, setRestorePassphrase] = useState('');
  const [restorePreview, setRestorePreview] = useState<{
    text: string;
    summary: string;
    warnings: string[];
  } | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);
  const backupInputRef = useRef<HTMLInputElement | null>(null);

  // Live Local Data Inspector
  const [buckets, setBuckets] = useState<LocalDataBucket[]>([]);
  const [loadingBuckets, setLoadingBuckets] = useState(true);
  const [pendingClearBucket, setPendingClearBucket] = useState<LocalDataBucket | null>(null);
  const [wipeOpen, setWipeOpen] = useState(false);

  const refreshInventory = useCallback(async () => {
    try {
      const list = await getLocalDataInventory();
      setBuckets(list);
    } finally {
      setLoadingBuckets(false);
    }
  }, []);

  useEffect(() => {
    void refreshInventory();
  }, [refreshInventory]);

  useEffect(() => {
    const sync = () => {
      setLockedEnabled(hasAppPasscode());
      setVaultEncrypted(isVaultEncryptionEnabled());
      setAutoLockMinState(getAutoLockMinutes());
      setPrefs(getPrivacyPrefs());
      setKeyMode(hasGeminiApiKey() ? getGeminiKeyStorageMode() : null);
    };
    const syncData = () => {
      void refreshInventory();
    };
    window.addEventListener('pr-privacy-lock-updated', sync);
    window.addEventListener('pr-privacy-prefs-updated', sync);
    window.addEventListener('pr-gemini-config-updated', sync);
    window.addEventListener('pr-local-data-cleared', syncData);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('pr-privacy-lock-updated', sync);
      window.removeEventListener('pr-privacy-prefs-updated', sync);
      window.removeEventListener('pr-gemini-config-updated', sync);
      window.removeEventListener('pr-local-data-cleared', syncData);
      window.removeEventListener('storage', sync);
    };
  }, [refreshInventory]);

  const togglePref = (
    key: 'discreetMode' | 'strictOffline' | 'lockOnHide',
    messageOn: string,
    messageOff: string
  ) => {
    const value = !prefs[key];
    const next = updatePrivacyPrefs(
      key === 'strictOffline'
        ? { strictOffline: value, mode: value ? 'private' : 'balanced' }
        : { [key]: value }
    );
    setPrefs(next);
    showToast(next[key] ? messageOn : messageOff, 'info');
  };

  const [auditCount, setAuditCount] = useState(() => loadAiActionAudit().length);
  const [linkedAi, setLinkedAi] = useState(() => {
    const store = loadAgentAccessStore();
    return {
      mode: store.settings.mode,
      paused: store.settings.paused,
      readScopes: store.settings.readScopes.length,
      proposalScopes: store.settings.proposalScopes.length,
      pending: store.proposals.filter((p) => p.status === 'pending').length,
    };
  });

  useEffect(() => {
    const syncLinked = () => {
      const store = loadAgentAccessStore();
      setLinkedAi({
        mode: store.settings.mode,
        paused: store.settings.paused,
        readScopes: store.settings.readScopes.length,
        proposalScopes: store.settings.proposalScopes.length,
        pending: store.proposals.filter((p) => p.status === 'pending').length,
      });
      void refreshInventory();
    };
    window.addEventListener('pr-agent-access-updated', syncLinked);
    return () => window.removeEventListener('pr-agent-access-updated', syncLinked);
  }, [refreshInventory]);

  const handlePrivacyMode = (mode: PrivacyMode) => {
    const config = PRIVACY_MODE_CONFIGS[mode];
    const next = updatePrivacyPrefs({
      mode,
      lockOnHide: mode === 'private' && lockedEnabled ? true : prefs.lockOnHide,
    });
    setPrefs(next);
    if (mode === 'private' && lockedEnabled) {
      setAutoLockMinutes(15);
      setAutoLockMinState(15);
    }
    if (config.provider) {
      const cfg = loadOpenJarvisConfig();
      saveOpenJarvisConfig({ ...cfg, provider: config.provider });
    }
    showToast(`${config.label} privacy mode on.`, 'success');
  };

  const handleRetentionChange = (days: ChatRetentionDays) => {
    setPrefs(updatePrivacyPrefs({ chatRetentionDays: days }));
    showToast(
      days === 0
        ? 'Assistant chats kept until you delete them.'
        : `Assistant chats older than ${days} days will be removed.`,
      'info'
    );
  };

  const handleClearAssistantChats = () => {
    clearAiChatHistory();
    void refreshInventory();
    showToast('Assistant conversations cleared from this browser.', 'info');
  };

  const handleDeleteApiKey = () => {
    clearGeminiApiKey();
    setKeyMode(null);
    void refreshInventory();
    showToast('Saved browser API key deleted.', 'info');
  };

  const handleSavePasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (lockedEnabled) {
      const ok = await verifyAppPasscode(currentPin);
      if (!ok) {
        setFormError('Your current passcode does not match.');
        return;
      }
    }

    if (newPin.trim().length < 8) {
      setFormError('Use at least 8 characters — a short memorable phrase beats a PIN.');
      return;
    }
    if (newPin !== confirmPin) {
      setFormError('New passcodes do not match.');
      return;
    }

    setSaving(true);
    const nextAutoLock: AutoLockMinutes = lockedEnabled ? autoLockMin : (autoLockMin || 15);
    const res = await setAppPasscode(newPin, nextAutoLock);
    setSaving(false);
    if (!res.ok) {
      setFormError(res.error || 'Could not save passcode.');
      return;
    }

    setCurrentPin('');
    setNewPin('');
    setConfirmPin('');
    setFormOpen(false);
    setVaultEncrypted(isVaultEncryptionEnabled());
    await refreshInventory();
    showToast(
      lockedEnabled
        ? 'Passcode updated and vault re-encrypted.'
        : 'Encrypted workspace lock enabled (AES-256-GCM).',
      'success'
    );
  };

  const handleRemovePasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const ok = await verifyAppPasscode(removeCurrentPin);
    if (!ok) {
      setFormError('Incorrect passcode.');
      return;
    }
    const removal = await clearAppPasscode();
    if (!removal.ok) {
      setFormError(removal.error || 'Could not turn off the workspace lock.');
      return;
    }
    updatePrivacyPrefs({ lockOnHide: false });
    setRemoveCurrentPin('');
    setRemovingPin(false);
    setVaultEncrypted(false);
    await refreshInventory();
    showToast('Workspace lock turned off and local data decrypted.', 'info');
  };

  const handleAutoLockChange = (minutes: AutoLockMinutes) => {
    setAutoLockMinState(minutes);
    if (lockedEnabled) {
      setAutoLockMinutes(minutes);
      showToast(
        minutes === 0 ? 'Idle auto-lock turned off.' : `Auto-lock set to ${minutes} minutes.`,
        'info'
      );
    }
  };

  const handleExportEncryptedBackup = async (e: React.FormEvent) => {
    e.preventDefault();
    setBackupError(null);
    if (backupPassphrase.trim().length < 10) {
      setBackupError('Use at least 10 characters — a memorable phrase is best.');
      return;
    }
    setBackupBusy(true);
    try {
      const envelope = await encryptWorkspaceBackup(state, backupPassphrase);
      const blob = new Blob([JSON.stringify(envelope, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const stamp = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `workspace-backup-${stamp}.locked.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      markBackupExported();
      setBackupPassphrase('');
      setBackupOpen(false);
      showToast('Saved password-protected workspace backup.', 'success');
    } catch {
      setBackupError('Could not protect this backup file.');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleBackupFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBackupError(null);
    setRestoreEnvelope(null);
    setRestorePreview(null);
    if (file.size > MAX_IMPORT_BYTES) {
      setBackupError('Backup file is too large (maximum 10 MB).');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = stripDangerousKeys(JSON.parse(String(reader.result || '')));
        if (!isEncryptedWorkspaceBackup(parsed)) {
          setBackupError('Select a password-protected workspace backup (.locked.json).');
          return;
        }
        setRestoreEnvelope(parsed);
        setRestorePassphrase('');
      } catch {
        setBackupError('Could not read that backup file.');
      }
    };
    reader.readAsText(file);
  };

  const handleUnlockAndRestoreBackup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restoreEnvelope) return;
    setBackupError(null);
    setBackupBusy(true);
    try {
      const decrypted = await decryptWorkspaceBackup<unknown>(restoreEnvelope, restorePassphrase);
      const clean = stripDangerousKeys(decrypted);
      const validation = validateBackupCandidate(clean, STATE_VERSION);
      if (!validation.ok || !validation.summary) {
        setBackupError(validation.error || 'Backup file could not be restored.');
        return;
      }
      const sum = validation.summary;
      setRestorePreview({
        text: JSON.stringify(clean),
        summary:
          `${sum.chapters} roadmap items, ${sum.dailyLogs} daily logs, ${sum.tests} tests, ` +
          `${sum.errorLog} review entries, ${sum.goals} goals and ${sum.scheduledTasks} scheduled tasks.`,
        warnings: validation.warnings,
      });
      setRestorePassphrase('');
    } catch {
      setBackupError('Incorrect passphrase — could not unlock that backup.');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleConfirmRestorePreview = () => {
    if (!restorePreview) return;
    const result = importJsonState(restorePreview.text);
    if (!result.ok) {
      setBackupError(result.error || 'Backup file could not be restored.');
      return;
    }
    setRestoreEnvelope(null);
    setRestorePreview(null);
    setRestorePassphrase('');
    void refreshInventory();
    showToast('Protected backup restored.', 'success');
  };

  const handleClearBucket = async (bucket: LocalDataBucket) => {
    setPendingClearBucket(null);
    if (bucket.id === 'workspace') {
      resetAllData();
      showToast('Workspace plan and logs reset to clean defaults.', 'info');
    } else if (bucket.id === 'chats') {
      clearAiChatHistory();
      showToast('Assistant conversations cleared from this browser.', 'info');
    } else if (bucket.id === 'linked-ai') {
      clearAgentAccessData();
      showToast('Linked AI settings, proposals, and audit cleared.', 'info');
    } else if (bucket.id === 'config') {
      clearLocalConfigData();
      setKeyMode(null);
      showToast('Preferences, AI engine config, and any saved API key cleared.', 'info');
    } else if (bucket.id === 'notes') {
      clearLocalNotesData();
      showToast('Saved local notebook notes cleared.', 'info');
    } else if (bucket.id === 'months') {
      await clearMonthlyVaultFiles();
      showToast('Saved monthly files removed from browser storage.', 'info');
    } else if (bucket.id === 'models') {
      await clearCachedModelsData();
      showToast('Cached local AI model files cleared.', 'info');
    }
    await refreshInventory();
  };

  const handleWipeAll = async () => {
    setWipeOpen(false);
    await wipeAllLocalData();
    // resetAllData also clears Assistant undo and cancels any pending
    // Linked AI proposals; clear every secret/restore field held here so
    // a decrypted restore preview or passphrase cannot survive the erase.
    resetAllData();
    setLockedEnabled(false);
    setVaultEncrypted(false);
    setAutoLockMinState(0);
    setPrefs(getPrivacyPrefs());
    setKeyMode(null);
    setAuditCount(0);
    const freshLinked = loadAgentAccessStore();
    setLinkedAi({
      mode: freshLinked.settings.mode,
      paused: freshLinked.settings.paused,
      readScopes: freshLinked.settings.readScopes.length,
      proposalScopes: freshLinked.settings.proposalScopes.length,
      pending: freshLinked.proposals.filter((p) => p.status === 'pending').length,
    });
    setFormOpen(false);
    setCurrentPin('');
    setNewPin('');
    setConfirmPin('');
    setFormError(null);
    setRemovingPin(false);
    setRemoveCurrentPin('');
    setBackupOpen(false);
    setBackupPassphrase('');
    setRestoreEnvelope(null);
    setRestorePassphrase('');
    setRestorePreview(null);
    setBackupError(null);
    setPendingClearBucket(null);
    await refreshInventory();
    showToast('All local data, notes, chats, monthly files, and passcode erased.', 'info');
  };

  const totalBytes = buckets.reduce((sum, b) => sum + b.bytes, 0);
  const chatBucket = buckets.find((b) => b.id === 'chats');
  const hasAssistantChats = Boolean(chatBucket && (chatBucket.bytes > 0 || chatBucket.count > 0));
  const privacyChecklist = buildPrivacyChecklist({
    vaultEncrypted,
    strictOffline: prefs.strictOffline,
    keyMode,
    backupDue: backupStatus.due,
    lastBackupAt: state.lastBackupAt ?? null,
    linkedAi,
    aiContextFlags: prefs.aiContextFlags,
  });

  return (
    <section className="pr-panel p-4 sm:p-6 space-y-7">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="pr-heading-sm flex items-center gap-2 text-base font-bold text-ink">
            <ShieldCheck className="h-4 w-4 text-primary" aria-hidden="true" />
            <span>Privacy &amp; Security</span>
          </h2>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-ink-secondary">
            Real controls for the entire app: mask your screen in public, lock the workspace automatically, block external connections, inspect stored data, and clear anything you choose.
          </p>
        </div>

        {lockedEnabled && onLockNow && (
          <button
            type="button"
            onClick={onLockNow}
            className="pr-pill inline-flex min-h-[36px] items-center gap-1.5 border border-line bg-surface px-3.5 py-1.5 text-xs font-medium text-ink hover:border-line-strong hover:bg-surface-muted cursor-pointer"
          >
            <Lock className="h-3.5 w-3.5 text-ink-secondary" aria-hidden="true" />
            <span>Lock Now</span>
          </button>
        )}
      </div>

      {/* Plain-language privacy dashboard */}
      <div className="space-y-3 rounded-2xl bg-surface-muted/35 p-4">
        <div>
          <h3 className="text-xs font-semibold text-ink">Choose your privacy mode</h3>
          <p className="mt-0.5 text-[11px] leading-relaxed text-ink-muted">
            Built-in Assistant is inside the app. Linked AI is separate through MCP and gets no personal data by default in every mode.
          </p>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3" role="group" aria-label="Privacy mode">
          {(Object.values(PRIVACY_MODE_CONFIGS)).map((config) => {
            const active = prefs.mode === config.mode;
            return (
              <button
                key={config.mode}
                type="button"
                aria-pressed={active}
                onClick={() => handlePrivacyMode(config.mode)}
                className={`min-h-[44px] rounded-xl p-3 text-left cursor-pointer ${
                  active
                    ? 'bg-primary text-primary-ink'
                    : 'bg-surface/70 text-ink hover:bg-surface'
                }`}
              >
                <span className="block text-xs font-bold">{config.label}</span>
                <span
                  className={`mt-1 block text-[11px] leading-relaxed ${
                    active ? 'text-primary-ink/85' : 'text-ink-muted'
                  }`}
                >
                  {config.detail}
                </span>
              </button>
            );
          })}
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <label className="flex min-h-[44px] items-center gap-2 text-xs font-medium text-ink-secondary">
            <span>Assistant chat retention</span>
            <select
              value={prefs.chatRetentionDays}
              onChange={(e) =>
                handleRetentionChange(Number(e.target.value) as ChatRetentionDays)
              }
              className="pr-control min-h-[44px] px-2 py-2 text-xs text-ink"
            >
              <option value={7}>7 days</option>
              <option value={30}>30 days</option>
              <option value={90}>90 days</option>
              <option value={0}>Until I delete</option>
            </select>
          </label>
          <p className="text-[11px] text-ink-muted">
            AI action audit: {auditCount} redacted entr{auditCount === 1 ? 'y' : 'ies'}, kept up to 90 days.
          </p>
        </div>
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {privacyChecklist.map((item) => (
            <li key={item.id} className="rounded-xl bg-surface/70 p-3">
              <p className="flex items-center gap-2 text-xs font-semibold text-ink">
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 shrink-0 rounded-full ${
                    item.status === 'attention' ? 'bg-alert' : 'bg-primary'
                  }`}
                />
                <span>{item.label}</span>
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-ink-muted">{item.detail}</p>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={loadingBuckets || !hasAssistantChats}
            title={hasAssistantChats ? undefined : 'No Assistant chats are stored in this browser'}
            onClick={handleClearAssistantChats}
            className="pr-pill inline-flex min-h-[44px] items-center px-3.5 py-2 text-xs font-medium text-ink-secondary hover:bg-surface hover:text-ink disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            Clear Assistant chats
          </button>
          <button
            type="button"
            disabled={auditCount === 0}
            title={auditCount === 0 ? 'The AI action audit is already empty' : undefined}
            onClick={() => {
              clearAiActionAudit();
              setAuditCount(0);
              showToast('AI action audit cleared.', 'info');
            }}
            className="pr-pill inline-flex min-h-[44px] items-center px-3.5 py-2 text-xs font-medium text-ink-secondary hover:bg-surface hover:text-ink disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            Clear AI audit
          </button>
          {keyMode && (
            <button
              type="button"
              onClick={handleDeleteApiKey}
              className="pr-pill inline-flex min-h-[44px] items-center px-3.5 py-2 text-xs font-medium text-alert hover:bg-alert-soft cursor-pointer"
            >
              Delete saved API key
            </button>
          )}
        </div>
      </div>

      <Suspense fallback={<p className="text-xs text-ink-muted">Loading Linked AI (MCP)…</p>}>
        <AgentAccessPanel privacyMode={prefs.mode} strictOffline={prefs.strictOffline} />
      </Suspense>

      {/* Live Whole-App Privacy Controls */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="flex items-start justify-between gap-4 rounded-2xl bg-surface-muted/40 p-4">
          <div className="space-y-1">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-ink">
              {prefs.discreetMode ? (
                <EyeOff className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              ) : (
                <Eye className="h-3.5 w-3.5 text-ink-secondary" aria-hidden="true" />
              )}
              <span>Discreet Mode (Alt+P)</span>
            </p>
            <p className="text-[11px] leading-relaxed text-ink-muted">
              Softly blurs your plans, logs, numbers, and notes across the entire app on shared screens. Tap or focus any area to peek.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-label="Discreet Mode"
            aria-checked={prefs.discreetMode}
            onClick={() =>
              togglePref(
                'discreetMode',
                'Discreet mode on — screen content blurred.',
                'Discreet mode off.'
              )
            }
            className={`relative mt-0.5 inline-flex h-[28px] w-[52px] shrink-0 items-center rounded-full transition-colors cursor-pointer ${
              prefs.discreetMode ? 'bg-primary' : 'bg-line-strong/70'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 rounded-full shadow-xs transition-transform ${
                prefs.discreetMode ? 'translate-x-[26px] bg-primary-ink' : 'translate-x-1 bg-ink'
              }`}
            />
          </button>
        </div>

        <div className="flex items-start justify-between gap-4 rounded-2xl bg-surface-muted/40 p-4">
          <div className="space-y-1">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-ink">
              <WifiOff
                className={`h-3.5 w-3.5 ${prefs.strictOffline ? 'text-primary' : 'text-ink-secondary'}`}
                aria-hidden="true"
              />
              <span>Strict Offline Shield</span>
            </p>
            <p className="text-[11px] leading-relaxed text-ink-muted">
              Blocks external YouTube thumbnails, video embeds, remote model downloads, jsDelivr WebGPU runtime imports, and local AI server calls.
              {prefs.strictOffline
                ? ' Turning this off also leaves Private mode (Balanced applies).'
                : ' Turning this on also switches the privacy mode to Private.'}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-label="Strict Offline Shield"
            aria-checked={prefs.strictOffline}
            onClick={() =>
              togglePref(
                'strictOffline',
                'Strict Offline Shield on — external requests blocked.',
                'Strict Offline Shield off.'
              )
            }
            className={`relative mt-0.5 inline-flex h-[28px] w-[52px] shrink-0 items-center rounded-full transition-colors cursor-pointer ${
              prefs.strictOffline ? 'bg-primary' : 'bg-line-strong/70'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 rounded-full shadow-xs transition-transform ${
                prefs.strictOffline ? 'translate-x-[26px] bg-primary-ink' : 'translate-x-1 bg-ink'
              }`}
            />
          </button>
        </div>
      </div>


      {/* Workspace Passcode Lock */}
      <div className="space-y-4 border-t border-line/60 pt-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="flex flex-wrap items-center gap-2 text-xs font-semibold text-ink">
              <span>Workspace Passcode Lock</span>
              {vaultEncrypted && (
                <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">
                  AES-256-GCM Vault
                </span>
              )}
            </h3>
            <p className="mt-0.5 text-[11px] text-ink-muted">
              {!cryptoOk
                ? 'Unavailable in this browser context — Web Crypto is required for the passcode lock and encrypted vault, so no passcode can be set here.'
                : lockedEnabled
                  ? vaultEncrypted
                    ? 'Active — encrypts workspace data, chats, notes, AI config, and saved monthly files at rest in your browser. Syncs locks across open tabs and escalating cooldown after repeated wrong tries. A longer passcode matters: cooldown cannot stop offline guessing against a copied vault.'
                    : 'Active — locks your whole app on reload, idle timer, or tab switch. Unlock once to upgrade automatically to AES-256-GCM vault encryption.'
                  : 'Require a local passcode and encrypt workspace data, chats, notes, AI config, and saved monthly files at rest with AES-256-GCM.'}
            </p>
          </div>

          <div className="flex flex-wrap shrink-0 items-center gap-2">
            {cryptoOk && (
              <button
                type="button"
                onClick={() => {
                  setFormError(null);
                  setRemovingPin(false);
                  setFormOpen((v) => !v);
                }}
                className="pr-pill inline-flex shrink-0 min-h-[36px] items-center gap-1.5 bg-primary px-4 py-1.5 text-xs font-semibold text-primary-ink whitespace-nowrap hover:bg-primary-hover cursor-pointer"
              >
                <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{lockedEnabled ? 'Change Passcode' : 'Set Passcode'}</span>
              </button>
            )}
            {lockedEnabled && (
              <button
                type="button"
                onClick={() => {
                  setFormError(null);
                  setFormOpen(false);
                  setRemovingPin((v) => !v);
                }}
                className="pr-pill inline-flex shrink-0 min-h-[36px] items-center gap-1.5 border border-line bg-surface px-3.5 py-1.5 text-xs font-medium text-ink-secondary whitespace-nowrap hover:text-ink cursor-pointer"
              >
                <Unlock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Turn Off</span>
              </button>
            )}
          </div>
        </div>

        {lockedEnabled && (
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-[11px] font-medium text-ink-secondary">
                Auto-lock when idle:
              </span>
              <div
                className="inline-flex items-center gap-0.5 rounded-full bg-surface-muted/85 p-0.5"
                role="group"
                aria-label="Auto-lock timer"
              >
                {AUTO_LOCK_OPTIONS.map((opt) => {
                  const active = autoLockMin === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => handleAutoLockChange(opt.value)}
                      className={`pr-pill px-3 py-1 text-[11px] transition-all cursor-pointer ${
                        active
                          ? 'bg-surface font-semibold text-ink shadow-xs'
                          : 'font-medium text-ink-muted hover:text-ink'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="inline-flex items-center gap-2 text-[11px] font-medium text-ink-secondary cursor-pointer select-none">
              <input
                type="checkbox"
                checked={prefs.lockOnHide}
                onChange={() =>
                  togglePref(
                    'lockOnHide',
                    'App will lock whenever you switch tabs or minimize.',
                    'Lock on tab switch turned off.'
                  )
                }
                className="h-3.5 w-3.5 rounded accent-primary cursor-pointer"
              />
              <span>Lock immediately when switching tabs</span>
            </label>
          </div>
        )}

        {formOpen && (
          <form
            onSubmit={handleSavePasscode}
            className="grid grid-cols-1 gap-2.5 rounded-2xl bg-surface-muted/45 p-4 sm:grid-cols-4 sm:items-end"
          >
            {lockedEnabled && (
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-ink-secondary">
                  Current passcode
                </label>
                <input
                  type="password"
                  autoComplete="current-password"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                  value={currentPin}
                  onChange={(e) => setCurrentPin(e.target.value)}
                  className="pr-control w-full px-3 py-2 text-xs text-ink"
                />
              </div>
            )}
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-ink-secondary">
                New passcode (min 8 — a phrase is stronger)
              </label>
              <input
                type="password"
                autoComplete="new-password"
                autoCapitalize="none"
                spellCheck={false}
                required
                minLength={8}
                value={newPin}
                onChange={(e) => setNewPin(e.target.value)}
                className="pr-control w-full px-3 py-2 text-xs text-ink"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-ink-secondary">
                Confirm passcode
              </label>
              <input
                type="password"
                autoComplete="new-password"
                autoCapitalize="none"
                spellCheck={false}
                required
                minLength={8}
                value={confirmPin}
                onChange={(e) => setConfirmPin(e.target.value)}
                className="pr-control w-full px-3 py-2 text-xs text-ink"
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={
                  saving ||
                  newPin.trim().length < 8 ||
                  confirmPin.trim().length < 8 ||
                  (lockedEnabled && !currentPin)
                }
                className="pr-pill flex-1 min-h-[36px] bg-primary px-3.5 py-2 text-xs font-semibold text-primary-ink hover:bg-primary-hover disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
              >
                {saving ? 'Saving…' : 'Save'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setFormOpen(false);
                  setFormError(null);
                }}
                className="pr-pill px-2.5 py-2 text-xs font-medium text-ink-muted hover:text-ink cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {removingPin && (
          <form
            onSubmit={handleRemovePasscode}
            className="flex flex-col gap-2.5 rounded-2xl bg-surface-muted/45 p-4 sm:flex-row sm:items-end"
          >
            <div className="flex-1 space-y-1">
              <label className="text-[11px] font-medium text-ink-secondary">
                Enter current passcode to turn off app lock
              </label>
              <input
                type="password"
                required
                value={removeCurrentPin}
                onChange={(e) => setRemoveCurrentPin(e.target.value)}
                className="pr-control w-full px-3 py-2 text-xs text-ink"
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={!removeCurrentPin}
                className="pr-pill min-h-[36px] bg-alert px-4 py-2 text-xs font-semibold text-white disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
              >
                Turn Off Lock
              </button>
              <button
                type="button"
                onClick={() => {
                  setRemovingPin(false);
                  setFormError(null);
                }}
                className="pr-pill px-2.5 py-2 text-xs font-medium text-ink-muted hover:text-ink cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {formError && (
          <p role="alert" className="text-xs font-medium text-alert">
            {formError}
          </p>
        )}
      </div>

      {/* Stored Data Inspector & Selective Clear */}
      <div className="space-y-3 border-t border-line/60 pt-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-1.5 text-xs font-semibold text-ink">
              <HardDrive className="h-3.5 w-3.5 text-ink-secondary" aria-hidden="true" />
              <span>Stored Data on This Device</span>
            </h3>
            <p className="mt-0.5 text-[11px] text-ink-muted">
              Inspect exactly what lives in your browser and clear any category individually.
              {keyMode === 'session'
                ? ' Your session-only API key is counted under AI config for size, but it lives in page memory only — it is not written to browser storage and is lost on reload.'
                : ''}
            </p>
          </div>
          <span className="font-mono text-[11px] font-medium text-ink-muted tabular-nums">
            Total · {formatBytes(totalBytes)}
          </span>
        </div>

        {loadingBuckets ? (
          <p className="text-xs text-ink-muted py-2">Inspecting local storage…</p>
        ) : (
          <ul className="divide-y divide-line/60 rounded-2xl bg-surface-muted/35 px-4">
            {buckets.map((bucket) => (
              <li
                key={bucket.id}
                className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-xs font-semibold text-ink">
                    <span>{bucket.label}</span>
                    {bucket.encrypted && (
                      <span className="rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                        Encrypted
                      </span>
                    )}
                    <span className="font-mono text-[11px] font-normal text-ink-muted tabular-nums">
                      {formatBytes(bucket.bytes)}
                    </span>
                  </p>
                  <p className="mt-0.5 text-[11px] text-ink-muted">{bucket.detail}</p>
                </div>
                <button
                  type="button"
                  disabled={bucket.bytes === 0 && bucket.count === 0}
                  onClick={() => setPendingClearBucket(bucket)}
                  className="pr-pill inline-flex shrink-0 items-center justify-center gap-1 px-3 py-1.5 text-[11px] font-medium text-ink-secondary transition-colors hover:bg-alert-soft hover:text-alert disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" aria-hidden="true" />
                  <span>{bucket.id === 'workspace' ? 'Reset' : 'Clear'}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Password-Protected Full Workspace Backup */}
      {!cryptoOk && (
        <div className="space-y-1 border-t border-line/60 pt-5">
          <h3 className="text-xs font-semibold text-ink">Protected Full Backup</h3>
          <p className="text-[11px] leading-relaxed text-ink-muted">
            Unavailable in this browser context — Web Crypto is required to encrypt or unlock a
            protected backup, so export and restore are disabled here rather than falling back to
            a plain file.
          </p>
        </div>
      )}
      {cryptoOk && (
        <div className="space-y-3 border-t border-line/60 pt-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-xs font-semibold text-ink">
                Protected Full Backup
              </h3>
              <p className="mt-0.5 text-[11px] text-ink-muted">
                Export or restore your workspace plan and logs as one password-protected file stored only where you save it.
                It does not include Assistant chats, notebook notes, monthly files, Linked AI settings/proposals, your passcode, or API keys — those stay on this device unless you clear or move them separately.
              </p>
              <p className={`mt-1.5 text-[11px] font-medium ${backupStatus.due ? 'text-alert' : 'text-ink-secondary'}`}>
                {backupStatus.message}
                {state.lastBackupAt
                  ? ` Last export: ${new Date(state.lastBackupAt).toLocaleString()}.`
                  : ' No backup export recorded yet.'}
              </p>
              <p className="mt-1 text-[11px] text-ink-muted">
                Workspace data stays in this browser unless you export it or use a cloud/local-server Assistant engine.
                {keyMode
                  ? ` Your API key is kept ${
                      keyMode === 'session'
                        ? 'in current page memory only (lost on reload)'
                        : vaultEncrypted
                          ? 'in the encrypted browser vault'
                          : 'in current page memory only (lost on reload) (persistent saving requires the encrypted vault)'
                    } and is never included in backups.`
                  : ' No browser API key is saved, and backups never include API keys.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setBackupError(null);
                  setRestoreEnvelope(null);
                  setRestorePreview(null);
                  setBackupOpen((v) => !v);
                }}
                className="pr-pill inline-flex min-h-[36px] items-center gap-1.5 border border-line bg-surface px-3.5 py-1.5 text-xs font-medium text-ink hover:border-line-strong hover:bg-surface-muted cursor-pointer"
              >
                <Download className="h-3.5 w-3.5 text-ink-secondary" aria-hidden="true" />
                <span>Save Protected Backup</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setBackupError(null);
                  setBackupOpen(false);
                  setRestorePreview(null);
                  backupInputRef.current?.click();
                }}
                className="pr-pill inline-flex min-h-[36px] items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Restore Backup</span>
              </button>
              <input
                ref={backupInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleBackupFileSelected}
                className="hidden"
                aria-hidden="true"
              />
            </div>
          </div>

          {backupOpen && (
            <form
              onSubmit={handleExportEncryptedBackup}
              className="flex flex-col gap-2.5 rounded-2xl bg-surface-muted/45 p-4 sm:flex-row sm:items-end"
            >
              <div className="flex-1 space-y-1">
                <label className="text-[11px] font-medium text-ink-secondary">
                  Backup passphrase (min 10 characters — a phrase; remember this to restore)
                </label>
                <input
                  type="password"
                  required
                  minLength={10}
                  value={backupPassphrase}
                  onChange={(e) => setBackupPassphrase(e.target.value)}
                  placeholder="Choose a strong passphrase"
                  className="pr-control w-full px-3 py-2 text-xs text-ink"
                />
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={backupBusy || backupPassphrase.trim().length < 10}
                  title={
                    backupPassphrase.trim().length < 10
                      ? 'Enter a backup passphrase of at least 10 characters'
                      : undefined
                  }
                  className="pr-pill min-h-[36px] bg-primary px-4 py-2 text-xs font-semibold text-primary-ink hover:bg-primary-hover disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                >
                  {backupBusy ? 'Protecting…' : 'Download'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBackupOpen(false);
                    setBackupPassphrase('');
                  }}
                  className="pr-pill px-2.5 py-2 text-xs font-medium text-ink-muted hover:text-ink cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {restoreEnvelope && !restorePreview && (
            <form
              onSubmit={handleUnlockAndRestoreBackup}
              className="flex flex-col gap-2.5 rounded-2xl bg-surface-muted/45 p-4 sm:flex-row sm:items-end"
            >
              <div className="flex-1 space-y-1">
                <label className="text-[11px] font-medium text-ink-secondary">
                  Enter passphrase to unlock and preview this backup
                  {restoreEnvelope.savedAt
                    ? ` (saved ${new Date(restoreEnvelope.savedAt).toLocaleString()})`
                    : ''}
                </label>
                <input
                  type="password"
                  autoFocus={typeof window !== 'undefined' && window.matchMedia('(pointer: fine)').matches}
                  required
                  value={restorePassphrase}
                  onChange={(e) => setRestorePassphrase(e.target.value)}
                  placeholder="Backup passphrase"
                  className="pr-control w-full px-3 py-2 text-xs text-ink"
                />
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={backupBusy || !restorePassphrase}
                  title={!restorePassphrase ? 'Enter the backup passphrase to unlock it' : undefined}
                  className="pr-pill min-h-[36px] bg-primary px-4 py-2 text-xs font-semibold text-primary-ink hover:bg-primary-hover disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
                >
                  {backupBusy ? 'Unlocking…' : 'Unlock & Preview'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRestoreEnvelope(null);
                    setRestorePassphrase('');
                  }}
                  className="pr-pill px-2.5 py-2 text-xs font-medium text-ink-muted hover:text-ink cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {restorePreview && (
            <div className="space-y-3 rounded-2xl border border-primary/25 bg-primary-soft/35 p-4">
              <div>
                <p className="text-xs font-semibold text-ink">Restore preview</p>
                <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
                  This backup contains {restorePreview.summary} Restoring replaces your current
                  workspace. Export your current workspace first if you may want to return to it.
                </p>
                {restorePreview.warnings.map((warning) => (
                  <p key={warning} className="mt-1 text-xs font-medium text-boards">
                    {warning}
                  </p>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleConfirmRestorePreview}
                  className="pr-pill min-h-[44px] bg-primary px-4 py-2 text-xs font-semibold text-primary-ink hover:bg-primary-hover cursor-pointer"
                >
                  Replace workspace with this backup
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRestoreEnvelope(null);
                    setRestorePreview(null);
                    setRestorePassphrase('');
                  }}
                  className="pr-pill min-h-[44px] px-3 py-2 text-xs font-medium text-ink-muted hover:text-ink cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {backupError && (
            <p role="alert" className="text-xs font-medium text-alert">
              {backupError}
            </p>
          )}
        </div>
      )}

      {/* Honest Safeguards Row */}
      <div className="grid grid-cols-1 divide-y divide-line/60 rounded-2xl bg-surface-muted/35 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <div className="px-4 py-3">
          <p className="text-xs font-semibold text-ink">No Accounts or Tracking</p>
          <p className="mt-0.5 text-[11px] leading-relaxed text-ink-muted">
            No account, cloud sync, analytics, or external fonts in the app. Production responses use CSP, no-referrer, and restrictive permission headers.
          </p>
        </div>
        <div className="px-4 py-3">
          <p className="text-xs font-semibold text-ink">Personal Assistant &amp; Vault Boundary</p>
          <p className="mt-0.5 text-[11px] leading-relaxed text-ink-muted">
            Local Coach stays on-device. Cloud Assistant sends your message, recent chat, and enabled context categories to the app server or Google using your key. Notes, mistakes, and videos are off by default. Strict Offline Shield blocks cloud calls.
          </p>
        </div>
        <div className="px-4 py-3">
          <p className="text-xs font-semibold text-ink">Safe Links &amp; Exports</p>
          <p className="mt-0.5 text-[11px] leading-relaxed text-ink-muted">
            Links and CSVs are sanitized. Regular downloads are plain JSON — use Protected Full Backup for password-locked files.
          </p>
        </div>
      </div>

      {/* Erase All Local Data */}
      <div className="flex flex-col gap-3 border-t border-line/60 pt-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="text-xs font-semibold text-ink">Erase All Local Data</h3>
          <p className="mt-0.5 text-[11px] text-ink-muted">
            Permanently clears workspace state, chats, notes, cached models, passcode, and every saved monthly file in this browser.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setWipeOpen(true)}
          className="pr-pill inline-flex min-h-[36px] shrink-0 items-center gap-1.5 border border-alert/40 bg-alert-soft/60 px-3.5 py-1.5 text-xs font-semibold text-alert hover:bg-alert-soft cursor-pointer"
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Erase Everything</span>
        </button>
      </div>

      <ConfirmDialog
        open={Boolean(pendingClearBucket)}
        title={`Clear ${pendingClearBucket?.label || 'this data'}?`}
        description={
          pendingClearBucket?.id === 'workspace'
            ? 'This resets your schedule, chapters, tests, habits, and settings to clean defaults. Other items like saved chats or monthly files remain untouched.'
            : pendingClearBucket?.id === 'config'
              ? 'This removes preferences and AI engine config from this browser, including any saved Gemini API key. Workspace data, chats, and notes remain untouched.'
              : `This removes ${pendingClearBucket?.label?.toLowerCase() || 'this category'} from this browser only.`
        }
        confirmLabel={pendingClearBucket?.id === 'workspace' ? 'Reset Workspace' : 'Clear Data'}
        onConfirm={() => {
          if (pendingClearBucket) void handleClearBucket(pendingClearBucket);
        }}
        onCancel={() => setPendingClearBucket(null)}
      />

      <ConfirmDialog
        open={wipeOpen}
        title="Erase all local data?"
        description="This permanently removes your workspace logs, habits, monthly files, chats, notes, cached models, and passcode from this browser. Save a backup first if you want to keep anything."
        confirmLabel="Erase Everything"
        onConfirm={() => void handleWipeAll()}
        onCancel={() => setWipeOpen(false)}
      />
    </section>
  );
}
