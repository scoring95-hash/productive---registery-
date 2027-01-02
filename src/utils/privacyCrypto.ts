// 100% client-side privacy preferences, passcode lock with real AES-256-GCM
// encryption-at-rest vault (PBKDF2-SHA256 + HKDF-SHA256 domain separation),
// cross-tab lock synchronization, persistent cooldown, encrypted workspace backups,
// local storage inventory, selective data clearing, and sanitization helpers.
// Zero network calls.

import {
  AiContextFlags,
  ChatRetentionDays,
  DEFAULT_AI_CONTEXT_FLAGS,
  PRIVACY_MODE_CONFIGS,
  PrivacyMode,
  sanitizePlaintextStorageValue,
  stripSecretFields,
} from './privacy';
import { secureRandomToken } from './secureRandom';

export const PRIVACY_LOCK_KEY = 'productive_registry_lock_v1';
export const PRIVACY_VAULT_KEY = 'productive_registry_vault_v1';
export const PRIVACY_PREFS_KEY = 'productive_registry_privacy_prefs_v1';
export const LOCK_COOLDOWN_KEY = 'pr_lock_cooldown_v1';
export const LOCK_SIGNAL_KEY = 'pr_lock_signal_v1';
export const ENCRYPTED_BACKUP_FORMAT = 'productive-registry-backup-enc-v1' as const;
export const ENCRYPTED_MONTH_FORMAT = 'productive-registry-month-enc-v1' as const;
export const MAX_IMPORT_BYTES = 10 * 1024 * 1024; // 10 MB safety cap

// OWASP-recommended PBKDF2-HMAC-SHA256 work factor for new vaults/backups.
// Existing records keep their stored iteration count and still unlock.
const PBKDF2_ITERATIONS = 600_000;
const MAX_PBKDF2_ITERATIONS = 1_200_000;
export const MIN_PASSCODE_LENGTH = 8;
export const MIN_BACKUP_PASSPHRASE_LENGTH = 10;
const OPFS_MONTH_DIR = 'monthly-archives';
const OPFS_MODEL_DIR = 'pr-litert-models';
const IDB_MONTH_NAME = 'pr_monthly_vault_v1';
const LOCK_CHANNEL_NAME = 'pr-privacy-sync';

const WORKSPACE_STORAGE_KEY = 'productive_registry_state_v2';
const TIMER_STORAGE_KEY = 'productive_registry_timer_v2';
const AI_THREADS_KEY = 'productive_registry_ai_threads_v2';
const AI_CHAT_KEY = 'productive_registry_ai_chat_v1';
const NB_EXPORT_META_KEY = 'productive_registry_nb_export_v1';
const LOCAL_NOTES_KEY = 'productive_registry_local_notes_v1';
const OPENJARVIS_CONFIG_KEY = 'productive_registry_openjarvis_v1';
const GEMINI_KEY_STORAGE_KEY = 'productive_registry_gemini_key_v1';
const GEMINI_KEY_LEGACY_SESSION_KEY = 'productive_registry_gemini_key_session_v1';
const PROFILE_USAGE_KEY = 'productive_registry_profile_usage_v1';
const QUICK_START_DISMISSED_KEY = 'productive_registry_quick_start_dismissed_v1';
const SURFACE_FINISH_KEY = 'productive_registry_finish_v1';
const DEPTH_MODE_KEY = 'productive_registry_depth_v1';
const MODEL_META_KEY = 'pr_web_edge_saved_models_v1';
const HELIUM_AUTO_APPLY_KEY = 'productive_registry_helium_auto_apply_v1';
export const AGENT_ACCESS_STORAGE_KEY = 'pr_agent_access_v1';

export const VAULT_PROTECTED_KEYS = [
  WORKSPACE_STORAGE_KEY,
  TIMER_STORAGE_KEY,
  AI_THREADS_KEY,
  AI_CHAT_KEY,
  NB_EXPORT_META_KEY,
  LOCAL_NOTES_KEY,
  OPENJARVIS_CONFIG_KEY,
  GEMINI_KEY_STORAGE_KEY,
  AGENT_ACCESS_STORAGE_KEY,
] as const;

export const MAX_FAILED_ATTEMPTS = 5;
export const COOLDOWN_SECONDS = 15;

export type AutoLockMinutes = 0 | 5 | 15 | 30;

export interface PrivacyPrefs {
  mode: PrivacyMode;
  discreetMode: boolean;
  strictOffline: boolean;
  lockOnHide: boolean;
  chatRetentionDays: ChatRetentionDays;
  aiContextFlags: AiContextFlags;
}

/**
 * New installs start Balanced with Shield off so Server AI works by
 * default; Private Mode remains one tap away and overrides sharing.
 * Existing installs without a stored mode are
 * inferred in getPrivacyPrefs() so their current behavior is not silently
 * changed beyond safer AI-context defaults.
 */
const DEFAULT_PRIVACY_PREFS: PrivacyPrefs = {
  mode: 'balanced',
  discreetMode: false,
  strictOffline: false,
  lockOnHide: false,
  chatRetentionDays: 30,
  aiContextFlags: { ...DEFAULT_AI_CONTEXT_FLAGS },
};

export interface StoredLockRecord {
  version: 1 | 2;
  saltB64: string;
  hashB64: string;
  iterations: number;
  autoLockMinutes: AutoLockMinutes;
  vaultEncrypted: boolean;
  updatedAt: string;
}

interface EncryptedVaultEnvelope {
  version: 1;
  ivB64: string;
  ciphertextB64: string;
  updatedAt: string;
}

export interface EncryptedMonthEnvelope {
  format: typeof ENCRYPTED_MONTH_FORMAT;
  ivB64: string;
  ciphertextB64: string;
  savedAt: string;
}

export interface EncryptedWorkspaceBackup {
  format: typeof ENCRYPTED_BACKUP_FORMAT;
  savedAt: string;
  iterations: number;
  saltB64: string;
  ivB64: string;
  ciphertextB64: string;
}

export interface LocalDataBucket {
  id: 'workspace' | 'chats' | 'notes' | 'config' | 'months' | 'models' | 'linked-ai';
  label: string;
  detail: string;
  bytes: number;
  count: number;
  encrypted?: boolean;
}

// ---------- In-Memory Vault Runtime State (never persisted unencrypted) ----------

let activeVaultKey: CryptoKey | null = null;
const vaultMemoryCache = new Map<string, string>();
// Session-mode Gemini keys live only here: current page memory, never web storage.
let memoryOnlyGeminiKey: string | null = null;
let vaultDirty = false;
let vaultFlushTimer: number | null = null;
let pendingFlushPromise: Promise<boolean> = Promise.resolve(true);
let flushGeneration = 0;
/**
 * Last snapshot whose encrypted write failed. Retained (with its key) so a
 * later flush/unlock can retry instead of silently dropping the changes
 * when the in-memory cache is cleared by locking.
 */
let failedVaultFlush: {
  key: CryptoKey;
  entries: Record<string, string>;
  generation: number;
} | null = null;
let lockChannel: BroadcastChannel | null = null;
const TAB_INSTANCE_ID = `tab-${secureRandomToken(10)}-${Date.now().toString(36)}`;
const monthVaultCallbacks: Array<(newKey: CryptoKey | null, oldKey: CryptoKey | null) => Promise<void>> = [];

export function registerMonthlyVaultReencryptor(
  fn: (newKey: CryptoKey | null, oldKey: CryptoKey | null) => Promise<void>
): void {
  if (!monthVaultCallbacks.includes(fn)) {
    monthVaultCallbacks.push(fn);
  }
}

function getLockChannel(): BroadcastChannel | null {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') {
    return null;
  }
  if (!lockChannel) {
    try {
      lockChannel = new BroadcastChannel(LOCK_CHANNEL_NAME);
    } catch {
      return null;
    }
  }
  return lockChannel;
}

