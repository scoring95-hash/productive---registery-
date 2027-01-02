import type {
  ChapterItem,
  ErrorLogEntry,
  ExamRevisionSettings,
  ScheduledDayTask,
  StudyOSState,
} from '../types/study';
import { daysBetweenKeys, isDateKey } from './reviewSchedule';

export const DEFAULT_EXAM_REVISION_SETTINGS: ExamRevisionSettings = {
  enabled: true,
  exams: [
    { id: 'jeeMain', name: 'JEE Main', date: '2027-01-20' },
    { id: 'cbseBoards', name: 'CBSE Boards', date: '2027-02-16' },
  ],
  dailyRevisionMinutes: 90,
  dailyChapterTarget: 2,
  errorReviewEnabled: true,
  dailyErrorReviewCount: 5,
  errorReviewDueOnly: true,
};

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(min, Math.min(max, Math.round(value)))
    : fallback;
}

function cleanName(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim()
    ? value.trim().slice(0, 60)
    : fallback;
}

/**
 * Backward-compatible settings reader. Older saved workspaces have no
 * examRevision object and receive the JEE/CBSE defaults; malformed values
 * are clamped or replaced instead of breaking the Overview.
 */
export function normalizeExamRevisionSettings(
  input: Partial<ExamRevisionSettings> | undefined | null
): ExamRevisionSettings {
  const exams = DEFAULT_EXAM_REVISION_SETTINGS.exams.map((fallback) => {
    const saved = Array.isArray(input?.exams)
      ? input.exams.find((exam) => exam?.id === fallback.id)
      : undefined;
    return {
      id: fallback.id,
      name: cleanName(saved?.name, fallback.name),
      date: isDateKey(saved?.date) ? saved.date : fallback.date,
    };
  });

  return {
    enabled: input?.enabled !== false,
    exams,
    dailyRevisionMinutes: clampInt(
      input?.dailyRevisionMinutes,
      DEFAULT_EXAM_REVISION_SETTINGS.dailyRevisionMinutes,
      15,
      480
    ),
    dailyChapterTarget: clampInt(
      input?.dailyChapterTarget,
      DEFAULT_EXAM_REVISION_SETTINGS.dailyChapterTarget,
      1,
      10
    ),
    errorReviewEnabled: input?.errorReviewEnabled !== false,
    dailyErrorReviewCount: clampInt(
      input?.dailyErrorReviewCount,
      DEFAULT_EXAM_REVISION_SETTINGS.dailyErrorReviewCount,
      1,
      30
    ),
    errorReviewDueOnly: input?.errorReviewDueOnly !== false,
  };
}

export interface ExamCountdownItem {
  id: 'jeeMain' | 'cbseBoards';
  name: string;
  date: string;
  daysLeft: number;
  label: string;
}

export interface ExamRevisionPlan {
  settings: ExamRevisionSettings;
  countdowns: ExamCountdownItem[];
  nearest: ExamCountdownItem | null;
  phaseLabel: string;
  loggedRevisionMinutes: number;
  reviewedErrorsToday: number;
  errorQueue: ErrorLogEntry[];
  openErrorCount: number;
  dueErrorCount: number;
  chapterPriorities: ChapterItem[];
  scheduledTargetCount: number;
  completedScheduledTargetCount: number;
}

function countdownLabel(daysLeft: number): string {
  if (daysLeft < 0) return `${Math.abs(daysLeft)}d ago`;
  if (daysLeft === 0) return 'Starts today';
  if (daysLeft === 1) return '1 day left';
  return `${daysLeft} days left`;
}

function chapterRank(chapter: ChapterItem): number {
  const statusRank =
    chapter.status === 'Priority Pending'
      ? 0
      : chapter.status === 'Needs Practice'
        ? 1
        : chapter.status === 'Backlog'
          ? 2
          : 3;
  return statusRank * 10 + (chapter.highRoi ? 0 : 1);
}

