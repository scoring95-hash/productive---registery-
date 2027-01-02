/**
 * Guardrails for AI-proposed actions. Model output is untrusted input:
 * only allowlisted action names run, arguments are sanitized and capped,
 * and auto-apply (off by default) may only execute low-impact additive
 * actions. Anything that moves, completes, removes, or reconfigures
 * existing work always waits for explicit user confirmation.
 */

import { pruneByRetention, redactSensitiveText } from './privacy';
import { vaultGetItem, vaultRemoveItem, vaultSetItem } from './privacyCrypto';

export const AI_ACTION_ALLOWLIST = new Set([
  'logStudySession',
  'addScheduledTask',
  'rescheduleTask',
  'rebalanceMissedTasks',
  'completeTask',
  'addChapterItem',
  'updateChapterStatus',
  'addGoalItem',
  'completeGoal',
  'addErrorLogEntry',
  'addGrillCard',
  'generateErrorFlashcards',
  'addScheduledTest',
  'markHabitDone',
  'addRechargeDate',
  'removeRechargeDate',
  'setMvdMode',
  'logTechMinutes',
  'startFocusTimer',
  'pauseFocusTimer',
  'navigateToTab',
  'setAppTheme',
  'setDepthMode',
]);

/** Additive, easily reversible actions eligible for opt-in auto-apply. */
export const AUTO_APPLY_SAFE_ACTIONS = new Set([
  'logStudySession',
  'addScheduledTask',
  'addChapterItem',
  'addGoalItem',
  'addErrorLogEntry',
  'addGrillCard',
  'addScheduledTest',
  'addRechargeDate',
  'logTechMinutes',
]);

export function isAutoApplySafe(actionName: string): boolean {
  return AUTO_APPLY_SAFE_ACTIONS.has(actionName);
}

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_STRING = 2000;
const MAX_ARRAY = 50;
const MAX_DEPTH = 6;

function sanitizeValue(value: unknown, depth: number): unknown {
  if (depth > MAX_DEPTH) return null;
  if (typeof value === 'string') return value.slice(0, MAX_STRING);
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'boolean' || value === null) return value;
  if (Array.isArray(value)) {
    return value.slice(0, MAX_ARRAY).map((item) => sanitizeValue(item, depth + 1));
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (DANGEROUS_KEYS.has(key)) continue;
      out[key.slice(0, 100)] = sanitizeValue(val, depth + 1);
    }
    return out;
  }
  return null;
}

/**
 * Shared exact-title resolver for AI actions. Validation (Linked AI packet
 * import/approval) and execution (StudyContext) must resolve a titleMatch
 * to the same record, so both use this: trimmed, case-insensitive, exact
 * title/label equality only — never substring/first-match guessing.
 */
export function resolveExactTitleMatch<T extends { title?: string; label?: string }>(
  items: T[],
  titleMatch: unknown
): { match: T | null; matchCount: number } {
  if (typeof titleMatch !== 'string' || !titleMatch.trim()) {
    return { match: null, matchCount: 0 };
  }
  const needle = titleMatch.trim().toLowerCase();
  const matches = items.filter(
    (item) => (item.title || item.label || '').trim().toLowerCase() === needle
  );
  return { match: matches.length === 1 ? matches[0] : null, matchCount: matches.length };
}

export interface GuardedAction {
  ok: boolean;
  error?: string;
  args: Record<string, unknown>;
}

export function guardAiAction(name: unknown, args: unknown): GuardedAction {
  if (typeof name !== 'string' || !AI_ACTION_ALLOWLIST.has(name)) {
    return { ok: false, error: 'Unknown or disallowed AI action.', args: {} };
  }
  const clean =
    args && typeof args === 'object' && !Array.isArray(args)
      ? (sanitizeValue(args, 0) as Record<string, unknown>)
      : {};
  return { ok: true, args: clean };
}

export interface AiActionAuditEntry {
  at: string;
  name: string;
  summary: string;
  ok: boolean;
  auto: boolean;
  source?: 'built-in-assistant' | 'linked-ai-mcp';
}

const AUDIT_KEY = 'pr_ai_action_audit_v1';
const MAX_AUDIT_ENTRIES = 50;
const AUDIT_RETENTION_DAYS = 90;

export function loadAiActionAudit(): AiActionAuditEntry[] {
  try {
    const raw = vaultGetItem(AUDIT_KEY) ?? window.localStorage.getItem(AUDIT_KEY);
    const list = raw ? (JSON.parse(raw) as AiActionAuditEntry[]) : [];
    return pruneByRetention(Array.isArray(list) ? list : [], AUDIT_RETENTION_DAYS).slice(
      -MAX_AUDIT_ENTRIES
    );
  } catch {
    return [];
  }
}

export function clearAiActionAudit(): void {
  try {
    vaultRemoveItem(AUDIT_KEY);
    window.localStorage.removeItem(AUDIT_KEY);
  } catch {
    // Ignore restricted storage
  }
}

/** Append to a small vault-backed audit trail (redacted summaries only). */
export function recordAiActionAudit(entry: AiActionAuditEntry): void {
  try {
    const safeEntry = { ...entry, summary: redactSensitiveText(entry.summary).slice(0, 240) };
    const next = pruneByRetention(
      [...loadAiActionAudit(), safeEntry],
      AUDIT_RETENTION_DAYS
    ).slice(-MAX_AUDIT_ENTRIES);
    vaultSetItem(AUDIT_KEY, JSON.stringify(next));
    window.localStorage.removeItem(AUDIT_KEY);
  } catch {
    // Audit is best-effort; never block the action on storage errors.
  }
}
