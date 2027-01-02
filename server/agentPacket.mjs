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

function isSecretLikeKey(key) {
  const normalized = String(key).trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!normalized) return false;
  if (['token','secret','password','passphrase','passcode','credential','credentials','bearer','authorization'].includes(normalized)) return true;
  return /(apikey|accesstoken|refreshtoken|authtoken|sessiontoken|sessionkey|privatekey|clientsecret|geminikey|password|passphrase|passcode|credential|token$|secret$)/.test(normalized);
}
const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

// Linear-time private-key block redaction (indexOf scan, no backtracking
// regex on uncontrolled text — CodeQL polynomial-regex safe).
function redactPrivateKeyBlocks(text) {
  let out = '';
  let rest = text;
  for (;;) {
    const begin = rest.indexOf('-----BEGIN ');
    if (begin === -1) return out + rest;
    const beginEnd = rest.indexOf('PRIVATE KEY-----', begin);
    if (beginEnd === -1) return out + rest;
    const endMarker = rest.indexOf('-----END ', beginEnd);
    if (endMarker === -1) return out + rest.slice(0, begin) + '[redacted private key]';
    const endEnd = rest.indexOf('PRIVATE KEY-----', endMarker);
    if (endEnd === -1) return out + rest.slice(0, begin) + '[redacted private key]';
    out += rest.slice(0, begin) + '[redacted private key]';
    rest = rest.slice(endEnd + 'PRIVATE KEY-----'.length);
  }
}