function broadcastLockEvent(): void {
  const payload = { type: 'lock', sender: TAB_INSTANCE_ID, ts: Date.now() };
  try {
    getLockChannel()?.postMessage(payload);
  } catch {
    // Ignore channel errors
  }
  try {
    window.localStorage.setItem(LOCK_SIGNAL_KEY, `${TAB_INSTANCE_ID}:${payload.ts}`);
  } catch {
    // Ignore storage errors
  }
}

export function subscribeCrossTabLock(onRemoteLock: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const ch = getLockChannel();
  const onMsg = (ev: MessageEvent) => {
    const data = ev.data as { type?: string; sender?: string } | null;
    if (data?.type === 'lock' && data.sender !== TAB_INSTANCE_ID) {
      onRemoteLock();
    }
  };
  const onStorage = (ev: StorageEvent) => {
    if (ev.key === LOCK_SIGNAL_KEY && ev.newValue && !ev.newValue.startsWith(`${TAB_INSTANCE_ID}:`)) {
      onRemoteLock();
    }
  };
  ch?.addEventListener('message', onMsg);
  window.addEventListener('storage', onStorage);
  return () => {
    ch?.removeEventListener('message', onMsg);
    window.removeEventListener('storage', onStorage);
  };
}

// ---------- Encoding & Crypto Primitives ----------

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

function toArrayBuffer(view: Uint8Array): ArrayBuffer {
  const buf = new ArrayBuffer(view.byteLength);
  new Uint8Array(buf).set(view);
  return buf;
}

async function derivePasscodeBits(
  secret: string,
  salt: Uint8Array,
  iterations: number
): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    256
  );
  return new Uint8Array(bits);
}

/**
 * Derives a domain-separated authentication verifier and a non-extractable
 * AES-256-GCM vault key from a single PBKDF2-SHA256 pass via HKDF-SHA256.
 * Knowing the stored verifier does not reveal the encryption key.
 */
async function derivePasscodeMaterials(
  secret: string,
  salt: Uint8Array,
  iterations: number
): Promise<{ verifier: Uint8Array; vaultKey: CryptoKey }> {
  const enc = new TextEncoder();
  const masterBits = await derivePasscodeBits(secret, salt, iterations);
  const hkdfKey = await crypto.subtle.importKey(
    'raw',
    toArrayBuffer(masterBits),
    { name: 'HKDF' },
    false,
    ['deriveBits', 'deriveKey']
  );
  const verifierBits = await crypto.subtle.deriveBits(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: toArrayBuffer(salt),
      info: enc.encode('productive-registry/lock-verifier/v2'),
    },
    hkdfKey,
    256
  );
  const vaultKey = await crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: toArrayBuffer(salt),
      info: enc.encode('productive-registry/vault-aes-gcm/v2'),
    },
    hkdfKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
  return { verifier: new Uint8Array(verifierBits), vaultKey };
}

async function deriveAesKey(
  passphrase: string,
  salt: Uint8Array,
  iterations: number,
  usage: KeyUsage[]
): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(passphrase),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    usage
  );
}

async function aesEncryptString(key: CryptoKey, plaintext: string): Promise<{ ivB64: string; ciphertextB64: string }> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plaintext);
  const cipherBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    encoded
  );
  return {
    ivB64: bytesToBase64(iv),
    ciphertextB64: bytesToBase64(new Uint8Array(cipherBuf)),
  };
}

async function aesDecryptString(key: CryptoKey, ivB64: string, ciphertextB64: string): Promise<string> {
  const iv = base64ToBytes(ivB64);
  const ciphertext = base64ToBytes(ciphertextB64);
  const plainBuf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(ciphertext)
  );
  return new TextDecoder().decode(plainBuf);
}

export function isWebCryptoAvailable(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.crypto !== 'undefined' &&
    typeof window.crypto.subtle !== 'undefined'
  );
}

// ---------- Privacy Preferences (Discreet Mode, Offline Shield, Lock on Hide) ----------

function normalizeAiContextFlags(raw: unknown): AiContextFlags {
  const flags = raw && typeof raw === 'object' ? (raw as Partial<AiContextFlags>) : {};
  return {
    roadmap: flags.roadmap !== false,
    errors: Boolean(flags.errors),
    youtube: Boolean(flags.youtube),
    notes: Boolean(flags.notes),
  };
}

export function getPrivacyPrefs(): PrivacyPrefs {
  if (typeof window === 'undefined') return DEFAULT_PRIVACY_PREFS;
  try {
    const raw = window.localStorage.getItem(PRIVACY_PREFS_KEY);
    if (!raw) return DEFAULT_PRIVACY_PREFS;
    const parsed = JSON.parse(raw) as Partial<PrivacyPrefs>;
    const strictOffline = Boolean(parsed.strictOffline);
    const mode: PrivacyMode =
      parsed.mode === 'private' || parsed.mode === 'balanced' || parsed.mode === 'connected'
        ? parsed.mode
        : strictOffline
          ? 'private'
          : 'balanced';
    const retention = [0, 7, 30, 90].includes(Number(parsed.chatRetentionDays))
      ? (Number(parsed.chatRetentionDays) as ChatRetentionDays)
      : PRIVACY_MODE_CONFIGS[mode].chatRetentionDays;
    return {
      mode,
      discreetMode: Boolean(parsed.discreetMode),
      strictOffline,
      lockOnHide: Boolean(parsed.lockOnHide),
      chatRetentionDays: retention,
      aiContextFlags: normalizeAiContextFlags(parsed.aiContextFlags),
    };
  } catch {
    return DEFAULT_PRIVACY_PREFS;
  }
}

export function updatePrivacyPrefs(patch: Partial<PrivacyPrefs>): PrivacyPrefs {
  const current = getPrivacyPrefs();
  const modeConfig = patch.mode ? PRIVACY_MODE_CONFIGS[patch.mode] : null;
  const next: PrivacyPrefs = {
    ...current,
    ...(modeConfig
      ? {
          strictOffline: modeConfig.strictOffline,
          chatRetentionDays: modeConfig.chatRetentionDays,
          aiContextFlags: { ...modeConfig.aiContextFlags },
        }
      : {}),
    ...patch,
    aiContextFlags: normalizeAiContextFlags(patch.aiContextFlags ?? current.aiContextFlags),
  };
  // A mode preset was applied above; an explicit category patch in the
  // same call still wins because normalizeAiContextFlags reads patch first.
  if (modeConfig && !patch.aiContextFlags) {
    next.aiContextFlags = { ...modeConfig.aiContextFlags };
  }
  try {
    window.localStorage.setItem(PRIVACY_PREFS_KEY, JSON.stringify(next));
  } catch {
    // Ignore restricted storage
  }
  applyDiscreetModeDom(next.discreetMode);
  try {
    window.dispatchEvent(new Event('pr-privacy-prefs-updated'));
  } catch {
    // Ignore outside browser
  }
  return next;
}

let titleBeforeDiscreet: string | null = null;

export function applyDiscreetModeDom(enabled: boolean): void {
  if (typeof document === 'undefined') return;
  if (enabled) {
    document.documentElement.setAttribute('data-privacy-blur', 'true');
    if (titleBeforeDiscreet === null) titleBeforeDiscreet = document.title;
    document.title = 'Productive Registry';
  } else {
    document.documentElement.removeAttribute('data-privacy-blur');
    if (titleBeforeDiscreet !== null) {
      document.title = titleBeforeDiscreet;
      titleBeforeDiscreet = null;
    }
  }
}

export function isStrictOfflineEnabled(): boolean {
  return getPrivacyPrefs().strictOffline;
}

// ---------- Workspace Passcode Lock & Encrypted Vault Metadata ----------

