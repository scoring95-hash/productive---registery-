/**
 * Privacy helpers for built-in AI context and the Privacy dashboard.
 *
 * Productive Registry is local-first. These helpers make the small amount
 * of context that may be sent to a cloud/local AI engine summary-first,
 * category-scoped, capped, and redacted. They are pure functions so the
 * defaults can be unit-tested without a browser.
 */

export interface AiContextFlags {
  roadmap: boolean;
  errors: boolean;
  youtube: boolean;
  notes: boolean;
}

/**
 * Safest useful defaults: today's core summary plus roadmap titles.
 * Mistake summaries, saved-video titles, and especially raw notes stay
 * out until the user explicitly enables them in Assistant → Advanced.
 */
export const DEFAULT_AI_CONTEXT_FLAGS: AiContextFlags = {
  roadmap: true,
  errors: false,
  youtube: false,
  notes: false,
};

export type PrivacyMode = 'private' | 'balanced' | 'connected';
export type ChatRetentionDays = 0 | 7 | 30 | 90;

export interface PrivacyModeConfig {
  mode: PrivacyMode;
  label: string;
  detail: string;
  strictOffline: boolean;
  aiContextFlags: AiContextFlags;
  chatRetentionDays: ChatRetentionDays;
  /** Provider to select when the user explicitly chooses this mode. */
  provider: 'local-coach' | 'gemini' | null;
}

export const PRIVACY_MODE_CONFIGS: Record<PrivacyMode, PrivacyModeConfig> = {
  private: {
    mode: 'private',
    label: 'Private',
    detail:
      'Local Coach only. Cloud AI, external embeds/downloads, and LAN AI are blocked. Linked AI gets nothing.',
    strictOffline: true,
    aiContextFlags: { ...DEFAULT_AI_CONTEXT_FLAGS },
    chatRetentionDays: 7,
    provider: 'local-coach',
  },
  balanced: {
    mode: 'balanced',
    label: 'Balanced',
    detail:
      'Cloud Assistant may receive your message, recent chat, today’s core summary, and roadmap titles. Notes, mistakes, and videos stay off unless you enable them.',
    strictOffline: false,
    aiContextFlags: { ...DEFAULT_AI_CONTEXT_FLAGS },
    chatRetentionDays: 30,
    provider: null,
  },
  connected: {
    mode: 'connected',
    label: 'Connected',
    detail:
      'Cloud Assistant may also receive mistake summaries and saved-video titles. Raw notes still stay off unless you explicitly enable them. Linked AI remains separate through MCP.',
    strictOffline: false,
    aiContextFlags: { roadmap: true, errors: true, youtube: true, notes: false },
    chatRetentionDays: 30,
    provider: 'gemini',
  },
};

/** Remove records outside the retention window. 0 = keep until deleted.
 * Undated/invalid stamps fail closed under a finite window: their age
 * cannot be proven to be inside the user's chosen retention period. */
export function pruneByRetention<T extends { updatedAt?: string; createdAt?: string; at?: string }>(
  items: T[],
  retentionDays: number,
  now = Date.now()
): T[] {
  if (!retentionDays || retentionDays <= 0) return items;
  const cutoff = now - retentionDays * 24 * 60 * 60 * 1000;
  return items.filter((item) => {
    const stamp = item.updatedAt || item.createdAt || item.at;
    if (!stamp) return false;
    const time = Date.parse(stamp);
    return Number.isFinite(time) && time >= cutoff;
  });
}

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const AGENT_STORE_KEYS = new Set(['pr_agent_access_v1', 'agentAccess', 'agent_access']);

/**
 * Recognise credential-bearing field names across camelCase, snake_case,
 * and suffixed variants (apiKeyValue, user_token, clientSecret, ...).
 * Benign counters/labels such as tokenCount or author are not matched.
 */
