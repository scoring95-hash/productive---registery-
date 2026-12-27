import { CustomGrillCard, DailyLog, StudyOSState } from '../types/study';
import {
  compute24HourBudget,
  computeDayTotals,
  computeStreak,
  daysBetween,
  isSundayDate,
} from './storage';

export const OPENJARVIS_CONFIG_KEY = 'productive_registry_openjarvis_v1';

export interface OpenJarvisConfig {
  enabled: boolean;
  endpoint: string;
  model: string;
  apiKey: string;
}

export interface OpenJarvisChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export type GeneratedGrillCard = Omit<CustomGrillCard, 'id'>;

const DEFAULT_CONFIG: OpenJarvisConfig = {
  enabled: false,
  endpoint: 'http://localhost:8000',
  model: '',
  apiKey: '',
};

export function loadOpenJarvisConfig(): OpenJarvisConfig {
  try {
    const raw = localStorage.getItem(OPENJARVIS_CONFIG_KEY);
    if (!raw) return { ...DEFAULT_CONFIG };
    const parsed = JSON.parse(raw) as Partial<OpenJarvisConfig>;
    return {
      enabled: Boolean(parsed.enabled),
      endpoint:
        typeof parsed.endpoint === 'string' && parsed.endpoint.trim()
          ? parsed.endpoint.trim().replace(/\/+$/, '')
          : DEFAULT_CONFIG.endpoint,
      model: typeof parsed.model === 'string' ? parsed.model.trim() : '',
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
    };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export function saveOpenJarvisConfig(partial: Partial<OpenJarvisConfig>): OpenJarvisConfig {
  const merged = { ...loadOpenJarvisConfig(), ...partial };
  merged.endpoint = (merged.endpoint || DEFAULT_CONFIG.endpoint).trim().replace(/\/+$/, '');
  merged.model = (merged.model || '').trim();
  try {
    localStorage.setItem(OPENJARVIS_CONFIG_KEY, JSON.stringify(merged));
  } catch {
    // Keep runtime config non-fatal if storage quota is full
  }
  return merged;
}

function buildHeaders(cfg: OpenJarvisConfig): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (cfg.apiKey.trim()) {
    headers.Authorization = `Bearer ${cfg.apiKey.trim()}`;
  }
  return headers;
}

function explainConnectionError(endpoint: string): string {
  const isHttpsPage = typeof window !== 'undefined' && window.location.protocol === 'https:';
  const isPlainHttp = /^http:\/\//i.test(endpoint);
  const isLocal = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(endpoint);

  if (isHttpsPage && isPlainHttp && !isLocal) {
    return 'Blocked by mixed-content policy. When opening Productive Registry over HTTPS, point OpenJarvis to an HTTPS tunnel URL (e.g. Cloudflare Tunnel or Tailscale).';
  }
  return `Cannot reach ${endpoint}. Confirm OpenJarvis is running locally with CORS allowed for this origin, or use an HTTPS tunnel on mobile.`;
}

export async function testOpenJarvisConnection(
  override?: Partial<OpenJarvisConfig>
): Promise<{ ok: boolean; models: string[]; endpoint: string; error?: string }> {
  const cfg = override ? { ...loadOpenJarvisConfig(), ...override } : loadOpenJarvisConfig();
  const base = (cfg.endpoint || DEFAULT_CONFIG.endpoint).trim().replace(/\/+$/, '');

  try {
    const healthRes = await fetch(`${base}/health`, {
      method: 'GET',
      headers: buildHeaders(cfg),
    });
    if (!healthRes.ok) {
      return {
        ok: false,
        models: [],
        endpoint: base,
        error: `Health check returned HTTP ${healthRes.status}.`,
      };
    }

    let models: string[] = [];
    try {
      const modelsRes = await fetch(`${base}/v1/models`, {
        method: 'GET',
        headers: buildHeaders(cfg),
      });
      if (modelsRes.ok) {
        const payload = (await modelsRes.json()) as {
          data?: Array<{ id?: string; name?: string } | string>;
          models?: Array<{ id?: string; name?: string } | string>;
        };
        const rawList = Array.isArray(payload.data)
          ? payload.data
          : Array.isArray(payload.models)
            ? payload.models
            : [];
        models = rawList
          .map((item) => (typeof item === 'string' ? item : item.id || item.name || ''))
          .filter(Boolean);
      }
    } catch {
      // Model listing is optional if /health succeeded
    }

    return { ok: true, models, endpoint: base };
  } catch {
    return {
      ok: false,
      models: [],
      endpoint: base,
      error: explainConnectionError(base),
    };
  }
}

export function buildStudyContextSnapshot(
  state: StudyOSState,
  activeLog: DailyLog,
  selectedDate: string
): string {
  const ws = state.settings.workspace;
  const isSun = isSundayDate(selectedDate);
  const budget = compute24HourBudget(state.settings, isSun);
  const totals = computeDayTotals(activeLog, ws.blockTracks);
  const mvdIds = state.settings.mvdTasks.map((t) => t.id);
  const streak = computeStreak(
    state.dailyLogs,
    selectedDate,
    mvdIds,
    state.settings.streakMinStudyMin,
    ws.blockTracks
  );

  const blockSummary = (['block1', 'block2', 'gym', 'block3'] as const)
    .filter((slot) => slot !== 'gym' || ws.features.showRecoverySlot)
    .map((slot) => {
      const title = ws.blocks[slot]?.title || slot;
      const b = activeLog.blocks[slot];
      return `${b.completed ? '[x]' : '[ ]'} ${title} (${b.minutesLogged}m${b.subject ? `, ${b.subject}` : ''})`;
    })
    .join('; ');

  const uncheckedSessions = activeLog.pwLectures.filter((l) => !l.dppSolved || !l.notesRevised);
  const openErrors = state.errorLog.filter((e) => e.status === 'Revisit');
  const pendingItems = state.chapters.filter(
    (c) => c.status === 'Priority Pending' || c.status === 'Needs Practice'
  );
  const upcomingTests = state.tests
    .filter((t) => t.status === 'Upcoming')
    .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate))
    .slice(0, 3);
  const techCap = isSun ? state.settings.techSundayCapMin : state.settings.techWeekdayCapMin;

  const lines: string[] = [
    `Workspace: ${ws.appName}${ws.profileTag ? ` (${ws.profileTag})` : ''}`,
    `Date: ${selectedDate}${isSun ? ' (Sunday Reset)' : ''}`,
    `Streak: ${streak} day(s) | MVD active: ${activeLog.mvdActive ? 'yes' : 'no'} (floor: ${state.settings.mvdFloorHours}h)`,
    `Logged focus today: ${totals.totalStudyMin}m (${ws.primaryTrackLabel}: ${totals.main12Min}m, ${ws.secondaryTrackLabel}: ${totals.bridgeMin}m, ${ws.bonusTrackLabel}: ${totals.langPeMin}m)`,
    `24h budget: sleep ${budget.sleep}h, recovery ${budget.gym}h, planned blocks ${budget.plannedBlocksHrs}h, available ${budget.availableStudyHrs.toFixed(1)}h`,
    `Blocks: ${blockSummary}`,
  ];

  if (ws.features.showSessionDesk) {
    lines.push(
      `${ws.sessionPlural}: ${activeLog.pwLectures.length}/${state.settings.pwLectureCap} today; ${uncheckedSessions.length} missing ${ws.pairCheck1Label}/${ws.pairCheck2Label}`
    );
  }
  if (ws.features.showTechBudget) {
    lines.push(`${ws.techLabel}: ${activeLog.techMinutesUsed}m / ${techCap}m cap`);
  }
  if (upcomingTests.length) {
    lines.push(
      `Upcoming ${ws.milestoneLabel}: ${upcomingTests
        .map((t) => `${t.title} (${daysBetween(selectedDate, t.scheduledDate) ?? '?'}d)`)
        .join(', ')}`
    );
  }
  if (pendingItems.length) {
    lines.push(
      `Active ${ws.itemPlural} (${pendingItems.length}): ${pendingItems
        .slice(0, 8)
        .map((c) => `${c.subject}: ${c.title} [${ws.statusLabels[c.status] || c.status}]`)
        .join('; ')}`
    );
  }
  if (openErrors.length) {
    lines.push(
      `Open ${ws.errorLogTitle} (${openErrors.length}): ${openErrors
        .slice(0, 5)
        .map((e) => `${e.subject} - ${e.chapter}: ${e.summary} (${e.mistakeType})`)
        .join('; ')}`
    );
  }

  return lines.join('\n');
}

