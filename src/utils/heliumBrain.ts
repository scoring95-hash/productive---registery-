import {
  AiActionName,
  AiProposedAction,
  DailyLog,
  GoalItem,
  PaceStatus,
  ScheduledDayTask,
  StudyOSState,
} from '../types/study';
import {
  computeStreak,
  getBlockLog,
  getExecutionBlocks,
  isSundayDate,
  shiftDateKey,
} from './storage';
import {
  GEMINI_HELIUM_LABEL,
  getGeminiHeliumStatus,
  sendGeminiHeliumChat,
} from './geminiHelium';
import { loadLocalCustomNotes } from './notebookEngine';
import { AiContextFlags, scopeAiContext } from './privacy';
import { getPrivacyPrefs, PrivacyPrefs } from './privacyCrypto';
import {
  AiProviderId,
  loadOpenJarvisConfig,
  sendOpenJarvisChat,
} from './openJarvis';
import { getWebEdgeSnapshot, streamWebEdgeChat } from './webEdgeAI';
import { runLocalCoach } from './localCoach';

export interface OffDaySlot {
  date: string;
  label: string;
  kind: 'recharge' | 'sunday' | 'buffer';
  capacityHrs: number;
  existingHrs: number;
  assignedHrs: number;
  freeHrs: number;
}

export interface RebalanceMove {
  taskId: string;
  title: string;
  fromDate: string;
  toDate: string;
  toSlot: string;
  hours: number;
  isSplitPart?: boolean;
  reason: string;
}

export interface OffDayRebalancePlan {
  generatedAt: string;
  missedTasks: ScheduledDayTask[];
  offDays: OffDaySlot[];
  moves: RebalanceMove[];
  unassignedTitles: string[];
  totalMissedHrs: number;
  totalMovedHrs: number;
  summary: string;
}

export interface HeliumSituationBrief {
  paceStatus: PaceStatus;
  paceLabel: string;
  paceScore: number;
  whereYouAre: string;
  paceReason: string;
  nextMoves: Array<{ label: string; detail: string; action?: AiProposedAction }>;
  riskAlerts: string[];
  roadmapDone: number;
  roadmapTotal: number;
  roadmapPct: number;
  todayHoursDone: number;
  todayHoursTarget: number;
  weekHoursDone: number;
  weekHoursTarget: number;
  goalsDone: number;
  goalsTotal: number;
  openErrors: number;
  streak: number;
  missedCount: number;
  nextOffDay: OffDaySlot | null;
  rebalancePlan: OffDayRebalancePlan;
}

export type HeliumCommandMode = 'autopilot' | 'rebalance' | 'status' | 'action' | 'chat';

