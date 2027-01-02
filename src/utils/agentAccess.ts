/**
 * Linked AI (MCP) Phase 1 — local-first manual approval.
 *
 * The built-in Personal Assistant remains the in-app manager. Linked /
 * external AI is separate: it cannot read this browser, has no live write
 * access, and receives only a scoped summary the user explicitly copies or
 * downloads. It may answer with a structured action packet; the user pastes
 * that packet back here, where it is validated, previewed, queued, and only
 * applied after explicit approval. Nothing from a packet auto-applies.
 *
 * Settings/proposals/audit live in their own vault-backed local key, never
 * in StudyOSState, so workspace backups never contain them.
 */
import type { AiActionName, AiProposedAction, StudyOSState } from '../types/study';
import { guardAiAction, resolveExactTitleMatch } from './aiActionGuard';
import { isReviewDue } from './reviewSchedule';
import { getBlockLog, getExecutionBlocks, getWeekDateKeys, shiftDateKey } from './storage';
import { dayStudyMinutes } from './momentum';
import { vaultGetItem, vaultRemoveItem, vaultSetItem } from './privacyCrypto';
import {
  isSecretLikeKey,
  pruneByRetention,
  redactSensitiveText,
  type PrivacyMode,
} from './privacy';
import { secureRandomToken } from './secureRandom';

export const AGENT_ACCESS_STORAGE_KEY = 'pr_agent_access_v1';
export const AGENT_PACKET_FORMAT = 'productive-registry-action-packet';
export const AGENT_SUMMARY_FORMAT = 'productive-registry-agent-summary';
export const MAX_PACKET_ACTIONS = 10;
export const MAX_PACKET_BYTES = 20_000;
export const MAX_PENDING_PROPOSALS = 20;
export const PROPOSAL_EXPIRY_DAYS = 7;
const MAX_PROPOSALS = 50;
const MAX_AUDIT_ENTRIES = 100;
const AUDIT_RETENTION_DAYS = 90;

export type AgentAccessMode = 'private' | 'read-only' | 'ask';
export type AgentReadScope =
  | 'today' | 'week' | 'habits' | 'roadmap' | 'tests'
  | 'errors' | 'recall' | 'goals' | 'tasks';
export type AgentProposalScope =
  | 'log' | 'tasks' | 'plan' | 'roadmap' | 'goals'
  | 'errors' | 'recall' | 'tests' | 'habits';

export const AGENT_READ_SCOPES: Array<{ id: AgentReadScope; label: string; detail: string }> = [
  { id: 'today', label: 'Today', detail: 'Target, logged minutes, blocks, next block' },
  { id: 'week', label: 'This week', detail: 'Daily minutes, active days, weekly totals' },
  { id: 'habits', label: 'Habits', detail: 'Habit names, today’s marks, 7-day counts' },
  { id: 'roadmap', label: 'Roadmap', detail: 'Status counts and priority topics (no notes)' },
  { id: 'tests', label: 'Tests', detail: 'Upcoming tests and recent scores (no notes)' },
  { id: 'errors', label: 'Error log', detail: 'Open mistakes due for review' },
  { id: 'recall', label: 'Recall cards', detail: 'Due questions (answers stay hidden)' },
  { id: 'goals', label: 'Goals', detail: 'Open daily / weekly / monthly goals' },
  { id: 'tasks', label: 'Scheduled tasks', detail: 'Overdue and upcoming tasks' },
];

export const AGENT_PROPOSAL_SCOPES: Array<{ id: AgentProposalScope; label: string; detail: string }> = [
  { id: 'log', label: 'Log sessions', detail: 'Propose logging completed study/work' },
  { id: 'tasks', label: 'Tasks', detail: 'Add or complete scheduled tasks' },
  { id: 'plan', label: 'Planning', detail: 'Reschedule / rebalance missed work, off days, MVD' },
  { id: 'roadmap', label: 'Roadmap', detail: 'Add topics or change topic status' },
  { id: 'goals', label: 'Goals', detail: 'Add or complete goals' },
  { id: 'errors', label: 'Error log', detail: 'Add mistakes and make review cards' },
  { id: 'recall', label: 'Recall cards', detail: 'Add active-recall flashcards' },
  { id: 'tests', label: 'Tests', detail: 'Schedule upcoming tests/checkpoints' },
  { id: 'habits', label: 'Habits', detail: 'Mark an existing habit done' },
];

/** External packet actions and the proposal scope(s) each one requires. */
export const AGENT_ACTION_SCOPES: Partial<Record<AiActionName, AgentProposalScope[]>> = {
  logStudySession: ['log'],
  addScheduledTask: ['tasks'],
  completeTask: ['tasks'],
  rescheduleTask: ['plan'],
  rebalanceMissedTasks: ['plan'],
  addRechargeDate: ['plan'],
  removeRechargeDate: ['plan'],
  setMvdMode: ['plan'],
  addChapterItem: ['roadmap'],
  updateChapterStatus: ['roadmap'],
  addGoalItem: ['goals'],
  completeGoal: ['goals'],
  addErrorLogEntry: ['errors'],
  generateErrorFlashcards: ['errors', 'recall'],
  addGrillCard: ['recall'],
  addScheduledTest: ['tests'],
  markHabitDone: ['habits'],
};

const ACTION_ARG_KEYS: Partial<Record<AiActionName, string[]>> = {
  logStudySession: ['subject', 'chapter', 'topic', 'durationMin', 'track', 'notesRevised', 'dppSolved', 'date'],
  addScheduledTask: ['title', 'date', 'slot', 'hours', 'isRest'],
  completeTask: ['taskId', 'titleMatch'],
  rescheduleTask: ['taskId', 'titleMatch', 'toDate', 'toSlot'],
  rebalanceMissedTasks: ['moves'],
  addRechargeDate: ['date'],
  removeRechargeDate: ['date'],
  setMvdMode: ['enabled', 'date'],
  addChapterItem: ['title', 'subject', 'status', 'classLevel', 'isBridge', 'highRoi'],
  updateChapterStatus: ['chapterId', 'titleMatch', 'status'],
  addGoalItem: ['title', 'horizon', 'subject', 'dueDate', 'targetValue', 'unit'],
  completeGoal: ['goalId', 'titleMatch'],
  addErrorLogEntry: ['subject', 'chapter', 'summary', 'mistakeType', 'takeaway', 'date'],
  generateErrorFlashcards: ['limit'],
  addGrillCard: ['subject', 'chapter', 'level', 'question', 'answer', 'formulaCue', 'date'],
  addScheduledTest: ['title', 'type', 'scope', 'scheduledDate'],
  markHabitDone: ['habitId', 'titleMatch', 'date'],
};

