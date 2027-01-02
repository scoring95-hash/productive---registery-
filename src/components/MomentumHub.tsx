import React, { useMemo } from 'react';
import {
  Flame,
  History,
  NotebookPen,
  Play,
  ShieldCheck,
  Sparkles,
  Sunrise,
  Sunset,
  Trophy,
} from 'lucide-react';
import { useStudy } from '../context/StudyContext';
import { getBackupStatus } from '../utils/backup';
import { getGeminiKeyStorageMode, hasGeminiApiKey } from '../utils/geminiHelium';
import {
  getAssistantBrief,
  getComebackSummary,
  getRewardSummary,
} from '../utils/momentum';
import { formatReadableDate, getTodayKey } from '../utils/storage';
import { openPersonalAssistant } from './PersonalAssistantButton';

/**
 * Comeback + assistant brief + rewards + trust, sequenced as one compact
 * hub under Easy Start so Overview does not fill with competing cards.
 * Every number is derived from real local history.
 */
export function MomentumHub() {
  const {
    state,
    timer,
    startTimer,
    openFocusMode,
    openQuickLog,
    setActiveTab,
    showToast,
  } = useStudy();
  const todayKey = getTodayKey();
  const hour = new Date().getHours();

  const comeback = useMemo(
    () => getComebackSummary(state, todayKey),
    [state, todayKey]
  );
  const brief = useMemo(
    () => getAssistantBrief(state, todayKey, hour),
    [state, todayKey, hour]
  );
  const rewards = useMemo(
    () => getRewardSummary(state, todayKey),
    [state, todayKey]
  );
  const backup = useMemo(
    () => getBackupStatus(state, todayKey),
    [state, todayKey]
  );
  const keyMode = hasGeminiApiKey() ? getGeminiKeyStorageMode() : null;

  const startSmallest = () => {
    if (timer) {
      openFocusMode('two-minute');
      return;
    }
    if (!comeback.smallestBlock) {
      setActiveTab('today');
      return;
    }
    startTimer(comeback.smallestBlock.id);
    openFocusMode('two-minute');
    showToast('Welcome back. Two minutes is enough to restart the thread.', 'success');
  };

  const openPrivacy = () => {
    try {
      window.sessionStorage.setItem('pr-customize-section', 'privacy');
    } catch {
      // Ignore storage restrictions.
    }
    setActiveTab('customize');
    window.dispatchEvent(new Event('pr-customize-navigate'));
  };

  const BriefIcon = brief.mode === 'evening' ? Sunset : Sunrise;

  return (
    <section aria-label="Momentum, assistant brief, rewards and backup status" className="space-y-4">
      {comeback.relevant && (
        <div className="pr-panel pr-comeback-card px-5 py-5 sm:px-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 max-w-2xl">
              <p className="pr-momentum-eyebrow">
                <History className="h-3.5 w-3.5" aria-hidden="true" />
                Welcome back
              </p>
              <h2 className="pr-heading mt-2 text-xl font-semibold leading-tight sm:text-2xl">
                {comeback.returnedToday
                  ? 'You came back. That counts.'
                  : 'No catch-up marathon. Just restart the thread.'}
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-ink-secondary">
                {comeback.lastActiveDate
                  ? `Last active ${formatReadableDate(comeback.lastActiveDate)} · ${comeback.missedDays} missed day${comeback.missedDays === 1 ? '' : 's'}. `
                  : ''}
                Your target stays visible, but the first step can be tiny.
              </p>
              <p className="mt-2 text-xs font-medium text-ink-muted">
                Comeback score {comeback.comebackScore}/100 · {comeback.comebackCount} return
                {comeback.comebackCount === 1 ? '' : 's'} recorded
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={startSmallest}
                className="pr-pill inline-flex min-h-[44px] items-center gap-1.5 bg-primary px-4 py-2 text-sm font-semibold text-primary-ink shadow-xs transition-colors hover:bg-primary-hover cursor-pointer"
              >
                <Play className="h-4 w-4" aria-hidden="true" />
                {timer ? 'Open Focus Mode' : 'Start smallest block'}
              </button>
              <button
                type="button"
                onClick={() => openPersonalAssistant(comeback.rebalancePrompt)}
                className="pr-pill inline-flex min-h-[44px] items-center gap-1.5 border border-line bg-surface px-4 py-2 text-sm font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-ink cursor-pointer"
              >
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                Rebalance missed work
              </button>
              <button
                type="button"
                onClick={() => openQuickLog()}
                className="pr-pill inline-flex min-h-[44px] items-center gap-1.5 px-3 py-2 text-sm font-medium text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink cursor-pointer"
              >
                <NotebookPen className="h-4 w-4" aria-hidden="true" />
                Log in seconds
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.45fr_1fr]">
        <div className="pr-panel px-5 py-5 sm:px-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="pr-momentum-eyebrow">
                <BriefIcon className="h-3.5 w-3.5" aria-hidden="true" />
                {brief.title}
              </p>
              <h2 className="pr-heading mt-2 text-xl font-semibold leading-tight">
                {brief.headline}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => openPersonalAssistant(brief.prompt)}
              className="pr-pill inline-flex min-h-[44px] shrink-0 items-center gap-1.5 bg-primary px-4 py-2 text-sm font-semibold text-primary-ink shadow-xs transition-colors hover:bg-primary-hover cursor-pointer"
            >
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              Ask Personal Assistant
            </button>
          </div>
          <ul className="mt-4 flex flex-wrap gap-2" aria-label={`${brief.title} facts`}>
            {brief.facts.map((fact) => (
              <li
                key={fact}
                className="rounded-full border border-line bg-surface-muted/55 px-3 py-1.5 text-xs font-medium text-ink-secondary"
              >
                {fact}
              </li>
            ))}
          </ul>
          {brief.patternSuggestion && (
            <p className="mt-4 rounded-2xl bg-primary-soft/55 px-4 py-3 text-sm leading-relaxed text-ink-secondary">
              <strong className="text-ink">Pattern noticed:</strong> {brief.patternSuggestion}
            </p>
          )}
          <p className="mt-3 text-xs text-ink-muted">
            Assistant changes stay preview-first, with confirm and undo.
          </p>
        </div>

        <div className="space-y-4">
          <div className="pr-panel px-5 py-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="pr-momentum-eyebrow">
                  <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
                  Level {rewards.level}
                </p>
                <p className="mt-2 text-sm text-ink-secondary">
                  <strong className="text-ink">{rewards.totalXp} XP</strong> earned from real
                  work · +{rewards.todayXp} today
                </p>
              </div>
              <div className="text-right text-xs text-ink-muted">
                <p className="inline-flex items-center gap-1 font-semibold text-ink">
                  <Flame className="h-3.5 w-3.5 text-boards" aria-hidden="true" />
                  {rewards.streak} day streak
                </p>
                <p className="mt-1">Best streak {rewards.longestStreak}</p>
              </div>
            </div>
            <div
              className="pr-momentum-progress"
              role="progressbar"
              aria-valuenow={rewards.levelProgressPct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={`Progress to level ${rewards.level + 1}`}
            >
              <span style={{ width: `${Math.max(rewards.levelProgressPct, rewards.totalXp > 0 ? 3 : 0)}%` }} />
            </div>
            <p className="mt-2 text-xs text-ink-muted">
              {rewards.xpToNextLevel} XP to Level {rewards.level + 1}
              {rewards.bestDayMinutes > 0
                ? ` · Personal record ${Math.round((rewards.bestDayMinutes / 60) * 10) / 10}h${rewards.bestDayDate ? ` on ${formatReadableDate(rewards.bestDayDate)}` : ''}`
                : ''}
            </p>
            <div className="mt-3 flex flex-wrap gap-1.5" aria-label="Today target milestones">
              {([25, 50, 75, 100] as const).map((milestone) => {
                const reached = rewards.todayPct >= milestone;
                return (
                  <span
                    key={milestone}
                    className={
                      reached
                        ? 'rounded-full bg-primary px-2.5 py-1 text-[11px] font-bold text-primary-ink'
                        : 'rounded-full border border-line px-2.5 py-1 text-[11px] font-medium text-ink-muted'
                    }
                  >
                    {milestone}%{reached ? ' reached' : ''}
                  </span>
                );
              })}
            </div>
            <p className="mt-2 text-xs font-medium text-ink-secondary">
              {rewards.milestoneReached === 100
                ? 'Today’s target complete. Nicely finished.'
                : rewards.nextMilestone
                  ? `Next celebration at ${rewards.nextMilestone}% of today’s target.`
                  : 'Keep going.'}
            </p>
          </div>

          <div className="pr-panel px-5 py-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink">
                  <ShieldCheck className="h-4 w-4 text-primary" aria-hidden="true" />
                  Your data stays on this device
                </p>
                <p className={`mt-1 text-xs leading-relaxed ${backup.due ? 'font-medium text-alert' : 'text-ink-muted'}`}>
                  {backup.message}
                  {keyMode
                    ? ` API key is kept ${keyMode === 'persistent' ? 'in the encrypted browser vault' : 'for this browser session only'}.`
                    : ' No browser API key is saved.'}
                </p>
              </div>
              <button
                type="button"
                onClick={openPrivacy}
                className="pr-pill inline-flex min-h-[44px] shrink-0 items-center border border-line bg-surface px-4 py-2 text-sm font-medium text-ink-secondary transition-colors hover:border-line-strong hover:text-ink cursor-pointer"
              >
                Protected backup
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