export interface HeliumCommandResult {
  mode: HeliumCommandMode;
  reply: string;
  brief: HeliumSituationBrief;
  rebalancePlan?: OffDayRebalancePlan;
  actions: AiProposedAction[];
  engineLabel: string;
  usedCloud: boolean;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function formatShortDate(dateKey: string, todayKey: string): string {
  if (dateKey === todayKey) return 'Today';
  if (dateKey === shiftDateKey(todayKey, 1)) return 'Tomorrow';
  try {
    const dt = new Date(`${dateKey}T12:00:00`);
    return dt.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  } catch {
    return dateKey;
  }
}

function estimateTaskHours(task: ScheduledDayTask): number {
  if (typeof task.hours === 'number' && Number.isFinite(task.hours) && task.hours > 0) {
    return Math.min(8, round1(task.hours));
  }
  return 1;
}

function sumTaskHoursForDate(tasks: ScheduledDayTask[], dateKey: string): number {
  return round1(
    tasks
      .filter((t) => t.date === dateKey && !t.isRest && !t.done)
      .reduce((acc, t) => acc + estimateTaskHours(t), 0)
  );
}

/**
 * Computes a burnout-safe recovery plan that shifts missed (and optionally today's
 * unfinished) tasks into upcoming off/recharge days, Sundays, and light buffer days.
 */
export function computeOffDayPlan(
  state: StudyOSState,
  selectedDate: string,
  options?: { includeTodayIncomplete?: boolean; lookaheadDays?: number }
): OffDayRebalancePlan {
  const lookahead = options?.lookaheadDays ?? 21;
  const includeToday = Boolean(options?.includeTodayIncomplete);
  const allTasks = state.scheduledTasks ?? [];
  const rechargeSet = new Set(state.rechargeDates ?? []);

  const missedTasks = allTasks
    .filter(
      (t) =>
        !t.done &&
        !t.isRest &&
        (t.date < selectedDate || (includeToday && t.date === selectedDate))
    )
    .sort((a, b) => a.date.localeCompare(b.date));

  const rechargeCap = Math.max(
    1,
    Math.min(
      6,
      state.planMeta?.rechargeDayHours ??
        state.budgetPlan?.rechargeHours ??
        2.5
    )
  );
  const regularCap = Math.max(
    2,
    Math.min(
      12,
      state.planMeta?.dailyStudyHours ??
        state.budgetPlan?.regularHours ??
        4
    )
  );

  const offDays: OffDaySlot[] = [];
  const bufferDays: OffDaySlot[] = [];

  for (let offset = 1; offset <= lookahead; offset++) {
    const d = shiftDateKey(selectedDate, offset);
    const isRecharge = rechargeSet.has(d);
    const isSun = isSundayDate(d);
    const existingHrs = sumTaskHoursForDate(allTasks, d);
    if (isRecharge) {
      const freeHrs = Math.max(0, round1(rechargeCap - existingHrs));
      offDays.push({
        date: d,
        label: `Off Day · ${formatShortDate(d, selectedDate)}`,
        kind: 'recharge',
        capacityHrs: rechargeCap,
        existingHrs,
        assignedHrs: 0,
        freeHrs,
      });
    } else if (isSun) {
      const freeHrs = Math.max(0, round1(rechargeCap - existingHrs));
      offDays.push({
        date: d,
        label: `Sunday Off · ${formatShortDate(d, selectedDate)}`,
        kind: 'sunday',
        capacityHrs: rechargeCap,
        existingHrs,
        assignedHrs: 0,
        freeHrs,
      });
    } else {
      const bufferAllowance = Math.max(0, round1(Math.min(2, regularCap * 0.4) - Math.max(0, existingHrs - regularCap * 0.6)));
      if (bufferAllowance >= 0.5) {
        bufferDays.push({
          date: d,
          label: `Buffer · ${formatShortDate(d, selectedDate)}`,
          kind: 'buffer',
          capacityHrs: round1(bufferAllowance + existingHrs),
          existingHrs,
          assignedHrs: 0,
          freeHrs: bufferAllowance,
        });
      }
    }
  }

  // Prioritize explicit off/recharge days & Sundays first, then light weekday buffers
  const orderedPool = [...offDays, ...bufferDays];
  const moves: RebalanceMove[] = [];
  const unassignedTitles: string[] = [];
  const slots = ['Morning', 'Afternoon', 'Light Wrap'];

  for (const task of missedTasks) {
    let remaining = estimateTaskHours(task);
    let placedAny = false;
    let partIdx = 0;

    // Try single-slot placement first (no split needed!)
    const wholeFit = orderedPool.find((day) => day.freeHrs >= remaining);
    if (wholeFit) {
      const slotName = slots[Math.min(slots.length - 1, Math.floor(wholeFit.assignedHrs / 1))];
      wholeFit.assignedHrs = round1(wholeFit.assignedHrs + remaining);
      wholeFit.freeHrs = Math.max(0, round1(wholeFit.freeHrs - remaining));
      moves.push({
        taskId: task.id,
        title: task.title,
        fromDate: task.date,
        toDate: wholeFit.date,
        toSlot: slotName,
        hours: remaining,
        reason:
          wholeFit.kind === 'buffer'
            ? `Off days are full — placed cleanly in a light weekday buffer.`
            : `Fits inside your protected ${wholeFit.capacityHrs}h off-day cap.`,
      });
      continue;
    }

    // Otherwise split cleanly across available off days / buffers (min 0.5h chunks)
    for (const day of orderedPool) {
      if (remaining < 0.25) break;
      if (day.freeHrs < 0.5) continue;
      const chunk = round1(Math.min(remaining, day.freeHrs));
      partIdx += 1;
      day.assignedHrs = round1(day.assignedHrs + chunk);
      day.freeHrs = Math.max(0, round1(day.freeHrs - chunk));
      remaining = round1(remaining - chunk);
      placedAny = true;
      moves.push({
        taskId: task.id,
        title: remaining >= 0.25 || partIdx > 1 ? `${task.title} (Part ${partIdx})` : task.title,
        fromDate: task.date,
        toDate: day.date,
        toSlot: 'Off-Day Split',
        hours: chunk,
        isSplitPart: true,
        reason: `Split across off days to protect rest (capped at ${day.capacityHrs}h/day).`,
      });
    }

    if (!placedAny || remaining >= 0.5) {
      unassignedTitles.push(task.title);
    }
  }

  const totalMissedHrs = round1(missedTasks.reduce((acc, t) => acc + estimateTaskHours(t), 0));
  const totalMovedHrs = round1(moves.reduce((acc, m) => acc + m.hours, 0));

  let summary = '';
  if (missedTasks.length === 0) {
    summary =
      offDays.length > 0
        ? `All caught up — zero missed tasks. Your next off day (${offDays[0].label}) stays 100% protected for rest or light revision.`
        : `All caught up — zero missed tasks. Tip: mark an off/recharge day so your Personal Assistant always has a burnout-safe buffer ready.`;
  } else if (moves.length > 0) {
    const uniqueTargetDays = new Set(moves.map((m) => formatShortDate(m.toDate, selectedDate)));
    summary = `Your Personal Assistant mapped ${missedTasks.length} missed task${missedTasks.length === 1 ? '' : 's'} (${totalMissedHrs}h) into ${Array.from(uniqueTargetDays).slice(0, 3).join(', ')}${uniqueTargetDays.size > 3 ? '…' : ''} without exceeding your ${rechargeCap}h/day recovery cap.`;
  } else {
    summary = `Found ${missedTasks.length} missed task${missedTasks.length === 1 ? '' : 's'}, but upcoming off days are full. Add a recharge day to rebalance safely.`;
  }

  return {
    generatedAt: new Date().toISOString(),
    missedTasks,
    offDays: offDays.slice(0, 4),
    moves,
    unassignedTitles,
    totalMissedHrs,
    totalMovedHrs,
    summary,
  };
}

export function buildHeliumSituationBrief(
  state: StudyOSState,
  selectedDate: string
): HeliumSituationBrief {
  const blocks = getExecutionBlocks(state.settings).filter((b) => !b.isRecovery);
  const dayLog: DailyLog | undefined = state.dailyLogs[selectedDate];
  const todayHoursTarget = round1(
    state.planMeta?.dailyStudyHours ??
      blocks.reduce((acc, b) => acc + b.targetHours, 0)
  );
  const todayMinutes =
    blocks.reduce((acc, b) => acc + (dayLog ? getBlockLog(dayLog, b.id).minutesLogged : 0), 0) +
    (dayLog?.pwLectures ?? []).reduce((acc, l) => acc + l.durationMin, 0);
  const todayHoursDone = round1(todayMinutes / 60);

  // Rolling 7-day focus hours
  let weekMinutes = 0;
  for (let i = 0; i < 7; i++) {
    const d = shiftDateKey(selectedDate, -i);
    const l = state.dailyLogs[d];
    if (!l) continue;
    weekMinutes +=
      blocks.reduce((acc, b) => acc + getBlockLog(l, b.id).minutesLogged, 0) +
      (l.pwLectures ?? []).reduce((acc, lec) => acc + lec.durationMin, 0);
  }
  const weekHoursDone = round1(weekMinutes / 60);
  const rechargeDaysCount = (state.rechargeDates ?? []).filter(
    (d) => d <= selectedDate && d >= shiftDateKey(selectedDate, -6)
  ).length;
  const weekHoursTarget = round1(Math.max(1, (7 - rechargeDaysCount) * (todayHoursTarget || 4)));

  const roadmapTotal = state.chapters.length;
  const roadmapDone = state.chapters.filter((c) => c.status === 'Done').length;
  const roadmapPct = roadmapTotal > 0 ? Math.round((roadmapDone / roadmapTotal) * 100) : 0;

  const goals: GoalItem[] = state.goals ?? [];
  const goalsTotal = goals.length;
  const goalsDone = goals.filter((g) => g.done).length;

  const openErrors = state.errorLog.filter((e) => e.status === 'Revisit').length;
  const streak = computeStreak(
    state.dailyLogs,
    selectedDate,
    state.settings.mvdTasks.map((t) => t.id),
    state.settings.streakMinStudyMin,
    state.settings.workspace.blockTracks,
    getExecutionBlocks(state.settings)
  );

  const rebalancePlan = computeOffDayPlan(state, selectedDate);
  const missedCount = rebalancePlan.missedTasks.length;

  const todayPct = todayHoursTarget > 0 ? Math.min(100, (todayHoursDone / todayHoursTarget) * 100) : 0;
  const weekPct = weekHoursTarget > 0 ? Math.min(100, (weekHoursDone / weekHoursTarget) * 100) : 0;
  const goalsPct = goalsTotal > 0 ? (goalsDone / goalsTotal) * 100 : 75;

  const isBrandNew = roadmapTotal === 0 && weekHoursDone === 0 && goalsTotal === 0 && missedCount === 0;
  let paceScore = isBrandNew
    ? 100
    : Math.round(
        roadmapPct * 0.25 +
          weekPct * 0.35 +
          todayPct * 0.2 +
          goalsPct * 0.2 -
          Math.min(20, missedCount * 5)
      );
  paceScore = Math.max(0, Math.min(100, paceScore));

  let paceStatus: PaceStatus = 'on_track';
  let paceLabel = 'On Pace';
  if (isBrandNew) {
    paceStatus = 'on_track';
    paceLabel = 'Ready';
  } else if (paceScore >= 85 && missedCount === 0) {
    paceStatus = 'ahead';
    paceLabel = 'Ahead of Pace';
  } else if (paceScore >= 65 && missedCount <= 1) {
    paceStatus = 'on_track';
    paceLabel = 'On Pace';
  } else if (paceScore >= 40) {
    paceStatus = 'slightly_behind';
    paceLabel = 'Slightly Behind';
  } else {
    paceStatus = 'behind';
    paceLabel = 'Needs Catch-Up';
  }

  const nextMoves: HeliumSituationBrief['nextMoves'] = [];
  const nextIncompleteBlock = blocks.find((b) => !dayLog || !getBlockLog(dayLog, b.id).completed);
  if (nextIncompleteBlock) {
    const logged = dayLog ? getBlockLog(dayLog, nextIncompleteBlock.id).minutesLogged : 0;
    const remMin = Math.max(15, Math.round(nextIncompleteBlock.targetHours * 60 - logged));
    nextMoves.push({
      label: `Start ${nextIncompleteBlock.title.split('·')[0]?.trim() || nextIncompleteBlock.title}`,
      detail: `${remMin}m left today`,
      action: {
        id: `hel-timer-${Date.now()}`,
        name: 'startFocusTimer',
        args: { slot: nextIncompleteBlock.id },
        summary: `Start live timer for ${nextIncompleteBlock.title.split('·')[0]?.trim() || 'Focus Block'}`,
        status: 'pending',
      },
    });
  }

  const priorityChapter = state.chapters
    .filter((c) => c.status !== 'Done')
    .sort((a, b) => {
      const rank = (s: string) => (s === 'Priority Pending' ? 0 : s === 'Needs Practice' ? 1 : 2);
      return rank(a.status) - rank(b.status) || Number(Boolean(b.highRoi)) - Number(Boolean(a.highRoi));
    })[0];
  if (priorityChapter) {
    nextMoves.push({
      label: priorityChapter.title,
      detail: `${priorityChapter.subject} · ${priorityChapter.status}`,
      action: {
        id: `hel-ch-task-${Date.now()}`,
        name: 'addScheduledTask',
        args: {
          title: `Focus: ${priorityChapter.title}`,
          date: selectedDate,
          slot: 'Next Block',
          hours: 1.5,
        },
        summary: `Schedule "${priorityChapter.title}" (1.5h) into today's plan`,
        status: 'pending',
      },
    });
  }

  if (openErrors > 0) {
    nextMoves.push({
      label: `Convert ${openErrors} open mistake${openErrors === 1 ? '' : 's'} to cards`,
      detail: 'Turn errors into active-recall drills',
      action: {
        id: `hel-err-cards-${Date.now()}`,
        name: 'generateErrorFlashcards',
        args: { limit: Math.min(5, openErrors) },
        summary: `Create ${Math.min(5, openErrors)} Grill Me flashcards from open mistakes`,
        status: 'pending',
      },
    });
  }

  if (nextMoves.length === 0) {
    nextMoves.push({
      label: 'Plan tomorrow calmly',
      detail: 'No overdue tasks or pending blocks',
    });
  }

  const riskAlerts: string[] = [];
  if (missedCount > 0) {
    riskAlerts.push(
      `${missedCount} overdue task${missedCount === 1 ? '' : 's'} (${rebalancePlan.totalMissedHrs}h) — your Personal Assistant can shift them into your off days safely.`
    );
  }
  const soonTest = state.tests
    .filter((t) => t.status === 'Upcoming' && t.scheduledDate >= selectedDate)
    .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate))[0];
  if (soonTest) {
    riskAlerts.push(`Upcoming: ${soonTest.title} on ${formatShortDate(soonTest.scheduledDate, selectedDate)}.`);
  }
  if (openErrors >= 3) {
    riskAlerts.push(`${openErrors} open items waiting in ${state.settings.workspace.errorLogTitle}.`);
  }

  const whereYouAre = isBrandNew
    ? 'Clean slate ready. Add a goal, import a plan, or let your Personal Assistant start your first focus block.'
    : `${roadmapDone}/${roadmapTotal} roadmap done (${roadmapPct}%) · ${todayHoursDone}h/${todayHoursTarget}h today · ${weekHoursDone}h/${weekHoursTarget}h this week · ${goalsDone}/${goalsTotal} goals · ${streak}-day streak.`;

  const paceReason = isBrandNew
    ? 'Once you log your first session or add tasks, your Personal Assistant tracks your pace live.'
    : missedCount > 0
      ? `Behind mainly due to ${missedCount} missed task${missedCount === 1 ? '' : 's'} (${rebalancePlan.totalMissedHrs}h). ${rebalancePlan.summary}`
      : weekHoursDone >= weekHoursTarget * 0.85
        ? `Strong weekly momentum (${weekHoursDone}h of ${weekHoursTarget}h target) with zero overdue backlog.`
        : `You are ${round1(Math.max(0, weekHoursTarget - weekHoursDone))}h short of your 7-day pace target — one focused block today closes the gap.`;

  return {
    paceStatus,
    paceLabel,
    paceScore,
    whereYouAre,
    paceReason,
    nextMoves: nextMoves.slice(0, 3),
    riskAlerts: riskAlerts.slice(0, 3),
    roadmapDone,
    roadmapTotal,
    roadmapPct,
    todayHoursDone,
    todayHoursTarget,
    weekHoursDone,
    weekHoursTarget,
    goalsDone,
    goalsTotal,
    openErrors,
    streak,
    missedCount,
    nextOffDay: rebalancePlan.offDays[0] || null,
    rebalancePlan,
  };
}

