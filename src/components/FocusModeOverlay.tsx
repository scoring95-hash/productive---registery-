import React, { useEffect, useMemo, useRef } from 'react';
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
} from '../utils/storage';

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
    openQuickLog,
    focusModeOpen,
    focusModeKind,
    closeFocusMode,
    showToast,
  } = useStudy();
  // Ticks locally in this overlay only (progress/remaining need it).
  const timerElapsedSec = useTimerElapsedSec();
  const dialogRef = useRef<HTMLDivElement>(null);
  const minimizeRef = useRef<HTMLButtonElement>(null);
  const primaryRef = useRef<HTMLButtonElement>(null);

  const focus = useMemo(() => {
    const blocks = getExecutionBlocks(state.settings);
    const timerDate = timer?.dateKey ?? selectedDate;
    const dayLog = state.dailyLogs[timerDate];
    const block =
      (timer ? blocks.find((b) => b.id === timer.slot) : undefined) ??
      blocks.find(
        (b) => !b.isRecovery && !(dayLog && getBlockLog(dayLog, b.id).completed)
      ) ??
      blocks.find((b) => !b.isRecovery) ??
      null;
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
    (primaryRef.current ?? minimizeRef.current)?.focus({ preventScroll: true });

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

  if (!focusModeOpen) return null;

  const { block, log, timerDate } = focus;
  const running = Boolean(timer?.running);
  const sessionSec = timer ? timerElapsedSec : 0;
  const loggedMin = log?.minutesLogged ?? 0;
  const targetSec = Math.max(0, Math.round((block?.targetHours ?? 0) * 3600));
  const towardTargetSec = loggedMin * 60 + sessionSec;
  const targetPct =
    targetSec > 0 ? Math.min(100, Math.round((towardTargetSec / targetSec) * 100)) : 0;
  const remainingSec = Math.max(0, targetSec - towardTargetSec);
  const twoMinutePct = Math.min(100, Math.round((sessionSec / 120) * 100));
  const twoMinuteDone = sessionSec >= 120;
  const twoMinuteRemainingSec = Math.max(0, 120 - sessionSec);
  const blockTitle = block?.title || 'Focus session';
  const blockShort = blockTitle.split('·')[0]?.trim() || blockTitle;
  const subject = log?.subject || block?.peosLabel || 'Focus';
  const subtitle = block?.subtitle?.trim();

  const startOrResume = () => {
    if (!block) return;
    startTimer(block.id);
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
    saveTimerToBlock();
    closeFocusMode();
    setSelectedDate(timer.dateKey);
    setActiveTab('today');
  };

  const addNote = () => {
    closeFocusMode();
    setSelectedDate(timerDate);
    openQuickLog();
  };

  return (
    <div className="pr-focus-mode" role="presentation">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={`Focus mode: ${blockShort}`}
        className="pr-ios-focus-shell pr-focus-shell h-[100dvh] max-h-[100dvh] overflow-hidden"
      >
        <header className="pr-focus-topbar shrink-0">
          <p className="pr-focus-eyebrow">
            <Feather className="h-3.5 w-3.5" aria-hidden="true" />
            {focusModeKind === 'two-minute' ? '2-minute start' : 'Focus mode'}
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
          <p className="pr-focus-subject">
            {subject}
            {subtitle ? ` · ${subtitle}` : ''}
          </p>
          <h2 className="pr-focus-title [font-size:clamp(1.625rem,min(6vw,7dvh),3.375rem)_!important]">{blockTitle}</h2>
          <p className="pr-focus-copy">
            {running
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

          <section className="pr-focus-target" aria-label="Block target progress">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <span>
                <strong>{formatMinutesAsClock(towardTargetSec / 60)}</strong> toward{' '}
                {formatMinutesAsClock(targetSec / 60)} target
              </span>
              <span className="tabular-nums">
                {targetPct}% · {formatMinutesAsClock(remainingSec / 60)} left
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
              {loggedMin > 0
                ? `${formatMinutesAsClock(loggedMin)} already logged for this block.`
                : 'Your full target stays visible — starting small does not hide it.'}
            </p>
          </section>

          <p className="pr-focus-footnote">
            Minimizing does not stop the timer. Finish &amp; log saves this session to the block.
          </p>
        </main>

        {/* Actions live outside the scrolling region so they are always
            reachable, even in short/landscape viewports. */}
        <footer className="pr-ios-focus-footer mx-auto w-full max-w-[680px] shrink-0 pb-[max(0.25rem,env(safe-area-inset-bottom))] pt-3">
          <div className="pr-focus-actions [margin-top:0_!important]">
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
                onClick={startOrResume}
                disabled={!block}
                className="pr-focus-button pr-focus-button-primary"
              >
                <Play className="h-5 w-5" aria-hidden="true" />
                {timer
                  ? 'Resume focus'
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
              Finish &amp; log
            </button>

            <button type="button" onClick={addNote} className="pr-focus-button">
              <NotebookPen className="h-5 w-5" aria-hidden="true" />
              Add a note
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
