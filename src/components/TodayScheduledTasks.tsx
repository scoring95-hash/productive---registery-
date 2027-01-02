import React, { useMemo, useState } from 'react';
import { ArrowDownLeft, Check, Moon, Play, Plus, Trash2, X } from 'lucide-react';
import { useStudy } from '../context/StudyContext';
import { getExecutionBlocks } from '../utils/storage';
import { getDailyPlanCounts } from '../utils/planCounts';

const SLOT_PRESETS = ['Morning', 'Afternoon', 'Evening', 'Review'];

function shortDateLabel(dateKey: string): string {
  const dt = new Date(`${dateKey}T12:00:00`);
  if (Number.isNaN(dt.getTime())) return dateKey;
  return dt.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

interface TodayScheduledTasksProps {
  embedded?: boolean;
  hideHeader?: boolean;
}

export function TodayScheduledTasks({
  embedded = false,
  hideHeader = false,
}: TodayScheduledTasksProps) {
  const {
    state,
    selectedDate,
    setSelectedDate,
    toggleRechargeDate,
    addScheduledTask,
    toggleScheduledTask,
    deleteScheduledTask,
    startTimer,
    showToast,
  } = useStudy();

  const [adding, setAdding] = useState(false);
  const [hideDone, setHideDone] = useState(false);
  const [slot, setSlot] = useState('Morning');
  const [title, setTitle] = useState('');
  const [hours, setHours] = useState('');
  const [isRest, setIsRest] = useState(false);

  const allTasks = state.scheduledTasks ?? [];
  const rechargeDates = state.rechargeDates ?? [];
  const isRecharge = rechargeDates.includes(selectedDate);
  const firstFocusBlock = useMemo(() => {
    const blocks = getExecutionBlocks(state.settings);
    return blocks.find((b) => !b.isRecovery) || blocks[0];
  }, [state.settings]);

  const dayTasks = useMemo(
    () => allTasks.filter((t) => t.date === selectedDate),
    [allTasks, selectedDate]
  );

  const overdueTasks = useMemo(
    () => allTasks.filter((t) => t.date < selectedDate && !t.done && !t.isRest),
    [allTasks, selectedDate]
  );

  const visibleTasks = useMemo(
    () => (hideDone ? dayTasks.filter((t) => !t.done && !t.isRest) : dayTasks),
    [dayTasks, hideDone]
  );

  const otherScheduledDates = useMemo(() => {
    // Rest slots are not tasks and are never counted as done, matching
    // the shared plan counts used by Today/Overview.
    const map = new Map<string, { count: number; done: number; rest: number }>();
    for (const t of allTasks) {
      if (t.date === selectedDate) continue;
      const prev = map.get(t.date) ?? { count: 0, done: 0, rest: 0 };
      if (t.isRest) {
        prev.rest += 1;
      } else {
        prev.count += 1;
        if (t.done) prev.done += 1;
      }
      map.set(t.date, prev);
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(0, 6);
  }, [allTasks, selectedDate]);

  const planCounts = getDailyPlanCounts(state, selectedDate);
  const doneCount = planCounts.tasksDone;
  const completedRealCount = planCounts.tasksDone;
  const totalHours = useMemo(() => {
    const sum = dayTasks.reduce(
      (acc, t) => (!t.isRest && typeof t.hours === 'number' ? acc + t.hours : acc),
      0
    );
    return Math.round(sum * 10) / 10;
  }, [dayTasks]);

  const handleCarryOverOverdue = () => {
    if (overdueTasks.length === 0) return;
    const existing = new Set(dayTasks.map((t) => t.title.trim().toLowerCase()));
    let moved = 0;
    for (const task of overdueTasks) {
      const key = task.title.trim().toLowerCase();
      if (!existing.has(key)) {
        addScheduledTask({
          date: selectedDate,
          slot: task.slot || 'Task',
          title: task.title,
          hours: task.hours,
          done: false,
        });
        existing.add(key);
        moved += 1;
      }
      deleteScheduledTask(task.id);
    }
    showToast(
      moved > 0
        ? `Brought ${moved} overdue task${moved === 1 ? '' : 's'} into this date.`
        : 'Cleared duplicate overdue tasks.',
      'success'
    );
  };

  const handleClearDone = () => {
    const doneTasks = dayTasks.filter((t) => t.done && !t.isRest);
    if (doneTasks.length === 0) return;
    doneTasks.forEach((t) => deleteScheduledTask(t.id));
    showToast(
      `Cleared ${doneTasks.length} completed task${doneTasks.length === 1 ? '' : 's'}.`,
      'info'
    );
  };

  const handleFocusTask = (taskTitle: string) => {
    if (!firstFocusBlock) return;
    startTimer(firstFocusBlock.id);
    showToast(`Timer started for "${taskTitle}".`, 'success');
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const hNum = !isRest && hours.trim() ? Number(hours) : undefined;
    addScheduledTask({
      date: selectedDate,
      slot: slot.trim() || 'Task',
      title: title.trim(),
      hours: hNum !== undefined && Number.isFinite(hNum) && hNum > 0 ? hNum : undefined,
      done: false,
      isRest: isRest || undefined,
    });
    setTitle('');
    setHours('');
    setIsRest(false);
    setAdding(false);
  };

  const innerContent = (
    <>
      {!hideHeader && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-2">
              <h3
                className={
                  embedded
                    ? 'text-sm font-semibold text-ink'
                    : 'pr-heading-sm text-base font-bold text-ink'
                }
              >
                Tasks for this date
              </h3>
              {dayTasks.length > 0 && (
                <span className="inline-flex flex-wrap items-center gap-x-2 text-xs text-ink-muted tabular-nums">
                  <span>
                    {`${doneCount}/${planCounts.tasksTotal} tasks done`}
                    {planCounts.restTasks > 0 ? ` · ${planCounts.restTasks} rest` : ''}
                    {totalHours > 0 ? ` · ${totalHours}h planned` : ''}
                  </span>
                  {completedRealCount > 0 && (
                    <>
                      <span aria-hidden="true" className="text-line-strong">·</span>
                      <button
                        type="button"
                        onClick={() => setHideDone((v) => !v)}
                        className="font-medium text-ink-secondary hover:text-ink underline-offset-2 hover:underline cursor-pointer"
                      >
                        {hideDone ? 'Show done' : 'Hide done'}
                      </button>
                      <button
                        type="button"
                        onClick={handleClearDone}
                        className="font-medium text-ink-muted hover:text-alert underline-offset-2 hover:underline cursor-pointer"
                      >
                        Clear done
                      </button>
                    </>
                  )}
                </span>
              )}
              {isRecharge && (
                <span className="text-xs font-medium text-boards">
                  · Recharge day
                </span>
              )}
            </div>
            {dayTasks.length === 0 && !adding && (
              <p className="mt-0.5 text-xs text-ink-muted">
                {isRecharge
                  ? 'Marked as a lighter recharge day — optional review only.'
                  : 'Add specific to-dos just for this date alongside your daily blocks.'}
              </p>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => toggleRechargeDate(selectedDate)}
              title="Mark this date as a lighter recovery day"
              className={`pr-pill inline-flex min-h-[34px] items-center gap-1.5 px-3 py-1 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                isRecharge
                  ? 'bg-boards-soft text-boards font-semibold'
                  : 'border border-line bg-surface text-ink-secondary hover:border-line-strong hover:text-ink'
              }`}
            >
              <Moon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isRecharge ? 'Recharge on' : 'Recharge day'}</span>
            </button>

            <button
              type="button"
              onClick={() => setAdding((v) => !v)}
              className="pr-pill inline-flex min-h-[34px] items-center gap-1 bg-surface-muted px-3 py-1 text-xs font-semibold text-ink hover:bg-primary hover:text-primary-ink transition-colors cursor-pointer whitespace-nowrap"
            >
              {adding ? (
                <>
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Cancel</span>
                </>
              ) : (
                <>
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Add task</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {adding && (
        <form onSubmit={handleAdd} className="space-y-2.5 rounded-xl border border-line bg-canvas/70 p-3.5 animate-soft-in">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1">
              {SLOT_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setSlot(preset)}
                  className={`pr-pill min-h-[30px] px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                    slot === preset
                      ? 'bg-primary text-primary-ink'
                      : 'border border-line bg-surface text-ink-secondary hover:text-ink'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
            <label className="inline-flex min-h-[32px] items-center gap-1.5 text-xs text-ink-secondary cursor-pointer">
              <input
                type="checkbox"
                checked={isRest}
                onChange={(e) => setIsRest(e.target.checked)}
                className="h-4 w-4 accent-primary"
              />
              <span>Rest slot</span>
            </label>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <input
              type="text"
              value={slot}
              onChange={(e) => setSlot(e.target.value)}
              placeholder="When"
              aria-label="Time slot label"
              className="pr-control min-h-[38px] sm:w-28 px-3 py-2 text-xs text-ink"
            />
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={isRest ? 'Rest note (e.g., Take afternoon off)' : 'What do you want to finish?'}
              className="pr-control min-h-[38px] flex-1 px-3 py-2 text-xs text-ink placeholder:text-ink-muted"
            />
            {!isRest && (
              <input
                type="number"
                inputMode="decimal"
                step="0.25"
                min="0.25"
                max="12"
                value={hours}
                onChange={(e) => setHours(e.target.value)}
                placeholder="Hrs"
                aria-label="Planned hours"
                className="pr-control min-h-[38px] sm:w-20 px-2.5 py-2 text-xs tabular-nums text-ink placeholder:text-ink-muted"
              />
            )}
            <button
              type="submit"
              disabled={!title.trim()}
              className="pr-pill min-h-[38px] bg-primary px-4 py-2 text-xs font-semibold text-primary-ink disabled:opacity-45 cursor-pointer whitespace-nowrap"
            >
              Save
            </button>
          </div>
        </form>
      )}

      {overdueTasks.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface-muted/60 px-3.5 py-2.5 text-xs">
          <span className="text-ink-secondary tabular-nums">
            {overdueTasks.length} open task{overdueTasks.length === 1 ? '' : 's'} left over from earlier dates.
          </span>
          <button
            type="button"
            onClick={handleCarryOverOverdue}
            className="pr-pill inline-flex items-center gap-1 bg-primary px-3 py-1 text-[11px] font-semibold text-primary-ink hover:opacity-90 cursor-pointer whitespace-nowrap"
          >
            <ArrowDownLeft className="h-3 w-3" aria-hidden="true" />
            <span>Bring to today</span>
          </button>
        </div>
      )}

      {visibleTasks.length > 0 ? (
        <ul className="divide-y divide-line/60">
          {visibleTasks.map((task) => (
            <li
              key={task.id}
              className="group flex items-center justify-between gap-2 py-2 text-xs"
            >
              <button
                type="button"
                onClick={() => toggleScheduledTask(task.id)}
                className="flex min-h-[40px] min-w-0 flex-1 items-center gap-3 text-left cursor-pointer"
              >
                <span
                  className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border sm:h-4 sm:w-4 ${
                    task.isRest
                      ? 'border-boards/45 bg-boards-soft text-boards text-[10px] font-bold'
                      : task.done
                        ? 'border-primary bg-primary text-primary-ink'
                        : 'border-line-strong bg-surface group-hover:border-primary'
                  }`}
                >
                  {task.isRest ? '○' : task.done ? <Check className="h-3 w-3" strokeWidth={3} /> : null}
                </span>
                <div className="min-w-0 flex-1">
                  <p
                    className={`font-medium leading-snug ${
                      task.done && !task.isRest ? 'line-through text-ink-muted' : 'text-ink'
                    }`}
                  >
                    {task.title}
                  </p>
                  <p className="mt-0.5 text-[11px] text-ink-muted tabular-nums">
                    <span>{task.slot}</span>
                    {!task.isRest && typeof task.hours === 'number' && (
                      <>
                        <span aria-hidden="true"> · </span>
                        <span className="font-mono">{task.hours}h</span>
                      </>
                    )}
                    {task.isRest && (
                      <>
                        <span aria-hidden="true"> · </span>
                        <span>Planned rest</span>
                      </>
                    )}
                  </p>
                </div>
              </button>
              <div className="flex shrink-0 items-center gap-1">
                {!task.done && !task.isRest && firstFocusBlock && (
                  <button
                    type="button"
                    onClick={() => handleFocusTask(task.title)}
                    title={`Start focus timer for ${task.title}`}
                    aria-label={`Start focus timer for ${task.title}`}
                    className="pr-pill inline-flex h-8 items-center gap-1 bg-surface-muted px-2.5 text-[11px] font-medium text-ink-secondary hover:bg-primary hover:text-primary-ink transition-colors cursor-pointer sm:h-7"
                  >
                    <Play className="h-2.5 w-2.5" aria-hidden="true" />
                    <span className="hidden sm:inline">Focus</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => deleteScheduledTask(task.id)}
                  aria-label={`Delete task ${task.title}`}
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-ink-muted opacity-65 hover:opacity-100 hover:bg-surface-muted hover:text-alert cursor-pointer transition-opacity sm:h-7 sm:w-7 sm:opacity-45"
                >
                  <Trash2 className="h-4 w-4 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : dayTasks.length > 0 && hideDone ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface-muted/45 px-3.5 py-3 text-xs text-ink-muted">
          <span>All tasks for this date are completed.</span>
          <button
            type="button"
            onClick={() => setHideDone(false)}
            className="font-medium text-ink-secondary hover:text-ink underline-offset-2 hover:underline cursor-pointer"
          >
            Show done
          </button>
        </div>
      ) : null}

      {otherScheduledDates.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          <span className="mr-1 text-[11px] text-ink-muted">Other dates:</span>
          {otherScheduledDates.map(([dateKey, meta]) => (
            <button
              key={dateKey}
              type="button"
              onClick={() => setSelectedDate(dateKey)}
              className="pr-pill min-h-[28px] border border-line bg-surface px-2.5 py-0.5 text-[11px] font-medium text-ink-secondary hover:border-line-strong hover:text-ink transition-colors tabular-nums cursor-pointer whitespace-nowrap"
            >
              {shortDateLabel(dateKey)}{' '}
              <span className="ml-1 font-mono text-[10px] text-ink-muted">
                {meta.count > 0
                  ? `${meta.done}/${meta.count}`
                  : `${meta.rest} rest`}
              </span>
            </button>
          ))}
        </div>
      )}
    </>
  );

  if (embedded) {
    return (
      <div aria-label="Tasks for this date" className="border-t border-line pt-4 space-y-2.5">
        {innerContent}
      </div>
    );
  }

  return (
    <section aria-label="Tasks for this date" className="pr-panel p-4 sm:p-6 space-y-3.5">
      {innerContent}
    </section>
  );
}