export async function askOpenJarvis(
  prompt: string,
  state: StudyOSState,
  activeLog: DailyLog,
  selectedDate: string,
  history: OpenJarvisChatMessage[] = [],
  override?: Partial<OpenJarvisConfig>
): Promise<{ ok: boolean; reply?: string; error?: string }> {
  const cfg = override ? { ...loadOpenJarvisConfig(), ...override } : loadOpenJarvisConfig();
  const base = (cfg.endpoint || DEFAULT_CONFIG.endpoint).trim().replace(/\/+$/, '');
  const ws = state.settings.workspace;
  const snapshot = buildStudyContextSnapshot(state, activeLog, selectedDate);

  const systemContent = [
    `You are OpenJarvis acting as a calm, practical personal coach inside "${ws.appName}".`,
    `Respect this workspace's vocabulary strictly (profile: ${ws.profileTag || 'custom'}). Never introduce unrelated exam, school, or study terms if they are not in the snapshot.`,
    'Keep replies focused, encouraging, and directly grounded in the snapshot below (3–6 concise lines or crisp bullets).',
    '',
    'LIVE SNAPSHOT:',
    snapshot,
  ].join('\n');

  const body: Record<string, unknown> = {
    messages: [
      { role: 'system', content: systemContent },
      ...history.slice(-6).map((m) => ({ role: m.role, content: m.content })),
      { role: 'user', content: prompt },
    ],
    temperature: 0.4,
  };
  if (cfg.model.trim()) {
    body.model = cfg.model.trim();
  }

  try {
    const res = await fetch(`${base}/v1/chat/completions`, {
      method: 'POST',
      headers: buildHeaders(cfg),
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      return {
        ok: false,
        error: `OpenJarvis returned HTTP ${res.status}. Verify model name, endpoint, or token.`,
      };
    }
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      message?: { content?: string };
    };
    const reply = data.choices?.[0]?.message?.content || data.message?.content || '';
    if (!reply.trim()) {
      return { ok: false, error: 'OpenJarvis returned an empty response.' };
    }
    return { ok: true, reply: reply.trim() };
  } catch {
    return { ok: false, error: explainConnectionError(base) };
  }
}

