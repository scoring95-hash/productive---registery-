import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  Moon,
  Pencil,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { HabitDef, HabitMark, MonthNote } from '../types/study';
import {
  downloadHabitMatrixCsv,
  formatMonthLabel,
  isValidMonthKey,
  shiftMonthKey,
  toMonthKey,
} from '../utils/monthlyArchive';

interface MonthlyHabitMatrixProps {
  habits: HabitDef[];
  habitLogs: Record<string, Record<string, HabitMark>>;
  rechargeDates: string[];
  selectedDate: string;
  monthNotes?: Record<string, MonthNote>;
  onSelectDate: (dateKey: string) => void;
  onCycleMark: (dateKey: string, habitId: string) => void;
  onSetMark?: (dateKey: string, habitId: string, mark: HabitMark | undefined) => void;
  onToggleRecharge: (dateKey: string) => void;
  onUpdateHabit?: (id: string, patch: { label?: string; detail?: string }) => void;
  onMoveHabit?: (id: string, direction: 'left' | 'right') => void;
  onDeleteHabit: (habitId: string) => void;
  onChangeMonthNote?: (monthKey: string, patch: Partial<MonthNote>) => void;
  onAddStarterRoutine?: () => void;
  customActiveBoxes?: number;
}

const ROW_HEIGHT_PX = 38;
const GRAPH_WIDTH_PX = 160;
const GRAPH_PAD_X = 12;

function habitShortCode(label: string): string {
  const clean = label.trim().replace(/[^a-zA-Z0-9\s]/g, '');
  if (!clean) return 'HAB';
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length === 1) {
    return words[0].slice(0, 3).toUpperCase();
  }
  if (words[0].length <= 3) {
    return words[0].toUpperCase();
  }
  return words
    .slice(0, 3)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
}