function makeRebalanceAction(plan: OffDayRebalancePlan): AiProposedAction {
  const targetPreview = Array.from(new Set(plan.moves.map((m) => m.toDate))).slice(0, 2).join(', ');
  return {
    id: `hel-rebal-${Date.now()}`,
    name: 'rebalanceMissedTasks',
    args: { moves: plan.moves },
    summary: `Shift ${plan.missedTasks.length} missed task${plan.missedTasks.length === 1 ? '' : 's'} (${plan.totalMovedHrs}h) → ${targetPreview || 'upcoming off days'}`,
    status: 'pending',
  };
}

export type HeliumEngineRoute =
  | 'cloud-gemini'
  | 'browser-edge'
  | 'openjarvis'
  | 'local-coach';

/**
 * Which engine may answer a freeform command. Cloud Gemini is used only
 * when it is the selected provider and neither Private mode nor Strict
 * Offline Shield is on. On-device AI may still run under Private/Shield
 * (nothing leaves the device); a LAN server may not. Everything else
 * falls back to the deterministic Local Coach — never to cloud.
 */
export function resolveHeliumEngineRoute(params: {
  provider: AiProviderId;
  privacy: Pick<PrivacyPrefs, 'mode' | 'strictOffline'>;
  cloudReady: boolean;
  edgeReady: boolean;
}): HeliumEngineRoute {
  const networkBlocked = params.privacy.strictOffline || params.privacy.mode === 'private';
  if (params.provider === 'browser-edge') {
    return params.edgeReady ? 'browser-edge' : 'local-coach';
  }
  if (networkBlocked) return 'local-coach';
  if (params.provider === 'gemini') {
    return params.cloudReady ? 'cloud-gemini' : 'local-coach';
  }
  if (params.provider === 'openjarvis') return 'openjarvis';
  return 'local-coach';
}

