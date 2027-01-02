import {
  BlockLog,
  CustomBudgetTracker,
  DailyLog,
  ExecutionBlockDef,
  HabitMark,
  MonthNote,
  PWLectureLog,
  StudyOSState,
  StudySettings,
  TrackCategory,
  WorkspaceConfig,
} from '../types/study';
import {
  createDefaultState,
  LEGACY_STORAGE_KEY,
  OLD_LEGACY_STORAGE_KEY,
  STATE_VERSION,
  STORAGE_KEY,
  TIMER_STORAGE_KEY,
} from '../data/defaults';
import { isDarkTheme, normalizeThemeId } from '../data/themes';
import { vaultGetItem, vaultRemoveItem, vaultSetItem } from './privacyCrypto';
import { normalizeReviewFields } from './reviewSchedule';
import { stripSecretFields } from './privacy';
import { normalizeExamRevisionSettings } from './examRevision';

export interface PersistedTimerState {
  dateKey: string;
  slot: string;
  running: boolean;
  accumulatedSec: number;
  startedAtMs: number | null;
}

export const EMPTY_BLOCK_LOG: BlockLog = {
  completed: false,
  minutesLogged: 0,
  subject: '',
  note: '',
};

export function getBlockLog(log: DailyLog | undefined, blockId: string): BlockLog {
  if (!log?.blocks) return { ...EMPTY_BLOCK_LOG };
  return log.blocks[blockId] ?? { ...EMPTY_BLOCK_LOG };
}

export function getExecutionBlocks(settings: StudySettings): ExecutionBlockDef[] {
  if (Array.isArray(settings.customBlocks) && settings.customBlocks.length > 0) {
    return settings.customBlocks.map((b) => ({
      ...b,
      targetHours:
        typeof b.targetHours === 'number' && Number.isFinite(b.targetHours) && b.targetHours > 0
          ? b.targetHours
          : 1,
      track:
        b.track === 'bridgeOrBacklog' || b.track === 'langPe' ? b.track : 'main12',
      isRecovery: Boolean(b.isRecovery),
    }));
  }

  const ws = settings.workspace;
  const showRecovery = ws?.features?.showRecoverySlot !== false;
  const b1: ExecutionBlockDef = {
    id: 'block1',
    title: ws?.blocks?.block1?.title || 'Block 1',
    subtitle: ws?.blocks?.block1?.subtitle || '',
    peosLabel: ws?.blocks?.block1?.peosLabel || 'Prepare',
    targetHours: settings.block1Hours,
    track: ws?.blockTracks?.block1 || 'main12',
  };
  const b2: ExecutionBlockDef = {
    id: 'block2',
    title: ws?.blocks?.block2?.title || 'Block 2',
    subtitle: ws?.blocks?.block2?.subtitle || '',
    peosLabel: ws?.blocks?.block2?.peosLabel || 'Evaluate',
    targetHours: settings.block2Hours,
    track: ws?.blockTracks?.block2 || 'main12',
  };
  const gym: ExecutionBlockDef = {
    id: 'gym',
    title: ws?.blocks?.gym?.title || 'Break & Recharge',
    subtitle: `${settings.gymTimeLabel} · ${ws?.blocks?.gym?.subtitle || 'Movement & rest'} (${settings.sleepHours}h sleep)`,
    peosLabel: ws?.blocks?.gym?.peosLabel || 'Recharge',
    targetHours: settings.gymHours,
    track: 'langPe',
    isRecovery: true,
  };
  const b3: ExecutionBlockDef = {
    id: 'block3',
    title: ws?.blocks?.block3?.title || 'Block 3',
    subtitle: ws?.blocks?.block3?.subtitle || '',
    peosLabel: ws?.blocks?.block3?.peosLabel || 'Overcome',
    targetHours: settings.block3Hours,
    track: ws?.blockTracks?.block3 || 'bridgeOrBacklog',
  };

  if (!showRecovery) {
    return [b1, b2, b3];
  }
  return settings.gymWindow === 'morning' ? [gym, b1, b2, b3] : [b1, b2, gym, b3];
}

export function getBudgetTrackers(settings: StudySettings): CustomBudgetTracker[] {
  if (Array.isArray(settings.customTrackers) && settings.customTrackers.length > 0) {
    return settings.customTrackers.map((t) => ({
      ...t,
      label: t.label?.trim() || 'Daily Cap',
      weekdayCapMin:
        typeof t.weekdayCapMin === 'number' && Number.isFinite(t.weekdayCapMin)
          ? Math.max(0, Math.min(720, Math.round(t.weekdayCapMin)))
          : 60,
      sundayCapMin:
        typeof t.sundayCapMin === 'number' && Number.isFinite(t.sundayCapMin)
          ? Math.max(0, Math.min(720, Math.round(t.sundayCapMin)))
          : 90,
      stepMin:
        typeof t.stepMin === 'number' && Number.isFinite(t.stepMin) && t.stepMin >= 1
          ? Math.min(120, Math.round(t.stepMin))
          : 15,
    }));
  }

  return [
    {
      id: 'tech',
      label: settings.workspace?.techLabel || 'Screen Time',
      weekdayCapMin: settings.techWeekdayCapMin,
      sundayCapMin: settings.techSundayCapMin,
      stepMin: 15,
    },
  ];
}

export function getTrackerMinutesUsed(
  log: DailyLog | undefined,
  trackerId: string
): number {
  if (!log) return 0;
  if (trackerId === 'tech') {
    return log.techMinutesUsed ?? log.trackerMinutes?.tech ?? 0;
  }
  return log.trackerMinutes?.[trackerId] ?? 0;
}

export function getTodayKey(): string {
  return formatDateKey(new Date());
}

