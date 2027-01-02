import { AiActionName, AiCitation, AiProposedAction } from '../types/study';
import {
  clearMemoryOnlyGeminiKey,
  hasMemoryOnlyGeminiKey,
  isStrictOfflineEnabled,
  isVaultEncryptionEnabled,
  savePersistentGeminiKeyToEncryptedVault,
  setMemoryOnlyGeminiKey,
  vaultGetItem,
  vaultRemoveItem,
} from './privacyCrypto';
import { redactSensitiveText, sanitizeForAi } from './privacy';

export const GEMINI_HELIUM_MODEL = 'gemini-helium';
export const GEMINI_HELIUM_LABEL = 'Personal Assistant';
export const GEMINI_KEY_STORAGE_KEY = 'productive_registry_gemini_key_v1';

export type GeminiKeyStorageMode = 'session' | 'persistent';

/** True when a persistent key would be encrypted by the workspace vault. */
export function isGeminiKeyStorageEncrypted(): boolean {
  return isVaultEncryptionEnabled();
}

export function getGeminiKeyStorageMode(): GeminiKeyStorageMode | null {
  if (isVaultEncryptionEnabled()) {
    const key = vaultGetItem(GEMINI_KEY_STORAGE_KEY);
    if (!key) return null;
    return hasMemoryOnlyGeminiKey() ? 'session' : 'persistent';
  }
  // Reading migrates any legacy web-storage key into page memory.
  return vaultGetItem(GEMINI_KEY_STORAGE_KEY) ? 'session' : null;
}
const GEMINI_INTERACTIONS_URL = 'https://generativelanguage.googleapis.com/v1/interactions';

export type GeminiHeliumStatus =
  | 'server-ready'
  | 'byok-ready'
  | 'needs-key'
  | 'offline-shield'
  | 'checking';

export interface GeminiHealthSnapshot {
  checkedAt: number;
  serverConfigured: boolean;
  serverReachable: boolean;
  model: string;
}

export interface GeminiChatResponse {
  reply: string;
  model: string;
  proposedActions: AiProposedAction[];
  sources: AiCitation[];
}

export interface GeminiCatchUpPayload {
  paceStatus?: string;
  paceLabel?: string;
  paceScore?: number;
  headline?: string;
  whereYouAreNow?: string;
  paceReason?: string;
  nextMoves?: string[];
  riskAlerts?: string[];
  [key: string]: unknown;
}

export interface GeminiYouTubeMeta {
  videoId: string;
  url: string;
  title: string;
  author: string;
  thumbnailUrl: string;
}

export interface GeminiYouTubeAnalysis {
  summary: string;
  keyConcepts: string[];
  actionPlan: string[];
  notebookNotes: string;
  flashcards: Array<{
    question: string;
    answer: string;
    formulaCue?: string;
    level?: string;
  }>;
  citations: AiCitation[];
  usedTranscript: boolean;
}

export interface GeminiNotebookParseResult {
  takeaways: string[];
  flashcards: Array<{
    subject?: string;
    chapter?: string;
    level?: string;
    question: string;
    answer: string;
    formulaCue?: string;
  }>;
  tasks: Array<{
    title: string;
    subject: string;
    status?: 'Needs Practice' | 'Priority Pending' | 'Backlog';
  }>;
}

const VALID_ACTIONS = new Set<AiActionName>([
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
  'markHabitDone',
  'addRechargeDate',
  'removeRechargeDate',
  'setMvdMode',
  'logTechMinutes',
  'startFocusTimer',
  'pauseFocusTimer',
  'navigateToTab',
  'setAppTheme',
  'setDepthMode',
]);

