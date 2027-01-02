import {
  BudgetPlan,
  DailyLog,
  ErrorLogEntry,
  GoalItem,
  HabitDef,
  HabitMark,
  MonthNote,
  PlanMeta,
  ScheduledDayTask,
  ScheduledTest,
  StudyOSState,
  WeeklyPlanItem,
} from '../types/study';
import {
  computeDayTotals,
  getExecutionBlocks,
  isValidDateKey,
} from './storage';
import {
  decryptMonthTextIfNeeded,
  MAX_IMPORT_BYTES,
  maybeEncryptMonthText,
  registerMonthlyVaultReencryptor,
  sanitizeCsvCell,
  stripDangerousKeys,
} from './privacyCrypto';
import { stripSecretFields } from './privacy';

export const MONTHLY_ARCHIVE_FORMAT = 'productive-registry-month-v1' as const;
const OPFS_DIR_NAME = 'monthly-archives';
const IDB_NAME = 'pr_monthly_vault_v1';
const IDB_STORE = 'files';

export interface MonthlyArchiveSummary {
  activeDays: number;
  totalMinutes: number;
  totalHours: number;
  sessionsCount: number;
  completedBlocks: number;
  tasksDone: number;
  tasksTotal: number;
  testsCount: number;
  errorsLogged: number;
  errorsResolved: number;
  habitsLogged: number;
  habitScorePct?: number;
  goalsDue: number;
}

export interface MonthlyArchiveFile {
  format: typeof MONTHLY_ARCHIVE_FORMAT;
  monthKey: string; // YYYY-MM
  label: string;
  savedAt: string; // ISO
  appName: string;
  profileTag?: string;
  summary: MonthlyArchiveSummary;
  planMeta?: PlanMeta;
  budgetPlan?: BudgetPlan;
  rechargeDates: string[];
  dailyLogs: Record<string, DailyLog>;
  scheduledTasks: ScheduledDayTask[];
  tests: ScheduledTest[];
  errorLog: ErrorLogEntry[];
  habits: HabitDef[];
  habitLogs: Record<string, Record<string, HabitMark>>;
  monthNote?: MonthNote;
  weeklyPlans: WeeklyPlanItem[];
  goals: GoalItem[];
}

export type VaultBackend = 'opfs' | 'indexeddb';

export interface VaultEntryMeta {
  fileName: string;
  monthKey: string;
  label: string;
  savedAt: string;
  sizeBytes: number;
  backend: VaultBackend;
  summary: MonthlyArchiveSummary;
}

export interface VaultStorageInfo {
  backend: VaultBackend;
  backendLabel: string;
  usedBytes?: number;
  quotaBytes?: number;
}

export interface DailyArchiveDigest {
  date: string;
  minutes: number;
  sessions: number;
  completedBlocks: number;
  tasksDone: number;
  tasksTotal: number;
  tests: number;
  errors: number;
  highlights: string[];
}

interface FilePickerSaveWindow extends Window {
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    types?: Array<{ description: string; accept: Record<string, string[]> }>;
  }) => Promise<{
    createWritable: () => Promise<{
      write: (data: Blob | string) => Promise<void>;
      close: () => Promise<void>;
    }>;
  }>;
  showOpenFilePicker?: (options?: {
    multiple?: boolean;
    types?: Array<{ description: string; accept: Record<string, string[]> }>;
  }) => Promise<Array<{ getFile: () => Promise<File> }>>;
}

