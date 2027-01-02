// Shared abuse-protection helpers for the Express API and MCP routes.
// No external dependencies: fixed-window per-client rate limiting,
// per-client concurrency caps, same-origin checks for browser API
// calls, and safe public-URL resolution (never blindly trusting
// forwarded host headers).

const MAX_TRACKED_CLIENTS = 10000;

/** Strip trailing slashes without a regex (bounded, linear scan). */
function stripTrailingSlashes(value) {
  let end = value.length;
  while (end > 0 && value.charCodeAt(end - 1) === 47 /* '/' */) end -= 1;
  return value.slice(0, end);
}

/**
 * Exact WebView origins used by the Capacitor native shells (Android
 * serves the app from https://localhost, iOS from capacitor://localhost;
 * http://localhost covers local native debugging). These are matched
 * exactly — never as wildcards or suffixes — so the packaged app can
 * call the hosted /api while arbitrary websites cannot.
 */
export const CAPACITOR_ORIGINS = [
  'https://localhost',
  'http://localhost',
  'capacitor://localhost',
];

/**
 * Redact credential-shaped text before it is sent to an AI provider or
 * written to logs. Best-effort defense-in-depth: it covers common key
 * shapes and `name=value` credential assignments, but it is not a
 * substitute for never pasting secrets into prompts.
 */
export function redactSensitiveText(input) {
  return String(input ?? '')
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, '[redacted API key]')
    .replace(/\b(?:sk|rk|pk)-[A-Za-z0-9_-]{12,}\b/g, '[redacted API key]')
    .replace(/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g, '[redacted token]')
    .replace(/\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, '[redacted token]')
    .replace(/\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g, '[redacted token]')
    .replace(/\bAKIA[0-9A-Z]{16}\b/g, '[redacted access key]')
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, '[redacted token]')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, 'Bearer [redacted]')
    .replace(/\bBasic\s+[A-Za-z0-9+/=]{8,}/gi, 'Basic [redacted]')
    .replace(
      /([?&](?:key|api[_-]?key|token|access[_-]?token|auth|password|secret)=)[^&\s"'<>]+/gi,
      '$1[redacted]'
    )
    .replace(
      /\b(api[_-]?key|access[_-]?token|refresh[_-]?token|auth[_-]?token|password|passphrase|passcode|secret|credential|private[_-]?key)(\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s"',}]+)/gi,
      '$1$2[redacted]'
    )
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted email]');
}

export function clientKey(req, trustProxy = false) {
  if (trustProxy && typeof req.ip === 'string' && req.ip) return req.ip;
  return req.socket?.remoteAddress || req.connection?.remoteAddress || 'unknown';
}

/**
 * Fixed-window rate limiter. `cost` lets one HTTP request charge more
 * than one unit (e.g. an MCP JSON-RPC batch charges its length).
 * @returns {(key: string, cost?: number) => { allowed: boolean, retryAfterSec: number }}
 */
export function createRateLimiter({ windowMs = 60000, max = 60 } = {}) {
  const buckets = new Map();
  return function check(key, cost = 1) {
    const now = Date.now();
    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      if (buckets.size >= MAX_TRACKED_CLIENTS) {
        // Evict expired buckets first, then oldest.
        for (const [k, v] of buckets) {
          if (v.resetAt <= now) buckets.delete(k);
        }
        while (buckets.size >= MAX_TRACKED_CLIENTS) {
          buckets.delete(buckets.keys().next().value);
        }
      }
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(key, bucket);
    }
    bucket.count += Math.max(1, Math.floor(cost) || 1);
    if (bucket.count > max) {
      return {
        allowed: false,
        retryAfterSec: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
      };
    }
    return { allowed: true, retryAfterSec: 0 };
  };
}

/**
 * Express middleware: 429 with Retry-After when over the limit.
 * Options: `scope: 'global'` shares one bucket across all clients (a
 * server-wide budget); `cost` is a number or `(req) => number`;
 * `message` customizes the friendly 429 body.
 * @param {{ windowMs?: number, max?: number, trustProxy?: boolean, scope?: string, cost?: number | ((req: any) => number), message?: string }} [opts]
 */
