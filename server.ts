import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';
import { mountMcpRoutes } from './server/mcp.mjs';
import {
  concurrencyMiddleware,
  parseAllowedOrigins,
  rateLimitMiddleware,
  sameOriginMiddleware,
} from './server/security.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
// Bind safely: loopback by default for local dev, all interfaces only in
// production (cloud hosts) or when HOST is explicitly configured.
const HOST = process.env.HOST?.trim() || (IS_PROD ? '0.0.0.0' : '127.0.0.1');
const TRUST_PROXY = process.env.TRUST_PROXY === '1' || process.env.TRUST_PROXY === 'true';
const ALLOWED_ORIGINS = parseAllowedOrigins(process.env.ALLOWED_ORIGINS);

const MODEL_FAST = 'gemini-helium';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    const err = new Error(
      'Server Personal Assistant key is not configured yet. Add your own free Gemini API key in Assistant → Engines (encrypted in your browser vault) or use Local Coach.'
    ) as Error & { status?: number; code?: string };
    err.status = 503;
    err.code = 'MISSING_API_KEY';
    throw err;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'productive-registry' }, timeout: 45000 },
  });
}

function getErrorCode(err: unknown): string | undefined {
  if (err && typeof err === 'object') {
    const rec = err as { code?: unknown; message?: unknown };
    if (rec.code === 'MISSING_API_KEY') return 'MISSING_API_KEY';
    if (typeof rec.message === 'string' && rec.message.includes('GEMINI_API_KEY')) {
      return 'MISSING_API_KEY';
    }
  }
  return undefined;
}

function getErrorStatus(err: unknown): number {
  if (err && typeof err === 'object') {
    const rec = err as { status?: number; code?: number | string; message?: string };
    if (typeof rec.status === 'number' && rec.status >= 400 && rec.status < 600) {
      return rec.status;
    }
    if (typeof rec.message === 'string') {
      if (rec.message.includes('GEMINI_API_KEY') || rec.message.includes('not configured yet')) return 503;
      if (rec.message.includes('API_KEY_INVALID')) return 401;
      if (rec.message.includes('PERMISSION_DENIED')) return 403;
      if (rec.message.includes('RESOURCE_EXHAUSTED')) return 429;
    }
  }
  return 500;
}

function formatErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : 'Unexpected server error.';
  // Log detail server-side only, scrubbed of anything key-shaped.
  console.error('[api]', redactSensitiveText(raw).slice(0, 300));
  if (getErrorCode(err) === 'MISSING_API_KEY') {
    return 'Server Personal Assistant is not configured. Add your own free Gemini API key in Assistant → Engines, or use Local Coach.';
  }
  if (raw.includes('API_KEY_INVALID') || raw.includes('PERMISSION_DENIED')) {
    return 'The Gemini API key could not be verified.';
  }
  if (raw.includes('RESOURCE_EXHAUSTED')) {
    return 'Gemini rate limit or quota reached. Try again later or use Local Coach.';
  }
  return 'Something went wrong. Please try again, or use Local Coach.';
}

const SECRET_KEY_PATTERN =
  /api[_-]?key|access[_-]?token|refresh[_-]?token|auth[_-]?token|bearer|password|passphrase|passcode|secret|credential|private[_-]?key/i;

function redactSensitiveText(input: string): string {
  return String(input ?? '')
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, '[redacted API key]')
    .replace(/\b(?:sk|rk|pk)-[A-Za-z0-9_-]{12,}\b/g, '[redacted API key]')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, 'Bearer [redacted]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted email]');
}

/** Defense-in-depth: strip secret fields and redact text before provider use. */
function sanitizeForProvider(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return redactSensitiveText(value).slice(0, 4000);
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'boolean' || value === null) return value;
  if (depth >= 6) return undefined;
  if (Array.isArray(value)) {
    return value
      .slice(0, 24)
      .map((item) => sanitizeForProvider(item, depth + 1))
      .filter((item) => item !== undefined);
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      if (['__proto__', 'constructor', 'prototype'].includes(key)) continue;
      if (SECRET_KEY_PATTERN.test(key)) continue;
      const clean = sanitizeForProvider(child, depth + 1);
      if (clean !== undefined) out[key] = clean;
    }
    return out;
  }
  return undefined;
}

