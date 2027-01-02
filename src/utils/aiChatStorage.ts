import { AiCitation, AiProposedAction } from '../types/study';
import { LocalArtifact } from './localCoach';
import {
  getPrivacyPrefs,
  vaultGetItem,
  vaultRemoveItem,
  vaultSetItem,
} from './privacyCrypto';
import { pruneByRetention } from './privacy';
import { secureRandomToken } from './secureRandom';

export const AI_CHAT_STORAGE_KEY = 'productive_registry_ai_chat_v1';
export const AI_THREADS_STORAGE_KEY = 'productive_registry_ai_threads_v2';
export const NB_EXPORT_META_KEY = 'productive_registry_nb_export_v1';

export interface AiChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  provider?: 'gemini' | 'local-coach' | 'browser-edge' | 'openjarvis';
  model?: string;
  actions?: AiProposedAction[];
  sources?: AiCitation[];
  artifact?: LocalArtifact;
  error?: boolean;
  createdAt?: string;
}

export interface AiChatThread {
  id: string;
  title: string;
  updatedAt: string;
  messages: AiChatMessage[];
}

export type AssistantMode = 'general' | 'coach' | 'quiz' | 'simple';

export const WELCOME_MESSAGE: AiChatMessage = {
  id: 'welcome',
  role: 'assistant',
  provider: 'local-coach',
  content:
    'Ask a question, plan your day, quiz yourself, or log a session. Every change waits for your confirmation first.',
};

export function createNewThread(title = 'New conversation'): AiChatThread {
  return {
    id: `t-${Date.now().toString(36)}-${secureRandomToken(6)}`,
    title,
    updatedAt: new Date().toISOString(),
    messages: [WELCOME_MESSAGE],
  };
}

/** Apply the user's chat-retention choice; welcome-only threads are kept. */
export function pruneAiThreads(
  threads: AiChatThread[],
  retentionDays: number,
  now = Date.now()
): AiChatThread[] {
  const pruned = pruneByRetention(threads, retentionDays, now).map((thread) => ({
    ...thread,
    messages: pruneByRetention(thread.messages, retentionDays, now),
  }));
  const nonEmpty = pruned.filter((thread) => thread.messages.length > 0);
  return nonEmpty.length > 0 ? nonEmpty.slice(0, 20) : [createNewThread('Workspace Chat')];
}

export function loadAiThreads(): AiChatThread[] {
  try {
    const raw = vaultGetItem(AI_THREADS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const clean = parsed.filter(
          (t): t is AiChatThread =>
            Boolean(t) &&
            typeof t.id === 'string' &&
            typeof t.title === 'string' &&
            Array.isArray(t.messages) &&
            t.messages.length > 0
        );
        if (clean.length > 0) {
          return pruneAiThreads(clean, getPrivacyPrefs().chatRetentionDays);
        }
      }
    }
  } catch {
    // Fallback to v1 migration
  }

  // Migrate single-thread v1 storage cleanly
  const legacyMessages = loadAiChat();
  const migrated: AiChatThread = {
    id: 'default',
    title: deriveThreadTitle(legacyMessages),
    updatedAt: new Date().toISOString(),
    messages: legacyMessages,
  };
  saveAiThreads([migrated]);
  return [migrated];
}

export function deriveThreadTitle(messages: AiChatMessage[]): string {
  const firstUser = messages.find((m) => m.role === 'user');
  if (!firstUser) return 'Workspace Chat';
  const cleaned = firstUser.content.replace(/\s+/g, ' ').trim();
  return cleaned.length > 36 ? `${cleaned.slice(0, 36)}…` : cleaned || 'Workspace Chat';
}

export function saveAiThreads(threads: AiChatThread[]): void {
  try {
    const retained = pruneAiThreads(threads, getPrivacyPrefs().chatRetentionDays);
    const trimmed = retained.slice(0, 20).map((t) => ({
      ...t,
      messages: t.messages.slice(-40),
    }));
    vaultSetItem(AI_THREADS_STORAGE_KEY, JSON.stringify(trimmed));
    if (trimmed[0]) {
      vaultSetItem(AI_CHAT_STORAGE_KEY, JSON.stringify(trimmed[0].messages));
    }
  } catch {
    // Non-fatal quota error
  }
}

/**
 * Persist apply/dismiss decisions into saved threads. Quick Ask keeps its
 * own turn state, but the thread copy is what survives reload — without
 * this, an applied action reappears as pending and can be applied twice.
 */
export function updateAiThreadActionStatuses(
  updates: Record<string, 'applied' | 'dismissed'>
): boolean {
  const ids = Object.keys(updates);
  if (ids.length === 0) return false;
  try {
    const threads = loadAiThreads();
    let changed = false;
    const next = threads.map((thread) => ({
      ...thread,
      messages: thread.messages.map((message) => {
        if (!message.actions?.some((a) => updates[a.id])) return message;
        changed = true;
        return {
          ...message,
          actions: message.actions.map((a) =>
            updates[a.id] ? { ...a, status: updates[a.id] } : a
          ),
        };
      }),
    }));
    if (!changed) return false;
    saveAiThreads(next);
    window.dispatchEvent(new Event('pr-ai-chat-updated'));
    return true;
  } catch {
    return false;
  }
}

export function loadAiChat(): AiChatMessage[] {
  try {
    const raw = vaultGetItem(AI_CHAT_STORAGE_KEY);
    if (!raw) return [WELCOME_MESSAGE];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return [WELCOME_MESSAGE];
    return parsed
      .filter(
        (m): m is AiChatMessage =>
          Boolean(m) &&
          typeof m.id === 'string' &&
          (m.role === 'user' || m.role === 'assistant') &&
          typeof m.content === 'string'
      )
      .map((m) =>
        m.id === 'welcome' && m.content.includes('Freefall AI')
          ? WELCOME_MESSAGE
          : m
      )
      .slice(-40);
  } catch {
    return [WELCOME_MESSAGE];
  }
}

export function saveAiChat(messages: AiChatMessage[]): void {
  try {
    vaultSetItem(AI_CHAT_STORAGE_KEY, JSON.stringify(messages.slice(-40)));
  } catch {
    // Non-fatal quota error
  }
}

export function clearAiChat(): AiChatMessage[] {
  try {
    vaultRemoveItem(AI_CHAT_STORAGE_KEY);
  } catch {
    // Non-fatal
  }
  return [WELCOME_MESSAGE];
}

export function loadLastNotebookExport(): string | null {
  try {
    return vaultGetItem(NB_EXPORT_META_KEY);
  } catch {
    return null;
  }
}

export function markNotebookExportedNow(): string {
  const iso = new Date().toISOString();
  try {
    vaultSetItem(NB_EXPORT_META_KEY, iso);
  } catch {
    // Non-fatal
  }
  return iso;
}

export function getActionDestination(actionName: AiProposedAction['name']): {
  tab: 'overview' | 'today' | 'syllabus' | 'tests' | 'grill';
  label: string;
} {
  switch (actionName) {
    case 'addGoalItem':
      return { tab: 'overview', label: 'Open Overview' };
    case 'addChapterItem':
      return { tab: 'syllabus', label: 'Open Roadmap' };
    case 'addErrorLogEntry':
    case 'addScheduledTest':
      return { tab: 'tests', label: 'Open Tests & Errors' };
    case 'addGrillCard':
      return { tab: 'grill', label: 'Open Grill Me' };
    case 'logStudySession':
    case 'addScheduledTask':
    case 'setMvdMode':
    case 'logTechMinutes':
    default:
      return { tab: 'today', label: 'Open Today' };
  }
}