export function rateLimitMiddleware({
  windowMs = 60000,
  max = 60,
  trustProxy = false,
  scope = 'client',
  cost = 1,
  message = 'Too many requests. Please wait a moment and try again.',
} = {}) {
  const check = createRateLimiter({ windowMs, max });
  return (req, res, next) => {
    const key = scope === 'global' ? '__global__' : clientKey(req, trustProxy);
    const charge = typeof cost === 'function' ? cost(req) : cost;
    const { allowed, retryAfterSec } = check(key, charge);
    if (!allowed) {
      res.setHeader('Retry-After', String(retryAfterSec));
      sendError(res, 429, message, 'RATE_LIMITED', req);
      return;
    }
    next();
  };
}

/**
 * Express middleware: cap simultaneous in-flight requests per client
 * and, when `maxGlobal` is set, across the whole server (protects the
 * shared AI budget from many clients at once).
 * @param {{ maxPerClient?: number, maxGlobal?: number, trustProxy?: boolean, message?: string }} [opts]
 */
export function concurrencyMiddleware({
  maxPerClient = 3,
  maxGlobal = 0,
  trustProxy = false,
  message = 'Too many requests in progress. Please wait for the current one to finish.',
} = {}) {
  const inflight = new Map();
  let globalInflight = 0;
  return (req, res, next) => {
    const key = clientKey(req, trustProxy);
    const current = inflight.get(key) || 0;
    if (current >= maxPerClient || (maxGlobal > 0 && globalInflight >= maxGlobal)) {
      res.setHeader('Retry-After', '5');
      sendError(res, 429, message, 'RATE_LIMITED', req);
      return;
    }
    inflight.set(key, current + 1);
    globalInflight += 1;
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      globalInflight = Math.max(0, globalInflight - 1);
      const nextCount = (inflight.get(key) || 1) - 1;
      if (nextCount <= 0) inflight.delete(key);
      else inflight.set(key, nextCount);
    };
    res.on('finish', release);
    res.on('close', release);
    next();
  };
}

function headerValue(req, name) {
  const raw = req.headers?.[name] ?? (typeof req.get === 'function' ? req.get(name) : undefined);
  return Array.isArray(raw) ? raw[0] : raw;
}

/**
 * Normalize an Origin header / allowlist entry to its exact origin
 * string, or null when it is not a usable origin. `capacitor://localhost`
 * needs special handling because URL.origin is "null" for that scheme.
 * Wildcards are never accepted.
 */
export function normalizeOrigin(raw) {
  // Cap before any processing: a real origin (or allowlist entry with a
  // path) is far shorter than this; oversized input is never an origin.
  // Trailing slashes are stripped with a linear scan, not a regex.
  const rawString = typeof raw === 'string' ? raw : '';
  if (rawString.length > 1024) return null;
  const value = stripTrailingSlashes(rawString.trim());
  if (!value || value === '*' || value.includes('*')) return null;
  if (value.toLowerCase() === 'capacitor://localhost') return 'capacitor://localhost';
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

/**
 * Same-origin check for browser API routes. Requests without an Origin
 * header (curl, MCP clients, server-to-server) are allowed through to
 * rate limiting; browser cross-site requests are rejected. The exact
 * Capacitor WebView origins and an explicit allowlist (ALLOWED_ORIGINS)
 * may call cross-origin — matched exactly, never by wildcard/suffix.
 * The allowlist is checked before Sec-Fetch-Site because a packaged
 * app calling the hosted API is legitimately "cross-site".
 */
/** @param {any} req @param {{ allowedOrigins?: string[], trustProxy?: boolean }} [opts] */
export function isAllowedOriginRequest(req, { allowedOrigins = [], trustProxy = false } = {}) {
  const origin = headerValue(req, 'origin');
  if (!origin) return true;
  const normalized = normalizeOrigin(origin);
  if (!normalized) return false;
  const allowlist = [...CAPACITOR_ORIGINS, ...allowedOrigins.map(normalizeOrigin).filter(Boolean)];
  if (allowlist.includes(normalized)) return true;
  const fetchSite = String(headerValue(req, 'sec-fetch-site') || '').toLowerCase();
  if (fetchSite === 'cross-site') return false;
  let originUrl;
  try {
    originUrl = new URL(normalized);
  } catch {
    return false;
  }
  const host = trustProxy
    ? headerValue(req, 'x-forwarded-host') || headerValue(req, 'host')
    : headerValue(req, 'host');
  if (!host) return false;
  return originUrl.host.toLowerCase() === String(host).split(',')[0].trim().toLowerCase();
}

/** @param {{ allowedOrigins?: string[], trustProxy?: boolean }} [opts] */
export function sameOriginMiddleware({ allowedOrigins = [], trustProxy = false } = {}) {
  return (req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
      next();
      return;
    }
    if (!isAllowedOriginRequest(req, { allowedOrigins, trustProxy })) {
      sendError(res, 403, 'Cross-origin requests are not allowed.', 'FORBIDDEN_ORIGIN', req);
      return;
    }
    next();
  };
}