const WORKSPACE_TOOLS = [
  {
    type: 'function',
    name: 'logStudySession',
    description:
      'Propose logging a completed study session, lecture, or video lesson into the daily session desk.',
    parameters: {
      type: 'object',
      properties: {
        subject: { type: 'string' },
        chapter: { type: 'string' },
        topic: { type: 'string' },
        durationMin: { type: 'number' },
        track: { type: 'string', enum: ['main12', 'bridgeOrBacklog', 'langPe'] },
        notesRevised: { type: 'boolean' },
        dppSolved: { type: 'boolean' },
      },
      required: ['subject', 'chapter', 'topic', 'durationMin'],
    },
  },
  {
    type: 'function',
    name: 'addScheduledTask',
    description:
      'Propose adding a scheduled task to a specific date. Shown for confirmation before applying (auto-apply only if the user opted in).',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Task title.' },
        date: { type: 'string', description: 'Date in YYYY-MM-DD format.' },
        slot: { type: 'string', description: 'Time slot label such as Anytime, Morning, or a block name. Defaults to Anytime.' },
        hours: { type: 'number', description: 'Planned hours, greater than 0 and at most 12.' },
        isRest: { type: 'boolean', description: 'True if this is a rest/recovery task.' },
      },
      required: ['title', 'date'],
    },
  },
  {
    type: 'function',
    name: 'addChapterItem',
    description: 'Propose adding a new chapter, topic, or task to the Syllabus & Roadmap tracker.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        subject: { type: 'string' },
        classLevel: { type: 'number', enum: [11, 12] },
        status: { type: 'string', enum: ['Done', 'Needs Practice', 'Priority Pending', 'Backlog'] },
        isBridge: { type: 'boolean' },
        highRoi: { type: 'boolean' },
      },
      required: ['title', 'subject', 'status'],
    },
  },
  {
    type: 'function',
    name: 'addGoalItem',
    description: 'Propose adding a daily, weekly, or monthly goal.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        horizon: { type: 'string', enum: ['daily', 'weekly', 'monthly'] },
        subject: { type: 'string' },
        dueDate: { type: 'string' },
        targetValue: { type: 'number' },
        unit: { type: 'string' },
      },
      required: ['title', 'horizon'],
    },
  },
  {
    type: 'function',
    name: 'addErrorLogEntry',
    description: 'Propose logging a mistake or lesson learned into the Error Log.',
    parameters: {
      type: 'object',
      properties: {
        subject: { type: 'string' },
        chapter: { type: 'string' },
        summary: { type: 'string' },
        mistakeType: { type: 'string' },
        takeaway: { type: 'string' },
      },
      required: ['subject', 'chapter', 'summary', 'takeaway'],
    },
  },
  {
    type: 'function',
    name: 'addGrillCard',
    description: 'Propose creating an active-recall Grill Me flashcard.',
    parameters: {
      type: 'object',
      properties: {
        subject: { type: 'string' },
        chapter: { type: 'string' },
        level: { type: 'string' },
        question: { type: 'string' },
        answer: { type: 'string' },
        formulaCue: { type: 'string' },
      },
      required: ['subject', 'chapter', 'question', 'answer'],
    },
  },
  {
    type: 'function',
    name: 'addScheduledTest',
    description: 'Propose scheduling a new mock test, checkpoint, or milestone review.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        type: { type: 'string' },
        scope: { type: 'string' },
        scheduledDate: { type: 'string' },
      },
      required: ['title', 'type', 'scope', 'scheduledDate'],
    },
  },
  {
    type: 'function',
    name: 'setMvdMode',
    description: 'Propose turning Minimum Viable Day (low-energy essentials mode) on or off.',
    parameters: {
      type: 'object',
      properties: { enabled: { type: 'boolean' } },
      required: ['enabled'],
    },
  },
  {
    type: 'function',
    name: 'logTechMinutes',
    description: 'Propose updating daily Tech/AI leisure minutes.',
    parameters: {
      type: 'object',
      properties: {
        minutes: { type: 'number' },
        mode: { type: 'string', enum: ['add', 'set'] },
      },
      required: ['minutes', 'mode'],
    },
  },
  {
    type: 'function',
    name: 'rescheduleTask',
    description: 'Move an incomplete scheduled task to another date (such as an off/recharge day) and slot.',
    parameters: {
      type: 'object',
      properties: {
        taskId: { type: 'string' },
        titleMatch: { type: 'string' },
        toDate: { type: 'string', description: 'Target date in YYYY-MM-DD format.' },
        toSlot: { type: 'string' },
      },
      required: ['toDate'],
    },
  },
  {
    type: 'function',
    name: 'rebalanceMissedTasks',
    description:
      'Propose moving 1-10 incomplete scheduled tasks to other dates/slots, optionally splitting a task into a recovered part. Always shown for confirmation; never auto-applies. Use exact taskId values from the workspace context.',
    parameters: {
      type: 'object',
      properties: {
        moves: {
          type: 'array',
          description: '1-10 moves, one per task (or split part).',
          items: {
            type: 'object',
            properties: {
              taskId: { type: 'string', description: 'Exact ID of an incomplete scheduled task.' },
              title: { type: 'string', description: 'Title for a split part; ignored unless isSplitPart is true.' },
              toDate: { type: 'string', description: 'Target date in YYYY-MM-DD format.' },
              toSlot: { type: 'string', description: 'Target slot label. Defaults to Off-Day.' },
              hours: { type: 'number', description: 'Hours for a split part, greater than 0 and at most 12; ignored unless isSplitPart is true.' },
              isSplitPart: { type: 'boolean', description: 'True to replace the original task with this recovered part instead of moving it whole.' },
            },
            required: ['taskId', 'toDate'],
          },
        },
      },
      required: ['moves'],
    },
  },
  {
    type: 'function',
    name: 'completeTask',
    description: 'Mark a scheduled task as done.',
    parameters: {
      type: 'object',
      properties: { taskId: { type: 'string' }, titleMatch: { type: 'string' } },
    },
  },
  {
    type: 'function',
    name: 'completeGoal',
    description: 'Mark a daily, weekly, or monthly goal as completed.',
    parameters: {
      type: 'object',
      properties: { goalId: { type: 'string' }, titleMatch: { type: 'string' } },
    },
  },
  {
    type: 'function',
    name: 'updateChapterStatus',
    description: 'Update the status of a syllabus/roadmap chapter.',
    parameters: {
      type: 'object',
      properties: {
        chapterId: { type: 'string' },
        titleMatch: { type: 'string' },
        status: { type: 'string', enum: ['Done', 'Needs Practice', 'Priority Pending', 'Backlog'] },
      },
      required: ['status'],
    },
  },
  {
    type: 'function',
    name: 'markHabitDone',
    description:
      'Propose marking an existing habit done. Always shown for confirmation; never auto-applies. Provide habitId (preferred, exact ID from the workspace context) or titleMatch (exact habit label).',
    parameters: {
      type: 'object',
      properties: {
        habitId: { type: 'string', description: 'Exact habit ID from the workspace context.' },
        titleMatch: { type: 'string', description: 'Exact habit label, used only when habitId is absent.' },
        date: { type: 'string', description: 'Date in YYYY-MM-DD format. Defaults to the selected date.' },
      },
    },
  },
  {
    type: 'function',
    name: 'addRechargeDate',
    description: 'Mark a date as a protected off/recharge day.',
    parameters: {
      type: 'object',
      properties: { date: { type: 'string', description: 'YYYY-MM-DD' } },
      required: ['date'],
    },
  },
  {
    type: 'function',
    name: 'removeRechargeDate',
    description:
      'Propose removing a protected off/recharge date. Always shown for confirmation; never auto-applies.',
    parameters: {
      type: 'object',
      properties: {
        date: { type: 'string', description: 'Off/recharge date to remove, in YYYY-MM-DD format.' },
      },
      required: ['date'],
    },
  },
  {
    type: 'function',
    name: 'generateErrorFlashcards',
    description: 'Convert open Error Log mistakes into Grill Me active-recall flashcards.',
    parameters: {
      type: 'object',
      properties: { limit: { type: 'number' } },
    },
  },
  {
    type: 'function',
    name: 'startFocusTimer',
    description: 'Start the live focus session timer for a block.',
    parameters: {
      type: 'object',
      properties: { slot: { type: 'string' } },
    },
  },
  {
    type: 'function',
    name: 'pauseFocusTimer',
    description: 'Pause the active focus session timer.',
    parameters: { type: 'object', properties: {} },
  },
  {
    type: 'function',
    name: 'navigateToTab',
    description: 'Navigate the UI to a specific view.',
    parameters: {
      type: 'object',
      properties: {
        tab: { type: 'string', enum: ['overview', 'today', 'syllabus', 'tests', 'grill', 'ai', 'customize'] },
      },
      required: ['tab'],
    },
  },
  {
    type: 'function',
    name: 'setAppTheme',
    description: 'Switch the app color theme.',
    parameters: {
      type: 'object',
      properties: {
        theme: { type: 'string', enum: ['calm', 'paper', 'night', 'cyan', 'magenta', 'lime'] },
      },
      required: ['theme'],
    },
  },
  {
    type: 'function',
    name: 'setDepthMode',
    description: 'Switch the 3D depth intensity across the UI.',
    parameters: {
      type: 'object',
      properties: {
        depth: { type: 'string', enum: ['sculpted', 'immersive', 'flat'] },
      },
      required: ['depth'],
    },
  },
];

