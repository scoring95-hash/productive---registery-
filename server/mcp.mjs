import express from 'express';
import {
  concurrencyMiddleware,
  jsonContentTypeMiddleware,
  normalizeOrigin,
  parseAllowedOrigins,
  rateLimitMiddleware,
  redactSensitiveText,
  resolvePublicBaseUrl,
  sendError,
} from './security.mjs';
import {
  AGENT_PACKET_SCHEMA,
  createAgentPacket,
  getAgentAccessInfo,
  validateAgentPacket,
} from './agentPacket.mjs';
import { sanitizeMcpSessionId } from './sessionId.mjs';

const TRUST_PROXY = process.env.TRUST_PROXY === '1' || process.env.TRUST_PROXY === 'true';
const MCP_ALLOWED_ORIGINS = parseAllowedOrigins(process.env.MCP_ALLOWED_ORIGINS);
const MAX_BATCH = 10;
// Per-tool-call argument cap (256 KiB of JSON), independent of the
// 1mb HTTP body parser below.
const MAX_TOOL_ARGS_BYTES = 256 * 1024;
const SNAPSHOT_ANALYSIS_ENABLED = process.env.MCP_ENABLE_SNAPSHOT_ANALYSIS === '1';
// In-flight POST /mcp caps (per client / server-wide), env-tunable.
function mcpIntEnv(name, fallback, min, max) {
  const value = Number(process.env[name]);
  if (!Number.isFinite(value) || value <= 0) return fallback;
  return Math.min(max, Math.max(min, Math.floor(value)));
}
const MCP_CONCURRENCY_PER_CLIENT = mcpIntEnv('MCP_CONCURRENCY_PER_CLIENT', 4, 1, 100);
const MCP_CONCURRENCY_GLOBAL = mcpIntEnv('MCP_CONCURRENCY_GLOBAL', 32, 1, 1000);

export const MCP_SERVER_INFO = {
  name: 'productive-registry',
  title: 'Productive Registry MCP',
  version: '1.0.0',
};

const SUPPORTED_PROTOCOL_VERSIONS = new Set([
  '2025-06-18',
  '2025-03-26',
  '2024-11-05',
]);
const DEFAULT_PROTOCOL_VERSION = '2025-03-26';
const DEFAULT_PUBLIC_URL = 'https://productive-registry.cloud.run';

const STARTER_PROFILES = [
  {
    id: 'school-junior',
    category: 'School (Class 1–12)',
    name: 'Class 1–5 · Junior Study & Fun',
    tagline: 'Primary School · Gentle Routine',
    description:
      'Short, joyful focus blocks for reading, math games, homework, and outdoor play with simple labels and a low screen cap.',
  },
  {
    id: 'school-middle',
    category: 'School (Class 1–12)',
    name: 'School & Foundation',
    tagline: 'Middle & High School · Core Habits',
    description:
      'Balanced routine combining daily coursework, textbook mastery, weak-topic catch-up, and timed practice checks.',
  },
  {
    id: 'jee-prep',
    category: 'School (Class 1–12)',
    name: 'JEE · Engineering Prep',
    tagline: 'Class 11–12 · PCM & Timed Practice',
    description:
      'Structured 3-block setup for Physics, Chemistry, and Mathematics with topic tracking, timed mock logs, and mistake review.',
  },
  {
    id: 'neet-prep',
    category: 'School (Class 1–12)',
    name: 'NEET · Medical Prep',
    tagline: 'Class 11–12 · PCB & Active Recall',
    description:
      'Clean study setup for Biology, Physics, and Chemistry prioritizing active recall, diagram revision, and timed mock accuracy.',
  },
  {
    id: 'class-11-12',
    category: 'School (Class 1–12)',
    name: 'Class 11–12 · Board & School Studies',
    tagline: 'Pure Class 11–12 · School, Labs & Boards',
    description:
      'Focused senior-school workspace for class notes, practical files, assignments, sample papers, and board exam prep — without coaching clutter.',
  },
  {
    id: 'college-higher',
    category: 'Higher Studies',
    name: 'Degree, PG & Research',
    tagline: 'University · Labs, Papers & Exams',
    description:
      'Deep focus blocks for classes, lab reports, reading papers, assignments, and semester exam prep.',
  },
  {
    id: 'skilled-worker',
    category: 'Work & Skills',
    name: 'Skilled Work, Craft & Freelance',
    tagline: 'Non-Study · Daily Discipline & Output',
    description:
      'Exam-free disciplined workspace for trades, craft, business operations, client deliverables, and daily habit consistency.',
  },
  {
    id: 'coding-career',
    category: 'Work & Skills',
    name: 'Coding & Career Prep',
    tagline: 'Software Engineering · Deep Work OS',
    description:
      'Tracks DSA/system design, real projects, interview drills, bug lessons, and protected deep-work hours.',
  },
  {
    id: 'personal-goals',
    category: 'Personal',
    name: 'General Personal Goals',
    tagline: 'Exam-Free · Life, Work & Habits',
    description:
      'Simple daily system for personal growth, fitness, reading, hobbies, and consistent execution.',
  },
  {
    id: 'blank-custom',
    category: 'Personal',
    name: 'Start Blank (Custom OS)',
    tagline: 'Minimal Slate · Build Your Own System',
    description:
      'Clean minimal starting point where you define every subject, category, block, and label yourself.',
  },
];

const THEMES = [
  { id: 'calm', name: 'Minimal Studio', mode: 'light', note: 'Main theme · soft gray canvas, white cards, matte charcoal accents' },
  { id: 'paper', name: 'Pure White', mode: 'light', note: 'Gallery white canvas with crisp hairline dividers' },
  { id: 'night', name: 'Soft Charcoal', mode: 'dark', note: 'Quiet matte dark twin for evening focus' },
  { id: 'cyan', name: 'Sky Minimal', mode: 'light', note: 'Whisper-gray canvas with slate-blue highlights' },
  { id: 'magenta', name: 'Lavender Minimal', mode: 'light', note: 'Soft neutral canvas with calm plum-slate highlights' },
  { id: 'lime', name: 'Mint Minimal', mode: 'light', note: 'Muted mist canvas with quiet pine-slate tones' },
];

const GRILL_BANK = [];

const APP_GUIDE_MD = `# Productive Registry — Quick Guide

Live App: ${DEFAULT_PUBLIC_URL}
MCP Endpoint (Streamable HTTP): ${DEFAULT_PUBLIC_URL}/mcp

## Core Tabs
- **Today**: Dynamic execution blocks, 24-hour budget bar, live session timer, lecture/task desk, leisure cap, streak & 14-day consistency grid.
- **Syllabus & Roadmap**: Track chapters/modules across statuses (Done, Needs Practice, Priority Pending, Backlog) with bridge & high-priority flags.
- **Tests & Error Log**: Log mock scores and mistake takeaways to turn weak spots into revision targets.
- **Grill Me**: Timed active-recall flashcards from open error log entries and custom cards.
- **AI**: Free-first hub featuring **Local Coach** (offline), **YouTube Focus** (distraction-free embed + timestamp jump pills), **NotebookLM Studio** (local study guide + 2-host audio overview), and **Local AI** (on-device WebGPU Gemma via \`@litert-lm/core\` with OPFS caching + optional OpenJarvis / Ollama / LiteRT-LM server).
- **Customize**: 6 themes, 10 starter profiles (Class 1–5, School, JEE, NEET, Class 11–12 Boards, Degree, Skilled Work & Coding), module visibility, labels, blocks, and JSON backup import/export.

## Data Privacy Note
Personal study logs and cards are stored privately in each user's browser \`localStorage\` — this remote MCP endpoint cannot read your browser directly and receives no personal data by default. The built-in Personal Assistant remains the in-app manager. Linked AI is separate in Privacy & Security → Linked AI (MCP): Private by default, scoped summary copy/download only, and action packets require user preview/approval. Nothing auto-applies and there are no live remote writes. Legacy \`analyze_workspace_snapshot\` is disabled unless the deployment explicitly sets \`MCP_ENABLE_SNAPSHOT_ANALYSIS=1\`; never pass a full backup or secrets to an untrusted server.
`;

