// 100% client-side privacy preferences, passcode lock, full-workspace backup encryption,
// local storage inventory, selective data clearing, and sanitization helpers.
// Uses native Web Crypto API (PBKDF2-SHA256 + AES-256-GCM). Zero network calls.

export const PRIVACY_LOCK_KEY = 'productive_registry_lock_v1';
export const PRIVACY_PREFS_KEY = 'productive_registry_privacy_prefs_v1';
export const LOCK_COOLDOWN_KEY = 'pr_lock_cooldown_v1';
export const ENCRYPTED_BACKUP_FORMAT = 'productive-registry-backup-enc-v1' as const;
export const MAX_IMPORT_BYTES = 10 * 1024 * 1024; // 10 MB safety cap

const PBKDF2_ITERATIONS = 210_000;
const OPFS_MONTH_DIR = 'monthly-archives';
const OPFS_MODEL_DIR = 'pr-litert-models';
const IDB_MONTH_NAME = 'pr_monthly_vault_v1';

const WORKSPACE_STORAGE_KEY = 'productive_registry_state_v2';
const TIMER_STORAGE_KEY = 'productive_registry_timer_v2';
const AI_THREADS_KEY = 'productive_registry_ai_threads_v2';
const AI_CHAT_KEY = 'productive_registry_ai_chat_v1';
const NB_EXPORT_META_KEY = 'productive_registry_nb_export_v1';
const LOCAL_NOTES_KEY = 'productive_registry_local_notes_v1';
const MODEL_META_KEY = 'pr_web_edge_saved_models_v1';

export const MAX_FAILED_ATTEMPTS = 5;
export const COOLDOWN_SECONDS = 15;

export type AutoLockMinutes = 0 | 5 | 15 | 30;

export interface PrivacyPrefs {
  discreetMode: boolean;
  strictOffline: boolean;
  lockOnHide: boolean;
}

const DEFAULT_PRIVACY_PREFS: PrivacyPrefs = {
  discreetMode: false,
  strictOffline: false,
  lockOnHide: false,
};

export interface StoredLockRecord {
  version: 1;
  saltB64: string;
  hashB64: string;
  iterations: number;
  autoLockMinutes: AutoLockMinutes;
  updatedAt: string;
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
  id: 'workspace' | 'chats' | 'notes' | 'months' | 'models';
  label: string;
  detail: string;
  bytes: number;
  count: number;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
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

export function isWebCryptoAvailable(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.crypto !== 'undefined' &&
    typeof window.crypto.subtle !== 'undefined'
  );
}

// ---------- Privacy Preferences (Discreet Mode, Offline Shield, Lock on Hide) ----------

export function getPrivacyPrefs(): PrivacyPrefs {
  if (typeof window === 'undefined') return DEFAULT_PRIVACY_PREFS;
  try {
    const raw = window.localStorage.getItem(PRIVACY_PREFS_KEY);
    if (!raw) return DEFAULT_PRIVACY_PREFS;
    const parsed = JSON.parse(raw) as Partial<PrivacyPrefs>;
    return {
      discreetMode: Boolean(parsed.discreetMode),
      strictOffline: Boolean(parsed.strictOffline),
      lockOnHide: Boolean(parsed.lockOnHide),
    };
  } catch {
    return DEFAULT_PRIVACY_PREFS;
  }
}