export async function generateGrillCardsWithJarvis(
  topic: string,
  count: number,
  state: StudyOSState,
  activeLog: DailyLog,
  selectedDate: string
): Promise<{ ok: boolean; cards: GeneratedGrillCard[]; error?: string }> {
  const ws = state.settings.workspace;
  const subjects = ws.subjects.length ? ws.subjects : ['General'];
  const levels = ws.grillLevels.length ? ws.grillLevels : ['Core'];
  const safeCount = Math.max(1, Math.min(8, Math.round(count)));

  const prompt = [
    `Generate exactly ${safeCount} active-recall flashcards for "${ws.grillTitle}".`,
    topic.trim()
      ? `Focus topic: ${topic.trim()}.`
      : `Prioritize pending items and open "${ws.errorLogTitle}" entries from the snapshot.`,
    `Choose subject from: ${subjects.join(', ')}.`,
    `Choose level from: ${levels.join(', ')}.`,
    'Respond with ONLY a valid JSON array (no markdown fences, no commentary) where each item has keys:',
    '"subject", "chapter", "level", "question", "answer", "formulaCue" (optional short cue string).',
  ].join('\n');

  const res = await askOpenJarvis(prompt, state, activeLog, selectedDate, []);
  if (!res.ok || !res.reply) {
    return { ok: false, cards: [], error: res.error || 'Could not generate cards.' };
  }

  try {
    const cleaned = res.reply
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
      .trim();
    const start = cleaned.indexOf('[');
    const end = cleaned.lastIndexOf(']');
    if (start === -1 || end === -1) {
      throw new Error('Response did not contain a JSON array.');
    }
    const parsed = JSON.parse(cleaned.slice(start, end + 1)) as Array<Record<string, unknown>>;
    if (!Array.isArray(parsed)) throw new Error('Expected a JSON array.');

    const cards: GeneratedGrillCard[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const q = String(item.question || '').trim();
      const a = String(item.answer || '').trim();
      if (!q || !a) continue;
      const rawSubj = String(item.subject || '').trim();
      const rawLvl = String(item.level || '').trim();
      const card: GeneratedGrillCard = {
        subject: subjects.includes(rawSubj) ? rawSubj : subjects[0],
        chapter: String(item.chapter || topic || 'General').trim().slice(0, 100),
        level: levels.includes(rawLvl) ? rawLvl : levels[0],
        question: q.slice(0, 600),
        answer: a.slice(0, 800),
      };
      const cue = item.formulaCue ? String(item.formulaCue).trim().slice(0, 200) : '';
      if (cue) card.formulaCue = cue;
      cards.push(card);
    }

    if (!cards.length) {
      return { ok: false, cards: [], error: 'OpenJarvis returned no usable flashcards.' };
    }
    return { ok: true, cards };
  } catch (err) {
    return {
      ok: false,
      cards: [],
      error: `Could not parse flashcard JSON from OpenJarvis (${err instanceof Error ? err.message : 'invalid JSON'}). Try asking in Coach Chat or picking a stronger local model.`,
    };
  }
}