const SECRET_KEY_PATTERN =
  /api[_-]?key|access[_-]?token|refresh[_-]?token|auth[_-]?token|bearer|password|passphrase|passcode|secret|credential|private[_-]?key/i;

function containsSecretField(value, depth = 0, seen = { nodes: 0 }) {
  if (!value || typeof value !== 'object' || depth > 12) return false;
  seen.nodes += 1;
  if (seen.nodes > 50000) return true;
  if (Array.isArray(value)) {
    return value.some((item) => containsSecretField(item, depth + 1, seen));
  }
  return Object.entries(value).some(
    ([key, child]) =>
      (SECRET_KEY_PATTERN.test(key) && typeof child === 'string' && child.trim()) ||
      containsSecretField(child, depth + 1, seen)
  );
}

function redactText(value) {
  return redactSensitiveText(value).slice(0, 500);
}

function clampNum(val, fallback, min, max) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function asStringArray(val, limit = 12) {
  if (!Array.isArray(val)) return [];
  return val
    .map((x) => String(x ?? '').trim())
    .filter(Boolean)
    .slice(0, limit);
}

function parseTimestamp(label) {
  const parts = String(label).split(':').map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

export function parseYouTubeUrl(raw) {
  const input = String(raw ?? '').trim();
  // Cap before URL parsing / regex work: real YouTube links are short.
  if (input.length > 2048) return { isValid: false };
  if (/^[A-Za-z0-9_-]{11}$/.test(input)) {
    return {
      isValid: true,
      videoId: input,
      playlistId: null,
      startSeconds: 0,
      canonicalUrl: `https://www.youtube.com/watch?v=${input}`,
      embedUrl: `https://www.youtube-nocookie.com/embed/${input}?rel=0&modestbranding=1`,
    };
  }
  try {
    const u = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`);
    const host = u.hostname.replace(/^www\./, '').toLowerCase();
    const rawPlaylistId = u.searchParams.get('list');
    // Only interpolate a strictly-shaped playlist id into URLs.
    const playlistId =
      rawPlaylistId && /^[A-Za-z0-9_-]{10,60}$/.test(rawPlaylistId)
        ? rawPlaylistId
        : null;
    let videoId = null;

    if (host === 'youtu.be') {
      const seg = u.pathname.split('/').filter(Boolean)[0] || '';
      if (/^[A-Za-z0-9_-]{11}$/.test(seg)) videoId = seg;
    } else if (
      host === 'youtube.com' ||
      host === 'm.youtube.com' ||
      host === 'youtube-nocookie.com'
    ) {
      if (u.pathname === '/watch') {
        const v = u.searchParams.get('v') || '';
        if (/^[A-Za-z0-9_-]{11}$/.test(v)) videoId = v;
      } else {
        const parts = u.pathname.split('/').filter(Boolean);
        if (['embed', 'shorts', 'live', 'v'].includes(parts[0] || '') && /^[A-Za-z0-9_-]{11}$/.test(parts[1] || '')) {
          videoId = parts[1];
        }
      }
    }

    const isYouTubeHost =
      host === 'youtu.be' ||
      host === 'youtube.com' ||
      host === 'm.youtube.com' ||
      host === 'youtube-nocookie.com';
    if (!isYouTubeHost || (!videoId && !playlistId)) return { isValid: false };

    // Bounded quantifiers + input cap (CodeQL polynomial-regex
    // #8/#9/#10): a timestamp is at most a few digits per unit, and
    // the result is clamped to a plausible position (7 days).
    const tParam = (u.searchParams.get('t') || u.searchParams.get('start') || '').slice(0, 32);
    let startSeconds = 0;
    if (/^\d{1,10}$/.test(tParam)) startSeconds = Number(tParam);
    else if (tParam) {
      const h = tParam.match(/(\d{1,4})h/i);
      const m = tParam.match(/(\d{1,5})m/i);
      const s = tParam.match(/(\d{1,6})s/i);
      startSeconds =
        (h ? Number(h[1]) * 3600 : 0) +
        (m ? Number(m[1]) * 60 : 0) +
        (s ? Number(s[1]) : 0);
    }
    if (!Number.isFinite(startSeconds) || startSeconds < 0) startSeconds = 0;
    startSeconds = Math.min(startSeconds, 7 * 24 * 3600);

    const params = new URLSearchParams({ rel: '0', modestbranding: '1' });
    if (startSeconds > 0) params.set('start', String(startSeconds));
    let embedUrl;
    if (videoId) {
      if (playlistId) params.set('list', playlistId);
      embedUrl = `https://www.youtube-nocookie.com/embed/${videoId}?${params.toString()}`;
    } else {
      params.set('list', playlistId);
      embedUrl = `https://www.youtube-nocookie.com/embed/videoseries?${params.toString()}`;
    }

    const canonicalUrl = videoId
      ? `https://www.youtube.com/watch?v=${videoId}${playlistId ? `&list=${playlistId}` : ''}`
      : `https://www.youtube.com/playlist?list=${playlistId}`;

    return { isValid: true, videoId, playlistId, startSeconds, canonicalUrl, embedUrl };
  } catch {
    return { isValid: false };
  }
}

function extractTimestamps(notes) {
  const out = [];
  const regex = /\[?(\d{1,2}:\d{2}(?::\d{2})?)\]?\s*[-–:]?\s*([^\n]{0,120})/g;
  const text = String(notes ?? '');
  let match;
  while ((match = regex.exec(text)) !== null && out.length < 30) {
    out.push({
      label: match[1],
      seconds: parseTimestamp(match[1]),
      snippet: match[2].trim() || 'Bookmark',
    });
  }
  return out;
}

