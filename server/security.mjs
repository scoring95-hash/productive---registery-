// Shared abuse-protection helpers for the Express API and MCP routes.
// No external dependencies: fixed-window per-client rate limiting,
// per-client concurrency caps, same-origin checks for browser API
// calls, and safe public-URL resolution (never blindly trusting
// forwarded host headers).

const MAX_TRACKED_CLIENTS = 10000;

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
      res.status(429).json({ error: message, code: 'RATE_LIMITED' });
      return;
    }
    next();
  };
}

/**
 * Express middleware: cap simultaneous in-flight requests per client
 * and, when `maxGlobal` is set, across the whole server (protects the
 * shared AI budget from many clients at once).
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
      res.status(429).json({ error: message, code: 'RATE_LIMITED' });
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
  const value = String(raw || '').trim().replace(/\/+$/, '');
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
      res.status(403).json({ error: 'Cross-origin requests are not allowed.' });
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
        res.status(403).json({ error: 'Cross-origin requests are not allowed.' });
        return;
      }
      res.status(204).end();
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD' && !allowed) {
      res.status(403).json({ error: 'Cross-origin requests are not allowed.' });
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
  const configuredTrimmed = String(configured || '').trim().replace(/\/+$/, '');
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