export function formatDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isValidDateKey(dateKey: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return false;
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** Whole minutes actually elapsed — never round a session up. */
export function timerMinutesFloor(totalSeconds: number): number {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 60) return 0;
  return Math.floor(totalSeconds / 60);
}

export interface TimerMidnightSplit {
  /** Date the pre-midnight segment belongs to. */
  logDateKey: string;
  slot: string;
  /** Whole minutes to credit to logDateKey (floored, never inflated). */
  minutesToLog: number;
  /**
   * Timer to continue with, or null when the old timer should stop at
   * midnight (paused, stale by more than a day, or the app was not open
   * across midnight so post-midnight time cannot be trusted).
   */
  nextTimer: PersistedTimerState | null;
}

/**
 * Split a timer that started on an earlier date at local midnight.
 * Returns null when the timer still belongs to today (or a future date).
 * `carryAcrossMidnight` should only be true when this app session actually
 * observed the date change; otherwise post-midnight elapsed time (e.g. a
 * forgotten timer reopened next morning) is not credited to today.
 */
export function splitTimerAtMidnight(
  timer: PersistedTimerState,
  nowMs: number,
  carryAcrossMidnight: boolean
): TimerMidnightSplit | null {
  const todayKey = formatDateKey(new Date(nowMs));
  if (!isValidDateKey(timer.dateKey) || timer.dateKey >= todayKey) return null;
  const [y, m, d] = timer.dateKey.split('-').map(Number);
  const midnightMs = new Date(y, m - 1, d + 1, 0, 0, 0, 0).getTime();
  const runningSegmentSec =
    timer.running && timer.startedAtMs !== null
      ? Math.max(0, Math.floor((midnightMs - timer.startedAtMs) / 1000))
      : 0;
  const segmentSec = Math.max(0, timer.accumulatedSec) + runningSegmentSec;
  const minutesToLog = timerMinutesFloor(segmentSec);
  const isNextDay = shiftDateKey(timer.dateKey, 1) === todayKey;
  let nextTimer: PersistedTimerState | null = null;
  if (timer.running && isNextDay && carryAcrossMidnight && nowMs >= midnightMs) {
    nextTimer = {
      dateKey: todayKey,
      slot: timer.slot,
      running: true,
      // Carry the sub-minute remainder plus time since midnight so no
      // focused seconds are lost or double-counted.
      accumulatedSec:
        (segmentSec % 60) + Math.max(0, Math.floor((nowMs - midnightMs) / 1000)),
      startedAtMs: nowMs,
    };
  }
  return { logDateKey: timer.dateKey, slot: timer.slot, minutesToLog, nextTimer };
}

export function parseDateKey(dateKey: string): Date {
  if (!isValidDateKey(dateKey)) {
    return new Date();
  }
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
}

export function shiftDateKey(dateKey: string, deltaDays: number): string {
  const dt = parseDateKey(dateKey);
  dt.setDate(dt.getDate() + deltaDays);
  return formatDateKey(dt);
}

export function daysBetween(fromKey: string, toKey: string): number | null {
  if (!isValidDateKey(fromKey) || !isValidDateKey(toKey)) {
    return null;
  }
  const from = parseDateKey(fromKey).getTime();
  const to = parseDateKey(toKey).getTime();
  return Math.round((to - from) / (1000 * 60 * 60 * 24));
}

export function isSundayDate(dateKey: string): boolean {
  return parseDateKey(dateKey).getDay() === 0;
}