let cachedHealth: GeminiHealthSnapshot | null = null;
let inflightHealth: Promise<GeminiHealthSnapshot> | null = null;

function notifyGeminiStatus(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('pr-gemini-status-updated'));
  }
}

export function loadGeminiApiKey(): string {
  try {
    return (vaultGetItem(GEMINI_KEY_STORAGE_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function hasGeminiApiKey(): boolean {
  return loadGeminiApiKey().length >= 16;
}

export function saveGeminiApiKey(
  apiKey: string,
  mode: GeminiKeyStorageMode = 'session'
): GeminiKeyStorageMode | null {
  const clean = apiKey.trim();
  if (!clean) {
    clearGeminiApiKey();
    return null;
  }
  // Persistent storage is encrypted-vault-only. Session mode is current page
  // memory only (lost on reload); the key is never written to web storage.
  let actualMode: GeminiKeyStorageMode =
    mode === 'persistent' && isVaultEncryptionEnabled() ? 'persistent' : 'session';
  if (actualMode === 'session') {
    setMemoryOnlyGeminiKey(clean);
  } else {
    const saved = savePersistentGeminiKeyToEncryptedVault(clean);
    if (!saved.ok) {
      setMemoryOnlyGeminiKey(clean);
      actualMode = 'session';
    }
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('pr-gemini-config-updated'));
  }
  notifyGeminiStatus();
  return actualMode;
}

export function clearGeminiApiKey(): void {
  clearMemoryOnlyGeminiKey();
  vaultRemoveItem(GEMINI_KEY_STORAGE_KEY);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('pr-gemini-config-updated'));
  }
  notifyGeminiStatus();
}

export function getGeminiHealthSnapshot(): GeminiHealthSnapshot | null {
  return cachedHealth;
}

export function getGeminiHeliumStatus(): GeminiHeliumStatus {
  if (isStrictOfflineEnabled()) return 'offline-shield';
  if (hasGeminiApiKey()) return 'byok-ready';
  if (cachedHealth?.serverConfigured) return 'server-ready';
  if (cachedHealth === null && inflightHealth) return 'checking';
  return 'needs-key';
}

export function getGeminiStatusMeta(status = getGeminiHeliumStatus()): {
  label: string;
  shortLabel: string;
  tone: 'ready' | 'warning' | 'offline';
  detail: string;
} {
  switch (status) {
    case 'server-ready':
      return {
        label: 'Personal Assistant · Live',
        shortLabel: 'Live',
        tone: 'ready',
        detail: 'Connected through this site’s built-in Personal Assistant endpoint.',
      };
    case 'byok-ready':
      return {
        label: 'Personal Assistant · Personal Key',
        shortLabel: 'Personal Key',
        tone: 'ready',
        detail: 'Calling Personal Assistant directly with your vault-encrypted browser key.',
      };
    case 'offline-shield':
      return {
        label: 'Personal Assistant · Shielded',
        shortLabel: 'Offline',
        tone: 'offline',
        detail: 'Strict Offline Shield is ON — network AI calls are blocked.',
      };
    case 'checking':
      return {
        label: 'Personal Assistant · Checking…',
        shortLabel: 'Checking',
        tone: 'warning',
        detail: 'Checking whether Personal Assistant server access is enabled.',
      };
    case 'needs-key':
    default:
      // Server AI is the default when configured; a personal key is
      // optional, and the Assistant answers locally meanwhile. Copy
      // only — the status presentation itself is unchanged.
      return {
        label: 'Personal Assistant · Local fallback',
        shortLabel: 'Local fallback',
        tone: 'warning',
        detail:
          'Server AI is the default when configured; a personal key is optional in Assistant → Setup, and the Assistant answers locally meanwhile.',
      };
  }
}

export async function checkGeminiHeliumHealth(force = false): Promise<GeminiHealthSnapshot> {
  if (isStrictOfflineEnabled()) {
    const snap: GeminiHealthSnapshot = {
      checkedAt: Date.now(),
      serverConfigured: false,
      serverReachable: false,
      model: GEMINI_HELIUM_MODEL,
    };
    cachedHealth = snap;
    notifyGeminiStatus();
    return snap;
  }

  if (!force && cachedHealth && Date.now() - cachedHealth.checkedAt < 60_000) {
    return cachedHealth;
  }
  if (inflightHealth && !force) return inflightHealth;

  inflightHealth = (async () => {
    try {
      const resp = await fetch('/api/health', {
        method: 'GET',
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      });
      const ct = resp.headers.get('content-type') || '';
      if (!resp.ok || !ct.includes('application/json')) {
        const snap: GeminiHealthSnapshot = {
          checkedAt: Date.now(),
          serverConfigured: false,
          serverReachable: false,
          model: GEMINI_HELIUM_MODEL,
        };
        cachedHealth = snap;
        notifyGeminiStatus();
        return snap;
      }
      const data = (await resp.json()) as {
        geminiConfigured?: boolean;
        geminiModel?: string;
      };
      const snap: GeminiHealthSnapshot = {
        checkedAt: Date.now(),
        serverConfigured: Boolean(data.geminiConfigured),
        serverReachable: true,
        model: data.geminiModel || GEMINI_HELIUM_MODEL,
      };
      cachedHealth = snap;
      notifyGeminiStatus();
      return snap;
    } catch {
      const snap: GeminiHealthSnapshot = {
        checkedAt: Date.now(),
        serverConfigured: false,
        serverReachable: false,
        model: GEMINI_HELIUM_MODEL,
      };
      cachedHealth = snap;
      notifyGeminiStatus();
      return snap;
    } finally {
      inflightHealth = null;
    }
  })();

  return inflightHealth;
}

function assertNetworkAllowed(): void {
  if (isStrictOfflineEnabled()) {
    throw new Error(
      'Strict Offline Shield is enabled. Switch to Local Coach or turn off Strict Offline Shield in Privacy settings to use Personal Assistant.'
    );
  }
}

function summarizeAction(name: string, args: Record<string, unknown>): string {
  switch (name) {
    case 'logStudySession':
      return `Log ${args.durationMin ?? 60}m ${args.subject ?? ''} session: ${args.topic ?? args.chapter ?? 'Study session'}`;
    case 'addChapterItem':
      return `Add roadmap item "${args.title ?? 'Untitled'}" (${args.subject ?? 'General'} · ${args.status ?? 'Backlog'})`;
    case 'addGoalItem':
      return `Add ${args.horizon ?? 'daily'} goal "${args.title ?? 'Untitled'}"`;
    case 'addErrorLogEntry':
      return `Add Error Log entry (${args.subject ?? 'General'} · ${args.chapter ?? ''})`;
    case 'addGrillCard':
      return `Create Grill Me flashcard for ${args.subject ?? 'General'} · ${args.chapter ?? ''}`;
    case 'addScheduledTest':
      return `Schedule test "${args.title ?? 'Checkpoint'}" on ${args.scheduledDate ?? 'upcoming date'}`;
    case 'setMvdMode':
      return `${args.enabled ? 'Enable' : 'Disable'} Minimum Viable Day (MVD) mode`;
    case 'logTechMinutes':
      return `${args.mode === 'set' ? 'Set' : 'Add'} ${args.minutes ?? 0}m of Tech & AI time`;
    case 'rescheduleTask':
      return `Move "${args.titleMatch ?? 'task'}" → ${args.toDate ?? 'off day'}`;
    case 'completeTask':
      return `Complete task "${args.titleMatch ?? 'task'}"`;
    case 'completeGoal':
      return `Complete goal "${args.titleMatch ?? 'goal'}"`;
    case 'updateChapterStatus':
      return `Set "${args.titleMatch ?? 'chapter'}" to ${args.status ?? 'Done'}`;
    case 'addRechargeDate':
      return `Protect ${args.date ?? 'date'} as an off day`;
    case 'generateErrorFlashcards':
      return `Create flashcards from open mistakes`;
    case 'startFocusTimer':
      return `Start focus timer (${args.slot ?? 'Block 1'})`;
    case 'pauseFocusTimer':
      return `Pause active focus timer`;
    case 'navigateToTab':
      return `Open ${args.tab ?? 'overview'} view`;
    case 'setAppTheme':
      return `Switch theme to ${args.theme ?? 'calm'}`;
    case 'setDepthMode':
      return `Set 3D depth to ${args.depth ?? 'sculpted'}`;
    case 'addScheduledTask':
      return `Add task "${args.title ?? 'New Task'}" on ${args.date ?? 'selected date'}${args.slot ? ` (${args.slot})` : ''}`;
    case 'rebalanceMissedTasks': {
      const moves = Array.isArray(args.moves) ? args.moves : [];
      return `Rebalance ${moves.length} missed task${moves.length === 1 ? '' : 's'} to new dates`;
    }
    case 'markHabitDone':
      return `Mark habit "${args.titleMatch ?? args.habitId ?? 'habit'}" done`;
    case 'removeRechargeDate':
      return `Remove ${args.date ?? 'date'} from off days`;
    default:
      return `Run action: ${name}`;
  }
}

interface RawStep {
  type?: string;
  id?: string;
  name?: string;
  arguments?: Record<string, unknown>;
  content?: Array<{
    type?: string;
    text?: string;
    annotations?: Array<{ type?: string; url?: string; title?: string }>;
  }>;
}

interface RawInteractionResponse {
  output_text?: string;
  steps?: RawStep[];
  model?: string;
  error?: { message?: string };
  message?: string;
}

function extractOutputText(data: RawInteractionResponse): string {
  if (typeof data.output_text === 'string' && data.output_text.trim()) {
    return data.output_text.trim();
  }
  const chunks: string[] = [];
  for (const step of data.steps ?? []) {
    if (step?.type === 'model_output') {
      for (const block of step.content ?? []) {
        if (block?.type === 'text' && typeof block.text === 'string') {
          chunks.push(block.text);
        }
      }
    }
  }
  return chunks.join('\n').trim();
}

/**
 * Citations render as links, so only https URLs without embedded
 * credentials survive — never http/javascript/data. Returns the
 * normalized href, or null when the value is not a safe citation URL.
 * Mirrors the server-side extractCitations in server.ts; applied again
 * client-side because BYOK annotations and stored threads bypass it.
 */
export function safeHttpsCitationUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  let parsed: URL;
  try {
    parsed = new URL(value.trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return null;
  return parsed.href;
}

/** Drop unsafe/duplicate citations from any untrusted source list. */
export function sanitizeAiCitations(value: unknown): AiCitation[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: AiCitation[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const url = safeHttpsCitationUrl((item as { url?: unknown }).url);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    const title = (item as { title?: unknown }).title;
    out.push({
      url,
      title:
        typeof title === 'string' && title.trim()
          ? redactSensitiveText(title).slice(0, 200)
          : undefined,
    });
  }
  return out;
}

/**
 * Normalize YouTube analysis from either route before it can enter the
 * memory-only draft, saved library, Notebook, or Recall. The server caps
 * its response, but BYOK calls bypass the server, so mirror those bounds
 * here and drop non-string/malformed provider fields instead of trusting
 * the declared TypeScript shape at runtime.
 */
export function sanitizeYouTubeAnalysis(
  value: unknown,
  citations: unknown = [],
  usedTranscript = false
): GeminiYouTubeAnalysis {
  const raw =
    value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const text = (input: unknown, max: number) =>
    typeof input === 'string' && input.trim()
      ? redactSensitiveText(input.trim()).slice(0, max)
      : '';
  const strings = (input: unknown, maxItems: number, maxLength: number) =>
    Array.isArray(input)
      ? input
          .map((item) => text(item, maxLength))
          .filter(Boolean)
          .slice(0, maxItems)
      : [];
  const flashcards = Array.isArray(raw.flashcards)
    ? raw.flashcards
        .map((card) => {
          if (!card || typeof card !== 'object') return null;
          const item = card as Record<string, unknown>;
          const question = text(item.question, 600);
          const answer = text(item.answer, 1200);
          if (!question || !answer) return null;
          return {
            question,
            answer,
            formulaCue: text(item.formulaCue, 300) || undefined,
            level: text(item.level, 40) || undefined,
          };
        })
        .filter((card): card is NonNullable<typeof card> => card !== null)
        .slice(0, 6)
    : [];
  return {
    summary: text(raw.summary, 2000),
    keyConcepts: strings(raw.keyConcepts, 8, 300),
    actionPlan: strings(raw.actionPlan, 5, 300),
    notebookNotes: text(raw.notebookNotes, 24000),
    flashcards,
    citations: sanitizeAiCitations(citations),
    usedTranscript: Boolean(usedTranscript),
  };
}

function extractCitations(steps: RawStep[] | undefined): AiCitation[] {
  const raw: Array<{ url?: string; title?: string }> = [];
  for (const step of steps ?? []) {
    if (step?.type === 'model_output') {
      for (const block of step.content ?? []) {
        if (block?.type === 'text') {
          for (const ann of block.annotations ?? []) {
            if (ann?.type === 'url_citation') raw.push({ url: ann.url, title: ann.title });
          }
        }
      }
    }
  }
  return sanitizeAiCitations(raw);
}

function safeJsonParse<T>(text: string | undefined, fallback: T): T {
  if (!text) return fallback;
  const unfenced = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(unfenced) as T;
  } catch {
    const start = unfenced.indexOf('{');
    const end = unfenced.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(unfenced.slice(start, end + 1)) as T;
      } catch {
        return fallback;
      }
    }
    return fallback;
  }
}