function tooLarge(res: Response, label: string): void {
  res.status(413).json({ error: `${label} is too large.` });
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
        dppSolved: { type: 'boolean', description: 'Whether practice problems or exercises were completed.' },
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
    name: 'addGoalItem',
    description: 'Propose adding a daily, weekly, or monthly goal to the Overview Goals tracker.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Short, measurable goal title.' },
        horizon: {
          type: 'string',
          enum: ['daily', 'weekly', 'monthly'],
          description: 'Time horizon for the goal.',
        },
        subject: { type: 'string', description: 'Optional subject or category.' },
        dueDate: { type: 'string', description: 'Optional due date in YYYY-MM-DD format.' },
        targetValue: { type: 'number', description: 'Optional numeric target (e.g. 5).' },
        unit: { type: 'string', description: 'Optional unit (e.g. chapters, hours, tests).' },
      },
      required: ['title', 'horizon'],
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
        level: { type: 'string', description: 'Difficulty label (e.g. Core, Intermediate, Advanced).' },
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
        type: { type: 'string', description: 'Type such as Checkpoint, Mock Test, Review.' },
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
  {
    type: 'function' as const,
    name: 'rescheduleTask',
    description: 'Move an incomplete scheduled task to another date (such as an off/recharge day) and slot.',
    parameters: {
      type: 'object',
      properties: {
        taskId: { type: 'string' },
        titleMatch: { type: 'string' },
        toDate: { type: 'string', description: 'YYYY-MM-DD' },
        toSlot: { type: 'string' },
      },
      required: ['toDate'],
    },
  },
  {
    type: 'function' as const,
    name: 'completeTask',
    description: 'Mark a scheduled task as done.',
    parameters: {
      type: 'object',
      properties: { taskId: { type: 'string' }, titleMatch: { type: 'string' } },
    },
  },
  {
    type: 'function' as const,
    name: 'completeGoal',
    description: 'Mark a daily, weekly, or monthly goal as completed.',
    parameters: {
      type: 'object',
      properties: { goalId: { type: 'string' }, titleMatch: { type: 'string' } },
    },
  },
  {
    type: 'function' as const,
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
    type: 'function' as const,
    name: 'addRechargeDate',
    description: 'Protect a date as an off/recharge day.',
    parameters: {
      type: 'object',
      properties: { date: { type: 'string', description: 'YYYY-MM-DD' } },
      required: ['date'],
    },
  },
  {
    type: 'function' as const,
    name: 'generateErrorFlashcards',
    description: 'Convert open Error Log mistakes into Grill Me active-recall flashcards.',
    parameters: {
      type: 'object',
      properties: { limit: { type: 'number' } },
    },
  },
  {
    type: 'function' as const,
    name: 'startFocusTimer',
    description: 'Start the live focus session timer.',
    parameters: {
      type: 'object',
      properties: { slot: { type: 'string' } },
    },
  },
  {
    type: 'function' as const,
    name: 'pauseFocusTimer',
    description: 'Pause the active focus session timer.',
    parameters: { type: 'object', properties: {} },
  },
  {
    type: 'function' as const,
    name: 'navigateToTab',
    description: 'Switch the UI to another tab.',
    parameters: {
      type: 'object',
      properties: {
        tab: { type: 'string', enum: ['overview', 'today', 'syllabus', 'tests', 'grill', 'ai', 'customize'] },
      },
      required: ['tab'],
    },
  },
  {
    type: 'function' as const,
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
    type: 'function' as const,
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

function summarizeProposedAction(name: string, args: Record<string, unknown>): string {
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
    default:
      return `Run action: ${name}`;
  }
}

