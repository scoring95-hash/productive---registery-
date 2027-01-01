import { StudyOSState } from '../types/study';
import { daysBetweenKeys, isDateKey, shiftDateKeyPure } from './reviewSchedule';

export interface SubjectWeekStat {
  subject: string;
  minutes: number;
  sessions: number;
}

export interface WeeklyReview {
  weekStart: string;
  weekEnd: string;
  plannedMinutes: number;
  completedMinutes: number;
  completionPct: number | null;
  activeDays: number;
  tasksDone: number;
  tasksTotal: number;
  goalsDone: number;
  goalsTotal: number;
  strongestSubject: SubjectWeekStat | null;
  weakestSubject: SubjectWeekStat | null;
  subjectStats: SubjectWeekStat[];
  recurringMistakes: Array<{ type: string; count: number }>;
  openErrors: number;
  resolvedThisWeek: number;
  /** One calm, concrete adjustment for next week. */
  recommendation: string;
}

/** Monday-start week containing dateKey. */
export function weekStartKey(dateKey: string): string {
  const base = isDateKey(dateKey) ? dateKey : shiftDateKeyPure(dateKey, 0);
  const [y, m, d] = base.split('-').map(Number);
  const dt = new Date(y, m - 1, d, 12, 0, 0, 0);
  const day = dt.getDay(); // 0 Sun .. 6 Sat
  const diffToMonday = day === 0 ? -6 : 1 - day;
  return shiftDateKeyPure(base, diffToMonday);
}

function plannedMinutesForWeek(state: StudyOSState, weekKeys: string[]): number {
  // Prefer an explicit weekly plan target when one overlaps this week.
  const overlap = (state.weeklyPlans ?? []).find(
    (w) =>
      typeof w.targetHours === 'number' &&
      w.targetHours > 0 &&
      (!w.startDate || w.startDate <= weekKeys[6]) &&
      (!w.endDate || w.endDate >= weekKeys[0])
  );
  if (overlap?.targetHours) return Math.round(overlap.targetHours * 60);

  const blocks = state.settings.customBlocks?.filter((b) => !b.isRecovery);
  const dailyHours =
    blocks && blocks.length > 0
      ? blocks.reduce((sum, b) => sum + (b.targetHours || 0), 0)
      : state.settings.block1Hours + state.settings.block2Hours + state.settings.block3Hours;
  // Six planned days keeps one buffer/rest day, matching the app's weekly target.
  return Math.round(dailyHours * 60 * 6);
}

