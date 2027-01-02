import { StudyOSState } from '../types/study';
import { isSecretLikeKey } from './privacy';
import { daysBetweenKeys, isDateKey } from './reviewSchedule';

export interface BackupValidation {
  ok: boolean;
  error?: string;
  warnings: string[];
  summary?: {
    version: number | null;
    chapters: number;
    dailyLogs: number;
    tests: number;
    errorLog: number;
    goals: number;
    scheduledTasks: number;
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function arrayOfRecords(value: unknown): boolean {
  return Array.isArray(value) && value.every((item) => isRecord(item));
}

const MAX_BACKUP_DEPTH = 12;
const MAX_BACKUP_NODES = 200000;
const MAX_BACKUP_STRING = 250000;
const MAX_BACKUP_ARRAY = 20000;
const URL_KEY_PATTERN = /(url|link|href)$/i;

/**
 * Walk the whole candidate once enforcing structural limits, so a
 * malformed or hostile backup cannot exhaust memory/CPU, smuggle
 * credentials, or plant unsafe URLs. Returns an error string or null.
 */
function checkBackupLimits(candidate: unknown): string | null {
  let nodes = 0;
  const stack: Array<{ value: unknown; depth: number; key: string }> = [
    { value: candidate, depth: 0, key: '' },
  ];
  while (stack.length > 0) {
    const { value, depth, key } = stack.pop()!;
    nodes += 1;
    if (nodes > MAX_BACKUP_NODES) return 'Invalid backup: file is too complex.';
    if (depth > MAX_BACKUP_DEPTH) return 'Invalid backup: file is nested too deeply.';
    if (typeof value === 'string') {
      if (value.length > MAX_BACKUP_STRING) return 'Invalid backup: a text field is too large.';
      if (URL_KEY_PATTERN.test(key) && value.trim()) {
        try {
          const parsed = new URL(value);
          if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
            return 'Invalid backup: an unsafe URL was found.';
          }
        } catch {
          return 'Invalid backup: a malformed URL was found.';
        }
      }
      continue;
    }
    if (Array.isArray(value)) {
      if (value.length > MAX_BACKUP_ARRAY) return 'Invalid backup: a list is too large.';
      for (const item of value) stack.push({ value: item, depth: depth + 1, key });
      continue;
    }
    if (isRecord(value)) {
      for (const [childKey, childValue] of Object.entries(value)) {
        if (
          isSecretLikeKey(childKey) &&
          childValue !== null &&
          childValue !== undefined &&
          !(typeof childValue === 'string' && !childValue.trim())
        ) {
          return 'Invalid backup: it contains credential-like fields. Backups must never contain API keys or passwords.';
        }
        stack.push({ value: childValue, depth: depth + 1, key: childKey });
      }
    }
  }
  return null;
}

/**
 * Validate a parsed backup before it replaces local data.
 * Older versions are accepted (normalizeState migrates them); backups from
 * a newer app version are rejected with a clear message instead of being
 * half-applied.
 */
export function validateBackupCandidate(
  candidate: unknown,
  currentStateVersion: number
): BackupValidation {
  const warnings: string[] = [];
  if (!isRecord(candidate)) {
    return { ok: false, error: 'Invalid backup file. Expected a Productive Registry JSON export.', warnings };
  }
  const limitError = checkBackupLimits(candidate);
  if (limitError) {
    return { ok: false, error: limitError, warnings };
  }
  if (!isRecord(candidate.settings)) {
    return { ok: false, error: 'Invalid backup: missing workspace settings.', warnings };
  }
  if (!arrayOfRecords(candidate.chapters)) {
    return { ok: false, error: 'Invalid backup: roadmap items are missing or corrupted.', warnings };
  }
  if (!isRecord(candidate.dailyLogs)) {
    return { ok: false, error: 'Invalid backup: daily logs are missing or corrupted.', warnings };
  }
  if (!arrayOfRecords(candidate.tests) || !arrayOfRecords(candidate.errorLog)) {
    return { ok: false, error: 'Invalid backup: tests or error log are corrupted.', warnings };
  }
  for (const key of ['customGrillCards', 'goals', 'scheduledTasks', 'habits', 'weeklyPlans'] as const) {
    if (candidate[key] !== undefined && !arrayOfRecords(candidate[key])) {
      return { ok: false, error: `Invalid backup: ${key} is corrupted.`, warnings };
    }
  }
  const badLog = Object.entries(candidate.dailyLogs).find(
    ([dateKey, log]) => !isDateKey(dateKey) || !isRecord(log)
  );
  if (badLog) {
    return { ok: false, error: 'Invalid backup: a daily log entry is corrupted.', warnings };
  }

  const version =
    typeof candidate.version === 'number' && Number.isFinite(candidate.version)
      ? candidate.version
      : null;
  if (version !== null && version > currentStateVersion) {
    return {
      ok: false,
      error: `This backup was made by a newer version of the app (format v${version}). Update the app before restoring it.`,
      warnings,
    };
  }
  if (version === null) warnings.push('Backup has no format version; it will be migrated on restore.');
  else if (version < currentStateVersion)
    warnings.push(`Older backup format (v${version}); it will be migrated on restore.`);

  return {
    ok: true,
    warnings,
    summary: {
      version,
      chapters: (candidate.chapters as unknown[]).length,
      dailyLogs: Object.keys(candidate.dailyLogs).length,
      tests: (candidate.tests as unknown[]).length,
      errorLog: (candidate.errorLog as unknown[]).length,
      goals: Array.isArray(candidate.goals) ? candidate.goals.length : 0,
      scheduledTasks: Array.isArray(candidate.scheduledTasks) ? candidate.scheduledTasks.length : 0,
    },
  };
}

export interface BackupStatus {
  /** True when a reminder is worth showing. */
  due: boolean;
  lastBackupAt: string | null;
  daysSinceBackup: number | null;
  message: string;
}

const BACKUP_REMINDER_DAYS = 14;

/**
 * Decide whether to nudge about backups. Only nudges when there is real
 * data worth protecting and the last export is old (or never happened and
 * the workspace itself is more than a week old).
 */
export function getBackupStatus(state: StudyOSState, todayKey: string): BackupStatus {
  const lastBackupAt = state.lastBackupAt ?? null;
  const logDates = Object.keys(state.dailyLogs).filter(isDateKey).sort();
  const hasMeaningfulData =
    state.chapters.length > 0 ||
    state.errorLog.length > 0 ||
    (state.goals?.length ?? 0) > 0 ||
    (state.scheduledTasks?.length ?? 0) > 0 ||
    logDates.length > 1;

  if (!hasMeaningfulData) {
    return { due: false, lastBackupAt, daysSinceBackup: null, message: 'Nothing to back up yet.' };
  }

  if (lastBackupAt && isDateKey(lastBackupAt.slice(0, 10))) {
    const days = daysBetweenKeys(lastBackupAt.slice(0, 10), todayKey);
    if (days !== null && days >= BACKUP_REMINDER_DAYS) {
      return {
        due: true,
        lastBackupAt,
        daysSinceBackup: days,
        message: `Your last backup was ${days} days ago. Export a fresh copy to keep your progress safe.`,
      };
    }
    return {
      due: false,
      lastBackupAt,
      daysSinceBackup: days,
      message: days === 0 ? 'Backed up today.' : `Last backup ${days} day${days === 1 ? '' : 's'} ago.`,
    };
  }

  const oldest = logDates[0];
  const workspaceAge = oldest ? daysBetweenKeys(oldest, todayKey) : null;
  if (workspaceAge !== null && workspaceAge >= 7) {
    return {
      due: true,
      lastBackupAt: null,
      daysSinceBackup: null,
      message:
        'You have not exported a backup yet. Your data lives only in this browser — save a copy somewhere safe.',
    };
  }
  return { due: false, lastBackupAt: null, daysSinceBackup: null, message: 'No backup exported yet.' };
}
