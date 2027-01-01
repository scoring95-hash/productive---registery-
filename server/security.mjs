// Shared abuse-protection helpers for the Express API and MCP routes.
// No external dependencies: fixed-window per-client rate limiting,
// per-client concurrency caps, same-origin checks for browser API
// calls, and safe public-URL resolution (never blindly trusting
// forwarded host headers).

const MAX_TRACKED_CLIENTS = 10000;

export function clientKey(req, trustProxy = false) {
  if (trustProxy && typeof req.ip === 'string' && req.ip) return req.ip;
  return req.socket?.remoteAddress || req.connection?.remoteAddress || 'unknown';
}

/**
 * Fixed-window rate limiter.
 * @returns {(key: string) => { allowed: boolean, retryAfterSec: number }}
 */
export function createRateLimiter({ windowMs = 60000, max = 60 } = {}) {
  const buckets = new Map();
  return function check(key) {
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
    bucket.count += 1;
    if (bucket.count > max) {
      return {
        allowed: false,
        retryAfterSec: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
      };
    }
    return { allowed: true, retryAfterSec: 0 };
  };
}

/** Express middleware: 429 with Retry-After when over the limit. */
export function rateLimitMiddleware({ windowMs = 60000, max = 60, trustProxy = false } = {}) {
  const check = createRateLimiter({ windowMs, max });
  return (req, res, next) => {
    const { allowed, retryAfterSec } = check(clientKey(req, trustProxy));
    if (!allowed) {
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
      return;
    }
    next();
  };
}

/** Express middleware: cap simultaneous in-flight requests per client. */
export function concurrencyMiddleware({ maxPerClient = 3, trustProxy = false } = {}) {
  const inflight = new Map();
  return (req, res, next) => {
    const key = clientKey(req, trustProxy);
    const current = inflight.get(key) || 0;
    if (current >= maxPerClient) {
      res.setHeader('Retry-After', '5');
      res.status(429).json({ error: 'Too many requests in progress. Please wait for the current one to finish.' });
      return;
    }
    inflight.set(key, current + 1);
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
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
 * Same-origin check for browser API routes. Requests without an Origin
 * header (curl, MCP clients, server-to-server) are allowed through to
 * rate limiting; browser cross-site requests are rejected. An explicit
 * allowlist (ALLOWED_ORIGINS) can permit additional frontends.
 */
/** @param {any} req @param {{ allowedOrigins?: string[], trustProxy?: boolean }} [opts] */
export function isAllowedOriginRequest(req, { allowedOrigins = [], trustProxy = false } = {}) {
  const fetchSite = String(headerValue(req, 'sec-fetch-site') || '').toLowerCase();
  if (fetchSite === 'cross-site') return false;
  const origin = headerValue(req, 'origin');
  if (!origin) return true;
  let originUrl;
  try {
    originUrl = new URL(origin);
  } catch {
    return false;
  }
  if (originUrl.protocol !== 'http:' && originUrl.protocol !== 'https:') return false;
  if (allowedOrigins.includes(originUrl.origin)) return true;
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

/** Parse a comma-separated origin allowlist from the environment. @returns {string[]} */
export function parseAllowedOrigins(raw) {
  return String(raw || '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      try {
        return new URL(entry).origin;
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}
