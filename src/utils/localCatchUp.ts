import {
  BudgetPlan,
  CatchUpMetrics,
  CatchUpSnapshot,
  ChapterPlanGroup,
  ChapterStatus,
  ClassLevel,
  GoalHorizon,
  PaceStatus,
  PlanMeta,
} from '../types/study';
import {
  AiProviderId,
  loadOpenJarvisConfig,
  sendOpenJarvisChat,
} from './openJarvis';
import { getWebEdgeSnapshot, streamWebEdgeChat } from './webEdgeAI';
import {
  GEMINI_HELIUM_LABEL,
  getGeminiHeliumStatus,
  getGeminiStatusMeta,
  sendGeminiHeliumCatchUp,
} from './geminiHelium';

export interface ActiveAiInfo {
  provider: AiProviderId;
  label: string;
  shortLabel: string;
  isLocal: boolean;
  ready: boolean;
  statusTone: 'ready' | 'warning' | 'offline' | 'local';
  statusHint?: string;
}

export interface CatchUpInput {
  metrics: CatchUpMetrics;
  todayDate: string;
  selectedDate: string;
  profile: string;
  recentConsistency: string;
  mvdActiveToday: boolean;
  roadmapBreakdown: {
    done: number;
    needsPractice: number;
    priorityPending: number;
    backlog: number;
  };
  topPriorityRemaining: Array<{
    title: string;
    subject: string;
    status: string;
    highRoi: boolean;
  }>;
  dailyBlocksToday: Array<{
    title: string;
    targetHours: number;
    loggedMin: number;
    completed: boolean;
  }>;
  pendingGoals: {
    daily: string[];
    weekly: string[];
    monthly: string[];
  };
  upcomingMilestones: Array<{
    title: string;
    date: string;
    daysAway: number | null;
    scope: string;
  }>;
  openErrorHighlights: Array<{
    subject: string;
    chapter: string;
    summary: string;
  }>;
  planMeta?: PlanMeta;
  budgetPlan?: BudgetPlan & {
    totalLoggedHours: number;
    totalAvailableHours: number;
  };
  isRechargeDayToday?: boolean;
  habitSummary?: {
    totalHabits: number;
    doneToday: number;
    totalDone: number;
    activeBoxes: number;
    scorePct: number;
    greenZoneMin: number;
  };
}

export function getActiveAiInfo(): ActiveAiInfo {
  const cfg = loadOpenJarvisConfig();
  const edge = getWebEdgeSnapshot();

  if (cfg.provider === 'browser-edge') {
    const ready = edge.status === 'ready';
    const modelName = edge.loadedLabel || 'WebGPU Gemma';
    return {
      provider: 'browser-edge',
      label: ready ? `${modelName} · On-device` : 'WebGPU AI (not loaded · using Local Coach)',
      shortLabel: ready ? modelName : 'Local Coach',
      isLocal: true,
      ready,
      statusTone: ready ? 'local' : 'warning',
      statusHint: ready ? 'Running privately in this browser.' : 'Load an on-device model in Assistant → Engines.',
    };
  }

  if (cfg.provider === 'openjarvis') {
    const modelName = cfg.model || 'Local Server';
    return {
      provider: 'openjarvis',
      label: `${modelName} · Local Server`,
      shortLabel: modelName,
      isLocal: true,
      ready: true,
      statusTone: 'local',
      statusHint: 'Connected to your local OpenJarvis, Ollama, or LiteRT-LM endpoint.',
    };
  }

  if (cfg.provider === 'gemini') {
    const status = getGeminiHeliumStatus();
    const meta = getGeminiStatusMeta(status);
    const ready = status === 'server-ready' || status === 'byok-ready';
    return {
      provider: 'gemini',
      label: meta.label,
      shortLabel: ready ? GEMINI_HELIUM_LABEL : `Personal Assistant (${meta.shortLabel})`,
      isLocal: false,
      ready,
      statusTone: meta.tone,
      statusHint: meta.detail,
    };
  }

  return {
    provider: 'local-coach',
    label: 'Local Coach · On-device',
    shortLabel: 'Local Coach',
    isLocal: true,
    ready: true,
    statusTone: 'local',
    statusHint: 'Instant, private, zero setup.',
  };
}

function clampScore(n: number): number {
  return Math.max(0, Math.min(100, Math.round(n)));
}

