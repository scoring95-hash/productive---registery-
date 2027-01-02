/**
 * Guardrails for AI-proposed actions. Model output is untrusted input:
 * only allowlisted action names run, arguments are sanitized and capped,
 * and auto-apply (off by default) may only execute low-impact additive
 * actions. Anything that moves, completes, removes, or reconfigures
 * existing work always waits for explicit user confirmation.
 */

import { isSecretLikeKey, pruneByRetention, redactSensitiveText } from './privacy';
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

/**
 * Additive, easily reversible actions eligible for opt-in auto-apply.
 * Accountability metrics (logStudySession, logTechMinutes) are deliberately
 * excluded: recording completed work or leisure time always needs explicit
 * confirmation, even when auto-apply is on.
 */
export const AUTO_APPLY_SAFE_ACTIONS = new Set([
  'addScheduledTask',
  'addChapterItem',
  'addGoalItem',
  'addErrorLogEntry',
  'addGrillCard',
  'addScheduledTest',
  'addRechargeDate',
]);

export function isAutoApplySafe(actionName: string): boolean {
  return AUTO_APPLY_SAFE_ACTIONS.has(actionName);
}

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_STRING = 2000;
const MAX_ARRAY = 50;
const MAX_KEYS = 64;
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
    let kept = 0;
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (kept >= MAX_KEYS) break;
      // Model output must never smuggle credentials into an action, its
      // confirmation detail, or the audit trail via an extra arg field.
      if (DANGEROUS_KEYS.has(key) || isSecretLikeKey(key)) continue;
      out[key.slice(0, 100)] = sanitizeValue(val, depth + 1);
      kept += 1;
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

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Canonical, client-generated detail line for a confirmation card.
 *
 * The card summary is model/local-coach prose and can misdescribe the
 * action, so this line is derived only from the guarded (allowlisted +
 * sanitized) name and args, mirroring the executor's defaults and clamps
 * where they change the effect. Returns null for a disallowed action so
 * callers render no detail rather than echoing untrusted input.
 * `selectedDate` is the executor's fallback date for dateless actions;
 * pass the live value so the preview stays truthful if it changes.
 */