export function formatReadableDate(dateKey: string): string {
  if (!isValidDateKey(dateKey)) return 'Unscheduled';
  const dt = parseDateKey(dateKey);
  return dt.toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function getWeekDateKeys(anchorKey: string): string[] {
  const anchor = parseDateKey(anchorKey);
  const day = anchor.getDay(); // 0=Sun .. 6=Sat
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(anchor);
  monday.setDate(anchor.getDate() + diffToMonday);
  return Array.from({ length: 7 }, (_, i) => {
    const dt = new Date(monday);
    dt.setDate(monday.getDate() + i);
    return formatDateKey(dt);
  });
}

export function createEmptyDailyLog(date: string): DailyLog {
  return {
    date,
    blocks: {
      block1: { completed: false, minutesLogged: 0, subject: '', note: '' },
      block2: { completed: false, minutesLogged: 0, subject: '', note: '' },
      gym: { completed: false, minutesLogged: 0, subject: '', note: '' },
      block3: { completed: false, minutesLogged: 0, subject: '', note: '' },
    },
    mvdActive: false,
    mvdChecks: {},
    sundayChecks: {
      milestoneTest: false,
      errorLogReview: false,
      englishPe: false,
      weeklyBuffer: false,
    },
    techMinutesUsed: 0,
    pwLectures: [],
    extraStudyMinutes: {
      main12: 0,
      bridgeOrBacklog: 0,
      langPe: 0,
    },
  };
}

export function getOrCreateDailyLog(
  logs: Record<string, DailyLog>,
  dateKey: string
): DailyLog {
  return logs[dateKey] ?? createEmptyDailyLog(dateKey);
}

/*
 * Sanitizers for persisted/backup log data. Stored state and imported
 * backups are untrusted shapes: a single malformed entry (a string where
 * minutes belong, a null block, a non-array lecture list) must never reach
 * render code, where it would crash or poison totals with NaN/Infinity.
 * Each sanitizer merges over the empty/default shape instead of rebuilding
 * from known fields only, so legitimate legacy/extra fields survive; only
 * the fields render code reads are coerced to their declared types.
 */

const VALID_TRACKS: TrackCategory[] = ['main12', 'bridgeOrBacklog', 'langPe'];

function pickTrack(val: unknown, fallback: TrackCategory): TrackCategory {
  return typeof val === 'string' && VALID_TRACKS.includes(val as TrackCategory)
    ? (val as TrackCategory)
    : fallback;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** Keys that must never be assigned into a plain object from untrusted data. */
const UNSAFE_RECORD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isSafeRecordKey(key: string): boolean {
  return key.length > 0 && !UNSAFE_RECORD_KEYS.has(key);
}

/** Minutes credited within a single day can never exceed the day itself. */
const MAX_DAILY_MINUTES = 24 * 60;

function sanitizeDailyMinutes(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(MAX_DAILY_MINUTES, Math.max(0, value))
    : 0;
}

function sanitizeString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function sanitizeBooleanRecord(value: unknown): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  if (!isRecord(value)) return out;
  for (const [key, entry] of Object.entries(value)) {
    if (isSafeRecordKey(key) && typeof entry === 'boolean') {
      out[key] = entry;
    }
  }
  return out;
}

function sanitizeBlockLog(value: unknown): BlockLog {
  if (!isRecord(value)) return { ...EMPTY_BLOCK_LOG };
  return {
    ...value,
    completed: value.completed === true,
    minutesLogged: sanitizeDailyMinutes(value.minutesLogged),
    subject: sanitizeString(value.subject) as BlockLog['subject'],
    note: sanitizeString(value.note),
  } as BlockLog;
}

function sanitizePwLectures(value: unknown): PWLectureLog[] {
  if (!Array.isArray(value)) return [];
  const seenIds = new Set<string>();
  const lectures: PWLectureLog[] = [];
  value.forEach((entry, index) => {
    if (!isRecord(entry)) return;
    // Keep the lecture (its minutes are real data) even when its id is
    // missing or duplicated; synthesize a stable unique id instead.
    let id =
      typeof entry.id === 'string' && entry.id.trim().length > 0
        ? entry.id
        : `legacy-lecture-${index}`;
    if (seenIds.has(id)) {
      let suffix = 2;
      while (seenIds.has(`${id}-${suffix}`)) suffix += 1;
      id = `${id}-${suffix}`;
    }
    seenIds.add(id);
    lectures.push({
      ...entry,
      id,
      subject: sanitizeString(entry.subject) as PWLectureLog['subject'],
      chapter: sanitizeString(entry.chapter),
      topic: sanitizeString(entry.topic),
      durationMin: sanitizeDailyMinutes(entry.durationMin),
      track: pickTrack(entry.track, 'main12'),
      notesRevised: entry.notesRevised === true,
      dppSolved: entry.dppSolved === true,
      createdAt: sanitizeString(entry.createdAt),
    } as PWLectureLog);
  });
  return lectures;
}

function sanitizeDailyLog(dateKey: string, value: unknown): DailyLog {
  const empty = createEmptyDailyLog(dateKey);
  if (!isRecord(value)) return empty;

  const blocks: Record<string, BlockLog> = { ...empty.blocks };
  if (isRecord(value.blocks)) {
    for (const [blockId, entry] of Object.entries(value.blocks)) {
      if (isSafeRecordKey(blockId)) {
        blocks[blockId] = sanitizeBlockLog(entry);
      }
    }
  }

  let trackerMinutes: Record<string, number> | undefined;
  if (isRecord(value.trackerMinutes)) {
    trackerMinutes = {};
    for (const [trackerId, minutes] of Object.entries(value.trackerMinutes)) {
      if (isSafeRecordKey(trackerId)) {
        trackerMinutes[trackerId] = sanitizeDailyMinutes(minutes);
      }
    }
  }

  const rawExtra = isRecord(value.extraStudyMinutes) ? value.extraStudyMinutes : {};
  const log: DailyLog = {
    ...empty,
    ...value,
    // The record key is authoritative; a mismatched/malformed inner date
    // would otherwise desync the log from the day it is filed under.
    date: dateKey,
    blocks,
    mvdActive: value.mvdActive === true,
    mvdChecks: sanitizeBooleanRecord(value.mvdChecks),
    sundayChecks: {
      ...empty.sundayChecks,
      ...sanitizeBooleanRecord(value.sundayChecks),
    },
    techMinutesUsed: sanitizeDailyMinutes(value.techMinutesUsed),
    pwLectures: sanitizePwLectures(value.pwLectures),
    extraStudyMinutes: {
      ...rawExtra,
      main12: sanitizeDailyMinutes(rawExtra.main12),
      bridgeOrBacklog: sanitizeDailyMinutes(rawExtra.bridgeOrBacklog),
      langPe: sanitizeDailyMinutes(rawExtra.langPe),
    },
  } as DailyLog;
  if (trackerMinutes) {
    log.trackerMinutes = trackerMinutes;
  } else {
    // Absent/malformed in the source: keep it absent rather than inventing
    // an empty record, so valid legacy logs round-trip unchanged.
    delete log.trackerMinutes;
  }
  return log;
}

function sanitizeDailyLogs(value: unknown): Record<string, DailyLog> | null {
  if (!isRecord(value)) return null;
  const out: Record<string, DailyLog> = {};
  for (const [dateKey, entry] of Object.entries(value)) {
    if (isValidDateKey(dateKey)) {
      out[dateKey] = sanitizeDailyLog(dateKey, entry);
    }
  }
  return out;
}

function sanitizeHabitLogs(
  value: unknown
): Record<string, Record<string, HabitMark>> {
  const out: Record<string, Record<string, HabitMark>> = {};
  if (!isRecord(value)) return out;
  for (const [dateKey, dayMarks] of Object.entries(value)) {
    if (!isValidDateKey(dateKey) || !isRecord(dayMarks)) continue;
    const marks: Record<string, HabitMark> = {};
    for (const [habitId, mark] of Object.entries(dayMarks)) {
      if (
        isSafeRecordKey(habitId) &&
        (mark === 'done' || mark === 'miss' || mark === 'rest')
      ) {
        marks[habitId] = mark;
      }
    }
    out[dateKey] = marks;
  }
  return out;
}

function isValidMonthKey(monthKey: string): boolean {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) return false;
  const month = Number(match[2]);
  return month >= 1 && month <= 12;
}