function getMonthDateKeys(monthKey: string): string[] {
  const safe = isValidMonthKey(monthKey) ? monthKey : toMonthKey('');
  const [yStr, mStr] = safe.split('-');
  const year = Number(yStr);
  const monthIdx = Number(mStr) - 1;
  const daysInMonth = new Date(year, monthIdx + 1, 0).getDate();
  const keys: string[] = [];
  for (let d = 1; d <= daysInMonth; d++) {
    keys.push(`${year}-${String(monthIdx + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
  }
  return keys;
}

function cellVisual(mark: HabitMark | undefined, isRechargeRow: boolean): {
  symbol: string;
  label: string;
  cls: string;
} {
  switch (mark) {
    case 'done':
      return {
        symbol: '✓',
        label: 'Done',
        cls: 'bg-primary text-primary-ink border-primary font-bold shadow-[0_1px_2px_rgba(0,0,0,0.08)]',
      };
    case 'miss':
      return {
        symbol: '·',
        label: 'Reset tomorrow',
        cls: 'bg-surface-muted text-ink border-line-strong font-bold',
      };
    case 'rest':
      return {
        symbol: '○',
        label: 'Planned recharge',
        cls: 'bg-boards-soft text-boards border-boards/45 font-bold',
      };
    default:
      return {
        symbol: '',
        label: isRechargeRow ? 'Recharge day (unmarked)' : 'Unmarked',
        cls: isRechargeRow
          ? 'bg-boards-soft/35 border-boards/25 text-boards/70 hover:bg-boards-soft/70'
          : 'bg-surface/80 border-line/70 hover:border-line-strong hover:bg-surface-muted/60',
      };
  }
}

export function MonthlyHabitMatrix({
  habits,
  habitLogs,
  rechargeDates,
  selectedDate,
  monthNotes,
  onSelectDate,
  onCycleMark,
  onSetMark,
  onToggleRecharge,
  onUpdateHabit,
  onMoveHabit,
  onDeleteHabit,
  onChangeMonthNote,
  onAddStarterRoutine,
  customActiveBoxes,
}: MonthlyHabitMatrixProps) {
  const [monthKey, setMonthKey] = useState<string>(() => toMonthKey(selectedDate));
  const [hoveredDay, setHoveredDay] = useState<string | null>(null);
  const [editingHabitId, setEditingHabitId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [editDetail, setEditDetail] = useState('');

  const monthDates = useMemo(() => getMonthDateKeys(monthKey), [monthKey]);
  const rechargeSet = useMemo(() => new Set(rechargeDates), [rechargeDates]);
  const monthNote = monthNotes?.[monthKey];
  const currentMonthKey = toMonthKey(selectedDate);
  const isSelectedDateInMonth = selectedDate.startsWith(`${monthKey}-`);
  const isSelectedRecharge = rechargeSet.has(selectedDate);

  const matrix = useMemo(() => {
    const habitTotals: number[] = habits.map(() => 0);
    const habitRestCounts: number[] = habits.map(() => 0);
    const habitOutOf: number[] = habits.map(() => monthDates.length);
    const habitRates: number[] = habits.map(() => 0);

    let totalTicks = 0;
    let totalRestCells = 0;
    let activeDaysWithLogs = 0;

    const rows = monthDates.map((dateKey, idx) => {
      const dm = habitLogs[dateKey] ?? {};
      const isRecharge = rechargeSet.has(dateKey);
      let dayDone = 0;
      let dayLogged = 0;

      habits.forEach((h, hIdx) => {
        const mark = dm[h.id];
        if (mark === 'done') {
          dayDone += 1;
          dayLogged += 1;
          habitTotals[hIdx] += 1;
          totalTicks += 1;
        } else if (mark === 'miss') {
          dayLogged += 1;
        } else if (mark === 'rest') {
          dayLogged += 1;
          habitRestCounts[hIdx] += 1;
          totalRestCells += 1;
        }
      });

      if (dayLogged > 0) activeDaysWithLogs += 1;

      const dt = new Date(`${dateKey}T12:00:00`);
      const weekdayShort = dt.toLocaleDateString(undefined, { weekday: 'short' }).slice(0, 2);
      const dayNumber = idx + 1;

      return {
        dateKey,
        dayNumber,
        weekdayShort,
        isRecharge,
        isSelected: dateKey === selectedDate,
        dayDone,
        dayLogged,
      };
    });

    habits.forEach((_, hIdx) => {
      const outOf = Math.max(1, monthDates.length - habitRestCounts[hIdx]);
      habitOutOf[hIdx] = outOf;
      habitRates[hIdx] = Math.round((habitTotals[hIdx] / outOf) * 100);
    });

    const computedActiveBoxes = Math.max(
      0,
      monthDates.length * habits.length - totalRestCells
    );
    const activeBoxes =
      customActiveBoxes && customActiveBoxes > 0 && customActiveBoxes <= monthDates.length * habits.length
        ? customActiveBoxes
        : computedActiveBoxes;

    const scoreOfMonth =
      activeBoxes > 0 ? Math.min(100, Math.round((totalTicks / activeBoxes) * 100)) : 0;

    const bestDayCount = rows.reduce((m, r) => Math.max(m, r.dayDone), 0);

    return {
      rows,
      habitTotals,
      habitOutOf,
      habitRates,
      totalTicks,
      activeBoxes,
      scoreOfMonth,
      activeDaysWithLogs,
      bestDayCount,
    };
  }, [habits, habitLogs, monthDates, rechargeSet, selectedDate, customActiveBoxes]);

  const momentumSegments = useMemo(() => {
    const maxCount = Math.max(1, habits.length);
    const usableW = GRAPH_WIDTH_PX - GRAPH_PAD_X * 2;
    const segments: Array<Array<{ x: number; y: number; done: number; dateKey: string }>> = [];
    let current: Array<{ x: number; y: number; done: number; dateKey: string }> = [];

    matrix.rows.forEach((row, idx) => {
      const y = idx * ROW_HEIGHT_PX + ROW_HEIGHT_PX / 2;
      if (row.dayLogged > 0) {
        const x = GRAPH_PAD_X + (row.dayDone / maxCount) * usableW;
        current.push({ x, y, done: row.dayDone, dateKey: row.dateKey });
      } else if (current.length > 0) {
        segments.push(current);
        current = [];
      }
    });
    if (current.length > 0) segments.push(current);
    return segments;
  }, [matrix.rows, habits.length]);

  const maxTicksAxis = Math.max(1, habits.length);
  const svgHeight = matrix.rows.length * ROW_HEIGHT_PX;
  const usableGraphW = GRAPH_WIDTH_PX - GRAPH_PAD_X * 2;

  const startEditHabit = (h: HabitDef) => {
    setEditingHabitId(h.id);
    setEditLabel(h.label);
    setEditDetail(h.detail || '');
  };

  const saveEditHabit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingHabitId || !onUpdateHabit || !editLabel.trim()) return;
    onUpdateHabit(editingHabitId, { label: editLabel, detail: editDetail });
    setEditingHabitId(null);
  };

  const handleBulkToday = (mark: 'done' | 'rest') => {
    if (!onSetMark) return;
    for (const h of habits) {
      const existing = habitLogs[selectedDate]?.[h.id];
      if (mark === 'rest' && existing) continue;
      if (existing !== mark) onSetMark(selectedDate, h.id, mark);
    }
  };

  return (
    <div className="space-y-5">
      {/* Editorial Top Bar: Month Switcher + Quick Actions + Score of the Month */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="pr-segmented inline-flex items-center gap-1 rounded-full p-1">
              <button
                type="button"
                onClick={() => setMonthKey((m) => shiftMonthKey(m, -1))}
                aria-label="Previous month"
                className="pr-pill inline-flex h-7 w-7 items-center justify-center text-ink-secondary hover:bg-surface hover:text-ink cursor-pointer"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <span className="min-w-[132px] px-2 text-center text-xs font-semibold text-ink tabular-nums">
                {formatMonthLabel(monthKey)}
              </span>
              <button
                type="button"
                onClick={() => setMonthKey((m) => shiftMonthKey(m, 1))}
                aria-label="Next month"
                className="pr-pill inline-flex h-7 w-7 items-center justify-center text-ink-secondary hover:bg-surface hover:text-ink cursor-pointer"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {monthKey !== currentMonthKey && (
              <button
                type="button"
                onClick={() => setMonthKey(currentMonthKey)}
                className="pr-pill px-2.5 py-1 text-[11px] font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink cursor-pointer"
              >
                This month
              </button>
            )}

            {habits.length > 0 && onSetMark && isSelectedDateInMonth && (
              <>
                <button
                  type="button"
                  onClick={() => handleBulkToday('done')}
                  className="pr-pill inline-flex items-center gap-1 border border-line bg-surface px-2.5 py-1 text-[11px] font-medium text-ink hover:border-line-strong hover:bg-surface-muted cursor-pointer"
                >
                  <Check className="h-3 w-3" aria-hidden="true" />
                  <span>Fill {selectedDate.slice(8)}</span>
                </button>
                {isSelectedRecharge && (
                  <button
                    type="button"
                    onClick={() => handleBulkToday('rest')}
                    className="pr-pill inline-flex items-center gap-1 border border-boards/40 bg-boards-soft/60 px-2.5 py-1 text-[11px] font-medium text-boards hover:bg-boards-soft cursor-pointer"
                  >
                    <Moon className="h-3 w-3" aria-hidden="true" />
                    <span>Fill ○ Rest</span>
                  </button>
                )}
              </>
            )}

            {habits.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  downloadHabitMatrixCsv(monthKey, habits, habitLogs, rechargeDates)
                }
                className="pr-pill inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-ink-secondary hover:bg-surface-muted hover:text-ink cursor-pointer"
              >
                <FileSpreadsheet className="h-3 w-3" aria-hidden="true" />
                <span>Export CSV</span>
              </button>
            )}
          </div>

          <p className="text-[11px] text-ink-muted">
            <span className="font-semibold text-ink">✓</span> Done
            <span aria-hidden="true"> · </span>
            <span className="font-semibold text-ink">·</span> Reset tomorrow
            <span aria-hidden="true"> · </span>
            <span className="font-semibold text-boards">○</span> Planned recharge
            <span className="hidden sm:inline" aria-hidden="true"> · </span>
            <span className="hidden sm:inline">Click any weekday to toggle a recharge day</span>
          </p>
        </div>

        {/* Score of the Month card (inspired by PDF top-right scoreboard) */}
        <div className="w-full min-w-0 rounded-2xl sm:min-w-[196px] lg:w-auto bg-surface-muted/55 px-4 py-2.5">
          <div className="flex items-baseline justify-between gap-4">
            <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-ink-muted">
              Score of the month
            </span>
            <span className="font-mono text-lg font-bold text-ink tabular-nums leading-none">
              {matrix.scoreOfMonth}
              <span className="ml-0.5 text-xs font-medium text-ink-muted">/100</span>
            </span>
          </div>
          <div className="pr-progress-track mt-2 h-1.5 w-full">
            <div
              className="h-full rounded-full transition-[width] duration-300"
              style={{
                width: `${matrix.scoreOfMonth}%`,
                backgroundColor: 'var(--accent-primary)',
              }}
            />
          </div>
        </div>
      </div>

      {/* Monthly Targets & Memorable Moments (inspired by Page 1 header of PDF) */}
      {onChangeMonthNote && (
        <div className="grid grid-cols-1 gap-2.5 rounded-2xl bg-surface-muted/35 p-3.5 sm:grid-cols-3">
          <div className="space-y-1">
            <label
              htmlFor={`month-target-1-${monthKey}`}
              className="text-[10px] font-semibold uppercase tracking-[0.07em] text-ink-muted"
            >
              Target 1
            </label>
            <input
              id={`month-target-1-${monthKey}`}
              type="text"
              maxLength={120}
              value={monthNote?.target1 ?? ''}
              onChange={(e) => onChangeMonthNote(monthKey, { target1: e.target.value })}
              placeholder="Primary goal for this month"
              className="pr-control w-full px-3 py-1.5 text-xs text-ink placeholder:text-ink-muted"
            />
          </div>
          <div className="space-y-1">
            <label
              htmlFor={`month-target-2-${monthKey}`}
              className="text-[10px] font-semibold uppercase tracking-[0.07em] text-ink-muted"
            >
              Target 2
            </label>
            <input
              id={`month-target-2-${monthKey}`}
              type="text"
              maxLength={120}
              value={monthNote?.target2 ?? ''}
              onChange={(e) => onChangeMonthNote(monthKey, { target2: e.target.value })}
              placeholder="Second milestone (optional)"
              className="pr-control w-full px-3 py-1.5 text-xs text-ink placeholder:text-ink-muted"
            />
          </div>
          <div className="space-y-1">
            <label
              htmlFor={`month-reflection-${monthKey}`}
              className="text-[10px] font-semibold uppercase tracking-[0.07em] text-ink-muted"
            >
              Memorable moments
            </label>
            <input
              id={`month-reflection-${monthKey}`}
              type="text"
              maxLength={220}
              value={monthNote?.reflection ?? ''}
              onChange={(e) => onChangeMonthNote(monthKey, { reflection: e.target.value })}
              placeholder="Wins & notes saved in your monthly file"
              className="pr-control w-full px-3 py-1.5 text-xs text-ink placeholder:text-ink-muted"
            />
          </div>
        </div>
      )}

      {habits.length === 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-surface-muted/45 px-4 py-5 text-xs text-ink-secondary">
          <span>
            Add habits to unlock the full 31-day sheet with momentum graph and monthly score.
          </span>
          {onAddStarterRoutine && (
            <button
              type="button"
              onClick={onAddStarterRoutine}
              className="pr-pill inline-flex items-center gap-1.5 bg-primary px-3.5 py-2 text-xs font-semibold text-primary-ink hover:bg-primary-hover cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Load Balanced 8-Habit Routine</span>
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="space-y-2 sm:hidden">
            <p className="text-[11px] font-medium text-ink-muted">
              Swipe sideways for every habit and the momentum graph.
            </p>
            <div className="flex flex-wrap gap-x-3 gap-y-1.5 text-xs text-ink-secondary">
              {habits.map((h, idx) => (
                <span key={h.id} className="inline-flex items-baseline gap-1">
                  <span className="font-mono text-[11px] font-bold text-ink tabular-nums">
                    {idx + 1}
                  </span>
                  <span>{h.label}</span>
                </span>
              ))}
            </div>
          </div>

          {/* Full Monthly Matrix + Live Vertical Momentum Graph */}
          {/* Sticky stacking inside: corner z-30 > habit/graph headers z-20
              > day column z-10; .pr-habit-matrix-scroll isolates it all
              from app chrome (top bar, drawer, mobile dock). */}
          <div className="pr-dense-controls pr-habit-matrix-scroll max-h-[72dvh] overflow-auto rounded-2xl border border-line/70 bg-surface">
            <div className="min-w-max flex items-stretch">
              <table className="border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-line/80 bg-surface-muted/45 text-[10px] text-ink-muted">
                    <th className="sticky left-0 top-0 z-30 bg-surface-muted px-2.5 py-2 font-semibold text-ink w-[64px] border-r border-line/60">
                      Day
                    </th>
                    {habits.map((h, idx) => (
                      <th
                        key={h.id}
                        title={`${idx + 1}. ${h.label}${h.detail ? ` — ${h.detail}` : ''}`}
                        className="sticky top-0 z-20 w-[42px] bg-surface-muted px-0.5 py-1.5 text-center font-medium border-r border-line/40 last:border-r-0"
                      >
                        <div className="font-mono text-[10px] font-bold text-ink tabular-nums leading-tight">
                          {idx + 1}
                        </div>
                        <div className="text-[9px] tracking-[0.04em] text-ink-muted leading-tight mt-0.5">
                          {habitShortCode(h.label)}
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {matrix.rows.map((row) => {
                    const isHovered = hoveredDay === row.dateKey;
                    const rowBg = row.isRecharge
                      ? 'bg-boards-soft/40'
                      : row.isSelected
                        ? 'bg-primary-soft/45'
                        : isHovered
                          ? 'bg-surface-muted/40'
                          : '';
                    return (
                      <tr
                        key={row.dateKey}
                        onMouseEnter={() => setHoveredDay(row.dateKey)}
                        onMouseLeave={() => setHoveredDay(null)}
                        style={{ height: ROW_HEIGHT_PX }}
                        className={`border-b border-line/40 transition-colors ${rowBg}`}
                      >
                        <td
                          className={`pr-habit-sticky-day sticky left-0 z-10 px-1 border-r border-line/60 ${
                            row.isRecharge
                              ? 'pr-habit-sticky-day-recharge'
                              : row.isSelected
                                ? 'pr-habit-sticky-day-selected'
                                : ''
                          }`}
                        >
                          {/* Two equal, full-row-height hit areas inside the
                              64px column: select vs recharge never overlap. */}
                          <div className="flex items-stretch">
                            <button
                              type="button"
                              onClick={() => onSelectDate(row.dateKey)}
                              title={`Select ${row.dateKey}`}
                              aria-label={`Select ${row.dateKey}`}
                              aria-pressed={row.isSelected}
                              className={`inline-flex h-[34px] min-w-0 flex-1 items-center justify-center font-mono text-[11px] tabular-nums cursor-pointer ${
                                row.isSelected
                                  ? 'font-bold text-primary'
                                  : 'font-semibold text-ink hover:text-primary'
                              }`}
                            >
                              {row.dayNumber}
                            </button>
                            <button
                              type="button"
                              onClick={() => onToggleRecharge(row.dateKey)}
                              title={
                                row.isRecharge
                                  ? `${row.dateKey} is a planned recharge day — click to clear`
                                  : `Mark ${row.dateKey} as planned recharge day`
                              }
                              aria-label={
                                row.isRecharge
                                  ? `Clear planned recharge day ${row.dateKey}`
                                  : `Mark ${row.dateKey} as planned recharge day`
                              }
                              aria-pressed={row.isRecharge}
                              className={`inline-flex h-[34px] min-w-0 flex-1 items-center justify-center text-[9px] font-medium leading-none cursor-pointer transition-colors ${
                                row.isRecharge
                                  ? 'text-boards font-bold'
                                  : 'text-ink-muted hover:text-ink'
                              }`}
                            >
                              {row.isRecharge ? '○' : row.weekdayShort}
                            </button>
                          </div>
                        </td>

                        {habits.map((h) => {
                          const mark = habitLogs[row.dateKey]?.[h.id];
                          const ui = cellVisual(mark, row.isRecharge);
                          return (
                            <td
                              key={h.id}
                              className="p-0.5 text-center border-r border-line/30 last:border-r-0"
                            >
                              <button
                                type="button"
                                onClick={() => onCycleMark(row.dateKey, h.id)}
                                aria-label={`${h.label} on ${row.dateKey}: ${ui.label}`}
                                title={`${row.dateKey} · ${h.label}: ${ui.label}`}
                                className={`mx-auto inline-flex h-[34px] w-[36px] items-center justify-center rounded-md border text-[11px] leading-none transition-transform duration-100 active:scale-90 cursor-pointer ${ui.cls}`}
                              >
                                {ui.symbol}
                              </button>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t border-line/80 bg-surface-muted/40">
                    <td className="sticky left-0 z-10 bg-surface-muted px-2.5 py-1.5 text-[10px] font-semibold text-ink border-r border-line/60">
                      Total
                    </td>
                    {matrix.habitTotals.map((count, idx) => (
                      <td
                        key={habits[idx].id}
                        className="py-1.5 text-center font-mono text-[10px] font-bold text-ink tabular-nums border-r border-line/30 last:border-r-0"
                      >
                        {count}
                      </td>
                    ))}
                  </tr>
                  <tr className="border-t border-line/40 bg-surface-muted/25">
                    <td className="sticky left-0 z-10 bg-surface-muted px-2.5 py-1.5 text-[10px] font-medium text-ink-muted border-r border-line/60">
                      Out of
                    </td>
                    {matrix.habitOutOf.map((denom, idx) => (
                      <td
                        key={habits[idx].id}
                        className="py-1.5 text-center font-mono text-[10px] font-medium text-ink-muted tabular-nums border-r border-line/30 last:border-r-0"
                      >
                        {denom}
                      </td>
                    ))}
                  </tr>
                  <tr className="border-t border-line/40 bg-surface-muted/15">
                    <td className="sticky left-0 z-10 bg-surface-muted px-2.5 py-1.5 text-[10px] font-medium text-ink-muted border-r border-line/60">
                      Rate
                    </td>
                    {matrix.habitRates.map((pct, idx) => (
                      <td
                        key={habits[idx].id}
                        className={`py-1.5 text-center font-mono text-[10px] tabular-nums border-r border-line/30 last:border-r-0 ${
                          pct >= 75 ? 'font-semibold text-ink' : 'text-ink-muted'
                        }`}
                      >
                        {pct}%
                      </td>
                    ))}
                  </tr>
                </tfoot>
              </table>

              {/* Right: Vertical Momentum Graph aligned row-by-row */}
              <div className="flex shrink-0 flex-col border-l border-line/80 bg-surface-muted/15">
                {/* Sticky + opaque like the habit headers (z-20), so the
                    axis labels stay aligned instead of scrolling away
                    under/alongside them; height matches the header row. */}
                <div className="sticky top-0 z-20 flex h-[39px] flex-col justify-between border-b border-line/80 bg-surface-muted px-3 py-1">
                  <span className="text-center text-[10px] font-semibold text-ink">
                    Momentum graph
                  </span>
                  <div className="flex items-center justify-between font-mono text-[9px] text-ink-muted tabular-nums">
                    {Array.from({ length: maxTicksAxis + 1 }, (_, n) => (
                      <span
                        key={n}
                        className={
                          maxTicksAxis > 8 && n % 2 !== 0 && n !== maxTicksAxis
                            ? 'opacity-0'
                            : ''
                        }
                      >
                        {n}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="relative" style={{ width: GRAPH_WIDTH_PX, height: svgHeight }}>
                  <svg
                    width={GRAPH_WIDTH_PX}
                    height={svgHeight}
                    className="block"
                    role="img"
                    aria-label="Daily momentum graph across the month"
                  >
                    <defs>
                      <linearGradient id="prMomentumFill" x1="0" y1="0" x2="1" y2="0">
                        <stop offset="0%" stopColor="var(--accent-primary)" stopOpacity="0.02" />
                        <stop offset="100%" stopColor="var(--accent-primary)" stopOpacity="0.18" />
                      </linearGradient>
                    </defs>

                    {matrix.rows.map((row, idx) => {
                      const y = idx * ROW_HEIGHT_PX;
                      return (
                        <g key={row.dateKey}>
                          {row.isRecharge && (
                            <rect
                              x={0}
                              y={y}
                              width={GRAPH_WIDTH_PX}
                              height={ROW_HEIGHT_PX}
                              fill="var(--accent-boards-soft)"
                              opacity={0.5}
                            />
                          )}
                          {row.isSelected && !row.isRecharge && (
                            <rect
                              x={0}
                              y={y}
                              width={GRAPH_WIDTH_PX}
                              height={ROW_HEIGHT_PX}
                              fill="var(--accent-primary-soft)"
                              opacity={0.55}
                            />
                          )}
                          <line
                            x1={0}
                            y1={y + ROW_HEIGHT_PX}
                            x2={GRAPH_WIDTH_PX}
                            y2={y + ROW_HEIGHT_PX}
                            stroke="var(--border-subtle)"
                            strokeOpacity={0.55}
                            strokeWidth={1}
                          />
                        </g>
                      );
                    })}

                    {Array.from({ length: maxTicksAxis + 1 }, (_, n) => {
                      const x = GRAPH_PAD_X + (n / maxTicksAxis) * usableGraphW;
                      return (
                        <line
                          key={n}
                          x1={x}
                          y1={0}
                          x2={x}
                          y2={svgHeight}
                          stroke="var(--border-subtle)"
                          strokeOpacity={n === 0 || n === maxTicksAxis ? 0.85 : 0.45}
                          strokeDasharray={n === 0 || n === maxTicksAxis ? undefined : '2 3'}
                          strokeWidth={1}
                        />
                      );
                    })}

                    {momentumSegments.map((seg, sIdx) => {
                      if (seg.length < 2) return null;
                      const first = seg[0];
                      const last = seg[seg.length - 1];
                      const areaPoints = [
                        `${GRAPH_PAD_X},${first.y.toFixed(1)}`,
                        ...seg.map((pt) => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`),
                        `${GRAPH_PAD_X},${last.y.toFixed(1)}`,
                      ].join(' ');
                      return (
                        <polygon
                          key={`area-${sIdx}`}
                          points={areaPoints}
                          fill="url(#prMomentumFill)"
                        />
                      );
                    })}

                    {momentumSegments.map((seg, sIdx) => (
                      <polyline
                        key={sIdx}
                        fill="none"
                        stroke="var(--accent-primary)"
                        strokeWidth={2}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        points={seg.map((pt) => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(' ')}
                      />
                    ))}

                    {momentumSegments.flat().map((pt) => {
                      const active = hoveredDay === pt.dateKey || selectedDate === pt.dateKey;
                      return (
                        <circle
                          key={pt.dateKey}
                          cx={pt.x}
                          cy={pt.y}
                          r={active ? 4.4 : 3.1}
                          fill="var(--accent-primary)"
                          stroke="var(--bg-surface)"
                          strokeWidth={1.6}
                          className="cursor-pointer transition-all"
                          onMouseEnter={() => setHoveredDay(pt.dateKey)}
                          onMouseLeave={() => setHoveredDay(null)}
                          onClick={() => onSelectDate(pt.dateKey)}
                        >
                          <title>{`${pt.dateKey}: ${pt.done}/${habits.length} done`}</title>
                        </circle>
                      );
                    })}
                  </svg>
                </div>

                {/* Footer aligned with Total / Out of / Rate */}
                <div className="flex flex-1 flex-col justify-center border-t border-line/80 bg-surface-muted/35 px-3 py-1.5 text-center">
                  <span className="font-mono text-[10px] font-semibold text-ink tabular-nums">
                    {matrix.totalTicks} / {matrix.activeBoxes} ticks
                  </span>
                  <span className="text-[9px] text-ink-muted tabular-nums">
                    {matrix.activeDaysWithLogs} day{matrix.activeDaysWithLogs === 1 ? '' : 's'} logged
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Inline Edit Habit Form */}
          {editingHabitId && (
            <form
              onSubmit={saveEditHabit}
              className="flex flex-col gap-2 rounded-2xl bg-surface-muted/45 p-3.5 sm:flex-row sm:items-center"
            >
              <input
                type="text"
                required
                value={editLabel}
                onChange={(e) => setEditLabel(e.target.value)}
                placeholder="Habit name"
                className="pr-control min-w-0 flex-1 px-3 py-1.5 text-xs text-ink"
              />
              <input
                type="text"
                value={editDetail}
                onChange={(e) => setEditDetail(e.target.value)}
                placeholder="Target or note (optional)"
                className="pr-control sm:w-52 px-3 py-1.5 text-xs text-ink"
              />
              <div className="flex items-center gap-1.5">
                <button
                  type="submit"
                  className="pr-pill bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-ink cursor-pointer"
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => setEditingHabitId(null)}
                  className="pr-pill px-2.5 py-1.5 text-xs font-medium text-ink-muted hover:text-ink cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {/* Numbered Habit Key with Edit, Reorder & Delete */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-ink-secondary">
              {habits.map((h, idx) => (
                <span key={h.id} className="group inline-flex items-center gap-1.5">
                  <span className="font-mono text-[11px] font-bold text-ink tabular-nums">
                    {idx + 1}
                  </span>
                  <span className="font-medium text-ink">{h.label}</span>
                  {h.detail && (
                    <span className="text-[11px] text-ink-muted">({h.detail})</span>
                  )}
                  <span className="pr-touch-visible inline-flex items-center gap-0.5 opacity-35 transition-opacity group-hover:opacity-100">
                    {onMoveHabit && idx > 0 && (
                      <button
                        type="button"
                        onClick={() => onMoveHabit(h.id, 'left')}
                        aria-label={`Move ${h.label} left`}
                        className="p-0.5 hover:text-ink cursor-pointer"
                      >
                        <ArrowLeft className="h-3 w-3" aria-hidden="true" />
                      </button>
                    )}
                    {onMoveHabit && idx < habits.length - 1 && (
                      <button
                        type="button"
                        onClick={() => onMoveHabit(h.id, 'right')}
                        aria-label={`Move ${h.label} right`}
                        className="p-0.5 hover:text-ink cursor-pointer"
                      >
                        <ArrowRight className="h-3 w-3" aria-hidden="true" />
                      </button>
                    )}
                    {onUpdateHabit && (
                      <button
                        type="button"
                        onClick={() => startEditHabit(h)}
                        aria-label={`Edit habit ${h.label}`}
                        className="p-0.5 hover:text-ink cursor-pointer"
                      >
                        <Pencil className="h-3 w-3" aria-hidden="true" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onDeleteHabit(h.id)}
                      aria-label={`Remove habit ${h.label}`}
                      className="p-0.5 hover:text-alert cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </span>
                </span>
              ))}
            </div>

            <p className="text-[11px] text-ink-muted tabular-nums">
              Score = ticks ÷ active boxes × 100 ·{' '}
              <span className="font-mono font-medium text-ink-secondary">
                {matrix.totalTicks} ÷ {matrix.activeBoxes} = {matrix.scoreOfMonth}/100
              </span>
              {matrix.bestDayCount > 0 && (
                <span>
                  {' '}· Best day {matrix.bestDayCount}/{habits.length}
                </span>
              )}
            </p>
          </div>
        </>
      )}
    </div>
  );
}