export function updatePrivacyPrefs(patch: Partial<PrivacyPrefs>): PrivacyPrefs {
  const next: PrivacyPrefs = { ...getPrivacyPrefs(), ...patch };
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

export function applyDiscreetModeDom(enabled: boolean): void {
  if (typeof document === 'undefined') return;
  if (enabled) {
    document.documentElement.setAttribute('data-privacy-blur', 'true');
  } else {
    document.documentElement.removeAttribute('data-privacy-blur');
  }
}

export function isStrictOfflineEnabled(): boolean {
  return getPrivacyPrefs().strictOffline;
}

// ---------- Workspace Passcode Lock ----------

export function getStoredLockRecord(): StoredLockRecord | null {
  try {
    const raw = window.localStorage.getItem(PRIVACY_LOCK_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredLockRecord>;
    if (
      parsed.version !== 1 ||
      typeof parsed.saltB64 !== 'string' ||
      typeof parsed.hashB64 !== 'string' ||
      typeof parsed.iterations !== 'number'
    ) {
      return null;
    }
    const auto =
      parsed.autoLockMinutes === 5 ||
      parsed.autoLockMinutes === 15 ||
      parsed.autoLockMinutes === 30
        ? parsed.autoLockMinutes
        : 0;
    return {
      version: 1,
      saltB64: parsed.saltB64,
      hashB64: parsed.hashB64,
      iterations: Math.max(100_000, Math.min(500_000, parsed.iterations)),
      autoLockMinutes: auto,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
    };
  } catch {
    return null;
  }
}

export function hasAppPasscode(): boolean {
  return getStoredLockRecord() !== null;
}

export function getAutoLockMinutes(): AutoLockMinutes {
  return getStoredLockRecord()?.autoLockMinutes ?? 0;
}

function notifyLockChanged() {
  try {
    window.dispatchEvent(new Event('pr-privacy-lock-updated'));
  } catch {
    // Ignore outside browser
  }
}

export async function setAppPasscode(
  passcode: string,
  autoLockMinutes: AutoLockMinutes = 15
): Promise<{ ok: boolean; error?: string }> {
  const clean = passcode.trim();
  if (clean.length < 4) {
    return { ok: false, error: 'Use at least 4 characters for your passcode.' };
  }
  if (!isWebCryptoAvailable()) {
    return { ok: false, error: 'Local security tools are unavailable in this browser context.' };
  }
  try {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const derived = await derivePasscodeBits(clean, salt, PBKDF2_ITERATIONS);
    const record: StoredLockRecord = {
      version: 1,
      saltB64: bytesToBase64(salt),
      hashB64: bytesToBase64(derived),
      iterations: PBKDF2_ITERATIONS,
      autoLockMinutes,
      updatedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(PRIVACY_LOCK_KEY, JSON.stringify(record));
    resetLockAttempts();
    notifyLockChanged();
    return { ok: true };
  } catch {
    return { ok: false, error: 'Could not save passcode locally.' };
  }
}

export async function verifyAppPasscode(passcode: string): Promise<boolean> {
  const record = getStoredLockRecord();
  if (!record) return true;
  if (!isWebCryptoAvailable()) return false;
  try {
    const salt = base64ToBytes(record.saltB64);
    const expected = base64ToBytes(record.hashB64);
    const actual = await derivePasscodeBits(passcode.trim(), salt, record.iterations);
    return timingSafeEqualBytes(actual, expected);
  } catch {
    return false;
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

export function clearAppPasscode(): void {
  try {
    window.localStorage.removeItem(PRIVACY_LOCK_KEY);
    resetLockAttempts();
    notifyLockChanged();
  } catch {
    // Ignore storage error
  }
}

export function getLockCooldownState(): { attempts: number; lockedUntil: number } {
  try {
    const raw = window.sessionStorage.getItem(LOCK_COOLDOWN_KEY);
    if (!raw) return { attempts: 0, lockedUntil: 0 };
    const parsed = JSON.parse(raw) as { attempts?: number; lockedUntil?: number };
    return {
      attempts: Number.isFinite(parsed.attempts) ? Number(parsed.attempts) : 0,
      lockedUntil: Number.isFinite(parsed.lockedUntil) ? Number(parsed.lockedUntil) : 0,
    };
  } catch {
    return { attempts: 0, lockedUntil: 0 };
  }
}

export function recordFailedUnlockAttempt(): { attempts: number; lockedUntil: number } {
  const current = getLockCooldownState();
  const attempts = current.attempts + 1;
  const lockedUntil =
    attempts >= MAX_FAILED_ATTEMPTS ? Date.now() + COOLDOWN_SECONDS * 1000 : 0;
  const next = { attempts: attempts >= MAX_FAILED_ATTEMPTS ? 0 : attempts, lockedUntil };
  try {
    window.sessionStorage.setItem(LOCK_COOLDOWN_KEY, JSON.stringify(next));
  } catch {
    // Ignore restricted sessionStorage
  }
  return next;
}

export function resetLockAttempts(): void {
  try {
    window.sessionStorage.removeItem(LOCK_COOLDOWN_KEY);
  } catch {
    // Ignore restricted sessionStorage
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
  if (clean.length < 6) {
    throw new Error('Use at least 6 characters for a backup passphrase.');
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(clean, salt, PBKDF2_ITERATIONS, ['encrypt']);
  const encoded = new TextEncoder().encode(JSON.stringify(data));
  const cipherBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    encoded
  );
  return {
    format: ENCRYPTED_BACKUP_FORMAT,
    savedAt: new Date().toISOString(),
    iterations: PBKDF2_ITERATIONS,
    saltB64: bytesToBase64(salt),
    ivB64: bytesToBase64(iv),
    ciphertextB64: bytesToBase64(new Uint8Array(cipherBuf)),
  };
}

export async function decryptWorkspaceBackup<T>(
  envelope: EncryptedWorkspaceBackup,
  passphrase: string
): Promise<T> {
  const salt = base64ToBytes(envelope.saltB64);
  const iv = base64ToBytes(envelope.ivB64);
  const ciphertext = base64ToBytes(envelope.ciphertextB64);
  const iterations = Math.max(100_000, Math.min(500_000, envelope.iterations));
  const key = await deriveAesKey(passphrase.trim(), salt, iterations, ['decrypt']);
  const plainBuf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(ciphertext)
  );
  const parsed = JSON.parse(new TextDecoder().decode(plainBuf));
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
  let wsBytes = 0;
  let chatBytes = 0;
  let chatCount = 0;
  let noteBytes = 0;
  let noteCount = 0;
  let modelBytes = 0;
  let modelCount = 0;

  try {
    wsBytes =
      byteLen(window.localStorage.getItem(WORKSPACE_STORAGE_KEY)) +
      byteLen(window.localStorage.getItem(TIMER_STORAGE_KEY));

    const threadsRaw = window.localStorage.getItem(AI_THREADS_KEY);
    chatBytes =
      byteLen(threadsRaw) +
      byteLen(window.localStorage.getItem(AI_CHAT_KEY)) +
      byteLen(window.localStorage.getItem(NB_EXPORT_META_KEY));
    if (threadsRaw) {
      const parsed = JSON.parse(threadsRaw);
      if (Array.isArray(parsed)) chatCount = parsed.length;
    }

    const notesRaw = window.localStorage.getItem(LOCAL_NOTES_KEY);
    noteBytes = byteLen(notesRaw);
    if (notesRaw) {
      const parsed = JSON.parse(notesRaw);
      if (Array.isArray(parsed)) noteCount = parsed.length;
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
      detail: 'Daily schedule, chapters, tests, habits, goals, and settings',
      bytes: wsBytes,
      count: wsBytes > 0 ? 1 : 0,
    },
    {
      id: 'chats',
      label: 'Assistant Conversations',
      detail: `${chatCount} saved thread${chatCount === 1 ? '' : 's'} on this device`,
      bytes: chatBytes,
      count: chatCount,
    },
    {
      id: 'notes',
      label: 'Saved Notebook Notes',
      detail: `${noteCount} local note${noteCount === 1 ? '' : 's'} saved for reference`,
      bytes: noteBytes,
      count: noteCount,
    },
    {
      id: 'months',
      label: 'Monthly Storage Files',
      detail: `${vault.count} saved month file${vault.count === 1 ? '' : 's'} in browser storage`,
      bytes: vault.bytes,
      count: vault.count,
    },
    {
      id: 'models',
      label: 'Cached Local AI Models',
      detail: `${modelCount} downloaded model file${modelCount === 1 ? '' : 's'}`,
      bytes: modelBytes,
      count: modelCount,
    },
  ];
}

export function clearAiChatHistory(): void {
  try {
    window.localStorage.removeItem(AI_THREADS_KEY);
    window.localStorage.removeItem(AI_CHAT_KEY);
    window.localStorage.removeItem(NB_EXPORT_META_KEY);
    window.dispatchEvent(new Event('pr-local-data-cleared'));
  } catch {
    // Ignore
  }
}

export function clearLocalNotesData(): void {
  try {
    window.localStorage.removeItem(LOCAL_NOTES_KEY);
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

export function stripDangerousKeys<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripDangerousKeys(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (DANGEROUS_KEYS.has(key)) continue;
      out[key] = stripDangerousKeys(val);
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

// ---------- Complete Local Data Wipe ----------

export async function wipeAllLocalData(): Promise<void> {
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
    window.dispatchEvent(new Event('pr-privacy-prefs-updated'));
  } catch {
    // Ignore
  }
}
