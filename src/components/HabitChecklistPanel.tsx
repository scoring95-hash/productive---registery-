import React, { useMemo, useState } from 'react';
import { Check, Moon, Plus, Trash2 } from 'lucide-react';
import { HabitMark } from '../types/study';
import { useStudy } from '../context/StudyContext';
import { getWeekDateKeys } from '../utils/storage';

function markDisplay(mark: HabitMark | undefined): {
  symbol: string;
  label: string;
  cls: string;
} {
  switch (mark) {
    case 'done':
      return {
        symbol: '✓',
        label: 'Done',
        cls: 'border-primary bg-primary text-primary-ink font-bold',
      };
    case 'miss':
      return {
        symbol: '·',
        label: 'Reset tomorrow',
        cls: 'border-line-strong bg-surface-muted text-ink font-bold',
      };
    case 'rest':
      return {
        symbol: '○',
        label: 'Planned recharge',
        cls: 'border-boards/45 bg-boards-soft text-boards font-bold',
      };
    default:
      return {
        symbol: '',
        label: 'Unmarked',
        cls: 'border-line bg-surface text-ink-muted hover:border-line-strong hover:bg-surface-muted/60',
      };
  }
}

export function HabitChecklistPanel() {
  const {
    state,
    selectedDate,
    setSelectedDate,
    addHabit,
    deleteHabit,
    cycleHabitMark,
    setHabitMark,
    setPlanImportOpen,
  } = useStudy();

  const [adding, setAdding] = useState(false);
  const [newLabel, setNewLabel] = useState('');
  const [newDetail, setNewDetail] = useState('');

  const habits = state.habits ?? [];
  const habitLogs = state.habitLogs ?? {};
  const rechargeDates = state.rechargeDates ?? [];
  const dayLog = habitLogs[selectedDate] ?? {};
  const isRecharge = rechargeDates.includes(selectedDate);
  const weekKeys = useMemo(() => getWeekDateKeys(selectedDate), [selectedDate]);

  const stats = useMemo(() => {
    const doneToday = habits.filter((h) => dayLog[h.id] === 'done').length;
    const greenMin =
      state.planMeta?.greenZoneMin && state.planMeta.greenZoneMin > 0
        ? state.planMeta.greenZoneMin
        : Math.max(1, Math.ceil(habits.length * 0.75));
    const inGreen = habits.length > 0 && doneToday >= greenMin;

    let weekDone = 0;
    let weekActive = 0;
    for (const k of weekKeys) {
      const dm = habitLogs[k] ?? {};
      for (const h of habits) {
        const m = dm[h.id];
        if (m === 'done') {
          weekDone += 1;
          weekActive += 1;
        } else if (m === 'miss') {
          weekActive += 1;
        }
      }
    }

    let totalDone = 0;
    let totalActiveLogged = 0;
    for (const day of Object.values(habitLogs)) {
      for (const h of habits) {
        const m = day[h.id];
        if (m === 'done') {
          totalDone += 1;
          totalActiveLogged += 1;
        } else if (m === 'miss') {
          totalActiveLogged += 1;
        }
      }
    }

    const denom =
      state.planMeta?.activeHabitBoxes && state.planMeta.activeHabitBoxes > 0
        ? state.planMeta.activeHabitBoxes
        : totalActiveLogged;
    const scorePct = denom > 0 ? Math.min(100, Math.round((totalDone / denom) * 100)) : 0;

    return { doneToday, greenMin, inGreen, weekDone, weekActive, totalDone, denom, scorePct };
  }, [habits, dayLog, habitLogs, weekKeys, state.planMeta?.activeHabitBoxes, state.planMeta?.greenZoneMin]);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLabel.trim()) return;
    addHabit(newLabel, newDetail);
    setNewLabel('');
    setNewDetail('');
    setAdding(false);
  };

  const handleMarkDayRest = () => {
    for (const h of habits) {
      if (!dayLog[h.id]) {
        setHabitMark(selectedDate, h.id, 'rest');
      }
    }
  };

  const handleMarkAllDoneToday = () => {
    for (const h of habits) {
      if (dayLog[h.id] !== 'done') {
        setHabitMark(selectedDate, h.id, 'done');
      }
    }
  };

  const allDoneToday = habits.length > 0 && stats.doneToday === habits.length;
  const hasUnmarkedToday = habits.some((h) => !dayLog[h.id]);

  return (
    <section aria-label="Daily habits matrix" className="pr-panel p-5 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="pr-heading-sm text-base font-bold text-ink">
            Daily Habits
          </h2>
          <p className="mt-0.5 text-xs text-ink-muted tabular-nums">
            {habits.length === 0 ? (
              'Track recurring habits across the week or import them with your plan.'
            ) : (
              <>
                <span className="font-semibold text-ink">
                  {stats.doneToday}/{habits.length}
                </span>{' '}
                today
                <span aria-hidden="true"> · </span>
                <span>{stats.weekDone} this week</span>
                {stats.denom > 0 && (
                  <>
                    <span aria-hidden="true"> · </span>
                    <span>
                      Score {stats.scorePct}% ({stats.totalDone}/{stats.denom})
                    </span>
                  </>
                )}
                <span aria-hidden="true"> · </span>
                <span className={stats.inGreen ? 'font-semibold text-ink' : ''}>
                  {stats.inGreen
                    ? 'Green zone met'
                    : isRecharge
                      ? 'Recharge day'
                      : `Target ${stats.greenMin}+`}
                </span>
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {habits.length > 0 && isRecharge && hasUnmarkedToday && (
            <button
              type="button"
              onClick={handleMarkDayRest}
              className="pr-pill inline-flex items-center gap-1 border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink-secondary hover:border-line-strong hover:text-ink cursor-pointer whitespace-nowrap"
            >
              <Moon className="h-3 w-3" aria-hidden="true" />
              <span>Fill ○ Rest</span>
            </button>
          )}
          {habits.length > 0 && !allDoneToday && (
            <button
              type="button"
              onClick={handleMarkAllDoneToday}
              className="pr-pill inline-flex items-center gap-1 border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink-secondary hover:border-line-strong hover:text-ink cursor-pointer whitespace-nowrap"
            >
              <Check className="h-3 w-3" aria-hidden="true" />
              <span>All ✓</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setAdding((v) => !v)}
            className="pr-pill inline-flex items-center gap-1 bg-surface-muted px-3 py-1.5 text-xs font-semibold text-ink hover:bg-primary hover:text-primary-ink transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{adding ? 'Cancel' : 'Add Habit'}</span>
          </button>
        </div>
      </div>

      {habits.length > 0 && (
        <div className="pr-progress-track h-1.5 w-full">
          <div
            style={{
              width: `${
                stats.denom > 0
                  ? stats.scorePct
                  : Math.round((stats.doneToday / Math.max(1, habits.length)) * 100)
              }%`,
              backgroundColor: 'var(--accent-primary)',
            }}
            className="h-full rounded-full transition-[width] duration-200"
          />
        </div>
      )}

      {adding && (
        <form onSubmit={handleAdd} className="flex flex-col gap-2 pt-1 sm:flex-row sm:items-center">
          <input
            type="text"
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
            placeholder="Habit name (e.g., Deep focus, Walk)"
            className="pr-control flex-1 px-3 py-2 text-xs text-ink placeholder:text-ink-muted"
          />
          <input
            type="text"
            value={newDetail}
            onChange={(e) => setNewDetail(e.target.value)}
            placeholder="Target or time (optional)"
            className="pr-control sm:w-44 px-3 py-2 text-xs text-ink placeholder:text-ink-muted"
          />
          <button
            type="submit"
            disabled={!newLabel.trim()}
            className="pr-pill bg-primary px-4 py-2 text-xs font-semibold text-primary-ink disabled:opacity-45 cursor-pointer whitespace-nowrap"
          >
            Save Habit
          </button>
        </form>
      )}

      {habits.length === 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line/70 pt-4 text-xs text-ink-muted">
          <span>No habits configured yet. Add one manually or paste a full plan.</span>
          <button
            type="button"
            onClick={() => setPlanImportOpen(true)}
            className="pr-pill border border-line bg-surface px-3.5 py-1.5 text-xs font-semibold text-ink hover:bg-surface-muted cursor-pointer whitespace-nowrap"
          >
            Import Plan
          </button>
        </div>
      ) : (
        <>
          {/* Mobile: Day scroller + large tappable habit rows (no horizontal table scroll) */}
          <div className="space-y-3 sm:hidden">
            <div className="grid grid-cols-7 gap-1" aria-label="Select day">
              {weekKeys.map((key) => {
                const dt = new Date(`${key}T12:00:00`);
                const dayShort = dt.toLocaleDateString(undefined, { weekday: 'narrow' });
                const dayNum = key.slice(8);
                const isSelected = key === selectedDate;
                const dayIsRecharge = rechargeDates.includes(key);
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setSelectedDate(key)}
                    aria-pressed={isSelected}
                    className={`flex min-h-[46px] flex-col items-center justify-center rounded-xl border text-[11px] transition-colors cursor-pointer ${
                      isSelected
                        ? 'border-primary bg-primary text-primary-ink font-semibold'
                        : dayIsRecharge
                          ? 'border-boards/40 bg-boards-soft text-boards'
                          : 'border-line bg-surface text-ink-muted'
                    }`}
                  >
                    <span className="leading-none">{dayShort}</span>
                    <span className="mt-0.5 font-mono text-[10px] font-semibold tabular-nums leading-none">
                      {dayNum}
                    </span>
                  </button>
                );
              })}
            </div>

            <ul className="divide-y divide-line/70 border-t border-line/70">
              {habits.map((h) => {
                const mark = dayLog[h.id];
                const ui = markDisplay(mark);
                const rowDone = weekKeys.filter((k) => habitLogs[k]?.[h.id] === 'done').length;
                const rowRest = weekKeys.filter((k) => habitLogs[k]?.[h.id] === 'rest').length;
                const rowDenom = Math.max(1, 7 - rowRest);
                return (
                  <li key={h.id} className="flex items-center justify-between gap-2.5 py-2.5">
                    <button
                      type="button"
                      onClick={() => cycleHabitMark(selectedDate, h.id)}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left cursor-pointer"
                    >
                      <span
                        className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border text-sm transition-transform active:scale-95 ${ui.cls}`}
                        aria-hidden="true"
                      >
                        {ui.symbol}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-ink leading-tight">
                          {h.label}
                        </p>
                        <p className="mt-0.5 text-xs text-ink-muted tabular-nums">
                          <span>{ui.label}</span>
                          <span aria-hidden="true"> · </span>
                          <span className="font-mono">{rowDone}/{rowDenom} wk</span>
                          {h.detail && (
                            <>
                              <span aria-hidden="true"> · </span>
                              <span>{h.detail}</span>
                            </>
                          )}
                        </p>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteHabit(h.id)}
                      aria-label={`Remove habit ${h.label}`}
                      className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-ink-muted hover:bg-surface-muted hover:text-alert cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Tablet & Desktop: full 7-day matrix */}
          <div className="hidden overflow-x-auto -mx-1 px-1 sm:block">
            <table className="w-full min-w-[460px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-line text-[11px] font-medium text-ink-muted">
                  <th className="py-2 pr-3 font-medium">Habit</th>
                  {weekKeys.map((key) => {
                    const dt = new Date(`${key}T12:00:00`);
                    const dayShort = dt.toLocaleDateString(undefined, { weekday: 'short' });
                    const dayNum = key.slice(8);
                    const isSelected = key === selectedDate;
                    const dayIsRecharge = rechargeDates.includes(key);
                    return (
                      <th key={key} className="w-10 px-1 py-2 text-center font-medium">
                        <button
                          type="button"
                          onClick={() => setSelectedDate(key)}
                          title={`Jump to ${key}${dayIsRecharge ? ' (Recharge day)' : ''}`}
                          className={`mx-auto flex w-9 flex-col items-center rounded-xl py-1 transition-colors cursor-pointer ${
                            isSelected
                              ? 'bg-primary text-primary-ink'
                              : 'text-ink-muted hover:bg-surface-muted hover:text-ink'
                          }`}
                        >
                          <span className="text-[10px] leading-tight">{dayShort}</span>
                          <span className="font-mono text-[10px] font-semibold tabular-nums leading-tight">
                            {dayNum}
                            {dayIsRecharge && !isSelected ? '°' : ''}
                          </span>
                        </button>
                      </th>
                    );
                  })}
                  <th className="w-12 pl-2 py-2 text-right font-medium">Week</th>
                  <th className="w-8 pl-1 py-2" aria-label="Actions" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line/60">
                {habits.map((h) => {
                  const rowDone = weekKeys.filter((k) => habitLogs[k]?.[h.id] === 'done').length;
                  const rowRest = weekKeys.filter((k) => habitLogs[k]?.[h.id] === 'rest').length;
                  const rowDenom = Math.max(1, 7 - rowRest);
                  return (
                    <tr key={h.id} className="group transition-colors hover:bg-surface-muted/30">
                      <td className="py-2.5 pr-3">
                        <p className="font-semibold text-ink leading-tight">{h.label}</p>
                        {h.detail && (
                          <p className="mt-0.5 text-[11px] text-ink-muted leading-tight">
                            {h.detail}
                          </p>
                        )}
                      </td>
                      {weekKeys.map((key) => {
                        const mark = habitLogs[key]?.[h.id];
                        const ui = markDisplay(mark);
                        const isSelected = key === selectedDate;
                        return (
                          <td key={key} className="px-1 py-2 text-center">
                            <button
                              type="button"
                              onClick={() => cycleHabitMark(key, h.id)}
                              aria-label={`${h.label} on ${key}: ${ui.label}. Tap to cycle.`}
                              title={`${ui.label} — click to cycle`}
                              className={`mx-auto inline-flex h-8 w-8 items-center justify-center rounded-lg border text-xs transition-transform duration-150 active:scale-95 cursor-pointer ${ui.cls} ${
                                isSelected ? 'ring-1 ring-primary/35 ring-offset-1 ring-offset-surface' : ''
                              }`}
                            >
                              {ui.symbol}
                            </button>
                          </td>
                        );
                      })}
                      <td className="pl-2 py-2.5 text-right font-mono text-[11px] font-medium tabular-nums text-ink-secondary whitespace-nowrap">
                        {rowDone}/{rowDenom}
                      </td>
                      <td className="pl-1 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => deleteHabit(h.id)}
                          aria-label={`Remove habit ${h.label}`}
                          className="p-1 text-ink-muted opacity-40 hover:opacity-100 hover:text-alert cursor-pointer transition-opacity"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <p className="text-[11px] text-ink-muted">
            Click any cell to cycle: <span className="font-semibold text-ink">✓</span> Done ·{' '}
            <span className="font-semibold text-ink">·</span> Reset tomorrow ·{' '}
            <span className="font-semibold text-boards">○</span> Planned recharge
          </p>
        </>
      )}
    </section>
  );
}