async function callGeminiHeliumDirect(
  apiKey: string,
  body: Record<string, unknown>,
  signal?: AbortSignal
): Promise<RawInteractionResponse> {
  assertNetworkAllowed();
  const resp = await fetch(GEMINI_INTERACTIONS_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    signal,
    body: JSON.stringify({
      model: GEMINI_HELIUM_MODEL,
      store: false,
      ...body,
    }),
  });
  const data = (await resp.json().catch(() => ({}))) as RawInteractionResponse;
  if (!resp.ok) {
    const msg = data.error?.message || data.message || `Personal Assistant request failed (${resp.status}).`;
    if (resp.status === 401 || resp.status === 403 || msg.includes('API_KEY_INVALID')) {
      throw new Error('Your Gemini API key was rejected. Double-check it in Assistant → Engines.');
    }
    if (resp.status === 429 || msg.includes('RESOURCE_EXHAUSTED')) {
      throw new Error('Personal Assistant rate limit reached. Try again shortly or switch to Local Coach.');
    }
    throw new Error(msg);
  }
  return data;
}

async function postBackendJson<T>(
  path: string,
  payload: Record<string, unknown>,
  signal?: AbortSignal
): Promise<T> {
  const resp = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify(payload),
  });
  const ct = resp.headers.get('content-type') || '';
  if (!ct.includes('application/json')) {
    throw new Error(
      'Personal Assistant server endpoint is unavailable. Add your free personal API key in Assistant → Engines or switch to Local Coach.'
    );
  }
  const data = (await resp.json().catch(() => ({}))) as T & { error?: string; code?: string };
  if (!resp.ok) {
    if (data.code === 'MISSING_API_KEY') {
      cachedHealth = {
        checkedAt: Date.now(),
        serverConfigured: false,
        serverReachable: true,
        model: GEMINI_HELIUM_MODEL,
      };
      notifyGeminiStatus();
    }
    throw new Error(data.error || `Personal Assistant request failed (${resp.status}).`);
  }
  return data;
}

