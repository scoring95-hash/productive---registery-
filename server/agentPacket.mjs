/**
 * Stateless Productive Registry linked-AI packet contract (Phase 1).
 *
 * These helpers never read/write personal data and never apply actions.
 * They only describe, create, and validate the JSON packet a linked AI
 * returns to the user, who imports it in Privacy & Security → Linked AI
 * (MCP) for preview and explicit approval.
 */
import crypto from 'node:crypto';

export const AGENT_PACKET_FORMAT = 'productive-registry-action-packet';
export const AGENT_SUMMARY_FORMAT = 'productive-registry-agent-summary';
export const MAX_PACKET_ACTIONS = 10;
export const MAX_PACKET_BYTES = 20000;

export const AGENT_READ_SCOPES = [
  'today', 'week', 'habits', 'roadmap', 'tests', 'errors', 'recall', 'goals', 'tasks',
];
export const AGENT_PROPOSAL_SCOPES = [
  'log', 'tasks', 'plan', 'roadmap', 'goals', 'errors', 'recall', 'tests', 'habits',
];

export const AGENT_ACTION_SCOPES = {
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

const ACTION_ARG_KEYS = {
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

const SECRET_KEY_PATTERN =
  /^(?:.*[_-])?(api[_-]?key|access[_-]?token|refresh[_-]?token|auth[_-]?token|bearer|password|passphrase|passcode|secret|credential|private[_-]?key|session[_-]?key|gemini.*key)$/i;
const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function redactAgentText(value, max = 240) {
  return String(value ?? '')
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, '[redacted API key]')
    .replace(/\b(?:sk|rk|pk)-[A-Za-z0-9_-]{12,}\b/g, '[redacted API key]')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, 'Bearer [redacted]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted email]')
    .trim()
    .slice(0, max);
}

function sanitizeValue(value, depth = 0) {
  if (depth > 6) return null;
  if (typeof value === 'string') return redactAgentText(value, 2000);
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'boolean' || value === null) return value;
  if (Array.isArray(value)) return value.slice(0, 50).map((item) => sanitizeValue(item, depth + 1));
  if (isRecord(value)) {
    const out = {};
    for (const [key, child] of Object.entries(value)) {
      if (DANGEROUS_KEYS.has(key) || SECRET_KEY_PATTERN.test(key)) continue;
      out[key.slice(0, 100)] = sanitizeValue(child, depth + 1);
    }
    return out;
  }
  return null;
}

function containsUnsafeField(value, depth = 0) {
  if (depth > 8) return 'Packet is nested too deeply.';
  if (Array.isArray(value)) {
    for (const item of value) {
      const hit = containsUnsafeField(item, depth + 1);
      if (hit) return hit;
    }
    return null;
  }
  if (!isRecord(value)) return null;
  for (const [key, child] of Object.entries(value)) {
    if (DANGEROUS_KEYS.has(key)) return `Packet contains a dangerous field: ${key}.`;
    if (SECRET_KEY_PATTERN.test(key) && typeof child === 'string' && child.trim()) {
      return 'Packet contains a credential-like field. Remove secrets and try again.';
    }
    const hit = containsUnsafeField(child, depth + 1);
    if (hit) return hit;
  }
  return null;
}