export function getStoredLockRecord(): StoredLockRecord | null {
  try {
    const raw = window.localStorage.getItem(PRIVACY_LOCK_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredLockRecord>;
    if (
      (parsed.version !== 1 && parsed.version !== 2) ||
      typeof parsed.saltB64 !== 'string' ||
      typeof parsed.hashB64 !== 'string' ||
      typeof parsed.iterations !== 'number'
    ) {
      return null;
    }
    const auto: AutoLockMinutes =
      parsed.autoLockMinutes === 5 ||
      parsed.autoLockMinutes === 15 ||
      parsed.autoLockMinutes === 30
        ? parsed.autoLockMinutes
        : 0;
    return {
      version: parsed.version,
      saltB64: parsed.saltB64,
      hashB64: parsed.hashB64,
      iterations: Math.max(100_000, Math.min(MAX_PBKDF2_ITERATIONS, parsed.iterations)),
      autoLockMinutes: auto,
      vaultEncrypted: parsed.version === 2 && Boolean(parsed.vaultEncrypted),
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
    };
  } catch {
    return null;
  }
}

export function hasAppPasscode(): boolean {
  return getStoredLockRecord() !== null;
}

export function isVaultEncryptionEnabled(): boolean {
  const rec = getStoredLockRecord();
  return Boolean(rec?.vaultEncrypted);
}

export function isVaultUnlocked(): boolean {
  return activeVaultKey !== null;
}

export function isVaultLocked(): boolean {
  return isVaultEncryptionEnabled() && activeVaultKey === null;
}

export function getAutoLockMinutes(): AutoLockMinutes {
  return getStoredLockRecord()?.autoLockMinutes ?? 0;
}

function notifyLockChanged(): void {
  try {
    window.dispatchEvent(new Event('pr-privacy-lock-updated'));
  } catch {
    // Ignore outside browser
  }
}

function notifyVaultStorageError(message: string): void {
  try {
    window.dispatchEvent(new CustomEvent('pr-vault-storage-error', { detail: message }));
  } catch {
    // Ignore outside browser
  }
}

function readStoredVaultEnvelope(): EncryptedVaultEnvelope | null {
  try {
    const raw = window.localStorage.getItem(PRIVACY_VAULT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<EncryptedVaultEnvelope>;
    if (
      parsed.version !== 1 ||
      typeof parsed.ivB64 !== 'string' ||
      typeof parsed.ciphertextB64 !== 'string'
    ) {
      return null;
    }
    return {
      version: 1,
      ivB64: parsed.ivB64,
      ciphertextB64: parsed.ciphertextB64,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
    };
  } catch {
    return null;
  }
}

type VaultPersistResult = 'saved' | 'superseded' | 'failed';

async function persistVaultSnapshot(
  key: CryptoKey,
  entries: Record<string, string>,
  generation: number
): Promise<VaultPersistResult> {
  try {
    const encrypted = await aesEncryptString(key, JSON.stringify(entries));
    if (generation !== flushGeneration) return 'superseded';
    const envelope: EncryptedVaultEnvelope = {
      version: 1,
      ivB64: encrypted.ivB64,
      ciphertextB64: encrypted.ciphertextB64,
      updatedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(PRIVACY_VAULT_KEY, JSON.stringify(envelope));
    removePlaintextVaultKeys();
    if (failedVaultFlush?.generation === generation) failedVaultFlush = null;
    return 'saved';
  } catch (err) {
    if (generation !== flushGeneration) return 'superseded';
    failedVaultFlush = { key, entries, generation };
    const msg = err instanceof Error ? err.message : 'Could not save encrypted vault locally.';
    notifyVaultStorageError(
      `${msg} Your latest changes are kept in memory and will be retried — free up browser storage, then lock/unlock or keep using the app to retry saving.`
    );
    return 'failed';
  }
}

function queueVaultPersist(
  key: CryptoKey,
  entries: Record<string, string>,
  generation: number
): Promise<boolean> {
  pendingFlushPromise = pendingFlushPromise.then(async () => {
    const result = await persistVaultSnapshot(key, entries, generation);
    return result !== 'failed';
  });
  return pendingFlushPromise;
}

function removePlaintextVaultKeys(): void {
  for (const key of VAULT_PROTECTED_KEYS) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // Ignore
    }
  }
}

function snapshotPlaintextKeysToMap(): Map<string, string> {
  const map = new Map<string, string>();
  for (const key of VAULT_PROTECTED_KEYS) {
    try {
      const val = window.localStorage.getItem(key);
      if (val !== null) map.set(key, val);
    } catch {
      // Ignore
    }
  }
  // A legacy persistent plaintext key migrates into the encrypted snapshot.
  // A legacy session copy stays memory-only and is not made persistent.
  let legacySessionKey: string | null = null;
  try {
    legacySessionKey = window.sessionStorage.getItem(GEMINI_KEY_LEGACY_SESSION_KEY);
  } catch {
    // Ignore restricted storage
  }
  if (legacySessionKey?.trim() && !memoryOnlyGeminiKey && !map.has(GEMINI_KEY_STORAGE_KEY)) {
    memoryOnlyGeminiKey = legacySessionKey.trim();
  }
  try {
    window.sessionStorage.removeItem(GEMINI_KEY_LEGACY_SESSION_KEY);
  } catch {
    // Ignore restricted storage
  }
  return map;
}

function scheduleVaultFlush(): void {
  if (!activeVaultKey) return;
  vaultDirty = true;
  if (vaultFlushTimer !== null) {
    window.clearTimeout(vaultFlushTimer);
  }
  vaultFlushTimer = window.setTimeout(() => {
    vaultFlushTimer = null;
    void flushVaultNow();
  }, 60);
}

/**
 * Flush pending encrypted-vault changes. Resolves false when the write
 * failed; the snapshot is retained for retry (see failedVaultFlush) and a
 * storage-error event is dispatched so the UI can warn instead of claiming
 * the data was saved.
 */
export function flushVaultNow(): Promise<boolean> {
  if (vaultFlushTimer !== null) {
    window.clearTimeout(vaultFlushTimer);
    vaultFlushTimer = null;
  }
  if (activeVaultKey && vaultDirty) {
    const key = activeVaultKey;
    const entries = Object.fromEntries(vaultMemoryCache.entries());
    const gen = flushGeneration;
    vaultDirty = false;
    return queueVaultPersist(key, entries, gen);
  }
  if (failedVaultFlush && failedVaultFlush.generation === flushGeneration) {
    const { key, entries, generation } = failedVaultFlush;
    return queueVaultPersist(key, entries, generation);
  }
  return pendingFlushPromise;
}

function removeLegacyGeminiKeyCopies(): void {
  try {
    window.localStorage.removeItem(GEMINI_KEY_STORAGE_KEY);
  } catch {
    // Ignore restricted storage
  }
  try {
    window.sessionStorage.removeItem(GEMINI_KEY_LEGACY_SESSION_KEY);
  } catch {
    // Ignore restricted storage
  }
}

/**
 * One-time migration for keys written by older versions. The legacy value is
 * read once, both web-storage copies are removed, and the key is kept only in
 * current page memory unless an encrypted-vault copy already takes precedence.
 */
function migrateLegacyGeminiKeyToMemory(): string | null {
  if (memoryOnlyGeminiKey) {
    removeLegacyGeminiKeyCopies();
    return memoryOnlyGeminiKey;
  }
  let legacy: string | null = null;
  try {
    legacy = window.sessionStorage.getItem(GEMINI_KEY_LEGACY_SESSION_KEY);
  } catch {
    // Ignore restricted storage
  }
  if (!legacy) {
    try {
      legacy = window.localStorage.getItem(GEMINI_KEY_STORAGE_KEY);
    } catch {
      // Ignore restricted storage
    }
  }
  removeLegacyGeminiKeyCopies();
  memoryOnlyGeminiKey = legacy?.trim() ? legacy.trim() : null;
  return memoryOnlyGeminiKey;
}

export function hasMemoryOnlyGeminiKey(): boolean {
  return Boolean(memoryOnlyGeminiKey || migrateLegacyGeminiKeyToMemory());
}

/** Keep a Gemini key for this page session only; removes any persistent copy. */
export function setMemoryOnlyGeminiKey(value: string): void {
  memoryOnlyGeminiKey = value.trim() || null;
  removeLegacyGeminiKeyCopies();
  if (isVaultEncryptionEnabled() && activeVaultKey && vaultMemoryCache.delete(GEMINI_KEY_STORAGE_KEY)) {
    scheduleVaultFlush();
  }
}

export function clearMemoryOnlyGeminiKey(): void {
  memoryOnlyGeminiKey = null;
  removeLegacyGeminiKeyCopies();
}

/**
 * Dedicated persistent Gemini-key path. The key is held only in the decrypted
 * in-memory vault cache and reaches web storage solely inside the AES-GCM
 * encrypted vault envelope written by persistVaultSnapshot(). It is never
 * passed through the generic vaultSetItem()/localStorage path.
 */
export function savePersistentGeminiKeyToEncryptedVault(
  value: string
): { ok: boolean; error?: string } {
  if (typeof window === 'undefined') return { ok: false, error: 'Browser storage unavailable.' };
  const clean = value.trim();
  if (!clean) return { ok: false, error: 'Gemini API key is empty.' };
  if (!isVaultEncryptionEnabled()) {
    return {
      ok: false,
      error: 'Persistent Gemini API key storage requires the encrypted workspace vault.',
    };
  }
  if (!activeVaultKey) {
    return { ok: false, error: 'Workspace is locked.' };
  }
  vaultMemoryCache.set(GEMINI_KEY_STORAGE_KEY, clean);
  memoryOnlyGeminiKey = null;
  removeLegacyGeminiKeyCopies();
  scheduleVaultFlush();
  return { ok: true };
}

// ---------- Synchronous Vault-Backed Storage Accessors ----------

export function vaultGetItem(key: string): string | null {
  if (typeof window === 'undefined') return null;
  if (key === GEMINI_KEY_STORAGE_KEY) {
    if (isVaultEncryptionEnabled()) {
      if (!activeVaultKey) return null;
      const persistent = vaultMemoryCache.get(key) ?? null;
      if (persistent) {
        memoryOnlyGeminiKey = null;
        removeLegacyGeminiKeyCopies();
        return persistent;
      }
      return migrateLegacyGeminiKeyToMemory();
    }
    return migrateLegacyGeminiKeyToMemory();
  }
  if (isVaultEncryptionEnabled()) {
    if (!activeVaultKey) return null;
    return vaultMemoryCache.get(key) ?? null;
  }
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function vaultSetItem(key: string, value: string): { ok: boolean; error?: string } {
  if (typeof window === 'undefined') return { ok: false, error: 'Browser storage unavailable.' };
  if (key === GEMINI_KEY_STORAGE_KEY) {
    // Reject rather than redirect: API keys must use
    // savePersistentGeminiKeyToEncryptedVault() or setMemoryOnlyGeminiKey(),
    // never this generic storage path.
    return {
      ok: false,
      error: 'Gemini API keys must use dedicated encrypted-vault or memory-only storage.',
    };
  }
  if (isVaultEncryptionEnabled()) {
    if (!activeVaultKey) {
      return { ok: false, error: 'Workspace is locked.' };
    }
    vaultMemoryCache.set(key, value);
    try {
      window.localStorage.removeItem(key);
    } catch {
      // Ignore
    }
    scheduleVaultFlush();
    return { ok: true };
  }
  try {
    const safeValue = sanitizePlaintextStorageValue(value);
    // codeql[js/clear-text-storage-of-sensitive-data] Generic local-first user
    // data only: the dedicated Gemini API key is rejected above, secret-like
    // JSON fields are stripped, and credential-shaped text is redacted before
    // this plaintext write. Encrypted-vault data uses the separate path above.
    window.localStorage.setItem(key, safeValue);
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Browser storage quota reached.',
    };
  }
}

export function vaultRemoveItem(key: string): void {
  if (typeof window === 'undefined') return;
  if (key === GEMINI_KEY_STORAGE_KEY) clearMemoryOnlyGeminiKey();
  if (isVaultEncryptionEnabled()) {
    if (!activeVaultKey) return;
    vaultMemoryCache.delete(key);
    try {
      window.localStorage.removeItem(key);
    } catch {
      // Ignore
    }
    scheduleVaultFlush();
    return;
  }
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore
  }
}