function sanitizeMonthNotes(value: unknown): Record<string, MonthNote> {
  const out: Record<string, MonthNote> = {};
  if (!isRecord(value)) return out;
  for (const [monthKey, entry] of Object.entries(value)) {
    if (!isValidMonthKey(monthKey)) continue;
    // Legacy shape: the note itself was a bare string for the month.
    if (typeof entry === 'string') {
      out[monthKey] = { reflection: entry };
      continue;
    }
    if (!isRecord(entry)) continue;
    const note: Record<string, unknown> = { ...entry };
    for (const field of ['target1', 'target2', 'reflection'] as const) {
      if (typeof note[field] !== 'string') {
        delete note[field];
      }
    }
    out[monthKey] = note as MonthNote;
  }
  return out;
}

export function compute24HourBudget(settings: StudySettings, isSunday: boolean) {
  const showRecovery = settings.workspace?.features?.showRecoverySlot !== false;
  const showTech = settings.workspace?.features?.showTechBudget !== false;
  const blocks = getExecutionBlocks(settings);
  const focusBlocks = blocks.filter((b) => !b.isRecovery);
  const recoveryBlocks = blocks.filter((b) => b.isRecovery);
  const hasCustomBlocks =
    Array.isArray(settings.customBlocks) && settings.customBlocks.length > 0;

  const sleep = settings.sleepHours;
  const gym = hasCustomBlocks
    ? recoveryBlocks.reduce((sum, b) => sum + b.targetHours, 0)
    : showRecovery
      ? settings.gymHours
      : 0;
  const trackers = getBudgetTrackers(settings);
  const primaryTracker = trackers.find((t) => t.id === 'tech') ?? trackers[0];
  const hasCustomTrackers =
    Array.isArray(settings.customTrackers) && settings.customTrackers.length > 0;
  const techCapMin = hasCustomTrackers
    ? primaryTracker
      ? isSunday
        ? primaryTracker.sundayCapMin
        : primaryTracker.weekdayCapMin
      : 0
    : isSunday
      ? settings.techSundayCapMin
      : settings.techWeekdayCapMin;
  const techCapHrs = showTech ? techCapMin / 60 : 0;
  const plannedBlocksHrs = focusBlocks.reduce((sum, b) => sum + b.targetHours, 0);
  const availableStudyHrs = Math.max(0, 24 - sleep - gym - techCapHrs);
  const bufferHrs = availableStudyHrs - plannedBlocksHrs;
  const lowStudyWarning = availableStudyHrs < plannedBlocksHrs;

  return {
    sleep,
    gym,
    techCapHrs,
    plannedBlocksHrs,
    focusBlockCount: focusBlocks.length,
    recoveryBlockCount: recoveryBlocks.length,
    availableStudyHrs,
    bufferHrs,
    lowStudyWarning,
  };
}

export function computeDayTotals(
  log: DailyLog,
  blockTracks?: WorkspaceConfig['blockTracks'],
  executionBlocks?: ExecutionBlockDef[]
) {
  const fallbackTracks: Record<string, TrackCategory> = blockTracks ?? {
    block1: 'main12',
    block2: 'main12',
    block3: 'bridgeOrBacklog',
  };

  let main12Min = log.extraStudyMinutes?.main12 || 0;
  let bridgeMin = log.extraStudyMinutes?.bridgeOrBacklog || 0;
  let langPeMin = log.extraStudyMinutes?.langPe || 0;
  let gymMin = 0;

  const seenKeys = new Set<string>();

  if (executionBlocks && executionBlocks.length > 0) {
    for (const def of executionBlocks) {
      seenKeys.add(def.id);
      const mins = log.blocks?.[def.id]?.minutesLogged || 0;
      if (def.isRecovery) {
        gymMin += mins;
      } else if (def.track === 'bridgeOrBacklog') {
        bridgeMin += mins;
      } else if (def.track === 'langPe') {
        langPeMin += mins;
      } else {
        main12Min += mins;
      }
    }
  } else {
    (['block1', 'block2', 'block3'] as const).forEach((slot) => {
      seenKeys.add(slot);
      const mins = log.blocks?.[slot]?.minutesLogged || 0;
      const bucket = fallbackTracks[slot] || 'main12';
      if (bucket === 'main12') main12Min += mins;
      else if (bucket === 'bridgeOrBacklog') bridgeMin += mins;
      else langPeMin += mins;
    });
    seenKeys.add('gym');
    gymMin += log.blocks?.gym?.minutesLogged || 0;
  }

  // Keep minutes logged on any other block keys (e.g., after removing/renaming a block)
  if (log.blocks) {
    for (const [key, entry] of Object.entries(log.blocks)) {
      if (seenKeys.has(key)) continue;
      if (key === 'gym') {
        gymMin += entry?.minutesLogged || 0;
      } else {
        const mins = entry?.minutesLogged || 0;
        const bucket = fallbackTracks[key] || 'main12';
        if (bucket === 'bridgeOrBacklog') bridgeMin += mins;
        else if (bucket === 'langPe') langPeMin += mins;
        else main12Min += mins;
      }
    }
  }

  for (const lec of log.pwLectures || []) {
    if (lec.track === 'main12') main12Min += lec.durationMin;
    else if (lec.track === 'bridgeOrBacklog') bridgeMin += lec.durationMin;
    else langPeMin += lec.durationMin;
  }

  const totalStudyMin = main12Min + bridgeMin + langPeMin;

  return {
    main12Min,
    bridgeMin,
    langPeMin,
    gymMin,
    totalStudyMin,
    totalStudyHrs: totalStudyMin / 60,
  };
}