/**
 * CORS + origin gate for /api. Allowed origins (same-origin, exact
 * Capacitor WebView origins, ALLOWED_ORIGINS) get an exact
 * Access-Control-Allow-Origin echo — never `*` — and successful
 * preflights. Other cross-origin preflights and mutating requests are
 * rejected with 403; cross-origin GET/HEAD proceed without CORS
 * headers so browsers cannot read the response but health probes and
 * non-browser clients still work. Always sends Vary: Origin.
 */
/** @param {{ allowedOrigins?: string[], trustProxy?: boolean }} [opts] */
export function apiCorsMiddleware({ allowedOrigins = [], trustProxy = false } = {}) {
  return (req, res, next) => {
    if (typeof res.vary === 'function') res.vary('Origin');
    else res.setHeader('Vary', 'Origin');
    const origin = headerValue(req, 'origin');
    const normalized = origin ? normalizeOrigin(origin) : null;
    const allowed = isAllowedOriginRequest(req, { allowedOrigins, trustProxy });
    if (origin && allowed && normalized) {
      res.setHeader('Access-Control-Allow-Origin', normalized);
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      res.setHeader('Access-Control-Max-Age', '600');
    }
    if (req.method === 'OPTIONS') {
      if (origin && !allowed) {
        sendError(res, 403, 'Cross-origin requests are not allowed.', 'FORBIDDEN_ORIGIN', req);
        return;
      }
      res.status(204).end();
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD' && !allowed) {
      sendError(res, 403, 'Cross-origin requests are not allowed.', 'FORBIDDEN_ORIGIN', req);
      return;
    }
    next();
  };
}

const HOST_PATTERN = /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:\d{1,5})?$/i;

/**
 * Resolve the public base URL without trusting spoofable headers:
 * configured PUBLIC_BASE_URL wins; forwarded headers are only honored
 * behind a trusted proxy; the Host header must look like a hostname.
 */
/** @param {any} req @param {{ configured?: string, trustProxy?: boolean, fallback?: string }} [opts] */
export function resolvePublicBaseUrl(req, { configured = '', trustProxy = false, fallback = '' } = {}) {
  const configuredRaw = typeof configured === 'string' ? configured : '';
  const configuredTrimmed =
    configuredRaw.length > 2048 ? '' : stripTrailingSlashes(configuredRaw.trim());
  if (configuredTrimmed) {
    try {
      const parsed = new URL(configuredTrimmed);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.origin;
      }
    } catch {
      // fall through to header-derived URL
    }
  }
  const rawHost = trustProxy
    ? headerValue(req, 'x-forwarded-host') || headerValue(req, 'host')
    : headerValue(req, 'host');
  const host = String(rawHost || '').split(',')[0].trim();
  if (!host || !HOST_PATTERN.test(host)) return fallback;
  let proto = trustProxy
    ? String(headerValue(req, 'x-forwarded-proto') || '').split(',')[0].trim().toLowerCase()
    : '';
  if (proto !== 'http' && proto !== 'https') {
    proto = req.protocol === 'http' ? 'http' : 'https';
  }
  return `${proto}://${host}`;
}

/**
 * Parse a comma-separated origin allowlist from the environment.
 * Entries are normalized to exact origins; wildcards and non-http(s)
 * schemes (other than capacitor://localhost) are dropped.
 * @returns {string[]}
 */
export function parseAllowedOrigins(raw) {
  return Array.from(
    new Set(
      String(raw || '')
        .split(',')
        .map((entry) => normalizeOrigin(entry))
        .filter(Boolean)
    )
  );
}

/**
 * Request IDs: echo a well-formed inbound X-Request-Id (bounded,
 * conservative charset) or mint a UUID. Stored on `req.requestId` and
 * always returned as a response header so client reports, server logs,
 * and error bodies can be correlated. Never derived from user data
 * beyond the validated header value.
 */
const REQUEST_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

