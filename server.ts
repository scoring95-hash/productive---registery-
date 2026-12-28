import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';
import { mountMcpRoutes } from './server/mcp.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

const MODEL_FAST = 'gemini-helium';
const ALLOWED_GEMINI_MODELS = new Set([
  'gemini-helium',
  'gemini-4-hydrogen',
  'gemini-4-carbon',
]);

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Open Settings > Secrets in AI Studio to attach your Gemini API key.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function getErrorStatus(err: unknown): number {
  if (err && typeof err === 'object') {
    const rec = err as { status?: number; code?: number; message?: string };
    if (typeof rec.status === 'number' && rec.status >= 400 && rec.status < 600) {
      return rec.status;
    }
    if (typeof rec.message === 'string') {
      if (rec.message.includes('GEMINI_API_KEY')) return 503;
      if (rec.message.includes('API_KEY_INVALID')) return 401;
      if (rec.message.includes('PERMISSION_DENIED')) return 403;
      if (rec.message.includes('RESOURCE_EXHAUSTED')) return 429;
    }
  }
  return 500;
}

function formatErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : 'Unexpected server error.';
  if (raw.includes('API_KEY_INVALID') || raw.includes('PERMISSION_DENIED')) {
    return 'Your Gemini API key could not be verified. Please check it in Settings > Secrets.';
  }
  if (raw.includes('RESOURCE_EXHAUSTED')) {
    return 'Rate limit or quota reached on the Gemini API key. Check your quota in Settings > Secrets.';
  }
  return raw;
}

function extractYouTubeVideoId(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    if (host === 'youtu.be') {
      const id = parsed.pathname.split('/').filter(Boolean)[0] || '';
      return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
      if (parsed.pathname === '/watch') {
        const id = parsed.searchParams.get('v') || '';
        return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
      }
      const parts = parsed.pathname.split('/').filter(Boolean);
      if (['embed', 'shorts', 'live', 'v'].includes(parts[0] || '') && parts[1]) {
        const id = parts[1];
        return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
      }
    }
    return null;
  } catch {
    return null;
  }
}

interface Citation {
  url: string;
  title?: string;
}

interface InteractionAnnotation {
  type?: string;
  url?: string;
  title?: string;
}

interface InteractionContentBlock {
  type?: string;
  text?: string;
  annotations?: InteractionAnnotation[];
}

interface InteractionStep {
  type?: string;
  id?: string;
  name?: string;
  arguments?: Record<string, unknown>;
  content?: InteractionContentBlock[];
}

function extractCitations(steps: InteractionStep[] | undefined): Citation[] {
  const seen = new Set<string>();
  const out: Citation[] = [];
  for (const step of steps ?? []) {
    if (step.type === 'model_output') {
      for (const block of step.content ?? []) {
        if (block.type === 'text') {
          for (const ann of block.annotations ?? []) {
            if (ann.type === 'url_citation' && ann.url && !seen.has(ann.url)) {
              seen.add(ann.url);
              out.push({ url: ann.url, title: ann.title });
            }
          }
        }
      }
    }
  }
  return out;
}