export function isValidMonthKey(value: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

export function toMonthKey(dateKey: string): string {
  if (isValidDateKey(dateKey)) return dateKey.slice(0, 7);
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export function shiftMonthKey(monthKey: string, deltaMonths: number): string {
  const safe = isValidMonthKey(monthKey) ? monthKey : toMonthKey('');
  const [yStr, mStr] = safe.split('-');
  const d = new Date(Number(yStr), Number(mStr) - 1 + deltaMonths, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function formatMonthLabel(monthKey: string): string {
  if (!isValidMonthKey(monthKey)) return monthKey;
  const [yStr, mStr] = monthKey.split('-');
  const d = new Date(Number(yStr), Number(mStr) - 1, 1);
  return d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}

export function archiveFileNameForMonth(monthKey: string): string {
  const safe = isValidMonthKey(monthKey) ? monthKey : toMonthKey('');
  return `month-vault-${safe}.json`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function logHasActivity(log: DailyLog, state: StudyOSState): boolean {
  const blocks = getExecutionBlocks(state.settings);
  const totals = computeDayTotals(log, state.settings.workspace.blockTracks, blocks);
  if (totals.totalStudyMin > 0 || totals.gymMin > 0) return true;
  if ((log.pwLectures?.length || 0) > 0) return true;
  if (Object.values(log.blocks || {}).some((b) => b?.completed || (b?.minutesLogged || 0) > 0 || b?.note?.trim())) {
    return true;
  }
  if (Object.values(log.mvdChecks || {}).some(Boolean)) return true;
  if (Object.values(log.sundayChecks || {}).some(Boolean)) return true;
  if ((log.techMinutesUsed || 0) > 0) return true;
  if (Object.values(log.trackerMinutes || {}).some((v) => v > 0)) return true;
  return false;
}

export function listAvailableMonths(state: StudyOSState, anchorDate?: string): string[] {
  const months = new Set<string>();
  months.add(toMonthKey(anchorDate || ''));

  for (const [dateKey, log] of Object.entries(state.dailyLogs || {})) {
    if (isValidDateKey(dateKey) && log && logHasActivity(log, state)) {
      months.add(dateKey.slice(0, 7));
    }
  }
  for (const task of state.scheduledTasks || []) {
    if (isValidDateKey(task.date)) months.add(task.date.slice(0, 7));
  }
  for (const test of state.tests || []) {
    if (isValidDateKey(test.scheduledDate)) months.add(test.scheduledDate.slice(0, 7));
  }
  for (const err of state.errorLog || []) {
    if (isValidDateKey(err.date)) months.add(err.date.slice(0, 7));
  }
  for (const dateKey of Object.keys(state.habitLogs || {})) {
    if (isValidDateKey(dateKey)) months.add(dateKey.slice(0, 7));
  }

  return Array.from(months).sort((a, b) => b.localeCompare(a));
}

export function buildMonthlyArchive(
  state: StudyOSState,
  monthKey: string
): MonthlyArchiveFile {
  const safeMonth = isValidMonthKey(monthKey) ? monthKey : toMonthKey('');
  const executionBlocks = getExecutionBlocks(state.settings);
  const blockTracks = state.settings.workspace.blockTracks;

  const dailyLogs: Record<string, DailyLog> = {};
  let totalMinutes = 0;
  let sessionsCount = 0;
  let completedBlocks = 0;
  const activeDaySet = new Set<string>();

  for (const [dateKey, log] of Object.entries(state.dailyLogs || {})) {
    if (!dateKey.startsWith(`${safeMonth}-`) || !log) continue;
    dailyLogs[dateKey] = log;
    const totals = computeDayTotals(log, blockTracks, executionBlocks);
    totalMinutes += totals.totalStudyMin;
    sessionsCount += log.pwLectures?.length || 0;
    const doneBlocks = Object.values(log.blocks || {}).filter((b) => b?.completed).length;
    completedBlocks += doneBlocks;
    if (logHasActivity(log, state)) activeDaySet.add(dateKey);
  }

  const scheduledTasks = (state.scheduledTasks || []).filter((t) =>
    t.date?.startsWith(`${safeMonth}-`)
  );
  for (const task of scheduledTasks) {
    if (task.done && isValidDateKey(task.date)) activeDaySet.add(task.date);
  }

  const tests = (state.tests || []).filter(
    (t) =>
      t.scheduledDate?.startsWith(`${safeMonth}-`) ||
      t.originalDate?.startsWith(`${safeMonth}-`)
  );

  const errorLog = (state.errorLog || []).filter((e) =>
    e.date?.startsWith(`${safeMonth}-`)
  );

  const rechargeDates = (state.rechargeDates || []).filter((d) =>
    d.startsWith(`${safeMonth}-`)
  );

  const habitLogs: Record<string, Record<string, HabitMark>> = {};
  let habitsLogged = 0;
  let habitDoneTicks = 0;
  let habitRestCells = 0;
  for (const [dateKey, row] of Object.entries(state.habitLogs || {})) {
    if (!dateKey.startsWith(`${safeMonth}-`) || !row) continue;
    habitLogs[dateKey] = row;
    for (const mark of Object.values(row)) {
      if (!mark) continue;
      habitsLogged += 1;
      if (mark === 'done') habitDoneTicks += 1;
      else if (mark === 'rest') habitRestCells += 1;
    }
    if (Object.values(row).some((m) => m === 'done')) {
      activeDaySet.add(dateKey);
    }
  }

  const [mYear, mNum] = safeMonth.split('-').map(Number);
  const daysInMonth = new Date(mYear, mNum, 0).getDate();
  const habitCount = (state.habits || []).length;
  const totalHabitBoxes = Math.max(0, daysInMonth * habitCount - habitRestCells);
  const habitScorePct =
    totalHabitBoxes > 0 && habitDoneTicks > 0
      ? Math.min(100, Math.round((habitDoneTicks / totalHabitBoxes) * 100))
      : undefined;

  const weeklyPlans = (state.weeklyPlans || []).filter(
    (w) =>
      w.startDate?.startsWith(`${safeMonth}-`) ||
      w.endDate?.startsWith(`${safeMonth}-`)
  );

  const goals = (state.goals || []).filter((g) => {
    if (g.dueDate?.startsWith(`${safeMonth}-`)) return true;
    if (g.horizon === 'monthly' && g.createdAt?.startsWith(`${safeMonth}-`)) return true;
    return false;
  });

  const summary: MonthlyArchiveSummary = {
    activeDays: activeDaySet.size,
    totalMinutes,
    totalHours: Number((totalMinutes / 60).toFixed(1)),
    sessionsCount,
    completedBlocks,
    tasksDone: scheduledTasks.filter((t) => t.done).length,
    tasksTotal: scheduledTasks.length,
    testsCount: tests.length,
    errorsLogged: errorLog.length,
    errorsResolved: errorLog.filter((e) => e.status === 'Resolved').length,
    habitsLogged,
    habitScorePct,
    goalsDue: goals.length,
  };

  return {
    format: MONTHLY_ARCHIVE_FORMAT,
    monthKey: safeMonth,
    label: formatMonthLabel(safeMonth),
    savedAt: new Date().toISOString(),
    appName: state.settings.workspace.appName || 'Productive Registry',
    profileTag: state.settings.workspace.profileTag,
    summary,
    planMeta: state.planMeta,
    budgetPlan: state.budgetPlan,
    rechargeDates,
    dailyLogs,
    scheduledTasks,
    tests,
    errorLog,
    habits: state.habits || [],
    habitLogs,
    monthNote: state.monthNotes?.[safeMonth],
    weeklyPlans,
    goals,
  };
}

export function buildDailyArchiveDigest(
  archive: MonthlyArchiveFile,
  stateForBlocks?: StudyOSState
): DailyArchiveDigest[] {
  const dateSet = new Set<string>([
    ...Object.keys(archive.dailyLogs || {}),
    ...(archive.scheduledTasks || []).map((t) => t.date),
    ...(archive.tests || []).map((t) => t.scheduledDate),
    ...(archive.errorLog || []).map((e) => e.date),
  ]);

  const blockTracks = stateForBlocks?.settings.workspace.blockTracks;
  const executionBlocks = stateForBlocks ? getExecutionBlocks(stateForBlocks.settings) : undefined;

  return Array.from(dateSet)
    .filter((d) => d && d.startsWith(`${archive.monthKey}-`))
    .sort((a, b) => b.localeCompare(a))
    .map((date) => {
      const log = archive.dailyLogs[date];
      const dayTasks = archive.scheduledTasks.filter((t) => t.date === date);
      const dayTests = archive.tests.filter((t) => t.scheduledDate === date);
      const dayErrors = archive.errorLog.filter((e) => e.date === date);
      const minutes = log ? computeDayTotals(log, blockTracks, executionBlocks).totalStudyMin : 0;
      const sessions = log?.pwLectures?.length || 0;
      const completedBlocks = log
        ? Object.values(log.blocks || {}).filter((b) => b?.completed).length
        : 0;

      const highlights: string[] = [];
      for (const lec of log?.pwLectures || []) {
        highlights.push(`${lec.subject}: ${lec.chapter || lec.topic} (${lec.durationMin}m)`);
      }
      for (const t of dayTasks.slice(0, 3)) {
        highlights.push(`${t.done ? '[x]' : '[ ]'} ${t.title}`);
      }
      for (const tst of dayTests) {
        highlights.push(`Checkpoint: ${tst.title}`);
      }
      for (const err of dayErrors.slice(0, 2)) {
        highlights.push(`Review: ${err.chapter || err.subject}`);
      }

      return {
        date,
        minutes,
        sessions,
        completedBlocks,
        tasksDone: dayTasks.filter((t) => t.done).length,
        tasksTotal: dayTasks.length,
        tests: dayTests.length,
        errors: dayErrors.length,
        highlights,
      };
    });
}

export function buildMonthlyMarkdownReport(
  archive: MonthlyArchiveFile,
  stateForBlocks?: StudyOSState
): string {
  const s = archive.summary;
  const lines: string[] = [
    `# ${archive.appName} — ${archive.label}`,
    '',
    `> Private local monthly file (${archive.monthKey}) · Saved ${new Date(archive.savedAt).toLocaleString()}`,
    '',
    '## Month Overview',
    '',
    `- **Active days:** ${s.activeDays}`,
    `- **Total focus time:** ${s.totalHours}h (${s.totalMinutes} min)`,
    `- **Logged sessions:** ${s.sessionsCount}`,
    `- **Completed blocks:** ${s.completedBlocks}`,
    `- **Scheduled tasks:** ${s.tasksDone}/${s.tasksTotal}`,
    `- **Tests & checkpoints:** ${s.testsCount}`,
    `- **Review entries:** ${s.errorsLogged} (${s.errorsResolved} resolved)`,
    ...(typeof s.habitScorePct === 'number'
      ? [`- **Monthly habit score:** ${s.habitScorePct}/100 (${s.habitsLogged} marks)`]
      : []),
  ];

  if (archive.planMeta?.goal) {
    lines.push(`- **Plan goal:** ${archive.planMeta.goal}`);
  }
  if (archive.monthNote?.target1 || archive.monthNote?.target2) {
    lines.push('', '## Monthly Targets', '');
    if (archive.monthNote.target1) lines.push(`1. ${archive.monthNote.target1}`);
    if (archive.monthNote.target2) lines.push(`2. ${archive.monthNote.target2}`);
  }
  if (archive.monthNote?.reflection?.trim()) {
    lines.push('', '## Memorable Moments & Reflection', '', archive.monthNote.reflection.trim());
  }
  lines.push('');

  const digest = buildDailyArchiveDigest(archive, stateForBlocks);
  lines.push('## Day-by-Day Log', '');

  if (digest.length === 0) {
    lines.push('_No recorded entries for this month yet._', '');
  } else {
    for (const day of digest) {
      const hrs = (day.minutes / 60).toFixed(1);
      lines.push(
        `### ${day.date} — ${hrs}h · ${day.sessions} session${day.sessions === 1 ? '' : 's'} · ${day.completedBlocks} block${day.completedBlocks === 1 ? '' : 's'}`
      );
      if (day.highlights.length > 0) {
        for (const h of day.highlights) {
          lines.push(`- ${h}`);
        }
      } else {
        lines.push('- Logged activity');
      }
      lines.push('');
    }
  }

  return lines.join('\n');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isRecordArray(value: unknown): boolean {
  return Array.isArray(value) && value.every(isRecord);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * Monthly files are user-supplied restore input, so validate every field
 * the preview/restore paths dereference. A shallow check previously let a
 * missing summary crash the preview (`summary.totalHours.toFixed`) and let
 * malformed collections reach the merge.
 */
export function isValidMonthlyArchive(candidate: unknown): candidate is MonthlyArchiveFile {
  if (!isRecord(candidate)) return false;
  const c = candidate as Partial<MonthlyArchiveFile>;
  if (
    c.format !== MONTHLY_ARCHIVE_FORMAT ||
    typeof c.monthKey !== 'string' ||
    !isValidMonthKey(c.monthKey) ||
    typeof c.label !== 'string' ||
    !c.label.trim() ||
    typeof c.savedAt !== 'string' ||
    Number.isNaN(Date.parse(c.savedAt)) ||
    typeof c.appName !== 'string' ||
    !isRecord(c.summary) ||
    !isRecord(c.dailyLogs) ||
    !isRecordArray(c.scheduledTasks) ||
    !isRecordArray(c.tests) ||
    !isRecordArray(c.errorLog)
  ) {
    return false;
  }
  const summary = c.summary as unknown as Record<string, unknown>;
  for (const key of [
    'activeDays',
    'totalMinutes',
    'totalHours',
    'sessionsCount',
    'completedBlocks',
    'tasksDone',
    'tasksTotal',
    'testsCount',
    'errorsLogged',
    'errorsResolved',
    'habitsLogged',
    'goalsDue',
  ]) {
    if (!isFiniteNumber(summary[key]) || (summary[key] as number) < 0) return false;
  }
  if (
    summary.habitScorePct !== undefined &&
    (!isFiniteNumber(summary.habitScorePct) ||
      summary.habitScorePct < 0 ||
      summary.habitScorePct > 100)
  ) {
    return false;
  }
  for (const [dateKey, log] of Object.entries(c.dailyLogs)) {
    if (!dateKey.startsWith(`${c.monthKey}-`) || !isValidDateKey(dateKey) || !isRecord(log)) {
      return false;
    }
  }
  // Optional collections: when present they must have the right shape,
  // because restore merges them into the workspace.
  if (c.rechargeDates !== undefined) {
    if (
      !Array.isArray(c.rechargeDates) ||
      !c.rechargeDates.every(
        (d) => typeof d === 'string' && d.startsWith(`${c.monthKey}-`) && isValidDateKey(d)
      )
    ) {
      return false;
    }
  }
  for (const key of ['habits', 'weeklyPlans', 'goals'] as const) {
    if (c[key] !== undefined && !isRecordArray(c[key])) return false;
  }
  if (c.habitLogs !== undefined) {
    if (!isRecord(c.habitLogs)) return false;
    for (const [dateKey, row] of Object.entries(c.habitLogs)) {
      if (!dateKey.startsWith(`${c.monthKey}-`) || !isValidDateKey(dateKey) || !isRecord(row)) {
        return false;
      }
      if (!Object.values(row).every((m) => m === 'done' || m === 'miss' || m === 'rest' || !m)) {
        return false;
      }
    }
  }
  for (const key of ['planMeta', 'budgetPlan', 'monthNote'] as const) {
    if (c[key] !== undefined && !isRecord(c[key])) return false;
  }
  return true;
}

/** Parse monthly restore input with dangerous keys and secrets removed. */
export function parseMonthlyArchiveText(text: string): MonthlyArchiveFile | null {
  try {
    const parsed = stripSecretFields(stripDangerousKeys(JSON.parse(text)));
    return isValidMonthlyArchive(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

// ---------- Private Vault Storage (OPFS primary, IndexedDB fallback) ----------

async function getOpfsDir(): Promise<FileSystemDirectoryHandle | null> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) {
      return null;
    }
    const root = await navigator.storage.getDirectory();
    return await root.getDirectoryHandle(OPFS_DIR_NAME, { create: true });
  } catch {
    return null;
  }
}

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE, { keyPath: 'fileName' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Could not open private vault database.'));
  });
}

interface IdbVaultRecord {
  fileName: string;
  content: string;
  savedAt: string;
  sizeBytes: number;
}

export async function getVaultStorageInfo(): Promise<VaultStorageInfo> {
  const dir = await getOpfsDir();
  const backend: VaultBackend = dir ? 'opfs' : 'indexeddb';
  let usedBytes: number | undefined;
  let quotaBytes: number | undefined;

  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      if (typeof est.usage === 'number') usedBytes = est.usage;
      if (typeof est.quota === 'number') quotaBytes = est.quota;
    }
  } catch {
    // Ignore estimate failure in restricted sandboxes
  }

  return {
    backend,
    backendLabel:
      backend === 'opfs'
        ? 'Private Device File System (OPFS)'
        : 'Private Browser Storage (IndexedDB)',
    usedBytes,
    quotaBytes,
  };
}

export async function saveMonthToVault(archive: MonthlyArchiveFile): Promise<VaultEntryMeta> {
  const fileName = archiveFileNameForMonth(archive.monthKey);
  const serialized = JSON.stringify(archive, null, 2);
  const storedPayload = await maybeEncryptMonthText(serialized);
  const sizeBytes = new Blob([storedPayload]).size;

  const dir = await getOpfsDir();
  if (dir) {
    const handle = await dir.getFileHandle(fileName, { create: true });
    const writable = await handle.createWritable();
    await writable.write(storedPayload);
    await writable.close();
    return {
      fileName,
      monthKey: archive.monthKey,
      label: archive.label,
      savedAt: archive.savedAt,
      sizeBytes,
      backend: 'opfs',
      summary: archive.summary,
    };
  }

  const db = await openVaultDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put({
      fileName,
      content: storedPayload,
      savedAt: archive.savedAt,
      sizeBytes,
    } satisfies IdbVaultRecord);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Could not save monthly file.'));
  });
  db.close();

  return {
    fileName,
    monthKey: archive.monthKey,
    label: archive.label,
    savedAt: archive.savedAt,
    sizeBytes,
    backend: 'indexeddb',
    summary: archive.summary,
  };
}

export async function listVaultMonths(): Promise<VaultEntryMeta[]> {
  const entries: VaultEntryMeta[] = [];
  const dir = await getOpfsDir();

  if (dir) {
    try {
      const iterableDir = dir as unknown as {
        values: () => AsyncIterable<FileSystemHandle>;
      };
      for await (const handle of iterableDir.values()) {
        if (handle.kind !== 'file' || !handle.name.endsWith('.json')) continue;
        try {
          const file = await (handle as FileSystemFileHandle).getFile();
          const rawText = await file.text();
          const dec = await decryptMonthTextIfNeeded(rawText);
          if (!dec.ok) continue;
          const parsed = parseMonthlyArchiveText(dec.text);
          if (!parsed) continue;
          entries.push({
            fileName: handle.name,
            monthKey: parsed.monthKey,
            label: parsed.label,
            savedAt: parsed.savedAt,
            sizeBytes: file.size,
            backend: 'opfs',
            summary: parsed.summary,
          });
        } catch {
          // Skip unreadable files gracefully
        }
      }
      return entries.sort((a, b) => b.monthKey.localeCompare(a.monthKey));
    } catch {
      // Fall through to IndexedDB if iteration fails
    }
  }

  try {
    const db = await openVaultDb();
    const rows = await new Promise<IdbVaultRecord[]>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).getAll();
      req.onsuccess = () => resolve((req.result as IdbVaultRecord[]) || []);
      req.onerror = () => reject(req.error);
    });
    db.close();

    for (const row of rows) {
      try {
        const dec = await decryptMonthTextIfNeeded(row.content);
        if (!dec.ok) continue;
        const parsed = parseMonthlyArchiveText(dec.text);
        if (!parsed) continue;
        entries.push({
          fileName: row.fileName,
          monthKey: parsed.monthKey,
          label: parsed.label,
          savedAt: parsed.savedAt,
          sizeBytes: row.sizeBytes,
          backend: 'indexeddb',
          summary: parsed.summary,
        });
      } catch {
        // Ignore corrupt entry
      }
    }
  } catch {
    // Return empty list if private DB unavailable
  }

  return entries.sort((a, b) => b.monthKey.localeCompare(a.monthKey));
}