export function buildWeeklyReview(state: StudyOSState, anchorDateKey: string): WeeklyReview {
  const weekStart = weekStartKey(anchorDateKey);
  const weekKeys = Array.from({ length: 7 }, (_, i) => shiftDateKeyPure(weekStart, i));
  const weekEnd = weekKeys[6];
  const inWeek = (dateKey?: string) =>
    Boolean(dateKey && isDateKey(dateKey) && dateKey >= weekStart && dateKey <= weekEnd);

  let completedMinutes = 0;
  let activeDays = 0;
  const subjectMap = new Map<string, SubjectWeekStat>();

  for (const key of weekKeys) {
    const log = state.dailyLogs[key];
    if (!log) continue;
    let dayMinutes = 0;
    for (const block of Object.values(log.blocks ?? {})) {
      dayMinutes += Math.max(0, block?.minutesLogged || 0);
    }
    dayMinutes +=
      Math.max(0, log.extraStudyMinutes?.main12 || 0) +
      Math.max(0, log.extraStudyMinutes?.bridgeOrBacklog || 0) +
      Math.max(0, log.extraStudyMinutes?.langPe || 0);
    for (const lecture of log.pwLectures ?? []) {
      dayMinutes += Math.max(0, lecture.durationMin || 0);
      const subject = lecture.subject?.trim() || 'General';
      const stat = subjectMap.get(subject) ?? { subject, minutes: 0, sessions: 0 };
      stat.minutes += Math.max(0, lecture.durationMin || 0);
      stat.sessions += 1;
      subjectMap.set(subject, stat);
    }
    // Block subjects count toward subject balance too.
    for (const block of Object.values(log.blocks ?? {})) {
      const subject = block?.subject?.trim();
      const minutes = Math.max(0, block?.minutesLogged || 0);
      if (!subject || minutes === 0) continue;
      const stat = subjectMap.get(subject) ?? { subject, minutes: 0, sessions: 0 };
      stat.minutes += minutes;
      stat.sessions += 1;
      subjectMap.set(subject, stat);
    }
    completedMinutes += dayMinutes;
    if (dayMinutes > 0) activeDays += 1;
  }

  const plannedMinutes = plannedMinutesForWeek(state, weekKeys);
  const completionPct =
    plannedMinutes > 0 ? Math.min(100, Math.round((completedMinutes / plannedMinutes) * 100)) : null;

  const weekTasks = (state.scheduledTasks ?? []).filter((t) => inWeek(t.date) && !t.isRest);
  const weekGoals = (state.goals ?? []).filter(
    (g) => g.horizon === 'weekly' || inWeek(g.dueDate)
  );

  const subjectStats = [...subjectMap.values()].sort((a, b) => b.minutes - a.minutes);
  const configuredSubjects = state.settings.workspace.subjects.filter(Boolean);
  const untouched = configuredSubjects.find((s) => !subjectMap.has(s));
  const weakestSubject: SubjectWeekStat | null = untouched
    ? { subject: untouched, minutes: 0, sessions: 0 }
    : subjectStats.length > 1
      ? subjectStats[subjectStats.length - 1]
      : null;

  const mistakeCounts = new Map<string, number>();
  for (const entry of state.errorLog) {
    if (entry.status !== 'Revisit') continue;
    const type = entry.mistakeType?.trim() || 'Other';
    mistakeCounts.set(type, (mistakeCounts.get(type) ?? 0) + 1);
  }
  const recurringMistakes = [...mistakeCounts.entries()]
    .map(([type, count]) => ({ type, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 3);

  const openErrors = state.errorLog.filter((e) => e.status === 'Revisit').length;
  const resolvedThisWeek = state.errorLog.filter(
    (e) => e.status === 'Resolved' && inWeek(e.lastReviewedAt)
  ).length;

  let recommendation: string;
  if (completedMinutes === 0) {
    recommendation =
      'No focus logged yet. Start with one planned block next week and log it, then build from there.';
  } else if (completionPct !== null && completionPct >= 90) {
    recommendation =
      'You are at or near plan. Keep the same load next week and protect your rest day.';
  } else if (recurringMistakes[0] && recurringMistakes[0].count >= 3) {
    recommendation = `“${recurringMistakes[0].type}” mistakes keep recurring (${recurringMistakes[0].count} open). Add two short review sessions for that pattern next week.`;
  } else if (weakestSubject && weakestSubject.minutes === 0 && subjectStats.length > 0) {
    recommendation = `${weakestSubject.subject} got no time this week. Schedule a full focus block for it before adding anything new.`;
  } else if (completionPct !== null && completionPct < 50) {
    recommendation =
      'Completion was below plan. Consider moving missed work into your off days and making next week’s blocks more realistic.';
  } else {
    recommendation =
      'Steady week. Keep the rhythm and move one priority topic into your first block of the day.';
  }

  return {
    weekStart,
    weekEnd,
    plannedMinutes,
    completedMinutes,
    completionPct,
    activeDays,
    tasksDone: weekTasks.filter((t) => t.done).length,
    tasksTotal: weekTasks.length,
    goalsDone: weekGoals.filter((g) => g.done).length,
    goalsTotal: weekGoals.length,
    strongestSubject: subjectStats[0] ?? null,
    weakestSubject,
    subjectStats,
    recurringMistakes,
    openErrors,
    resolvedThisWeek,
    recommendation,
  };
}

/** Days since an ISO timestamp/date, or null when unknown. */
export function daysSince(iso: string | undefined | null, todayKey: string): number | null {
  if (!iso) return null;
  const datePart = iso.slice(0, 10);
  if (!isDateKey(datePart) || !isDateKey(todayKey)) return null;
  return daysBetweenKeys(datePart, todayKey);
}