export async function testGeminiApiKey(candidateKey?: string): Promise<{
  ok: boolean;
  latencyMs: number;
  message: string;
}> {
  assertNetworkAllowed();
  const key = (candidateKey ?? loadGeminiApiKey()).trim();
  const started = performance.now();
  try {
    if (key) {
      const res = await callGeminiHeliumDirect(key, {
        input: 'Reply with the single word: Ready',
        generation_config: { thinking_level: 'low' },
      });
      const text = extractOutputText(res) || 'Ready';
      return {
        ok: true,
        latencyMs: Math.max(1, Math.round(performance.now() - started)),
        message: `Connected to Personal Assistant (${text.slice(0, 24)}).`,
      };
    }
    const health = await checkGeminiHeliumHealth(true);
    if (health.serverConfigured) {
      return {
        ok: true,
        latencyMs: Math.max(1, Math.round(performance.now() - started)),
        message: 'Server Personal Assistant endpoint is live and ready.',
      };
    }
    return {
      ok: false,
      latencyMs: Math.max(1, Math.round(performance.now() - started)),
      message: 'No API key configured yet. Paste a free Google AI Studio key above.',
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Math.max(1, Math.round(performance.now() - started)),
      message: err instanceof Error ? err.message : 'Could not verify Personal Assistant.',
    };
  }
}