export function describeAiActionDetail(
  name: unknown,
  args: unknown,
  selectedDate?: string
): string | null {
  const guarded = guardAiAction(name, args);
  if (!guarded.ok || typeof name !== 'string') return null;
  const a = guarded.args;

  const text = (value: unknown, fallback: string): string => {
    const raw = typeof value === 'string' && value.trim() ? value.trim() : fallback;
    const clean = redactSensitiveText(raw);
    return clean.length > 140 ? `${clean.slice(0, 139)}…` : clean;
  };
  const quoted = (value: unknown, fallback: string): string => `"${text(value, fallback)}"`;
  const dateKey = (value: unknown, fallback: string): string =>
    typeof value === 'string' && DATE_KEY_RE.test(value) ? value : fallback;
  const fallbackDate =
    selectedDate && DATE_KEY_RE.test(selectedDate) ? selectedDate : 'selected date';
  const actionDate = dateKey(a.date, fallbackDate);
  const yesNo = (value: unknown): string => (value ? 'yes' : 'no');
  // Executor resolves an ID first; titleMatch is exact-title only.
  const target = (idKey: string): string => {
    const id = typeof a[idKey] === 'string' && a[idKey].trim() ? a[idKey].trim() : '';
    if (id) return `id ${text(id, id)}`;
    return `exact title ${quoted(a.titleMatch, '(missing titleMatch)')}`;
  };
  const parts = (...items: Array<string | null | undefined>): string =>
    [name, ...items.filter((item): item is string => Boolean(item))].join(' · ');

  switch (name) {
    case 'logStudySession': {
      const durationMin = Math.max(5, Math.min(600, Number(a.durationMin) || 60));
      const chapter = text(a.chapter, 'General');
      const track =
        a.track === 'bridgeOrBacklog' || a.track === 'langPe' ? a.track : 'main12';
      return parts(
        actionDate,
        `${durationMin}m`,
        text(a.subject, '(default subject)'),
        chapter,
        text(a.topic, chapter),
        `track ${track}`,
        `notes revised ${yesNo(a.notesRevised)}`,
        `practice solved ${yesNo(a.dppSolved)}`
      );
    }
    case 'addScheduledTask': {
      const hoursRaw = Number(a.hours);
      const hours =
        Number.isFinite(hoursRaw) && hoursRaw > 0 ? `${Math.min(12, hoursRaw)}h` : null;
      return parts(
        quoted(a.title, 'New Task'),
        dateKey(a.date, fallbackDate),
        text(a.slot, 'Anytime'),
        hours,
        a.isRest ? 'rest' : null
      );
    }
    case 'rescheduleTask':
      return parts(
        target('taskId'),
        `→ ${dateKey(a.toDate, fallbackDate)}`,
        text(a.toSlot, 'Off-Day')
      );
    case 'rebalanceMissedTasks': {
      const moves = Array.isArray(a.moves) ? a.moves : [];
      const described = moves.map((move) => {
        const m =
          move && typeof move === 'object' && !Array.isArray(move)
            ? (move as Record<string, unknown>)
            : {};
        const taskId =
          typeof m.taskId === 'string' && m.taskId.trim()
            ? `id ${text(m.taskId, m.taskId)}`
            : '(missing taskId)';
        const dest = `→ ${dateKey(m.toDate, fallbackDate)} ${text(m.toSlot, 'Off-Day')}`;
        // Only split parts use title/hours; a plain move ignores them.
        return m.isSplitPart
          ? `${taskId} split part ${quoted(m.title, 'Recovered task')} ${Number(m.hours) || 1}h ${dest}`
          : `${taskId} ${dest}`;
      });
      return parts(
        `${moves.length} move${moves.length === 1 ? '' : 's'}`,
        described.length > 0 ? described.join('; ') : '(no moves)'
      );
    }
    case 'completeTask':
      return parts(target('taskId'));
    case 'addChapterItem': {
      const classLevel = Number(a.classLevel) === 11 ? 11 : 12;
      const status =
        a.status === 'Done' ||
        a.status === 'Needs Practice' ||
        a.status === 'Priority Pending' ||
        a.status === 'Backlog'
          ? a.status
          : 'Priority Pending';
      const isBridge = classLevel === 11 ? Boolean(a.isBridge ?? true) : false;
      return parts(
        quoted(a.title, 'New Topic'),
        text(a.subject, '(default subject)'),
        `class ${classLevel}`,
        status,
        isBridge ? 'bridge' : null,
        a.highRoi ? 'high ROI' : null
      );
    }
    case 'updateChapterStatus': {
      const status =
        a.status === 'Done' ||
        a.status === 'Needs Practice' ||
        a.status === 'Priority Pending' ||
        a.status === 'Backlog'
          ? a.status
          : 'Done';
      return parts(target('chapterId'), `→ ${status}`);
    }
    case 'addGoalItem': {
      const horizon = a.horizon === 'weekly' || a.horizon === 'monthly' ? a.horizon : 'daily';
      const targetValue =
        typeof a.targetValue === 'number' && Number.isFinite(a.targetValue) && a.targetValue > 0
          ? `target ${a.targetValue}${typeof a.unit === 'string' && a.unit.trim() ? ` ${text(a.unit, '')}` : ''}`
          : null;
      return parts(
        horizon,
        quoted(a.title, 'New Goal'),
        typeof a.subject === 'string' && a.subject.trim() ? text(a.subject, '') : null,
        typeof a.dueDate === 'string' && DATE_KEY_RE.test(a.dueDate)
          ? `due ${a.dueDate}`
          : null,
        targetValue
      );
    }
    case 'completeGoal':
      return parts(target('goalId'));
    case 'addErrorLogEntry':
      return parts(
        actionDate,
        text(a.subject, '(default subject)'),
        text(a.chapter, 'General'),
        text(a.mistakeType, '(default mistake type)'),
        quoted(a.summary, 'Logged mistake'),
        `takeaway ${quoted(a.takeaway, 'Review before next test.')}`
      );
    case 'addGrillCard':
      return parts(
        text(a.subject, '(default subject)'),
        text(a.chapter, 'General'),
        text(a.level, '(default level)'),
        `Q ${quoted(a.question, 'Recall question')}`,
        `A ${quoted(a.answer, 'Answer')}`,
        typeof a.formulaCue === 'string' && a.formulaCue.trim()
          ? `cue ${quoted(a.formulaCue, '')}`
          : null
      );
    case 'generateErrorFlashcards':
      return parts(`up to ${Math.max(1, Math.min(10, Number(a.limit) || 5))} open mistakes`);
    case 'addScheduledTest':
      return parts(
        quoted(a.title, 'Checkpoint Test'),
        text(a.type, '(default test type)'),
        text(a.scope, 'Selected topics'),
        dateKey(a.scheduledDate, 'today')
      );
    case 'markHabitDone':
      return parts(target('habitId'), actionDate);
    case 'addRechargeDate':
      return parts(dateKey(a.date, 'today'));
    case 'removeRechargeDate':
      // Executor removes the exact string given, valid date or not.
      return parts(text(a.date, '(missing date)'));
    case 'setMvdMode':
      return parts(actionDate, a.enabled ? 'on' : 'off');
    case 'logTechMinutes': {
      const minutes = Math.max(0, Math.round(Number(a.minutes) || 0));
      return parts(actionDate, a.mode === 'set' ? `set ${minutes}m` : `add ${minutes}m`);
    }
    case 'startFocusTimer':
      return parts(text(a.slot, '(first focus block)'));
    case 'pauseFocusTimer':
      return parts('pause active timer');
    case 'navigateToTab': {
      const valid = ['overview', 'today', 'syllabus', 'tests', 'grill', 'ai', 'customize'];
      return parts(typeof a.tab === 'string' && valid.includes(a.tab) ? a.tab : 'overview');
    }
    case 'setAppTheme': {
      const aliases: Record<string, string> = {
        dark: 'night',
        light: 'paper',
        harbor: 'cyan',
        parchment: 'magenta',
        sage: 'lime',
      };
      const valid = ['calm', 'paper', 'night', 'cyan', 'magenta', 'lime'];
      const theme =
        typeof a.theme === 'string' && valid.includes(a.theme)
          ? a.theme
          : typeof a.theme === 'string' && aliases[a.theme]
            ? aliases[a.theme]
            : 'calm';
      return parts(theme);
    }
    case 'setDepthMode':
      return parts(a.depth === 'immersive' || a.depth === 'flat' ? a.depth : 'sculpted');
    default:
      return null;
  }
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