export async function readVaultMonth(fileName: string): Promise<MonthlyArchiveFile | null> {
  const dir = await getOpfsDir();
  if (dir) {
    try {
      const handle = await dir.getFileHandle(fileName);
      const file = await handle.getFile();
      const rawText = await file.text();
      const dec = await decryptMonthTextIfNeeded(rawText);
      if (!dec.ok) return null;
      return parseMonthlyArchiveText(dec.text);
    } catch {
      // Try IndexedDB fallback
    }
  }

  try {
    const db = await openVaultDb();
    const row = await new Promise<IdbVaultRecord | undefined>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(fileName);
      req.onsuccess = () => resolve(req.result as IdbVaultRecord | undefined);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (!row) return null;
    const dec = await decryptMonthTextIfNeeded(row.content);
    if (!dec.ok) return null;
    return parseMonthlyArchiveText(dec.text);
  } catch {
    return null;
  }
}

async function reencryptMonthlyVaultFiles(
  newKey: CryptoKey | null,
  oldKey: CryptoKey | null
): Promise<void> {
  const dir = await getOpfsDir();
  if (dir) {
    try {
      const iterableDir = dir as unknown as {
        values: () => AsyncIterable<FileSystemHandle>;
      };
      for await (const handle of iterableDir.values()) {
        if (handle.kind !== 'file' || !handle.name.endsWith('.json')) continue;
        try {
          const fh = handle as FileSystemFileHandle;
          const file = await fh.getFile();
          const raw = await file.text();
          const dec = await decryptMonthTextIfNeeded(raw, oldKey);
          if (!dec.ok) continue;
          const nextText = await maybeEncryptMonthText(dec.text, newKey);
          const writable = await fh.createWritable();
          await writable.write(nextText);
          await writable.close();
        } catch {
          // Skip unreadable file safely
        }
      }
    } catch {
      // Ignore OPFS errors
    }
  }

  try {
    const db = await openVaultDb();
    const rows = await new Promise<IdbVaultRecord[]>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).getAll();
      req.onsuccess = () => resolve((req.result as IdbVaultRecord[]) || []);
      req.onerror = () => reject(req.error);
    });
    for (const row of rows) {
      try {
        const dec = await decryptMonthTextIfNeeded(row.content, oldKey);
        if (!dec.ok) continue;
        const nextText = await maybeEncryptMonthText(dec.text, newKey);
        const sizeBytes = new Blob([nextText]).size;
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(IDB_STORE, 'readwrite');
          tx.objectStore(IDB_STORE).put({
            ...row,
            content: nextText,
            sizeBytes,
          } satisfies IdbVaultRecord);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        });
      } catch {
        // Leave unreadable row untouched
      }
    }
    db.close();
  } catch {
    // Ignore IDB errors
  }
}

