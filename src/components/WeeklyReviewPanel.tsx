import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import { useStudy } from '../context/StudyContext';
import {
  buildWeeklyReview,
  formatWeeklyReviewMarkdown,
  weeklyReviewMarkdownFilename,
} from '../utils/weeklyReview';
import { formatMinutesAsClock, formatReadableDate } from '../utils/storage';
import { PersonalAssistantButton } from './PersonalAssistantButton';
import { copyTextWithFallback, downloadTextFile } from './ai/shared';

/**
 * Weekly review: planned vs completed, subject balance, recurring
 * mistakes, and exactly one recommended adjustment. Detail is
 * progressively disclosed so Overview stays calm.
 */
export function WeeklyReviewPanel() {
  const { state, selectedDate, showToast } = useStudy();
  const review = useMemo(
    () => buildWeeklyReview(state, selectedDate),
    [state, selectedDate]
  );
  const markdown = useMemo(() => formatWeeklyReviewMarkdown(review), [review]);
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
    },
    []
  );

  const handleCopy = async () => {
    if (await copyTextWithFallback(markdown)) {
      setCopied(true);
      if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
      copiedTimer.current = window.setTimeout(() => setCopied(false), 2000);
      showToast('Weekly review copied as Markdown.', 'success');
    } else {
      showToast('Copy failed — use Download .md instead.', 'warning');
    }
  };

  const handleDownload = () => {
    // On native this opens the system share sheet (Save to Files / Drive);
    // on web it downloads the .md file directly.
    downloadTextFile(weeklyReviewMarkdownFilename(review), markdown);
    showToast('Weekly review .md export started.', 'success');
  };

  const stats: Array<{ label: string; value: string; detail?: string }> = [
    {
      label: 'Focus time',
      value: formatMinutesAsClock(review.completedMinutes),
      detail:
        review.completionPct !== null
          ? `${review.completionPct}% of ${formatMinutesAsClock(review.plannedMinutes)} planned`
          : undefined,
    },
    {
      label: 'Active days',
      value: `${review.activeDays}/7`,
      detail:
        review.tasksTotal > 0
          ? `${review.tasksDone}/${review.tasksTotal} tasks done`
          : undefined,
    },
    {
      label: 'Strongest',
      value: review.strongestSubject?.subject ?? '—',
      detail: review.strongestSubject
        ? formatMinutesAsClock(review.strongestSubject.minutes)
        : 'Log a session to see this',
    },
    {
      label: 'Needs attention',
      value: review.weakestSubject?.subject ?? '—',
      detail: review.weakestSubject
        ? review.weakestSubject.minutes === 0
          ? 'No time this week'
          : formatMinutesAsClock(review.weakestSubject.minutes)
        : 'Balanced so far',
    },
  ];

  return (
    <section aria-label="Weekly review" className="pr-panel px-5 py-5 sm:px-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="pr-heading-sm text-base font-bold text-ink">Weekly review</h2>
          <p className="mt-0.5 text-xs text-ink-muted">
            {formatReadableDate(review.weekStart)} – {formatReadableDate(review.weekEnd)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <PersonalAssistantButton
            label="Review my week"
            prompt={`Here is my weekly review: ${formatMinutesAsClock(review.completedMinutes)} completed of ${formatMinutesAsClock(review.plannedMinutes)} planned (${review.completionPct ?? '—'}%), ${review.activeDays} active days, strongest subject ${review.strongestSubject?.subject ?? 'none yet'}, needs attention ${review.weakestSubject?.subject ?? 'none'}, recurring mistakes: ${review.recurringMistakes.map((m) => `${m.type} (${m.count})`).join(', ') || 'none'}. Help me plan next week realistically, protecting rest.`}
          />
          <button
            type="button"
            onClick={() => void handleCopy()}
            aria-label="Copy weekly review as Markdown"
            className="pr-pill inline-flex min-h-[44px] items-center justify-center gap-1.5 border border-line bg-surface px-4 py-2 text-sm font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary cursor-pointer"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
            ) : (
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
          <button
            type="button"
            onClick={handleDownload}
            aria-label="Download weekly review as a Markdown file"
            className="pr-pill inline-flex min-h-[44px] items-center justify-center gap-1.5 border border-line bg-surface px-4 py-2 text-sm font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Download .md</span>
          </button>
        </div>
      </div>

      {review.completionPct !== null && (
        <div
          className="mt-4 h-2 overflow-hidden rounded-full bg-surface-muted"
          role="progressbar"
          aria-valuenow={review.completionPct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={`Weekly plan ${review.completionPct}% complete`}
        >
          <div
            className="h-full rounded-full bg-primary transition-[width] duration-500"
            style={{ width: `${review.completionPct}%` }}
          />
        </div>
      )}

      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-4 lg:grid-cols-4">
        {stats.map((stat) => (
          <div key={stat.label} className="min-w-0">
            <dt className="text-[11px] font-medium uppercase tracking-[0.07em] text-ink-muted">
              {stat.label}
            </dt>
            <dd className="mt-1 truncate text-lg font-semibold tabular-nums text-ink">
              {stat.value}
            </dd>
            {stat.detail && (
              <dd className="mt-0.5 truncate text-xs text-ink-secondary">{stat.detail}</dd>
            )}
          </div>
        ))}
      </dl>

      <p className="mt-4 rounded-2xl bg-surface-muted/60 px-4 py-3 text-sm leading-relaxed text-ink-secondary">
        <span className="font-semibold text-ink">One adjustment: </span>
        {review.recommendation}
      </p>

      {(review.recurringMistakes.length > 0 || review.subjectStats.length > 0 || review.openErrors > 0 || review.goalsTotal > 0) && (
        <details className="group mt-3">
          <summary className="flex min-h-[44px] cursor-pointer list-none items-center text-xs font-medium text-ink-secondary transition-colors hover:text-ink [&::-webkit-details-marker]:hidden">
            See the detail
            <span aria-hidden="true" className="ml-1 inline-block transition-transform group-open:rotate-90">›</span>
          </summary>
          <div className="mt-3 grid gap-4 text-xs text-ink-secondary sm:grid-cols-2">
            <div>
              <p className="font-semibold text-ink">Time by subject</p>
              {review.subjectStats.length === 0 ? (
                <p className="mt-1.5 text-ink-muted">No sessions logged this week yet.</p>
              ) : (
                <ul className="mt-1.5 space-y-1">
                  {review.subjectStats.map((s) => (
                    <li key={s.subject} className="flex justify-between gap-3 tabular-nums">
                      <span className="truncate">{s.subject}</span>
                      <span>{formatMinutesAsClock(s.minutes)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <p className="font-semibold text-ink">Recurring mistakes</p>
              {review.recurringMistakes.length === 0 ? (
                <p className="mt-1.5 text-ink-muted">No open mistake patterns. Nice and clear.</p>
              ) : (
                <ul className="mt-1.5 space-y-1">
                  {review.recurringMistakes.map((m) => (
                    <li key={m.type} className="flex justify-between gap-3 tabular-nums">
                      <span className="truncate">{m.type}</span>
                      <span>{m.count} open</span>
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-2 text-ink-muted">
                {review.openErrors} open review{review.openErrors === 1 ? '' : 's'}
                {review.resolvedThisWeek > 0
                  ? ` · ${review.resolvedThisWeek} resolved this week`
                  : ''}
                {review.goalsTotal > 0
                  ? ` · ${review.goalsDone}/${review.goalsTotal} goals done`
                  : ''}
              </p>
            </div>
          </div>
        </details>
      )}
    </section>
  );
}
