import React, { useMemo, useState } from 'react';
import { Check, Moon, Plus, Trash2 } from 'lucide-react';
import { useStudy } from '../context/StudyContext';

const SLOT_PRESETS = ['AM', 'PM', 'Eve', 'Review'];

function shortDateLabel(dateKey: string): string {
  const dt = new Date(`${dateKey}T12:00:00`);
  if (Number.isNaN(dt.getTime())) return dateKey;
  return dt.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

export function TodayScheduledTasks() {
  const {
    state,
    selectedDate,
    setSelectedDate,
    toggleRechargeDate,
    addScheduledTask,
    toggleScheduledTask,
    deleteScheduledTask,
  } = useStudy();

  const [adding, setAdding] = useState(false);
  const [slot, setSlot] = useState('AM');
  const [title, setTitle] = useState('');
  const [hours, setHours] = useState('');
  const [isRest, setIsRest] = useState(false);

  const allTasks = state.scheduledTasks ?? [];
  const rechargeDates = state.rechargeDates ?? [];
  const isRecharge = rechargeDates.includes(selectedDate);

  const dayTasks = useMemo(
    () => allTasks.filter((t) => t.date === selectedDate),
    [allTasks, selectedDate]
  );

  const otherScheduledDates = useMemo(() => {
    const map = new Map<string, { count: number; done: number }>();
    for (const t of allTasks) {
      if (t.date === selectedDate) continue;
      const prev = map.get(t.date) ?? { count: 0, done: 0 };
      prev.count += 1;
      if (t.done || t.isRest) prev.done += 1;
      map.set(t.date, prev);
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(0, 6);
  }, [allTasks, selectedDate]);

  const doneCount = dayTasks.filter((t) => t.done || t.isRest).length;
  const totalHours = useMemo(() => {
    const sum = dayTasks.reduce(
      (acc, t) => (!t.isRest && typeof t.hours === 'number' ? acc + t.hours : acc),
      0
    );
    return Math.round(sum * 10) / 10;
  }, [dayTasks]);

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

  return (
    <section aria-label="Scheduled sprint tasks" className="pr-panel p-5 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2.5">
        <div>
          <h2 className="pr-heading-sm text-base font-bold text-ink">
            Scheduled Sprints
          </h2>
          <p className="mt-0.5 text-xs text-ink-muted tabular-nums">
            {dayTasks.length === 0 ? (
              isRecharge ? (
                'Protected recharge day — light review only.'
              ) : (
                'No sprint tasks assigned for this date yet.'
              )
            ) : (
              <>
                <span className="font-semibold text-ink">
                  {doneCount}/{dayTasks.length}
                </span>{' '}
                completed
                {totalHours > 0 && (
                  <>
                    <span aria-hidden="true"> · </span>
                    <span>{totalHours}h planned</span>
                  </>
                )}
                {isRecharge && (
                  <>
                    <span aria-hidden="true"> · </span>
                    <span className="text-boards font-medium">Recharge ○</span>
                  </>
                )}
              </>
            )}
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => toggleRechargeDate(selectedDate)}
            className={`pr-pill inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              isRecharge
                ? 'bg-boards-soft text-boards font-semibold'
                : 'border border-line bg-surface text-ink-secondary hover:border-line-strong hover:text-ink'
            }`}
          >
            <Moon className="h-3 w-3" aria-hidden="true" />
            <span>{isRecharge ? 'Recharge ○' : 'Mark Recharge'}</span>
          </button>

          <button
            type="button"
            onClick={() => setAdding((v) => !v)}
            className="pr-pill inline-flex items-center gap-1 bg-surface-muted px-3 py-1.5 text-xs font-semibold text-ink hover:bg-primary hover:text-primary-ink transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{adding ? 'Cancel' : 'Add'}</span>
          </button>
        </div>
      </div>

      {adding && (
        <form onSubmit={handleAdd} className="space-y-2.5 border-t border-line/70 pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1">
              {SLOT_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setSlot(preset)}
                  className={`pr-pill px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                    slot === preset
                      ? 'bg-primary text-primary-ink'
                      : 'border border-line bg-surface text-ink-secondary hover:text-ink'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
            <label className="inline-flex items-center gap-1.5 text-xs text-ink-secondary cursor-pointer">
              <input
                type="checkbox"
                checked={isRest}
                onChange={(e) => setIsRest(e.target.checked)}
                className="h-3.5 w-3.5 accent-primary"
              />
              <span>Rest slot (○)</span>
            </label>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <input
              type="text"
              value={slot}
              onChange={(e) => setSlot(e.target.value)}
              placeholder="Slot"
              aria-label="Slot label"
              className="pr-control sm:w-20 px-3 py-2 text-xs text-ink"
            />
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={isRest ? 'Rest note (e.g., Off — weekly reset)' : 'Task for this sprint…'}
              className="pr-control flex-1 px-3 py-2 text-xs text-ink placeholder:text-ink-muted"
            />
            {!isRest && (
              <input
                type="number"
                step="0.25"
                min="0.25"
                max="12"
                value={hours}
                onChange={(e) => setHours(e.target.value)}
                placeholder="Hrs"
                aria-label="Planned hours"
                className="pr-control sm:w-18 px-2.5 py-2 text-xs tabular-nums text-ink placeholder:text-ink-muted"
              />
            )}
            <button
              type="submit"
              disabled={!title.trim()}
              className="pr-pill bg-primary px-4 py-2 text-xs font-semibold text-primary-ink disabled:opacity-45 cursor-pointer whitespace-nowrap"
            >
              Save
            </button>
          </div>
        </form>
      )}

      {dayTasks.length > 0 && (
        <ul className="divide-y divide-line/60 border-t border-line/70">
          {dayTasks.map((task) => (
            <li
              key={task.id}
              className="group flex items-center justify-between gap-3 py-2.5 text-xs"
            >
              <button
                type="button"
                onClick={() => toggleScheduledTask(task.id)}
                className="flex min-w-0 flex-1 items-start gap-3 text-left cursor-pointer"
              >
                <span
                  className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border sm:h-4 sm:w-4 ${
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
              <button
                type="button"
                onClick={() => deleteScheduledTask(task.id)}
                aria-label={`Delete task ${task.title}`}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-ink-muted opacity-65 hover:opacity-100 hover:bg-surface-muted hover:text-alert cursor-pointer transition-opacity sm:h-7 sm:w-7 sm:opacity-40"
              >
                <Trash2 className="h-4 w-4 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {otherScheduledDates.length > 0 && (
        <div className="border-t border-line/70 pt-3 space-y-2">
          <p className="text-[11px] font-medium text-ink-muted">
            Jump to other scheduled days
          </p>
          <div className="flex flex-wrap gap-1.5">
            {otherScheduledDates.map(([dateKey, meta]) => (
              <button
                key={dateKey}
                type="button"
                onClick={() => setSelectedDate(dateKey)}
                className="pr-pill border border-line bg-surface px-2.5 py-1 text-[11px] font-medium text-ink-secondary hover:border-line-strong hover:text-ink transition-colors tabular-nums cursor-pointer whitespace-nowrap"
              >
                {shortDateLabel(dateKey)}
                <span className="ml-1 font-mono text-[10px] text-ink-muted">
                  {meta.done}/{meta.count}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