registerMonthlyVaultReencryptor(reencryptMonthlyVaultFiles);

export async function deleteVaultMonth(fileName: string): Promise<void> {
  const dir = await getOpfsDir();
  if (dir) {
    try {
      await dir.removeEntry(fileName);
      return;
    } catch {
      // Fall through to IndexedDB cleanup
    }
  }

  try {
    const db = await openVaultDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(fileName);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore delete failure when absent
  }
}

// ---------- Save / Open Real File on Device ----------

function triggerDownload(content: string, fileName: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function saveMonthFileToDevice(
  archive: MonthlyArchiveFile
): Promise<{ ok: boolean; method: 'picker' | 'download'; cancelled?: boolean }> {
  const fileName = archiveFileNameForMonth(archive.monthKey);
  const content = JSON.stringify(archive, null, 2);
  const pickerWin = window as FilePickerSaveWindow;

  if (typeof pickerWin.showSaveFilePicker === 'function') {
    try {
      const handle = await pickerWin.showSaveFilePicker({
        suggestedName: fileName,
        types: [
          {
            description: 'Monthly Private Vault File (.json)',
            accept: { 'application/json': ['.json'] },
          },
        ],
      });
      const writable = await handle.createWritable();
      await writable.write(content);
      await writable.close();
      return { ok: true, method: 'picker' };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return { ok: false, method: 'picker', cancelled: true };
      }
      // Fall through to download when picker blocked by sandbox/iframe
    }
  }

  triggerDownload(content, fileName, 'application/json');
  return { ok: true, method: 'download' };
}

