import { AiCitation, AiProposedAction } from '../types/study';

export const AI_CHAT_STORAGE_KEY = 'productive_registry_ai_chat_v1';
export const NB_EXPORT_META_KEY = 'productive_registry_nb_export_v1';

export interface AiChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  actions?: AiProposedAction[];
  sources?: AiCitation[];
  error?: boolean;
  createdAt?: string;
}

export type AssistantMode = 'general' | 'coach' | 'quiz' | 'simple';

export const WELCOME_MESSAGE: AiChatMessage = {
  id: 'welcome',
  role: 'assistant',
  content:
    'Hi! I am your **AI assistant** inside Productive Registry. Ask questions, plan your day, search YouTube lectures, or prep notes for NotebookLM — every workspace change waits for your confirmation first.',
};

export function loadAiChat(): AiChatMessage[] {
  try {
    const raw = localStorage.getItem(AI_CHAT_STORAGE_KEY);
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
    localStorage.setItem(AI_CHAT_STORAGE_KEY, JSON.stringify(messages.slice(-40)));
  } catch {
    // Non-fatal quota error
  }
}

export function clearAiChat(): AiChatMessage[] {
  try {
    localStorage.removeItem(AI_CHAT_STORAGE_KEY);
  } catch {
    // Non-fatal
  }
  return [WELCOME_MESSAGE];
}

export function loadLastNotebookExport(): string | null {
  try {
    return localStorage.getItem(NB_EXPORT_META_KEY);
  } catch {
    return null;
  }
}

export function markNotebookExportedNow(): string {
  const iso = new Date().toISOString();
  try {
    localStorage.setItem(NB_EXPORT_META_KEY, iso);
  } catch {
    // Non-fatal
  }
  return iso;
}

export function getActionDestination(actionName: AiProposedAction['name']): {
  tab: 'today' | 'syllabus' | 'tests' | 'grill';
  label: string;
} {
  switch (actionName) {
    case 'addChapterItem':
      return { tab: 'syllabus', label: 'Open Roadmap' };
    case 'addErrorLogEntry':
    case 'addScheduledTest':
      return { tab: 'tests', label: 'Open Tests & Errors' };
    case 'addGrillCard':
      return { tab: 'grill', label: 'Open Grill Me' };
    case 'logStudySession':
    case 'setMvdMode':
    case 'logTechMinutes':
    default:
      return { tab: 'today', label: 'Open Today' };
  }
}
