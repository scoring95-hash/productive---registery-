import { ExecutionBlockDef, StudyOSState } from '../types/study';
import { isReviewDue } from './reviewSchedule';
import {
  computeDayTotals,
  computeStreak,
  daysBetween,
  getBlockLog,
  getExecutionBlocks,
  shiftDateKey,
} from './storage';

/**
 * Derived momentum signals for comeback, assistant briefs, and rewards.
 * Everything here is computed from real local history; no new persisted
 * schema is introduced and no score can be earned by merely clicking.
 */

export interface ComebackSummary {
  relevant: boolean;
  returnedToday: boolean;
  lastActiveDate: string | null;
  missedDays: number;
  comebackCount: number;
  comebackScore: number;
  smallestBlock: ExecutionBlockDef | null;
  rebalancePrompt: string;
}

export interface RewardSummary {
  totalXp: number;
  todayXp: number;
  level: number;
  levelProgressPct: number;
  xpToNextLevel: number;
  todayPct: number;
  milestoneReached: 0 | 25 | 50 | 75 | 100;
  nextMilestone: 25 | 50 | 75 | 100 | null;
  streak: number;
  bestDayMinutes: number;
  bestDayDate: string | null;
  longestStreak: number;
}

export interface AssistantBrief {
  mode: 'morning' | 'midday' | 'evening';
  title: string;
  headline: string;
  facts: string[];
  patternSuggestion: string | null;
  prompt: string;
}

export interface VoiceQuickLogDraft {
  subject: string | null;
  chapter: string;
  durationMin: number | null;
}

function focusBlocks(state: StudyOSState): ExecutionBlockDef[] {
  return getExecutionBlocks(state.settings).filter((b) => !b.isRecovery);
}

export function dayStudyMinutes(state: StudyOSState, dateKey: string): number {
  const log = state.dailyLogs[dateKey];
  if (!log) return 0;
  return computeDayTotals(
    log,
    state.settings.workspace.blockTracks,
    getExecutionBlocks(state.settings)
  ).totalStudyMin;
}

export function isMeaningfullyActive(state: StudyOSState, dateKey: string): boolean {
  const log = state.dailyLogs[dateKey];
  const habitDone = Object.values(state.habitLogs?.[dateKey] ?? {}).some(
    (mark) => mark === 'done'
  );
  if (habitDone) return true;
  if (!log) return false;
  if (dayStudyMinutes(state, dateKey) > 0) return true;
  if ((log.pwLectures?.length ?? 0) > 0) return true;
  return Object.values(log.blocks ?? {}).some(
    (block) => block.completed || block.minutesLogged > 0
  );
}

function activeDates(state: StudyOSState, throughDate: string): string[] {
  const dates = new Set<string>([
    ...Object.keys(state.dailyLogs),
    ...Object.keys(state.habitLogs ?? {}),
  ]);
  return [...dates]
    .filter((date) => date <= throughDate && isMeaningfullyActive(state, date))
    .sort();
}

export function getComebackSummary(
  state: StudyOSState,
  todayKey: string
): ComebackSummary {
  const dates = activeDates(state, todayKey);
  const activeToday = dates.includes(todayKey);
  const previous = [...dates].reverse().find((date) => date < todayKey) ?? null;
  const gap = previous ? daysBetween(previous, todayKey) : null;
  const missedDays = gap === null ? 0 : Math.max(0, gap - 1);

  let comebackCount = 0;
  for (let i = 1; i < dates.length; i += 1) {
    const between = daysBetween(dates[i - 1], dates[i]);
    if (between !== null && between >= 3) comebackCount += 1;
  }
  const currentIsComeback = missedDays >= 1 && previous !== null;
  // Only completed returns count toward the recorded total/XP. A user who
  // has not restarted yet sees the opportunity, not a reward already earned.

  const todayLog = state.dailyLogs[todayKey];
  const smallestBlock =
    focusBlocks(state)
      .filter((block) => !(todayLog && getBlockLog(todayLog, block.id).completed))
      .sort((a, b) => a.targetHours - b.targetHours)[0] ?? null;

  const streak = computeStreak(
    state.dailyLogs,
    todayKey,
    state.settings.mvdTasks.map((task) => task.id),
    state.settings.streakMinStudyMin,
    state.settings.workspace.blockTracks,
    getExecutionBlocks(state.settings)
  );
  const comebackScore = Math.min(
    100,
    comebackCount * 20 + Math.min(30, streak * 5) + (currentIsComeback ? 10 : 0)
  );

  return {
    relevant: currentIsComeback,
    returnedToday: currentIsComeback && activeToday,
    lastActiveDate: previous,
    missedDays,
    comebackCount,
    comebackScore,
    smallestBlock,
    rebalancePrompt:
      `Welcome me back after ${missedDays} missed day${missedDays === 1 ? '' : 's'} and rebalance my missed work realistically. ` +
      'Protect today’s visible target, choose the smallest useful first block, move or drop lower-value backlog, and preview any changes before applying them.',
  };
}