export function downloadMonthMarkdown(
  archive: MonthlyArchiveFile,
  stateForBlocks?: StudyOSState
): void {
  const md = buildMonthlyMarkdownReport(archive, stateForBlocks);
  const fileName = `month-report-${archive.monthKey}.md`;
  triggerDownload(md, fileName, 'text/markdown;charset=utf-8');
}

export function downloadMonthCsv(
  archive: MonthlyArchiveFile,
  stateForBlocks?: StudyOSState
): void {
  const digest = buildDailyArchiveDigest(archive, stateForBlocks);
  const header = ['Date', 'Focus Hours', 'Minutes', 'Sessions', 'Blocks Completed', 'Tasks Done', 'Tasks Total', 'Tests', 'Reviews', 'Highlights'];
  const rows = digest.map((d) => [
    sanitizeCsvCell(d.date),
    sanitizeCsvCell((d.minutes / 60).toFixed(2)),
    sanitizeCsvCell(d.minutes),
    sanitizeCsvCell(d.sessions),
    sanitizeCsvCell(d.completedBlocks),
    sanitizeCsvCell(d.tasksDone),
    sanitizeCsvCell(d.tasksTotal),
    sanitizeCsvCell(d.tests),
    sanitizeCsvCell(d.errors),
    sanitizeCsvCell(d.highlights.join(' | ')),
  ]);
  const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
  triggerDownload(csv, `month-log-${archive.monthKey}.csv`, 'text/csv;charset=utf-8');
}