export function isDayStreakComplete(
  log: DailyLog | undefined,
  mvdTaskIds: string[],
  minStudyMin = 120,
  blockTracks?: WorkspaceConfig['blockTracks'],
  executionBlocks?: ExecutionBlockDef[]
): boolean {
  if (!log) return false;
  if (log.mvdActive) {
    const doneCount = mvdTaskIds.filter((id) => log.mvdChecks[id]).length;
    return doneCount > 0 && doneCount >= mvdTaskIds.length;
  }

  const studyBlockIds =
    executionBlocks && executionBlocks.length > 0
      ? executionBlocks.filter((b) => !b.isRecovery).map((b) => b.id)
      : ['block1', 'block2', 'block3'];

  const studyBlocksDone = studyBlockIds.reduce(
    (sum, id) => sum + Number(Boolean(log.blocks?.[id]?.completed)),
    0
  );
  // Allow 1-block routines to hit streaks by finishing their single focus block
  const requiredBlocks =
    studyBlockIds.length > 0 ? Math.min(2, studyBlockIds.length) : 1;

  return (
    studyBlocksDone >= requiredBlocks ||
    computeDayTotals(log, blockTracks, executionBlocks).totalStudyMin >=
      Math.max(15, minStudyMin)
  );
}

export function computeStreak(
  logs: Record<string, DailyLog>,
  anchorKey: string,
  mvdTaskIds: string[],
  minStudyMin = 120,
  blockTracks?: WorkspaceConfig['blockTracks'],
  executionBlocks?: ExecutionBlockDef[]
): number {
  let count = 0;
  let cursor = anchorKey;

  // Check from yesterday if today isn't complete yet so active streaks persist mid-day
  if (
    !isDayStreakComplete(
      logs[cursor],
      mvdTaskIds,
      minStudyMin,
      blockTracks,
      executionBlocks
    )
  ) {
    cursor = shiftDateKey(cursor, -1);
  }

  for (let i = 0; i < 365; i++) {
    if (
      isDayStreakComplete(
        logs[cursor],
        mvdTaskIds,
        minStudyMin,
        blockTracks,
        executionBlocks
      )
    ) {
      count += 1;
      cursor = shiftDateKey(cursor, -1);
    } else {
      break;
    }
  }
  return count;
}

