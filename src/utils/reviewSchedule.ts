/**
 * Spaced-review scheduling for error-log entries and recall cards.
 *
 * Intervals grow 1 → 3 → 7 → 14 days. Passing the final (14-day) review
 * marks the item mastered; missing any review restarts the ladder so the
 * item comes back tomorrow. All dates are local YYYY-MM-DD keys.
 */

export const REVIEW_INTERVALS_DAYS = [1, 3, 7, 14] as const;

export interface ReviewScheduleFields {
  /** Index into REVIEW_INTERVALS_DAYS for the next scheduled review. */
  reviewStage?: number;
  /** YYYY-MM-DD the next review is due. */
  reviewDueDate?: string;
  /** YYYY-MM-DD the item was last reviewed. */
  lastReviewedAt?: string;
  reviewCount?: number;
}

export interface ReviewAdvanceResult extends Required<ReviewScheduleFields> {
  /** True when the final interval was passed. */
  mastered: boolean;
  /** Days until the next review. */
  intervalDays: number;
}

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isDateKey(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_KEY_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(y, m - 1, d, 12, 0, 0, 0);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

export function shiftDateKeyPure(dateKey: string, deltaDays: number): string {
  const base = isDateKey(dateKey) ? dateKey : todayKeyPure();
  const [y, m, d] = base.split('-').map(Number);
  const dt = new Date(y, m - 1, d, 12, 0, 0, 0);
  dt.setDate(dt.getDate() + deltaDays);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function todayKeyPure(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Whole days from `fromKey` to `toKey` (negative when toKey is earlier). */
export function daysBetweenKeys(fromKey: string, toKey: string): number | null {
  if (!isDateKey(fromKey) || !isDateKey(toKey)) return null;
  const [fy, fm, fd] = fromKey.split('-').map(Number);
  const [ty, tm, td] = toKey.split('-').map(Number);
  const from = Date.UTC(fy, fm - 1, fd);
  const to = Date.UTC(ty, tm - 1, td);
  return Math.round((to - from) / 86_400_000);
}

export function clampReviewStage(stage: unknown): number {
  if (typeof stage !== 'number' || !Number.isFinite(stage)) return 0;
  return Math.max(0, Math.min(REVIEW_INTERVALS_DAYS.length - 1, Math.floor(stage)));
}

/** Schedule for a brand-new item: first recall tomorrow. */
export function initialReviewSchedule(fromDateKey: string): Required<ReviewScheduleFields> {
  const from = isDateKey(fromDateKey) ? fromDateKey : todayKeyPure();
  return {
    reviewStage: 0,
    reviewDueDate: shiftDateKeyPure(from, REVIEW_INTERVALS_DAYS[0]),
    lastReviewedAt: from,
    reviewCount: 0,
  };
}

/**
 * Normalize possibly-legacy review fields. Items that predate scheduling
 * get a due date derived from their creation date (errors) or today
 * (cards, which have no creation date), so nothing is silently dropped.
 */
export function normalizeReviewFields(
  input: ReviewScheduleFields | undefined | null,
  fallbackFromDateKey: string,
  options: { dueImmediatelyIfLegacy?: boolean } = {}
): Required<ReviewScheduleFields> {
  const fallback = isDateKey(fallbackFromDateKey) ? fallbackFromDateKey : todayKeyPure();
  const stage = clampReviewStage(input?.reviewStage);
  const hasDue = isDateKey(input?.reviewDueDate);
  return {
    reviewStage: stage,
    reviewDueDate: hasDue
      ? (input!.reviewDueDate as string)
      : options.dueImmediatelyIfLegacy
        ? fallback
        : shiftDateKeyPure(fallback, REVIEW_INTERVALS_DAYS[stage]),
    lastReviewedAt: isDateKey(input?.lastReviewedAt)
      ? (input!.lastReviewedAt as string)
      : fallback,
    reviewCount:
      typeof input?.reviewCount === 'number' && Number.isFinite(input.reviewCount)
        ? Math.max(0, Math.floor(input.reviewCount))
        : 0,
  };
}

export function isReviewDue(
  fields: ReviewScheduleFields | undefined | null,
  todayKey: string
): boolean {
  if (!isDateKey(fields?.reviewDueDate) || !isDateKey(todayKey)) return false;
  return (daysBetweenKeys(fields!.reviewDueDate as string, todayKey) ?? -1) >= 0;
}

/** Human label: "Due today", "Overdue by 3d", "Due in 5d". */
export function reviewDueLabel(
  fields: ReviewScheduleFields | undefined | null,
  todayKey: string
): string {
  if (!isDateKey(fields?.reviewDueDate)) return 'Not scheduled';
  const diff = daysBetweenKeys(todayKey, fields!.reviewDueDate as string);
  if (diff === null) return 'Not scheduled';
  if (diff < 0) return `Overdue by ${Math.abs(diff)}d`;
  if (diff === 0) return 'Due today';
  if (diff === 1) return 'Due tomorrow';
  return `Due in ${diff}d`;
}

/**
 * Advance the ladder after a review.
 * Pass: move to the next interval (1→3→7→14); passing at 14d = mastered.
 * Miss: restart at 1 day so the item returns tomorrow.
 */
export function advanceReview(
  current: ReviewScheduleFields | undefined | null,
  todayKey: string,
  passed: boolean
): ReviewAdvanceResult {
  const today = isDateKey(todayKey) ? todayKey : todayKeyPure();
  const stage = clampReviewStage(current?.reviewStage);
  const reviewCount =
    (typeof current?.reviewCount === 'number' && Number.isFinite(current.reviewCount)
      ? Math.max(0, Math.floor(current.reviewCount))
      : 0) + 1;

  if (!passed) {
    return {
      reviewStage: 0,
      reviewDueDate: shiftDateKeyPure(today, REVIEW_INTERVALS_DAYS[0]),
      lastReviewedAt: today,
      reviewCount,
      mastered: false,
      intervalDays: REVIEW_INTERVALS_DAYS[0],
    };
  }

  const mastered = stage >= REVIEW_INTERVALS_DAYS.length - 1;
  const nextStage = mastered ? stage : stage + 1;
  const intervalDays = REVIEW_INTERVALS_DAYS[nextStage];
  return {
    reviewStage: nextStage,
    reviewDueDate: shiftDateKeyPure(today, intervalDays),
    lastReviewedAt: today,
    reviewCount,
    mastered,
    intervalDays,
  };
}
