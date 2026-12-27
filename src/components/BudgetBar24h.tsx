import React, { useState } from 'react';
import { AlertTriangle, Check, Pencil } from 'lucide-react';
import { StudySettings } from '../types/study';
import { compute24HourBudget } from '../utils/storage';

interface BudgetBar24hProps {
  settings: StudySettings;
  isSunday: boolean;
  compact?: boolean;
  onUpdateSettings?: (partial: Partial<StudySettings>) => void;
}

export function BudgetBar24h({
  settings,
  isSunday,
  compact = false,
  onUpdateSettings,
}: BudgetBar24hProps) {
  const [editing, setEditing] = useState(false);

  const budget = compute24HourBudget(settings, isSunday);
  const sleepPct = (budget.sleep / 24) * 100;
  const gymPct = (budget.gym / 24) * 100;
  const techPct = (budget.techCapHrs / 24) * 100;
  const studyPct = Math.max(0, 100 - sleepPct - gymPct - techPct);

  const fmtHrs = (hrs: number) => {
    const rounded = Math.round(hrs * 10) / 10;
    return `${rounded % 1 === 0 ? rounded.toFixed(0) : rounded.toFixed(1)}h`;
  };

  const gymShort = settings.workspace?.blocks?.gym?.title?.split('&')[0]?.trim() || 'Recovery';
  const techShort = settings.workspace?.techLabel?.replace(/budget/i, '').trim() || 'Tech & AI';

  return (
    <div className={compact ? 'space-y-2' : 'space-y-3'}>
      <div className="flex flex-wrap items-baseline justify-between gap-2 font-mono text-xs">
        <div className="flex flex-wrap items-baseline gap-2">
          <h3 className="font-bold text-ink">
            24-Hour Daily Budget
          </h3>
          <span className="text-[11px] text-ink-secondary">
            [{isSunday ? 'Sunday Cap Protocol' : 'Mon–Sat Cap Protocol'}]
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="tabular-nums text-[11px] text-ink-secondary">
            <span
              className={
                budget.lowStudyWarning
                  ? 'font-bold text-alert'
                  : 'font-bold text-primary'
              }
            >
              {fmtHrs(budget.availableStudyHrs)} focus available
            </span>
            <span className="mx-1.5 text-ink-muted">·</span>
            <span>{fmtHrs(budget.plannedBlocksHrs)} planned in 3 blocks</span>
          </div>

          {onUpdateSettings && (
            <button
              type="button"
              onClick={() => setEditing((v) => !v)}
              aria-expanded={editing}
              aria-label={editing ? 'Close budget editor' : 'Customize 24-hour daily budget'}
              className={`inline-flex items-center gap-1 rounded-[2px] border px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider whitespace-nowrap transition-colors cursor-pointer ${
                editing
                  ? 'hud-glow-btn border-primary bg-primary font-bold text-primary-ink'
                  : 'border-line bg-primary-soft/40 text-primary hover:border-line-strong'
              }`}
            >
              {editing ? (
                <>
                  <Check className="h-3 w-3" /> Done
                </>
              ) : (
                <>
                  <Pencil className="h-2.5 w-2.5" /> Edit
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Segmented horizontal HUD bar */}
      <div
        className="flex h-2 w-full overflow-hidden rounded-[2px] border border-line bg-surface-muted"
        role="img"
        aria-label={`24-hour budget: ${fmtHrs(budget.sleep)} sleep, ${fmtHrs(budget.gym)} recovery, ${fmtHrs(budget.techCapHrs)} ${techShort}, ${fmtHrs(budget.availableStudyHrs)} focus`}
      >
        <div
          style={{ width: `${sleepPct}%` }}
          className="bg-ink-muted/55 transition-[width] duration-200"
          title={`Sleep: ${fmtHrs(budget.sleep)}`}
        />
        <div
          style={{ width: `${gymPct}%` }}
          className="bg-recovery transition-[width] duration-200"
          title={`${gymShort}: ${fmtHrs(budget.gym)}`}
        />
        <div
          style={{ width: `${techPct}%` }}
          className="bg-jee transition-[width] duration-200"
          title={`${techShort}: ${fmtHrs(budget.techCapHrs)}`}
        />
        <div
          style={{ width: `${studyPct}%` }}
          className={`${budget.lowStudyWarning ? 'bg-alert' : 'bg-primary hud-glow-bar'} transition-[width] duration-200`}
          title={`Focus Space: ${fmtHrs(budget.availableStudyHrs)}`}
        />
      </div>

      {/* Clean unboxed legend */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[11px] text-ink-secondary">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-[7px] w-[7px] rounded-[1px] bg-ink-muted/55" aria-hidden="true" />
          Sleep <span className="font-mono tabular-nums text-ink">{fmtHrs(budget.sleep)}</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-[7px] w-[7px] rounded-[1px] bg-recovery" aria-hidden="true" />
          {gymShort} <span className="font-mono tabular-nums text-ink">{fmtHrs(budget.gym)}</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-[7px] w-[7px] rounded-[1px] bg-jee" aria-hidden="true" />
          {techShort} <span className="font-mono tabular-nums text-ink">{fmtHrs(budget.techCapHrs)}</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span
            className={`h-[7px] w-[7px] rounded-[1px] ${budget.lowStudyWarning ? 'bg-alert' : 'bg-primary'}`}
            aria-hidden="true"
          />
          Focus Space{' '}
          <span className="font-mono tabular-nums text-ink">
            {fmtHrs(budget.availableStudyHrs)}
          </span>
        </span>
        {budget.bufferHrs >= 0 ? (
          <span className="ml-auto font-mono text-[11px] text-ink-muted">
            {fmtHrs(budget.bufferHrs)} flexible margin (meals, breaks, buffer)
          </span>
        ) : (
          <span className="ml-auto font-mono text-[11px] font-bold text-alert">
            3 blocks exceed available time by {fmtHrs(Math.abs(budget.bufferHrs))}
          </span>
        )}
      </div>

      {/* Inline quick editor */}
      {editing && onUpdateSettings && (
        <div className="mt-2 rounded-[3px] border border-line bg-canvas/80 p-3.5 space-y-2.5 animate-soft-in">
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
            <label className="space-y-1 font-mono text-[10px] uppercase tracking-wider text-ink-secondary">
              <span>Sleep (hrs)</span>
              <input
                type="number"
                min={4}
                max={12}
                step={0.5}
                value={settings.sleepHours}
                onChange={(e) =>
                  onUpdateSettings({
                    sleepHours: Math.max(4, Math.min(12, Number(e.target.value) || 0)),
                  })
                }
                className="hud-input w-full rounded-[2px] border border-line px-2 py-1 font-mono text-xs tabular-nums text-ink"
              />
            </label>

            <label className="space-y-1 font-mono text-[10px] uppercase tracking-wider text-ink-secondary">
              <span className="block truncate">{gymShort} (hrs)</span>
              <input
                type="number"
                min={0}
                max={6}
                step={0.25}
                value={settings.gymHours}
                onChange={(e) =>
                  onUpdateSettings({
                    gymHours: Math.max(0, Math.min(6, Number(e.target.value) || 0)),
                  })
                }
                className="hud-input w-full rounded-[2px] border border-line px-2 py-1 font-mono text-xs tabular-nums text-ink"
              />
            </label>

            <label className="space-y-1 font-mono text-[10px] uppercase tracking-wider text-ink-secondary">
              <span className="block truncate">
                {isSunday ? 'Sun Cap (min)' : 'Weekday Cap (min)'}
              </span>
              <input
                type="number"
                min={0}
                max={480}
                step={15}
                value={isSunday ? settings.techSundayCapMin : settings.techWeekdayCapMin}
                onChange={(e) => {
                  const val = Math.max(0, Math.min(480, Number(e.target.value) || 0));
                  onUpdateSettings(
                    isSunday ? { techSundayCapMin: val } : { techWeekdayCapMin: val }
                  );
                }}
                className="hud-input w-full rounded-[2px] border border-line px-2 py-1 font-mono text-xs tabular-nums text-ink"
              />
            </label>

            <label className="space-y-1 font-mono text-[10px] uppercase tracking-wider text-ink-secondary">
              <span>Block 1 (hrs)</span>
              <input
                type="number"
                min={0.5}
                max={8}
                step={0.25}
                value={settings.block1Hours}
                onChange={(e) =>
                  onUpdateSettings({
                    block1Hours: Math.max(0.5, Math.min(8, Number(e.target.value) || 0.5)),
                  })
                }
                className="hud-input w-full rounded-[2px] border border-line px-2 py-1 font-mono text-xs tabular-nums text-ink"
              />
            </label>

            <label className="space-y-1 font-mono text-[10px] uppercase tracking-wider text-ink-secondary">
              <span>Block 2 (hrs)</span>
              <input
                type="number"
                min={0.5}
                max={8}
                step={0.25}
                value={settings.block2Hours}
                onChange={(e) =>
                  onUpdateSettings({
                    block2Hours: Math.max(0.5, Math.min(8, Number(e.target.value) || 0.5)),
                  })
                }
                className="hud-input w-full rounded-[2px] border border-line px-2 py-1 font-mono text-xs tabular-nums text-ink"
              />
            </label>

            <label className="space-y-1 font-mono text-[10px] uppercase tracking-wider text-ink-secondary">
              <span>Block 3 (hrs)</span>
              <input
                type="number"
                min={0.5}
                max={8}
                step={0.25}
                value={settings.block3Hours}
                onChange={(e) =>
                  onUpdateSettings({
                    block3Hours: Math.max(0.5, Math.min(8, Number(e.target.value) || 0.5)),
                  })
                }
                className="hud-input w-full rounded-[2px] border border-line px-2 py-1 font-mono text-xs tabular-nums text-ink"
              />
            </label>
          </div>
          <p className="text-[11px] text-ink-muted">
            Updates the 24-hour budget, block targets, and weekly goals across the entire app immediately.
          </p>
        </div>
      )}

      {budget.lowStudyWarning && (
        <div className="flex items-start gap-2.5 rounded-[3px] border border-alert/40 bg-alert-soft px-3 py-2 text-xs text-alert">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <p className="leading-relaxed">
            <strong>Focus budget below 7 hours/day ({fmtHrs(budget.availableStudyHrs)} remaining).</strong>{' '}
            Trim {techShort} time or adjust sleep/recovery windows to protect your pace.
          </p>
        </div>
      )}
    </div>
  );
}