export async function sendGeminiHeliumChat(params: {
  message: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  workspaceContext: Record<string, unknown>;
  assistantMode: 'general' | 'coach' | 'quiz' | 'simple';
  dryRun: boolean;
  signal?: AbortSignal;
}): Promise<GeminiChatResponse> {
  assertNetworkAllowed();
  const byok = loadGeminiApiKey();
  const safeMessage = redactSensitiveText(params.message.trim()).slice(0, 8000);
  const safeHistory = params.history.slice(-10).map((m) => ({
    role: m.role,
    content: redactSensitiveText(m.content).slice(0, 4000),
  }));
  const safeContext = sanitizeForAi(params.workspaceContext ?? {});

  if (byok) {
    const modeGuidance: Record<string, string> = {
      coach: 'Mode: Focus Coach. Prioritize the highest-impact 1–3 actions, protect energy/sleep, and give a crisp step-by-step plan.',
      quiz: 'Mode: Quiz Tutor. Test the user with sharp active-recall questions, give quick feedback, and offer to save strong flashcards.',
      simple: 'Mode: Explain Simple. Use plain everyday language, short sentences, and relatable analogies with zero unnecessary jargon.',
      general: 'Mode: General Assistant. Be calm, concise, well-structured, and practical for both students and non-tech users.',
    };
    const systemInstruction = [
      'You are Personal Assistant, the built-in AI assistant inside Productive Registry.',
      modeGuidance[params.assistantMode] || modeGuidance.general,
      'Format responses cleanly with short paragraphs, bold labels, or bullet points so they are effortless to scan.',
      'When the user asks to log a session, add a scheduled task, rebalance missed tasks, mark a habit done, add or remove an off/recharge day, add a roadmap chapter/task, add a daily/weekly/monthly goal, record an error/mistake, create a Grill Me flashcard, schedule a test, toggle MVD mode, or update Tech/AI minutes, call the matching tool function.',
      params.dryRun
        ? 'Dry-Run Mode is ON: clearly mention that proposed actions are previews.'
        : 'Confirm proposed actions clearly in plain English after calling tools.',
      `Current Workspace Context JSON: ${JSON.stringify(safeContext).slice(0, 12000)}`,
    ].join('\n\n');

    const historyText = safeHistory
      .slice(-10)
      .filter((m) => m.content.trim().length > 0)
      .map((m) => `${m.role === 'user' ? 'User' : 'AI'}: ${m.content.trim()}`)
      .join('\n');

    const interaction = await callGeminiHeliumDirect(
      byok,
      {
        input: historyText
          ? `Conversation so far:\n${historyText}\n\nLatest user message:\n${safeMessage}`
          : safeMessage,
        system_instruction: systemInstruction,
        tools: WORKSPACE_TOOLS,
        generation_config: { thinking_level: params.assistantMode === 'coach' ? 'medium' : 'low' },
      },
      params.signal
    );

    const steps = Array.isArray(interaction.steps) ? interaction.steps : [];
    const proposedActions: AiProposedAction[] = steps
      .filter((s) => s?.type === 'function_call' && s.name && VALID_ACTIONS.has(s.name as AiActionName))
      .map((a, idx) => {
        const args = a.arguments && typeof a.arguments === 'object' ? a.arguments : {};
        return {
          id: a.id || `gem-act-${Date.now()}-${idx}`,
          name: a.name as AiActionName,
          args,
          summary: summarizeAction(String(a.name), args),
          status: 'pending' as const,
        };
      });

    let reply = extractOutputText(interaction);
    if (!reply && proposedActions.length > 0) {
      reply = params.dryRun
        ? `Dry-run preview ready: I prepared ${proposedActions.length} action${proposedActions.length === 1 ? '' : 's'}. Review them below before applying.`
        : `I prepared ${proposedActions.length} action${proposedActions.length === 1 ? '' : 's'} for your approval. Confirm any item below to apply it.`;
    }
    return {
      reply: reply || 'Done.',
      model: interaction.model || GEMINI_HELIUM_MODEL,
      proposedActions,
      sources: extractCitations(steps),
    };
  }

  const data = await postBackendJson<{
    reply?: string;
    model?: string;
    proposedActions?: Array<{
      id?: string;
      name?: string;
      args?: Record<string, unknown>;
      summary?: string;
    }>;
    sources?: AiCitation[];
  }>(
    '/api/ai/chat',
    {
      message: safeMessage,
      history: safeHistory,
      workspaceContext: safeContext,
      assistantMode: params.assistantMode,
      dryRun: params.dryRun,
    },
    params.signal
  );

  const proposedActions: AiProposedAction[] = Array.isArray(data.proposedActions)
    ? data.proposedActions
        .filter((a) => a && typeof a.name === 'string' && VALID_ACTIONS.has(a.name as AiActionName))
        .map((a, idx) => ({
          id: a.id || `gem-act-${Date.now()}-${idx}`,
          name: a.name as AiActionName,
          args: a.args && typeof a.args === 'object' ? a.args : {},
          summary: typeof a.summary === 'string' ? a.summary : String(a.name),
          status: 'pending' as const,
        }))
    : [];

  return {
    reply: (data.reply || '').trim() || 'Done.',
    model: data.model || GEMINI_HELIUM_MODEL,
    proposedActions,
    sources: sanitizeAiCitations(data.sources),
  };
}