/**
 * Compact context for an AI engine, scoped by the user's aiContextFlags:
 * roadmap titles, mistake summaries, saved-video titles, and notes are
 * present only when their category is enabled (see scopeAiContext).
 * Core today/goal/test/task summaries always remain for planning.
 */
export function buildHeliumAiContext(
  state: StudyOSState,
  selectedDate: string,
  brief: HeliumSituationBrief,
  flags: AiContextFlags
): Record<string, unknown> {
  const localNotes = flags.notes ? loadLocalCustomNotes() : [];
  return scopeAiContext(
    {
      today: selectedDate,
      appName: state.settings.workspace.appName,
      // brief.whereYouAre embeds roadmap counts; keep it out when the
      // roadmap category is off.
      whereYouAre: flags.roadmap
        ? brief.whereYouAre
        : `${brief.todayHoursDone}h/${brief.todayHoursTarget}h today · ${brief.weekHoursDone}h/${brief.weekHoursTarget}h this week · ${brief.goalsDone}/${brief.goalsTotal} goals · ${brief.streak}-day streak.`,
      paceStatus: brief.paceStatus,
      paceScore: brief.paceScore,
      missedTasks: brief.rebalancePlan.missedTasks.slice(0, 10).map((t) => ({
        id: t.id,
        date: t.date,
        title: t.title,
        hours: t.hours || 1,
      })),
      nextOffDays: brief.rebalancePlan.offDays.map((d) => ({
        date: d.date,
        kind: d.kind,
        freeHrs: d.freeHrs,
        capacityHrs: d.capacityHrs,
      })),
      pendingChapters: state.chapters
        .filter((c) => c.status !== 'Done')
        .slice(0, 12)
        .map((c) => ({ id: c.id, title: c.title, subject: c.subject, status: c.status })),
      openGoals: (state.goals ?? [])
        .filter((g) => !g.done)
        .slice(0, 10)
        .map((g) => ({ id: g.id, horizon: g.horizon, title: g.title })),
      upcomingTests: state.tests
        .filter((t) => t.status === 'Upcoming')
        .slice(0, 5)
        .map((t) => ({ title: t.title, scheduledDate: t.scheduledDate })),
      openErrors: state.errorLog
        .filter((e) => e.status === 'Revisit')
        .slice(0, 6)
        .map((e) => ({ subject: e.subject, chapter: e.chapter, summary: e.summary })),
      videos: (state.youtubeSources ?? [])
        .slice(0, 6)
        .map((v) => ({ title: v.title, subject: v.subject, watched: v.watched })),
    },
    flags,
    localNotes.map((n) => ({ t: n.title, s: n.subject, c: n.content }))
  );
}