export function isSecretLikeKey(key: string): boolean {
  const normalized = key.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!normalized) return false;
  if (
    [
      'token',
      'secret',
      'password',
      'passphrase',
      'passcode',
      'credential',
      'credentials',
      'bearer',
      'authorization',
    ].includes(normalized)
  ) {
    return true;
  }
  return /(apikey|accesstoken|refreshtoken|authtoken|sessiontoken|sessionkey|privatekey|clientsecret|geminikey|password|passphrase|passcode|credential|token$|secret$)/.test(
    normalized
  );
}

// Linear-time private-key block redaction (indexOf scan, no backtracking
// regex on uncontrolled text — CodeQL polynomial-regex safe).
function redactPrivateKeyBlocks(text: string): string {
  let out = '';
  let rest = text;
  for (;;) {
    const begin = rest.indexOf('-----BEGIN ');
    if (begin === -1) return out + rest;
    const beginEnd = rest.indexOf('PRIVATE KEY-----', begin);
    if (beginEnd === -1) return out + rest;
    const endMarker = rest.indexOf('-----END ', beginEnd);
    if (endMarker === -1) return out + rest.slice(0, begin) + '[redacted private key]';
    const endEnd = rest.indexOf('PRIVATE KEY-----', endMarker);
    if (endEnd === -1) return out + rest.slice(0, begin) + '[redacted private key]';
    out += rest.slice(0, begin) + '[redacted private key]';
    rest = rest.slice(endEnd + 'PRIVATE KEY-----'.length);
  }
}

/** Redact credential-shaped text without touching ordinary contact details. */
export function redactCredentialText(input: string): string {
  return redactPrivateKeyBlocks(String(input ?? ''))
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, '[redacted API key]')
    .replace(/\b(?:sk|rk|pk)-[A-Za-z0-9_-]{12,}\b/g, '[redacted API key]')
    .replace(/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{12,}\b/g, '[redacted token]')
    .replace(/\bgithub_pat_[A-Za-z0-9_]{12,}\b/g, '[redacted token]')
    .replace(/\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g, '[redacted token]')
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, '[redacted token]')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, 'Bearer [redacted]')
    .replace(
      /\b(api[_-]?key|access[_-]?token|password|passphrase|secret)\s*[:=]\s*(?:\[[^\]]+\]|[^\s,;]+)/gi,
      '$1=[redacted]'
    )
    .replace(
      /([?&](?:api[_-]?key|access[_-]?token|token|key|password|secret)=)[^&#\s]+/gi,
      '$1[redacted]'
    )
    .replace(/(https?:\/\/)[^/\s:@]+:[^/\s@]+@/gi, '$1[redacted]@');
}

/** Redact credential/contact-shaped text before it leaves the device. */
export function redactSensitiveText(input: string): string {
  return redactCredentialText(input).replace(
    /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,
    '[redacted email]'
  );
}

interface SanitizeOptions {
  maxDepth?: number;
  maxArrayItems?: number;
  maxStringLength?: number;
}

/**
 * Deep-copy a value for AI/provider use: drop secret-like and dangerous
 * fields, redact credential-shaped strings, and cap depth/size.
 */
export function sanitizeForAi<T>(value: T, options: SanitizeOptions = {}): T {
  const maxDepth = options.maxDepth ?? 6;
  const maxArrayItems = options.maxArrayItems ?? 24;
  const maxStringLength = options.maxStringLength ?? 1000;

  const walk = (current: unknown, depth: number): unknown => {
    if (typeof current === 'string') {
      return redactSensitiveText(current).slice(0, maxStringLength);
    }
    if (typeof current === 'number') return Number.isFinite(current) ? current : 0;
    if (typeof current === 'boolean' || current === null) return current;
    if (depth >= maxDepth) return undefined;
    if (Array.isArray(current)) {
      return current
        .slice(0, maxArrayItems)
        .map((item) => walk(item, depth + 1))
        .filter((item) => item !== undefined);
    }
    if (current && typeof current === 'object') {
      const out: Record<string, unknown> = {};
      for (const [key, child] of Object.entries(current as Record<string, unknown>)) {
        if (DANGEROUS_KEYS.has(key) || AGENT_STORE_KEYS.has(key) || isSecretLikeKey(key)) continue;
        const clean = walk(child, depth + 1);
        if (clean !== undefined) out[key] = clean;
      }
      return out;
    }
    return undefined;
  };

  return walk(value, 0) as T;
}