/**
 * Computes a calm, accurate Catch-Up & Pace snapshot 100% locally in the browser
 * with zero network calls or API keys.
 */
export function buildLocalCatchUp(input: CatchUpInput): CatchUpSnapshot {
  const m = input.metrics;
  const todayPct =
    m.todayHoursTarget > 0
      ? Math.min(100, Math.round((m.todayHoursDone / m.todayHoursTarget) * 100))
      : m.todayHoursDone > 0
        ? 100
        : 0;
  const weekPct =
    m.weekHoursTarget > 0
      ? Math.min(100, Math.round((m.weekHoursDone / m.weekHoursTarget) * 100))
      : m.weekHoursDone > 0
        ? 100
        : 0;
  const dailyGoalPct =
    m.dailyGoalsTotal > 0 ? Math.round((m.dailyGoalsDone / m.dailyGoalsTotal) * 100) : null;
  const habitPct =
    input.habitSummary && input.habitSummary.activeBoxes > 0
      ? input.habitSummary.scorePct
      : null;

  const isBrandNew =
    m.roadmapTotal === 0 &&
    m.todayHoursDone === 0 &&
    m.weekHoursDone === 0 &&
    m.dailyGoalsTotal === 0 &&
    m.weeklyGoalsTotal === 0 &&
    m.monthlyGoalsTotal === 0 &&
    m.streak === 0;

  if (isBrandNew) {
    return {
      generatedAt: new Date().toISOString(),
      paceStatus: 'on_track',
      paceLabel: 'Ready to Start',
      paceScore: 100,
      headline: 'Your clean workspace is ready — add your first goal or block.',
      whereYouAreNow:
        'Nothing has been logged yet. Start by importing your roadmap, adding a couple of daily goals, or starting a focus block in Today.',
      paceReason:
        'Once you log your first session or add roadmap items, Local Coach calculates your real daily and weekly pace automatically.',
      nextMoves: [
        'Pick a starter track or import your syllabus/plan in one click.',
        'Add 1–3 realistic goals for today in the Goals panel.',
        'Start your first focus block and log your time to kick off your streak.',
      ],
      riskAlerts: [],
      metrics: m,
      engineLabel: 'Local Coach · On-device',
    };
  }

  // Weighted composite score across available signals
  const components: Array<{ val: number; weight: number }> = [];
  if (m.roadmapTotal > 0) components.push({ val: m.roadmapPct, weight: 0.3 });
  if (m.weekHoursTarget > 0) components.push({ val: weekPct, weight: 0.3 });
  if (m.todayHoursTarget > 0) {
    components.push({
      val: input.isRechargeDayToday ? Math.max(todayPct, 75) : todayPct,
      weight: 0.2,
    });
  }
  if (dailyGoalPct !== null) components.push({ val: dailyGoalPct, weight: 0.1 });
  if (habitPct !== null) components.push({ val: habitPct, weight: 0.1 });
  if (m.streak > 0) components.push({ val: Math.min(100, 50 + m.streak * 10), weight: 0.15 });

  const totalWeight = components.reduce((s, c) => s + c.weight, 0);
  const rawScore =
    totalWeight > 0
      ? components.reduce((s, c) => s + c.val * c.weight, 0) / totalWeight
      : 60;
  const paceScore = clampScore(rawScore);

  let paceStatus: PaceStatus = 'on_track';
  let paceLabel = 'On Track';
  if (paceScore >= 80) {
    paceStatus = 'ahead';
    paceLabel = 'Ahead of Pace';
  } else if (paceScore >= 58) {
    paceStatus = 'on_track';
    paceLabel = 'On Track';
  } else if (paceScore >= 38) {
    paceStatus = 'slightly_behind';
    paceLabel = 'Slightly Behind';
  } else {
    paceStatus = 'behind';
    paceLabel = 'Needs Catch-Up';
  }

  const parts: string[] = [];
  if (m.roadmapTotal > 0) {
    parts.push(`${m.roadmapDone}/${m.roadmapTotal} roadmap items done (${m.roadmapPct}%)`);
  }
  parts.push(`${m.todayHoursDone}h logged today (target ${m.todayHoursTarget}h)`);
  parts.push(`${m.weekHoursDone}h this week (target ${m.weekHoursTarget}h)`);
  if (m.dailyGoalsTotal > 0) {
    parts.push(`${m.dailyGoalsDone}/${m.dailyGoalsTotal} daily goals complete`);
  }
  if (m.streak > 0) {
    parts.push(`${m.streak}-day streak`);
  }

  const nextMoves: string[] = [];
  const nextBlock = input.dailyBlocksToday.find((b) => !b.completed);
  if (nextBlock && !input.isRechargeDayToday) {
    const remMin = Math.max(0, Math.round(nextBlock.targetHours * 60 - nextBlock.loggedMin));
    nextMoves.push(
      `Finish "${nextBlock.title}" (${remMin > 0 ? `${remMin}m left` : 'ready to wrap up'}).`
    );
  }
  if (input.topPriorityRemaining.length > 0) {
    const top = input.topPriorityRemaining[0];
    nextMoves.push(`Focus on "${top.title}" (${top.subject}) to move the roadmap forward.`);
  }
  if (input.pendingGoals.daily.length > 0) {
    nextMoves.push(`Close out daily goal: "${input.pendingGoals.daily[0]}".`);
  } else if (input.pendingGoals.weekly.length > 0) {
    nextMoves.push(`Push forward weekly goal: "${input.pendingGoals.weekly[0]}".`);
  }
  if (m.openErrors > 0) {
    nextMoves.push(`Revisit ${m.openErrors} open review ${m.openErrors === 1 ? 'item' : 'items'} so mistakes don't repeat.`);
  }
  if (nextMoves.length === 0) {
    nextMoves.push('Maintain your rhythm and plan tomorrow’s top priority before wrapping up.');
  }

  const riskAlerts: string[] = [];
  if (m.openErrors >= 5) {
    riskAlerts.push(`${m.openErrors} open review items waiting for a quick check.`);
  }
  const urgentMilestone = input.upcomingMilestones.find(
    (ms) => typeof ms.daysAway === 'number' && ms.daysAway >= 0 && ms.daysAway <= 7
  );
  if (urgentMilestone) {
    riskAlerts.push(
      `"${urgentMilestone.title}" is ${urgentMilestone.daysAway === 0 ? 'today' : `in ${urgentMilestone.daysAway}d`}.`
    );
  }
  if (input.roadmapBreakdown.backlog >= 4) {
    riskAlerts.push(`${input.roadmapBreakdown.backlog} items sitting in backlog — trim or prioritize 1 today.`);
  }

  const headline =
    paceStatus === 'ahead'
      ? 'Strong momentum — you’re staying comfortably ahead.'
      : paceStatus === 'on_track'
        ? 'Steady progress — keep locking in one block at a time.'
        : paceStatus === 'slightly_behind'
          ? 'Slightly behind today — one focused block pulls you right back.'
          : 'Time for a calm reset — pick one small win to restart momentum.';

  const paceReason = input.isRechargeDayToday
    ? `Today is marked as a recharge day, so protecting recovery counts as staying on track. Weekly logged: ${m.weekHoursDone}h of ${m.weekHoursTarget}h.`
    : input.mvdActiveToday
      ? `Light Day mode is active to protect your ${m.streak}-day streak without burnout. Focus on completing the short essential checklist.`
      : `Based on your weekly hours (${weekPct}% of target)${m.roadmapTotal > 0 ? `, roadmap progress (${m.roadmapPct}%)` : ''}${habitPct !== null ? `, and habit score (${habitPct}%)` : ''}.`;

  return {
    generatedAt: new Date().toISOString(),
    paceStatus,
    paceLabel,
    paceScore,
    headline,
    whereYouAreNow: `${parts.join(' · ')}.`,
    paceReason,
    nextMoves: nextMoves.slice(0, 4),
    riskAlerts: riskAlerts.slice(0, 3),
    metrics: m,
    engineLabel: 'Local Coach · On-device',
  };
}