const PROD_CSP_HEADER = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "script-src 'self' 'wasm-unsafe-eval' https://cdn.jsdelivr.net",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://i.ytimg.com",
  "font-src 'self' data:",
  "media-src 'self' blob: data:",
  "worker-src 'self' blob:",
  "frame-src 'self' https://www.youtube-nocookie.com https://www.youtube.com",
  "connect-src 'self' https://generativelanguage.googleapis.com https://cdn.jsdelivr.net https://huggingface.co https://*.huggingface.co https://*.hf.co http://127.0.0.1:* http://localhost:* https://127.0.0.1:* https://localhost:* http://*.local:*",
].join('; ');

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  if (TRUST_PROXY) app.set('trust proxy', 1);
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader(
      'Permissions-Policy',
      'camera=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=(), interest-cohort=(), browsing-topics=(), microphone=(self)'
    );
    if (req.path.startsWith('/api/') || req.path === '/mcp') {
      res.setHeader('Cache-Control', 'no-store');
    }
    if (IS_PROD) {
      res.setHeader('Content-Security-Policy', PROD_CSP_HEADER);
      const proto = req.headers['x-forwarded-proto'];
      if (req.secure || proto === 'https') {
        res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
      }
    }
    next();
  });
  app.use(express.json({ limit: '2mb' }));
  app.use(
    (
      err: Error & { type?: string; status?: number },
      _req: Request,
      res: Response,
      next: (err?: unknown) => void
    ) => {
      if (err?.type === 'entity.too.large' || err?.status === 413) {
        res.status(413).json({ error: 'Request body is too large.' });
        return;
      }
      if (err instanceof SyntaxError) {
        res.status(400).json({ error: 'Invalid JSON body.' });
        return;
      }
      next(err);
    }
  );

  // Abuse protection for the (potentially owner-funded) AI endpoints:
  // same-origin for browsers, per-IP rate + concurrency limits for all.
  // A public deployment must still put platform/auth protection in front
  // of a server Gemini key — see SECURITY.md.
  const aiRateLimit = rateLimitMiddleware({ windowMs: 60000, max: 30, trustProxy: TRUST_PROXY });
  const aiConcurrency = concurrencyMiddleware({ maxPerClient: 3, trustProxy: TRUST_PROXY });
  const lightRateLimit = rateLimitMiddleware({ windowMs: 60000, max: 120, trustProxy: TRUST_PROXY });
  app.use('/api', sameOriginMiddleware({ allowedOrigins: ALLOWED_ORIGINS, trustProxy: TRUST_PROXY }));
  app.use(['/api/ai', '/api/youtube/search', '/api/youtube/analyze', '/api/notebooklm'], aiRateLimit, aiConcurrency);
  app.use('/api/youtube/oembed', lightRateLimit);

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
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    });
  });

  // 1. AI Assistant Chat + Safe Function-Calling Action Proposals
  app.post('/api/ai/chat', async (req: Request, res: Response) => {
    try {
      const { message, history, workspaceContext, dryRun, assistantMode } = req.body ?? {};
      if (typeof message !== 'string' || !message.trim()) {
        res.status(400).json({ error: 'Please enter a message or voice command.' });
        return;
      }
      if (message.length > 8000) {
        tooLarge(res, 'Message');
        return;
      }
      if (Array.isArray(history) && history.length > 20) {
        tooLarge(res, 'Conversation history');
        return;
      }
      if (
        workspaceContext &&
        typeof workspaceContext === 'object' &&
        JSON.stringify(workspaceContext).length > 24000
      ) {
        tooLarge(res, 'Workspace context');
        return;
      }

      const selectedModel = MODEL_FAST;

      const ai = getGeminiClient();
      const contextStr =
        workspaceContext && typeof workspaceContext === 'object'
          ? JSON.stringify(sanitizeForProvider(workspaceContext)).slice(0, 12000)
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
        'You are Personal Assistant, the built-in assistant inside Productive Registry.',
        modeGuidance[selectedMode],
        'Format responses cleanly with short paragraphs, bold labels, or bullet points so they are effortless to scan.',
        'When the user asks to log a session, add a roadmap chapter/task, add a daily/weekly/monthly goal, record an error/mistake, create a Grill Me flashcard, schedule a test, toggle MVD mode, or update Tech/AI minutes, call the matching tool function.',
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
                m.content.trim().length > 0 &&
                m.content.length <= 4000
            )
        : [];

      const historyText = safeHistory
        .map((m) => `${m.role === 'user' ? 'User' : 'AI'}: ${redactSensitiveText(m.content.trim())}`)
        .join('\n');

      const safeMessage = redactSensitiveText(message.trim());
      const composedInput = historyText
        ? `Conversation so far:\n${historyText}\n\nLatest user message:\n${safeMessage}`
        : safeMessage;

      const interaction = await ai.interactions.create({
        model: selectedModel,
        input: composedInput,
        system_instruction: systemInstruction,
        tools: WORKSPACE_TOOLS,
        generation_config: {
          thinking_level: selectedMode === 'coach' ? 'medium' : 'low',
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
        model: MODEL_FAST,
      });
    } catch (err) {
      res.status(getErrorStatus(err)).json({ error: formatErrorMessage(err), ...(getErrorCode(err) ? { code: getErrorCode(err) } : {}) });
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
      if (url.length > 2048) {
        tooLarge(res, 'URL');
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
      if (query.length > 300 || (typeof subject === 'string' && subject.length > 100)) {
        tooLarge(res, 'Search query');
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
      res.status(getErrorStatus(err)).json({ error: formatErrorMessage(err), ...(getErrorCode(err) ? { code: getErrorCode(err) } : {}) });
    }
  });

  // 3. YouTube AI Analyzer (URL Context + Google Search + structured study pack)
  app.post('/api/youtube/analyze', async (req: Request, res: Response) => {
    try {
      const { url, title, author, subject, chapter, transcriptOrNotes } = req.body ?? {};
      if (
        (typeof url === 'string' && url.length > 2048) ||
        (typeof transcriptOrNotes === 'string' && transcriptOrNotes.length > 60000) ||
        [title, author, subject, chapter].some(
          (v) => typeof v === 'string' && v.length > 300
        )
      ) {
        tooLarge(res, 'Analysis input');
        return;
      }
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
      res.status(getErrorStatus(err)).json({ error: formatErrorMessage(err), ...(getErrorCode(err) ? { code: getErrorCode(err) } : {}) });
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
      if (text.length > 60000) {
        tooLarge(res, 'Pasted text');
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
      res.status(getErrorStatus(err)).json({ error: formatErrorMessage(err), ...(getErrorCode(err) ? { code: getErrorCode(err) } : {}) });
    }
  });

  // 5. Smart AI Importer: extract full execution plans (meta, budget, recharge dates, habits, chapters w/ units, weekly roadmap, dated tasks, goals & milestones)
  app.post('/api/ai/import-plan', async (req: Request, res: Response) => {
    try {
      const { text, defaultSubjects, todayDate } = req.body ?? {};
      if (typeof text !== 'string' || text.trim().length < 5) {
        res.status(400).json({
          error: 'Paste a roadmap, syllabus, monthly plan, or list of daily, weekly, or monthly goals.',
        });
        return;
      }
      if (text.length > 80000) {
        tooLarge(res, 'Plan text');
        return;
      }

      const safeText = text.trim().slice(0, 28000);
      const subjectsHint = Array.isArray(defaultSubjects)
        ? defaultSubjects.filter((s): s is string => typeof s === 'string').slice(0, 20).join(', ')
        : '';
      const dateHint =
        typeof todayDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(todayDate)
          ? todayDate
          : new Date().toISOString().slice(0, 10);

      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: MODEL_FAST,
        input: [
          `Today's date: ${dateHint}`,
          subjectsHint ? `Existing workspace subjects/categories: ${subjectsHint}` : '',
          `Parse the user's execution plan, syllabus, or goal list below into complete structured workspace JSON.`,
          `Rules:`,
          `- planMeta: extract monthLabel, startDate, endDate (YYYY-MM-DD), goal, source, paceRule, motto, dailyStudyHours, rechargeDayHours, greenZoneMin, and activeHabitBoxes if mentioned. Omit missing fields.`,
          `- budgetPlan: extract regularDays, regularHours, rechargeDays, rechargeHours, plannedHours, bufferHours, coreHours, bonusHours if an hour budget is present.`,
          `- rechargeDates: extract any protected rest/recharge/reset dates as YYYY-MM-DD strings.`,
          `- habits: extract numbered or listed daily habits (label + optional short detail).`,
          `- chapters: extract syllabus/roadmap items. Set planGroup to "core" (finish completely), "recap" (selected/recap only), "oneshot" (one-shot/revision videos), or "deferred" (later/phase 3/0h now). Extract totalUnits (lecture/module count), plannedHours, weekTag (e.g. "W1", "W2–W3"), and targetWindow (e.g. "Aug", "Late May"). Set status to "Done" only if explicitly marked done.`,
          `- weeklyPlans: extract weekly roadmap chunks (label like "W1" or "D29–31", startDate, endDate, targetHours, habitTarget, summary).`,
          `- scheduledTasks: extract day-by-day dated tasks split by slot (e.g. "AM", "PM", "Eve"). Convert dates using the plan's month/year. Mark done: true only if explicitly marked Done. Mark isRest: true if a slot is explicitly OFF/rest.`,
          `- goals: extract daily/weekly/monthly goals not already modeled as chapters or single-day tasks.`,
          `- milestones: extract dated exams, mock tests, pass gates, or checkpoints.`,
          `- Do not invent filler items. Stay faithful to the user's input.`,
          `User Input:\n${safeText}`,
        ]
          .filter(Boolean)
          .join('\n\n'),
        system_instruction:
          'You convert raw monthly/weekly/daily plans, syllabi, habit rules, and sprint schedules into clean, accurate structured JSON for Productive Registry. Never fabricate items that are not in the text.',
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              summary: { type: 'string' },
              planMeta: {
                type: 'object',
                properties: {
                  monthLabel: { type: 'string' },
                  startDate: { type: 'string' },
                  endDate: { type: 'string' },
                  goal: { type: 'string' },
                  source: { type: 'string' },
                  paceRule: { type: 'string' },
                  motto: { type: 'string' },
                  dailyStudyHours: { type: 'number' },
                  rechargeDayHours: { type: 'number' },
                  greenZoneMin: { type: 'integer' },
                  activeHabitBoxes: { type: 'integer' },
                },
              },
              budgetPlan: {
                type: 'object',
                properties: {
                  regularDays: { type: 'integer' },
                  regularHours: { type: 'number' },
                  rechargeDays: { type: 'integer' },
                  rechargeHours: { type: 'number' },
                  plannedHours: { type: 'number' },
                  bufferHours: { type: 'number' },
                  coreHours: { type: 'number' },
                  bonusHours: { type: 'number' },
                },
              },
              rechargeDates: {
                type: 'array',
                items: { type: 'string' },
              },
              habits: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    label: { type: 'string' },
                    detail: { type: 'string' },
                  },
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
                    classLevel: { type: 'integer', enum: [11, 12] },
                    status: {
                      type: 'string',
                      enum: ['Done', 'Needs Practice', 'Priority Pending', 'Backlog'],
                    },
                    planGroup: {
                      type: 'string',
                      enum: ['core', 'recap', 'oneshot', 'deferred'],
                    },
                    totalUnits: { type: 'integer' },
                    plannedHours: { type: 'number' },
                    weekTag: { type: 'string' },
                    targetWindow: { type: 'string' },
                    isBridge: { type: 'boolean' },
                    highRoi: { type: 'boolean' },
                    notes: { type: 'string' },
                  },
                  required: ['title', 'subject', 'status'],
                },
              },
              weeklyPlans: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    label: { type: 'string' },
                    startDate: { type: 'string' },
                    endDate: { type: 'string' },
                    targetHours: { type: 'number' },
                    habitTarget: { type: 'integer' },
                    summary: { type: 'string' },
                  },
                  required: ['label', 'summary'],
                },
              },
              scheduledTasks: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    date: { type: 'string' },
                    slot: { type: 'string' },
                    title: { type: 'string' },
                    hours: { type: 'number' },
                    done: { type: 'boolean' },
                    isRest: { type: 'boolean' },
                  },
                  required: ['date', 'slot', 'title'],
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
                    dueDate: { type: 'string' },
                    targetValue: { type: 'number' },
                    unit: { type: 'string' },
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
      });

      const isDate = (v: unknown): v is string =>
        typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
      const posNum = (v: unknown, max = 5000): number | undefined =>
        typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? v : undefined;

      const parsed = safeJsonParse<Record<string, unknown>>(interaction.output_text, {});

      const fallbackSubject =
        Array.isArray(defaultSubjects) && typeof defaultSubjects[0] === 'string'
          ? defaultSubjects[0]
          : 'General';

      const rawMeta = parsed.planMeta && typeof parsed.planMeta === 'object'
        ? (parsed.planMeta as Record<string, unknown>)
        : null;
      const planMeta = rawMeta
        ? {
            monthLabel: typeof rawMeta.monthLabel === 'string' && rawMeta.monthLabel.trim() ? rawMeta.monthLabel.trim().slice(0, 80) : undefined,
            startDate: isDate(rawMeta.startDate) ? rawMeta.startDate : undefined,
            endDate: isDate(rawMeta.endDate) ? rawMeta.endDate : undefined,
            goal: typeof rawMeta.goal === 'string' && rawMeta.goal.trim() ? rawMeta.goal.trim().slice(0, 180) : undefined,
            source: typeof rawMeta.source === 'string' && rawMeta.source.trim() ? rawMeta.source.trim().slice(0, 160) : undefined,
            paceRule: typeof rawMeta.paceRule === 'string' && rawMeta.paceRule.trim() ? rawMeta.paceRule.trim().slice(0, 140) : undefined,
            motto: typeof rawMeta.motto === 'string' && rawMeta.motto.trim() ? rawMeta.motto.trim().slice(0, 140) : undefined,
            dailyStudyHours: posNum(rawMeta.dailyStudyHours, 24),
            rechargeDayHours: posNum(rawMeta.rechargeDayHours, 24),
            greenZoneMin: posNum(rawMeta.greenZoneMin, 50) !== undefined ? Math.round(posNum(rawMeta.greenZoneMin, 50)!) : undefined,
            activeHabitBoxes: posNum(rawMeta.activeHabitBoxes, 5000) !== undefined ? Math.round(posNum(rawMeta.activeHabitBoxes, 5000)!) : undefined,
          }
        : undefined;
      const hasMeta = Boolean(
        planMeta && Object.values(planMeta).some((v) => v !== undefined)
      );

      const rawBudget = parsed.budgetPlan && typeof parsed.budgetPlan === 'object'
        ? (parsed.budgetPlan as Record<string, unknown>)
        : null;
      const budgetPlan =
        rawBudget && posNum(rawBudget.plannedHours, 5000) !== undefined
          ? {
              regularDays: Math.round(posNum(rawBudget.regularDays, 366) ?? 0),
              regularHours: posNum(rawBudget.regularHours, 24) ?? 0,
              rechargeDays: Math.round(posNum(rawBudget.rechargeDays, 366) ?? 0),
              rechargeHours: posNum(rawBudget.rechargeHours, 24) ?? 0,
              plannedHours: posNum(rawBudget.plannedHours, 5000) ?? 0,
              bufferHours: posNum(rawBudget.bufferHours, 5000) ?? 0,
              coreHours: posNum(rawBudget.coreHours, 5000),
              bonusHours: posNum(rawBudget.bonusHours, 5000),
            }
          : undefined;

      const rechargeDates = Array.isArray(parsed.rechargeDates)
        ? Array.from(new Set(parsed.rechargeDates.filter(isDate))).sort().slice(0, 31)
        : [];

      const habits = (Array.isArray(parsed.habits) ? parsed.habits : [])
        .filter((h): h is Record<string, unknown> => Boolean(h) && typeof h === 'object' && typeof (h as Record<string, unknown>).label === 'string')
        .slice(0, 20)
        .map((h) => ({
          label: String(h.label).trim().slice(0, 60),
          detail: typeof h.detail === 'string' && h.detail.trim() ? h.detail.trim().slice(0, 100) : undefined,
        }))
        .filter((h) => h.label.length > 0);

      const validStatuses = new Set(['Done', 'Needs Practice', 'Priority Pending', 'Backlog']);
      const validPlanGroups = new Set(['core', 'recap', 'oneshot', 'deferred']);
      const chapters = (Array.isArray(parsed.chapters) ? parsed.chapters : [])
        .filter((c): c is Record<string, unknown> => Boolean(c) && typeof c === 'object' && typeof (c as Record<string, unknown>).title === 'string')
        .slice(0, 50)
        .map((c) => {
          const units = posNum(c.totalUnits, 500);
          return {
            title: String(c.title).trim().slice(0, 140),
            subject:
              typeof c.subject === 'string' && c.subject.trim()
                ? c.subject.trim().slice(0, 60)
                : fallbackSubject,
            classLevel: Number(c.classLevel) === 11 ? (11 as const) : (12 as const),
            status:
              typeof c.status === 'string' && validStatuses.has(c.status)
                ? (c.status as 'Done' | 'Needs Practice' | 'Priority Pending' | 'Backlog')
                : ('Priority Pending' as const),
            planGroup:
              typeof c.planGroup === 'string' && validPlanGroups.has(c.planGroup)
                ? (c.planGroup as 'core' | 'recap' | 'oneshot' | 'deferred')
                : undefined,
            totalUnits: units !== undefined && units >= 1 ? Math.round(units) : undefined,
            completedUnits: c.status === 'Done' && units !== undefined ? Math.round(units) : 0,
            plannedHours: posNum(c.plannedHours, 500),
            weekTag: typeof c.weekTag === 'string' && c.weekTag.trim() ? c.weekTag.trim().slice(0, 32) : undefined,
            targetWindow: typeof c.targetWindow === 'string' && c.targetWindow.trim() ? c.targetWindow.trim().slice(0, 40) : undefined,
            isBridge: Boolean(c.isBridge),
            highRoi: Boolean(c.highRoi),
            notes: typeof c.notes === 'string' && c.notes.trim() ? c.notes.trim().slice(0, 240) : undefined,
          };
        })
        .filter((c) => c.title.length > 0);

      const weeklyPlans = (Array.isArray(parsed.weeklyPlans) ? parsed.weeklyPlans : [])
        .filter((w): w is Record<string, unknown> => Boolean(w) && typeof w === 'object' && typeof (w as Record<string, unknown>).label === 'string')
        .slice(0, 16)
        .map((w) => ({
          label: String(w.label).trim().slice(0, 40),
          startDate: isDate(w.startDate) ? w.startDate : undefined,
          endDate: isDate(w.endDate) ? w.endDate : undefined,
          targetHours: posNum(w.targetHours, 200),
          habitTarget: posNum(w.habitTarget, 500) !== undefined ? Math.round(posNum(w.habitTarget, 500)!) : undefined,
          summary: typeof w.summary === 'string' ? w.summary.trim().slice(0, 260) : '',
          done: false,
        }))
        .filter((w) => w.label.length > 0);

      const scheduledTasks = (Array.isArray(parsed.scheduledTasks) ? parsed.scheduledTasks : [])
        .filter((t): t is Record<string, unknown> => Boolean(t) && typeof t === 'object' && isDate((t as Record<string, unknown>).date) && typeof (t as Record<string, unknown>).title === 'string')
        .slice(0, 100)
        .map((t) => ({
          date: t.date as string,
          slot: typeof t.slot === 'string' && t.slot.trim() ? t.slot.trim().slice(0, 24) : 'Task',
          title: String(t.title).trim().slice(0, 180),
          hours: posNum(t.hours, 24),
          done: Boolean(t.done),
          isRest: Boolean(t.isRest),
        }))
        .filter((t) => t.title.length > 0);

      const validHorizons = new Set(['daily', 'weekly', 'monthly']);
      const goals = (Array.isArray(parsed.goals) ? parsed.goals : [])
        .filter((g): g is Record<string, unknown> => Boolean(g) && typeof g === 'object' && typeof (g as Record<string, unknown>).title === 'string')
        .slice(0, 30)
        .map((g) => ({
          horizon:
            typeof g.horizon === 'string' && validHorizons.has(g.horizon)
              ? (g.horizon as 'daily' | 'weekly' | 'monthly')
              : ('daily' as const),
          title: String(g.title).trim().slice(0, 160),
          subject:
            typeof g.subject === 'string' && g.subject.trim()
              ? g.subject.trim().slice(0, 60)
              : undefined,
          dueDate: isDate(g.dueDate) ? g.dueDate : undefined,
          targetValue: posNum(g.targetValue, 10000),
          unit:
            typeof g.unit === 'string' && g.unit.trim() ? g.unit.trim().slice(0, 30) : undefined,
        }))
        .filter((g) => g.title.length > 0);

      const milestones = (Array.isArray(parsed.milestones) ? parsed.milestones : [])
        .filter((m): m is Record<string, unknown> => Boolean(m) && typeof m === 'object' && typeof (m as Record<string, unknown>).title === 'string')
        .slice(0, 15)
        .map((m) => ({
          title: String(m.title).trim().slice(0, 140),
          type:
            typeof m.type === 'string' && m.type.trim() ? m.type.trim().slice(0, 40) : 'Checkpoint',
          scope:
            typeof m.scope === 'string' && m.scope.trim()
              ? m.scope.trim().slice(0, 160)
              : 'Selected topics',
          scheduledDate: isDate(m.scheduledDate) ? m.scheduledDate : dateHint,
        }))
        .filter((m) => m.title.length > 0);

      const countsSummary = [
        chapters.length > 0 ? `${chapters.length} roadmap` : null,
        habits.length > 0 ? `${habits.length} habits` : null,
        weeklyPlans.length > 0 ? `${weeklyPlans.length} weeks` : null,
        scheduledTasks.length > 0 ? `${scheduledTasks.length} daily tasks` : null,
        rechargeDates.length > 0 ? `${rechargeDates.length} recharge days` : null,
        goals.length > 0 ? `${goals.length} goals` : null,
        milestones.length > 0 ? `${milestones.length} milestones` : null,
      ].filter(Boolean);

      res.json({
        summary:
          typeof parsed.summary === 'string' && parsed.summary.trim()
            ? parsed.summary.trim()
            : countsSummary.length > 0
              ? `Extracted ${countsSummary.join(', ')}.`
              : 'No structured items found.',
        planMeta: hasMeta ? planMeta : undefined,
        budgetPlan,
        rechargeDates,
        habits,
        chapters,
        weeklyPlans,
        scheduledTasks,
        goals,
        milestones,
      });
    } catch (err) {
      res.status(getErrorStatus(err)).json({ error: formatErrorMessage(err), ...(getErrorCode(err) ? { code: getErrorCode(err) } : {}) });
    }
  });

  // 6. One-Click AI Catch-Up & Pace Assessment
  app.post('/api/ai/catchup', async (req: Request, res: Response) => {
    try {
      const { snapshot } = req.body ?? {};
      if (!snapshot || typeof snapshot !== 'object') {
        res.status(400).json({ error: 'Workspace snapshot is required for catch-up analysis.' });
        return;
      }

      const snapshotJson = JSON.stringify(snapshot);
      if (snapshotJson.length > 64000) {
        tooLarge(res, 'Workspace snapshot');
        return;
      }
      const compactJson = JSON.stringify(sanitizeForProvider(snapshot)).slice(0, 16000);
      const ai = getGeminiClient();

      const interaction = await ai.interactions.create({
        model: MODEL_FAST,
        input: [
          `Analyze this user's minimized workspace summary and give them an honest, calm, crystal-clear catch-up briefing answering two questions:`,
          `1. "Where am I right now?" (summarize progress across roadmap, daily/weekly/monthly goals, focus hours, and streak)`,
          `2. "Am I on the right pace?" (evaluate hours vs targets, remaining priority items, goal completion, and upcoming milestone dates)`,
          `If present in the snapshot, also factor in planMeta, budgetPlan (logged vs planned/available hours & buffer), rechargeDates / isRechargeDayToday (do not penalize protected rest days), habitSummary (active-box score & green zone), weeklyPlans, scheduledTasksToday, and chaptersWithUnits (completedUnits/totalUnits).`,
          `Be encouraging yet truthful — never sugarcoat if behind, and never panic if slightly behind. Reference real numbers and item titles from the data.`,
          `Workspace Summary:\n${compactJson}`,
        ].join('\n\n'),
        system_instruction:
          'You are an executive study & productivity pace coach inside Productive Registry. Deliver sharp, calm, accurate catch-up summaries and pace verdicts strictly grounded in the provided JSON metrics.',
        generation_config: { thinking_level: 'low' },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              paceStatus: {
                type: 'string',
                enum: ['ahead', 'on_track', 'slightly_behind', 'behind'],
              },
              paceLabel: {
                type: 'string',
                description: 'Short 2-3 word label like "On Track", "Ahead of Pace", "Slightly Behind", or "Needs Catch-Up".',
              },
              paceScore: {
                type: 'integer',
                description: '0 to 100 honest pace readiness score based on hours, roadmap progress, goals, and streak.',
              },
              headline: {
                type: 'string',
                description: 'One sharp sentence answering whether they are on pace.',
              },
              whereYouAreNow: {
                type: 'string',
                description: '2-3 crisp sentences summarizing current standing across roadmap, goals, and focus hours.',
              },
              paceReason: {
                type: 'string',
                description: '1-2 sentences explaining the main reason for the pace verdict using real numbers.',
              },
              nextMoves: {
                type: 'array',
                items: { type: 'string' },
                description: '3 concrete, prioritized next actions naming real chapters, blocks, or goals.',
              },
              riskAlerts: {
                type: 'array',
                items: { type: 'string' },
                description: 'Up to 2 watch-outs (upcoming test, open error reviews, overdue goals). Empty array if none.',
              },
            },
            required: [
              'paceStatus',
              'paceLabel',
              'paceScore',
              'headline',
              'whereYouAreNow',
              'paceReason',
              'nextMoves',
              'riskAlerts',
            ],
          },
        },
      });

      const parsed = safeJsonParse<{
        paceStatus?: string;
        paceLabel?: string;
        paceScore?: number;
        headline?: string;
        whereYouAreNow?: string;
        paceReason?: string;
        nextMoves?: string[];
        riskAlerts?: string[];
      }>(interaction.output_text, {});

      const validPace = new Set(['ahead', 'on_track', 'slightly_behind', 'behind']);
      const paceStatus =
        typeof parsed.paceStatus === 'string' && validPace.has(parsed.paceStatus)
          ? (parsed.paceStatus as 'ahead' | 'on_track' | 'slightly_behind' | 'behind')
          : 'on_track';

      const paceLabelMap: Record<string, string> = {
        ahead: 'Ahead of Pace',
        on_track: 'On Track',
        slightly_behind: 'Slightly Behind',
        behind: 'Needs Catch-Up',
      };

      const scoreRaw = Number(parsed.paceScore);
      const paceScore = Number.isFinite(scoreRaw)
        ? Math.max(0, Math.min(100, Math.round(scoreRaw)))
        : 50;

      res.json({
        paceStatus,
        paceLabel:
          typeof parsed.paceLabel === 'string' && parsed.paceLabel.trim()
            ? parsed.paceLabel.trim().slice(0, 32)
            : paceLabelMap[paceStatus],
        paceScore,
        headline:
          typeof parsed.headline === 'string' && parsed.headline.trim()
            ? parsed.headline.trim()
            : 'Catch-up check complete.',
        whereYouAreNow:
          typeof parsed.whereYouAreNow === 'string' && parsed.whereYouAreNow.trim()
            ? parsed.whereYouAreNow.trim()
            : 'Review your active roadmap and remaining goals below.',
        paceReason:
          typeof parsed.paceReason === 'string' && parsed.paceReason.trim()
            ? parsed.paceReason.trim()
            : 'Based on your logged hours, roadmap progress, and goal completion.',
        nextMoves: Array.isArray(parsed.nextMoves)
          ? parsed.nextMoves.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, 4)
          : [],
        riskAlerts: Array.isArray(parsed.riskAlerts)
          ? parsed.riskAlerts.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, 3)
          : [],
      });
    } catch (err) {
      res.status(getErrorStatus(err)).json({ error: formatErrorMessage(err), ...(getErrorCode(err) ? { code: getErrorCode(err) } : {}) });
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

  app.listen(PORT, HOST, () => {
    console.log(`Productive Registry server running at http://${HOST}:${PORT}`);
    if (IS_PROD && process.env.GEMINI_API_KEY?.trim()) {
      console.warn(
        '[security] A server GEMINI_API_KEY is configured. AI endpoints are rate-limited and same-origin checked, but a public deployment must also use platform/auth protection or user BYOK — see SECURITY.md.'
      );
    }
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
