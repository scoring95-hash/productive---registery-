import React, { useMemo } from 'react';
import { ArrowRight, CheckCircle2, Maximize2, NotebookPen, Play } from 'lucide-react';
import { useStudy } from '../context/StudyContext';
import { getNextBestAction } from '../utils/nextAction';
import { PersonalAssistantButton } from './PersonalAssistantButton';
import { getBlockLog, getExecutionBlocks } from '../utils/storage';

/**
 * Calm Today hero: one clear next step, why it matters, and a contextual
 * Personal Assistant entry point. Everything else is progressively
 * disclosed below instead of competing as equal-weight cards.
 */
export function NextBestActionCard() {
  const {
    state,
    selectedDate,
    setActiveTab,
    timer,
    startTimer,
    openFocusMode,
    openQuickLog,
    showToast,
  } = useStudy();
  const summary = useMemo(
    () => getNextBestAction(state, selectedDate),
    [state, selectedDate]
  );
  const { action, alternatives } = summary;

  // The primary CTA performs the next action instead of navigating to
  // the page the user is already on: it starts the focus timer for the
  // first unfinished block.
  const blocks = getExecutionBlocks(state.settings);
  const dayLog = state.dailyLogs[selectedDate];
  const nextBlock =
    blocks.find(
      (b) => !b.isRecovery && !(dayLog && getBlockLog(dayLog, b.id).completed)
    ) || blocks.find((b) => !b.isRecovery);
  const timerRunningHere = Boolean(
    timer?.running && timer.dateKey === selectedDate
  );
  const startsFocus = action.tab === 'today' && Boolean(nextBlock);
  const blockShort = nextBlock
    ? nextBlock.title.split('·')[0]?.trim() || 'focus block'
    : 'focus block';
  const ctaLabel = timerRunningHere
    ? 'Open Focus Mode'
    : startsFocus
      ? `Start ${blockShort}`
      : action.ctaLabel;
  const handleCta = () => {
    if (timerRunningHere) {
      openFocusMode();
      return;
    }
    if (startsFocus && nextBlock) {
      startTimer(nextBlock.id);
      openFocusMode();
      showToast(`Started ${blockShort}. Even a few minutes count — log it when you stop.`, 'success');
      return;
    }
    setActiveTab(action.tab);
  };

  const quietStats = [
    summary.tasksToday > 0
      ? `${summary.tasksDoneToday}/${summary.tasksToday} tasks done`
      : null,
    summary.dueReviews > 0
      ? `${summary.dueReviews} review${summary.dueReviews === 1 ? '' : 's'} due`
      : null,
    summary.openErrors > 0 && summary.dueReviews === 0
      ? `${summary.openErrors} open review${summary.openErrors === 1 ? '' : 's'}`
      : null,
  ].filter(Boolean) as string[];

  return (
    <section
      aria-label="Your next step"
      className="pr-panel pr-next-step px-5 py-5 sm:px-6 sm:py-6"
    >
      <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-boards">
        Start here — one step only
      </p>
      <div className="mt-2 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 max-w-xl">
          <h2 className="pr-heading text-xl font-semibold tracking-[-0.02em] text-ink sm:text-2xl">
            {action.title}
          </h2>
          <p className="mt-1 text-xs font-medium text-ink-secondary">{action.detail}</p>
          <p className="mt-2 text-sm leading-relaxed text-ink-secondary">{action.reason}</p>
          {quietStats.length > 0 && (
            <p className="mt-3 flex flex-wrap items-center gap-x-2 text-xs tabular-nums text-ink-muted">
              <CheckCircle2 className="h-3.5 w-3.5 text-recovery" aria-hidden="true" />
              <span>{quietStats.join(' · ')}</span>
            </p>
          )}
        </div>
        <div className="flex w-full shrink-0 flex-col gap-2 sm:w-auto sm:items-stretch">
          <button
            type="button"
            onClick={handleCta}
            className="pr-pill inline-flex min-h-[48px] items-center justify-center gap-2 bg-primary px-5 py-2.5 text-sm font-semibold text-primary-ink shadow-xs transition-colors hover:bg-primary-hover cursor-pointer"
          >
            {timerRunningHere ? (
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
            ) : startsFocus ? (
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
            ) : null}
            <span>{ctaLabel}</span>
            {!startsFocus && !timerRunningHere && (
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
          <PersonalAssistantButton
            prompt={action.assistantPrompt}
            label="Help me start"
          />
          <button
            type="button"
            onClick={() => openQuickLog()}
            className="pr-pill inline-flex min-h-[44px] items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-ink-secondary transition-colors hover:bg-surface-muted/70 hover:text-ink cursor-pointer"
          >
            <NotebookPen className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Log in seconds</span>
          </button>
        </div>
      </div>

      {alternatives.length > 0 && (
        <details className="group mt-4 border-t border-line/70 pt-3">
          <summary className="flex min-h-[44px] cursor-pointer list-none items-center text-xs font-medium text-ink-secondary transition-colors hover:text-ink [&::-webkit-details-marker]:hidden">
            {alternatives.length} other priorit{alternatives.length === 1 ? 'y' : 'ies'} when you are ready
            <span aria-hidden="true" className="ml-1 inline-block transition-transform group-open:rotate-90">›</span>
          </summary>
          <ul className="mt-2.5 space-y-1.5">
            {alternatives.map((alt) => (
              <li key={`${alt.kind}-${alt.title}`}>
                <button
                  type="button"
                  onClick={() => setActiveTab(alt.tab)}
                  className="flex min-h-[44px] w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-xs transition-colors hover:bg-surface-muted/70 cursor-pointer"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-ink">{alt.title}</span>
                    <span className="block truncate text-ink-muted">{alt.detail}</span>
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0 text-ink-muted" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