export async function sendGeminiHeliumCatchUp(
  snapshot: Record<string, unknown>,
  signal?: AbortSignal
): Promise<GeminiCatchUpPayload> {
  assertNetworkAllowed();
  const byok = loadGeminiApiKey();
  const safeSnapshot = sanitizeForAi(snapshot);

  if (byok) {
    const interaction = await callGeminiHeliumDirect(
      byok,
      {
        input: [
          'Analyze this minimized workspace summary and return an honest, calm catch-up briefing with paceStatus, paceLabel, paceScore (0-100), headline, whereYouAreNow, paceReason, nextMoves (up to 3), and riskAlerts (up to 2).',
          `Workspace Summary:\n${JSON.stringify(safeSnapshot).slice(0, 16000)}`,
        ].join('\n\n'),
        system_instruction:
          'You are an executive study & productivity pace coach inside Productive Registry. Base every number strictly on the provided JSON.',
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              paceStatus: { type: 'string', enum: ['ahead', 'on_track', 'slightly_behind', 'behind'] },
              paceLabel: { type: 'string' },
              paceScore: { type: 'integer' },
              headline: { type: 'string' },
              whereYouAreNow: { type: 'string' },
              paceReason: { type: 'string' },
              nextMoves: { type: 'array', items: { type: 'string' } },
              riskAlerts: { type: 'array', items: { type: 'string' } },
            },
            required: ['paceStatus', 'paceLabel', 'paceScore', 'headline', 'whereYouAreNow', 'paceReason', 'nextMoves', 'riskAlerts'],
          },
        },
      },
      signal
    );
    return safeJsonParse<GeminiCatchUpPayload>(extractOutputText(interaction), {});
  }

  return postBackendJson<GeminiCatchUpPayload>(
    '/api/ai/catchup',
    { snapshot: safeSnapshot },
    signal
  );
}

export async function importPlanWithGeminiHelium(params: {
  text: string;
  defaultSubjects: string[];
  todayDate: string;
  signal?: AbortSignal;
}): Promise<Record<string, unknown>> {
  assertNetworkAllowed();
  const byok = loadGeminiApiKey();

  if (byok) {
    const interaction = await callGeminiHeliumDirect(
      byok,
      {
        input: [
          `Today's date: ${params.todayDate}`,
          params.defaultSubjects.length > 0
            ? `Existing workspace subjects/categories: ${params.defaultSubjects.join(', ')}`
            : '',
          'Parse this execution plan into structured JSON with summary, rechargeDates, habits, chapters, goals, and milestones. Do not fabricate filler items.',
          `User Input:\n${params.text.trim().slice(0, 28000)}`,
        ]
          .filter(Boolean)
          .join('\n\n'),
        system_instruction:
          'Convert raw plans, syllabi, habit rules, and sprint schedules into clean structured JSON for Productive Registry.',
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              summary: { type: 'string' },
              rechargeDates: { type: 'array', items: { type: 'string' } },
              habits: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: { label: { type: 'string' }, detail: { type: 'string' } },
                  required: ['label'],
                },
              },
              chapters: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    title: { type: 'string' },
                    subject: { type: 'string' },
                    classLevel: { type: 'integer' },
                    status: { type: 'string', enum: ['Done', 'Needs Practice', 'Priority Pending', 'Backlog'] },
                    plannedHours: { type: 'number' },
                    totalUnits: { type: 'integer' },
                  },
                  required: ['title', 'subject', 'status'],
                },
              },
              goals: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    horizon: { type: 'string', enum: ['daily', 'weekly', 'monthly'] },
                    title: { type: 'string' },
                    subject: { type: 'string' },
                  },
                  required: ['horizon', 'title'],
                },
              },
              milestones: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    title: { type: 'string' },
                    type: { type: 'string' },
                    scope: { type: 'string' },
                    scheduledDate: { type: 'string' },
                  },
                  required: ['title', 'scheduledDate'],
                },
              },
            },
            required: ['summary', 'chapters', 'goals', 'milestones'],
          },
        },
      },
      params.signal
    );
    return safeJsonParse<Record<string, unknown>>(extractOutputText(interaction), {});
  }

  return postBackendJson<Record<string, unknown>>(
    '/api/ai/import-plan',
    {
      text: params.text,
      defaultSubjects: params.defaultSubjects,
      todayDate: params.todayDate,
    },
    params.signal
  );
}