export function downloadHabitMatrixCsv(
  monthKey: string,
  habits: HabitDef[],
  habitLogs: Record<string, Record<string, HabitMark>>,
  rechargeDates: string[]
): void {
  const safe = isValidMonthKey(monthKey) ? monthKey : toMonthKey('');
  const [yStr, mStr] = safe.split('-');
  const year = Number(yStr);
  const monthIdx = Number(mStr) - 1;
  const daysInMonth = new Date(year, monthIdx + 1, 0).getDate();
  const rechargeSet = new Set(rechargeDates);

  const header = [
    'Date',
    'Recharge Day',
    ...habits.map((h) => sanitizeCsvCell(h.label)),
    'Done Count',
    'Score %',
  ];

  const rows: string[] = [header.join(',')];
  for (let d = 1; d <= daysInMonth; d++) {
    const key = `${year}-${String(monthIdx + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const dm = habitLogs[key] ?? {};
    let doneCount = 0;
    const cells = habits.map((h) => {
      const m = dm[h.id];
      if (m === 'done') {
        doneCount += 1;
        return 'Done';
      }
      if (m === 'miss') return 'Reset';
      if (m === 'rest') return 'Recharge';
      return '';
    });
    const pct = habits.length > 0 ? Math.round((doneCount / habits.length) * 100) : 0;
    rows.push(
      [
        key,
        rechargeSet.has(key) ? 'Yes' : 'No',
        ...cells,
        String(doneCount),
        `${pct}%`,
      ].join(',')
    );
  }
  triggerDownload(rows.join('\n'), `habit-matrix-${safe}.csv`, 'text/csv;charset=utf-8');
}

export async function openMonthFileFromDevice(): Promise<
  | { status: 'picked'; archive: MonthlyArchiveFile }
  | { status: 'cancelled' }
  | { status: 'unsupported' }
  | { status: 'invalid'; error: string }
> {
  const pickerWin = window as FilePickerSaveWindow;
  if (typeof pickerWin.showOpenFilePicker !== 'function') {
    return { status: 'unsupported' };
  }

  try {
    const [handle] = await pickerWin.showOpenFilePicker({
      multiple: false,
      types: [
        {
          description: 'Monthly Storage File (.json)',
          accept: { 'application/json': ['.json'] },
        },
      ],
    });
    if (!handle) return { status: 'cancelled' };
    const file = await handle.getFile();
    if (file.size > MAX_IMPORT_BYTES) {
      return { status: 'invalid', error: 'File is too large (maximum 10 MB).' };
    }
    const raw = parseMonthlyArchiveText(await file.text());
    if (!raw) {
      return {
        status: 'invalid',
        error: 'This file is not a valid monthly storage file.',
      };
    }
    return { status: 'picked', archive: raw };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { status: 'cancelled' };
    }
    return {
      status: 'unsupported',
    };
  }
}