export function normalizeState(parsed: StudyOSState): StudyOSState {
  const def = createDefaultState();
  const parsedWs = parsed.settings?.workspace;
  const legacyDefaultNames = new Set(['Sthira Desk', 'My own Registery', 'My Own Registery']);
  const rawName = parsedWs?.appName?.trim();
  const resolvedAppName =
    rawName && !legacyDefaultNames.has(rawName) ? rawName : def.settings.workspace.appName;

  return {
    ...def,
    ...parsed,
    version: STATE_VERSION,
    settings: {
      ...def.settings,
      ...parsed.settings,
      theme:
        parsed.settings?.designPreset === 'simple-mono-v7'
          ? normalizeThemeId(parsed.settings?.theme)
          : 'calm',
      lastLightTheme: (() => {
        const raw = parsed.settings?.lastLightTheme;
        if (raw) {
          const norm = normalizeThemeId(raw);
          if (!isDarkTheme(norm)) return norm;
        }
        const cur = normalizeThemeId(parsed.settings?.theme);
        return !isDarkTheme(cur) ? cur : 'calm';
      })(),
      designPreset: 'simple-mono-v7',
      sleepHours:
        typeof parsed.settings?.sleepHours === 'number' && Number.isFinite(parsed.settings.sleepHours)
          ? Math.max(4, Math.min(14, parsed.settings.sleepHours))
          : def.settings.sleepHours,
      gymHours:
        typeof parsed.settings?.gymHours === 'number' && Number.isFinite(parsed.settings.gymHours)
          ? Math.max(0, Math.min(8, parsed.settings.gymHours))
          : def.settings.gymHours,
      techWeekdayCapMin:
        typeof parsed.settings?.techWeekdayCapMin === 'number' &&
        Number.isFinite(parsed.settings.techWeekdayCapMin)
          ? Math.max(0, Math.min(720, Math.round(parsed.settings.techWeekdayCapMin)))
          : def.settings.techWeekdayCapMin,
      techSundayCapMin:
        typeof parsed.settings?.techSundayCapMin === 'number' &&
        Number.isFinite(parsed.settings.techSundayCapMin)
          ? Math.max(0, Math.min(720, Math.round(parsed.settings.techSundayCapMin)))
          : def.settings.techSundayCapMin,
      block1Hours:
        typeof parsed.settings?.block1Hours === 'number' &&
        Number.isFinite(parsed.settings.block1Hours) &&
        parsed.settings.block1Hours > 0
          ? Math.min(16, Math.max(0.25, parsed.settings.block1Hours))
          : def.settings.block1Hours,
      block2Hours:
        typeof parsed.settings?.block2Hours === 'number' &&
        Number.isFinite(parsed.settings.block2Hours) &&
        parsed.settings.block2Hours > 0
          ? Math.min(16, Math.max(0.25, parsed.settings.block2Hours))
          : def.settings.block2Hours,
      block3Hours:
        typeof parsed.settings?.block3Hours === 'number' &&
        Number.isFinite(parsed.settings.block3Hours) &&
        parsed.settings.block3Hours > 0
          ? Math.min(16, Math.max(0.25, parsed.settings.block3Hours))
          : def.settings.block3Hours,
      pwLectureCap:
        typeof parsed.settings?.pwLectureCap === 'number' &&
        Number.isFinite(parsed.settings.pwLectureCap)
          ? Math.max(1, Math.min(20, Math.round(parsed.settings.pwLectureCap)))
          : def.settings.pwLectureCap,
      main12SplitPct:
        typeof parsed.settings?.main12SplitPct === 'number' &&
        Number.isFinite(parsed.settings.main12SplitPct)
          ? Math.max(50, Math.min(95, Math.round(parsed.settings.main12SplitPct)))
          : def.settings.main12SplitPct,
      streakMinStudyMin:
        typeof parsed.settings?.streakMinStudyMin === 'number' &&
        Number.isFinite(parsed.settings.streakMinStudyMin) &&
        parsed.settings.streakMinStudyMin >= 15
          ? parsed.settings.streakMinStudyMin
          : def.settings.streakMinStudyMin,
      examDates: {
        ...def.settings.examDates,
        ...(parsed.settings?.examDates || {}),
      },
      examRevision: normalizeExamRevisionSettings(parsed.settings?.examRevision),
      mvdTasks:
        Array.isArray(parsed.settings?.mvdTasks) && parsed.settings.mvdTasks.length > 0
          ? parsed.settings.mvdTasks
          : def.settings.mvdTasks,
      phaseCards:
        Array.isArray(parsed.settings?.phaseCards) && parsed.settings.phaseCards.length === 3
          ? parsed.settings.phaseCards
          : def.settings.phaseCards,
      customBlocks:
        Array.isArray(parsed.settings?.customBlocks) &&
        parsed.settings.customBlocks.length > 0
          ? parsed.settings.customBlocks
              .filter(
                (b): b is ExecutionBlockDef =>
                  Boolean(b) &&
                  typeof b.id === 'string' &&
                  b.id.trim().length > 0 &&
                  typeof b.title === 'string'
              )
              .map((b) => ({
                id: b.id.trim(),
                title: b.title.trim() || 'Execution Block',
                subtitle: typeof b.subtitle === 'string' ? b.subtitle : '',
                peosLabel: typeof b.peosLabel === 'string' ? b.peosLabel : 'Focus',
                targetHours:
                  typeof b.targetHours === 'number' &&
                  Number.isFinite(b.targetHours) &&
                  b.targetHours > 0
                    ? Math.min(16, Math.max(0.25, b.targetHours))
                    : 1,
                track: pickTrack(b.track, 'main12'),
                isRecovery: Boolean(b.isRecovery),
              }))
          : undefined,
      customTrackers:
        Array.isArray(parsed.settings?.customTrackers) &&
        parsed.settings.customTrackers.length > 0
          ? parsed.settings.customTrackers
              .filter(
                (t): t is CustomBudgetTracker =>
                  Boolean(t) &&
                  typeof t.id === 'string' &&
                  t.id.trim().length > 0 &&
                  typeof t.label === 'string'
              )
              .map((t) => ({
                id: t.id.trim(),
                label: t.label.trim() || 'Daily Cap',
                weekdayCapMin:
                  typeof t.weekdayCapMin === 'number' && Number.isFinite(t.weekdayCapMin)
                    ? Math.max(0, Math.min(720, Math.round(t.weekdayCapMin)))
                    : 60,
                sundayCapMin:
                  typeof t.sundayCapMin === 'number' && Number.isFinite(t.sundayCapMin)
                    ? Math.max(0, Math.min(720, Math.round(t.sundayCapMin)))
                    : 90,
                stepMin:
                  typeof t.stepMin === 'number' && Number.isFinite(t.stepMin) && t.stepMin >= 1
                    ? Math.min(120, Math.round(t.stepMin))
                    : 15,
              }))
          : undefined,
      examCards:
        Array.isArray(parsed.settings?.examCards) && parsed.settings.examCards.length === 3
          ? parsed.settings.examCards
          : def.settings.examCards,
      workspace: {
        ...def.settings.workspace,
        ...(parsedWs || {}),
        appName: resolvedAppName,
        subjects:
          Array.isArray(parsedWs?.subjects) && parsedWs.subjects.length > 0
            ? parsedWs.subjects
            : def.settings.workspace.subjects,
        mistakeTypes:
          Array.isArray(parsedWs?.mistakeTypes) && parsedWs.mistakeTypes.length > 0
            ? parsedWs.mistakeTypes
            : def.settings.workspace.mistakeTypes,
        testTypes:
          Array.isArray(parsedWs?.testTypes) && parsedWs.testTypes.length > 0
            ? parsedWs.testTypes
            : def.settings.workspace.testTypes,
        grillLevels:
          Array.isArray(parsedWs?.grillLevels) && parsedWs.grillLevels.length > 0
            ? parsedWs.grillLevels
            : def.settings.workspace.grillLevels,
        defaultSessionDurationMin:
          typeof parsedWs?.defaultSessionDurationMin === 'number' &&
          parsedWs.defaultSessionDurationMin >= 5
            ? parsedWs.defaultSessionDurationMin
            : def.settings.workspace.defaultSessionDurationMin,
        navLabels: {
          ...def.settings.workspace.navLabels,
          ...(parsedWs?.navLabels || {}),
          ai:
            parsedWs?.navLabels?.ai &&
            parsedWs.navLabels.ai.trim() !== '' &&
            parsedWs.navLabels.ai.trim().toLowerCase() !== 'freefall ai'
              ? parsedWs.navLabels.ai
              : 'AI',
        },
        statusLabels: {
          ...def.settings.workspace.statusLabels,
          ...(parsedWs?.statusLabels || {}),
        },
        features: {
          ...def.settings.workspace.features,
          ...(parsedWs?.features || {}),
        },
        blockTracks: {
          block1: pickTrack(parsedWs?.blockTracks?.block1, 'main12'),
          block2: pickTrack(parsedWs?.blockTracks?.block2, 'main12'),
          block3: pickTrack(parsedWs?.blockTracks?.block3, 'bridgeOrBacklog'),
        },
        blocks: {
          ...def.settings.workspace.blocks,
          ...(parsedWs?.blocks || {}),
        },
        sundayTasks: {
          ...def.settings.workspace.sundayTasks,
          ...(parsedWs?.sundayTasks || {}),
        },
      },
    },
    chapters: Array.isArray(parsed.chapters)
      ? parsed.chapters.map((ch) => ({
          ...ch,
          isBridge: ch.classLevel === 11 ? Boolean(ch.isBridge) : false,
        }))
      : def.chapters,
    // A wholly malformed dailyLogs (array/string/null from a bad backup)
    // falls back to the default day rather than reaching render as-is.
    dailyLogs: sanitizeDailyLogs(parsed.dailyLogs) ?? def.dailyLogs,
    phase3Milestones:
      Array.isArray(parsed.phase3Milestones) && parsed.phase3Milestones.length > 0
        ? parsed.phase3Milestones
        : def.phase3Milestones,
    errorLog: Array.isArray(parsed.errorLog)
      ? parsed.errorLog
          .filter(
            (e) =>
              Boolean(e) &&
              typeof e.id === 'string' &&
              typeof e.summary === 'string'
          )
          .map((e) => ({
            ...e,
            status: e.status === 'Resolved' ? ('Resolved' as const) : ('Revisit' as const),
            ...(e.status === 'Resolved'
              ? {}
              : normalizeReviewFields(e, isValidDateKey(e.date) ? e.date : getTodayKey())),
          }))
      : [],
    customGrillCards: Array.isArray(parsed.customGrillCards)
      ? parsed.customGrillCards
          .filter(
            (c) =>
              Boolean(c) &&
              typeof c.id === 'string' &&
              typeof c.question === 'string' &&
              typeof c.answer === 'string'
          )
          .map((c) => ({
            ...c,
            ...normalizeReviewFields(c, getTodayKey(), {
              dueImmediatelyIfLegacy: true,
            }),
          }))
      : [],
    lastBackupAt:
      typeof parsed.lastBackupAt === 'string' && parsed.lastBackupAt.length > 0
        ? parsed.lastBackupAt
        : undefined,
    onboardingTemplateId:
      typeof parsed.onboardingTemplateId === 'string' &&
      parsed.onboardingTemplateId.trim().length > 0
        ? parsed.onboardingTemplateId.trim()
        : undefined,
    youtubeSources: Array.isArray(parsed.youtubeSources)
      ? parsed.youtubeSources
      : [],
    goals: Array.isArray(parsed.goals)
      ? parsed.goals.filter(
          (g) =>
            Boolean(g) &&
            typeof g.id === 'string' &&
            typeof g.title === 'string' &&
            (g.horizon === 'daily' || g.horizon === 'weekly' || g.horizon === 'monthly')
        )
      : [],
    lastCatchUp:
      parsed.lastCatchUp &&
      typeof parsed.lastCatchUp === 'object' &&
      typeof parsed.lastCatchUp.paceLabel === 'string' &&
      typeof parsed.lastCatchUp.whereYouAreNow === 'string'
        ? parsed.lastCatchUp
        : undefined,
    planMeta:
      parsed.planMeta && typeof parsed.planMeta === 'object'
        ? parsed.planMeta
        : undefined,
    budgetPlan:
      parsed.budgetPlan &&
      typeof parsed.budgetPlan === 'object' &&
      typeof parsed.budgetPlan.plannedHours === 'number'
        ? parsed.budgetPlan
        : undefined,
    rechargeDates: Array.isArray(parsed.rechargeDates)
      ? Array.from(
          new Set(
            parsed.rechargeDates.filter(
              (d): d is string => typeof d === 'string' && isValidDateKey(d)
            )
          )
        ).sort()
      : [],
    habits: Array.isArray(parsed.habits)
      ? parsed.habits.filter(
          (h) =>
            Boolean(h) &&
            typeof h.id === 'string' &&
            typeof h.label === 'string' &&
            h.label.trim().length > 0
        )
      : [],
    habitLogs: sanitizeHabitLogs(parsed.habitLogs),
    monthNotes: sanitizeMonthNotes(parsed.monthNotes),
    weeklyPlans: Array.isArray(parsed.weeklyPlans)
      ? parsed.weeklyPlans.filter(
          (w) => Boolean(w) && typeof w.id === 'string' && typeof w.label === 'string'
        )
      : [],
    scheduledTasks: Array.isArray(parsed.scheduledTasks)
      ? parsed.scheduledTasks.filter(
          (t) =>
            Boolean(t) &&
            typeof t.id === 'string' &&
            typeof t.date === 'string' &&
            isValidDateKey(t.date) &&
            typeof t.title === 'string'
        )
      : [],
  };
}