export function redactAgentText(value, max = 240) {
  return redactPrivateKeyBlocks(String(value ?? ''))
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, '[redacted API key]')
    .replace(/\b(?:sk|rk|pk)-[A-Za-z0-9_-]{12,}\b/g, '[redacted API key]')
    .replace(/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{12,}\b/g, '[redacted token]')
    .replace(/\bgithub_pat_[A-Za-z0-9_]{12,}\b/g, '[redacted token]')
    .replace(/\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g, '[redacted token]')
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, '[redacted token]')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, 'Bearer [redacted]')
    .replace(/\b(api[_-]?key|access[_-]?token|password|passphrase|secret)\s*[:=]\s*(?:\[[^\]]+\]|[^\s,;]+)/gi, '$1=[redacted]')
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
      if (DANGEROUS_KEYS.has(key) || isSecretLikeKey(key)) continue;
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
    if (isSecretLikeKey(key) && child !== null && child !== undefined && child !== '') {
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
  const rawArgs = action.args;
  const isText = (v) => typeof v === 'string' && v.trim().length > 0;
  const textFields = {
    logStudySession: ['subject','chapter','topic'], addScheduledTask: ['title','slot'],
    completeTask: ['taskId','titleMatch'], rescheduleTask: ['taskId','titleMatch','toSlot'],
    addChapterItem: ['title','subject'], updateChapterStatus: ['chapterId','titleMatch'],
    addGoalItem: ['title','subject','unit'], completeGoal: ['goalId','titleMatch'],
    addErrorLogEntry: ['subject','chapter','summary','mistakeType','takeaway'],
    addGrillCard: ['subject','chapter','level','question','answer','formulaCue'],
    addScheduledTest: ['title','type','scope'], markHabitDone: ['habitId','titleMatch'],
  }[action.name] ?? [];
  for (const f of textFields) if (rawArgs[f] !== undefined && !isText(rawArgs[f])) return { error: `${action.name}.${f} must be a non-empty string.` };
  const boolFields = {
    logStudySession: ['notesRevised','dppSolved'], addScheduledTask: ['isRest'],
    addChapterItem: ['isBridge','highRoi'], setMvdMode: ['enabled'],
  }[action.name] ?? [];
  for (const f of boolFields) if (rawArgs[f] !== undefined && typeof rawArgs[f] !== 'boolean') return { error: `${action.name}.${f} must be true or false.` };
  const enumChecks = [];
  if (action.name === 'logStudySession') enumChecks.push(['track', ['main12','bridgeOrBacklog','langPe']]);
  if (['addChapterItem','updateChapterStatus'].includes(action.name)) enumChecks.push(['status', ['Done','Needs Practice','Priority Pending','Backlog']]);
  if (action.name === 'addGoalItem') enumChecks.push(['horizon', ['daily','weekly','monthly']]);
  for (const [f, vals] of enumChecks) if (rawArgs[f] !== undefined && !vals.includes(rawArgs[f])) return { error: `${action.name}.${f} must be one of: ${vals.join(', ')}.` };
  if (action.summary !== undefined && !isText(action.summary)) return { error: `${action.name}.summary must be a non-empty string.` };
  const args = sanitizeValue(action.args);
  for (const field of ['date', 'toDate', 'dueDate', 'scheduledDate']) {
    if (args[field] !== undefined && !isValidAgentDateKey(args[field])) {
      return { error: `${field} must be a valid YYYY-MM-DD date.` };
    }
  }
  const required = {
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
  }[action.name] ?? [];
  for (const field of required) {
    if (args[field] === undefined || args[field] === '') return { error: `${action.name} requires ${field}.` };
  }
  if (action.name === 'logStudySession') {
    const mins = args.durationMin;
    if (typeof mins !== 'number' || !Number.isFinite(mins) || mins < 5 || mins > 600) return { error: 'durationMin must be a number between 5 and 600.' };
  }
  if (args.hours !== undefined && (typeof args.hours !== 'number' || args.hours <= 0 || args.hours > 12)) {
    return { error: 'hours must be a number between 0 and 12.' };
  }
  if (action.name === 'addChapterItem' && args.classLevel !== undefined && args.classLevel !== 11 && args.classLevel !== 12) return { error: 'addChapterItem.classLevel must be 11 or 12.' };
  if (action.name === 'addGoalItem' && args.targetValue !== undefined && (typeof args.targetValue !== 'number' || !Number.isFinite(args.targetValue) || args.targetValue <= 0 || args.targetValue > 1000000)) return { error: 'addGoalItem.targetValue must be a positive number.' };
  if (action.name === 'generateErrorFlashcards' && args.limit !== undefined && (typeof args.limit !== 'number' || !Number.isInteger(args.limit) || args.limit < 1 || args.limit > 10)) return { error: 'limit must be a whole number between 1 and 10.' };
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
      if (typeof move.taskId !== 'string' || !move.taskId.trim()) return { error: 'Each rebalance move needs taskId.' };
      if (!isValidAgentDateKey(move.toDate)) return { error: 'Each rebalance move needs a valid toDate.' };
      if (move.title !== undefined && (typeof move.title !== 'string' || !move.title.trim())) return { error: 'Rebalance title must be a non-empty string.' };
      if (move.toSlot !== undefined && (typeof move.toSlot !== 'string' || !move.toSlot.trim())) return { error: 'Rebalance toSlot must be a non-empty string.' };
      if (move.isSplitPart !== undefined && typeof move.isSplitPart !== 'boolean') return { error: 'Rebalance isSplitPart must be true or false.' };
      if (move.hours !== undefined && (typeof move.hours !== 'number' || !Number.isFinite(move.hours) || move.hours <= 0 || move.hours > 12)) return { error: 'Rebalance hours must be a number between 0 and 12.' };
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
  if (raw.source !== undefined && (typeof raw.source !== 'string' || !raw.source.trim())) return { ok: false, error: 'Packet source must be a non-empty string.' };
  if (raw.reason !== undefined && (typeof raw.reason !== 'string' || !raw.reason.trim())) return { ok: false, error: 'Packet reason must be a non-empty string.' };
  if (raw.createdAt !== undefined && (typeof raw.createdAt !== 'string' || !Number.isFinite(Date.parse(raw.createdAt)))) return { ok: false, error: 'Packet createdAt must be a valid date-time string.' };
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