// ---------- Monthly Archive Encryption Helpers (when Vault is Enabled) ----------

export function isEncryptedMonthEnvelope(candidate: unknown): candidate is EncryptedMonthEnvelope {
  if (!candidate || typeof candidate !== 'object') return false;
  const c = candidate as Partial<EncryptedMonthEnvelope>;
  return (
    c.format === ENCRYPTED_MONTH_FORMAT &&
    typeof c.ivB64 === 'string' &&
    typeof c.ciphertextB64 === 'string'
  );
}

export async function maybeEncryptMonthText(
  plainJson: string,
  overrideKey?: CryptoKey | null
): Promise<string> {
  const key = overrideKey !== undefined ? overrideKey : activeVaultKey;
  if (!key) return plainJson;
  const encrypted = await aesEncryptString(key, plainJson);
  const env: EncryptedMonthEnvelope = {
    format: ENCRYPTED_MONTH_FORMAT,
    ivB64: encrypted.ivB64,
    ciphertextB64: encrypted.ciphertextB64,
    savedAt: new Date().toISOString(),
  };
  return JSON.stringify(env);
}

export async function decryptMonthTextIfNeeded(
  rawText: string,
  overrideKey?: CryptoKey | null
): Promise<{ ok: true; text: string; encrypted: boolean } | { ok: false; locked: boolean }> {
  try {
    const parsed = JSON.parse(rawText);
    if (!isEncryptedMonthEnvelope(parsed)) {
      return { ok: true, text: rawText, encrypted: false };
    }
    const key = overrideKey !== undefined ? overrideKey : activeVaultKey;
    if (!key) return { ok: false, locked: true };
    const plain = await aesDecryptString(key, parsed.ivB64, parsed.ciphertextB64);
    return { ok: true, text: plain, encrypted: true };
  } catch {
    return { ok: false, locked: false };
  }
}

// ---------- Passcode Setup, Verification, Unlock, Lock, Upgrade ----------