export function isValidAgentDateKey(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (isRecord(value)) {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

export function fingerprintAgentActions(actions) {
  const digest = crypto
    .createHash('sha256')
    .update(canonical(actions.map((a) => ({ name: a.name, args: a.args }))))
    .digest('hex');
  return `sha256-${digest.slice(0, 24)}`;
}

export const AGENT_PACKET_SCHEMA = {
  format: AGENT_PACKET_FORMAT,
  version: 1,
  maxBytes: MAX_PACKET_BYTES,
  maxActions: MAX_PACKET_ACTIONS,
  readScopes: AGENT_READ_SCOPES,
  proposalScopes: AGENT_PROPOSAL_SCOPES,
  actionScopes: AGENT_ACTION_SCOPES,
  packet: {
    type: 'object',
    required: ['format', 'version', 'source', 'actions'],
    properties: {
      format: { const: AGENT_PACKET_FORMAT },
      version: { const: 1 },
      source: { type: 'string', maxLength: 60 },
      reason: { type: 'string', maxLength: 240 },
      actions: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_PACKET_ACTIONS,
        items: {
          type: 'object',
          required: ['name', 'args', 'summary'],
          properties: {
            name: { enum: Object.keys(AGENT_ACTION_SCOPES) },
            args: { type: 'object' },
            summary: { type: 'string', maxLength: 240 },
          },
          additionalProperties: false,
        },
      },
    },
    additionalProperties: false,
  },
  rules: [
    'Phase 1 is manual and local-first: no live reads, no live writes, no auto-apply.',
    'Use only the scoped summary the user pastes; never request a full backup or secrets.',
    'Use exact IDs from the summary when referencing existing items.',
    'The user previews, edits, approves, or rejects the packet in Productive Registry.',
  ],
};

export function getAgentAccessInfo(publicBaseUrl = '') {
  return {
    phase: 1,
    model: 'local-first manual approval',
    builtInAssistant:
      'The built-in Personal Assistant remains the in-app manager/orchestrator. Linked AI is separate.',
    linkedAiLocation: 'Privacy & Security → Linked AI (MCP)',
    defaultMode: 'private',
    modes: ['private', 'read-only', 'ask'],
    privateMode: 'Private — linked AI gets nothing; pending proposals are cancelled.',
    readScopes: AGENT_READ_SCOPES,
    proposalScopes: AGENT_PROPOSAL_SCOPES,
    actionScopes: AGENT_ACTION_SCOPES,
    summaryFormat: AGENT_SUMMARY_FORMAT,
    packetFormat: AGENT_PACKET_FORMAT,
    mcpEndpoint: publicBaseUrl ? `${publicBaseUrl}/mcp` : '/mcp',
    livePersonalDataAccess: false,
    liveWrites: false,
    autoApply: false,
    authentication: 'none — stateless tools only; do not send personal data or secrets to this endpoint',
  };
}

function validateAction(action, proposalScopes) {
  if (!isRecord(action)) return { error: 'Each action must be an object.' };
  const unknown = Object.keys(action).filter((k) => !['name', 'args', 'summary'].includes(k));
  if (unknown.length) return { error: `Unknown action field: ${unknown[0]}.` };
  if (typeof action.name !== 'string' || !(action.name in AGENT_ACTION_SCOPES)) {
    return { error: `Action ${String(action.name)} is unknown or disallowed from linked AI.` };
  }
  if (!isRecord(action.args)) return { error: `${action.name} args must be an object.` };
  const allowedArgs = ACTION_ARG_KEYS[action.name];
  const unknownArgs = Object.keys(action.args).filter((k) => !allowedArgs.includes(k));
  if (unknownArgs.length) return { error: `Unknown field for ${action.name}: ${unknownArgs[0]}.` };
  if (Array.isArray(proposalScopes)) {
    const missing = AGENT_ACTION_SCOPES[action.name].filter((s) => !proposalScopes.includes(s));
    if (missing.length) return { error: `${action.name} needs proposal scope: ${missing.join(', ')}.` };
  }
  const args = sanitizeValue(action.args);
  for (const field of ['date', 'toDate', 'dueDate', 'scheduledDate']) {
    if (args[field] !== undefined && !isValidAgentDateKey(args[field])) {
      return { error: `${field} must be a valid YYYY-MM-DD date.` };
    }
  }
  const required = {
    logStudySession: ['subject', 'durationMin'],
    addScheduledTask: ['title', 'date'],
    addChapterItem: ['title'],
    addGoalItem: ['title'],
    addErrorLogEntry: ['summary'],
    addGrillCard: ['question', 'answer'],
    addScheduledTest: ['title', 'scheduledDate'],
    addRechargeDate: ['date'],
    removeRechargeDate: ['date'],
    setMvdMode: ['enabled'],
  }[action.name] ?? [];
  for (const field of required) {
    if (args[field] === undefined || args[field] === '') return { error: `${action.name} requires ${field}.` };
  }
  if (action.name === 'logStudySession') {
    const mins = Number(args.durationMin);
    if (!Number.isFinite(mins) || mins < 5 || mins > 600) return { error: 'durationMin must be between 5 and 600.' };
  }
  if (args.hours !== undefined && (typeof args.hours !== 'number' || args.hours <= 0 || args.hours > 12)) {
    return { error: 'hours must be between 0 and 12.' };
  }
  if (['completeTask', 'rescheduleTask'].includes(action.name) && !args.taskId && !args.titleMatch) {
    return { error: `${action.name} requires taskId or titleMatch.` };
  }
  if (action.name === 'updateChapterStatus' && !args.chapterId && !args.titleMatch) {
    return { error: 'updateChapterStatus requires chapterId or titleMatch.' };
  }
  if (action.name === 'completeGoal' && !args.goalId && !args.titleMatch) {
    return { error: 'completeGoal requires goalId or titleMatch.' };
  }
  if (action.name === 'markHabitDone' && !args.habitId && !args.titleMatch) {
    return { error: 'markHabitDone requires habitId or titleMatch.' };
  }
  if (action.name === 'rebalanceMissedTasks') {
    if (!Array.isArray(args.moves) || args.moves.length === 0 || args.moves.length > 10) {
      return { error: 'rebalanceMissedTasks requires 1–10 moves.' };
    }
    for (const move of args.moves) {
      if (!isRecord(move)) return { error: 'Each rebalance move must be an object.' };
      const unknownMove = Object.keys(move).filter((k) => !['taskId', 'title', 'toDate', 'toSlot', 'hours', 'isSplitPart'].includes(k));
      if (unknownMove.length) return { error: `Unknown rebalance field: ${unknownMove[0]}.` };
      if (typeof move.taskId !== 'string' || !move.taskId) return { error: 'Each rebalance move needs taskId.' };
      if (!isValidAgentDateKey(move.toDate)) return { error: 'Each rebalance move needs a valid toDate.' };
    }
  }
  return {
    action: {
      name: action.name,
      args,
      summary: redactAgentText(action.summary || action.name, 240),
    },
  };
}

function stripPacketFence(input) {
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

export function validateAgentPacket(input, options = {}) {
  let raw = input;
  if (typeof input === 'string') {
    if (Buffer.byteLength(input, 'utf8') > MAX_PACKET_BYTES) {
      return { ok: false, error: `Packet is too large (max ${MAX_PACKET_BYTES / 1000} KB).` };
    }
    const text = stripPacketFence(input);
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start < 0 || end <= start) return { ok: false, error: 'Paste one JSON action packet object.' };
    try {
      raw = JSON.parse(text.slice(start, end + 1));
    } catch {
      return { ok: false, error: 'Packet JSON could not be parsed.' };
    }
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
  const proposalScopes = Array.isArray(options.proposalScopes)
    ? options.proposalScopes.filter((s) => AGENT_PROPOSAL_SCOPES.includes(s))
    : undefined;
  const actions = [];
  for (const item of raw.actions) {
    const checked = validateAction(item, proposalScopes);
    if (checked.error) return { ok: false, error: checked.error };
    actions.push(checked.action);
  }
  const packet = {
    format: AGENT_PACKET_FORMAT,
    version: 1,
    source: redactAgentText(raw.source || 'Linked AI', 60),
    ...(raw.reason ? { reason: redactAgentText(raw.reason, 240) } : {}),
    actions,
  };
  return { ok: true, packet, fingerprint: fingerprintAgentActions(actions), autoApply: false };
}

export function createAgentPacket(input = {}) {
  const candidate = {
    format: AGENT_PACKET_FORMAT,
    version: 1,
    source: input.source || 'Linked AI',
    ...(input.reason ? { reason: input.reason } : {}),
    actions: input.actions,
  };
  return validateAgentPacket(candidate, { proposalScopes: input.proposalScopes });
}