export function requestIdMiddleware() {
  return (req, res, next) => {
    const inbound = headerValue(req, 'x-request-id');
    const id =
      typeof inbound === 'string' && REQUEST_ID_PATTERN.test(inbound)
        ? inbound
        : globalThis.crypto.randomUUID();
    req.requestId = id;
    res.setHeader('X-Request-Id', id);
    next();
  };
}

/**
 * Consistent JSON error shape for every HTTP (non-JSON-RPC) error:
 * `{ error, code, requestId }`. `error` stays a plain friendly string
 * for existing clients; `code` is machine-readable; `requestId`
 * matches the X-Request-Id response header.
 * @param {any} res
 * @param {number} status
 * @param {string} message
 * @param {string} [code]
 * @param {any} [req]
 */
export function sendError(res, status, message, code = 'ERROR', req = undefined) {
  const requestId =
    req && typeof req.requestId === 'string' ? req.requestId : undefined;
  const body = requestId
    ? { error: message, code, requestId }
    : { error: message, code };
  res.status(status).json(body);
}

/**
 * JSON content-type guard for API POSTs: a request that carries a body
 * must declare `application/json` (parameters such as charset, and
 * `+json` suffix types, are accepted). This stops form-encoded /
 * text-plain CSRF-style posts from ever reaching the JSON parser or
 * route validation. Bodyless POSTs pass through to route validation.
 * `onReject(req, res)` lets JSON-RPC surfaces answer in-protocol.
 * @param {{ onReject?: (req: any, res: any) => void }} [opts]
 */
export function jsonContentTypeMiddleware({ onReject } = {}) {
  return (req, res, next) => {
    if (req.method !== 'POST' && req.method !== 'PUT' && req.method !== 'PATCH') {
      next();
      return;
    }
    const length = Number(headerValue(req, 'content-length'));
    const hasBody =
      (Number.isFinite(length) && length > 0) ||
      Boolean(headerValue(req, 'transfer-encoding'));
    if (!hasBody) {
      next();
      return;
    }
    const contentType = String(headerValue(req, 'content-type') || '')
      .split(';')[0]
      .trim()
      .toLowerCase();
    if (contentType === 'application/json' || contentType.endsWith('+json')) {
      next();
      return;
    }
    if (typeof onReject === 'function') {
      onReject(req, res);
      return;
    }
    sendError(
      res,
      415,
      'Content-Type must be application/json.',
      'UNSUPPORTED_MEDIA_TYPE',
      req
    );
  };
}

/**
 * Structural guard for parsed JSON bodies. The byte-size parser cap
 * alone still allows pathological shapes (very deep nesting, huge
 * node counts, giant arrays/keys) that make downstream validation,
 * sanitization, and provider-context building do unbounded work.
 * Limits are deliberately far above every legitimate route payload
 * (largest route text cap is 80k chars; context/history are far
 * smaller), so real clients never trip this. Iterative walk: no
 * recursion depth risk from the guard itself.
 * @param {unknown} value
 * @param {{ maxDepth?: number, maxNodes?: number, maxArrayLength?: number, maxKeysPerObject?: number, maxKeyLength?: number, maxStringLength?: number }} [opts]
 * @returns {{ ok: boolean, reason?: string }}
 */
export function validateJsonStructure(value, opts = {}) {
  const maxDepth = opts.maxDepth ?? 12;
  const maxNodes = opts.maxNodes ?? 50000;
  const maxArrayLength = opts.maxArrayLength ?? 10000;
  const maxKeysPerObject = opts.maxKeysPerObject ?? 500;
  const maxKeyLength = opts.maxKeyLength ?? 256;
  const maxStringLength = opts.maxStringLength ?? 250000;
  let nodes = 0;
  const stack = [{ value, depth: 0 }];
  while (stack.length > 0) {
    const { value: current, depth } = stack.pop();
    nodes += 1;
    if (nodes > maxNodes) return { ok: false, reason: 'too many values' };
    if (depth > maxDepth) return { ok: false, reason: 'nested too deeply' };
    if (typeof current === 'string') {
      if (current.length > maxStringLength) {
        return { ok: false, reason: 'string too long' };
      }
      continue;
    }
    if (!current || typeof current !== 'object') continue;
    if (Array.isArray(current)) {
      if (current.length > maxArrayLength) {
        return { ok: false, reason: 'array too long' };
      }
      for (const item of current) stack.push({ value: item, depth: depth + 1 });
      continue;
    }
    const keys = Object.keys(current);
    if (keys.length > maxKeysPerObject) {
      return { ok: false, reason: 'too many fields' };
    }
    for (const key of keys) {
      if (key.length > maxKeyLength) return { ok: false, reason: 'field name too long' };
      stack.push({ value: current[key], depth: depth + 1 });
    }
  }
  return { ok: true };
}