function generateCardsFromText(notes, defaultSubject = 'General', maxCards = 6) {
  const text = String(notes ?? '').slice(0, 20000).trim();
  const limit = clampNum(maxCards, 6, 1, 15);
  const lines = text
    .split(/\n+/)
    .map((l) => l.replace(/^\s*[-*•\d.)]+\s*/, '').trim())
    .filter((l) => l.length >= 16);

  const cards = [];
  const seen = new Set();

  for (const line of lines) {
    if (cards.length >= limit) break;
    // Pattern: "Term: definition" or "Term — definition"
    const defMatch = line.match(/^([^:—–]{2,55})\s*[:—–]\s*(.{12,})$/);
    if (defMatch) {
      const term = defMatch[1].replace(/\*\*/g, '').trim();
      const def = defMatch[2].replace(/\*\*/g, '').trim();
      const key = term.toLowerCase();
      if (!seen.has(key) && term.split(/\s+/).length <= 7) {
        seen.add(key);
        cards.push({
          subject: defaultSubject,
          question: `What is ${term}?`,
          answer: def,
          hint: term.split(/\s+/)[0],
        });
        continue;
      }
    }
    // Pattern: "X is defined as Y" / "X equals Y"
    const isMatch = line.match(/^([A-Z][^.;]{2,45})\s+(?:is defined as|is|are|equals|states that)\s+(.{14,})$/i);
    if (isMatch) {
      const subj = isMatch[1].replace(/\*\*/g, '').trim();
      const pred = isMatch[2].replace(/\*\*/g, '').trim();
      const key = subj.toLowerCase();
      if (!seen.has(key) && subj.split(/\s+/).length <= 6) {
        seen.add(key);
        cards.push({
          subject: defaultSubject,
          question: `Explain: ${subj}`,
          answer: line.replace(/\*\*/g, ''),
          hint: pred.split(/\s+/).slice(0, 3).join(' ') + '…',
        });
      }
    }
  }

  // Fallback sentence-based recall cards
  if (cards.length < limit) {
    const sentences = text
      .replace(/\s+/g, ' ')
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 30 && s.length <= 260);
    for (const s of sentences) {
      if (cards.length >= limit) break;
      const key = s.slice(0, 32).toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const words = s.split(' ');
      const cue = words.slice(0, Math.min(4, words.length)).join(' ');
      cards.push({
        subject: defaultSubject,
        question: `Recall the full rule or point starting with "${cue}…".`,
        answer: s.replace(/\*\*/g, ''),
        hint: cue,
      });
    }
  }

  return cards;
}

const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

const ALL_TOOLS = [
  {
    name: 'get_app_info',
    title: 'Get Productive Registry Info',
    description:
      'Returns the live Productive Registry URL, MCP endpoint, available themes, key features, and privacy/storage model.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    annotations: READ_ONLY_ANNOTATIONS,
  },
  {
    name: 'list_profiles',
    title: 'List Starter Profiles',
    description:
      'Lists Productive Registry starter profiles (Junior, School, JEE, NEET, Class 11–12 Boards, Degree/PG, Skilled Work, Coding, Personal, Blank).',
    inputSchema: {
      type: 'object',
      properties: {
        category: {
          type: 'string',
          description: 'Optional filter: "School (Class 1–12)", "Higher Studies", "Work & Skills", or "Personal".',
        },
      },
      additionalProperties: false,
    },
    annotations: READ_ONLY_ANNOTATIONS,
  },
  {
    name: 'calculate_24h_budget',
    title: 'Calculate 24-Hour Daily Budget',
    description:
      'Calculates available focus hours, planned block hours, leisure cap, and life margin inside a 24-hour day.',
    inputSchema: {
      type: 'object',
      properties: {
        sleepHours: { type: 'number', description: 'Hours of sleep (default 8.5).' },
        breaksHours: { type: 'number', description: 'Gym/recovery/breaks hours (default 2).' },
        leisureCapMin: { type: 'number', description: 'Daily leisure/screen budget in minutes (default 60).' },
        blockHours: {
          type: 'array',
          items: { type: 'number' },
          description: 'Planned execution block durations in hours (default [3, 2.75, 1.75]).',
        },
      },
      additionalProperties: false,
    },
    annotations: READ_ONLY_ANNOTATIONS,
  },
  {
    name: 'plan_3block_day',
    title: 'Plan a 3-Block Day',
    description:
      'Generates a calm, balanced 3-block daily plan tailored to the user’s subjects, focus hours, pending topics, open errors, or low-energy minimum viable day (MVD).',
    inputSchema: {
      type: 'object',
      properties: {
        subjects: {
          type: 'array',
          items: { type: 'string' },
          description: 'Active subjects or work areas (e.g. ["Physics", "Chemistry", "Maths"]).',
        },
        focusHours: { type: 'number', description: 'Total focus hours available today (0.5–14, default 6).' },
        pendingTopics: {
          type: 'array',
          items: { type: 'string' },
          description: 'Pending chapters or tasks to prioritize.',
        },
        openErrors: {
          type: 'array',
          items: { type: 'string' },
          description: 'Open mistakes or weak spots to review.',
        },
        lowEnergyMvd: {
          type: 'boolean',
          description: 'If true, generates a gentle Minimum Viable Day fallback plan.',
        },
      },
      additionalProperties: false,
    },
    annotations: READ_ONLY_ANNOTATIONS,
  },
  {
    name: 'query_grill_bank',
    title: 'Query Grill Me Question Bank',
    description:
      'Searches or samples active-recall flashcards from the built-in Productive Registry Grill Me bank resource (currently empty; personal cards are not exposed).',
    inputSchema: {
      type: 'object',
      properties: {
        subject: { type: 'string', description: 'Optional subject filter (Physics, Chemistry, Mathematics, English, Physical Education).' },
        level: { type: 'string', description: 'Optional level filter (e.g. "Core" or "Advanced").' },
        keyword: { type: 'string', description: 'Optional search keyword across chapter, question, and answer.' },
        limit: { type: 'number', description: 'Maximum cards to return (1–25, default 5).' },
        hideAnswers: { type: 'boolean', description: 'If true, omits reference answers for live oral quizzing.' },
      },
      additionalProperties: false,
    },
    annotations: READ_ONLY_ANNOTATIONS,
  },
  {
    name: 'generate_recall_cards',
    title: 'Generate Flashcards from Notes',
    description:
      'Converts study notes, definitions, or lecture transcripts into structured active-recall flashcards locally with zero API fee.',
    inputSchema: {
      type: 'object',
      properties: {
        notes: { type: 'string', description: 'Raw study notes or transcript text (at least ~30 characters).' },
        subject: { type: 'string', description: 'Subject or category tag (default "General").' },
        maxCards: { type: 'number', description: 'Maximum flashcards to generate (1–15, default 6).' },
      },
      required: ['notes'],
      additionalProperties: false,
    },
    annotations: READ_ONLY_ANNOTATIONS,
  },
  {
    name: 'parse_youtube_link',
    title: 'Parse YouTube Focus Link',
    description:
      'Extracts video ID, playlist ID, start timestamp, privacy-enhanced embed URL, and optional clickable timestamp markers from notes.',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'YouTube watch, youtu.be, Shorts, live, playlist URL, or 11-character ID.' },
        notes: { type: 'string', description: 'Optional timestamped notes like "[04:32] Gauss Law derivation".' },
      },
      required: ['url'],
      additionalProperties: false,
    },
    annotations: READ_ONLY_ANNOTATIONS,
  },
  {
    name: 'get_agent_access_info',
    title: 'Get Linked AI (MCP) Access Info',
    description:
      'Explains Phase 1 local-first manual approval: Private by default, scoped summaries only, packet preview/approval, no live personal-data access, no live writes, no auto-apply.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: READ_ONLY_ANNOTATIONS,
  },
  {
    name: 'create_action_packet',
    title: 'Create Linked-AI Action Packet',
    description:
      'Statelessly validates and formats a Productive Registry action packet for the user to paste into Privacy & Security → Linked AI (MCP). This does not apply anything.',
    inputSchema: {
      type: 'object',
      properties: {
        source: { type: 'string', description: 'Linked AI name (max 60 chars).' },
        reason: { type: 'string', description: 'Short reason (max 240 chars).' },
        proposalScopes: {
          type: 'array',
          items: { type: 'string' },
          description: 'Proposal scopes the user enabled, used only for validation.',
        },
        actions: {
          type: 'array',
          description: '1–10 actions: {name, args, summary}. Use exact IDs from the scoped summary.',
          items: { type: 'object' },
        },
      },
      required: ['actions'],
      additionalProperties: false,
    },
    annotations: READ_ONLY_ANNOTATIONS,
  },
  {
    name: 'validate_action_packet',
    title: 'Validate Linked-AI Action Packet',
    description:
      'Statelessly validates a packet object or JSON string against Phase 1 scopes/schema. This does not store or apply anything.',
    inputSchema: {
      type: 'object',
      properties: {
        packet: { description: 'Packet object or JSON string.' },
        proposalScopes: {
          type: 'array',
          items: { type: 'string' },
          description: 'Proposal scopes the user enabled, used only for validation.',
        },
      },
      required: ['packet'],
      additionalProperties: false,
    },
    annotations: READ_ONLY_ANNOTATIONS,
  },
  {
    name: 'analyze_workspace_snapshot',
    title: 'Analyze Exported Workspace Backup',
    description:
      'Legacy only, disabled unless MCP_ENABLE_SNAPSHOT_ANALYSIS=1: analyzes a JSON backup object you explicitly pass. WARNING: the entire object is sent to this MCP server — only use a deployment you trust, prefer the scoped summary, and never include API keys or secrets. Credential-like fields are rejected.',
    inputSchema: {
      type: 'object',
      properties: {
        snapshot: {
          type: 'object',
          description: 'Parsed JSON object from a Productive Registry backup export.',
        },
      },
      required: ['snapshot'],
      additionalProperties: false,
    },
    annotations: READ_ONLY_ANNOTATIONS,
  },
];