function safeJsonParse<T>(text: string | undefined, fallback: T): T {
  if (!text) return fallback;
  const trimmed = text.trim();
  const unfenced = trimmed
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

const WORKSPACE_TOOLS = [
  {
    type: 'function' as const,
    name: 'logStudySession',
    description:
      'Propose logging a completed study session, lecture, or video lesson into the daily session desk.',
    parameters: {
      type: 'object',
      properties: {
        subject: { type: 'string', description: 'Subject name from the workspace list.' },
        chapter: { type: 'string', description: 'Chapter or module name.' },
        topic: { type: 'string', description: 'Specific topic or video title covered.' },
        durationMin: { type: 'number', description: 'Duration in minutes (e.g. 60, 90).' },
        track: {
          type: 'string',
          enum: ['main12', 'bridgeOrBacklog', 'langPe'],
          description: 'main12 for primary focus, bridgeOrBacklog for revision/backlog, langPe for bonus track.',
        },
        notesRevised: { type: 'boolean', description: 'Whether notes were revised.' },
        dppSolved: { type: 'boolean', description: 'Whether practice problems/DPP were solved.' },
      },
      required: ['subject', 'chapter', 'topic', 'durationMin'],
    },
  },
  {
    type: 'function' as const,
    name: 'addChapterItem',
    description: 'Propose adding a new chapter, topic, or task to the Syllabus & Roadmap tracker.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Title of the chapter or task.' },
        subject: { type: 'string', description: 'Subject or category name.' },
        classLevel: { type: 'number', enum: [11, 12], description: '11 for foundation/bridge, 12 for primary track.' },
        status: {
          type: 'string',
          enum: ['Done', 'Needs Practice', 'Priority Pending', 'Backlog'],
          description: 'Starting status.',
        },
        isBridge: { type: 'boolean', description: 'True if foundation/bridge topic.' },
        highRoi: { type: 'boolean', description: 'True if high-impact priority item.' },
      },
      required: ['title', 'subject', 'status'],
    },
  },
  {
    type: 'function' as const,
    name: 'addErrorLogEntry',
    description: 'Propose logging a mistake, misconception, or lesson learned into the Error Log.',
    parameters: {
      type: 'object',
      properties: {
        subject: { type: 'string', description: 'Subject name.' },
        chapter: { type: 'string', description: 'Chapter or context.' },
        summary: { type: 'string', description: 'What went wrong.' },
        mistakeType: { type: 'string', description: 'Category such as Conceptual, Formula, Silly/Calculation, Time Pressure.' },
        takeaway: { type: 'string', description: 'Actionable rule to avoid repeating the mistake.' },
      },
      required: ['subject', 'chapter', 'summary', 'takeaway'],
    },
  },
  {
    type: 'function' as const,
    name: 'addGrillCard',
    description: 'Propose creating an active-recall Grill Me flashcard for self-testing.',
    parameters: {
      type: 'object',
      properties: {
        subject: { type: 'string', description: 'Subject name.' },
        chapter: { type: 'string', description: 'Chapter or topic.' },
        level: { type: 'string', description: 'Difficulty label (e.g. Board, JEE Main, Advanced).' },
        question: { type: 'string', description: 'Clear active-recall prompt.' },
        answer: { type: 'string', description: 'Concise, accurate answer.' },
        formulaCue: { type: 'string', description: 'Optional formula, hint, or memory cue.' },
      },
      required: ['subject', 'chapter', 'question', 'answer'],
    },
  },
  {
    type: 'function' as const,
    name: 'addScheduledTest',
    description: 'Propose scheduling a new mock test, checkpoint, or milestone review.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Name of the test or checkpoint.' },
        type: { type: 'string', description: 'Type such as PW Milestone, JEE Mock, School Test.' },
        scope: { type: 'string', description: 'Syllabus or chapters covered.' },
        scheduledDate: { type: 'string', description: 'Date in YYYY-MM-DD format.' },
      },
      required: ['title', 'type', 'scope', 'scheduledDate'],
    },
  },
  {
    type: 'function' as const,
    name: 'setMvdMode',
    description: 'Propose turning Minimum Viable Day (low-energy essentials mode) on or off.',
    parameters: {
      type: 'object',
      properties: {
        enabled: { type: 'boolean', description: 'True to enable MVD mode, false to return to normal 3-block day.' },
      },
      required: ['enabled'],
    },
  },
  {
    type: 'function' as const,
    name: 'logTechMinutes',
    description: 'Propose updating daily Tech/AI leisure minutes.',
    parameters: {
      type: 'object',
      properties: {
        minutes: { type: 'number', description: 'Minutes to add or set.' },
        mode: { type: 'string', enum: ['add', 'set'], description: 'Whether to add to today total or set exact value.' },
      },
      required: ['minutes', 'mode'],
    },
  },
];