function xpForDay(state: StudyOSState, dateKey: string): number {
  const log = state.dailyLogs[dateKey];
  const minutes = dayStudyMinutes(state, dateKey);
  const completedBlocks = log
    ? Object.values(log.blocks ?? {}).filter((block) => block.completed).length
    : 0;
  const habitsDone = Object.values(state.habitLogs?.[dateKey] ?? {}).filter(
    (mark) => mark === 'done'
  ).length;
  const lectures = log?.pwLectures?.length ?? 0;
  const tasksDone = (state.scheduledTasks ?? []).filter(
    (task) => task.date === dateKey && task.done && !task.isRest
  ).length;
  return (
    Math.floor(minutes / 10) +
    completedBlocks * 25 +
    habitsDone * 5 +
    lectures * 10 +
    tasksDone * 15
  );
}

export function getRewardSummary(
  state: StudyOSState,
  todayKey: string
): RewardSummary {
  const dates = activeDates(state, todayKey);
  const comeback = getComebackSummary(state, todayKey);
  const reviewXp =
    state.errorLog.reduce((sum, entry) => sum + (entry.reviewCount ?? 0) * 10, 0) +
    (state.customGrillCards ?? []).reduce(
      (sum, card) => sum + (card.reviewCount ?? 0) * 8,
      0
    );
  const completionXp =
    (state.goals ?? []).filter((goal) => goal.done).length * 50 +
    state.chapters.filter((chapter) => chapter.status === 'Done').length * 40 +
    comeback.comebackCount * 30;
  const totalXp =
    dates.reduce((sum, date) => sum + xpForDay(state, date), 0) + reviewXp + completionXp;

  const level = Math.max(1, Math.floor(Math.sqrt(totalXp / 250)) + 1);
  const levelFloor = 250 * (level - 1) ** 2;
  const levelCeiling = 250 * level ** 2;
  const levelProgressPct =
    levelCeiling > levelFloor
      ? Math.min(100, Math.round(((totalXp - levelFloor) / (levelCeiling - levelFloor)) * 100))
      : 0;

  const blocks = focusBlocks(state);
  const targetMin = blocks.reduce((sum, block) => sum + block.targetHours * 60, 0);
  const doneMin = blocks.reduce((sum, block) => {
    const log = state.dailyLogs[todayKey];
    return sum + (log ? getBlockLog(log, block.id).minutesLogged : 0);
  }, 0);
  const todayPct = targetMin > 0 ? Math.min(100, Math.round((doneMin / targetMin) * 100)) : 0;
  const milestoneReached = ([100, 75, 50, 25] as const).find(
    (milestone) => todayPct >= milestone
  ) ?? 0;
  const nextMilestone =
    ([25, 50, 75, 100] as const).find((milestone) => todayPct < milestone) ?? null;

  const streak = computeStreak(
    state.dailyLogs,
    todayKey,
    state.settings.mvdTasks.map((task) => task.id),
    state.settings.streakMinStudyMin,
    state.settings.workspace.blockTracks,
    getExecutionBlocks(state.settings)
  );

  let bestDayMinutes = 0;
  let bestDayDate: string | null = null;
  for (const date of dates) {
    const minutes = dayStudyMinutes(state, date);
    if (minutes > bestDayMinutes) {
      bestDayMinutes = minutes;
      bestDayDate = date;
    }
  }

  let longestStreak = 0;
  let running = 0;
  let previousDate: string | null = null;
  for (const date of dates) {
    const gap = previousDate ? daysBetween(previousDate, date) : null;
    running = gap === 1 ? running + 1 : 1;
    longestStreak = Math.max(longestStreak, running);
    previousDate = date;
  }

  return {
    totalXp,
    todayXp: xpForDay(state, todayKey),
    level,
    levelProgressPct,
    xpToNextLevel: Math.max(0, levelCeiling - totalXp),
    todayPct,
    milestoneReached,
    nextMilestone,
    streak,
    bestDayMinutes,
    bestDayDate,
    longestStreak,
  };
}

