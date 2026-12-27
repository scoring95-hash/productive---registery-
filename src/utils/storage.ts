import { DailyLog, StudyOSState, StudySettings } from '../types/study';
import { createDefaultState, STATE_VERSION, STORAGE_KEY } from '../data/defaults';
import { normalizeThemeId } from '../data/themes';

export function getTodayKey(): string {
  return formatDateKey(new Date());
}

export function formatDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseDateKey(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
}

export function shiftDateKey(dateKey: string, deltaDays: number): string {
  const dt = parseDateKey(dateKey);
  dt.setDate(dt.getDate() + deltaDays);
  return formatDateKey(dt);
}

export function daysBetween(fromKey: string, toKey: string): number {
  const from = parseDateKey(fromKey).getTime();
  const to = parseDateKey(toKey).getTime();
  return Math.round((to - from) / (1000 * 60 * 60 * 24));
}

export function isSundayDate(dateKey: string): boolean {
  return parseDateKey(dateKey).getDay() === 0;
}

export function formatReadableDate(dateKey: string): string {
  const dt = parseDateKey(dateKey);
  return dt.toLocaleDateString('en-IN', {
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
  const sleep = settings.sleepHours;
  const gym = settings.gymHours;
  const techCapHrs = (isSunday ? settings.techSundayCapMin : settings.techWeekdayCapMin) / 60;
  const plannedBlocksHrs = settings.block1Hours + settings.block2Hours + settings.block3Hours;
  const availableStudyHrs = Math.max(0, 24 - sleep - gym - techCapHrs);
  const bufferHrs = availableStudyHrs - plannedBlocksHrs;
  const lowStudyWarning = availableStudyHrs < 7;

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

export function computeDayTotals(log: DailyLog) {
  const block1Min = log.blocks.block1.minutesLogged;
  const block2Min = log.blocks.block2.minutesLogged;
  const block3Min = log.blocks.block3.minutesLogged;
  const gymMin = log.blocks.gym.minutesLogged;

  const lectureMain12 = log.pwLectures
    .filter((l) => l.track === 'main12')
    .reduce((sum, l) => sum + l.durationMin, 0);
  const lectureBridge = log.pwLectures
    .filter((l) => l.track === 'bridgeOrBacklog')
    .reduce((sum, l) => sum + l.durationMin, 0);
  const lectureLang = log.pwLectures
    .filter((l) => l.track === 'langPe')
    .reduce((sum, l) => sum + l.durationMin, 0);

  const main12Min = block1Min + block2Min + log.extraStudyMinutes.main12 + lectureMain12;
  const bridgeMin = block3Min + log.extraStudyMinutes.bridgeOrBacklog + lectureBridge;
  const langPeMin = log.extraStudyMinutes.langPe + lectureLang;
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
  mvdTaskIds: string[]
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
  return studyBlocksDone >= 2 || computeDayTotals(log).totalStudyMin >= 120;
}

export function computeStreak(
  logs: Record<string, DailyLog>,
  anchorKey: string,
  mvdTaskIds: string[]
): number {
  let count = 0;
  let cursor = anchorKey;

  // If today isn't done yet, check starting from yesterday so active streaks don't vanish mid-day
  if (!isDayStreakComplete(logs[cursor], mvdTaskIds)) {
    cursor = shiftDateKey(cursor, -1);
  }

  for (let i = 0; i < 365; i++) {
    if (isDayStreakComplete(logs[cursor], mvdTaskIds)) {
      count += 1;
      cursor = shiftDateKey(cursor, -1);
    } else {
      break;
    }
  }
  return count;
}

export function loadState(): StudyOSState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultState();
    const parsed = JSON.parse(raw);
    if (isValidState(parsed)) {
      return mergeMissingSettings(parsed);
    }
    return createDefaultState();
  } catch {
    return createDefaultState();
  }
}

export function saveState(state: StudyOSState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors gracefully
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

function mergeMissingSettings(parsed: StudyOSState): StudyOSState {
  const def = createDefaultState();
  const parsedWs = parsed.settings?.workspace;
  return {
    ...def,
    ...parsed,
    version: STATE_VERSION,
    settings: {
      ...def.settings,
      ...parsed.settings,
      theme: parsed.settings?.designPreset
        ? normalizeThemeId(parsed.settings?.theme)
        : 'cyan',
      designPreset: 'hud-v1',
      examDates: {
        ...def.settings.examDates,
        ...(parsed.settings?.examDates || {}),
      },
      mvdTasks:
        Array.isArray(parsed.settings?.mvdTasks) && parsed.settings.mvdTasks.length > 0
          ? parsed.settings.mvdTasks
          : def.settings.mvdTasks,
      phaseCards:
        Array.isArray(parsed.settings?.phaseCards) &&
        parsed.settings.phaseCards.length === 3
          ? parsed.settings.phaseCards
          : def.settings.phaseCards,
      examCards:
        Array.isArray(parsed.settings?.examCards) &&
        parsed.settings.examCards.length === 3
          ? parsed.settings.examCards
          : def.settings.examCards,
      workspace: {
        ...def.settings.workspace,
        ...(parsedWs || {}),
        appName:
          parsedWs?.appName && parsedWs.appName !== 'Sthira Desk'
            ? parsedWs.appName
            : 'My own Registery',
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
    phase3Milestones:
      Array.isArray(parsed.phase3Milestones) && parsed.phase3Milestones.length > 0
        ? parsed.phase3Milestones
        : def.phase3Milestones,
    customGrillCards: Array.isArray(parsed.customGrillCards)
      ? parsed.customGrillCards
      : [],
  };
}

export function exportStateAsJson(state: StudyOSState): void {
  const blob = new Blob([JSON.stringify(state, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `sthira-desk-backup-${getTodayKey()}.json`;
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