export async function setAppPasscode(
  passcode: string,
  autoLockMinutes: AutoLockMinutes = 15,
  opts?: { allowLegacyShortPasscode?: boolean }
): Promise<{ ok: boolean; error?: string }> {
  const clean = passcode.trim();
  if (!opts?.allowLegacyShortPasscode && clean.length < MIN_PASSCODE_LENGTH) {
    return {
      ok: false,
      error: `Use at least ${MIN_PASSCODE_LENGTH} characters for your passcode — a short phrase you can remember beats a short PIN. Existing shorter passcodes still unlock.`,
    };
  }
  if (!isWebCryptoAvailable()) {
    return { ok: false, error: 'Local security tools are unavailable in this browser context.' };
  }

  try {
    const oldKey = activeVaultKey;
    const existingRecord = getStoredLockRecord();

    // Snapshot current workspace data before touching keys
    let snapshotMap: Map<string, string>;
    if (existingRecord?.vaultEncrypted && oldKey) {
      snapshotMap = new Map(vaultMemoryCache.entries());
    } else if (!existingRecord?.vaultEncrypted) {
      snapshotMap = snapshotPlaintextKeysToMap();
    } else {
      return { ok: false, error: 'Unlock your vault before changing the passcode.' };
    }

    const salt = crypto.getRandomValues(new Uint8Array(16));
    const { verifier, vaultKey } = await derivePasscodeMaterials(clean, salt, PBKDF2_ITERATIONS);

    // Flush any pending old write first; never re-key over unsaved changes.
    const flushed = await flushVaultNow();
    if (!flushed) {
      return {
        ok: false,
        error: 'Could not save the current encrypted workspace (browser storage may be full). Passcode was not changed.',
      };
    }
    // Capture previous envelope/record so a failed lock-record write can be
    // rolled back instead of leaving a vault no passcode can open.
    const previousEnvelopeRaw = window.localStorage.getItem(PRIVACY_VAULT_KEY);
    const previousLockRaw = window.localStorage.getItem(PRIVACY_LOCK_KEY);
    const gen = ++flushGeneration;
    failedVaultFlush = null;
    const entries = Object.fromEntries(snapshotMap.entries());
    const saved = await persistVaultSnapshot(vaultKey, entries, gen);
    if (saved !== 'saved') {
      return {
        ok: false,
        error: 'Could not encrypt workspace (browser storage may be full). Existing data was left untouched.',
      };
    }

    const record: StoredLockRecord = {
      version: 2,
      saltB64: bytesToBase64(salt),
      hashB64: bytesToBase64(verifier),
      iterations: PBKDF2_ITERATIONS,
      autoLockMinutes,
      vaultEncrypted: true,
      updatedAt: new Date().toISOString(),
    };
    try {
      window.localStorage.setItem(PRIVACY_LOCK_KEY, JSON.stringify(record));
    } catch {
      // Roll the envelope back to match the still-current lock record.
      try {
        if (previousEnvelopeRaw === null) window.localStorage.removeItem(PRIVACY_VAULT_KEY);
        else window.localStorage.setItem(PRIVACY_VAULT_KEY, previousEnvelopeRaw);
        if (previousLockRaw === null) window.localStorage.removeItem(PRIVACY_LOCK_KEY);
        else window.localStorage.setItem(PRIVACY_LOCK_KEY, previousLockRaw);
      } catch {
        // Best effort; surface the failure below either way.
      }
      if (!existingRecord?.vaultEncrypted) {
        // First-time setup: persistVaultSnapshot removed plaintext copies,
        // so put them back (API key stays memory-only) before giving up.
        const rollbackGeminiKey = snapshotMap.get(GEMINI_KEY_STORAGE_KEY);
        if (rollbackGeminiKey !== undefined) memoryOnlyGeminiKey = rollbackGeminiKey.trim() || null;
        const rollbackEntries = [...snapshotMap.entries()].filter(([k]) => k !== GEMINI_KEY_STORAGE_KEY);
        for (const [k, v] of rollbackEntries) {
          try {
            window.localStorage.setItem(k, sanitizePlaintextStorageValue(v));
          } catch {
            // Best effort under quota pressure.
          }
        }
      }
      return {
        ok: false,
        error: 'Could not save the new passcode record (browser storage may be full). Your previous passcode and workspace were left in place.',
      };
    }

    // Activate new in-memory vault cache & remove plaintext copies
    vaultMemoryCache.clear();
    for (const [k, v] of snapshotMap.entries()) {
      vaultMemoryCache.set(k, v);
    }
    activeVaultKey = vaultKey;
    vaultDirty = false;
    if (vaultMemoryCache.has(GEMINI_KEY_STORAGE_KEY)) memoryOnlyGeminiKey = null;
    removePlaintextVaultKeys();
    try {
      window.sessionStorage.removeItem(GEMINI_KEY_LEGACY_SESSION_KEY);
    } catch {
      // Ignore restricted storage
    }

    // Encrypt / re-encrypt monthly archive vault files in OPFS & IndexedDB
    for (const cb of monthVaultCallbacks) {
      await cb(vaultKey, oldKey).catch(() => undefined);
    }

    resetLockAttempts();
    notifyLockChanged();
    return { ok: true };
  } catch {
    return { ok: false, error: 'Could not enable encrypted workspace lock.' };
  }
}

export async function verifyAppPasscode(passcode: string): Promise<boolean> {
  const record = getStoredLockRecord();
  if (!record) return true;
  if (!isWebCryptoAvailable()) return false;
  try {
    const salt = base64ToBytes(record.saltB64);
    const expected = base64ToBytes(record.hashB64);
    if (record.version === 2) {
      const { verifier } = await derivePasscodeMaterials(passcode.trim(), salt, record.iterations);
      return timingSafeEqualBytes(verifier, expected);
    }
    const actual = await derivePasscodeBits(passcode.trim(), salt, record.iterations);
    return timingSafeEqualBytes(actual, expected);
  } catch {
    return false;
  }
}

/**
 * Verifies passcode, decrypts the AES-256-GCM vault into memory, and upgrades
 * legacy v1 passcode-only locks to v2 encrypted-at-rest vaults transparently.
 */
export async function unlockAppVault(
  passcode: string
): Promise<{ ok: true; upgraded: boolean } | { ok: false; error: string }> {
  const record = getStoredLockRecord();
  if (!record) {
    return { ok: true, upgraded: false };
  }
  if (!isWebCryptoAvailable()) {
    return { ok: false, error: 'Local security tools are unavailable in this browser context.' };
  }

  await pendingFlushPromise;
  // Retry a previously failed encrypted write before loading the envelope;
  // loading the stale envelope would silently drop those changes.
  if (failedVaultFlush && failedVaultFlush.generation === flushGeneration) {
    const retried = await flushVaultNow();
    if (!retried) {
      return {
        ok: false,
        error:
          'Your latest changes could not be saved to the encrypted vault (browser storage may be full). Free up storage and try unlocking again — nothing was overwritten.',
      };
    }
  }

  const clean = passcode.trim();
  try {
    const salt = base64ToBytes(record.saltB64);
    const expected = base64ToBytes(record.hashB64);

    if (record.version === 2 && record.vaultEncrypted) {
      const { verifier, vaultKey } = await derivePasscodeMaterials(clean, salt, record.iterations);
      if (!timingSafeEqualBytes(verifier, expected)) {
        return { ok: false, error: 'Incorrect passcode.' };
      }

      const envelope = readStoredVaultEnvelope();
      vaultMemoryCache.clear();
      if (envelope) {
        const plainJson = await aesDecryptString(vaultKey, envelope.ivB64, envelope.ciphertextB64);
        const parsed = stripDangerousKeys(JSON.parse(plainJson));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
            if (typeof v === 'string') {
              vaultMemoryCache.set(k, v);
            }
          }
        }
      } else {
        // Recover any legacy plaintext keys if vault envelope wasn't present yet
        const legacy = snapshotPlaintextKeysToMap();
        for (const [k, v] of legacy.entries()) {
          vaultMemoryCache.set(k, v);
        }
      }

      activeVaultKey = vaultKey;
      vaultDirty = false;
      if (vaultMemoryCache.has(GEMINI_KEY_STORAGE_KEY)) {
        memoryOnlyGeminiKey = null;
        removeLegacyGeminiKeyCopies();
      } else {
        migrateLegacyGeminiKeyToMemory();
      }
      removePlaintextVaultKeys();
      window.dispatchEvent(new Event('pr-vault-unlocked'));
      return { ok: true, upgraded: false };
    }

    // Legacy v1 lock verification + automatic upgrade to v2 AES-256-GCM vault
    const actual = await derivePasscodeBits(clean, salt, record.iterations);
    if (!timingSafeEqualBytes(actual, expected)) {
      return { ok: false, error: 'Incorrect passcode.' };
    }

    const upgradeRes = await setAppPasscode(clean, record.autoLockMinutes, {
      allowLegacyShortPasscode: true,
    });
    if (upgradeRes.ok) {
      window.dispatchEvent(new Event('pr-vault-unlocked'));
      return { ok: true, upgraded: true };
    }
    return { ok: true, upgraded: false };
  } catch {
    return { ok: false, error: 'Could not unlock encrypted workspace.' };
  }
}