function patternSuggestion(state: StudyOSState, todayKey: string): string | null {
  const blocks = focusBlocks(state);
  let weakest: { title: string; rate: number; chances: number } | null = null;
  for (const block of blocks) {
    let chances = 0;
    let completed = 0;
    for (let offset = 1; offset <= 28; offset += 1) {
      const date = shiftDateKey(todayKey, -offset);
      const log = state.dailyLogs[date];
      if (!log || !isMeaningfullyActive(state, date)) continue;
      chances += 1;
      if (getBlockLog(log, block.id).completed) completed += 1;
    }
    if (chances < 5) continue;
    const rate = completed / chances;
    if (!weakest || rate < weakest.rate) {
      weakest = { title: block.title, rate, chances };
    }
  }
  if (!weakest || weakest.rate > 0.4) return null;
  const short = weakest.title.split('·')[0]?.trim() || weakest.title;
  return `${short} was completed on ${Math.round(weakest.rate * 100)}% of your last ${weakest.chances} active days. Try moving it earlier or shrinking its first step.`;
}

export function getAssistantBrief(
  state: StudyOSState,
  todayKey: string,
  hour: number
): AssistantBrief {
  const mode = hour < 12 ? 'morning' : hour >= 17 ? 'evening' : 'midday';
  const blocks = focusBlocks(state);
  const log = state.dailyLogs[todayKey];
  const targetMin = blocks.reduce((sum, block) => sum + block.targetHours * 60, 0);
  const doneMin = blocks.reduce(
    (sum, block) => sum + (log ? getBlockLog(log, block.id).minutesLogged : 0),
    0
  );
  const nextBlock =
    blocks.find((block) => !(log && getBlockLog(log, block.id).completed)) ?? null;
  const slippedBlocks = blocks.filter(
    (block) => !(log && getBlockLog(log, block.id).completed)
  );
  const dueMistake = state.errorLog
    .filter((entry) => entry.status === 'Revisit' && isReviewDue(entry, todayKey))
    .sort((a, b) => (a.reviewDueDate ?? '').localeCompare(b.reviewDueDate ?? ''))[0];
  const weakCounts = new Map<string, number>();
  for (const entry of state.errorLog) {
    if (entry.status === 'Revisit') {
      weakCounts.set(entry.subject, (weakCounts.get(entry.subject) ?? 0) + 1);
    }
  }
  for (const chapter of state.chapters) {
    if (chapter.status === 'Needs Practice') {
      weakCounts.set(chapter.subject, (weakCounts.get(chapter.subject) ?? 0) + 1);
    }
  }
  const weakSubject = [...weakCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const tomorrowKey = shiftDateKey(todayKey, 1);
  const tomorrowTask = (state.scheduledTasks ?? []).find(
    (task) => task.date === tomorrowKey && !task.done && !task.isRest
  );
  const pattern = patternSuggestion(state, todayKey);
  const hours = (minutes: number) => `${Math.round((minutes / 60) * 10) / 10}h`;

  if (mode === 'evening') {
    const facts = [
      `${hours(doneMin)} done of ${hours(targetMin)} target`,
      slippedBlocks.length
        ? `${slippedBlocks.length} block${slippedBlocks.length === 1 ? '' : 's'} still open`
        : 'All focus blocks complete',
      tomorrowTask
        ? `Tomorrow starts with ${tomorrowTask.title}`
        : nextBlock
          ? `Tomorrow can start with ${nextBlock.title.split('·')[0]?.trim()}`
          : 'Tomorrow is clear to plan',
    ];
    if (dueMistake) facts.push(`Review waiting: ${dueMistake.chapter || dueMistake.summary}`);
    return {
      mode,
      title: 'Evening wrap-up',
      headline:
        doneMin > 0
          ? 'Close the day with a clear next step.'
          : 'A small log now still makes tomorrow easier.',
      facts,
      patternSuggestion: pattern,
      prompt:
        `Give me an evening wrap-up from my real local data. I logged ${hours(doneMin)} of ${hours(targetMin)} today; ` +
        `${slippedBlocks.length} focus block(s) remain open. Tell me what was done, what slipped, and tomorrow’s first small step. ` +
        'Preview any changes before applying them.',
    };
  }

  const facts = [
    `${hours(targetMin)} target today`,
    nextBlock
      ? `First/next: ${nextBlock.title.split('·')[0]?.trim()}`
      : 'All focus blocks complete',
  ];
  if (weakSubject) facts.push(`Watch: ${weakSubject}`);
  if (dueMistake) facts.push(`Review: ${dueMistake.chapter || dueMistake.summary}`);
  return {
    mode,
    title: mode === 'morning' ? 'Morning brief' : 'Midday check-in',
    headline:
      doneMin > 0
        ? 'You have momentum. Keep the next step obvious.'
        : 'Here is the shortest path into today.',
    facts,
    patternSuggestion: pattern,
    prompt:
      `Give me a ${mode === 'morning' ? 'morning brief' : 'midday check-in'} from my real local data. ` +
      `Today’s target is ${hours(targetMin)}, I have logged ${hours(doneMin)}, and my next block is ${nextBlock?.title ?? 'complete'}. ` +
      `${weakSubject ? `My current weak area looks like ${weakSubject}. ` : ''}` +
      `${dueMistake ? `A mistake review is due: ${dueMistake.chapter || dueMistake.summary}. ` : ''}` +
      'Give me one first small step and preview any changes before applying them.',
  };
}

export function parseVoiceQuickLog(
  transcript: string,
  subjects: string[]
): VoiceQuickLogDraft {
  const clean = transcript.replace(/\s+/g, ' ').trim();
  const lower = clean.toLowerCase();
  const subject =
    subjects.find((candidate) => lower.includes(candidate.toLowerCase())) ?? null;

  let durationMin: number | null = null;
  const hourMatch = lower.match(/(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h)\b/);
  const minuteMatch = lower.match(/(\d+)\s*(?:minutes?|mins?|min)\b/);
  if (hourMatch) durationMin = Math.round(Number(hourMatch[1]) * 60);
  if (minuteMatch) durationMin = (durationMin ?? 0) + Number(minuteMatch[1]);
  if (/\bhalf an hour\b/.test(lower)) durationMin = 30;
  if (/\ban hour\b/.test(lower) && durationMin === null) durationMin = 60;

  let chapter = clean
    .replace(/\b\d+(?:\.\d+)?\s*(?:hours?|hrs?|h|minutes?|mins?|min)\b/gi, ' ')
    .replace(/\b(?:half an hour|an hour|completed|complete|done|finished|studied|study|logged|log)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (subject) {
    chapter = chapter
      .replace(new RegExp(subject.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), ' ')
      .replace(/^[\s,.:-]+|[\s,.:-]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }
  return {
    subject,
    chapter: chapter || subject || '',
    durationMin:
      durationMin !== null && Number.isFinite(durationMin)
        ? Math.min(360, Math.max(5, durationMin))
        : null,
  };
}
