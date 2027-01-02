import React, { useState } from 'react';
import { Calendar, Plus, RotateCcw, Save, X } from 'lucide-react';
import { BudgetPlan, PlanMeta } from '../types/study';
import { useStudy } from '../context/StudyContext';

interface PlanMetaBudgetPanelProps {
  compact?: boolean;
  onDone?: () => void;
}

export function PlanMetaBudgetPanel({ compact = false, onDone }: PlanMetaBudgetPanelProps) {
  const {
    state,
    setPlanMeta,
    setBudgetPlan,
    toggleRechargeDate,
    showToast,
  } = useStudy();

  const existingMeta = state.planMeta;
  const existingBudget = state.budgetPlan;
  const rechargeDates = state.rechargeDates ?? [];

  const [monthLabel, setMonthLabel] = useState(existingMeta?.monthLabel ?? '');
  const [goal, setGoal] = useState(existingMeta?.goal ?? '');
  const [motto, setMotto] = useState(existingMeta?.motto ?? '');
  const [startDate, setStartDate] = useState(existingMeta?.startDate ?? '');
  const [endDate, setEndDate] = useState(existingMeta?.endDate ?? '');
  const [greenZoneMin, setGreenZoneMin] = useState(
    existingMeta?.greenZoneMin ? String(existingMeta.greenZoneMin) : ''
  );
  const [activeHabitBoxes, setActiveHabitBoxes] = useState(
    existingMeta?.activeHabitBoxes ? String(existingMeta.activeHabitBoxes) : ''
  );

  const [regularDays, setRegularDays] = useState(
    existingBudget ? String(existingBudget.regularDays) : ''
  );
  const [regularHours, setRegularHours] = useState(
    existingBudget ? String(existingBudget.regularHours) : ''
  );
  const [rechargeDays, setRechargeDays] = useState(
    existingBudget ? String(existingBudget.rechargeDays) : ''
  );
  const [rechargeHours, setRechargeHours] = useState(
    existingBudget ? String(existingBudget.rechargeHours) : ''
  );
  const [plannedHours, setPlannedHours] = useState(
    existingBudget ? String(existingBudget.plannedHours) : ''
  );
  const [coreHours, setCoreHours] = useState(
    existingBudget?.coreHours ? String(existingBudget.coreHours) : ''
  );
  const [bonusHours, setBonusHours] = useState(
    existingBudget?.bonusHours ? String(existingBudget.bonusHours) : ''
  );
  const [bufferHours, setBufferHours] = useState(
    existingBudget ? String(existingBudget.bufferHours) : ''
  );

  const [newRechargeDate, setNewRechargeDate] = useState('');

  const parsedRegDays = Number(regularDays) || 0;
  const parsedRegHrs = Number(regularHours) || 0;
  const parsedRecDays = Number(rechargeDays) || 0;
  const parsedRecHrs = Number(rechargeHours) || 0;
  const totalAvailable =
    Math.round((parsedRegDays * parsedRegHrs + parsedRecDays * parsedRecHrs) * 10) / 10;
  const parsedPlanned = Number(plannedHours) || 0;
  const suggestedBuffer =
    totalAvailable > 0 && parsedPlanned > 0
      ? Math.max(0, Math.round((totalAvailable - parsedPlanned) * 10) / 10)
      : null;

  const toPosNum = (raw: string): number | undefined => {
    const trimmed = raw.trim();
    if (!trimmed) return undefined;
    const n = Number(trimmed);
    return Number.isFinite(n) && n >= 0 ? n : undefined;
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();

    const nextMeta: PlanMeta = {
      monthLabel: monthLabel.trim() || undefined,
      goal: goal.trim() || undefined,
      motto: motto.trim() || undefined,
      startDate: startDate.trim() || undefined,
      endDate: endDate.trim() || undefined,
      greenZoneMin: toPosNum(greenZoneMin) ? Math.round(toPosNum(greenZoneMin)!) : undefined,
      activeHabitBoxes: toPosNum(activeHabitBoxes)
        ? Math.round(toPosNum(activeHabitBoxes)!)
        : undefined,
    };
    const hasMeta = Object.values(nextMeta).some((v) => v !== undefined);
    setPlanMeta(hasMeta ? nextMeta : undefined);

    const hasBudgetInput =
      regularDays.trim() ||
      regularHours.trim() ||
      rechargeDays.trim() ||
      rechargeHours.trim() ||
      plannedHours.trim();

    if (hasBudgetInput) {
      const nextBudget: BudgetPlan = {
        regularDays: Math.max(0, Math.round(toPosNum(regularDays) ?? 0)),
        regularHours: Math.max(0, toPosNum(regularHours) ?? 0),
        rechargeDays: Math.max(0, Math.round(toPosNum(rechargeDays) ?? 0)),
        rechargeHours: Math.max(0, toPosNum(rechargeHours) ?? 0),
        plannedHours: Math.max(0, toPosNum(plannedHours) ?? 0),
        bufferHours: Math.max(
          0,
          toPosNum(bufferHours) ?? (suggestedBuffer !== null ? suggestedBuffer : 0)
        ),
        coreHours: toPosNum(coreHours) || undefined,
        bonusHours: toPosNum(bonusHours) || undefined,
      };
      setBudgetPlan(nextBudget);
    } else {
      setBudgetPlan(undefined);
    }

    showToast('Plan & hour budget updated.', 'success');
    onDone?.();
  };

  const handleClearAll = () => {
    setMonthLabel('');
    setGoal('');
    setMotto('');
    setStartDate('');
    setEndDate('');
    setGreenZoneMin('');
    setActiveHabitBoxes('');
    setRegularDays('');
    setRegularHours('');
    setRechargeDays('');
    setRechargeHours('');
    setPlannedHours('');
    setCoreHours('');
    setBonusHours('');
    setBufferHours('');
    setPlanMeta(undefined);
    setBudgetPlan(undefined);
    showToast('Plan metadata & budget cleared.', 'info');
    onDone?.();
  };

  const handleAddRechargeDate = () => {
    const trimmed = newRechargeDate.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return;
    if (!rechargeDates.includes(trimmed)) {
      toggleRechargeDate(trimmed);
    }
    setNewRechargeDate('');
  };

  return (
    <form
      onSubmit={handleSave}
      className={compact ? 'space-y-4' : 'pr-panel p-4 space-y-5 sm:p-5'}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="pr-heading-sm text-sm font-bold text-ink">
            Plan Header & Hour Budget
          </h2>
          <p className="text-xs text-ink-secondary">
            Optional settings that appear on Overview and inform AI Catch-Up pace checks.
          </p>
        </div>
        {(existingMeta || existingBudget) && (
          <button
            type="button"
            onClick={handleClearAll}
            className="pr-pill inline-flex items-center gap-1 border border-line bg-surface px-3 py-1 text-[11px] font-medium text-ink-secondary hover:border-alert/40 hover:text-alert cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            <span>Clear</span>
          </button>
        )}
      </div>

      {/* Plan Header */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <label className="space-y-1 text-xs">
          <span className="font-medium text-ink-secondary">Month or plan label</span>
          <input
            type="text"
            value={monthLabel}
            onChange={(e) => setMonthLabel(e.target.value)}
            placeholder="e.g., Next 30 Days"
            className="pr-control w-full px-3 py-2 text-xs text-ink placeholder:text-ink-muted"
          />
        </label>
        <label className="space-y-1 text-xs sm:col-span-1 lg:col-span-2">
          <span className="font-medium text-ink-secondary">Main goal</span>
          <input
            type="text"
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            placeholder="Short outcome you are working toward"
            className="pr-control w-full px-3 py-2 text-xs text-ink placeholder:text-ink-muted"
          />
        </label>
        <label className="space-y-1 text-xs sm:col-span-2 lg:col-span-1">
          <span className="font-medium text-ink-secondary">Motto (optional)</span>
          <input
            type="text"
            value={motto}
            onChange={(e) => setMotto(e.target.value)}
            placeholder="One line to stay anchored"
            className="pr-control w-full px-3 py-2 text-xs text-ink placeholder:text-ink-muted"
          />
        </label>
        <label className="space-y-1 text-xs">
          <span className="font-medium text-ink-secondary">Start date</span>
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="pr-control w-full px-3 py-2 text-xs text-ink tabular-nums"
          />
        </label>
        <label className="space-y-1 text-xs">
          <span className="font-medium text-ink-secondary">End date</span>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="pr-control w-full px-3 py-2 text-xs text-ink tabular-nums"
          />
        </label>
      </div>

      {/* Habit Scoring Parameters */}
      <div className="grid grid-cols-2 gap-3 border-t border-line/70 pt-4 sm:max-w-md">
        <label className="space-y-1 text-xs">
          <span className="font-medium text-ink-secondary">Green zone minimum</span>
          <input
            type="number"
            inputMode="decimal"
            min="1"
            value={greenZoneMin}
            onChange={(e) => setGreenZoneMin(e.target.value)}
            placeholder="Habits / day"
            className="pr-control w-full px-3 py-2 text-xs text-ink tabular-nums placeholder:text-ink-muted"
          />
        </label>
        <label className="space-y-1 text-xs">
          <span className="font-medium text-ink-secondary">Active habit boxes</span>
          <input
            type="number"
            inputMode="decimal"
            min="1"
            value={activeHabitBoxes}
            onChange={(e) => setActiveHabitBoxes(e.target.value)}
            placeholder="Score denominator"
            className="pr-control w-full px-3 py-2 text-xs text-ink tabular-nums placeholder:text-ink-muted"
          />
        </label>
      </div>

      {/* Hour Budget */}
      <div className="space-y-3 border-t border-line/70 pt-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-xs font-semibold text-ink">Hour Budget</p>
          {totalAvailable > 0 && (
            <p className="text-xs text-ink-muted tabular-nums">
              Available: <strong className="font-semibold text-ink">{totalAvailable}h</strong>
              {suggestedBuffer !== null && (
                <>
                  <span aria-hidden="true"> · </span>
                  <span>Suggested buffer: {suggestedBuffer}h</span>
                </>
              )}
            </p>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <label className="space-y-1 text-xs">
            <span className="text-ink-secondary">Regular days</span>
            <input
              type="number"
              inputMode="decimal"
              min="0"
              value={regularDays}
              onChange={(e) => setRegularDays(e.target.value)}
              placeholder="0"
              className="pr-control w-full px-3 py-2 text-xs tabular-nums"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-ink-secondary">Hrs / regular day</span>
            <input
              type="number"
              inputMode="decimal"
              step="0.25"
              min="0"
              value={regularHours}
              onChange={(e) => setRegularHours(e.target.value)}
              placeholder="0"
              className="pr-control w-full px-3 py-2 text-xs tabular-nums"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-ink-secondary">Recharge days</span>
            <input
              type="number"
              inputMode="decimal"
              min="0"
              value={rechargeDays}
              onChange={(e) => setRechargeDays(e.target.value)}
              placeholder="0"
              className="pr-control w-full px-3 py-2 text-xs tabular-nums"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-ink-secondary">Hrs / recharge day</span>
            <input
              type="number"
              inputMode="decimal"
              step="0.25"
              min="0"
              value={rechargeHours}
              onChange={(e) => setRechargeHours(e.target.value)}
              placeholder="0"
              className="pr-control w-full px-3 py-2 text-xs tabular-nums"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-ink-secondary">Planned total (h)</span>
            <input
              type="number"
              inputMode="decimal"
              step="0.5"
              min="0"
              value={plannedHours}
              onChange={(e) => setPlannedHours(e.target.value)}
              placeholder="0"
              className="pr-control w-full px-3 py-2 text-xs tabular-nums"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-ink-secondary">Buffer (h)</span>
            <input
              type="number"
              inputMode="decimal"
              step="0.5"
              min="0"
              value={bufferHours}
              onChange={(e) => setBufferHours(e.target.value)}
              placeholder={suggestedBuffer !== null ? String(suggestedBuffer) : '0'}
              className="pr-control w-full px-3 py-2 text-xs tabular-nums"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-ink-secondary">Core (h, optional)</span>
            <input
              type="number"
              inputMode="decimal"
              step="0.5"
              min="0"
              value={coreHours}
              onChange={(e) => setCoreHours(e.target.value)}
              placeholder="—"
              className="pr-control w-full px-3 py-2 text-xs tabular-nums"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-ink-secondary">Bonus (h, optional)</span>
            <input
              type="number"
              inputMode="decimal"
              step="0.5"
              min="0"
              value={bonusHours}
              onChange={(e) => setBonusHours(e.target.value)}
              placeholder="—"
              className="pr-control w-full px-3 py-2 text-xs tabular-nums"
            />
          </label>
        </div>
      </div>

      {/* Protected Recharge Dates */}
      <div className="space-y-2.5 border-t border-line/70 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-semibold text-ink inline-flex items-center gap-1.5">
            <Calendar className="h-3.5 w-3.5 text-ink-muted" aria-hidden="true" />
            <span>Protected Recharge Dates</span>
          </p>
          <div className="flex items-center gap-1.5">
            <input
              type="date"
              value={newRechargeDate}
              onChange={(e) => setNewRechargeDate(e.target.value)}
              aria-label="Add recharge date"
              className="pr-control px-2.5 py-1 text-xs tabular-nums"
            />
            <button
              type="button"
              disabled={!newRechargeDate}
              onClick={handleAddRechargeDate}
              className="pr-pill inline-flex items-center gap-1 border border-line bg-surface px-3 py-1 text-xs font-medium text-ink hover:bg-surface-muted disabled:opacity-45 cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-3 w-3" aria-hidden="true" />
              <span>Add</span>
            </button>
          </div>
        </div>

        {rechargeDates.length === 0 ? (
          <p className="text-xs text-ink-muted">No protected recharge dates set.</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {rechargeDates.map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => toggleRechargeDate(d)}
                title="Remove recharge date"
                className="pr-pill inline-flex items-center gap-1.5 border border-line bg-surface px-2.5 py-1 font-mono text-[11px] tabular-nums text-ink hover:border-alert/40 hover:text-alert cursor-pointer"
              >
                <span>{d}</span>
                <X className="h-3 w-3 text-ink-muted" aria-hidden="true" />
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="flex items-center justify-end gap-2 border-t border-line/70 pt-3">
        {onDone && (
          <button
            type="button"
            onClick={onDone}
            className="pr-pill border border-line bg-surface px-4 py-2 text-xs font-medium text-ink-secondary hover:text-ink cursor-pointer"
          >
            Cancel
          </button>
        )}
        <button
          type="submit"
          className="pr-pill inline-flex items-center gap-1.5 bg-primary px-5 py-2 text-xs font-semibold text-primary-ink hover:opacity-90 cursor-pointer whitespace-nowrap"
        >
          <Save className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Save Plan Settings</span>
        </button>
      </div>
    </form>
  );
}