/**
 * Immediately wipes the AES key and decrypted memory cache from this tab,
 * flushes any unsaved encrypted changes, and signals other open tabs to lock.
 */
export function lockAppVault(options?: { broadcast?: boolean }): void {
  if (!hasAppPasscode()) return;
  if (vaultFlushTimer !== null) {
    window.clearTimeout(vaultFlushTimer);
    vaultFlushTimer = null;
  }

  // Capture any unsaved encrypted state synchronously before clearing memory.
  // If this write fails, the snapshot is retained for retry on next unlock
  // rather than being lost with the cleared cache.
  if (activeVaultKey && vaultDirty) {
    const key = activeVaultKey;
    const entries = Object.fromEntries(vaultMemoryCache.entries());
    const gen = flushGeneration;
    vaultDirty = false;
    void queueVaultPersist(key, entries, gen);
  }

  activeVaultKey = null;
  vaultMemoryCache.clear();
  memoryOnlyGeminiKey = null;
  vaultDirty = false;

  try {
    window.dispatchEvent(new Event('pr-vault-locked'));
  } catch {
    // Ignore
  }

  if (options?.broadcast !== false) {
    broadcastLockEvent();
  }
}

export function setAutoLockMinutes(minutes: AutoLockMinutes): void {
  const record = getStoredLockRecord();
  if (!record) return;
  const next: StoredLockRecord = {
    ...record,
    autoLockMinutes: minutes,
    updatedAt: new Date().toISOString(),
  };
  try {
    window.localStorage.setItem(PRIVACY_LOCK_KEY, JSON.stringify(next));
    notifyLockChanged();
  } catch {
    // Ignore storage error
  }
}

/**
 * Remove the passcode and decrypt the vault back to plain local storage.
 * All-or-nothing: if any entry cannot be restored (quota) or monthly files
 * cannot be decrypted, the lock and encrypted vault stay in place and an
 * error is returned instead of silently destroying the only copy.
 */
export async function clearAppPasscode(): Promise<{ ok: boolean; error?: string }> {
  const oldKey = activeVaultKey;
  if (isVaultEncryptionEnabled() && !oldKey) {
    return { ok: false, error: 'Unlock your vault before turning off the passcode.' };
  }
  if (vaultFlushTimer !== null) {
    window.clearTimeout(vaultFlushTimer);
    vaultFlushTimer = null;
  }
  // Make sure the encrypted copy is current before decrypting from memory.
  const flushed = await flushVaultNow();
  if (!flushed) {
    return {
      ok: false,
      error:
        'Your latest changes could not be saved to the encrypted vault (browser storage may be full). Passcode was left on.',
    };
  }

  if (oldKey) {
    // Restore decrypted entries back to normal localStorage before removing
    // the lock, except the Gemini API key: without the encrypted vault it
    // moves to current page memory only and is never restored to web storage.
    // The cache stays intact until every restore succeeds.
    const restorableEntries = [...vaultMemoryCache.entries()].filter(
      ([k]) => k !== GEMINI_KEY_STORAGE_KEY
    );
    const failedKeys: string[] = [];
    for (const [k, v] of restorableEntries) {
      try {
        window.localStorage.setItem(k, sanitizePlaintextStorageValue(v));
      } catch {
        failedKeys.push(k);
      }
    }
    if (failedKeys.length > 0) {
      // Remove partial plaintext copies; the encrypted vault remains the
      // single source of truth while the lock stays on.
      removePlaintextVaultKeys();
      return {
        ok: false,
        error:
          'Could not decrypt everything back to browser storage (it may be full). Your passcode and encrypted vault were left in place — free up storage and try again.',
      };
    }
    try {
      for (const cb of monthVaultCallbacks) {
        await cb(null, oldKey);
      }
    } catch {
      removePlaintextVaultKeys();
      return {
        ok: false,
        error:
          'Saved monthly files could not be decrypted. Your passcode and encrypted vault were left in place.',
      };
    }
    const persistentGeminiKey = vaultMemoryCache.get(GEMINI_KEY_STORAGE_KEY);
    if (persistentGeminiKey !== undefined) {
      memoryOnlyGeminiKey = persistentGeminiKey.trim() || null;
      removeLegacyGeminiKeyCopies();
    }
  } else {
    migrateLegacyGeminiKeyToMemory();
  }

  flushGeneration += 1;
  failedVaultFlush = null;
  activeVaultKey = null;
  vaultMemoryCache.clear();
  vaultDirty = false;

  try {
    window.localStorage.removeItem(PRIVACY_VAULT_KEY);
    window.localStorage.removeItem(PRIVACY_LOCK_KEY);
    resetLockAttempts();
    notifyLockChanged();
  } catch {
    return {
      ok: false,
      error: 'Data was decrypted, but the lock record could not be removed from browser storage.',
    };
  }
  return { ok: true };
}

// ---------- Persistent Cooldown (survives new tabs & reloads) ----------

export function getLockCooldownState(): {
  attempts: number;
  cycles: number;
  lockedUntil: number;
} {
  try {
    const raw =
      window.localStorage.getItem(LOCK_COOLDOWN_KEY) ||
      window.sessionStorage.getItem(LOCK_COOLDOWN_KEY);
    if (!raw) return { attempts: 0, cycles: 0, lockedUntil: 0 };
    const parsed = JSON.parse(raw) as {
      attempts?: number;
      cycles?: number;
      lockedUntil?: number;
    };
    const lockedUntil = Number.isFinite(parsed.lockedUntil) ? Number(parsed.lockedUntil) : 0;
    const attempts = Number.isFinite(parsed.attempts) ? Math.max(0, Number(parsed.attempts)) : 0;
    const cycles = Number.isFinite(parsed.cycles) ? Math.max(0, Number(parsed.cycles)) : 0;
    if (lockedUntil > 0 && lockedUntil <= Date.now()) {
      // Cooldown expired; keep the cycle count so repeat failures escalate.
      // Note: client cooldown slows casual guessing only — it cannot stop
      // offline brute force against a copied vault, which is why the
      // passcode length and PBKDF2 work factor matter.
      return { attempts: 0, cycles, lockedUntil: 0 };
    }
    return { attempts, cycles, lockedUntil };
  } catch {
    return { attempts: 0, cycles: 0, lockedUntil: 0 };
  }
}

export function recordFailedUnlockAttempt(): {
  attempts: number;
  cycles: number;
  lockedUntil: number;
} {
  const current = getLockCooldownState();
  const attempts = current.attempts + 1;
  const hitLimit = attempts >= MAX_FAILED_ATTEMPTS;
  const cycles = hitLimit ? current.cycles + 1 : current.cycles;
  const cooldownSec = hitLimit
    ? Math.min(COOLDOWN_SECONDS * 2 ** (cycles - 1), 900)
    : 0;
  const lockedUntil = hitLimit ? Date.now() + cooldownSec * 1000 : 0;
  const next = { attempts: hitLimit ? 0 : attempts, cycles, lockedUntil };
  try {
    window.localStorage.setItem(LOCK_COOLDOWN_KEY, JSON.stringify(next));
    window.sessionStorage.removeItem(LOCK_COOLDOWN_KEY);
  } catch {
    try {
      window.sessionStorage.setItem(LOCK_COOLDOWN_KEY, JSON.stringify(next));
    } catch {
      // Ignore restricted storage
    }
  }
  return next;
}