export async function lookupYouTubeOembed(
  url: string,
  signal?: AbortSignal
): Promise<GeminiYouTubeMeta> {
  assertNetworkAllowed();

  const resp = await fetch('/api/youtube/oembed', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({ url }),
  });

  const data = (await resp.json().catch(() => ({}))) as Partial<GeminiYouTubeMeta> & {
    error?: string;
  };

  if (!resp.ok || !data.videoId || !data.title) {
    throw new Error(data.error || `Could not fetch video metadata (${resp.status}).`);
  }

  return {
    videoId: data.videoId,
    url: data.url || url,
    title: data.title,
    author: data.author || 'YouTube Creator',
    thumbnailUrl: data.thumbnailUrl || `https://i.ytimg.com/vi/${data.videoId}/hqdefault.jpg`,
  };
}

export async function analyzeYouTubeWithGeminiHelium(params: {
  url: string;
  title?: string;
  author?: string;
  subject?: string;
  chapter?: string;
  transcriptOrNotes?: string;
  signal?: AbortSignal;
}): Promise<GeminiYouTubeAnalysis> {
  assertNetworkAllowed();
  const byok = loadGeminiApiKey();

  if (byok) {
    const hasNotes =
      typeof params.transcriptOrNotes === 'string' && params.transcriptOrNotes.trim().length > 20;
    const interaction = await callGeminiHeliumDirect(
      byok,
      {
        input: [
          'Convert this YouTube video into a clean, accurate study pack with summary, keyConcepts (4-6), actionPlan (3), notebookNotes (Markdown), and flashcards (3). Never invent timestamps or quotes not present in the notes.',
          `URL: ${params.url}`,
          params.title ? `Title: ${params.title}` : '',
          params.author ? `Channel: ${params.author}` : '',
          params.subject ? `Subject: ${params.subject}` : '',
          params.chapter ? `Chapter: ${params.chapter}` : '',
          hasNotes ? `Transcript / Notes:\n${params.transcriptOrNotes!.trim().slice(0, 24000)}` : '',
        ]
          .filter(Boolean)
          .join('\n\n'),
        tools: hasNotes ? undefined : [{ type: 'url_context' }, { type: 'google_search' }],
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              summary: { type: 'string' },
              keyConcepts: { type: 'array', items: { type: 'string' } },
              actionPlan: { type: 'array', items: { type: 'string' } },
              notebookNotes: { type: 'string' },
              flashcards: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    question: { type: 'string' },
                    answer: { type: 'string' },
                    formulaCue: { type: 'string' },
                    level: { type: 'string' },
                  },
                  required: ['question', 'answer'],
                },
              },
            },
            required: ['summary', 'keyConcepts', 'actionPlan', 'notebookNotes', 'flashcards'],
          },
        },
      },
      params.signal
    );
    const parsed = safeJsonParse<Partial<GeminiYouTubeAnalysis>>(extractOutputText(interaction), {});
    return sanitizeYouTubeAnalysis(parsed, extractCitations(interaction.steps), hasNotes);
  }

  const data = await postBackendJson<Partial<GeminiYouTubeAnalysis>>(
    '/api/youtube/analyze',
    {
      url: params.url,
      title: params.title,
      author: params.author,
      subject: params.subject,
      chapter: params.chapter,
      transcriptOrNotes: params.transcriptOrNotes,
    },
    params.signal
  );

  return sanitizeYouTubeAnalysis(data, data.citations, Boolean(data.usedTranscript));
}

export async function parseNotebookWithGeminiHelium(params: {
  text: string;
  defaultSubject?: string;
  defaultChapter?: string;
  signal?: AbortSignal;
}): Promise<GeminiNotebookParseResult> {
  assertNetworkAllowed();
  const byok = loadGeminiApiKey();

  if (byok) {
    const interaction = await callGeminiHeliumDirect(
      byok,
      {
        input: [
          'Extract takeaways (3-5), flashcards (up to 6), and tasks (up to 4) from this notes text.',
          `Default subject: ${params.defaultSubject || 'General'}`,
          `Default chapter: ${params.defaultChapter || 'Notes Import'}`,
          `Content:\n${params.text.trim().slice(0, 24000)}`,
        ].join('\n\n'),
        generation_config: { thinking_level: 'low' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              takeaways: { type: 'array', items: { type: 'string' } },
              flashcards: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    subject: { type: 'string' },
                    chapter: { type: 'string' },
                    level: { type: 'string' },
                    question: { type: 'string' },
                    answer: { type: 'string' },
                    formulaCue: { type: 'string' },
                  },
                  required: ['question', 'answer'],
                },
              },
              tasks: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    title: { type: 'string' },
                    subject: { type: 'string' },
                    status: { type: 'string', enum: ['Needs Practice', 'Priority Pending', 'Backlog'] },
                  },
                  required: ['title', 'subject'],
                },
              },
            },
            required: ['takeaways', 'flashcards', 'tasks'],
          },
        },
      },
      params.signal
    );
    const parsed = safeJsonParse<Partial<GeminiNotebookParseResult>>(extractOutputText(interaction), {});
    return {
      takeaways: Array.isArray(parsed.takeaways) ? parsed.takeaways : [],
      flashcards: Array.isArray(parsed.flashcards) ? parsed.flashcards : [],
      tasks: Array.isArray(parsed.tasks) ? parsed.tasks : [],
    };
  }

  const data = await postBackendJson<Partial<GeminiNotebookParseResult>>(
    '/api/notebooklm/parse',
    {
      text: params.text,
      defaultSubject: params.defaultSubject,
      defaultChapter: params.defaultChapter,
    },
    params.signal
  );

  return {
    takeaways: Array.isArray(data.takeaways) ? data.takeaways : [],
    flashcards: Array.isArray(data.flashcards) ? data.flashcards : [],
    tasks: Array.isArray(data.tasks) ? data.tasks : [],
  };
}
