import { ChapterStatus, StudyOSState } from '../types/study';
import {
  daysBetweenKeys,
  isDateKey,
  shiftDateKeyPure,
  todayKeyPure,
} from './reviewSchedule';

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

function safeMinutes(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : 0;
}

function labelKey(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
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
  if (overlap?.targetHours) return Math.round(safeMinutes(overlap.targetHours) * 60);

  const blocks = state.settings.customBlocks?.filter((b) => !b.isRecovery);
  const dailyHours =
    blocks && blocks.length > 0
      ? blocks.reduce((sum, b) => sum + safeMinutes(b.targetHours), 0)
      : safeMinutes(state.settings.block1Hours) + safeMinutes(state.settings.block2Hours) + safeMinutes(state.settings.block3Hours);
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
  const configuredSubjectByKey = new Map(
    (state.settings.workspace.subjects ?? [])
      .filter(Boolean)
      .map((subject) => [labelKey(subject), subject.trim().replace(/\s+/g, ' ')])
  );
  const subjectStatFor = (rawSubject: string): SubjectWeekStat => {
    const key = labelKey(rawSubject) || 'general';
    const existing = subjectMap.get(key);
    if (existing) return existing;
    const created = {
      subject: configuredSubjectByKey.get(key) ?? (rawSubject.trim().replace(/\s+/g, ' ') || 'General'),
      minutes: 0,
      sessions: 0,
    };
    subjectMap.set(key, created);
    return created;
  };

  for (const key of weekKeys) {
    const log = state.dailyLogs[key];
    if (!log) continue;
    let dayMinutes = 0;
    for (const block of Object.values(log.blocks ?? {})) {
      dayMinutes += safeMinutes(block?.minutesLogged);
    }
    dayMinutes +=
      safeMinutes(log.extraStudyMinutes?.main12) +
      safeMinutes(log.extraStudyMinutes?.bridgeOrBacklog) +
      safeMinutes(log.extraStudyMinutes?.langPe);
    for (const lecture of log.pwLectures ?? []) {
      const lectureMinutes = safeMinutes(lecture.durationMin);
      dayMinutes += lectureMinutes;
      const stat = subjectStatFor(lecture.subject || 'General');
      stat.minutes += lectureMinutes;
      stat.sessions += 1;
    }
    // Block subjects count toward subject balance too.
    for (const block of Object.values(log.blocks ?? {})) {
      const subject = block?.subject?.trim();
      const minutes = safeMinutes(block?.minutesLogged);
      if (!subject || minutes === 0) continue;
      const stat = subjectStatFor(subject);
      stat.minutes += minutes;
      stat.sessions += 1;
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
  const configuredSubjects = [...configuredSubjectByKey.values()];
  const untouched = configuredSubjects.find((s) => !subjectMap.has(labelKey(s)));
  const weakestSubject: SubjectWeekStat | null = untouched
    ? { subject: untouched, minutes: 0, sessions: 0 }
    : subjectStats.length > 1
      ? subjectStats[subjectStats.length - 1]
      : null;

  const mistakeCounts = new Map<string, { type: string; count: number }>();
  for (const entry of state.errorLog) {
    if (entry.status !== 'Revisit') continue;
    const type = entry.mistakeType?.trim().replace(/\s+/g, ' ') || 'Other';
    const key = labelKey(type);
    const existing = mistakeCounts.get(key);
    if (existing) existing.count += 1;
    else mistakeCounts.set(key, { type, count: 1 });
  }
  const recurringMistakes = [...mistakeCounts.values()]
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

/* ------------------------------------------------------------------ */
/* Weekly review export (Markdown)                                     */
/* ------------------------------------------------------------------ */

function formatMinutes(minutes: number): string {
  const rounded = Math.max(0, Math.round(minutes));
  const hrs = Math.floor(rounded / 60);
  const mins = rounded % 60;
  if (hrs === 0) return `${mins}m`;
  if (mins === 0) return `${hrs}h`;
  return `${hrs}h ${mins}m`;
}

/**
 * User-entered labels (subjects, mistake types) go into the export as
 * plain text: collapse whitespace so a label cannot inject headings or
 * list items, and escape the Markdown control characters that remain.
 */
function markdownText(value: string): string {
  return value
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/([\\`*_[\]#|])/g, '\\$1')
    .replace(/^>/, '\\>');
}

export function weeklyReviewMarkdownFilename(review: WeeklyReview): string {
  return `weekly-review-${review.weekStart}-to-${review.weekEnd}.md`;
}

/**
 * Markdown summary of a weekly review, built only from the real
 * aggregated state in `review` — nothing is estimated or invented.
 */
export function formatWeeklyReviewMarkdown(review: WeeklyReview): string {
  const lines: string[] = [
    '# Weekly review',
    '',
    `**Week:** ${review.weekStart} to ${review.weekEnd}`,
    '',
    '## Summary',
    '',
    review.completionPct !== null
      ? `- Focus time: ${formatMinutes(review.completedMinutes)} of ${formatMinutes(review.plannedMinutes)} planned (${review.completionPct}%)`
      : `- Focus time: ${formatMinutes(review.completedMinutes)} (no planned target set)`,
    `- Active days: ${review.activeDays}/7`,
    review.tasksTotal > 0
      ? `- Tasks done: ${review.tasksDone}/${review.tasksTotal}`
      : '- Tasks done: no tasks were scheduled this week',
  ];

  if (review.goalsTotal > 0) {
    lines.push(`- Goals done: ${review.goalsDone}/${review.goalsTotal}`);
  }
  lines.push(
    review.strongestSubject
      ? `- Strongest subject: ${markdownText(review.strongestSubject.subject)} (${formatMinutes(review.strongestSubject.minutes)})`
      : '- Strongest subject: none yet — no sessions logged this week',
    review.weakestSubject
      ? `- Needs attention: ${markdownText(review.weakestSubject.subject)} (${formatMinutes(review.weakestSubject.minutes)})`
      : '- Needs attention: nothing stands out this week',
    `- Open error reviews: ${review.openErrors}` +
      (review.resolvedThisWeek > 0
        ? ` (${review.resolvedThisWeek} resolved this week)`
        : ''),
    '',
    '## One adjustment',
    '',
    markdownText(review.recommendation),
    '',
    '## Time by subject',
    ''
  );

  if (review.subjectStats.length === 0) {
    lines.push('No sessions logged this week yet.');
  } else {
    for (const stat of review.subjectStats) {
      lines.push(
        `- ${markdownText(stat.subject)}: ${formatMinutes(stat.minutes)} (${stat.sessions} session${stat.sessions === 1 ? '' : 's'})`
      );
    }
  }

  lines.push('', '## Recurring mistakes', '');
  if (review.recurringMistakes.length === 0) {
    lines.push('No open mistake patterns.');
  } else {
    for (const mistake of review.recurringMistakes) {
      lines.push(`- ${markdownText(mistake.type)}: ${mistake.count} open`);
    }
  }

  lines.push('', '---', '', 'Exported from Productive Registry.', '');
  return lines.join('\n');
}

/* ------------------------------------------------------------------ */
/* Exam countdown, syllabus risk, and revision priority                */
/* ------------------------------------------------------------------ */

export interface ExamCountdown {
  label: string;
  date: string; // YYYY-MM-DD
  daysLeft: number;
  kind: 'exam' | 'test';
  /** Exam-card note or scheduled-test scope, when recorded. */
  detail?: string;
}

export interface ChapterRisk {
  chapterId: string;
  title: string;
  subject: string;
  status: ChapterStatus;
  reasons: string[];
  dueReviews: number;
  openErrors: number;
  score: number;
}

export interface RevisionPriority {
  /** Chapter id when the item matches a syllabus chapter, else null. */
  chapterId: string | null;
  title: string;
  subject: string;
  status: ChapterStatus | null;
  reasons: string[];
  dueReviews: number;
  openErrors: number;
  score: number;
}

export interface ExamReadiness {
  /** Nearest upcoming exam/test date in state, or null when none exists. */
  nearest: ExamCountdown | null;
  /** How many upcoming exam/test dates exist in total. */
  upcomingCount: number;
  chaptersAtRisk: ChapterRisk[];
  revisionPriorities: RevisionPriority[];
  pendingChapters: number;
  totalChapters: number;
  /** Error-log + recall-card reviews due on or before today. */
  dueReviews: number;
  openErrors: number;
}

const MAX_RISK_ITEMS = 5;
const MAX_REVISION_ITEMS = 5;

function chapterKey(subject: string, title: string): string {
  return `${subject.trim().toLowerCase()}::${title.trim().replace(/\s+/g, ' ').toLowerCase()}`;
}

interface ReviewAggregate {
  subject: string;
  title: string;
  dueReviews: number;
  openErrors: number;
}

/**
 * Nearest exam/test countdown plus the chapters most at risk before it
 * and the highest-value revision targets. Everything is derived from
 * recorded state — exam cards, scheduled tests, chapter statuses,
 * open error-log entries, and due spaced reviews. When no upcoming
 * exam/test date exists, `nearest` is null and the UI should say so
 * instead of inventing a countdown.
 */
export function buildExamReadiness(state: StudyOSState, todayKey: string): ExamReadiness {
  const today = isDateKey(todayKey) ? todayKey : todayKeyPure();

  const candidates: ExamCountdown[] = [];
  for (const card of state.settings.examCards ?? []) {
    const date = state.settings.examDates?.[card.id];
    if (!isDateKey(date)) continue;
    const daysLeft = daysBetweenKeys(today, date);
    if (daysLeft === null || daysLeft < 0) continue;
    candidates.push({
      label: card.label?.trim() || 'Exam',
      date,
      daysLeft,
      kind: 'exam',
      detail: card.note?.trim() || undefined,
    });
  }
  for (const test of state.tests ?? []) {
    if (test.status !== 'Upcoming' || !isDateKey(test.scheduledDate)) continue;
    const daysLeft = daysBetweenKeys(today, test.scheduledDate);
    if (daysLeft === null || daysLeft < 0) continue;
    candidates.push({
      label: test.title?.trim() || 'Scheduled test',
      date: test.scheduledDate,
      daysLeft,
      kind: 'test',
      detail: test.scope?.trim() || undefined,
    });
  }
  candidates.sort(
    (a, b) =>
      a.daysLeft - b.daysLeft ||
      (a.kind === b.kind ? a.label.localeCompare(b.label) : a.kind === 'exam' ? -1 : 1)
  );

  // Aggregate open errors and due reviews by subject + chapter. Error-log
  // chapter names are free text, so an aggregate may not match a syllabus
  // chapter exactly; it still counts toward totals and revision priority.
  const aggregates = new Map<string, ReviewAggregate>();
  const aggregateFor = (subject: string, title: string): ReviewAggregate => {
    const key = chapterKey(subject, title);
    const existing = aggregates.get(key);
    if (existing) return existing;
    const created: ReviewAggregate = {
      subject: subject.trim() || 'General',
      title: title.trim() || 'Untitled',
      dueReviews: 0,
      openErrors: 0,
    };
    aggregates.set(key, created);
    return created;
  };

  let dueReviews = 0;
  let openErrors = 0;
  for (const entry of state.errorLog ?? []) {
    if (entry.status !== 'Revisit') continue;
    openErrors += 1;
    const aggregate = aggregateFor(entry.subject, entry.chapter);
    aggregate.openErrors += 1;
    if (isDateKey(entry.reviewDueDate) && entry.reviewDueDate <= today) {
      dueReviews += 1;
      aggregate.dueReviews += 1;
    }
  }
  for (const card of state.customGrillCards ?? []) {
    if (!isDateKey(card.reviewDueDate) || card.reviewDueDate > today) continue;
    dueReviews += 1;
    aggregateFor(card.subject, card.chapter).dueReviews += 1;
  }

  const chapters = state.chapters ?? [];
  const chapterByKey = new Map(chapters.map((c) => [chapterKey(c.subject, c.title), c]));

  const statusScore: Record<ChapterStatus, number> = {
    'Priority Pending': 40,
    Backlog: 30,
    'Needs Practice': 25,
    Done: 0,
  };

  const chaptersAtRisk: ChapterRisk[] = chapters
    .filter((chapter) => chapter.status !== 'Done')
    .map((chapter) => {
      const aggregate = aggregates.get(chapterKey(chapter.subject, chapter.title));
      const chapterDue = aggregate?.dueReviews ?? 0;
      const chapterOpen = aggregate?.openErrors ?? 0;
      const reasons: string[] = [chapter.status];
      let score = statusScore[chapter.status];

      if (chapterDue > 0) {
        reasons.push(`${chapterDue} review${chapterDue === 1 ? '' : 's'} due`);
        score += Math.min(45, chapterDue * 15);
      }
      if (chapterOpen > 0) {
        reasons.push(`${chapterOpen} open error${chapterOpen === 1 ? '' : 's'}`);
        score += Math.min(32, chapterOpen * 8);
      }
      if (chapter.highRoi) {
        reasons.push('High ROI');
        score += 10;
      }
      if (chapter.planGroup === 'core') {
        reasons.push('Core plan');
        score += 10;
      } else if (chapter.planGroup === 'deferred') {
        reasons.push('Deferred plan');
        score -= 10;
      }
      if (typeof chapter.totalUnits === 'number' && chapter.totalUnits > 0) {
        const doneUnits = Math.min(
          chapter.totalUnits,
          Math.max(0, chapter.completedUnits ?? 0)
        );
        const remaining = chapter.totalUnits - doneUnits;
        if (remaining > 0) {
          reasons.push(`${remaining}/${chapter.totalUnits} units left`);
          score += Math.round((remaining / chapter.totalUnits) * 10);
        }
      }
      if (chapter.timeBox && isDateKey(chapter.timeBox.startDate)) {
        const elapsed = daysBetweenKeys(chapter.timeBox.startDate, today) ?? 0;
        const daysLeft = chapter.timeBox.daysBudget - Math.max(0, elapsed);
        if (daysLeft < 0) {
          reasons.push(`Time-box overdue by ${Math.abs(daysLeft)}d`);
          score += 20;
        } else if (daysLeft <= 2) {
          reasons.push(`Time-box ends in ${daysLeft}d`);
          score += 8;
        }
      }

      return {
        chapterId: chapter.id,
        title: chapter.title,
        subject: chapter.subject,
        status: chapter.status,
        reasons,
        dueReviews: chapterDue,
        openErrors: chapterOpen,
        score,
      };
    })
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.dueReviews - a.dueReviews ||
        b.openErrors - a.openErrors ||
        a.title.localeCompare(b.title)
    )
    .slice(0, MAX_RISK_ITEMS);

  // Revision priority: anything with a due review or open error (including
  // chapters already marked Done), plus chapters flagged Needs Practice.
  const revisionByKey = new Map<string, RevisionPriority>();
  for (const [key, aggregate] of aggregates) {
    if (aggregate.dueReviews === 0 && aggregate.openErrors === 0) continue;
    const chapter = chapterByKey.get(key);
    const reasons: string[] = [];
    if (aggregate.dueReviews > 0) {
      reasons.push(
        `${aggregate.dueReviews} review${aggregate.dueReviews === 1 ? '' : 's'} due`
      );
    }
    if (aggregate.openErrors > 0) {
      reasons.push(
        `${aggregate.openErrors} open error${aggregate.openErrors === 1 ? '' : 's'}`
      );
    }
    if (chapter?.status === 'Needs Practice') reasons.push('Needs practice');
    if (chapter?.highRoi) reasons.push('High ROI');
    revisionByKey.set(key, {
      chapterId: chapter?.id ?? null,
      title: chapter?.title ?? aggregate.title,
      subject: chapter?.subject ?? aggregate.subject,
      status: chapter?.status ?? null,
      reasons,
      dueReviews: aggregate.dueReviews,
      openErrors: aggregate.openErrors,
      score:
        Math.min(60, aggregate.dueReviews * 20) +
        Math.min(40, aggregate.openErrors * 10) +
        (chapter?.status === 'Needs Practice' ? 15 : 0) +
        (chapter?.highRoi ? 10 : 0),
    });
  }
  for (const chapter of chapters) {
    if (chapter.status !== 'Needs Practice') continue;
    const key = chapterKey(chapter.subject, chapter.title);
    if (revisionByKey.has(key)) continue;
    revisionByKey.set(key, {
      chapterId: chapter.id,
      title: chapter.title,
      subject: chapter.subject,
      status: chapter.status,
      reasons: chapter.highRoi ? ['Needs practice', 'High ROI'] : ['Needs practice'],
      dueReviews: 0,
      openErrors: 0,
      score: 15 + (chapter.highRoi ? 10 : 0),
    });
  }
  const revisionPriorities = [...revisionByKey.values()]
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.dueReviews - a.dueReviews ||
        b.openErrors - a.openErrors ||
        a.title.localeCompare(b.title)
    )
    .slice(0, MAX_REVISION_ITEMS);

  return {
    nearest: candidates[0] ?? null,
    upcomingCount: candidates.length,
    chaptersAtRisk,
    revisionPriorities,
    pendingChapters: chapters.filter((c) => c.status !== 'Done').length,
    totalChapters: chapters.length,
    dueReviews,
    openErrors,
  };
}
