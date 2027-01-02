import React, { useMemo } from 'react';
import {
  CheckCircle2,
  Feather,
  ListChecks,
  NotebookPen,
  Play,
  Sparkles,
  Timer,
} from 'lucide-react';
import { useStudy } from '../context/StudyContext';
import { getDailyPlanCounts } from '../utils/planCounts';
import { openPersonalAssistant } from './PersonalAssistantButton';

/**
 * One-tap entry for low-energy moments. The targets stay fully visible —
 * this only removes the "where do I even begin?" decision. Every tile runs
 * an existing action: start the timer or quick-log. Planning lives in
 * the single Personal Assistant command head below, not duplicated here.
 */
export function EasyStartBar() {
  const {
    state,
    selectedDate,
    activeLog,
    setActiveTab,
    startTimer,
    timer,
    openQuickLog,
    openFocusMode,
    showToast,
  } = useStudy();

  // Same count source as Overview/Today: focus blocks only (recovery is
  // separate) and canonical study minutes (incl. extra/session minutes).
  const { nextBlock, doneMin, targetMin, blocksDone, blocksTotal, pct, habitsDone, habitsTotal } =
    useMemo(() => {
      const counts = getDailyPlanCounts(state, selectedDate, activeLog);
      const habits = state.habits ?? [];
      const marks = state.habitLogs?.[selectedDate] ?? {};
      return {
        nextBlock: counts.nextFocusBlock,
        doneMin: counts.doneMin,
        targetMin: counts.targetMin,
        blocksDone: counts.focusDone,
        blocksTotal: counts.focusTotal,
        pct: counts.pct,
        habitsDone: habits.filter((h) => marks[h.id] === 'done').length,
        habitsTotal: habits.length,
      };
    }, [state, selectedDate, activeLog]);
  const allBlocksDone = blocksTotal > 0 && blocksDone === blocksTotal;
  const openMistakes = state.errorLog.filter((e) => e.status === 'Revisit').length;
  const timerRunning = Boolean(timer?.running);
  const blockShort = nextBlock
    ? nextBlock.title.split('·')[0]?.trim() || 'your next block'
    : 'your next block';
  const hour = new Date().getHours();
  const isLateNight = hour < 5;
  const greeting =
    hour < 5
      ? 'Still up'
      : hour < 12
        ? 'Good morning'
        : hour < 17
          ? 'Good afternoon'
          : 'Good evening';

  const startBlock = (twoMinutesOnly: boolean) => {
    if (timer) {
      if (!timer.running && nextBlock && timer.slot === nextBlock.id) {
        startTimer(nextBlock.id);
      }
      openFocusMode(twoMinutesOnly ? 'two-minute' : 'standard');
      return;
    }
    if (!nextBlock) {
      setActiveTab('today');
      return;
    }
    startTimer(nextBlock.id);
    openFocusMode(twoMinutesOnly ? 'two-minute' : 'standard');
    showToast(
      twoMinutesOnly
        ? `Just 2 minutes of ${blockShort}. Stopping after that still counts as starting.`
        : `Started ${blockShort}. One block at a time.`,
      'success'
    );
  };

  return (
    <section aria-label="Easy start" className="pr-easy-start px-5 py-5 sm:px-6 sm:py-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="pr-easy-eyebrow">
            <Feather className="h-3.5 w-3.5" aria-hidden="true" />{' '}
            {greeting} — {isLateNight ? 'rest counts too' : 'starting is the hard part'}
          </p>
          <h2 className="pr-heading mt-1.5 text-[22px] font-semibold leading-tight sm:text-[26px]">
            {allBlocksDone
              ? 'All focus blocks done. Nicely finished.'
              : doneMin > 0
                ? 'You already started. Keep the thread.'
                : isLateNight
                  ? 'Rest is a valid plan. Or one tiny step.'
                  : 'One tap. That is the whole decision.'}
          </h2>
          <p className="pr-easy-muted mt-1 text-[13px] leading-relaxed">
            {allBlocksDone
              ? 'Log anything extra, review a mistake, or plan tomorrow with the Assistant below.'
              : `Next up: ${blockShort}. Your full target stays right here — no hiding, no pressure tricks.`}
          </p>
        </div>
        <div className="pr-easy-ring" aria-label={`${pct}% of today's focus target done`}>
          <svg viewBox="0 0 64 64" className="h-16 w-16 -rotate-90" aria-hidden="true">
            <circle cx="32" cy="32" r="27" className="pr-easy-ring-track" />
            <circle
              cx="32"
              cy="32"
              r="27"
              className="pr-easy-ring-value"
              strokeDasharray={2 * Math.PI * 27}
              strokeDashoffset={2 * Math.PI * 27 * (1 - pct / 100)}
            />
          </svg>
          <span className="pr-easy-ring-label">
            <strong>{pct}%</strong>
            <small>today</small>
          </span>
        </div>
      </div>

      <div
        className="pr-easy-progress"
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Today's focus progress"
      >
        <span style={{ width: `${Math.max(pct, doneMin > 0 ? 3 : 0)}%` }} />
      </div>
      <p className="pr-easy-muted mt-2 flex flex-wrap gap-x-2 text-xs tabular-nums">
        <span>
          {Math.round((doneMin / 60) * 10) / 10}h of {Math.round((targetMin / 60) * 10) / 10}h
          target
        </span>
        <span aria-hidden="true">·</span>
        <span>
          {blocksDone}/{blocksTotal} focus blocks
        </span>
        {habitsTotal > 0 && (
          <>
            <span aria-hidden="true">·</span>
            <span>
              {habitsDone}/{habitsTotal} habits
            </span>
          </>
        )}
      </p>

      <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        <button
          type="button"
          onClick={() => startBlock(false)}
          className="pr-start-tile pr-start-tile-primary col-span-2 sm:col-span-1"
        >
          {allBlocksDone && !timerRunning ? (
            <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
          ) : (
            <Play className="h-5 w-5" aria-hidden="true" />
          )}
          <span>{timer ? 'Open Focus Mode' : allBlocksDone ? 'Open Today' : 'Start next block'}</span>{' '}
          <small>
            {timerRunning
              ? 'Timer is running'
              : timer
                ? 'Session paused'
                : allBlocksDone
                  ? 'All blocks complete'
                  : blockShort}
          </small>
        </button>
        {allBlocksDone && !timer ? (
          // Nothing left to start: the low-energy tile becomes the next
          // productive step instead of a meaningless 2-minute start.
          openMistakes > 0 ? (
            <button
              type="button"
              onClick={() => setActiveTab('tests')}
              className="pr-start-tile"
            >
              <ListChecks className="h-5 w-5" aria-hidden="true" />
              <span>Review mistakes</span>{' '}
              <small>
                {openMistakes} open {openMistakes === 1 ? 'mistake' : 'mistakes'} to revisit
              </small>
            </button>
          ) : (
            <button
              type="button"
              onClick={() =>
                openPersonalAssistant(
                  'All my focus blocks are done today. Help me plan tomorrow: keep the full target visible, check what is still open, and propose tomorrow’s blocks and tasks for my confirmation before applying any changes.',
                  'Plan tomorrow'
                )
              }
              className="pr-start-tile"
            >
              <Sparkles className="h-5 w-5" aria-hidden="true" />
              <span>Plan tomorrow</span>{' '}
              <small>With the Assistant</small>
            </button>
          )
        ) : (
          <button type="button" onClick={() => startBlock(true)} className="pr-start-tile">
            <Timer className="h-5 w-5" aria-hidden="true" />
            <span>Just 2 minutes</span>{' '}
            <small>Low-energy start</small>
          </button>
        )}
        <button type="button" onClick={() => openQuickLog()} className="pr-start-tile">
          <NotebookPen className="h-5 w-5" aria-hidden="true" />
          <span>Log in seconds</span>{' '}
          <small>Done something? Note it</small>
        </button>
      </div>
    </section>
  );
}