export function resetLockAttempts(): void {
  try {
    window.localStorage.removeItem(LOCK_COOLDOWN_KEY);
  } catch {
    // Ignore
  }
  try {
    window.sessionStorage.removeItem(LOCK_COOLDOWN_KEY);
  } catch {
    // Ignore
  }
}

// ---------- Full-Workspace Encrypted Backup Helpers (AES-256-GCM) ----------

export function isEncryptedWorkspaceBackup(
  candidate: unknown
): candidate is EncryptedWorkspaceBackup {
  if (!candidate || typeof candidate !== 'object') return false;
  const c = candidate as Partial<EncryptedWorkspaceBackup>;
  return (
    c.format === ENCRYPTED_BACKUP_FORMAT &&
    typeof c.saltB64 === 'string' &&
    typeof c.ivB64 === 'string' &&
    typeof c.ciphertextB64 === 'string' &&
    typeof c.iterations === 'number'
  );
}

export async function encryptWorkspaceBackup(
  data: unknown,
  passphrase: string
): Promise<EncryptedWorkspaceBackup> {
  const clean = passphrase.trim();
  if (clean.length < MIN_BACKUP_PASSPHRASE_LENGTH) {
    throw new Error(
      `Use at least ${MIN_BACKUP_PASSPHRASE_LENGTH} characters for a backup passphrase — a memorable phrase is best. Older backups still restore with their original passphrase.`
    );
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await deriveAesKey(clean, salt, PBKDF2_ITERATIONS, ['encrypt']);
  const { ivB64, ciphertextB64 } = await aesEncryptString(
    key,
    JSON.stringify(stripSecretFields(data))
  );
  return {
    format: ENCRYPTED_BACKUP_FORMAT,
    savedAt: new Date().toISOString(),
    iterations: PBKDF2_ITERATIONS,
    saltB64: bytesToBase64(salt),
    ivB64,
    ciphertextB64,
  };
}

export async function decryptWorkspaceBackup<T>(
  envelope: EncryptedWorkspaceBackup,
  passphrase: string
): Promise<T> {
  const salt = base64ToBytes(envelope.saltB64);
  const iterations = Math.max(100_000, Math.min(MAX_PBKDF2_ITERATIONS, envelope.iterations));
  const key = await deriveAesKey(passphrase.trim(), salt, iterations, ['decrypt']);
  const plainText = await aesDecryptString(key, envelope.ivB64, envelope.ciphertextB64);
  const parsed = JSON.parse(plainText);
  return stripDangerousKeys(parsed) as T;
}

// ---------- Local Storage Inventory & Selective Erase ----------

function byteLen(str: string | null): number {
  if (!str) return 0;
  try {
    return new Blob([str]).size;
  } catch {
    return str.length * 2;
  }
}

async function measureMonthlyVaultStorage(): Promise<{ count: number; bytes: number }> {
  let count = 0;
  let bytes = 0;
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.getDirectory) {
      const root = await navigator.storage.getDirectory();
      const dir = (await root.getDirectoryHandle(OPFS_MONTH_DIR)) as FileSystemDirectoryHandle & {
        values?: () => AsyncIterable<FileSystemHandle>;
      };
      if (typeof dir.values === 'function') {
        for await (const entry of dir.values()) {
          if (entry.kind !== 'file') continue;
          const f = await (entry as FileSystemFileHandle).getFile();
          count += 1;
          bytes += f.size;
        }
        return { count, bytes };
      }
    }
  } catch {
    // Directory may not exist; fall through to IndexedDB check
  }

  try {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(IDB_MONTH_NAME, 1);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    if (db.objectStoreNames.contains('files')) {
      const rows = await new Promise<Array<{ sizeBytes?: number }>>((resolve, reject) => {
        const tx = db.transaction('files', 'readonly');
        const req = tx.objectStore('files').getAll();
        req.onsuccess = () => resolve((req.result as Array<{ sizeBytes?: number }>) || []);
        req.onerror = () => reject(req.error);
      });
      count = rows.length;
      bytes = rows.reduce((acc, r) => acc + (r?.sizeBytes || 0), 0);
    }
    db.close();
  } catch {
    // Ignore when unavailable
  }

  return { count, bytes };
}

export async function getLocalDataInventory(): Promise<LocalDataBucket[]> {
  const encrypted = isVaultEncryptionEnabled();
  let wsBytes = 0;
  let chatBytes = 0;
  let chatCount = 0;
  let noteBytes = 0;
  let noteCount = 0;
  let configBytes = 0;
  let configCount = 0;
  let modelBytes = 0;
  let modelCount = 0;
  let agentBytes = 0;
  let agentPending = 0;

  try {
    wsBytes =
      byteLen(vaultGetItem(WORKSPACE_STORAGE_KEY)) +
      byteLen(vaultGetItem(TIMER_STORAGE_KEY));

    const threadsRaw = vaultGetItem(AI_THREADS_KEY);
    chatBytes =
      byteLen(threadsRaw) +
      byteLen(vaultGetItem(AI_CHAT_KEY)) +
      byteLen(vaultGetItem(NB_EXPORT_META_KEY));
    if (threadsRaw) {
      const parsed = JSON.parse(threadsRaw);
      if (Array.isArray(parsed)) chatCount = parsed.length;
    }

    const notesRaw = vaultGetItem(LOCAL_NOTES_KEY);
    noteBytes = byteLen(notesRaw);
    if (notesRaw) {
      const parsed = JSON.parse(notesRaw);
      if (Array.isArray(parsed)) noteCount = parsed.length;
    }

    const ojRaw = vaultGetItem(OPENJARVIS_CONFIG_KEY);
    const geminiKeyRaw = vaultGetItem(GEMINI_KEY_STORAGE_KEY);
    const usageRaw = window.localStorage.getItem(PROFILE_USAGE_KEY);
    const qsRaw = window.localStorage.getItem(QUICK_START_DISMISSED_KEY);
    const finishRaw = window.localStorage.getItem(SURFACE_FINISH_KEY);
    const depthRaw = window.localStorage.getItem(DEPTH_MODE_KEY);
    const autoApplyRaw = vaultGetItem(HELIUM_AUTO_APPLY_KEY) ?? window.localStorage.getItem(HELIUM_AUTO_APPLY_KEY);
    configBytes =
      byteLen(ojRaw) +
      byteLen(geminiKeyRaw) +
      byteLen(usageRaw) +
      byteLen(qsRaw) +
      byteLen(finishRaw) +
      byteLen(depthRaw) +
      byteLen(autoApplyRaw);
    configCount = [ojRaw, geminiKeyRaw, usageRaw, qsRaw, finishRaw, depthRaw, autoApplyRaw].filter(Boolean).length;

    const agentRaw = vaultGetItem(AGENT_ACCESS_STORAGE_KEY);
    agentBytes = byteLen(agentRaw);
    if (agentRaw) {
      const parsed = JSON.parse(agentRaw) as { proposals?: Array<{ status?: string }> };
      agentPending = Array.isArray(parsed.proposals)
        ? parsed.proposals.filter((p) => p.status === 'pending').length
        : 0;
    }

    const modelsRaw = window.localStorage.getItem(MODEL_META_KEY);
    if (modelsRaw) {
      const parsed = JSON.parse(modelsRaw) as Array<{ bytes?: number }>;
      if (Array.isArray(parsed)) {
        modelCount = parsed.length;
        modelBytes = parsed.reduce((acc, m) => acc + (Number(m?.bytes) || 0), 0);
      }
    }
  } catch {
    // Ignore restricted storage
  }

  const vault = await measureMonthlyVaultStorage();

  return [
    {
      id: 'workspace',
      label: 'Workspace Plan & Logs',
      detail: encrypted
        ? 'Encrypted at rest (AES-256-GCM) · schedule, chapters, tests, habits, goals'
        : 'Daily schedule, chapters, tests, habits, goals, and settings',
      bytes: wsBytes,
      count: wsBytes > 0 ? 1 : 0,
      encrypted,
    },
    {
      id: 'chats',
      label: 'Assistant Conversations',
      detail: `${chatCount} saved thread${chatCount === 1 ? '' : 's'} ${encrypted ? 'encrypted' : 'on this device'}`,
      bytes: chatBytes,
      count: chatCount,
      encrypted,
    },
    {
      id: 'notes',
      label: 'Saved Notebook Notes',
      detail: `${noteCount} local note${noteCount === 1 ? '' : 's'} ${encrypted ? 'encrypted' : 'saved for reference'}`,
      bytes: noteBytes,
      count: noteCount,
      encrypted,
    },
    {
      id: 'config',
      label: 'Preferences & AI Engine Config',
      detail: 'Optional Gemini API key, local server URL/model, surface finish & 3D depth',
      bytes: configBytes,
      count: configCount,
      encrypted:
        encrypted &&
        Boolean(vaultGetItem(OPENJARVIS_CONFIG_KEY) || vaultGetItem(GEMINI_KEY_STORAGE_KEY)),
    },
    {
      id: 'months',
      label: 'Monthly Storage Files',
      detail: `${vault.count} saved month file${vault.count === 1 ? '' : 's'} ${encrypted ? '(AES-256-GCM encrypted)' : 'in browser storage'}`,
      bytes: vault.bytes,
      count: vault.count,
      encrypted,
    },
    {
      id: 'linked-ai',
      label: 'Linked AI (MCP) Access',
      detail: `${agentPending} pending proposal${agentPending === 1 ? '' : 's'} · settings, approval queue, and audit ${encrypted ? 'encrypted' : 'on this device'} · never in backups`,
      bytes: agentBytes,
      count: agentPending,
      encrypted,
    },
    {
      id: 'models',
      label: 'Cached Local AI Models',
      detail: `${modelCount} downloaded model file${modelCount === 1 ? '' : 's'}`,
      bytes: modelBytes,
      count: modelCount,
      encrypted: false,
    },
  ];
}