export interface AgentAccessSettings {
  mode: AgentAccessMode;
  paused: boolean;
  readScopes: AgentReadScope[];
  proposalScopes: AgentProposalScope[];
  updatedAt: string;
}

export type AgentProposalStatus =
  | 'pending' | 'approved' | 'partially-applied' | 'rejected'
  | 'failed' | 'expired' | 'cancelled-private-mode';

export interface AgentProposal {
  id: string;
  createdAt: string;
  expiresAt: string;
  source: string;
  reason?: string;
  fingerprint: string;
  actions: AiProposedAction[];
  status: AgentProposalStatus;
  decidedAt?: string;
  resultSummary?: string;
  appliedIds?: string[];
  failedIds?: string[];
}

export interface AgentAuditEntry {
  id: string;
  at: string;
  kind:
    | 'mode' | 'pause' | 'summary-export' | 'packet-import'
    | 'proposal-approved' | 'proposal-partially-applied' | 'proposal-rejected'
    | 'proposal-failed' | 'proposal-expired' | 'proposal-cancelled'
    | 'disconnect-all' | 'reset';
  summary: string;
  ok: boolean;
}

export interface AgentAccessStore {
  version: 1;
  settings: AgentAccessSettings;
  proposals: AgentProposal[];
  audit: AgentAuditEntry[];
}

export interface GlobalPrivacyGate {
  privacyMode?: PrivacyMode;
  strictOffline?: boolean;
}

export function defaultAgentAccessSettings(nowIso = new Date().toISOString()): AgentAccessSettings {
  return {
    mode: 'private',
    paused: false,
    readScopes: ['today', 'week'],
    proposalScopes: ['log', 'tasks', 'errors', 'recall'],
    updatedAt: nowIso,
  };
}

export function defaultAgentAccessStore(): AgentAccessStore {
  return { version: 1, settings: defaultAgentAccessSettings(), proposals: [], audit: [] };
}

