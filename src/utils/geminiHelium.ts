import { AiActionName, AiCitation, AiProposedAction } from '../types/study';
import { isStrictOfflineEnabled } from './privacyCrypto';

export const GEMINI_HELIUM_MODEL = 'gemini-helium';
export const GEMINI_HELIUM_LABEL = 'Gemini Helium';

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

const VALID_ACTIONS = new Set<AiActionName>([
  'logStudySession',
  'addScheduledTask',
  'addChapterItem',
  'addGoalItem',
  'addErrorLogEntry',
  'addGrillCard',
  'addScheduledTest',
  'setMvdMode',
  'logTechMinutes',
]);

function assertNetworkAllowed(): void {
  if (isStrictOfflineEnabled()) {
    throw new Error(
      'Strict Offline Shield is enabled. Switch to Local Coach or turn off Strict Offline Shield in Privacy settings to use Gemini Helium.'
    );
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

  const resp = await fetch('/api/ai/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: params.signal,
    body: JSON.stringify({
      message: params.message,
      history: params.history.slice(-10),
      workspaceContext: params.workspaceContext,
      assistantMode: params.assistantMode,
      dryRun: params.dryRun,
    }),
  });

  const data = (await resp.json().catch(() => ({}))) as {
    reply?: string;
    model?: string;
    error?: string;
    proposedActions?: Array<{
      id?: string;
      name?: string;
      args?: Record<string, unknown>;
      summary?: string;
    }>;
    sources?: AiCitation[];
  };

  if (!resp.ok) {
    throw new Error(
      data.error || `Gemini Helium request failed (${resp.status}).`
    );
  }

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
    sources: Array.isArray(data.sources) ? data.sources : [],
  };
}

export async function sendGeminiHeliumCatchUp(
  snapshot: Record<string, unknown>,
  signal?: AbortSignal
): Promise<GeminiCatchUpPayload> {
  assertNetworkAllowed();

  const resp = await fetch('/api/ai/catchup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({ snapshot }),
  });

  const data = (await resp.json().catch(() => ({}))) as GeminiCatchUpPayload & {
    error?: string;
  };

  if (!resp.ok) {
    throw new Error(
      data.error || `Gemini Helium catch-up failed (${resp.status}).`
    );
  }

  return data;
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

export async function importPlanWithGeminiHelium(params: {
  text: string;
  defaultSubjects: string[];
  todayDate: string;
  signal?: AbortSignal;
}): Promise<Record<string, unknown>> {
  assertNetworkAllowed();

  const resp = await fetch('/api/ai/import-plan', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: params.signal,
    body: JSON.stringify({
      text: params.text,
      defaultSubjects: params.defaultSubjects,
      todayDate: params.todayDate,
    }),
  });

  const data = (await resp.json().catch(() => ({}))) as Record<string, unknown> & {
    error?: string;
  };

  if (!resp.ok) {
    throw new Error(
      typeof data.error === 'string'
        ? data.error
        : `Gemini Helium plan import failed (${resp.status}).`
    );
  }

  return data;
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
    throw new Error(
      data.error || `Could not fetch video metadata (${resp.status}).`
    );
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

  const resp = await fetch('/api/youtube/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: params.signal,
    body: JSON.stringify({
      url: params.url,
      title: params.title,
      author: params.author,
      subject: params.subject,
      chapter: params.chapter,
      transcriptOrNotes: params.transcriptOrNotes,
    }),
  });

  const data = (await resp.json().catch(() => ({}))) as Partial<GeminiYouTubeAnalysis> & {
    error?: string;
  };

  if (!resp.ok) {
    throw new Error(
      data.error || `Gemini Helium video analysis failed (${resp.status}).`
    );
  }

  return {
    summary: typeof data.summary === 'string' ? data.summary : '',
    keyConcepts: Array.isArray(data.keyConcepts) ? data.keyConcepts : [],
    actionPlan: Array.isArray(data.actionPlan) ? data.actionPlan : [],
    notebookNotes: typeof data.notebookNotes === 'string' ? data.notebookNotes : '',
    flashcards: Array.isArray(data.flashcards) ? data.flashcards : [],
    citations: Array.isArray(data.citations) ? data.citations : [],
    usedTranscript: Boolean(data.usedTranscript),
  };
}

export async function parseNotebookWithGeminiHelium(params: {
  text: string;
  defaultSubject?: string;
  defaultChapter?: string;
  signal?: AbortSignal;
}): Promise<GeminiNotebookParseResult> {
  assertNetworkAllowed();

  const resp = await fetch('/api/notebooklm/parse', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: params.signal,
    body: JSON.stringify({
      text: params.text,
      defaultSubject: params.defaultSubject,
      defaultChapter: params.defaultChapter,
    }),
  });

  const data = (await resp.json().catch(() => ({}))) as Partial<GeminiNotebookParseResult> & {
    error?: string;
  };

  if (!resp.ok) {
    throw new Error(
      data.error || `Gemini Helium notes parsing failed (${resp.status}).`
    );
  }

  return {
    takeaways: Array.isArray(data.takeaways) ? data.takeaways : [],
    flashcards: Array.isArray(data.flashcards) ? data.flashcards : [],
    tasks: Array.isArray(data.tasks) ? data.tasks : [],
  };
}