export function clearAiChatHistory(): void {
  try {
    vaultRemoveItem(AI_THREADS_KEY);
    vaultRemoveItem(AI_CHAT_KEY);
    vaultRemoveItem(NB_EXPORT_META_KEY);
    window.dispatchEvent(new Event('pr-local-data-cleared'));
  } catch {
    // Ignore
  }
}

export function clearAgentAccessData(): void {
  try {
    vaultRemoveItem(AGENT_ACCESS_STORAGE_KEY);
    window.dispatchEvent(new Event('pr-agent-access-updated'));
    window.dispatchEvent(new Event('pr-local-data-cleared'));
  } catch {
    // Ignore
  }
}

export function clearLocalNotesData(): void {
  try {
    vaultRemoveItem(LOCAL_NOTES_KEY);
    window.dispatchEvent(new Event('pr-local-data-cleared'));
  } catch {
    // Ignore
  }
}

export function clearLocalConfigData(): void {
  try {
    vaultRemoveItem(OPENJARVIS_CONFIG_KEY);
    vaultRemoveItem(GEMINI_KEY_STORAGE_KEY);
    // Reset the Assistant auto-apply opt-in with the rest of AI config.
    vaultRemoveItem(HELIUM_AUTO_APPLY_KEY);
    window.localStorage.removeItem(HELIUM_AUTO_APPLY_KEY);
    window.localStorage.removeItem(PROFILE_USAGE_KEY);
    window.localStorage.removeItem(QUICK_START_DISMISSED_KEY);
    window.localStorage.removeItem(SURFACE_FINISH_KEY);
    window.localStorage.removeItem(DEPTH_MODE_KEY);
    window.dispatchEvent(new Event('pr-openjarvis-config-updated'));
    window.dispatchEvent(new Event('pr-gemini-config-updated'));
    window.dispatchEvent(new Event('pr-quick-start-updated'));
    window.dispatchEvent(new Event('pr-finish-updated'));
    window.dispatchEvent(new Event('pr-depth-updated'));
    window.dispatchEvent(new Event('pr-local-data-cleared'));
  } catch {
    // Ignore
  }
}

export async function clearMonthlyVaultFiles(): Promise<void> {
  try {
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase(IDB_MONTH_NAME);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    });
  } catch {
    // Ignore
  }
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.getDirectory) {
      const root = await navigator.storage.getDirectory();
      await root.removeEntry(OPFS_MONTH_DIR, { recursive: true });
    }
  } catch {
    // Directory may not exist
  }
}

export async function clearCachedModelsData(): Promise<void> {
  try {
    window.localStorage.removeItem(MODEL_META_KEY);
  } catch {
    // Ignore
  }
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.getDirectory) {
      const root = await navigator.storage.getDirectory();
      await root.removeEntry(OPFS_MODEL_DIR, { recursive: true });
    }
  } catch {
    // Directory may not exist
  }
}

// ---------- Sanitizers & Input Guards ----------

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function stripDangerousKeys<T>(value: T, depth = 0): T {
  if (depth > 32) return null as T;
  if (Array.isArray(value)) {
    return value
      .slice(0, 50000)
      .map((item) => stripDangerousKeys(item, depth + 1)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (DANGEROUS_KEYS.has(key)) continue;
      out[key] = stripDangerousKeys(val, depth + 1);
    }
    return out as T;
  }
  return value;
}

export function safeExternalUrl(raw: string | undefined | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function sanitizeCsvCell(value: string | number | undefined | null): string {
  const s = value === undefined || value === null ? '' : String(value);
  // Neutralize spreadsheet formula injection (=, +, -, @, tab, CR)
  const neutralized = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  if (/[",\n\r]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

/**
 * POSIX single-quote escaping so pasted text can never trigger command
 * substitution (`$()`, backticks), variable expansion, or backslash escapes.
 */
export function quotePosixShellArg(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

// ---------- Complete Local Data Wipe ----------

export async function wipeAllLocalData(): Promise<void> {
  if (vaultFlushTimer !== null) {
    window.clearTimeout(vaultFlushTimer);
    vaultFlushTimer = null;
  }
  flushGeneration += 1;
  failedVaultFlush = null;
  activeVaultKey = null;
  vaultMemoryCache.clear();
  memoryOnlyGeminiKey = null;
  vaultDirty = false;

  await clearMonthlyVaultFiles();
  await clearCachedModelsData();
  try {
    window.localStorage.clear();
  } catch {
    // Ignore restricted storage
  }
  try {
    window.sessionStorage.clear();
  } catch {
    // Ignore restricted storage
  }
  applyDiscreetModeDom(false);
  notifyLockChanged();
  try {
    // Notify every mounted surface that holds in-memory copies (Linked AI
    // store, Assistant chats/config) so erased data cannot be resurrected
    // by the next interaction persisting stale state.
    window.dispatchEvent(new Event('pr-privacy-prefs-updated'));
    window.dispatchEvent(new Event('pr-agent-access-updated'));
    window.dispatchEvent(new Event('pr-ai-chat-updated'));
    window.dispatchEvent(new Event('pr-openjarvis-config-updated'));
    window.dispatchEvent(new Event('pr-gemini-config-updated'));
    window.dispatchEvent(new Event('pr-quick-start-updated'));
    window.dispatchEvent(new Event('pr-finish-updated'));
    window.dispatchEvent(new Event('pr-depth-updated'));
    window.dispatchEvent(new Event('pr-workspace-erased'));
    window.dispatchEvent(new Event('pr-local-data-cleared'));
  } catch {
    // Ignore
  }
}