/**
 * Apply the user's category choices to the compact Assistant context.
 * Core today/session/goal/test summaries remain because they are the
 * minimum needed for planning; optional categories are removed entirely
 * when off. Raw notes are only present when explicitly enabled, and are
 * shortened/redacted even then.
 */
export function scopeAiContext(
  context: Record<string, unknown>,
  flags: AiContextFlags = DEFAULT_AI_CONTEXT_FLAGS,
  localNotes: Array<{ t: string; s: string; c: string }> = []
): Record<string, unknown> {
  const scoped: Record<string, unknown> = {
    ...context,
    pendingChapters: flags.roadmap ? context.pendingChapters : [],
    openErrors: flags.errors ? context.openErrors : [],
    videos: flags.youtube ? context.videos : [],
    localNotes: flags.notes
      ? localNotes.slice(0, 3).map((note) => ({
          t: note.t,
          s: note.s,
          c: redactSensitiveText(note.c).slice(0, 240),
        }))
      : [],
  };
  return sanitizeForAi(scoped);
}

/**
 * Remove credential-like fields before a backup/export is written.
 * Ordinary workspace text is preserved, except credential-shaped strings
 * (for example a key pasted into a note) are redacted so the backup claim
 * "never contains API keys" also holds for free text. Nesting beyond the
 * backup depth limit fails closed instead of returning the raw subtree.
 */
export function stripSecretFields<T>(value: T, depth = 0): T {
  if (typeof value === 'string') return redactCredentialText(value) as T;
  if (!value || typeof value !== 'object') return value;
  if (depth > 12) return undefined as T;
  if (Array.isArray(value)) {
    return value.map((item) => stripSecretFields(item, depth + 1)) as T;
  }
  const out: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (DANGEROUS_KEYS.has(key) || AGENT_STORE_KEYS.has(key) || isSecretLikeKey(key)) continue;
    const clean = stripSecretFields(child, depth + 1);
    if (clean !== undefined) out[key] = clean;
  }
  return out as T;
}

function redactStoredStrings(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return redactSensitiveText(value);
  if (!value || typeof value !== 'object') return value;
  if (depth > 32) return '[redacted]';
  if (Array.isArray(value)) return value.map((item) => redactStoredStrings(item, depth + 1));
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([key, child]) => [
      key,
      redactStoredStrings(child, depth + 1),
    ])
  );
}

/**
 * Prepare a generic local-first value for plaintext browser storage.
 * JSON objects/arrays lose secret-like fields and credential-shaped text;
 * ordinary workspace/chat/note content and non-JSON values are preserved
 * apart from credential redaction. Dedicated API-key storage bypasses the
 * generic path entirely and is rejected there.
 */
export function sanitizePlaintextStorageValue(value: string): string {
  const trimmed = value.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[') || trimmed.startsWith('"')) {
    try {
      const parsed: unknown = JSON.parse(value);
      return JSON.stringify(redactStoredStrings(stripSecretFields(parsed)));
    } catch {
      // Fall through to text redaction for malformed JSON-like content.
    }
  }
  return redactSensitiveText(value);
}

export interface PrivacyChecklistItem {
  id: 'local-data' | 'ai-sharing' | 'api-key' | 'backup' | 'linked-ai';
  label: string;
  status: 'good' | 'attention' | 'info';
  detail: string;
}