/**
 * Express middleware applying validateJsonStructure to parsed API
 * bodies. Mount after the JSON parser; bodyless requests pass.
 */
export function jsonStructureMiddleware(opts = {}) {
  return (req, res, next) => {
    if (req.body === undefined || req.body === null) {
      next();
      return;
    }
    const result = validateJsonStructure(req.body, opts);
    if (result.ok) {
      next();
      return;
    }
    sendError(
      res,
      400,
      'Request body structure is too complex.',
      'INVALID_JSON_STRUCTURE',
      req
    );
  };
}

/**
 * Cost weights for AI routes, in budget units. Analyze can make two
 * provider calls (2); grounded YouTube search is the most expensive
 * single action (3); large-input parse/import charge 2; chat and
 * catch-up charge 1. Non-AI paths cost 0 and are never charged here.
 */
const AI_ROUTE_COSTS = new Map([
  ['/api/ai/chat', 1],
  ['/api/ai/catchup', 1],
  ['/api/ai/import-plan', 2],
  ['/api/notebooklm/parse', 2],
  ['/api/youtube/analyze', 2],
  ['/api/youtube/search', 3],
]);

/** @param {unknown} pathname @returns {number} */
export function aiCostForPath(pathname) {
  return AI_ROUTE_COSTS.get(String(pathname || '')) ?? 0;
}

/**
 * In-memory daily AI budget (UTC calendar day, per instance): charges
 * cost-weighted units across all clients and rejects with 429 +
 * Retry-After once the day's cap is spent. This is a backstop for a
 * shared server key, not billing — multi-instance deployments get one
 * budget per instance, so platform limits still matter (SECURITY.md).
 * @param {{ max?: number }} [opts]
 */
export function createDailyBudget({ max = 2000 } = {}) {
  let dayKey = '';
  let spent = 0;
  return function charge(cost = 1, now = new Date()) {
    const today = now.toISOString().slice(0, 10);
    if (today !== dayKey) {
      dayKey = today;
      spent = 0;
    }
    const units = Math.max(1, Math.floor(cost) || 1);
    if (spent + units > max) {
      const midnight = Date.UTC(
        now.getUTCFullYear(),
        now.getUTCMonth(),
        now.getUTCDate() + 1
      );
      return {
        allowed: false,
        spent,
        retryAfterSec: Math.max(1, Math.ceil((midnight - now.getTime()) / 1000)),
      };
    }
    spent += units;
    return { allowed: true, spent, retryAfterSec: 0 };
  };
}

/** @param {{ max?: number, cost?: number | ((req: any) => number), message?: string }} [opts] */
export function dailyBudgetMiddleware({
  max = 2000,
  cost = 1,
  message = 'The shared AI budget for today is used up. Please try again tomorrow, add your own Gemini API key in Assistant → Engines, or use Local Coach.',
} = {}) {
  const charge = createDailyBudget({ max });
  return (req, res, next) => {
    const units = typeof cost === 'function' ? cost(req) : cost;
    if (!units || units <= 0) {
      next();
      return;
    }
    const { allowed, retryAfterSec } = charge(units);
    if (!allowed) {
      res.setHeader('Retry-After', String(retryAfterSec));
      sendError(res, 429, message, 'AI_DAILY_BUDGET_EXCEEDED', req);
      return;
    }
    next();
  };
}

/**
 * Validate an operator-configured Gemini model name. Only a strict
 * `gemini-*` identifier (optionally `models/`-prefixed) is accepted;
 * anything else (empty, whitespace, URL, shell/JSON metacharacters,
 * another vendor's model) falls back to the built-in default. The
 * configured value is never echoed to clients or health checks.
 */
const GEMINI_MODEL_PATTERN = /^(?:models\/)?gemini-[a-z0-9][a-z0-9._-]{0,63}$/;

/** @param {unknown} raw @param {string} fallback @returns {string} */
export function resolveGeminiModel(raw, fallback) {
  const value = typeof raw === 'string' ? raw.trim() : '';
  return GEMINI_MODEL_PATTERN.test(value) ? value : fallback;
}