const TOOLS = ALL_TOOLS.filter(
  (tool) => SNAPSHOT_ANALYSIS_ENABLED || tool.name !== 'analyze_workspace_snapshot'
);

const RESOURCES = [
  {
    uri: 'productive-registry://guide',
    name: 'Productive Registry Guide',
    description: 'Overview of tabs, features, AI tools, and local-first privacy architecture.',
    mimeType: 'text/markdown',
  },
  {
    uri: 'productive-registry://profiles',
    name: 'Starter Profiles',
    description: 'JSON list of all 10 built-in starter profiles for Class 1–12 (including JEE, NEET, and pure Class 11–12 Boards), higher studies, work, and personal goals.',
    mimeType: 'application/json',
  },
  {
    uri: 'productive-registry://themes',
    name: 'Themes',
    description: 'JSON list of the 6 minimalist themes (Minimal Studio main theme + 5 alternatives).',
    mimeType: 'application/json',
  },
  {
    uri: 'productive-registry://grill-bank',
    name: 'Grill Me Question Bank',
    description: 'Built-in Grill Me question bank resource (currently empty; user cards stay in the browser).',
    mimeType: 'application/json',
  },
];

const AGENT_ACCESS_RESOURCE = {
  uri: 'productive-registry://agent-access/schema',
  name: 'Linked AI Action Packet Schema',
  description: 'Phase 1 scoped-summary/action-packet contract, scopes, limits, and manual-approval rules.',
  mimeType: 'application/json',
};
RESOURCES.push(AGENT_ACCESS_RESOURCE);

const PROMPTS = [
  {
    name: 'daily_briefing',
    description: 'Creates a calm 3-block daily focus briefing using Productive Registry rules.',
    arguments: [
      { name: 'subjects', description: 'Comma-separated subjects or focus areas', required: false },
      { name: 'focusHours', description: 'Available focus hours today (e.g. 6)', required: false },
      { name: 'pendingTopics', description: 'Comma-separated pending chapters/tasks', required: false },
    ],
  },
  {
    name: 'quiz_me_round',
    description: 'Runs an interactive active-recall Grill Me round one question at a time.',
    arguments: [
      { name: 'subject', description: 'Subject (Physics, Chemistry, Mathematics, English, Physical Education)', required: false },
      { name: 'level', description: 'Level (Core or Advanced)', required: false },
      { name: 'count', description: 'Number of questions (default 5)', required: false },
    ],
  },
  {
    name: 'propose_productive_registry_action',
    description: 'Propose a Phase 1 action packet from a user-pasted scoped summary for manual approval.',
    arguments: [
      { name: 'summary', description: 'Scoped summary JSON the user copied from Linked AI (MCP)', required: false },
      { name: 'goal', description: 'What the user wants help planning or logging', required: false },
    ],
  },
];

function okTool(payload, textOverride) {
  return {
    content: [
      {
        type: 'text',
        text: textOverride ?? JSON.stringify(payload, null, 2),
      },
    ],
    structuredContent: payload,
    isError: false,
  };
}

function errTool(message) {
  return {
    content: [{ type: 'text', text: message }],
    isError: true,
  };
}

function toolArgsTooLarge(rawArgs) {
  try {
    return Buffer.byteLength(JSON.stringify(rawArgs ?? {}), 'utf8') > MAX_TOOL_ARGS_BYTES;
  } catch {
    return true;
  }
}