function tryExtractJson(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced ? fenced[1] : trimmed).trim();
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace <= firstBrace) return null;
  try {
    const parsed = JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function mergeAiJson(
  base: CatchUpSnapshot,
  parsed: Record<string, unknown>,
  engineLabel: string
): CatchUpSnapshot {
  const validStatuses: PaceStatus[] = ['ahead', 'on_track', 'slightly_behind', 'behind'];
  const statusRaw = typeof parsed.paceStatus === 'string' ? parsed.paceStatus : '';
  const paceStatus: PaceStatus = validStatuses.includes(statusRaw as PaceStatus)
    ? (statusRaw as PaceStatus)
    : base.paceStatus;

  const strList = (v: unknown, fallback: string[]) =>
    Array.isArray(v)
      ? v
          .map((x) => String(x ?? '').trim())
          .filter(Boolean)
          .slice(0, 5)
      : fallback;

  return {
    generatedAt: new Date().toISOString(),
    paceStatus,
    paceLabel:
      typeof parsed.paceLabel === 'string' && parsed.paceLabel.trim()
        ? parsed.paceLabel.trim()
        : base.paceLabel,
    paceScore:
      typeof parsed.paceScore === 'number' && Number.isFinite(parsed.paceScore)
        ? clampScore(parsed.paceScore)
        : base.paceScore,
    headline:
      typeof parsed.headline === 'string' && parsed.headline.trim()
        ? parsed.headline.trim()
        : base.headline,
    whereYouAreNow:
      typeof parsed.whereYouAreNow === 'string' && parsed.whereYouAreNow.trim()
        ? parsed.whereYouAreNow.trim()
        : base.whereYouAreNow,
    paceReason:
      typeof parsed.paceReason === 'string' && parsed.paceReason.trim()
        ? parsed.paceReason.trim()
        : base.paceReason,
    nextMoves: strList(parsed.nextMoves, base.nextMoves),
    riskAlerts: strList(parsed.riskAlerts, base.riskAlerts),
    metrics: base.metrics,
    engineLabel,
  };
}

/**
 * Runs Catch-Up using the exact same local AI engine selected inside the AI section:
 * - browser-edge: on-device WebGPU Gemma via @litert-lm/core (falls back cleanly to Local Coach)
 * - openjarvis: local OpenJarvis / Ollama / LiteRT-LM server (falls back cleanly to Local Coach)
 * - local-coach: instant deterministic local computation (zero network)
 */
export async function runUnifiedCatchUp(input: CatchUpInput): Promise<CatchUpSnapshot> {
  const base = buildLocalCatchUp(input);
  const cfg = loadOpenJarvisConfig();

  const compactContext = JSON.stringify({
    today: input.todayDate,
    profile: input.profile,
    metrics: input.metrics,
    consistency: input.recentConsistency,
    topRemaining: input.topPriorityRemaining.slice(0, 5).map((t) => `${t.title} (${t.subject})`),
    nextBlocks: input.dailyBlocksToday
      .filter((b) => !b.completed)
      .slice(0, 3)
      .map((b) => `${b.title} (${b.loggedMin}/${Math.round(b.targetHours * 60)}m)`),
    pendingDailyGoals: input.pendingGoals.daily.slice(0, 4),
    upcomingMilestones: input.upcomingMilestones.slice(0, 3),
    habitScorePct: input.habitSummary?.scorePct,
    isRechargeDay: input.isRechargeDayToday,
  });

  const systemPrompt =
    'You are a concise, calm productivity coach. Respond ONLY with a valid JSON object matching: {"paceStatus":"ahead"|"on_track"|"slightly_behind"|"behind","paceLabel":"short label","paceScore":0-100,"headline":"1 short sentence","whereYouAreNow":"1-2 concise sentences","paceReason":"1-2 concise sentences","nextMoves":["up to 3 short action bullets"],"riskAlerts":["0 to 2 short alerts"]}. Be encouraging and specific to the numbers provided.';

  // 1. On-device WebGPU Gemma (same engine as AI tab → Tablet Browser AI)
  if (cfg.provider === 'browser-edge') {
    const edgeSnap = getWebEdgeSnapshot();
    if (edgeSnap.status === 'ready') {
      try {
        const res = await streamWebEdgeChat({
          systemPrompt,
          history: [],
          prompt: `Analyze this workspace snapshot and return ONLY JSON:\n${compactContext}`,
        });
        const parsed = tryExtractJson(res.reply);
        if (parsed) {
          return mergeAiJson(base, parsed, `${res.modelUsed} · On-device`);
        }
        return {
          ...base,
          whereYouAreNow: res.reply.slice(0, 320),
          engineLabel: `${res.modelUsed} · On-device`,
        };
      } catch {
        return {
          ...base,
          engineLabel: 'Local Coach · On-device (WebGPU fallback)',
        };
      }
    }
    return {
      ...base,
      engineLabel: 'Local Coach · On-device (load WebGPU model in AI tab for LLM)',
    };
  }

  // 2. Local OpenJarvis / Ollama / LiteRT-LM server (same engine as AI tab)
  if (cfg.provider === 'openjarvis') {
    try {
      const res = await sendOpenJarvisChat({
        baseUrl: cfg.baseUrl,
        model: cfg.model,
        systemPrompt,
        messages: [
          {
            role: 'user',
            content: `Analyze this workspace snapshot and return ONLY JSON:\n${compactContext}`,
          },
        ],
      });
      const parsed = tryExtractJson(res.reply);
      if (parsed) {
        return mergeAiJson(base, parsed, `${res.modelUsed} · Local Server`);
      }
      return {
        ...base,
        whereYouAreNow: res.reply.slice(0, 320),
        engineLabel: `${res.modelUsed} · Local Server`,
      };
    } catch {
      return {
        ...base,
        engineLabel: 'Local Coach · On-device (local server offline)',
      };
    }
  }

  // 2.5 System Personal Assistant (server-side /api/ai/catchup)
  if (cfg.provider === 'gemini') {
    try {
      // Cloud catch-up gets the same minimized summary as local engines,
      // not the full plan metadata, recharge dates, goals, or error text.
      const payload = await sendGeminiHeliumCatchUp(
        JSON.parse(compactContext) as Record<string, unknown>
      );
      return mergeAiJson(base, payload, `${GEMINI_HELIUM_LABEL} · System AI`);
    } catch {
      return {
        ...base,
        engineLabel: 'Local Coach · On-device (Personal Assistant unavailable)',
      };
    }
  }

  // 3. Default: instant deterministic Local Coach
  return base;
}

export interface LocalParsedPlan {
  summary: string;
  planMeta?: PlanMeta;
  budgetPlan?: BudgetPlan;
  rechargeDates: string[];
  habits: Array<{ label: string; detail?: string }>;
  chapters: Array<{
    title: string;
    subject: string;
    classLevel: ClassLevel;
    status: ChapterStatus;
    planGroup?: ChapterPlanGroup;
    totalUnits?: number;
    completedUnits?: number;
    plannedHours?: number;
    weekTag?: string;
    targetWindow?: string;
    isBridge: boolean;
    highRoi: boolean;
    notes?: string;
  }>;
  weeklyPlans: Array<{
    label: string;
    startDate?: string;
    endDate?: string;
    targetHours?: number;
    habitTarget?: number;
    summary: string;
    done: boolean;
  }>;
  scheduledTasks: Array<{
    date: string;
    slot: string;
    title: string;
    hours?: number;
    done: boolean;
    isRest?: boolean;
  }>;
  goals: Array<{
    horizon: GoalHorizon;
    title: string;
    subject?: string;
    dueDate?: string;
  }>;
  milestones: Array<{
    title: string;
    type: string;
    scope: string;
    scheduledDate: string;
  }>;
  engineLabel: string;
}

/**
 * Lightweight offline parser used when the user runs Local Coach (or when no server is reachable)
 * so Import Plan works 100% locally in the browser too.
 */
export function parsePlanLocally(
  rawText: string,
  defaultSubjects: string[],
  todayDate: string
): LocalParsedPlan {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const primarySubject = defaultSubjects[0] || 'General';
  const matchSubject = (line: string): string => {
    const lower = line.toLowerCase();
    for (const s of defaultSubjects) {
      if (lower.includes(s.toLowerCase())) return s;
    }
    return primarySubject;
  };

  const chapters: LocalParsedPlan['chapters'] = [];
  const goals: LocalParsedPlan['goals'] = [];
  const habits: LocalParsedPlan['habits'] = [];
  const weeklyPlans: LocalParsedPlan['weeklyPlans'] = [];
  const milestones: LocalParsedPlan['milestones'] = [];

  let section: 'none' | 'habits' | 'goals' | 'weekly' | 'milestones' | 'chapters' = 'none';
  let activeHorizon: GoalHorizon = 'daily';

  for (const line of lines) {
    const upper = line.toUpperCase();
    if (/^(?:\d+\s+)?DAILY\s+HABITS?\b|\bHABITS?\s*[:(]/.test(upper)) {
      section = 'habits';
      continue;
    }
    if (/WEEKLY\s+GOALS?\b/.test(upper)) {
      section = 'goals';
      activeHorizon = 'weekly';
      continue;
    }
    if (/MONTHLY\s+GOALS?\b/.test(upper)) {
      section = 'goals';
      activeHorizon = 'monthly';
      continue;
    }
    if (/DAILY\s+GOALS?\b/.test(upper)) {
      section = 'goals';
      activeHorizon = 'daily';
      continue;
    }
    if (/ROADMAP|WEEK\s+PLAN|SCHEDULE/.test(upper) && line.length < 40) {
      section = 'weekly';
      continue;
    }
    if (/TEST|EXAM|MILESTONE|CHECKPOINT|DEADLINE/.test(upper) && line.length < 40) {
      section = 'milestones';
      continue;
    }
    if (/SYLLABUS|TOPICS|CHAPTERS|CORE|MODULES|TASKS/.test(upper) && line.length < 48) {
      section = 'chapters';
      continue;
    }

    const cleaned = line.replace(/^[-*•\d.)]+\s*/, '').trim();
    if (!cleaned || cleaned.length < 3) continue;

    if (section === 'habits' && cleaned.length <= 70) {
      habits.push({ label: cleaned });
      continue;
    }

    if (section === 'goals') {
      goals.push({
        horizon: activeHorizon,
        title: cleaned.slice(0, 120),
        subject: matchSubject(cleaned),
      });
      continue;
    }

    if (section === 'weekly' || /^W\d+\b|^Week\s+\d+/i.test(cleaned)) {
      const hrMatch = cleaned.match(/(\d+(?:\.\d+)?)\s*h\b/i);
      weeklyPlans.push({
        label: cleaned.split(':')[0]?.slice(0, 32) || `Week ${weeklyPlans.length + 1}`,
        targetHours: hrMatch ? Number(hrMatch[1]) : undefined,
        summary: cleaned.slice(0, 180),
        done: /\bdone\b|✓/i.test(cleaned),
      });
      continue;
    }

    if (section === 'milestones') {
      const dateMatch = cleaned.match(/\b(\d{4}-\d{2}-\d{2})\b/);
      milestones.push({
        title: cleaned.slice(0, 90),
        type: 'Checkpoint',
        scope: matchSubject(cleaned),
        scheduledDate: dateMatch ? dateMatch[1] : todayDate,
      });
      continue;
    }

    // Default / chapters line
    if (cleaned.length <= 160 && !cleaned.endsWith(':')) {
      const hrMatch = cleaned.match(/\((\d+(?:\.\d+)?)\s*h\)/i) || cleaned.match(/(\d+(?:\.\d+)?)\s*h\b/i);
      const unitMatch = cleaned.match(/(\d+)\s*(?:lectures?|sessions?|lessons?|modules?|chapters?|units?)/i);
      chapters.push({
        title: cleaned.replace(/\s*\([^)]*\)\s*/g, ' ').trim().slice(0, 90),
        subject: matchSubject(cleaned),
        classLevel: 12,
        status: /\bdone\b|✓/i.test(cleaned) ? 'Done' : 'Priority Pending',
        plannedHours: hrMatch ? Number(hrMatch[1]) : undefined,
        totalUnits: unitMatch ? Number(unitMatch[1]) : undefined,
        isBridge: false,
        highRoi: /priority|important|core|high/i.test(cleaned),
      });
    }
  }

  const total = chapters.length + goals.length + habits.length + weeklyPlans.length + milestones.length;

  return {
    summary:
      total > 0
        ? `Parsed ${total} item${total === 1 ? '' : 's'} locally on your device.`
        : 'No structured bullets found — try one item per line or switch to WebGPU/Server AI for freeform notes.',
    rechargeDates: [],
    habits: habits.slice(0, 20),
    chapters: chapters.slice(0, 60),
    weeklyPlans: weeklyPlans.slice(0, 12),
    scheduledTasks: [],
    goals: goals.slice(0, 30),
    milestones: milestones.slice(0, 12),
    engineLabel: 'Local Coach · On-device',
  };
}
