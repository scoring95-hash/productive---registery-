import React, { useMemo } from 'react';
import { CheckCircle2, Feather, NotebookPen, Play, Sparkles, Timer } from 'lucide-react';
import { useStudy } from '../context/StudyContext';
import { getBlockLog, getExecutionBlocks } from '../utils/storage';
import { openPersonalAssistant } from './PersonalAssistantButton';

/**
 * One-tap entry for low-energy moments. The targets stay fully visible —
 * this only removes the "where do I even begin?" decision. Every tile runs
 * an existing action: start the timer, ask the assistant, or quick-log.
 */
export function EasyStartBar() {
  const {
    state,
    selectedDate,
    setActiveTab,
    startTimer,
    timer,
    openQuickLog,
    openFocusMode,
    showToast,
  } = useStudy();

  const { nextBlock, doneMin, targetMin, blocksDone, blocksTotal, habitsDone, habitsTotal } =
    useMemo(() => {
      const blocks = getExecutionBlocks(state.settings).filter((b) => !b.isRecovery);
      const dayLog = state.dailyLogs[selectedDate];
      let done = 0;
      let target = 0;
      let completed = 0;
      for (const block of blocks) {
        const log = dayLog ? getBlockLog(dayLog, block.id) : null;
        done += log?.minutesLogged ?? 0;
        target += block.targetHours * 60;
        if (log?.completed) completed += 1;
      }
      const habits = state.habits ?? [];
      const marks = state.habitLogs?.[selectedDate] ?? {};
      return {
        nextBlock:
          blocks.find((b) => !(dayLog && getBlockLog(dayLog, b.id).completed)) ?? null,
        doneMin: done,
        targetMin: target,
        blocksDone: completed,
        blocksTotal: blocks.length,
        habitsDone: habits.filter((h) => marks[h.id] === 'done').length,
        habitsTotal: habits.length,
      };
    }, [state, selectedDate]);

  const pct = targetMin > 0 ? Math.min(100, Math.round((doneMin / targetMin) * 100)) : 0;
  const allBlocksDone = blocksTotal > 0 && blocksDone === blocksTotal;
  const timerRunning = Boolean(timer?.running);
  const blockShort = nextBlock
    ? nextBlock.title.split('·')[0]?.trim() || 'your next block'
    : 'your next block';
  const hour = new Date().getHours();
  const greeting =
    hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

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
            <Feather className="h-3.5 w-3.5" aria-hidden="true" />
            {greeting} — starting is the hard part
          </p>
          <h2 className="pr-heading mt-1.5 text-[22px] font-semibold leading-tight sm:text-[26px]">
            {allBlocksDone
              ? 'All blocks done. Nicely finished.'
              : doneMin > 0
                ? 'You already started. Keep the thread.'
                : 'One tap. That is the whole decision.'}
          </h2>
          <p className="pr-easy-muted mt-1 text-[13px] leading-relaxed">
            {allBlocksDone
              ? 'Log anything extra, review a mistake, or let the assistant plan tomorrow.'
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
          {blocksDone}/{blocksTotal} blocks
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

      <div className="mt-4 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => startBlock(false)}
          className="pr-start-tile pr-start-tile-primary"
        >
          {allBlocksDone && !timerRunning ? (
            <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
          ) : (
            <Play className="h-5 w-5" aria-hidden="true" />
          )}
          <span>{timer ? 'Open Focus Mode' : allBlocksDone ? 'Open Today' : 'Start next block'}</span>
          <small>{timerRunning ? 'Timer is running' : timer ? 'Session paused' : blockShort}</small>
        </button>
        <button type="button" onClick={() => startBlock(true)} className="pr-start-tile">
          <Timer className="h-5 w-5" aria-hidden="true" />
          <span>Just 2 minutes</span>
          <small>Low-energy start</small>
        </button>
        <button
          type="button"
          onClick={() =>
            openPersonalAssistant(
              'Plan my day for me. Keep it realistic, show me the first small step, and preview any changes before applying them.'
            )
          }
          className="pr-start-tile"
        >
          <Sparkles className="h-5 w-5" aria-hidden="true" />
          <span>Plan it for me</span>
          <small>Personal Assistant</small>
        </button>
        <button type="button" onClick={() => openQuickLog()} className="pr-start-tile">
          <NotebookPen className="h-5 w-5" aria-hidden="true" />
          <span>Log in seconds</span>
          <small>Done something? Note it</small>
        </button>
      </div>
    </section>
  );
}