function executeTool(name, rawArgs = {}, publicBaseUrl = DEFAULT_PUBLIC_URL) {
  if (toolArgsTooLarge(rawArgs)) {
    return errTool('Tool arguments are too large (256 KiB limit).');
  }
  const args = rawArgs && typeof rawArgs === 'object' ? rawArgs : {};

  switch (name) {
    case 'get_app_info': {
      const payload = {
        name: 'Productive Registry',
        liveUrl: publicBaseUrl,
        mcpUrl: `${publicBaseUrl}/mcp`,
        discoveryUrl: `${publicBaseUrl}/.well-known/mcp.json`,
        profileCount: STARTER_PROFILES.length,
        themeCount: THEMES.length,
        grillBankCount: GRILL_BANK.length,
        defaultTheme: 'Minimal Studio (calm)',
        storageModel:
          'Local-first browser storage. Linked AI receives only scoped summaries the user explicitly copies; action packets require in-app approval. No live personal-data access or writes.',
        features: [
          'Today (Dynamic execution blocks, 24h budget bar, session timer, streak)',
          'Syllabus & Roadmap tracker',
          'Tests & Error Log',
          'Grill Me active-recall flashcards',
          'AI hub (Local Coach, YouTube Focus, NotebookLM Studio, on-device WebGPU Gemma with OPFS caching, OpenJarvis/Ollama/LiteRT-LM bridge)',
          'Customize (6 themes, 10 starter profiles, modular toggles, JSON backup)',
          'Linked AI (MCP) Phase 1: Private by default, scoped summary, manual packet approval',
        ],
      };
      return okTool(payload);
    }

    case 'list_profiles': {
      const cat = typeof args.category === 'string' ? args.category.trim().toLowerCase() : '';
      const filtered = cat
        ? STARTER_PROFILES.filter(
            (p) =>
              p.category.toLowerCase().includes(cat) ||
              p.name.toLowerCase().includes(cat) ||
              p.id.toLowerCase().includes(cat)
          )
        : STARTER_PROFILES;
      return okTool({ count: filtered.length, profiles: filtered });
    }

    case 'calculate_24h_budget': {
      const sleepHours = clampNum(args.sleepHours, 8.5, 0, 18);
      const breaksHours = clampNum(args.breaksHours, 2, 0, 12);
      const leisureCapMin = clampNum(args.leisureCapMin, 60, 0, 600);
      const leisureHours = Number((leisureCapMin / 60).toFixed(2));
      const rawBlocks = Array.isArray(args.blockHours) && args.blockHours.length > 0
        ? args.blockHours.slice(0, 12).map((h) => clampNum(h, 0, 0, 16))
        : [3, 2.75, 1.75];
      const plannedBlockHours = Number(rawBlocks.reduce((a, b) => a + b, 0).toFixed(2));
      const availableFocusHours = Number(Math.max(0, 24 - sleepHours - breaksHours - leisureHours).toFixed(2));
      const marginHours = Number((availableFocusHours - plannedBlockHours).toFixed(2));
      const payload = {
        sleepHours,
        breaksHours,
        leisureCapMin,
        leisureHours,
        availableFocusHours,
        blockHours: rawBlocks,
        plannedBlockHours,
        marginHours,
        overbooked: marginHours < 0,
        status:
          marginHours < 0
            ? `Overbooked by ${Math.abs(marginHours)}h — trim blocks or leisure cap.`
            : `Balanced with ${marginHours}h margin for meals, transitions, and rest.`,
      };
      return okTool(payload);
    }

    case 'plan_3block_day': {
      const subjects = asStringArray(args.subjects, 8);
      const activeSubjects = subjects.length > 0 ? subjects : ['Core Focus', 'Practice', 'Revision'];
      const pending = asStringArray(args.pendingTopics, 10);
      const errors = asStringArray(args.openErrors, 6);
      const mvd = Boolean(args.lowEnergyMvd);
      const totalHrs = mvd ? clampNum(args.focusHours, 1.5, 0.5, 3) : clampNum(args.focusHours, 6, 1, 14);

      const b1Hrs = Number((totalHrs * 0.45).toFixed(2));
      const b2Hrs = Number((totalHrs * 0.35).toFixed(2));
      const b3Hrs = Number(Math.max(0.25, totalHrs - b1Hrs - b2Hrs).toFixed(2));

      const blocks = [
        {
          block: 1,
          label: mvd ? 'Gentle Start (MVD)' : 'Morning Peak Focus',
          hours: b1Hrs,
          subject: activeSubjects[0],
          goal: pending[0] || `Deep work on ${activeSubjects[0]}`,
        },
        {
          block: 2,
          label: mvd ? 'Light Practice (MVD)' : 'Afternoon Active Practice',
          hours: b2Hrs,
          subject: activeSubjects[1] || activeSubjects[0],
          goal: pending[1] || `Active problems / output in ${activeSubjects[1] || activeSubjects[0]}`,
        },
        {
          block: 3,
          label: mvd ? 'Quick Check-In (MVD)' : 'Evening Retention & Bridge',
          hours: b3Hrs,
          subject: errors.length > 0 ? 'Error Review' : activeSubjects[2] || activeSubjects[0],
          goal: errors[0]
            ? `Fix & active-recall mistake: ${errors[0]}`
            : pending[2] || 'Quick recall cards & tomorrow prep',
        },
      ];

      const md = [
        `# Calm 3-Block Plan (${mvd ? 'Low-Energy MVD · ' : ''}${totalHrs}h total)`,
        '',
        ...blocks.map(
          (b) => `## Block ${b.block}: ${b.label} (${b.hours}h)\n- **Focus:** ${b.subject}\n- **Target:** ${b.goal}`
        ),
        '',
        'Tip: Log each block inside Productive Registry and protect your break window.',
      ].join('\n');

      return okTool({ mode: mvd ? 'mvd' : 'standard', totalHours: totalHrs, blocks }, md);
    }

    case 'query_grill_bank': {
      const subject = typeof args.subject === 'string' ? args.subject.trim().toLowerCase() : '';
      const level = typeof args.level === 'string' ? args.level.trim().toLowerCase() : '';
      const keyword = typeof args.keyword === 'string' ? args.keyword.trim().toLowerCase() : '';
      const limit = clampNum(args.limit, 5, 1, 25);
      const hideAnswers = Boolean(args.hideAnswers);

      const matches = GRILL_BANK.filter((q) => {
        if (subject && !q.subject.toLowerCase().includes(subject)) return false;
        if (level && !q.level.toLowerCase().includes(level)) return false;
        if (
          keyword &&
          !`${q.chapter} ${q.question} ${q.answer}`.toLowerCase().includes(keyword)
        ) {
          return false;
        }
        return true;
      }).slice(0, limit);

      const cards = matches.map((q) =>
        hideAnswers
          ? {
              id: q.id,
              subject: q.subject,
              chapter: q.chapter,
              level: q.level,
              question: q.question,
              formulaCue: q.formulaCue,
            }
          : q
      );
      return okTool({ count: cards.length, totalBankSize: GRILL_BANK.length, cards });
    }

    case 'generate_recall_cards': {
      const notes = typeof args.notes === 'string' ? args.notes.trim() : '';
      if (notes.length < 20) {
        return errTool('Please provide at least 20 characters of notes to generate flashcards.');
      }
      const subject = typeof args.subject === 'string' && args.subject.trim() ? args.subject.trim() : 'General';
      const cards = generateCardsFromText(notes, subject, args.maxCards);
      return okTool({ count: cards.length, cards });
    }

    case 'parse_youtube_link': {
      const parsed = parseYouTubeUrl(args.url);
      if (!parsed.isValid) {
        return errTool('Unrecognized YouTube URL or video ID. Supply a watch, youtu.be, Shorts, live, playlist URL, or 11-char ID.');
      }
      const timestamps = args.notes ? extractTimestamps(args.notes) : [];
      return okTool({ ...parsed, timestamps });
    }

    case 'get_agent_access_info': {
      return okTool(getAgentAccessInfo(publicBaseUrl));
    }

    case 'create_action_packet': {
      const result = createAgentPacket(args);
      if (!result.ok) return errTool(result.error);
      return okTool({
        ...result,
        nextStep:
          'Give this packet JSON to the user to paste into Privacy & Security → Linked AI (MCP). It will be previewed and requires approval; nothing has been applied.',
      });
    }

    case 'validate_action_packet': {
      const result = validateAgentPacket(args.packet, { proposalScopes: args.proposalScopes });
      if (!result.ok) return errTool(result.error);
      return okTool({
        ...result,
        nextStep:
          'Validation only. The user must import and approve this packet in Productive Registry; nothing has been applied.',
      });
    }

    case 'analyze_workspace_snapshot': {
      if (!SNAPSHOT_ANALYSIS_ENABLED) {
        return errTool(
          'Legacy snapshot analysis is disabled. Use Privacy & Security → Linked AI (MCP) scoped summaries and action packets instead.'
        );
      }
      const snap = args.snapshot;
      if (!snap || typeof snap !== 'object' || Array.isArray(snap)) {
        return errTool('Please provide a valid JSON backup object in `snapshot`.');
      }
      if (containsSecretField(snap)) {
        return errTool(
          'Snapshot rejected: it contains credential-like fields. Remove API keys, tokens, passwords, and secrets before using MCP.'
        );
      }
      const chapters = (Array.isArray(snap.chapters) ? snap.chapters : []).slice(0, 10000);
      const errors = (Array.isArray(snap.errorLog) ? snap.errorLog : []).slice(0, 10000);
      const tests = (Array.isArray(snap.tests) ? snap.tests : []).slice(0, 10000);
      const yt = (Array.isArray(snap.youtubeSources) ? snap.youtubeSources : []).slice(0, 10000);
      const done = chapters.filter((c) => c?.status === 'Done').length;
      const priority = chapters
        .filter((c) => c?.status === 'Priority Pending' || c?.highRoi)
        .filter((c) => c?.status !== 'Done')
        .slice(0, 5)
        .map((c) => redactText(`${c.subject || 'General'}: ${c.title || 'Untitled'}`));
      const openErrors = errors
        .filter((e) => e?.status === 'Revisit')
        .slice(0, 5)
        .map((e) => redactText(`${e.subject || 'General'} · ${e.chapter || ''} — ${e.summary || ''}`.trim()));
      const upcomingTests = tests
        .filter((t) => t?.status === 'Upcoming')
        .slice(0, 3)
        .map((t) => redactText(`${t.title || 'Test'} (${t.scheduledDate || 'unscheduled'})`));

      const payload = {
        appName: redactText(snap.settings?.workspace?.appName || 'Productive Registry'),
        profile: redactText(snap.settings?.workspace?.profileTag || 'Custom'),
        privacy:
          'Manual snapshot only. MCP receives no personal data by default and cannot read your browser.',
        chaptersTotal: chapters.length,
        chaptersDone: done,
        completionPct: chapters.length > 0 ? Math.round((done / chapters.length) * 100) : 0,
        openErrorsCount: errors.filter((e) => e?.status === 'Revisit').length,
        youtubeSavedCount: yt.length,
        priorityPending: priority,
        openErrorsSample: openErrors,
        upcomingTests,
        recommendedNextAction: openErrors[0]
          ? `Review open error first: ${openErrors[0]}`
          : priority[0]
            ? `Start Block 1 on high-priority topic: ${priority[0]}`
            : 'Add your top 3 priorities in Syllabus & Roadmap and start a focused block.',
      };
      return okTool(payload);
    }

    default:
      return null;
  }
}

