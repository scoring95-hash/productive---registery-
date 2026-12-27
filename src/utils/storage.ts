import {
  DailyLog,
  StudyOSState,
  StudySettings,
  TrackCategory,
  WorkspaceConfig,
} from '../types/study';
import {
  createDefaultState,
  LEGACY_STORAGE_KEY,
  STATE_VERSION,
  STORAGE_KEY,
  TIMER_STORAGE_KEY,
} from '../data/defaults';
import { normalizeThemeId } from '../data/themes';

export interface PersistedTimerState {
  dateKey: string;
  slot: 'block1' | 'block2' | 'gym' | 'block3';
  running: boolean;
  accumulatedSec: number;
  startedAtMs: number | null;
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
  return /^\d{4}-\d{2}-\d{2}$/.test(dateKey);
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

export function compute24HourBudget(settings: StudySettings, isSunday: boolean) {
  const showRecovery = settings.workspace?.features?.showRecoverySlot !== false;
  const showTech = settings.workspace?.features?.showTechBudget !== false;
  const sleep = settings.sleepHours;
  const gym = showRecovery ? settings.gymHours : 0;
  const techCapHrs = showTech
    ? (isSunday ? settings.techSundayCapMin : settings.techWeekdayCapMin) / 60
    : 0;
  const plannedBlocksHrs = settings.block1Hours + settings.block2Hours + settings.block3Hours;
  const availableStudyHrs = Math.max(0, 24 - sleep - gym - techCapHrs);
  const bufferHrs = availableStudyHrs - plannedBlocksHrs;
  const lowStudyWarning = availableStudyHrs < plannedBlocksHrs;

  return {
    sleep,
    gym,
    techCapHrs,
    plannedBlocksHrs,
    availableStudyHrs,
    bufferHrs,
    lowStudyWarning,
  };
}

export function computeDayTotals(
  log: DailyLog,
  blockTracks?: WorkspaceConfig['blockTracks']
) {
  const tracks: Record<'block1' | 'block2' | 'block3', TrackCategory> = blockTracks ?? {
    block1: 'main12',
    block2: 'main12',
    block3: 'bridgeOrBacklog',
  };

  let main12Min = log.extraStudyMinutes.main12;
  let bridgeMin = log.extraStudyMinutes.bridgeOrBacklog;
  let langPeMin = log.extraStudyMinutes.langPe;

  (['block1', 'block2', 'block3'] as const).forEach((slot) => {
    const mins = log.blocks[slot].minutesLogged;
    const bucket = tracks[slot] || 'main12';
    if (bucket === 'main12') main12Min += mins;
    else if (bucket === 'bridgeOrBacklog') bridgeMin += mins;
    else langPeMin += mins;
  });

  for (const lec of log.pwLectures) {
    if (lec.track === 'main12') main12Min += lec.durationMin;
    else if (lec.track === 'bridgeOrBacklog') bridgeMin += lec.durationMin;
    else langPeMin += lec.durationMin;
  }

  const gymMin = log.blocks.gym.minutesLogged;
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
  blockTracks?: WorkspaceConfig['blockTracks']
): boolean {
  if (!log) return false;
  if (log.mvdActive) {
    const doneCount = mvdTaskIds.filter((id) => log.mvdChecks[id]).length;
    return doneCount > 0 && doneCount >= mvdTaskIds.length;
  }
  const studyBlocksDone =
    Number(log.blocks.block1.completed) +
    Number(log.blocks.block2.completed) +
    Number(log.blocks.block3.completed);
  return (
    studyBlocksDone >= 2 ||
    computeDayTotals(log, blockTracks).totalStudyMin >= Math.max(15, minStudyMin)
  );
}

export function computeStreak(
  logs: Record<string, DailyLog>,
  anchorKey: string,
  mvdTaskIds: string[],
  minStudyMin = 120,
  blockTracks?: WorkspaceConfig['blockTracks']
): number {
  let count = 0;
  let cursor = anchorKey;

  // Check from yesterday if today isn't complete yet so active streaks persist mid-day
  if (!isDayStreakComplete(logs[cursor], mvdTaskIds, minStudyMin, blockTracks)) {
    cursor = shiftDateKey(cursor, -1);
  }

  for (let i = 0; i < 365; i++) {
    if (isDayStreakComplete(logs[cursor], mvdTaskIds, minStudyMin, blockTracks)) {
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

  const validTracks: TrackCategory[] = ['main12', 'bridgeOrBacklog', 'langPe'];
  const pickTrack = (val: unknown, fallback: TrackCategory): TrackCategory =>
    typeof val === 'string' && validTracks.includes(val as TrackCategory)
      ? (val as TrackCategory)
      : fallback;

  return {
    ...def,
    ...parsed,
    version: STATE_VERSION,
    settings: {
      ...def.settings,
      ...parsed.settings,
      theme:
        parsed.settings?.designPreset === 'calm-main-v3'
          ? normalizeThemeId(parsed.settings?.theme)
          : 'calm',
      designPreset: 'calm-main-v3',
      streakMinStudyMin:
        typeof parsed.settings?.streakMinStudyMin === 'number' &&
        parsed.settings.streakMinStudyMin >= 15
          ? parsed.settings.streakMinStudyMin
          : def.settings.streakMinStudyMin,
      examDates: {
        ...def.settings.examDates,
        ...(parsed.settings?.examDates || {}),
      },
      mvdTasks:
        Array.isArray(parsed.settings?.mvdTasks) && parsed.settings.mvdTasks.length > 0
          ? parsed.settings.mvdTasks
          : def.settings.mvdTasks,
      phaseCards:
        Array.isArray(parsed.settings?.phaseCards) && parsed.settings.phaseCards.length === 3
          ? parsed.settings.phaseCards
          : def.settings.phaseCards,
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
    phase3Milestones:
      Array.isArray(parsed.phase3Milestones) && parsed.phase3Milestones.length > 0
        ? parsed.phase3Milestones
        : def.phase3Milestones,
    customGrillCards: Array.isArray(parsed.customGrillCards)
      ? parsed.customGrillCards
      : [],
    youtubeSources: Array.isArray(parsed.youtubeSources)
      ? parsed.youtubeSources
      : [],
  };
}

export function loadState(): StudyOSState {
  try {
    const raw =
      localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return createDefaultState();
    const parsed = JSON.parse(raw);
    if (isValidState(parsed)) {
      return normalizeState(parsed);
    }
    return createDefaultState();
  } catch {
    return createDefaultState();
  }
}

export function saveState(state: StudyOSState): { ok: boolean; error?: string } {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return { ok: true };
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Browser storage quota reached.';
    return { ok: false, error: message };
  }
}

export function loadTimerState(): PersistedTimerState | null {
  try {
    const raw = localStorage.getItem(TIMER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedTimerState;
    if (
      parsed &&
      typeof parsed.dateKey === 'string' &&
      ['block1', 'block2', 'gym', 'block3'].includes(parsed.slot) &&
      typeof parsed.running === 'boolean' &&
      typeof parsed.accumulatedSec === 'number'
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveTimerState(timer: PersistedTimerState | null): void {
  try {
    if (!timer) {
      localStorage.removeItem(TIMER_STORAGE_KEY);
    } else {
      localStorage.setItem(TIMER_STORAGE_KEY, JSON.stringify(timer));
    }
  } catch {
    // Non-fatal
  }
}

export function isValidState(candidate: unknown): candidate is StudyOSState {
  if (!candidate || typeof candidate !== 'object') return false;
  const obj = candidate as Record<string, unknown>;
  return (
    typeof obj.settings === 'object' &&
    obj.settings !== null &&
    Array.isArray(obj.chapters) &&
    typeof obj.dailyLogs === 'object' &&
    obj.dailyLogs !== null &&
    Array.isArray(obj.tests) &&
    Array.isArray(obj.errorLog)
  );
}

export function exportStateAsJson(state: StudyOSState): void {
  const blob = new Blob([JSON.stringify(state, null, 2)], {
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