function summarizeProposedAction(name: string, args: Record<string, unknown>): string {
  switch (name) {
    case 'logStudySession':
      return `Log ${args.durationMin ?? 60}m ${args.subject ?? ''} session: ${args.topic ?? args.chapter ?? 'Study session'}`;
    case 'addChapterItem':
      return `Add roadmap item "${args.title ?? 'Untitled'}" (${args.subject ?? 'General'} · ${args.status ?? 'Backlog'})`;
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
    default:
      return `Run action: ${name}`;
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '4mb' }));
  mountMcpRoutes(app);

  // Lightweight bounded TTL caches for instant repeat YouTube loads & searches
  type CachedMeta = {
    videoId: string;
    url: string;
    title: string;
    author: string;
    thumbnailUrl: string;
  };
  const oembedCache = new Map<string, { exp: number; data: CachedMeta }>();
  const searchCache = new Map<string, { exp: number; data: CachedMeta[] }>();

  const setBounded = <T,>(map: Map<string, { exp: number; data: T }>, key: string, data: T, ttlMs: number, maxSize: number) => {
    if (map.size >= maxSize) {
      const oldest = map.keys().next().value;
      if (oldest) map.delete(oldest);
    }
    map.set(key, { exp: Date.now() + ttlMs, data });
  };

  const fetchYouTubeMeta = async (videoId: string, timeoutMs = 6000): Promise<CachedMeta | null> => {
    const cached = oembedCache.get(videoId);
    if (cached && cached.exp > Date.now()) return cached.data;

    const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`;
    try {
      const resp = await fetch(oembedUrl, {
        headers: { 'User-Agent': 'ProductiveRegistry/1.0' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!resp.ok) return null;
      const meta = (await resp.json()) as {
        title?: string;
        author_name?: string;
        thumbnail_url?: string;
      };
      if (!meta.title) return null;
      const data: CachedMeta = {
        videoId,
        url: canonicalUrl,
        title: meta.title,
        author: meta.author_name || 'YouTube Creator',
        thumbnailUrl: meta.thumbnail_url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      };
      setBounded(oembedCache, videoId, data, 24 * 60 * 60 * 1000, 200);
      return data;
    } catch {
      return null;
    }
  };

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      service: 'productive-registry-ai',
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    });
  });

  // 1. AI Assistant Chat + Safe Function-Calling Action Proposals
  app.post('/api/ai/chat', async (req: Request, res: Response) => {
    try {
      const { message, history, workspaceContext, dryRun, assistantMode, geminiModel } = req.body ?? {};
      if (typeof message !== 'string' || !message.trim()) {
        res.status(400).json({ error: 'Please enter a message or voice command.' });
        return;
      }

      const selectedModel =
        typeof geminiModel === 'string' && ALLOWED_GEMINI_MODELS.has(geminiModel)
          ? geminiModel
          : MODEL_FAST;

      const ai = getGeminiClient();
      const contextStr =
        workspaceContext && typeof workspaceContext === 'object'
          ? JSON.stringify(workspaceContext).slice(0, 12000)
          : '{}';

      const modeGuidance: Record<string, string> = {
        coach:
          'Mode: Focus Coach. Prioritize the highest-impact 1–3 actions, protect energy/sleep, and give a crisp step-by-step plan.',
        quiz:
          'Mode: Quiz Tutor. Test the user with sharp active-recall questions, give quick feedback, and offer to save strong flashcards.',
        simple:
          'Mode: Explain Simple. Use plain everyday language, short sentences, and relatable analogies with zero unnecessary jargon.',
        general:
          'Mode: General Assistant. Be calm, concise, well-structured, and practical for both students and non-tech users.',
      };
      const selectedMode =
        typeof assistantMode === 'string' && assistantMode in modeGuidance
          ? assistantMode
          : 'general';

      const systemInstruction = [
        'You are the built-in AI assistant inside Productive Registry.',
        modeGuidance[selectedMode],
        'Format responses cleanly with short paragraphs, bold labels, or bullet points so they are effortless to scan.',
        'When the user asks to log a session, add a roadmap chapter/task, record an error/mistake, create a Grill Me flashcard, schedule a test, toggle MVD mode, or update Tech/AI minutes, call the matching tool function.',
        'Every tool call is shown to the user as a confirmation card before executing.',
        dryRun
          ? 'Dry-Run Mode is ON: clearly mention that proposed actions are previews and will not be applied unless the user switches Dry-Run off or clicks Confirm.'
          : 'Confirm proposed actions clearly in plain English after calling tools.',
        'If the user mentions YouTube or NotebookLM, reference their saved YouTube Library & NotebookLM Source Pack context when relevant. Remember NotebookLM has no public sync API—guide them to use the built-in NotebookLM export/import tabs.',
        `Current Workspace Context JSON: ${contextStr}`,
      ].join('\n\n');

      const safeHistory = Array.isArray(history)
        ? history
            .slice(-10)
            .filter(
              (m): m is { role: 'user' | 'assistant'; content: string } =>
                Boolean(m) &&
                (m.role === 'user' || m.role === 'assistant') &&
                typeof m.content === 'string' &&
                m.content.trim().length > 0
            )
        : [];

      const historyText = safeHistory
        .map((m) => `${m.role === 'user' ? 'User' : 'AI'}: ${m.content.trim()}`)
        .join('\n');

      const composedInput = historyText
        ? `Conversation so far:\n${historyText}\n\nLatest user message:\n${message.trim()}`
        : message.trim();

      const interaction = await ai.interactions.create({
        model: selectedModel,
        input: composedInput,
        system_instruction: systemInstruction,
        tools: WORKSPACE_TOOLS,
        generation_config: {
          thinking_level:
            selectedModel === 'gemini-4-carbon'
              ? 'high'
              : selectedMode === 'coach'
                ? 'medium'
                : 'low',
        },
        store: false,
      });

      const steps = (interaction.steps ?? []) as InteractionStep[];
      const toolCalls = steps.filter((s) => s.type === 'function_call' && s.name);

      const proposedActions = toolCalls.map((call, idx) => {
        const args =
          call.arguments && typeof call.arguments === 'object' ? call.arguments : {};
        return {
          id: call.id || `act-${Date.now()}-${idx}`,
          name: call.name as string,
          args,
          summary: summarizeProposedAction(call.name as string, args),
        };
      });

      let replyText = (interaction.output_text ?? '').trim();
      if (!replyText && proposedActions.length > 0) {
        replyText = dryRun
          ? `Dry-run preview ready: I prepared ${proposedActions.length} action${proposedActions.length === 1 ? '' : 's'}. Review them below before applying.`
          : `I prepared ${proposedActions.length} action${proposedActions.length === 1 ? '' : 's'} for your approval. Confirm any item below to apply it to your workspace.`;
      } else if (!replyText) {
        replyText = 'Done. Let me know what you would like to plan or review next.';
      }

      res.json({
        reply: replyText,
        proposedActions,
        sources: extractCitations(steps),
      });
    } catch (err) {
      res.status(getErrorStatus(err)).json({ error: formatErrorMessage(err) });
    }
  });

  // 2. Real YouTube oEmbed metadata lookup (strictly YouTube hosts only)
  app.post('/api/youtube/oembed', async (req: Request, res: Response) => {
    try {
      const { url } = req.body ?? {};
      if (typeof url !== 'string' || !url.trim()) {
        res.status(400).json({ error: 'Please paste a YouTube video link.' });
        return;
      }

      const videoId = extractYouTubeVideoId(url);
      if (!videoId) {
        res.status(400).json({
          error: 'Could not recognize that YouTube URL. Try a standard youtube.com/watch?v=... or youtu.be/... link.',
        });
        return;
      }

      const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
      const meta = await fetchYouTubeMeta(videoId, 8000);
      if (!meta) {
        res.json({
          videoId,
          url: canonicalUrl,
          title: `YouTube Video (${videoId})`,
          author: 'YouTube Creator',
          thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        });
        return;
      }
      res.json(meta);
    } catch (err) {
      res.status(500).json({ error: formatErrorMessage(err) });
    }
  });

  // 2b. Search real YouTube lectures using Google Search grounding + oEmbed verification
  app.post('/api/youtube/search', async (req: Request, res: Response) => {
    try {
      const { query, subject } = req.body ?? {};
      if (typeof query !== 'string' || query.trim().length < 2) {
        res.status(400).json({ error: 'Please enter a topic to search on YouTube.' });
        return;
      }

      const cacheKey = `${String(subject || '').trim().toLowerCase()}::${query.trim().toLowerCase()}`;
      const cachedSearch = searchCache.get(cacheKey);
      if (cachedSearch && cachedSearch.exp > Date.now()) {
        res.json({ results: cachedSearch.data, cached: true });
        return;
      }

      const ai = getGeminiClient();
      const searchPrompt = [
        `Find up to 6 real, high-quality YouTube videos for this topic.`,
        `Topic: ${query.trim()}`,
        subject ? `Subject/Context: ${subject}` : '',
        `Include direct https://www.youtube.com/watch?v=... links from reputable educational channels.`,
      ]
        .filter(Boolean)
        .join('\n');

      const interaction = await ai.interactions.create({
        model: MODEL_FAST,
        input: searchPrompt,
        tools: [{ type: 'google_search' }],
        generation_config: { thinking_level: 'low' },
        store: false,
      });

      const steps = (interaction.steps ?? []) as InteractionStep[];
      const citations = extractCitations(steps);
      const rawText = interaction.output_text ?? '';

      const candidateIds: string[] = [];
      const seen = new Set<string>();
      const pushUrl = (raw: string) => {
        const vid = extractYouTubeVideoId(raw);
        if (vid && !seen.has(vid)) {
          seen.add(vid);
          candidateIds.push(vid);
        }
      };

      for (const c of citations) pushUrl(c.url);
      const urlMatches = rawText.match(/https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/watch\?[^\s)"'>]+|youtu\.be\/[A-Za-z0-9_-]{11})/gi) ?? [];
      for (const m of urlMatches) pushUrl(m);

      const topIds = candidateIds.slice(0, 5);
      if (topIds.length === 0) {
        res.json({
          results: [],
          note: 'No direct YouTube video links were returned for that search. Try a slightly more specific topic name.',
        });
        return;
      }

      const rawResults = await Promise.all(topIds.map((id) => fetchYouTubeMeta(id, 5000)));
      const verified = rawResults.filter((r): r is CachedMeta => r !== null);
      if (verified.length > 0) {
        setBounded(searchCache, cacheKey, verified, 15 * 60 * 1000, 80);
      }

      res.json({ results: verified });
    } catch (err) {
      res.status(getErrorStatus(err)).json({ error: formatErrorMessage(err) });
    }
  });

  // 3. YouTube AI Analyzer (URL Context + Google Search + structured study pack)
  app.post('/api/youtube/analyze', async (req: Request, res: Response) => {
    try {
      const { url, title, author, subject, chapter, transcriptOrNotes } = req.body ?? {};
      const videoId = typeof url === 'string' ? extractYouTubeVideoId(url) : null;
      if (!videoId) {
        res.status(400).json({ error: 'Please provide a valid YouTube URL.' });
        return;
      }

      const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
      const hasNotes =
        typeof transcriptOrNotes === 'string' && transcriptOrNotes.trim().length > 20;
      const ai = getGeminiClient();

      // Step 1: Gather video context (via user transcript if given, or URL context + search grounding)
      let researchNotes = '';
      let citations: Citation[] = [];

      if (hasNotes) {
        researchNotes = transcriptOrNotes.trim().slice(0, 24000);
      } else {
        const lookup = await ai.interactions.create({
          model: MODEL_FAST,
          input: [
            `Inspect this YouTube video and summarize its real topic, core concepts, formulas/frameworks, and practical takeaways.`,
            `URL: ${canonicalUrl}`,
            title ? `Video Title: ${title}` : '',
            author ? `Channel: ${author}` : '',
            subject ? `Subject: ${subject}` : '',
            chapter ? `Chapter/Focus: ${chapter}` : '',
            `Be honest if full transcript text cannot be accessed directly—stick to verified facts from the page and search results.`,
          ]
            .filter(Boolean)
            .join('\n'),
          tools: [{ type: 'url_context' }, { type: 'google_search' }],
          store: false,
        });
        researchNotes = (lookup.output_text ?? '').trim();
        citations = extractCitations(lookup.steps as InteractionStep[] | undefined);
      }

      // Step 2: Distill into clean structured JSON for the Study OS + NotebookLM
      const structured = await ai.interactions.create({
        model: MODEL_FAST,
        input: [
          `Convert the video information below into a clean, accurate study pack for Productive Registry and Google NotebookLM.`,
          `Video Title: ${title || canonicalUrl}`,
          `Channel: ${author || 'Unknown'}`,
          `Subject: ${subject || 'General'}`,
          `Chapter: ${chapter || 'General'}`,
          `URL: ${canonicalUrl}`,
          `Source Material:\n${researchNotes || 'No detailed transcript provided—build a clear topic overview and study framework based on the title and subject.'}`,
        ].join('\n\n'),
        system_instruction:
          'You create crisp, student-friendly study packs from video lectures and tutorials. Never fabricate timestamps or quotes that are not in the source material. Keep everything easy to scan and accurate.',
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              summary: {
                type: 'string',
                description: 'A clear 3-4 sentence overview of what this video teaches.',
              },
              keyConcepts: {
                type: 'array',
                items: { type: 'string' },
                description: '4 to 6 key concepts, formulas, or takeaways.',
              },
              actionPlan: {
                type: 'array',
                items: { type: 'string' },
                description: '3 concrete post-watch study actions.',
              },
              notebookNotes: {
                type: 'string',
                description:
                  'Well-structured Markdown notes formatted specifically to upload as a clean source in Google NotebookLM.',
              },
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
                description: '3 active-recall flashcards based on the video.',
              },
            },
            required: ['summary', 'keyConcepts', 'actionPlan', 'notebookNotes', 'flashcards'],
          },
        },
      });

      const parsed = safeJsonParse<{
        summary?: string;
        keyConcepts?: string[];
        actionPlan?: string[];
        notebookNotes?: string;
        flashcards?: Array<{
          question: string;
          answer: string;
          formulaCue?: string;
          level?: string;
        }>;
      }>(structured.output_text, {});

      res.json({
        summary: parsed.summary || researchNotes.slice(0, 500) || 'Analysis complete.',
        keyConcepts: Array.isArray(parsed.keyConcepts) ? parsed.keyConcepts.slice(0, 8) : [],
        actionPlan: Array.isArray(parsed.actionPlan) ? parsed.actionPlan.slice(0, 5) : [],
        notebookNotes: parsed.notebookNotes || researchNotes || '',
        flashcards: Array.isArray(parsed.flashcards) ? parsed.flashcards.slice(0, 6) : [],
        citations,
        usedTranscript: hasNotes,
      });
    } catch (err) {
      res.status(getErrorStatus(err)).json({ error: formatErrorMessage(err) });
    }
  });

  // 4. Parse pasted Google NotebookLM output into Grill Me flashcards & roadmap tasks
  app.post('/api/notebooklm/parse', async (req: Request, res: Response) => {
    try {
      const { text, defaultSubject, defaultChapter } = req.body ?? {};
      if (typeof text !== 'string' || text.trim().length < 20) {
        res.status(400).json({
          error: 'Paste at least a short snippet from your NotebookLM study guide, quiz, or briefing doc.',
        });
        return;
      }

      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: MODEL_FAST,
        input: [
          `Extract actionable study items from this Google NotebookLM output.`,
          `Default subject: ${defaultSubject || 'General'}`,
          `Default chapter/topic: ${defaultChapter || 'NotebookLM Import'}`,
          `Pasted NotebookLM Content:\n${text.trim().slice(0, 24000)}`,
        ].join('\n\n'),
        system_instruction:
          'Turn pasted NotebookLM notes, FAQs, or study guides into concise active-recall flashcards and short roadmap tasks. Keep answers accurate to the pasted text.',
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              takeaways: {
                type: 'array',
                items: { type: 'string' },
                description: '3 to 5 crisp summary takeaways.',
              },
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
                description: 'Up to 6 active-recall flashcards.',
              },
              tasks: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    title: { type: 'string' },
                    subject: { type: 'string' },
                    status: {
                      type: 'string',
                      enum: ['Needs Practice', 'Priority Pending', 'Backlog'],
                    },
                  },
                  required: ['title', 'subject'],
                },
                description: 'Up to 4 follow-up study tasks.',
              },
            },
            required: ['takeaways', 'flashcards', 'tasks'],
          },
        },
      });

      const parsed = safeJsonParse<{
        takeaways?: string[];
        flashcards?: Array<{
          subject?: string;
          chapter?: string;
          level?: string;
          question: string;
          answer: string;
          formulaCue?: string;
        }>;
        tasks?: Array<{
          title: string;
          subject: string;
          status?: 'Needs Practice' | 'Priority Pending' | 'Backlog';
        }>;
      }>(interaction.output_text, {});

      res.json({
        takeaways: Array.isArray(parsed.takeaways) ? parsed.takeaways : [],
        flashcards: Array.isArray(parsed.flashcards) ? parsed.flashcards : [],
        tasks: Array.isArray(parsed.tasks) ? parsed.tasks : [],
      });
    } catch (err) {
      res.status(getErrorStatus(err)).json({ error: formatErrorMessage(err) });
    }
  });

  if (IS_PROD) {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (req: Request, res: Response) => {
        if (req.path.startsWith('/api/')) {
          res.status(404).json({ error: 'API route not found.' });
          return;
        }
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Productive Registry server running at http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