/**
 * Classify a provider (Gemini) failure into a safe client response.
 * Server-key authentication/permission/model problems are operator
 * configuration issues, so they map to a friendly 503 — never a 401
 * that blames the end user, and never with provider internals.
 * @param {unknown} err
 * @returns {{ status: number, code: string, message: string }}
 */
export function classifyProviderError(err) {
  const rec = err && typeof err === 'object' ? err : {};
  const rawMessage = typeof rec.message === 'string' ? rec.message : '';
  const name = typeof rec.name === 'string' ? rec.name : '';
  const status = typeof rec.status === 'number' ? rec.status : undefined;

  if (
    rec.code === 'MISSING_API_KEY' ||
    rawMessage.includes('GEMINI_API_KEY') ||
    rawMessage.includes('not configured yet')
  ) {
    return {
      status: 503,
      code: 'MISSING_API_KEY',
      message:
        'Server Personal Assistant is not configured. Add your own free Gemini API key in Assistant → Engines, or use Local Coach.',
    };
  }
  if (
    status === 401 ||
    status === 403 ||
    /API_KEY_INVALID|PERMISSION_DENIED|UNAUTHENTICATED|api key not valid|invalid api key/i.test(
      rawMessage
    )
  ) {
    return {
      status: 503,
      code: 'PROVIDER_AUTH_ERROR',
      message:
        'Server Personal Assistant is unavailable right now (its AI key could not be verified). Add your own free Gemini API key in Assistant → Engines, or use Local Coach.',
    };
  }
  if (/not found|NOT_FOUND/i.test(rawMessage) && /model/i.test(rawMessage)) {
    return {
      status: 503,
      code: 'PROVIDER_UNAVAILABLE',
      message:
        'Server Personal Assistant is unavailable right now. Add your own free Gemini API key in Assistant → Engines, or use Local Coach.',
    };
  }
  if (status === 429 || rawMessage.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      code: 'PROVIDER_RATE_LIMITED',
      message:
        'Gemini rate limit or quota reached. Try again later, add your own key in Assistant → Engines, or use Local Coach.',
    };
  }
  if (
    name === 'TimeoutError' ||
    name === 'AbortError' ||
    /timeout|timed out|deadline/i.test(rawMessage)
  ) {
    return {
      status: 504,
      code: 'PROVIDER_TIMEOUT',
      message: 'The AI took too long to answer. Please try again, or use Local Coach.',
    };
  }
  if (status === 503) {
    return {
      status: 503,
      code: 'PROVIDER_UNAVAILABLE',
      message:
        'Server Personal Assistant is unavailable right now. Please try again later, or use Local Coach.',
    };
  }
  return {
    status: 500,
    code: 'PROVIDER_ERROR',
    message: 'Something went wrong. Please try again, or use Local Coach.',
  };
}

/**
 * Validate/sanitize a YouTube oEmbed payload before it is cached or
 * returned: bounded title/author, and the thumbnail must be an https
 * i.ytimg.com URL for this exact video — anything else falls back to
 * the canonical thumbnail. Returns null without a usable title.
 * @param {any} meta
 * @param {string} videoId
 */
export function sanitizeOEmbedMeta(meta, videoId) {
  if (!meta || typeof meta !== 'object') return null;
  const title = typeof meta.title === 'string' ? meta.title.trim().slice(0, 300) : '';
  if (!title) return null;
  const author =
    typeof meta.author_name === 'string' && meta.author_name.trim()
      ? meta.author_name.trim().slice(0, 200)
      : 'YouTube Creator';
  const fallbackThumbnail = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
  let thumbnailUrl = fallbackThumbnail;
  if (typeof meta.thumbnail_url === 'string' && meta.thumbnail_url.length <= 2048) {
    try {
      const parsed = new URL(meta.thumbnail_url);
      if (
        parsed.protocol === 'https:' &&
        parsed.hostname === 'i.ytimg.com' &&
        !parsed.username &&
        !parsed.password &&
        parsed.pathname.startsWith(`/vi/${videoId}/`)
      ) {
        thumbnailUrl = `https://i.ytimg.com${parsed.pathname}`;
      }
    } catch {
      // keep fallback
    }
  }
  return {
    videoId,
    url: `https://www.youtube.com/watch?v=${videoId}`,
    title,
    author,
    thumbnailUrl,
  };
}