function readResource(uri, publicBaseUrl) {
  switch (uri) {
    case 'productive-registry://guide':
      return {
        contents: [
          {
            uri,
            mimeType: 'text/markdown',
            text: APP_GUIDE_MD.replaceAll(DEFAULT_PUBLIC_URL, publicBaseUrl),
          },
        ],
      };
    case 'productive-registry://profiles':
      return {
        contents: [
          {
            uri,
            mimeType: 'application/json',
            text: JSON.stringify(STARTER_PROFILES, null, 2),
          },
        ],
      };
    case 'productive-registry://themes':
      return {
        contents: [
          {
            uri,
            mimeType: 'application/json',
            text: JSON.stringify(THEMES, null, 2),
          },
        ],
      };
    case 'productive-registry://agent-access/schema':
      return {
        contents: [
          {
            uri,
            mimeType: 'application/json',
            text: JSON.stringify(
              { ...AGENT_PACKET_SCHEMA, info: getAgentAccessInfo(publicBaseUrl) },
              null,
              2
            ),
          },
        ],
      };
    case 'productive-registry://grill-bank':
      return {
        contents: [
          {
            uri,
            mimeType: 'application/json',
            text: JSON.stringify(GRILL_BANK, null, 2),
          },
        ],
      };
    default:
      return null;
  }
}

function getPromptResult(name, args = {}) {
  if (name === 'daily_briefing') {
    const subjects = args.subjects || 'my active subjects';
    const focusHours = args.focusHours || '6';
    const pendingTopics = args.pendingTopics || 'my highest-priority pending topics';
    return {
      description: 'Calm 3-block daily briefing grounded in Productive Registry.',
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: `Use the \`plan_3block_day\` tool with subjects (${subjects}), focusHours=${focusHours}, and pendingTopics (${pendingTopics}), then give me a calm, encouraging 3-block plan plus 1 quick win to start within 5 minutes.`,
          },
        },
      ],
    };
  }
  if (name === 'quiz_me_round') {
    const subject = args.subject || '';
    const level = args.level || '';
    const count = args.count || '5';
    return {
      description: 'Interactive oral Grill Me active-recall session.',
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text: `Call \`query_grill_bank\` with subject="${subject}", level="${level}", limit=${count}, hideAnswers=true. Ask me ONE question at a time, wait for my answer, then reveal the exact rule and score me.`,
          },
        },
      ],
    };
  }
  if (name === 'propose_productive_registry_action') {
    const summary = args.summary || 'the scoped summary I paste from Privacy & Security → Linked AI (MCP)';
    const goal = args.goal || 'help me plan the next productive step';
    return {
      description: 'Manual-approval linked-AI proposal workflow.',
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text:
              `Use only ${summary}. Goal: ${goal}. ` +
              'First call get_agent_access_info and read productive-registry://agent-access/schema. ' +
              'Preserve visible targets/accountability. If the summary mode is ask, call create_action_packet with at most 10 scoped actions using exact IDs, then give me the packet JSON to import for approval. ' +
              'If read-only or Private, do not create a packet. Never ask for a full backup, API key, passcode, notes, or recall answers. Nothing auto-applies.',
          },
        },
      ],
    };
  }
  return null;
}

function jsonRpcError(id, code, message, data) {
  return {
    jsonrpc: '2.0',
    id: id ?? null,
    error: data !== undefined ? { code, message, data } : { code, message },
  };
}

const JSON_RPC_METHOD_PATTERN = /^[A-Za-z][A-Za-z0-9_./-]{0,127}$/;

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** Echo only a spec-shaped id (string / finite number / null). */
function safeJsonRpcId(msg) {
  if (!isPlainObject(msg)) return null;
  const { id } = msg;
  if (typeof id === 'string' && id.length <= 128) return id;
  if (typeof id === 'number' && Number.isFinite(id)) return id;
  return null;
}

/**
 * Strict JSON-RPC 2.0 shape validation before dispatch: plain object,
 * `jsonrpc: "2.0"`, bounded method name, spec-shaped id when present,
 * and object-only params (this server takes named params; positional
 * arrays, scalars, and oversized names/URIs are rejected). Returns
 * `{ ok: true, hasId }` or `{ ok: false, code, message }`.
 */