export function getExamRevisionPlan(
  state: StudyOSState,
  todayKey: string
): ExamRevisionPlan {
  const settings = normalizeExamRevisionSettings(state.settings.examRevision);
  const countdowns = settings.exams.map((exam) => {
    const daysLeft = daysBetweenKeys(todayKey, exam.date) ?? 0;
    return { ...exam, daysLeft, label: countdownLabel(daysLeft) };
  });
  const nearest =
    countdowns
      .filter((exam) => exam.daysLeft >= 0)
      .sort((a, b) => a.daysLeft - b.daysLeft)[0] ?? null;

  const todayLog = state.dailyLogs?.[todayKey];
  const loggedRevisionMinutes = todayLog
    ? Object.values(todayLog.blocks ?? {}).reduce(
        (sum, block) =>
          sum +
          (typeof block?.minutesLogged === 'number' && Number.isFinite(block.minutesLogged)
            ? Math.max(0, block.minutesLogged)
            : 0),
        0
      )
    : 0;

  const openErrors = (state.errorLog ?? []).filter((entry) => entry.status === 'Revisit');
  const dueErrors = openErrors.filter(
    (entry) => !isDateKey(entry.reviewDueDate) || entry.reviewDueDate <= todayKey
  );
  const queueSource = settings.errorReviewDueOnly ? dueErrors : openErrors;
  const errorQueue = [...queueSource]
    .sort((a, b) => {
      const aDue = isDateKey(a.reviewDueDate) ? a.reviewDueDate : '9999-12-31';
      const bDue = isDateKey(b.reviewDueDate) ? b.reviewDueDate : '9999-12-31';
      return aDue.localeCompare(bDue) || b.date.localeCompare(a.date);
    })
    .slice(0, settings.dailyErrorReviewCount);

  const chapterPriorities = [...(state.chapters ?? [])]
    .filter((chapter) => chapter.status !== 'Done')
    .sort((a, b) => chapterRank(a) - chapterRank(b) || a.title.localeCompare(b.title))
    .slice(0, settings.dailyChapterTarget);

  const scheduledTargets = (state.scheduledTasks ?? []).filter(
    (task) => task.date === todayKey && task.title.startsWith('Exam revision:')
  );

  return {
    settings,
    countdowns,
    nearest,
    phaseLabel: nearest
      ? nearest.daysLeft <= 7
        ? 'Final-week pressure: timed work, error closure, no passive rereading.'
        : nearest.daysLeft <= 21
          ? 'Revision pressure is on: finish the targets before adding new material.'
          : 'Build the lead now: daily revision keeps the countdown honest.'
      : 'Both countdowns have passed. Edit the dates to start the next exam cycle.',
    loggedRevisionMinutes,
    reviewedErrorsToday: (state.errorLog ?? []).filter(
      (entry) => entry.lastReviewedAt === todayKey && (entry.reviewCount ?? 0) > 0
    ).length,
    errorQueue,
    openErrorCount: openErrors.length,
    dueErrorCount: dueErrors.length,
    chapterPriorities,
    scheduledTargetCount: scheduledTargets.length,
    completedScheduledTargetCount: scheduledTargets.filter((task) => task.done).length,
  };
}

export function buildExamRevisionTasks(
  plan: ExamRevisionPlan,
  todayKey: string,
  existingTasks: ScheduledDayTask[] = []
): Array<Omit<ScheduledDayTask, 'id'>> {
  const existingTitles = new Set(
    existingTasks
      .filter((task) => task.date === todayKey)
      .map((task) => task.title.trim().toLowerCase())
  );
  const examName = plan.nearest?.name ?? plan.countdowns[0]?.name ?? 'Exam';
  const candidates: Array<Omit<ScheduledDayTask, 'id'>> = [
    {
      date: todayKey,
      slot: 'Revision',
      title: `Exam revision: ${plan.settings.dailyRevisionMinutes} min timed ${examName} revision`,
      hours: plan.settings.dailyRevisionMinutes / 60,
      done: false,
    },
  ];

  if (plan.settings.errorReviewEnabled) {
    candidates.push({
      date: todayKey,
      slot: 'Revision',
      title: `Exam revision: re-solve ${plan.settings.dailyErrorReviewCount} error-log items without looking`,
      done: false,
    });
  }

  const chapters =
    plan.chapterPriorities.length > 0
      ? plan.chapterPriorities
      : Array.from({ length: plan.settings.dailyChapterTarget }, (_, index) => ({
          id: `generic-${index}`,
          title: `priority chapter ${index + 1}`,
          subject: 'Revision',
        }));
  for (const chapter of chapters) {
    candidates.push({
      date: todayKey,
      slot: 'Revision',
      title: `Exam revision: close ${chapter.subject} · ${chapter.title} with questions`,
      done: false,
    });
  }

  return candidates.filter(
    (task) => !existingTitles.has(task.title.trim().toLowerCase())
  );
}