export type StoredWorkspaceStatus = 'empty' | 'ok' | 'corrupt' | 'future' | 'invalid';

export interface StoredWorkspaceInspection {
  status: StoredWorkspaceStatus;
  state: StudyOSState;
  message?: string;
}

/**
 * Classify the persisted workspace without touching storage. A corrupt,
 * structurally invalid, or future-version workspace must never be silently
 * replaced by defaults: the caller shows the message and saveState() stays
 * blocked until the user explicitly imports, resets, or erases.
 */
export function inspectStoredWorkspace(raw: string | null): StoredWorkspaceInspection {
  if (!raw) return { status: 'empty', state: createDefaultState() };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {
      status: 'corrupt',
      state: createDefaultState(),
      message:
        'Your saved workspace could not be read (corrupt data). It has NOT been overwritten — restore a backup or erase everything to start again.',
    };
  }
  const version =
    parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>).version
      : undefined;
  if (typeof version === 'number' && Number.isFinite(version) && version > STATE_VERSION) {
    return {
      status: 'future',
      state: createDefaultState(),
      message: `Your saved workspace was made by a newer version of the app (format v${version}). It has NOT been overwritten — update the app to open it, or restore an older backup.`,
    };
  }
  if (version !== undefined && (typeof version !== 'number' || !Number.isFinite(version))) {
    return {
      status: 'invalid',
      state: createDefaultState(),
      message:
        'Your saved workspace has an unrecognized format. It has NOT been overwritten — restore a backup or erase everything to start again.',
    };
  }
  if (!isValidState(parsed)) {
    return {
      status: 'invalid',
      state: createDefaultState(),
      message:
        'Your saved workspace is missing required sections. It has NOT been overwritten — restore a backup or erase everything to start again.',
    };
  }
  try {
    return { status: 'ok', state: normalizeState(parsed) };
  } catch {
    return {
      status: 'corrupt',
      state: createDefaultState(),
      message:
        'Your saved workspace could not be migrated safely. It has NOT been overwritten — restore a backup or erase everything to start again.',
    };
  }
}

