import React, { useState } from 'react';
import { AlertTriangle, Check, Pencil } from 'lucide-react';
import { StudySettings } from '../types/study';
import { compute24HourBudget, getBudgetTrackers, getExecutionBlocks } from '../utils/storage';
import { NumberInput } from './NumberInput';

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

  const allBlocks = getExecutionBlocks(settings);
  const recoveryBlocks = allBlocks.filter((b) => b.isRecovery);
  const hasCustomBlocks =
    Array.isArray(settings.customBlocks) && settings.customBlocks.length > 0;
  const showRecovery = hasCustomBlocks
    ? recoveryBlocks.length > 0
    : settings.workspace?.features?.showRecoverySlot !== false;
  const showTech = settings.workspace?.features?.showTechBudget !== false;

  const budget = compute24HourBudget(settings, isSunday);
  const sleepPct = (budget.sleep / 24) * 100;
  const gymPct = (budget.gym / 24) * 100;
  const techPct = (budget.techCapHrs / 24) * 100;
  const studyPct = Math.max(0, 100 - sleepPct - gymPct - techPct);

  const fmtHrs = (hrs: number) => {
    const rounded = Math.round(hrs * 100) / 100;
    return `${rounded % 1 === 0 ? rounded.toFixed(0) : Number(rounded.toFixed(2))}h`;
  };

  const gymShort =
    recoveryBlocks[0]?.title?.split(/[&·]/)[0]?.trim() ||
    settings.workspace?.blocks?.gym?.title?.split(/[&·]/)[0]?.trim() ||
    'Breaks';
  const trackers = getBudgetTrackers(settings);
  const primaryTracker = trackers.find((t) => t.id === 'tech') ?? trackers[0];
  const techShort =
    (primaryTracker?.label || settings.workspace?.techLabel || 'Leisure')
      .replace(/budget|cap|time/gi, '')
      .trim() || 'Leisure';

  const handleBlockHoursCommit = (blockId: string, val: number) => {
    if (!onUpdateSettings) return;
    const nextList = allBlocks.map((b) =>
      b.id === blockId ? { ...b, targetHours: val } : b
    );
    const legacyPatch: Partial<StudySettings> = {};
    if (blockId === 'block1') legacyPatch.block1Hours = val;
    if (blockId === 'block2') legacyPatch.block2Hours = val;
    if (blockId === 'block3') legacyPatch.block3Hours = val;
    if (blockId === 'gym') legacyPatch.gymHours = val;
    onUpdateSettings({
      ...legacyPatch,
      customBlocks: nextList,
    });
  };

  return (
    <div className={compact ? 'space-y-2.5' : 'space-y-3.5'}>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-baseline gap-2">
          <h3 className="text-[13.5px] font-semibold text-ink">24-Hour Daily Budget</h3>
          <span className="text-xs text-ink-muted">
            {isSunday ? 'Sunday cap' : 'Mon–Sat cap'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="tabular-nums text-xs text-ink-secondary">
            <span
              className={
                budget.lowStudyWarning
                  ? 'font-semibold text-alert'
                  : 'font-semibold text-ink'
              }
            >
              {fmtHrs(budget.availableStudyHrs)} focus available
            </span>
            <span className="mx-1.5 text-ink-muted">·</span>
            <span>
              {fmtHrs(budget.plannedBlocksHrs)} planned in {budget.focusBlockCount}{' '}
              {budget.focusBlockCount === 1 ? 'block' : 'blocks'}
            </span>
          </div>

          {onUpdateSettings && (
            <button
              type="button"
              onClick={() => setEditing((v) => !v)}
              aria-expanded={editing}
              aria-label={editing ? 'Close budget editor' : 'Customize 24-hour daily budget'}
              className={`pr-pill inline-flex items-center gap-1.5 border px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                editing
                  ? 'border-primary bg-primary font-semibold text-primary-ink'
                  : 'border-line bg-surface-muted/70 text-ink-secondary hover:border-line-strong hover:text-ink'
              }`}
            >
              {editing ? (
                <>
                  <Check className="h-3 w-3" /> Done
                </>
              ) : (
                <>
                  <Pencil className="h-3 w-3" /> Edit
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Segmented horizontal bar */}
      <div
        className="pr-progress-track flex h-2.5 w-full gap-[2px] bg-surface-muted"
        role="img"
        aria-label={`24-hour budget: ${fmtHrs(budget.sleep)} sleep, ${showRecovery ? `${fmtHrs(budget.gym)} ${gymShort}, ` : ''}${showTech ? `${fmtHrs(budget.techCapHrs)} ${techShort}, ` : ''}${fmtHrs(budget.availableStudyHrs)} focus`}
      >
        <div
          style={{ width: `${sleepPct}%` }}
          className="h-full rounded-l-full bg-ink-muted/35 transition-[width] duration-200"
          title={`Sleep: ${fmtHrs(budget.sleep)}`}
        />
        {showRecovery && (
          <div
            style={{ width: `${gymPct}%` }}
            className="h-full bg-recovery transition-[width] duration-200"
            title={`${gymShort}: ${fmtHrs(budget.gym)}`}
          />
        )}
        {showTech && (
          <div
            style={{ width: `${techPct}%` }}
            className="h-full bg-ink-muted/65 transition-[width] duration-200"
            title={`${techShort}: ${fmtHrs(budget.techCapHrs)}`}
          />
        )}
        <div
          style={{ width: `${studyPct}%` }}
          className={`h-full rounded-r-full ${
            budget.lowStudyWarning ? 'bg-alert' : 'bg-primary'
          } transition-[width] duration-200`}
          title={`Focus Space: ${fmtHrs(budget.availableStudyHrs)}`}
        />
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-ink-secondary">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-ink-muted/35" aria-hidden="true" />
          Sleep <span className="font-mono font-medium tabular-nums text-ink">{fmtHrs(budget.sleep)}</span>
        </span>
        {showRecovery && (
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-recovery" aria-hidden="true" />
            {gymShort}{' '}
            <span className="font-mono font-medium tabular-nums text-ink">{fmtHrs(budget.gym)}</span>
          </span>
        )}
        {showTech && (
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-ink-muted/65" aria-hidden="true" />
            {techShort}{' '}
            <span className="font-mono font-medium tabular-nums text-ink">{fmtHrs(budget.techCapHrs)}</span>
          </span>
        )}
        <span className="inline-flex items-center gap-1.5">
          <span
            className={`h-2 w-2 rounded-full ${
              budget.lowStudyWarning ? 'bg-alert' : 'bg-primary'
            }`}
            aria-hidden="true"
          />
          Focus{' '}
          <span className="font-mono font-medium tabular-nums text-ink">
            {fmtHrs(budget.availableStudyHrs)}
          </span>
        </span>
        {budget.bufferHrs >= 0 ? (
          <span className="ml-auto text-xs text-ink-muted tabular-nums">
            {fmtHrs(budget.bufferHrs)} margin
          </span>
        ) : (
          <span className="ml-auto text-xs font-semibold text-alert tabular-nums">
            Over by {fmtHrs(Math.abs(budget.bufferHrs))}
          </span>
        )}
      </div>

      {/* Inline quick editor */}
      {editing && onUpdateSettings && (
        <div className="rounded-2xl bg-surface-muted/70 p-4 space-y-2.5 animate-soft-in">
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
            <label className="space-y-1 text-[11px] font-medium text-ink-secondary">
              <span>Sleep (hrs)</span>
              <NumberInput
                min={4}
                max={13}
                step={0.5}
                value={settings.sleepHours}
                onCommit={(val) => onUpdateSettings({ sleepHours: val })}
                className="pr-control w-full px-2 py-1 font-mono text-xs tabular-nums"
              />
            </label>

            {showRecovery && !hasCustomBlocks && (
              <label className="space-y-1 text-[11px] font-medium text-ink-secondary">
                <span className="block truncate">{gymShort} (hrs)</span>
                <NumberInput
                  min={0}
                  max={6}
                  step={0.25}
                  value={settings.gymHours}
                  onCommit={(val) => onUpdateSettings({ gymHours: val })}
                  className="pr-control w-full px-2.5 py-1.5 font-mono text-xs tabular-nums"
                />
              </label>
            )}

            {showTech && primaryTracker && (
              <label className="space-y-1 text-[11px] font-medium text-ink-secondary">
                <span className="block truncate">
                  {isSunday ? 'Sun Cap (min)' : 'Day Cap (min)'}
                </span>
                <NumberInput
                  min={0}
                  max={480}
                  step={15}
                  value={isSunday ? primaryTracker.sundayCapMin : primaryTracker.weekdayCapMin}
                  onCommit={(val) => {
                    const nextTrackers = trackers.map((t) =>
                      t.id === primaryTracker.id
                        ? isSunday
                          ? { ...t, sundayCapMin: val }
                          : { ...t, weekdayCapMin: val }
                        : t
                    );
                    onUpdateSettings({
                      customTrackers: nextTrackers,
                      ...(primaryTracker.id === 'tech'
                        ? isSunday
                          ? { techSundayCapMin: val }
                          : { techWeekdayCapMin: val }
                        : {}),
                    });
                  }}
                  className="pr-control w-full px-2.5 py-1.5 font-mono text-xs tabular-nums"
                />
              </label>
            )}

            {allBlocks.map((block) => (
              <label
                key={block.id}
                className="space-y-1 text-[11px] font-medium text-ink-secondary"
              >
                <span className="block truncate" title={block.title}>
                  {block.title.split('·')[0]?.trim() || 'Block'} (hrs)
                </span>
                <NumberInput
                  min={0.25}
                  max={12}
                  step={0.25}
                  value={block.targetHours}
                  onCommit={(val) => handleBlockHoursCommit(block.id, val)}
                  className="pr-control w-full px-2.5 py-1.5 font-mono text-xs tabular-nums"
                />
              </label>
            ))}
          </div>
          <p className="text-[11px] text-ink-muted">
            Supports routines from 15-minute kid sessions to 8-hour deep work blocks. Updates weekly targets instantly.
          </p>
        </div>
      )}

      {budget.lowStudyWarning && (
        <div className="pr-card flex items-start gap-2.5 border-alert/40 bg-alert-soft px-3 py-2 text-xs text-alert">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <p className="leading-relaxed">
            <strong>
              Planned blocks ({fmtHrs(budget.plannedBlocksHrs)}) exceed available focus time (
              {fmtHrs(budget.availableStudyHrs)}).
            </strong>{' '}
            Trim block targets or adjust sleep/recovery/leisure caps.
          </p>
        </div>
      )}
    </div>
  );
}