const READ_SCOPE_IDS = new Set<string>(AGENT_READ_SCOPES.map((s) => s.id));
const PROPOSAL_SCOPE_IDS = new Set<string>(AGENT_PROPOSAL_SCOPES.map((s) => s.id));
const PROPOSAL_STATUSES = new Set<string>([
  'pending', 'approved', 'partially-applied', 'rejected', 'failed', 'expired', 'cancelled-private-mode',
]);
const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function clip(value: unknown, max = 160): string {
  return redactSensitiveText(String(value ?? '').trim()).slice(0, max);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function isValidAgentDateKey(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function normalizeSettings(raw: unknown): AgentAccessSettings {
  const fallback = defaultAgentAccessSettings();
  if (!isRecord(raw)) return fallback;
  const readScopes = Array.isArray(raw.readScopes)
    ? raw.readScopes.filter((s): s is AgentReadScope => typeof s === 'string' && READ_SCOPE_IDS.has(s))
    : fallback.readScopes;
  const proposalScopes = Array.isArray(raw.proposalScopes)
    ? raw.proposalScopes.filter((s): s is AgentProposalScope => typeof s === 'string' && PROPOSAL_SCOPE_IDS.has(s))
    : fallback.proposalScopes;
  // Legacy 'trusted' deliberately downgrades to Ask: Phase 1 never auto-applies.
  const mode: AgentAccessMode =
    raw.mode === 'read-only' ? 'read-only' : raw.mode === 'ask' || raw.mode === 'trusted' ? 'ask' : 'private';
  return {
    mode,
    paused: raw.paused === true,
    readScopes: Array.from(new Set(readScopes)),
    proposalScopes: Array.from(new Set(proposalScopes)),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : fallback.updatedAt,
  };
}

function normalizeAction(raw: unknown, validateArgs = true): AiProposedAction | null {
  if (!isRecord(raw) || typeof raw.name !== 'string' || !isRecord(raw.args)) return null;
  const guarded = guardAiAction(raw.name, raw.args);
  if (!guarded.ok || !(raw.name in AGENT_ACTION_SCOPES)) return null;
  const action: AiProposedAction = {
    id: typeof raw.id === 'string' && raw.id ? raw.id.slice(0, 100) : makeAgentId('act'),
    name: raw.name as AiActionName,
    args: guarded.args,
    summary: clip(raw.summary || raw.name, 240),
    status: 'pending',
  };
  // Stored proposals are revalidated on load so a tampered/corrupt queue
  // entry with invalid fields never reaches the approval UI. Packet import
  // passes validateArgs=false to surface the specific validation error.
  if (validateArgs && validateActionArgs(action)) return null;
  return action;
}

function normalizeProposal(raw: unknown, nowMs: number): AgentProposal | null {
  if (!isRecord(raw) || typeof raw.id !== 'string' || !Array.isArray(raw.actions)) return null;
  const actions = raw.actions.map((a) => normalizeAction(a)).filter(Boolean) as AiProposedAction[];
  if (actions.length === 0 || actions.length > MAX_PACKET_ACTIONS) return null;
  // Action IDs key approval/edit decisions; never let duplicates through.
  const seenActionIds = new Set<string>();
  for (const action of actions) {
    if (seenActionIds.has(action.id)) action.id = makeAgentId('act');
    seenActionIds.add(action.id);
  }
  const createdAt = typeof raw.createdAt === 'string' && Number.isFinite(Date.parse(raw.createdAt))
    ? raw.createdAt : new Date(nowMs).toISOString();
  const expiresAt = typeof raw.expiresAt === 'string' && Number.isFinite(Date.parse(raw.expiresAt))
    ? raw.expiresAt
    : new Date(Date.parse(createdAt) + PROPOSAL_EXPIRY_DAYS * 86400000).toISOString();
  let status = typeof raw.status === 'string' && PROPOSAL_STATUSES.has(raw.status)
    ? (raw.status as AgentProposalStatus) : 'pending';
  if (status === 'pending' && Date.parse(expiresAt) <= nowMs) status = 'expired';
  return {
    id: raw.id.slice(0, 100),
    createdAt,
    expiresAt,
    source: clip(raw.source || 'Linked AI', 60),
    reason: raw.reason ? clip(raw.reason, 240) : undefined,
    fingerprint: typeof raw.fingerprint === 'string' ? raw.fingerprint.slice(0, 80) : fingerprintActions(actions),
    actions,
    status,
    decidedAt: typeof raw.decidedAt === 'string' ? raw.decidedAt : undefined,
    resultSummary: raw.resultSummary ? clip(raw.resultSummary, 240) : undefined,
    appliedIds: Array.isArray(raw.appliedIds) ? raw.appliedIds.filter((x) => typeof x === 'string').slice(0, 10) : undefined,
    failedIds: Array.isArray(raw.failedIds) ? raw.failedIds.filter((x) => typeof x === 'string').slice(0, 10) : undefined,
  };
}

function normalizeAudit(raw: unknown): AgentAuditEntry | null {
  if (!isRecord(raw) || typeof raw.id !== 'string' || typeof raw.at !== 'string') return null;
  return {
    id: raw.id.slice(0, 100),
    at: raw.at,
    kind: (typeof raw.kind === 'string' ? raw.kind : 'mode') as AgentAuditEntry['kind'],
    summary: clip(raw.summary, 240),
    ok: raw.ok !== false,
  };
}

export function normalizeAgentAccessStore(raw: unknown, nowMs = Date.now()): AgentAccessStore {
  if (!isRecord(raw) || raw.version !== 1) return defaultAgentAccessStore();
  const proposals = Array.isArray(raw.proposals)
    ? (raw.proposals.map((p) => normalizeProposal(p, nowMs)).filter(Boolean) as AgentProposal[]).slice(0, MAX_PROPOSALS)
    : [];
  const audit = pruneByRetention(
    Array.isArray(raw.audit)
      ? (raw.audit.map(normalizeAudit).filter(Boolean) as AgentAuditEntry[])
      : [],
    AUDIT_RETENTION_DAYS,
    nowMs
  ).slice(0, MAX_AUDIT_ENTRIES);
  return { version: 1, settings: normalizeSettings(raw.settings), proposals, audit };
}

export function loadAgentAccessStore(): AgentAccessStore {
  try {
    const raw = vaultGetItem(AGENT_ACCESS_STORAGE_KEY);
    if (!raw) return defaultAgentAccessStore();
    return normalizeAgentAccessStore(JSON.parse(raw));
  } catch {
    return defaultAgentAccessStore();
  }
}

export function saveAgentAccessStore(store: AgentAccessStore): AgentAccessStore {
  const bounded = normalizeAgentAccessStore(store);
  try {
    vaultSetItem(AGENT_ACCESS_STORAGE_KEY, JSON.stringify(bounded));
    window.dispatchEvent(new Event('pr-agent-access-updated'));
  } catch {
    // Best-effort local persistence.
  }
  return bounded;
}

export function clearAgentAccessStore(): void {
  try {
    vaultRemoveItem(AGENT_ACCESS_STORAGE_KEY);
    window.dispatchEvent(new Event('pr-agent-access-updated'));
  } catch {
    // Ignore.
  }
}

export function makeAgentId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${secureRandomToken(8)}`;
}

export function appendAgentAudit(
  store: AgentAccessStore,
  kind: AgentAuditEntry['kind'],
  summary: string,
  ok = true
): AgentAccessStore {
  const entry: AgentAuditEntry = {
    id: makeAgentId('audit'), at: new Date().toISOString(), kind, summary: clip(summary, 240), ok,
  };
  return { ...store, audit: [entry, ...store.audit].slice(0, MAX_AUDIT_ENTRIES) };
}

/** Global Private / Strict Offline overrides every linked-AI setting. */
export function isAgentAccessBlocked(settings: AgentAccessSettings, gate: GlobalPrivacyGate = {}): boolean {
  return gate.privacyMode === 'private' || gate.strictOffline === true || settings.mode === 'private' || settings.paused;
}

export function agentBlockReason(settings: AgentAccessSettings, gate: GlobalPrivacyGate = {}): string | null {
  if (gate.privacyMode === 'private' || gate.strictOffline) return 'Private — linked AI gets nothing.';
  if (settings.mode === 'private') return 'Private — linked AI gets nothing.';
  if (settings.paused) return 'Paused — linked AI gets nothing until you resume.';
  return null;
}

export function canShareAgentSummary(settings: AgentAccessSettings, gate: GlobalPrivacyGate = {}): boolean {
  return !isAgentAccessBlocked(settings, gate) && settings.readScopes.length > 0;
}

export function canImportAgentPacket(settings: AgentAccessSettings, gate: GlobalPrivacyGate = {}): boolean {
  return !isAgentAccessBlocked(settings, gate) && settings.mode === 'ask' && settings.proposalScopes.length > 0;
}

/** Phase 1 invariant, kept explicit for tests/UI copy. */
export function shouldAutoApplyPacket(): false {
  return false;
}

function cancelPending(store: AgentAccessStore, summary: string): AgentAccessStore {
  const now = new Date().toISOString();
  let cancelled = 0;
  const proposals = store.proposals.map((p) => {
    if (p.status !== 'pending') return p;
    cancelled += 1;
    return { ...p, status: 'cancelled-private-mode' as const, decidedAt: now, resultSummary: summary };
  });
  const next = { ...store, proposals };
  return cancelled > 0
    ? appendAgentAudit(next, 'proposal-cancelled', `${summary} ${cancelled} pending proposal(s) cancelled.`)
    : next;
}

/**
 * Cancel every pending proposal. Used when the workspace is replaced
 * (backup restore, reset, template load, erase): proposals were made
 * against the old workspace and must not apply to the new one.
 */
export function cancelPendingProposals(store: AgentAccessStore, summary: string): AgentAccessStore {
  return cancelPending(store, summary);
}

export function setAgentAccessMode(store: AgentAccessStore, mode: AgentAccessMode): AgentAccessStore {
  let next: AgentAccessStore = {
    ...store,
    settings: { ...store.settings, mode, paused: mode === 'private' ? store.settings.paused : false, updatedAt: new Date().toISOString() },
  };
  if (mode === 'private') next = cancelPending(next, 'Private Mode turned on.');
  return appendAgentAudit(next, 'mode', `Linked AI mode set to ${mode}.`);
}

export function setAgentAccessPaused(store: AgentAccessStore, paused: boolean): AgentAccessStore {
  const next = {
    ...store,
    settings: { ...store.settings, paused, updatedAt: new Date().toISOString() },
  };
  return appendAgentAudit(next, 'pause', paused ? 'Linked AI paused.' : 'Linked AI resumed.');
}

/** Apply the global gate: entering global Private cancels pending proposals. */
export function enforceGlobalPrivacyGate(store: AgentAccessStore, gate: GlobalPrivacyGate): AgentAccessStore {
  if (gate.privacyMode !== 'private' && !gate.strictOffline) return store;
  if (!store.proposals.some((p) => p.status === 'pending')) return store;
  return cancelPending(store, 'Global Private Mode / Strict Offline Shield is on.');
}

export function disconnectAllAgents(store: AgentAccessStore): AgentAccessStore {
  let next: AgentAccessStore = {
    ...store,
    settings: {
      ...store.settings, mode: 'private', paused: true,
      readScopes: [], proposalScopes: [], updatedAt: new Date().toISOString(),
    },
  };
  next = cancelPending(next, 'All linked AI disconnected.');
  return appendAgentAudit(next, 'disconnect-all', 'All linked AI disconnected; scopes cleared.');
}

export function resetAgentAccess(): AgentAccessStore {
  return appendAgentAudit(defaultAgentAccessStore(), 'reset', 'Linked AI settings, proposals, and audit reset.');
}

function roundMinutes(value: number): number {
  return Math.max(0, Math.round(Number.isFinite(value) ? value : 0));
}

/**
 * Scoped summary only. Notes, recall answers, secrets, and the full
 * workspace are never included. IDs are included only for actionable items
 * inside enabled scopes so packets can reference exact records.
 */
export function buildAgentSummary(
  state: StudyOSState,
  settings: AgentAccessSettings,
  todayKey: string,
  gate: GlobalPrivacyGate = {},
  generatedAt = new Date().toISOString()
): Record<string, unknown> | null {
  if (!canShareAgentSummary(settings, gate)) return null;
  const scopes = new Set(settings.readScopes);
  const categories: Record<string, unknown> = {};
  const blocks = getExecutionBlocks(state.settings).filter((b) => !b.isRecovery);
  const todayLog = state.dailyLogs[todayKey];

  if (scopes.has('today')) {
    const blockRows = blocks.map((block) => {
      const log = getBlockLog(todayLog, block.id);
      return {
        id: block.id,
        title: clip(block.title, 80),
        targetMinutes: roundMinutes(block.targetHours * 60),
        loggedMinutes: roundMinutes(log.minutesLogged),
        completed: Boolean(log.completed),
        subject: clip(log.subject, 60) || null,
      };
    });
    categories.today = {
      date: todayKey,
      targetMinutes: blockRows.reduce((sum, b) => sum + b.targetMinutes, 0),
      loggedMinutes: dayStudyMinutes(state, todayKey),
      blocks: blockRows,
      nextBlock: blockRows.find((b) => !b.completed)?.title ?? null,
      sessionsLogged: todayLog?.pwLectures?.length ?? 0,
    };
  }

  if (scopes.has('week')) {
    const days = getWeekDateKeys(todayKey).map((date) => ({ date, loggedMinutes: dayStudyMinutes(state, date) }));
    const dailyTargetMinutes = roundMinutes(blocks.reduce((sum, b) => sum + b.targetHours, 0) * 60);
    categories.week = {
      weekStart: days[0]?.date ?? todayKey,
      days,
      totalLoggedMinutes: days.reduce((sum, d) => sum + d.loggedMinutes, 0),
      activeDays: days.filter((d) => d.loggedMinutes > 0).length,
      dailyTargetMinutes,
      weeklyTargetMinutesAssumesSixActiveDays: dailyTargetMinutes * 6,
    };
  }

  if (scopes.has('habits')) {
    const habits = state.habits ?? [];
    categories.habits = {
      total: habits.length,
      doneToday: habits.filter((h) => state.habitLogs?.[todayKey]?.[h.id] === 'done').length,
      items: habits.slice(0, 12).map((habit) => {
        let doneLast7Days = 0;
        for (let i = 0; i < 7; i += 1) {
          if (state.habitLogs?.[shiftDateKey(todayKey, -i)]?.[habit.id] === 'done') doneLast7Days += 1;
        }
        return { id: habit.id, label: clip(habit.label, 80), today: state.habitLogs?.[todayKey]?.[habit.id] ?? null, doneLast7Days };
      }),
    };
  }

  if (scopes.has('roadmap')) {
    const byStatus: Record<string, number> = {};
    for (const chapter of state.chapters) byStatus[chapter.status] = (byStatus[chapter.status] ?? 0) + 1;
    const row = (c: StudyOSState['chapters'][number]) => ({ id: c.id, subject: clip(c.subject, 60), title: clip(c.title, 120), status: c.status });
    categories.roadmap = {
      total: state.chapters.length,
      byStatus,
      priorityPending: state.chapters.filter((c) => c.status === 'Priority Pending').slice(0, 10).map(row),
      needsPractice: state.chapters.filter((c) => c.status === 'Needs Practice').slice(0, 5).map(row),
    };
  }

  if (scopes.has('tests')) {
    categories.tests = {
      upcoming: state.tests.filter((t) => t.status === 'Upcoming').slice(0, 8).map((t) => ({
        id: t.id, title: clip(t.title, 120), type: clip(t.type, 60), scope: clip(t.scope, 160), scheduledDate: t.scheduledDate,
      })),
      recentCompleted: state.tests.filter((t) => t.status === 'Completed').slice(-5).map((t) => ({
        id: t.id, title: clip(t.title, 120), scheduledDate: t.scheduledDate,
        score: typeof t.score === 'number' ? t.score : null,
        maxScore: typeof t.maxScore === 'number' ? t.maxScore : null,
      })),
    };
  }

  if (scopes.has('errors')) {
    const open = state.errorLog.filter((e) => e.status === 'Revisit');
    categories.errors = {
      openCount: open.length,
      dueCount: open.filter((e) => isReviewDue(e, todayKey)).length,
      dueSample: open.filter((e) => isReviewDue(e, todayKey)).slice(0, 8).map((e) => ({
        id: e.id, subject: clip(e.subject, 60), chapter: clip(e.chapter, 80),
        summary: clip(e.summary, 200), mistakeType: clip(e.mistakeType, 60),
        reviewDueDate: e.reviewDueDate ?? null,
      })),
    };
  }

  if (scopes.has('recall')) {
    const due = state.customGrillCards.filter((c) => isReviewDue(c, todayKey));
    categories.recall = {
      totalCards: state.customGrillCards.length,
      dueCount: due.length,
      dueQuestions: due.slice(0, 8).map((c) => ({
        id: c.id, subject: clip(c.subject, 60), chapter: clip(c.chapter, 80),
        question: clip(c.question, 240), reviewDueDate: c.reviewDueDate ?? null,
      })),
    };
  }

  if (scopes.has('goals')) {
    const open = (state.goals ?? []).filter((g) => !g.done);
    categories.goals = {
      openCount: open.length,
      items: open.slice(0, 10).map((g) => ({
        id: g.id, horizon: g.horizon, title: clip(g.title, 140),
        subject: g.subject ? clip(g.subject, 60) : null, dueDate: g.dueDate ?? null,
      })),
    };
  }

  if (scopes.has('tasks')) {
    const tasks = state.scheduledTasks ?? [];
    const row = (t: NonNullable<StudyOSState['scheduledTasks']>[number]) => ({
      id: t.id, date: t.date, title: clip(t.title, 140), slot: clip(t.slot, 40),
      hours: typeof t.hours === 'number' ? t.hours : null, done: t.done,
    });
    categories.tasks = {
      overdue: tasks.filter((t) => !t.done && t.date < todayKey).slice(0, 10).map(row),
      overdueCount: tasks.filter((t) => !t.done && t.date < todayKey).length,
      today: tasks.filter((t) => t.date === todayKey).slice(0, 10).map(row),
      upcoming: tasks.filter((t) => !t.done && t.date > todayKey)
        .sort((a, b) => a.date.localeCompare(b.date)).slice(0, 10).map(row),
    };
  }

  let timezone = 'local';
  try { timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'local'; } catch { /* keep local */ }
  return {
    format: AGENT_SUMMARY_FORMAT,
    version: 1,
    generatedAt,
    timezone,
    date: todayKey,
    freshness: 'Snapshot at generatedAt; ask the user for a fresh summary before proposing time-sensitive changes.',
    mode: settings.mode,
    readScopes: settings.readScopes,
    proposalScopes: settings.mode === 'ask' ? settings.proposalScopes : [],
    note:
      'Scoped summary only — not a backup. Contains no API keys, passcodes, notes, or recall answers. ' +
      'To propose changes, return one productive-registry-action-packet JSON object for user approval in the app. Nothing applies automatically.',
    categories,
  };
}

export function buildAgentInstructionPrompt(settings: AgentAccessSettings, mcpUrl?: string): string {
  return [
    'You are a linked external AI for Productive Registry. The built-in Personal Assistant inside the app is separate and remains the manager.',
    mcpUrl ? `MCP endpoint (stateless Phase 1 tools only): ${mcpUrl}` : 'Use the Productive Registry MCP endpoint shown in Privacy & Security → Linked AI (MCP).',
    `Mode: ${settings.mode}. Read scopes: ${settings.readScopes.join(', ') || 'none'}. Proposal scopes: ${settings.mode === 'ask' ? settings.proposalScopes.join(', ') || 'none' : 'none (read-only)'}.`,
    'Use only the scoped summary the user pastes. Never ask for a full backup, API key, passcode, token, notes, or recall answers.',
    'Preserve productive pressure: keep targets/accountability visible; do not propose deleting work or making the plan empty.',
    settings.mode === 'ask'
      ? `If you propose changes, return ONLY one JSON object: {"format":"${AGENT_PACKET_FORMAT}","version":1,"source":"your name","reason":"short reason","actions":[{"name":"addScheduledTask","args":{"title":"...","date":"YYYY-MM-DD","slot":"Anytime","hours":1},"summary":"Add task ..."}]}. Max ${MAX_PACKET_ACTIONS} actions. Use exact IDs from the summary when referencing existing items. The user previews and approves in Productive Registry; nothing auto-applies.`
      : 'This is read-only: advise in chat, but do not return an action packet.',
  ].join('\n');
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (isRecord(value)) {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

export function fingerprintActions(actions: AiProposedAction[]): string {
  const text = canonical(actions.map((a) => ({ name: a.name, args: a.args })));
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i += 1) {
    h1 = Math.imul(h1 ^ text.charCodeAt(i), 0x01000193) >>> 0;
    h2 = Math.imul(h2 + text.charCodeAt(i), 0x85ebca6b) >>> 0;
  }
  return `fp-${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

function containsUnsafeField(value: unknown, depth = 0): string | null {
  if (depth > 8) return 'Packet is nested too deeply.';
  if (Array.isArray(value)) {
    for (const item of value) { const hit = containsUnsafeField(item, depth + 1); if (hit) return hit; }
    return null;
  }
  if (!isRecord(value)) return null;
  for (const [key, child] of Object.entries(value)) {
    if (DANGEROUS_KEYS.has(key)) return `Packet contains a dangerous field: ${key}.`;
    if (isSecretLikeKey(key) && typeof child === 'string' && child.trim()) {
      return 'Packet contains a credential-like field. Remove secrets and try again.';
    }
    const hit = containsUnsafeField(child, depth + 1);
    if (hit) return hit;
  }
  return null;
}

function validateReferences(action: AiProposedAction, state?: StudyOSState): string | null {
  if (!state) return null;
  const a = action.args;
  const check = (
    label: string,
    id: unknown,
    titleMatch: unknown,
    items: Array<{ id: string; title?: string; label?: string; done?: boolean }>,
    requireOpen: boolean
  ) => {
    const eligible = requireOpen ? items.filter((i) => !i.done) : items;
    if (typeof id === 'string' && id) {
      if (eligible.some((i) => i.id === id)) return null;
      return items.some((i) => i.id === id)
        ? `${label} is already done. Ask for a fresh scoped summary.`
        : `${label} ID was not found. Ask for a fresh scoped summary.`;
    }
    // Same exact resolver execution uses — no substring guessing.
    const { matchCount } = resolveExactTitleMatch(eligible, titleMatch);
    if (matchCount === 0) return `${label} was not found by exact title. Use an exact ID from the summary.`;
    if (matchCount > 1) return `${label} title is ambiguous (${matchCount} exact matches). Use the exact ID.`;
    return null;
  };
  switch (action.name) {
    case 'completeTask':
    case 'rescheduleTask':
      return check('Task', a.taskId, a.titleMatch, state.scheduledTasks ?? [], true);
    case 'updateChapterStatus':
      return check('Roadmap item', a.chapterId, a.titleMatch, state.chapters, false);
    case 'completeGoal':
      return check('Goal', a.goalId, a.titleMatch, state.goals ?? [], true);
    case 'markHabitDone':
      return check('Habit', a.habitId, a.titleMatch, state.habits ?? [], false);
    case 'rebalanceMissedTasks': {
      const moves = Array.isArray(a.moves) ? a.moves : [];
      for (const move of moves) {
        if (!isRecord(move)) return 'Each rebalance move must be an object.';
        const unknown = Object.keys(move).filter((k) => !['taskId', 'title', 'toDate', 'toSlot', 'hours', 'isSplitPart'].includes(k));
        if (unknown.length) return `Unknown rebalance field: ${unknown[0]}.`;
        if (!isValidAgentDateKey(move.toDate)) return 'Each rebalance move needs a valid toDate (YYYY-MM-DD).';
        if (typeof move.taskId !== 'string' || !(state.scheduledTasks ?? []).some((t) => t.id === move.taskId && !t.done)) {
          return 'A rebalance task ID was not found or is already done.';
        }
        if (move.hours !== undefined && (typeof move.hours !== 'number' || move.hours <= 0 || move.hours > 12)) {
          return 'Rebalance hours must be between 0 and 12.';
        }
      }
      return null;
    }
    default:
      return null;
  }
}

/**
 * Strict field validation for linked-AI actions. Types and enum values must
 * be exact: execution never silently coerces a linked packet (e.g. the
 * string "false" must not enable MVD, an unknown status must not become
 * "Done", a numeric title must not become a default). What the approval
 * queue shows is exactly what will apply.
 */
function validateActionArgs(action: AiProposedAction): string | null {
  const allowed = ACTION_ARG_KEYS[action.name];
  if (!allowed) return `Action ${action.name} is not allowed from linked AI.`;
  const unknown = Object.keys(action.args).filter((k) => !allowed.includes(k));
  if (unknown.length) return `Unknown field for ${action.name}: ${unknown[0]}.`;
  const a = action.args;

  const isText = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
  const badText = (fields: string[]): string | null => {
    for (const field of fields) {
      if (a[field] !== undefined && !isText(a[field])) {
        return `${action.name}.${field} must be a non-empty string.`;
      }
    }
    return null;
  };
  const badBool = (fields: string[]): string | null => {
    for (const field of fields) {
      if (a[field] !== undefined && typeof a[field] !== 'boolean') {
        return `${action.name}.${field} must be true or false.`;
      }
    }
    return null;
  };
  const badEnum = (field: string, values: string[]): string | null =>
    a[field] !== undefined && !(typeof a[field] === 'string' && values.includes(a[field]))
      ? `${action.name}.${field} must be one of: ${values.join(', ')}.`
      : null;

  for (const field of ['date', 'toDate', 'dueDate', 'scheduledDate']) {
    if (a[field] !== undefined && !isValidAgentDateKey(a[field])) {
      return `${field} must be a valid YYYY-MM-DD date.`;
    }
  }

  const required: Partial<Record<AiActionName, string[]>> = {
    logStudySession: ['subject', 'durationMin'],
    addScheduledTask: ['title', 'date'],
    rescheduleTask: ['toDate'],
    addChapterItem: ['title'],
    updateChapterStatus: ['status'],
    addGoalItem: ['title'],
    addErrorLogEntry: ['summary'],
    addGrillCard: ['question', 'answer'],
    addScheduledTest: ['title', 'scheduledDate'],
    addRechargeDate: ['date'],
    removeRechargeDate: ['date'],
    setMvdMode: ['enabled'],
  };
  for (const field of required[action.name] ?? []) {
    if (a[field] === undefined || a[field] === '') return `${action.name} requires ${field}.`;
  }

  const textFields: Partial<Record<AiActionName, string[]>> = {
    logStudySession: ['subject', 'chapter', 'topic'],
    addScheduledTask: ['title', 'slot'],
    completeTask: ['taskId', 'titleMatch'],
    rescheduleTask: ['taskId', 'titleMatch', 'toSlot'],
    addChapterItem: ['title', 'subject'],
    updateChapterStatus: ['chapterId', 'titleMatch'],
    addGoalItem: ['title', 'subject', 'unit'],
    completeGoal: ['goalId', 'titleMatch'],
    addErrorLogEntry: ['subject', 'chapter', 'summary', 'mistakeType', 'takeaway'],
    addGrillCard: ['subject', 'chapter', 'level', 'question', 'answer', 'formulaCue'],
    addScheduledTest: ['title', 'type', 'scope'],
    markHabitDone: ['habitId', 'titleMatch'],
  };
  const boolFields: Partial<Record<AiActionName, string[]>> = {
    logStudySession: ['notesRevised', 'dppSolved'],
    addScheduledTask: ['isRest'],
    addChapterItem: ['isBridge', 'highRoi'],
    setMvdMode: ['enabled'],
  };
  const typeError =
    badText(textFields[action.name] ?? []) || badBool(boolFields[action.name] ?? []);
  if (typeError) return typeError;

  const enumError =
    (action.name === 'logStudySession'
      ? badEnum('track', ['main12', 'bridgeOrBacklog', 'langPe'])
      : null) ||
    (action.name === 'addChapterItem' || action.name === 'updateChapterStatus'
      ? badEnum('status', ['Done', 'Needs Practice', 'Priority Pending', 'Backlog'])
      : null) ||
    (action.name === 'addGoalItem' ? badEnum('horizon', ['daily', 'weekly', 'monthly']) : null);
  if (enumError) return enumError;

  if (action.name === 'logStudySession') {
    if (typeof a.durationMin !== 'number' || !Number.isFinite(a.durationMin) || a.durationMin < 5 || a.durationMin > 600) {
      return 'durationMin must be a number between 5 and 600.';
    }
  }
  if (a.hours !== undefined && (typeof a.hours !== 'number' || !Number.isFinite(a.hours) || a.hours <= 0 || a.hours > 12)) {
    return 'hours must be a number between 0 and 12.';
  }
  if (action.name === 'addChapterItem' && a.classLevel !== undefined && a.classLevel !== 11 && a.classLevel !== 12) {
    return 'addChapterItem.classLevel must be 11 or 12.';
  }
  if (
    action.name === 'addGoalItem' &&
    a.targetValue !== undefined &&
    (typeof a.targetValue !== 'number' || !Number.isFinite(a.targetValue) || a.targetValue <= 0 || a.targetValue > 1_000_000)
  ) {
    return 'addGoalItem.targetValue must be a positive number.';
  }
  if (action.name === 'generateErrorFlashcards' && a.limit !== undefined) {
    if (typeof a.limit !== 'number' || !Number.isInteger(a.limit) || a.limit < 1 || a.limit > 10) {
      return 'limit must be a whole number between 1 and 10.';
    }
  }
  if (['completeTask', 'rescheduleTask'].includes(action.name) && !a.taskId && !a.titleMatch) return `${action.name} requires taskId or titleMatch.`;
  if (action.name === 'updateChapterStatus' && !a.chapterId && !a.titleMatch) return 'updateChapterStatus requires chapterId or titleMatch.';
  if (action.name === 'completeGoal' && !a.goalId && !a.titleMatch) return 'completeGoal requires goalId or titleMatch.';
  if (action.name === 'markHabitDone' && !a.habitId && !a.titleMatch) return 'markHabitDone requires habitId or titleMatch.';
  if (action.name === 'rebalanceMissedTasks') {
    if (!Array.isArray(a.moves) || a.moves.length === 0 || a.moves.length > 10) {
      return 'rebalanceMissedTasks requires 1–10 moves.';
    }
    for (const move of a.moves) {
      if (!isRecord(move)) return 'Each rebalance move must be an object.';
      const unknownMove = Object.keys(move).filter(
        (k) => !['taskId', 'title', 'toDate', 'toSlot', 'hours', 'isSplitPart'].includes(k)
      );
      if (unknownMove.length) return `Unknown rebalance field: ${unknownMove[0]}.`;
      if (!isText(move.taskId)) return 'Each rebalance move requires a taskId string.';
      if (!isValidAgentDateKey(move.toDate)) return 'Each rebalance move needs a valid toDate (YYYY-MM-DD).';
      if (move.title !== undefined && !isText(move.title)) return 'Rebalance title must be a non-empty string.';
      if (move.toSlot !== undefined && !isText(move.toSlot)) return 'Rebalance toSlot must be a non-empty string.';
      if (move.isSplitPart !== undefined && typeof move.isSplitPart !== 'boolean') {
        return 'Rebalance isSplitPart must be true or false.';
      }
      if (move.hours !== undefined && (typeof move.hours !== 'number' || !Number.isFinite(move.hours) || move.hours <= 0 || move.hours > 12)) {
        return 'Rebalance hours must be a number between 0 and 12.';
      }
    }
  }
  return null;
}

export interface ParsedAgentPacket {
  source: string;
  reason?: string;
  actions: AiProposedAction[];
  fingerprint: string;
}

export type PacketParseResult =
  | { ok: true; packet: ParsedAgentPacket }
  | { ok: false; error: string };

function stripPacketFence(input: string): string {
  let start = 0;
  let end = input.length;
  while (start < end && /\s/.test(input[start])) start += 1;
  while (end > start && /\s/.test(input[end - 1])) end -= 1;
  if (input.startsWith('```', start)) {
    start += 3;
    if (input.slice(start, start + 4).toLowerCase() === 'json') start += 4;
    while (start < end && /\s/.test(input[start])) start += 1;
  }
  if (end - start >= 3 && input.slice(end - 3, end) === '```') {
    end -= 3;
    while (end > start && /\s/.test(input[end - 1])) end -= 1;
  }
  return input.slice(start, end);
}

export function parseAgentPacket(
  input: string | unknown,
  settings: AgentAccessSettings,
  gate: GlobalPrivacyGate = {},
  state?: StudyOSState
): PacketParseResult {
  if (!canImportAgentPacket(settings, gate)) {
    return { ok: false, error: agentBlockReason(settings, gate) || 'Linked AI is read-only. Switch to Ask Before Writing to import proposals.' };
  }
  let raw: unknown = input;
  if (typeof input === 'string') {
    const bytes = new TextEncoder().encode(input).length;
    if (bytes > MAX_PACKET_BYTES) return { ok: false, error: `Packet is too large (max ${MAX_PACKET_BYTES / 1000} KB).` };
    const text = stripPacketFence(input);
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start < 0 || end <= start) return { ok: false, error: 'Paste one JSON action packet object.' };
    try { raw = JSON.parse(text.slice(start, end + 1)); } catch { return { ok: false, error: 'Packet JSON could not be parsed.' }; }
  } else if (JSON.stringify(input ?? null).length > MAX_PACKET_BYTES) {
    return { ok: false, error: `Packet is too large (max ${MAX_PACKET_BYTES / 1000} KB).` };
  }
  if (!isRecord(raw)) return { ok: false, error: 'Packet must be a JSON object.' };
  const unsafe = containsUnsafeField(raw);
  if (unsafe) return { ok: false, error: unsafe };
  const unknownTop = Object.keys(raw).filter((k) => !['format', 'version', 'source', 'reason', 'createdAt', 'actions'].includes(k));
  if (unknownTop.length) return { ok: false, error: `Unknown packet field: ${unknownTop[0]}.` };
  if (raw.format !== AGENT_PACKET_FORMAT || raw.version !== 1) {
    return { ok: false, error: `Packet format must be ${AGENT_PACKET_FORMAT} version 1.` };
  }
  if (!Array.isArray(raw.actions) || raw.actions.length === 0 || raw.actions.length > MAX_PACKET_ACTIONS) {
    return { ok: false, error: `Packet must contain 1–${MAX_PACKET_ACTIONS} actions.` };
  }
  const actions: AiProposedAction[] = [];
  for (const [index, item] of raw.actions.entries()) {
    if (!isRecord(item)) return { ok: false, error: `Action ${index + 1} must be an object.` };
    const unknown = Object.keys(item).filter((k) => !['name', 'args', 'summary'].includes(k));
    if (unknown.length) return { ok: false, error: `Unknown action field: ${unknown[0]}.` };
    const action = normalizeAction({ ...item, id: makeAgentId('act') }, false);
    if (!action) return { ok: false, error: `Action ${index + 1} is unknown or disallowed from linked AI.` };
    const scopes = AGENT_ACTION_SCOPES[action.name] ?? [];
    const missing = scopes.filter((s) => !settings.proposalScopes.includes(s));
    if (missing.length) return { ok: false, error: `${action.name} needs proposal scope: ${missing.join(', ')}.` };
    const argError = validateActionArgs(action) || validateReferences(action, state);
    if (argError) return { ok: false, error: argError };
    actions.push(action);
  }
  return {
    ok: true,
    packet: {
      source: clip(raw.source || 'Linked AI', 60),
      reason: raw.reason ? clip(raw.reason, 240) : undefined,
      actions,
      fingerprint: fingerprintActions(actions),
    },
  };
}

export function importAgentPacket(
  store: AgentAccessStore,
  input: string,
  gate: GlobalPrivacyGate,
  state?: StudyOSState
): { store: AgentAccessStore; proposal?: AgentProposal; error?: string } {
  const parsed = parseAgentPacket(input, store.settings, gate, state);
  if (!parsed.ok) {
    return { store: appendAgentAudit(store, 'packet-import', `Packet rejected: ${parsed.error}`, false), error: parsed.error };
  }
  const pending = store.proposals.filter((p) => p.status === 'pending');
  if (pending.length >= MAX_PENDING_PROPOSALS) {
    const error = `Approval queue is full (${MAX_PENDING_PROPOSALS} pending). Approve or reject some proposals first.`;
    return { store: appendAgentAudit(store, 'packet-import', error, false), error };
  }
  if (pending.some((p) => p.fingerprint === parsed.packet.fingerprint)) {
    const error = 'This exact packet is already waiting for approval.';
    return { store: appendAgentAudit(store, 'packet-import', error, false), error };
  }
  const now = new Date();
  const proposal: AgentProposal = {
    id: makeAgentId('proposal'),
    createdAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + PROPOSAL_EXPIRY_DAYS * 86400000).toISOString(),
    source: parsed.packet.source,
    reason: parsed.packet.reason,
    fingerprint: parsed.packet.fingerprint,
    actions: parsed.packet.actions,
    status: 'pending',
  };
  const next = appendAgentAudit(
    { ...store, proposals: [proposal, ...store.proposals].slice(0, MAX_PROPOSALS) },
    'packet-import',
    `Imported ${proposal.actions.length} proposed action(s) from ${proposal.source} for approval.`
  );
  return { store: next, proposal };
}

export function editPendingProposal(
  store: AgentAccessStore,
  proposalId: string,
  actions: AiProposedAction[],
  gate: GlobalPrivacyGate,
  state?: StudyOSState
): { store: AgentAccessStore; error?: string } {
  const proposal = store.proposals.find((p) => p.id === proposalId);
  if (!proposal || proposal.status !== 'pending') return { store, error: 'Only a pending proposal can be edited.' };
  if (Date.parse(proposal.expiresAt) <= Date.now()) {
    return {
      store: normalizeAgentAccessStore(store),
      error: 'This proposal has expired. Ask your linked AI for a fresh packet.',
    };
  }
  if (actions.length === 0) return { store, error: 'Keep at least one action, or reject the proposal.' };
  const packet = JSON.stringify({
    format: AGENT_PACKET_FORMAT, version: 1, source: proposal.source, reason: proposal.reason,
    actions: actions.map((a) => ({ name: a.name, args: a.args, summary: a.summary })),
  });
  const parsed = parseAgentPacket(packet, store.settings, gate, state);
  if (!parsed.ok) return { store, error: parsed.error };
  if (store.proposals.some((p) => p.id !== proposalId && p.status === 'pending' && p.fingerprint === parsed.packet.fingerprint)) {
    return { store, error: 'That edit duplicates another pending proposal.' };
  }
  return {
    store: {
      ...store,
      proposals: store.proposals.map((p) => p.id === proposalId
        ? { ...p, actions: parsed.packet.actions, fingerprint: parsed.packet.fingerprint }
        : p),
    },
  };
}

export function decideProposal(
  store: AgentAccessStore,
  proposalId: string,
  decision: 'rejected' | 'approved' | 'partially-applied' | 'failed',
  resultSummary: string,
  appliedIds: string[] = [],
  failedIds: string[] = []
): AgentAccessStore {
  const now = new Date().toISOString();
  const next = {
    ...store,
    proposals: store.proposals.map((p) => p.id === proposalId
      ? { ...p, status: decision, decidedAt: now, resultSummary: clip(resultSummary, 240), appliedIds, failedIds }
      : p),
  };
  const kind = decision === 'rejected' ? 'proposal-rejected'
    : decision === 'failed' ? 'proposal-failed'
    : decision === 'partially-applied' ? 'proposal-partially-applied' : 'proposal-approved';
  return appendAgentAudit(next, kind, resultSummary, decision !== 'failed');
}