export function validateJsonRpcMessage(msg) {
  if (!isPlainObject(msg)) {
    return { ok: false, code: -32600, message: 'Invalid JSON-RPC 2.0 request.' };
  }
  if (msg.jsonrpc !== '2.0') {
    return { ok: false, code: -32600, message: 'Invalid JSON-RPC 2.0 request.' };
  }
  if (typeof msg.method !== 'string' || !JSON_RPC_METHOD_PATTERN.test(msg.method)) {
    return { ok: false, code: -32600, message: 'Invalid JSON-RPC 2.0 request: bad method.' };
  }
  const hasId = Object.prototype.hasOwnProperty.call(msg, 'id') && msg.id !== undefined;
  if (
    hasId &&
    msg.id !== null &&
    typeof msg.id !== 'string' &&
    typeof msg.id !== 'number'
  ) {
    return { ok: false, code: -32600, message: 'Invalid JSON-RPC 2.0 request: bad id.' };
  }
  if (typeof msg.id === 'string' && msg.id.length > 128) {
    return { ok: false, code: -32600, message: 'Invalid JSON-RPC 2.0 request: bad id.' };
  }
  if (typeof msg.id === 'number' && !Number.isFinite(msg.id)) {
    return { ok: false, code: -32600, message: 'Invalid JSON-RPC 2.0 request: bad id.' };
  }
  if (msg.params !== undefined && !isPlainObject(msg.params)) {
    return { ok: false, code: -32602, message: 'Invalid params: expected an object.' };
  }
  const params = msg.params ?? {};
  if (msg.method === 'tools/call' || msg.method === 'prompts/get') {
    if (typeof params.name !== 'string' || !params.name || params.name.length > 128) {
      return { ok: false, code: -32602, message: 'Missing required parameter: name' };
    }
    if (params.arguments !== undefined && !isPlainObject(params.arguments)) {
      return { ok: false, code: -32602, message: 'Invalid params: arguments must be an object.' };
    }
  }
  if (msg.method === 'resources/read') {
    if (typeof params.uri !== 'string' || !params.uri || params.uri.length > 2048) {
      return { ok: false, code: -32602, message: 'Missing required parameter: uri' };
    }
  }
  return { ok: true, hasId };
}

function handleSingleMessage(msg, reqHeaders, publicBaseUrl) {
  const validation = validateJsonRpcMessage(msg);
  if (!validation.ok) {
    return {
      isNotification: false,
      body: jsonRpcError(safeJsonRpcId(msg), validation.code, validation.message),
    };
  }

  const { hasId } = validation;
  const { id, method, params } = msg;

  // Notifications carry no id and expect 202 Accepted with no body.
  // A notifications/* message WITH an id is a request and is answered
  // (method-not-found) rather than silently dropped.
  if (!hasId) {
    return { isNotification: true, body: null };
  }

  switch (method) {
    case 'initialize': {
      const requested = typeof params?.protocolVersion === 'string' ? params.protocolVersion : '';
      const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.has(requested)
        ? requested
        : DEFAULT_PROTOCOL_VERSION;
      const sessionId = sanitizeMcpSessionId(reqHeaders['mcp-session-id']);
      return {
        isNotification: false,
        sessionId,
        protocolVersion,
        body: {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion,
            capabilities: {
              tools: { listChanged: false },
              resources: { listChanged: false, subscribe: false },
              prompts: { listChanged: false },
            },
            serverInfo: MCP_SERVER_INFO,
            instructions:
              'Productive Registry MCP exposes stateless planning tools plus Phase 1 linked-AI packet helpers. The built-in Personal Assistant remains the in-app manager. Linked AI is separate, Private by default, receives only scoped summaries the user copies, and cannot read/write personal data live. Action packets require in-app preview/approval and never auto-apply.',
          },
        },
      };
    }

    case 'ping':
      return { isNotification: false, body: { jsonrpc: '2.0', id, result: {} } };

    case 'tools/list':
      return { isNotification: false, body: { jsonrpc: '2.0', id, result: { tools: TOOLS } } };

    case 'tools/call': {
      const toolName = params?.name;
      if (typeof toolName !== 'string' || !toolName) {
        return { isNotification: false, body: jsonRpcError(id, -32602, 'Missing required parameter: name') };
      }
      const res = executeTool(toolName, params?.arguments, publicBaseUrl);
      if (!res) {
        return { isNotification: false, body: jsonRpcError(id, -32601, `Unknown tool: ${toolName}`) };
      }
      return { isNotification: false, body: { jsonrpc: '2.0', id, result: res } };
    }

    case 'resources/list':
      return { isNotification: false, body: { jsonrpc: '2.0', id, result: { resources: RESOURCES } } };

    case 'resources/read': {
      const uri = params?.uri;
      if (typeof uri !== 'string' || !uri) {
        return { isNotification: false, body: jsonRpcError(id, -32602, 'Missing required parameter: uri') };
      }
      const res = readResource(uri, publicBaseUrl);
      if (!res) {
        return { isNotification: false, body: jsonRpcError(id, -32002, `Resource not found: ${uri}`) };
      }
      return { isNotification: false, body: { jsonrpc: '2.0', id, result: res } };
    }

    case 'prompts/list':
      return { isNotification: false, body: { jsonrpc: '2.0', id, result: { prompts: PROMPTS } } };

    case 'prompts/get': {
      if (toolArgsTooLarge(params?.arguments)) {
        return { isNotification: false, body: jsonRpcError(id, -32602, 'Prompt arguments are too large (256 KiB limit).') };
      }
      const promptName = params?.name;
      if (typeof promptName !== 'string' || !promptName) {
        return { isNotification: false, body: jsonRpcError(id, -32602, 'Missing required parameter: name') };
      }
      const res = getPromptResult(promptName, params?.arguments);
      if (!res) {
        return { isNotification: false, body: jsonRpcError(id, -32602, `Unknown prompt: ${promptName}`) };
      }
      return { isNotification: false, body: { jsonrpc: '2.0', id, result: res } };
    }

    default:
      return { isNotification: false, body: jsonRpcError(id, -32601, `Method not found: ${method}`) };
  }
}

function getPublicBaseUrl(req) {
  return resolvePublicBaseUrl(req, {
    configured: process.env.PUBLIC_BASE_URL || process.env.APP_URL || '',
    trustProxy: TRUST_PROXY,
    fallback: DEFAULT_PUBLIC_URL,
  });
}

/**
 * MCP CORS: exact-origin echo only for MCP_ALLOWED_ORIGINS, never `*`.
 * Non-browser MCP clients send no Origin and are unaffected; browser
 * clients must be allowlisted explicitly. Returns whether the Origin
 * (if any) is allowed, so preflights can reject the rest.
 */
function setCorsHeaders(req, res) {
  if (typeof res.vary === 'function') res.vary('Origin');
  else res.setHeader('Vary', 'Origin');
  const origin = req?.get?.('origin');
  const normalized = origin ? normalizeOrigin(origin) : null;
  const allowed = !origin || (normalized !== null && MCP_ALLOWED_ORIGINS.includes(normalized));
  if (origin && allowed && normalized) {
    res.setHeader('Access-Control-Allow-Origin', normalized);
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Content-Type, Accept, Mcp-Session-Id, MCP-Protocol-Version'
  );
  res.setHeader('Access-Control-Expose-Headers', 'Mcp-Session-Id, MCP-Protocol-Version');
  return allowed;
}