/**
 * Unified Helium Executive Brain:
 * - Always executes real app math, situation checks, and off-day rebalancing instantly
 *   with zero setup required.
 * - Escalates open-ended reasoning only to the engine the user selected:
 *   cloud Personal Assistant (`gemini-helium`, server or personal BYOK)
 *   solely when provider=gemini and Private/Shield is off; on-device or
 *   local-server engines through their existing routes; otherwise the
 *   deterministic Local Coach. Context is scoped by aiContextFlags.
 */
export async function runHeliumCommand(params: {
  prompt: string;
  state: StudyOSState;
  selectedDate: string;
  forceMode?: HeliumCommandMode;
  signal?: AbortSignal;
}): Promise<HeliumCommandResult> {
  const { prompt, state, selectedDate, forceMode, signal } = params;
  const trimmed = prompt.trim();
  const q = trimmed.toLowerCase();
  const brief = buildHeliumSituationBrief(state, selectedDate);
  const geminiStatus = getGeminiHeliumStatus();
  const cloudReady = geminiStatus === 'server-ready' || geminiStatus === 'byok-ready';
  const privacy = getPrivacyPrefs();
  const providerConfig = loadOpenJarvisConfig();
  const networkBlocked = privacy.strictOffline || privacy.mode === 'private';

  const actions: AiProposedAction[] = [];

  // 1. FULL AUTOPILOT ("nothing to do myself", "sort out everything", "handle it all")
  if (
    forceMode === 'autopilot' ||
    /nothing to do myself|sort\s*out everything|do everything|handle everything|take over|autopilot|run my day|fix my schedule/.test(q)
  ) {
    if (brief.rebalancePlan.moves.length > 0) {
      actions.push(makeRebalanceAction(brief.rebalancePlan));
    }
    const nextBlock = getExecutionBlocks(state.settings).find(
      (b) => !b.isRecovery && !(state.dailyLogs[selectedDate] && getBlockLog(state.dailyLogs[selectedDate], b.id).completed)
    );
    if (nextBlock) {
      actions.push({
        id: `hel-auto-timer-${Date.now()}`,
        name: 'startFocusTimer',
        args: { slot: nextBlock.id },
        summary: `Start live focus timer for ${nextBlock.title.split('·')[0]?.trim() || 'Block 1'}`,
        status: 'pending',
      });
    }
    if (brief.openErrors > 0) {
      actions.push({
        id: `hel-auto-err-${Date.now()}`,
        name: 'generateErrorFlashcards',
        args: { limit: Math.min(5, brief.openErrors) },
        summary: `Turn ${Math.min(5, brief.openErrors)} open mistake${brief.openErrors === 1 ? '' : 's'} into Grill Me flashcards`,
        status: 'pending',
      });
    }
    if (brief.roadmapTotal > brief.roadmapDone && brief.rebalancePlan.missedTasks.length === 0) {
      const topCh = state.chapters.find((c) => c.status === 'Priority Pending') || state.chapters.find((c) => c.status !== 'Done');
      if (topCh) {
        actions.push({
          id: `hel-auto-ch-${Date.now()}`,
          name: 'addScheduledTask',
          args: { title: `Focus: ${topCh.title}`, date: selectedDate, slot: 'Next Block', hours: 1.5 },
          summary: `Add top priority "${topCh.title}" (1.5h) to today's plan`,
          status: 'pending',
        });
      }
    }
    if (!brief.nextOffDay) {
      const nextSunday = [1, 2, 3, 4, 5, 6, 7]
        .map((n) => shiftDateKey(selectedDate, n))
        .find((d) => isSundayDate(d));
      if (nextSunday) {
        actions.push({
          id: `hel-auto-off-${Date.now()}`,
          name: 'addRechargeDate',
          args: { date: nextSunday },
          summary: `Protect ${formatShortDate(nextSunday, selectedDate)} as your recovery off day`,
          status: 'pending',
        });
      }
    }

    const reply = [
      `**Here is a plan preview — nothing has changed yet.**`,
      `- **Where you are:** ${brief.whereYouAre}`,
      `- **Pace:** **${brief.paceLabel}** (${brief.paceScore}/100) — ${brief.paceReason}`,
      brief.rebalancePlan.missedTasks.length > 0
        ? `- **Off-day management:** ${brief.rebalancePlan.summary}`
        : `- **Off-day buffer:** Zero overdue tasks — your upcoming off days stay protected.`,
      actions.length > 0
        ? `Review the ${actions.length} proposed change${actions.length === 1 ? '' : 's'} below. Nothing is applied until you tap **Apply** (Undo stays available).`
        : `Everything is already organized and on track — no changes needed.`,
    ].join('\n');

    return {
      mode: 'autopilot',
      reply,
      brief,
      rebalancePlan: brief.rebalancePlan,
      actions,
      engineLabel: 'Personal Assistant Autopilot Brain',
      usedCloud: false,
    };
  }

  // 2. OFF-DAY REBALANCING ("missed", "can't finish", "couldn't complete", "off day", "rest day")
  if (
    forceMode === 'rebalance' ||
    /off\s*day|rest\s*day|recharge|missed|couldn.?t complete|can.?t complete|cannot complete|unable to complete|not able to complete|reschedule|rebalance|push task|move task|overflow/.test(q)
  ) {
    const includeToday = /today|this task|right now|can.?t finish|not able to finish|won.?t finish/.test(q);
    const plan = computeOffDayPlan(state, selectedDate, { includeTodayIncomplete: includeToday });
    if (plan.moves.length > 0) {
      actions.push(makeRebalanceAction(plan));
    } else if (plan.offDays.length === 0) {
      const nextSunday = [1, 2, 3, 4, 5, 6, 7]
        .map((n) => shiftDateKey(selectedDate, n))
        .find((d) => isSundayDate(d));
      if (nextSunday) {
        actions.push({
          id: `hel-add-off-${Date.now()}`,
          name: 'addRechargeDate',
          args: { date: nextSunday },
          summary: `Mark ${formatShortDate(nextSunday, selectedDate)} as an off/recharge day`,
          status: 'pending',
        });
      }
    }

    const lines = [
      `**Off-Day Recovery Plan**`,
      plan.summary,
      plan.moves.length > 0
        ? `Review the ${plan.moves.length} move${plan.moves.length === 1 ? '' : 's'} below and click **Apply All** to update your calendar safely (with **Undo**).`
        : '',
      plan.unassignedTitles.length > 0
        ? `Still needs an extra day: ${plan.unassignedTitles.slice(0, 3).join(', ')}.`
        : '',
    ].filter(Boolean);

    return {
      mode: 'rebalance',
      reply: lines.join('\n\n'),
      brief,
      rebalancePlan: plan,
      actions,
      engineLabel: 'Personal Assistant Off-Day Scheduler',
      usedCloud: false,
    };
  }

  // 3. WHERE AM I & PACE CHECK
  if (
    forceMode === 'status' ||
    /where am i|where i.?m|on pace|am i going|my pace|progress|how am i doing|catch up|status/.test(q)
  ) {
    const reply = [
      `**${brief.paceLabel} · ${brief.paceScore}/100**`,
      `- **Where you are:** ${brief.whereYouAre}`,
      `- **Pace check:** ${brief.paceReason}`,
      `- **Off-day safety net:** ${brief.rebalancePlan.summary}`,
      brief.nextMoves.length > 0
        ? `- **Next best move:** ${brief.nextMoves[0].label} (${brief.nextMoves[0].detail}).`
        : '',
    ]
      .filter(Boolean)
      .join('\n');

    const statusActions = brief.nextMoves
      .map((m) => m.action)
      .filter((a): a is AiProposedAction => Boolean(a));
    if (brief.rebalancePlan.moves.length > 0) {
      statusActions.unshift(makeRebalanceAction(brief.rebalancePlan));
    }

    return {
      mode: 'status',
      reply,
      brief,
      rebalancePlan: brief.rebalancePlan,
      actions: statusActions,
      engineLabel: 'Personal Assistant Pace Engine',
      usedCloud: false,
    };
  }

  // 4. DIRECT INSTANT UI / WORKSPACE COMMANDS (work offline + instant!)
  const logMatch = q.match(/\blog\s+(\d+)\s*(?:m|min|mins|minutes?|h|hr|hrs|hours?)\s*(.*)/i);
  if (logMatch) {
    const rawNum = Number(logMatch[1]);
    const isHrs = /h|hr|hrs|hour/.test(q.slice(q.indexOf(logMatch[1]), q.indexOf(logMatch[1]) + 8));
    const minutes = Math.min(600, Math.max(5, Math.round(isHrs ? rawNum * 60 : rawNum)));
    const topic = (logMatch[2] || 'Focused Session').trim();
    const subject = state.settings.workspace.subjects[0] || 'General';
    actions.push({
      id: `hel-log-${Date.now()}`,
      name: 'logStudySession',
      args: { subject, chapter: topic, topic, durationMin: minutes },
      summary: `Log ${minutes}m session: "${topic}"`,
      status: 'pending',
    });
    return {
      mode: 'action',
      reply: `Prepared to log **${minutes}m** for **${topic}**. Tap Apply to record it right now.`,
      brief,
      actions,
      engineLabel: 'Personal Assistant Action Engine',
      usedCloud: false,
    };
  }

  if (/start (?:focus|timer|block)|begin focus/.test(q)) {
    const nextBlock = getExecutionBlocks(state.settings).find((b) => !b.isRecovery);
    if (nextBlock) {
      actions.push({
        id: `hel-start-${Date.now()}`,
        name: 'startFocusTimer',
        args: { slot: nextBlock.id },
        summary: `Start timer for ${nextBlock.title.split('·')[0]?.trim() || 'Focus Block'}`,
        status: 'pending',
      });
      return {
        mode: 'action',
        reply: `Ready to launch **${nextBlock.title.split('·')[0]?.trim() || 'Focus Block'}**.`,
        brief,
        actions,
        engineLabel: 'Personal Assistant Action Engine',
        usedCloud: false,
      };
    }
  }

  if (/pause timer|stop timer/.test(q)) {
    actions.push({
      id: `hel-pause-${Date.now()}`,
      name: 'pauseFocusTimer',
      args: {},
      summary: 'Pause the active focus timer',
      status: 'pending',
    });
    return {
      mode: 'action',
      reply: 'Ready to pause your active timer.',
      brief,
      actions,
      engineLabel: 'Personal Assistant Action Engine',
      usedCloud: false,
    };
  }

  if (/light day|low energy|mvd|tired today/.test(q)) {
    actions.push({
      id: `hel-mvd-${Date.now()}`,
      name: 'setMvdMode',
      args: { enabled: true },
      summary: 'Turn on Light Day (MVD) mode',
      status: 'pending',
    });
    return {
      mode: 'action',
      reply: 'Got you — switching to **Light Day (MVD)** keeps your streak alive with only essentials.',
      brief,
      actions,
      engineLabel: 'Personal Assistant Action Engine',
      usedCloud: false,
    };
  }

  if (/dark mode|obsidian|night theme/.test(q)) {
    actions.push({
      id: `hel-theme-${Date.now()}`,
      name: 'setAppTheme',
      args: { theme: 'night' },
      summary: 'Switch theme to Obsidian Gold (Dark)',
      status: 'pending',
    });
    return {
      mode: 'action',
      reply: 'Ready to shift the entire UI to **Obsidian Gold** dark mode.',
      brief,
      actions,
      engineLabel: 'Personal Assistant Action Engine',
      usedCloud: false,
    };
  }

  if (/light mode|minimal studio|day theme/.test(q)) {
    actions.push({
      id: `hel-theme-${Date.now()}`,
      name: 'setAppTheme',
      args: { theme: 'calm' },
      summary: 'Switch theme to Minimal Studio (Light)',
      status: 'pending',
    });
    return {
      mode: 'action',
      reply: 'Ready to shift back to **Minimal Studio**.',
      brief,
      actions,
      engineLabel: 'Personal Assistant Action Engine',
      usedCloud: false,
    };
  }

  if (/immersive 3d|more 3d/.test(q)) {
    actions.push({
      id: `hel-depth-${Date.now()}`,
      name: 'setDepthMode',
      args: { depth: 'immersive' },
      summary: 'Enable Immersive 3D depth mode',
      status: 'pending',
    });
    return {
      mode: 'action',
      reply: 'Switching depth to **Immersive 3D** with full orbital perspective.',
      brief,
      actions,
      engineLabel: 'Personal Assistant Action Engine',
      usedCloud: false,
    };
  }

  if (/\b(?:open|go to|show)\s+(today|roadmap|syllabus|tests?|errors?|grill|recall|ai|youtube|notes|customize|settings)\b/i.test(q)) {
    const target = q.match(/\b(?:today|roadmap|syllabus|tests?|errors?|grill|recall|ai|youtube|notes|customize|settings)\b/i)?.[0] || '';
    const map: Record<string, string> = {
      today: 'today',
      roadmap: 'syllabus',
      syllabus: 'syllabus',
      test: 'tests',
      tests: 'tests',
      error: 'tests',
      errors: 'tests',
      grill: 'grill',
      recall: 'grill',
      ai: 'ai',
      youtube: 'ai',
      notes: 'ai',
      customize: 'customize',
      settings: 'customize',
    };
    const tab = map[target.toLowerCase()] || 'overview';
    actions.push({
      id: `hel-nav-${Date.now()}`,
      name: 'navigateToTab',
      args: { tab },
      summary: `Open ${tab} screen`,
      status: 'pending',
    });
    return {
      mode: 'action',
      reply: `Opening **${tab}** for you.`,
      brief,
      actions,
      engineLabel: 'Personal Assistant Navigation',
      usedCloud: false,
    };
  }

  // 5. FREEFORM COMMANDS go only to the selected engine (see
  // resolveHeliumEngineRoute). Non-Gemini providers and Private/Shield
  // never trigger a cloud fetch.
  const route = resolveHeliumEngineRoute({
    provider: providerConfig.provider,
    privacy,
    cloudReady,
    edgeReady: getWebEdgeSnapshot().status === 'ready',
  });
  const scopedContext = () =>
    buildHeliumAiContext(state, selectedDate, brief, privacy.aiContextFlags);
  const rebalancePlan =
    brief.rebalancePlan.missedTasks.length > 0 ? brief.rebalancePlan : undefined;

  if (route === 'cloud-gemini') {
    try {
      const gemRes = await sendGeminiHeliumChat({
        message: trimmed,
        history: [],
        workspaceContext: scopedContext(),
        assistantMode: 'coach',
        dryRun: false,
        signal,
      });
      return {
        mode: 'chat',
        reply: gemRes.reply,
        brief,
        rebalancePlan,
        actions: gemRes.proposedActions,
        engineLabel: `${GEMINI_HELIUM_LABEL} · Live`,
        usedCloud: true,
      };
    } catch {
      // Graceful fallback to built-in Helium brain below
    }
  } else if (route === 'browser-edge') {
    try {
      const edgeRes = await streamWebEdgeChat({
        systemPrompt: [
          `You are the Personal Assistant running privately on-device inside ${state.settings.workspace.appName}.`,
          'Be calm, concise, and practical. You cannot change the workspace; suggest next steps in plain language.',
          `Context JSON: ${JSON.stringify(scopedContext()).slice(0, 2200)}`,
        ].join('\n\n'),
        history: [],
        prompt: trimmed,
        signal,
      });
      return {
        mode: 'chat',
        reply: edgeRes.reply,
        brief,
        rebalancePlan,
        actions: [],
        engineLabel: `${edgeRes.modelUsed} · On-device`,
        usedCloud: false,
      };
    } catch {
      // Graceful fallback to built-in Helium brain below
    }
  } else if (route === 'openjarvis') {
    try {
      const ojRes = await sendOpenJarvisChat({
        baseUrl: providerConfig.baseUrl,
        model: providerConfig.model,
        systemPrompt: [
          `You are the Personal Assistant connected to a local server inside ${state.settings.workspace.appName}.`,
          'Be calm, structured, and practical. You cannot change the workspace; suggest next steps in plain language.',
          `Attached context JSON: ${JSON.stringify(scopedContext()).slice(0, 8000)}`,
        ].join('\n\n'),
        messages: [{ role: 'user', content: trimmed }],
        signal,
      });
      return {
        mode: 'chat',
        reply: ojRes.reply,
        brief,
        rebalancePlan,
        actions: [],
        engineLabel: `${ojRes.modelUsed} · Local Server`,
        usedCloud: false,
      };
    } catch {
      // Graceful fallback to built-in Helium brain below
    }
  } else if (providerConfig.provider === 'local-coach' || networkBlocked) {
    // Explicit Local Coach, or Private/Shield with a network engine
    // selected: answer deterministically on this device.
    const localRes = runLocalCoach({
      prompt: trimmed,
      mode: 'general',
      state,
      selectedDate,
      localNotes: privacy.aiContextFlags.notes ? loadLocalCustomNotes() : [],
    });
    return {
      mode: 'chat',
      reply: localRes.reply,
      brief,
      rebalancePlan,
      actions: localRes.actions,
      engineLabel: 'Local Coach · On-device',
      usedCloud: false,
    };
  }

  // 6. Smart deterministic fallback (always useful — never a dead end!)
  const fallbackActions: AiProposedAction[] = [];
  if (brief.rebalancePlan.moves.length > 0) {
    fallbackActions.push(makeRebalanceAction(brief.rebalancePlan));
  }
  if (brief.nextMoves[0]?.action) fallbackActions.push(brief.nextMoves[0].action);

  return {
    mode: 'autopilot',
    reply: [
      `I checked your workspace summary to help with **"${trimmed}"**:`,
      `- **Where you are:** ${brief.whereYouAre}`,
      `- **Pace:** **${brief.paceLabel}** (${brief.paceScore}/100) — ${brief.paceReason}`,
      `- **Next move:** ${brief.nextMoves[0]?.label || 'Pick your top priority'} (${brief.nextMoves[0]?.detail || 'ready'}).`,
      providerConfig.provider === 'gemini' && !networkBlocked && geminiStatus === 'needs-key'
        ? `_Tip: Add a free Gemini API key in **Assistant → Engines** to unlock open-ended Personal Assistant conversations on top of the built-in brain._`
        : '',
    ]
      .filter(Boolean)
      .join('\n'),
    brief,
    rebalancePlan: brief.rebalancePlan.missedTasks.length > 0 ? brief.rebalancePlan : undefined,
    actions: fallbackActions,
    engineLabel: 'Personal Assistant Built-in Brain',
    usedCloud: false,
  };
}

export const ALL_HELIUM_ACTION_NAMES: AiActionName[] = [
  'logStudySession',
  'addScheduledTask',
  'rescheduleTask',
  'rebalanceMissedTasks',
  'completeTask',
  'addChapterItem',
  'updateChapterStatus',
  'addGoalItem',
  'completeGoal',
  'addErrorLogEntry',
  'addGrillCard',
  'generateErrorFlashcards',
  'addScheduledTest',
  'addRechargeDate',
  'removeRechargeDate',
  'setMvdMode',
  'logTechMinutes',
  'startFocusTimer',
  'pauseFocusTimer',
  'navigateToTab',
  'setAppTheme',
  'setDepthMode',
];
