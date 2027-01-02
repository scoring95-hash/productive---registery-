import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Feather,
  Minimize2,
  NotebookPen,
  Pause,
  Play,
  Timer,
} from 'lucide-react';
import { useStudy, useTimerElapsedSec } from '../context/StudyContext';
import {
  formatMinutesAsClock,
  formatSecondsTimer,
  getBlockLog,
  getExecutionBlocks,
  getTodayKey,
  splitTimerAtMidnight,
} from '../utils/storage';
import {
  FocusFinishPlan,
  getFocusFinishPlan,
  shortBlockTitle,
} from '../utils/momentum';

/**
 * Full-screen, one-task focus surface. It deliberately owns no timer state:
 * every second shown here derives from StudyContext's persisted timer
 * (via the locally-ticking useTimerElapsedSec hook), and
 * finishing uses the existing save-to-block handler.
 */
export function FocusModeOverlay() {
  const {
    state,
    selectedDate,
    setSelectedDate,
    setActiveTab,
    timer,
    startTimer,
    pauseTimer,
    saveTimerToBlock,
    updateBlock,
    openQuickLog,
    focusModeOpen,
    focusModeKind,
    openFocusMode,
    closeFocusMode,
    showToast,
  } = useStudy();
  // Ticks locally in this overlay only (progress/remaining need it).
  const timerElapsedSec = useTimerElapsedSec();
  const dialogRef = useRef<HTMLDivElement>(null);
  const minimizeRef = useRef<HTMLButtonElement>(null);
  const primaryRef = useRef<HTMLButtonElement>(null);
  // Snapshot taken at Finish, before the timer clears: the summary and the
  // next action must describe the session that was just logged, even as
  // live state moves on to the next open block.
  const [finishedPlan, setFinishedPlan] = useState<FocusFinishPlan | null>(null);

  const focus = useMemo(() => {
    const blocks = getExecutionBlocks(state.settings);
    const timerDate = timer?.dateKey ?? selectedDate;
    const dayLog = state.dailyLogs[timerDate];
    // A live timer belongs to its exact slot. If that block was deleted or
    // turned into recovery, never present the session against a substitute
    // block: finishing would log to the timer slot, not the block on screen.
    const block = timer
      ? (blocks.find((b) => b.id === timer.slot && !b.isRecovery) ?? null)
      : (blocks.find(
          (b) => !b.isRecovery && !(dayLog && getBlockLog(dayLog, b.id).completed)
        ) ??
        blocks.find((b) => !b.isRecovery) ??
        null);
    const log = block && dayLog ? getBlockLog(dayLog, block.id) : null;
    return { block, log, timerDate };
  }, [state, selectedDate, timer]);

  useEffect(() => {
    if (!focusModeOpen) return;

    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousBodyOverflow = document.body.style.overflow;
    const previousRootOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    const initialFocus =
      primaryRef.current && !primaryRef.current.disabled
        ? primaryRef.current
        : minimizeRef.current;
    initialFocus?.focus({ preventScroll: true });

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeFocusMode();
        return;
      }
      if (event.key !== 'Tab' || !dialogRef.current) return;
      const focusable = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter((el) => el.offsetParent !== null);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousBodyOverflow;
      document.documentElement.style.overflow = previousRootOverflow;
      window.removeEventListener('keydown', onKeyDown);
      previouslyFocused?.focus({ preventScroll: true });
    };
  }, [closeFocusMode, focusModeOpen]);

  // Move focus to the next action when the finished summary replaces the
  // timer controls, so keyboard users land on the clear next step.
  useEffect(() => {
    if (finishedPlan) primaryRef.current?.focus({ preventScroll: true });
  }, [finishedPlan]);

  if (!focusModeOpen) return null;

  const { block, log, timerDate } = focus;
  const running = Boolean(timer?.running);
  const sessionSec = timer ? timerElapsedSec : 0;
  const loggedMin = log?.minutesLogged ?? 0;
  // Remaining target is based on whole minutes that finishing now would
  // actually log (floored, and capped at midnight for an older timer) —
  // never on raw seconds that would not be credited.
  const midnightSplit = timer
    ? splitTimerAtMidnight(timer, Date.now(), false)
    : null;
  const plan = block
    ? getFocusFinishPlan(
        state,
        timerDate,
        block.id,
        sessionSec,
        timer ? midnightSplit?.minutesToLog : 0
      )
    : null;
  const targetMin = plan?.targetMin ?? 0;
  const towardTargetMin = plan?.loggedAfterMin ?? loggedMin;
  const targetPct =
    targetMin > 0
      ? Math.min(100, Math.round((towardTargetMin / targetMin) * 100))
      : 0;
  const remainingMin = plan?.remainingMin ?? 0;
  const overTargetMin = plan?.overTargetMin ?? 0;
  const twoMinutePct = Math.min(100, Math.round((sessionSec / 120) * 100));
  const twoMinuteDone = sessionSec >= 120;
  const twoMinuteRemainingSec = Math.max(0, 120 - sessionSec);
  const timerBlockMissing = Boolean(timer && !block);
  const orphanCreditableMin = timer
    ? Math.max(0, Math.floor(midnightSplit?.minutesToLog ?? sessionSec / 60))
    : 0;
  const blockTitle =
    block?.title || (timerBlockMissing ? 'Saved focus timer' : 'No focus block yet');
  const blockShort = blockTitle.split('·')[0]?.trim() || blockTitle;
  const subject = log?.subject || block?.peosLabel || 'Focus';
  const subtitle = block?.subtitle?.trim();

  const startOrResume = () => {
    if (!block && !timer) return;
    startTimer(block?.id ?? timer!.slot);
    showToast(
      focusModeKind === 'two-minute'
        ? 'Two gentle minutes. Stopping after that still counts as starting.'
        : `Started ${blockShort}. One block at a time.`,
      'success'
    );
  };

  const finishAndLog = () => {
    if (!timer) {
      closeFocusMode();
      return;
    }
    if (!plan) {
      // Orphaned timer (its block is gone): still log the whole minutes to
      // the timer's own date/slot instead of silently discarding the session.
      saveTimerToBlock();
      setSelectedDate(timer.dateKey);
      closeFocusMode();
      return;
    }
    // Stay in Focus with a truthful summary and one named next action
    // instead of dropping the user back on the dashboard to decide.
    setFinishedPlan(plan);
    saveTimerToBlock();
    setSelectedDate(timer.dateKey);
  };

  const addNote = () => {
    closeFocusMode();
    setSelectedDate(finishedPlan?.dateKey ?? timerDate);
    openQuickLog();
  };

  const viewDay = (dateKey: string) => {
    closeFocusMode();
    setSelectedDate(dateKey);
    setActiveTab('today');
  };

  const startBlock = (blockId: string, toast: string) => {
    setFinishedPlan(null);
    openFocusMode('standard');
    startTimer(blockId);
    showToast(toast, 'success');
  };

  const finishedIsToday = finishedPlan?.dateKey === getTodayKey();
  const runFinishedPrimary = () => {
    if (!finishedPlan) return;
    // A session logged to an earlier date is reviewed there; starting a
    // timer now would log to today and must not pretend otherwise.
    if (!finishedIsToday || finishedPlan.action === 'review-day') {
      viewDay(finishedPlan.dateKey);
      return;
    }
    switch (finishedPlan.action) {
      case 'continue-block':
        startBlock(
          finishedPlan.block.id,
          `Continuing ${shortBlockTitle(finishedPlan.block)}. ${formatMinutesAsClock(finishedPlan.remainingMin)} left on the target.`
        );
        break;
      case 'mark-complete-and-start-next':
        updateBlock(finishedPlan.dateKey, finishedPlan.block.id, {
          completed: true,
        });
        if (finishedPlan.nextBlock) {
          startBlock(
            finishedPlan.nextBlock.id,
            `${shortBlockTitle(finishedPlan.block)} complete. Started ${shortBlockTitle(finishedPlan.nextBlock)}.`
          );
        }
        break;
      case 'start-next':
        if (finishedPlan.nextBlock) {
          startBlock(
            finishedPlan.nextBlock.id,
            `Started ${shortBlockTitle(finishedPlan.nextBlock)}. One block at a time.`
          );
        }
        break;
      case 'mark-complete':
        updateBlock(finishedPlan.dateKey, finishedPlan.block.id, {
          completed: true,
        });
        showToast(`${shortBlockTitle(finishedPlan.block)} marked complete.`, 'success');
        viewDay(finishedPlan.dateKey);
        break;
      default:
        viewDay(finishedPlan.dateKey);
    }
  };

  return (
    <div className="pr-focus-mode" role="presentation">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={`Focus mode: ${finishedPlan ? shortBlockTitle(finishedPlan.block) : blockShort}`}
        className="pr-ios-focus-shell pr-focus-shell h-[100dvh] max-h-[100dvh] overflow-hidden"
      >
        <header className="pr-focus-topbar shrink-0">
          <p className="pr-focus-eyebrow">
            <Feather className="h-3.5 w-3.5" aria-hidden="true" />
            {finishedPlan
              ? 'Session finished'
              : focusModeKind === 'two-minute'
                ? '2-minute start'
                : 'Focus mode'}
          </p>
          <button
            ref={minimizeRef}
            type="button"
            onClick={closeFocusMode}
            className="pr-focus-icon-button"
            aria-label="Minimize focus mode and return to the app"
          >
            <Minimize2 className="h-5 w-5" aria-hidden="true" />
            <span>Minimize</span>
          </button>
        </header>

        <main className="pr-focus-main min-h-0 flex-1 overflow-y-auto overscroll-contain pr-scroll-subtle [margin-block:0_!important] [margin-inline:auto_!important] [padding-block:clamp(0.75rem,3dvh,2.5rem)_!important] [&>*]:shrink-0">
          {finishedPlan ? (
            <>
              <p className="pr-focus-subject" role="status">
                {finishedPlan.creditableMin > 0
                  ? `Logged ${formatMinutesAsClock(finishedPlan.creditableMin)} to ${shortBlockTitle(finishedPlan.block)}`
                  : 'Nothing logged — that session was under 1 minute'}
                {finishedIsToday ? '' : ` · ${finishedPlan.dateKey}`}
              </p>
              <h2 className="pr-focus-title [font-size:clamp(1.625rem,min(6vw,7dvh),3.375rem)_!important]">
                {finishedPlan.block.title}
              </h2>
              <p className="pr-focus-copy">
                {formatMinutesAsClock(finishedPlan.loggedAfterMin)} of{' '}
                {formatMinutesAsClock(finishedPlan.targetMin)} target
                {finishedPlan.overTargetMin > 0
                  ? ` · ${formatMinutesAsClock(finishedPlan.overTargetMin)} over target`
                  : finishedPlan.remainingMin > 0
                    ? ` · ${formatMinutesAsClock(finishedPlan.remainingMin)} left`
                    : ' · target reached'}
                {finishedPlan.blockCompleted
                  ? ' · marked complete'
                  : ' · not marked complete yet'}
              </p>
              <section className="pr-focus-target" aria-label="Next action">
                <p>
                  <strong>Next action:</strong>{' '}
                  {finishedIsToday
                    ? finishedPlan.nextActionLabel
                    : `Review ${finishedPlan.dateKey}`}
                </p>
                <p>
                  {finishedIsToday
                    ? finishedPlan.nextActionDetail
                    : `This session belongs to ${finishedPlan.dateKey}. Review that day to confirm completion or plan from there — starting a timer now would log to today instead.`}
                </p>
              </section>
              <p className="pr-focus-footnote">
                Logging minutes never marks a block complete by itself. You
                confirm completion, or keep the remaining target in view.
              </p>
            </>
          ) : (
            <>
          <p className="pr-focus-subject">
            {subject}
            {subtitle ? ` · ${subtitle}` : ''}
          </p>
          <h2 className="pr-focus-title [font-size:clamp(1.625rem,min(6vw,7dvh),3.375rem)_!important]">{blockTitle}</h2>
          <p className="pr-focus-copy">
            {timerBlockMissing
              ? 'This timer’s block is no longer in your layout. Finish & log still saves its whole minutes to the timer’s date.'
              : !block
                ? 'Your layout has no focus block to start. Add or restore one in Today, then come back here.'
                : running
                  ? 'Just this block. Everything else can wait outside.'
                  : timer
                    ? 'Paused safely. Resume whenever you are ready.'
                    : 'One tap starts the timer. No dashboard decisions here.'}
          </p>

          <div
            className="pr-focus-clock [font-size:clamp(3rem,min(16vw,15dvh),7rem)_!important] [margin-top:clamp(0.75rem,3dvh,2rem)_!important]"
            role="timer"
            aria-label={
              focusModeKind === 'two-minute'
                ? `${formatSecondsTimer(sessionSec)} elapsed, ${formatSecondsTimer(twoMinuteRemainingSec)} left of the 2 minute target`
                : `${formatSecondsTimer(sessionSec)} in this focus session`
            }
          >
            {formatSecondsTimer(sessionSec)}
          </div>
          <p className="pr-focus-session-label">
            {running ? 'Focusing now' : timer ? 'Session paused' : 'Ready when you are'}
            {timerDate !== selectedDate ? ` · ${timerDate}` : ''}
          </p>

          {focusModeKind === 'two-minute' && (
            <p
              className="mt-3 inline-flex flex-wrap items-center justify-center gap-x-2 gap-y-1 rounded-full border border-[color-mix(in_oklab,var(--hero-card-accent)_45%,transparent)] bg-[color-mix(in_oklab,var(--hero-card-ink)_10%,transparent)] px-4 py-2 text-sm font-semibold tabular-nums"
            >
              <Timer className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Target 02:00</span>
              <span aria-hidden="true">·</span>
              <span>
                {twoMinuteDone
                  ? 'Target reached'
                  : `${formatSecondsTimer(twoMinuteRemainingSec)} left`}
              </span>
            </p>
          )}

          {focusModeKind === 'two-minute' && twoMinuteDone && (
            <span className="sr-only" role="status">Two-minute target reached</span>
          )}
          {focusModeKind === 'two-minute' && (
            <section
              className="pr-focus-milestone"
              aria-label={
                twoMinuteDone
                  ? 'Two-minute start complete'
                  : `${Math.max(0, 120 - sessionSec)} seconds left in the two-minute start`
              }
            >
              <div className="flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-2 font-semibold">
                  {twoMinuteDone ? (
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Timer className="h-4 w-4" aria-hidden="true" />
                  )}
                  {twoMinuteDone ? 'You started. That counts.' : 'Just reach 2:00'}
                </span>
                <span className="font-mono tabular-nums">
                  {formatSecondsTimer(Math.min(sessionSec, 120))} / 02:00
                </span>
              </div>
              <div
                className="pr-focus-progress"
                role="progressbar"
                aria-valuenow={twoMinutePct}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Two-minute start progress"
              >
                <span style={{ width: `${twoMinutePct}%` }} />
              </div>
              <p>
                {twoMinuteDone
                  ? 'You can finish and log now, or keep going while it feels manageable.'
                  : 'After two minutes, stopping is completely okay.'}
              </p>
            </section>
          )}

          {block && (
          <section className="pr-focus-target" aria-label="Block target progress">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <span>
                <strong>{formatMinutesAsClock(towardTargetMin)}</strong> toward{' '}
                {formatMinutesAsClock(targetMin)} target
              </span>
              <span className="tabular-nums">
                {targetPct}% ·{' '}
                {overTargetMin > 0
                  ? `${formatMinutesAsClock(overTargetMin)} over target`
                  : remainingMin > 0
                    ? `${formatMinutesAsClock(remainingMin)} left`
                    : 'target reached'}
              </span>
            </div>
            <div
              className="pr-focus-progress pr-focus-progress-target"
              role="progressbar"
              aria-valuenow={targetPct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={`${targetPct}% of this block target reached`}
            >
              <span style={{ width: `${targetPct}%` }} />
            </div>
            <p>
              {plan?.blockCompleted
                ? `Marked complete at ${formatMinutesAsClock(loggedMin)} logged${remainingMin > 0 ? ` — ${formatMinutesAsClock(remainingMin)} under the target` : ''}.`
                : loggedMin > 0
                  ? `${formatMinutesAsClock(loggedMin)} already logged for this block.`
                  : 'Your full target stays visible — starting small does not hide it.'}
              {timer
                ? plan && plan.creditableMin > 0
                  ? ` Finishing now logs ${formatMinutesAsClock(plan.creditableMin)} (whole minutes only).`
                  : ' Finishing now logs nothing yet — under 1 whole minute.'
                : ''}
            </p>
            {timer && plan && (
              <p>
                <strong>After you finish:</strong> {plan.nextActionLabel}
              </p>
            )}
          </section>
          )}

          <p className="pr-focus-footnote">
            Minimizing does not stop the timer. Finish &amp; log saves whole
            minutes only and does not mark the block complete.
          </p>
            </>
          )}
        </main>

        {/* Actions live outside the scrolling region so they are always
            reachable, even in short/landscape viewports. */}
        <footer className="pr-ios-focus-footer mx-auto w-full max-w-[680px] shrink-0 pb-[max(0.25rem,env(safe-area-inset-bottom))] pt-3">
          <div className="pr-focus-actions [margin-top:0_!important]">
            {finishedPlan ? (
              <>
                <button
                  ref={primaryRef}
                  type="button"
                  onClick={runFinishedPrimary}
                  className="pr-focus-button pr-focus-button-primary"
                >
                  <Play className="h-5 w-5" aria-hidden="true" />
                  {finishedIsToday
                    ? finishedPlan.nextActionLabel
                    : `Review ${finishedPlan.dateKey}`}
                </button>
                {finishedIsToday &&
                finishedPlan.action === 'continue-block' &&
                finishedPlan.nextBlock ? (
                  <button
                    type="button"
                    onClick={() =>
                      finishedPlan.nextBlock &&
                      startBlock(
                        finishedPlan.nextBlock.id,
                        `Started ${shortBlockTitle(finishedPlan.nextBlock)}. ${shortBlockTitle(finishedPlan.block)} still has ${formatMinutesAsClock(finishedPlan.remainingMin)} left.`
                      )
                    }
                    className="pr-focus-button"
                  >
                    <Play className="h-5 w-5" aria-hidden="true" />
                    Start {shortBlockTitle(finishedPlan.nextBlock)} instead
                  </button>
                ) : (
                  <button type="button" onClick={addNote} className="pr-focus-button">
                    <NotebookPen className="h-5 w-5" aria-hidden="true" />
                    Add a note
                  </button>
                )}
                {finishedPlan.action !== 'review-day' && (
                  <button
                    type="button"
                    onClick={() => viewDay(finishedPlan.dateKey)}
                    className="pr-focus-button"
                  >
                    <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                    Done — view day
                  </button>
                )}
              </>
            ) : (
              <>
            {running ? (
              <button
                ref={primaryRef}
                type="button"
                onClick={pauseTimer}
                className="pr-focus-button pr-focus-button-primary"
              >
                <Pause className="h-5 w-5" aria-hidden="true" />
                Pause
              </button>
            ) : (
              <button
                ref={primaryRef}
                type="button"
                onClick={block || timer ? startOrResume : () => viewDay(selectedDate)}
                className="pr-focus-button pr-focus-button-primary"
              >
                <Play className="h-5 w-5" aria-hidden="true" />
                {timer
                  ? 'Resume focus'
                  : !block
                    ? 'View Today to add a block'
                    : focusModeKind === 'two-minute'
                      ? 'Start 2-minute focus'
                      : 'Start focus'}
              </button>
            )}

            <button
              type="button"
              onClick={finishAndLog}
              disabled={!timer}
              className="pr-focus-button"
            >
              <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
              {timer
                ? (plan?.creditableMin ?? orphanCreditableMin) > 0
                  ? `Finish & log ${formatMinutesAsClock(plan?.creditableMin ?? orphanCreditableMin)}`
                  : 'Finish — nothing to log yet'
                : 'Finish & log'}
            </button>

            <button type="button" onClick={addNote} className="pr-focus-button">
              <NotebookPen className="h-5 w-5" aria-hidden="true" />
              Add a note
            </button>
              </>
            )}
          </div>
        </footer>
      </div>
    </div>
  );
}