export function mountMcpRoutes(app) {
  // MCP mounts its own stricter parser; server.ts exempts /mcp from the
  // global 2mb parser so this 1mb cap is the one that applies.
  const jsonParser = express.json({ limit: '1mb' });
  // Light shared limit for discovery/info GETs; POST has its own
  // batch-aware limiter below.
  const discoveryLimit = rateLimitMiddleware({
    windowMs: 60000,
    max: 120,
    trustProxy: TRUST_PROXY,
  });
  const preflight = (req, res) => {
    if (!setCorsHeaders(req, res)) {
      sendError(res, 403, 'Cross-origin requests are not allowed.', 'FORBIDDEN_ORIGIN', req);
      return;
    }
    res.status(204).end();
  };

  app.options('/mcp', preflight);
  app.options('/.well-known/mcp.json', preflight);

  app.get('/.well-known/mcp.json', discoveryLimit, (req, res) => {
    setCorsHeaders(req, res);
    const base = getPublicBaseUrl(req);
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.json({
      schemaVersion: '1.0',
      name: MCP_SERVER_INFO.name,
      title: MCP_SERVER_INFO.title,
      version: MCP_SERVER_INFO.version,
      description:
        'Remote Streamable HTTP MCP server for Productive Registry — stateless planning tools and Phase 1 linked-AI packet validation. No live personal-data access or writes.',
      endpoint: `${base}/mcp`,
      transport: 'streamable-http',
      authentication: 'none',
      protocolVersions: Array.from(SUPPORTED_PROTOCOL_VERSIONS),
      capabilities: {
        tools: TOOLS.length,
        resources: RESOURCES.length,
        prompts: PROMPTS.length,
      },
    });
  });

  app.get('/mcp', discoveryLimit, (req, res) => {
    setCorsHeaders(req, res);
    const accept = String(req.get('accept') || '').toLowerCase();
    // MCP Streamable HTTP spec: return 405 when a client asks for standalone SSE streams not offered
    if (accept === 'text/event-stream' || (accept.includes('text/event-stream') && !accept.includes('application/json') && !accept.includes('text/html') && !accept.includes('*/*'))) {
      res.setHeader('Allow', 'POST, DELETE, OPTIONS');
      sendError(res, 405, 'Standalone SSE stream not supported; send JSON-RPC requests via POST /mcp.', 'METHOD_NOT_ALLOWED', req);
      return;
    }
    const base = getPublicBaseUrl(req);
    res.json({
      server: MCP_SERVER_INFO,
      status: 'online',
      transport: 'streamable-http',
      endpoint: `${base}/mcp`,
      discovery: `${base}/.well-known/mcp.json`,
      protocolVersions: Array.from(SUPPORTED_PROTOCOL_VERSIONS),
      authentication: 'none (read-only stateless tools)',
      tools: TOOLS.map((t) => ({ name: t.name, title: t.title, description: t.description })),
      resources: RESOURCES.map((r) => ({ uri: r.uri, name: r.name })),
      prompts: PROMPTS.map((p) => ({ name: p.name, description: p.description })),
      clientConfigExample: {
        mcpServers: {
          'productive-registry': {
            url: `${base}/mcp`,
          },
        },
      },
      note: 'Connect this URL in any Streamable HTTP MCP client. Phase 1 is manual: in Productive Registry, open Privacy & Security → Linked AI (MCP), copy a scoped summary to the client, then paste its action packet back for approval. This endpoint cannot read your browser or apply changes.',
    });
  });

  app.delete('/mcp', discoveryLimit, (req, res) => {
    setCorsHeaders(req, res);
    res.status(204).end();
  });

  // A JSON-RPC batch charges the rate limiter per message, so one
  // request cannot smuggle MAX_BATCH calls past the per-minute cap.
  // Parsing (size-capped above) runs first so the batch length is known.
  const mcpRateLimit = rateLimitMiddleware({
    windowMs: 60000,
    max: 60,
    trustProxy: TRUST_PROXY,
    cost: (req) =>
      Array.isArray(req.body) ? Math.min(Math.max(req.body.length, 1), MAX_BATCH) : 1,
    message: 'Too many MCP requests. Please wait a moment and try again.',
  });

  const mcpConcurrency = concurrencyMiddleware({
    maxPerClient: MCP_CONCURRENCY_PER_CLIENT,
    maxGlobal: MCP_CONCURRENCY_GLOBAL,
    trustProxy: TRUST_PROXY,
    message: 'Too many MCP requests in progress. Please wait for the current one to finish.',
  });
  const mcpJsonGuard = jsonContentTypeMiddleware({
    onReject: (req, res) => {
      setCorsHeaders(req, res);
      res
        .status(415)
        .json(jsonRpcError(null, -32600, 'Content-Type must be application/json.'));
    },
  });

  app.post(
    '/mcp',
    mcpJsonGuard,
    mcpConcurrency,
    (req, res, next) => {
      setCorsHeaders(req, res);
      if (req.body && typeof req.body === 'object') {
        next();
        return;
      }
      jsonParser(req, res, (err) => {
        if (err) {
          if (err.type === 'entity.too.large' || err.status === 413) {
            res.status(413).json(jsonRpcError(null, -32600, 'Request body is too large.'));
            return;
          }
          res.status(400).json(jsonRpcError(null, -32700, 'Parse error: invalid JSON body.'));
          return;
        }
        next();
      });
    },
    mcpRateLimit,
    (req, res) => {
      const base = getPublicBaseUrl(req);
      const body = req.body;

      if (Array.isArray(body)) {
        if (body.length === 0) {
          res.status(400).json(jsonRpcError(null, -32600, 'Invalid Request: empty batch.'));
          return;
        }
        if (body.length > MAX_BATCH) {
          res.status(400).json(
            jsonRpcError(null, -32600, `Invalid Request: batch exceeds ${MAX_BATCH} messages.`)
          );
          return;
        }
        const responses = [];
        for (const item of body) {
          const out = handleSingleMessage(item, req.headers, base);
          if (out.sessionId) res.setHeader('Mcp-Session-Id', out.sessionId);
          if (out.protocolVersion) res.setHeader('MCP-Protocol-Version', out.protocolVersion);
          if (!out.isNotification) responses.push(out.body);
        }
        if (responses.length === 0) {
          res.status(202).end();
          return;
        }
        res.status(200).json(responses);
        return;
      }

      const out = handleSingleMessage(body, req.headers, base);
      if (out.sessionId) res.setHeader('Mcp-Session-Id', out.sessionId);
      if (out.protocolVersion) res.setHeader('MCP-Protocol-Version', out.protocolVersion);
      if (out.isNotification) {
        res.status(202).end();
        return;
      }
      res.status(200).json(out.body);
    }
  );

  app.all('/mcp', discoveryLimit, (req, res) => {
    setCorsHeaders(req, res);
    res.setHeader('Allow', 'GET, POST, DELETE, OPTIONS');
    sendError(res, 405, 'Method not allowed.', 'METHOD_NOT_ALLOWED', req);
  });
}