export function buildPrivacyChecklist(input: {
  vaultEncrypted: boolean;
  strictOffline: boolean;
  keyMode: 'session' | 'persistent' | null;
  backupDue: boolean;
  lastBackupAt: string | null;
  linkedAi?: { mode: string; paused: boolean; readScopes: number; proposalScopes: number; pending: number };
  aiContextFlags?: AiContextFlags;
}): PrivacyChecklistItem[] {
  const enabledContext = input.aiContextFlags
    ? [
        input.aiContextFlags.roadmap ? 'roadmap titles' : null,
        input.aiContextFlags.errors ? 'mistake summaries' : null,
        input.aiContextFlags.youtube ? 'saved-video titles' : null,
        input.aiContextFlags.notes ? 'shortened notes' : null,
      ].filter(Boolean)
    : null;
  return [
    {
      id: 'local-data',
      label: 'Your workspace',
      status: input.vaultEncrypted ? 'good' : 'info',
      detail: input.vaultEncrypted
        ? 'Stored on this device in the encrypted vault.'
        : 'Stored on this device. Add a passcode to encrypt it at rest.',
    },
    {
      id: 'ai-sharing',
      label: 'Built-in Assistant sharing',
      status: input.strictOffline ? 'good' : 'info',
      detail: input.strictOffline
        ? 'Strict Offline Shield is on — cloud AI and external requests are blocked, so any checked context categories stay inactive and nothing is sent.'
        : enabledContext
          ? `Cloud AI receives your message, recent chat, today’s core summary${
              enabledContext.length ? `, and enabled categories: ${enabledContext.join(', ')}` : ' only — no optional context categories are enabled'
            }.`
          : 'Cloud AI receives only your message, recent chat, and enabled context categories. Notes, mistakes, and videos are off by default.',
    },
    {
      id: 'api-key',
      label: 'Browser API key',
      status:
        input.keyMode === 'persistent' && !input.vaultEncrypted ? 'attention' : 'good',
      detail:
        input.keyMode === null
          ? 'No browser API key is saved. Backups never include API keys.'
          : input.keyMode === 'session'
            ? 'Kept in current page memory only (lost on reload) and never included in backups.'
            : input.vaultEncrypted
              ? 'Saved in the encrypted browser vault and never included in backups.'
              : 'Persistent saving requires the encrypted vault; without the passcode lock the key stays in page memory only.',
    },
    {
      id: 'backup',
      label: 'Backup',
      status: input.backupDue ? 'attention' : 'good',
      detail: input.lastBackupAt
        ? `Last export recorded ${new Date(input.lastBackupAt).toLocaleString()}. Protected backups are password-encrypted and contain the workspace plan/logs only — not chats, notes, monthly files, Linked AI data, passcodes, or API keys.`
        : 'No backup export recorded yet. Use a protected backup before moving devices; it contains the workspace plan/logs only, not chats, notes, monthly files, Linked AI data, passcodes, or API keys.',
    },
    {
      id: 'linked-ai',
      label: 'Linked AI (MCP)',
      status: input.linkedAi && input.linkedAi.pending > 0 ? 'attention' : 'good',
      detail: input.linkedAi
        ? input.strictOffline || input.linkedAi.mode === 'private'
          ? 'Private — linked AI gets nothing. Separate from the built-in Assistant; pending proposals are cancelled in Private Mode, and checked scopes stay inactive.'
          : input.linkedAi.paused
            ? 'Paused — linked AI gets nothing until you resume. Separate from the built-in Assistant; pending proposals stay queued but cannot be approved while paused, and checked scopes stay inactive.'
            : `Separate from the built-in Assistant. Mode: ${input.linkedAi.mode}; ${input.linkedAi.readScopes} read scope(s), ${input.linkedAi.proposalScopes} proposal scope(s), ${input.linkedAi.pending} pending approval(s). It only sees summaries you copy; packets never auto-apply.`
        : 'Separate from the built-in Assistant. Private by default; it only sees scoped summaries you explicitly copy, and packets require approval.',
    },
  ];
}