let workspaceOverwriteBlock: string | null = null;

export function getWorkspaceOverwriteBlock(): string | null {
  return workspaceOverwriteBlock;
}

/** Call only on explicit user replacement: backup restore, reset, erase, template load. */
export function clearWorkspaceOverwriteBlock(): void {
  workspaceOverwriteBlock = null;
}

export function loadState(): StudyOSState {
  try {
    // Purge legacy pre-sanitization caches so no previously bundled syllabus/PW data persists.
    if (localStorage.getItem(LEGACY_STORAGE_KEY) !== null) {
      localStorage.removeItem(LEGACY_STORAGE_KEY);
    }
    if (localStorage.getItem(OLD_LEGACY_STORAGE_KEY) !== null) {
      localStorage.removeItem(OLD_LEGACY_STORAGE_KEY);
    }
    if (localStorage.getItem('productive_registry_timer_v1') !== null) {
      localStorage.removeItem('productive_registry_timer_v1');
    }

    const inspection = inspectStoredWorkspace(vaultGetItem(STORAGE_KEY));
    workspaceOverwriteBlock = inspection.message ?? null;
    return inspection.state;
  } catch {
    // Storage itself is unavailable; do not claim the workspace is corrupt,
    // but also do not let a default state overwrite whatever may be there.
    workspaceOverwriteBlock =
      'Your saved workspace could not be accessed. Changes will not be saved over it until storage is available again.';
    return createDefaultState();
  }
}

export function saveState(state: StudyOSState): { ok: boolean; error?: string } {
  if (workspaceOverwriteBlock) {
    return { ok: false, error: workspaceOverwriteBlock };
  }
  try {
    return vaultSetItem(STORAGE_KEY, JSON.stringify(state));
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Browser storage quota reached.';
    return { ok: false, error: message };
  }
}

export function loadTimerState(): PersistedTimerState | null {
  try {
    const raw = vaultGetItem(TIMER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedTimerState;
    if (
      parsed &&
      typeof parsed.dateKey === 'string' &&
      isValidDateKey(parsed.dateKey) &&
      typeof parsed.slot === 'string' &&
      parsed.slot.trim().length > 0 &&
      parsed.slot.length <= 100 &&
      typeof parsed.running === 'boolean' &&
      typeof parsed.accumulatedSec === 'number' &&
      Number.isFinite(parsed.accumulatedSec) &&
      parsed.accumulatedSec >= 0 &&
      parsed.accumulatedSec <= 24 * 60 * 60
    ) {
      const startedAtMs =
        typeof parsed.startedAtMs === 'number' &&
        Number.isFinite(parsed.startedAtMs) &&
        parsed.startedAtMs > 0
          ? parsed.startedAtMs
          : null;
      // A "running" timer without a start anchor cannot be trusted; keep it
      // paused with its accumulated seconds instead of inventing elapsed time.
      const running = parsed.running && startedAtMs !== null;
      return {
        dateKey: parsed.dateKey,
        slot: parsed.slot.trim(),
        running,
        accumulatedSec: Math.floor(parsed.accumulatedSec),
        startedAtMs: running ? startedAtMs : null,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveTimerState(timer: PersistedTimerState | null): void {
  try {
    if (!timer) {
      vaultRemoveItem(TIMER_STORAGE_KEY);
    } else {
      vaultSetItem(TIMER_STORAGE_KEY, JSON.stringify(timer));
    }
  } catch {
    // Non-fatal
  }
}

export function isValidState(candidate: unknown): candidate is StudyOSState {
  // Structural check for localStorage loads so existing user data with benign
  // non-URL strings or older fields is never silently dropped on reload.
  // Strict URL, secret, and depth checks run on imports via validateBackupCandidate.
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) return false;
  const obj = candidate as Record<string, unknown>;
  const isRec = (v: unknown) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
  return (
    isRec(obj.settings) &&
    Array.isArray(obj.chapters) &&
    isRec(obj.dailyLogs) &&
    Array.isArray(obj.tests) &&
    Array.isArray(obj.errorLog)
  );
}

export function exportStateAsJson(state: StudyOSState): void {
  const blob = new Blob([JSON.stringify(stripSecretFields(state), null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `productive-registry-backup-${getTodayKey()}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function formatMinutesAsClock(totalMinutes: number): string {
  const rounded = Math.max(0, Math.round(totalMinutes));
  const hrs = Math.floor(rounded / 60);
  const mins = rounded % 60;
  if (hrs === 0) return `${mins}m`;
  if (mins === 0) return `${hrs}h`;
  return `${hrs}h ${mins}m`;
}

export function formatSecondsTimer(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
