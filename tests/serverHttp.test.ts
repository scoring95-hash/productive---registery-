import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test, { after, before } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  aiCostForPath,
  classifyProviderError,
  concurrencyMiddleware,
  createDailyBudget,
  jsonContentTypeMiddleware,
  normalizeOrigin,
  validateJsonStructure,
  parseAllowedOrigins,
  redactSensitiveText,
  requestIdMiddleware,
  resolveGeminiModel,
  sanitizeOEmbedMeta,
} from '../server/security.mjs';
import { parseYouTubeUrl, validateJsonRpcMessage } from '../server/mcp.mjs';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(rootDir, 'dist');
const hasDist = fs.existsSync(path.join(distDir, 'index.html'));

let child: ChildProcess | undefined;
let baseUrl = '';
let serverLog = '';

before(async () => {
  child = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
    cwd: rootDir,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      HOST: '127.0.0.1',
      PORT: '0', // ephemeral; the real port is parsed from stdout
      GEMINI_API_KEY: '',
      // Invalid model must fall back to the default, never crash/expose.
      GEMINI_MODEL: 'not a model; rm -rf',
      // Low static budget so the limiter test can reach 429 quickly.
      STATIC_PER_MINUTE: '40',
      ALLOWED_ORIGINS: 'https://allowed.example',
      TRUST_PROXY: '',
      PUBLIC_BASE_URL: '',
      APP_URL: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout?.on('data', (chunk) => {
    serverLog += String(chunk);
  });
  child.stderr?.on('data', (chunk) => {
    serverLog += String(chunk);
  });

  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    const match = serverLog.match(/running at http:\/\/127\.0\.0\.1:(\d+)/);
    if (match) {
      baseUrl = `http://127.0.0.1:${match[1]}`;
      return;
    }
    if (child.exitCode !== null) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Server did not start. Log:\n${serverLog}`);
});

after(async () => {
  if (!child || child.exitCode !== null) return;
  const exited = new Promise<number | null>((resolve) => {
    child?.once('exit', (code) => resolve(code));
  });
  child.kill('SIGTERM');
  let timer: ReturnType<typeof setTimeout> | undefined;
  const code = await Promise.race([
    exited,
    new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), 8000);
    }),
  ]);
  if (timer) clearTimeout(timer);
  if (code === null) child.kill('SIGKILL');
  // Graceful shutdown on SIGTERM exits cleanly.
  assert.equal(code, 0, `expected clean SIGTERM exit, log:\n${serverLog}`);
});

function postJson(pathname: string, body: unknown, headers: Record<string, string> = {}) {
  return fetch(`${baseUrl}${pathname}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

test('health is minimal and security headers are set', async () => {
  const res = await fetch(`${baseUrl}/api/health`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('x-frame-options'), 'DENY');
  assert.match(res.headers.get('content-security-policy') || '', /default-src 'self'/);
  const body = (await res.json()) as Record<string, unknown>;
  assert.equal(body.ok, true);
  assert.equal(body.geminiConfigured, false);
  assert.equal(typeof body.uptimeSec, 'number');
  assert.deepEqual(Object.keys(body).sort(), ['geminiConfigured', 'ok', 'uptimeSec']);
  assert.ok(res.headers.get('x-request-id'), 'health carries X-Request-Id');
  assert.doesNotMatch(JSON.stringify(body), /model/i);
  // Production without TRUST_PROXY warns at startup (test env leaves it unset).
  assert.match(serverLog, /TRUST_PROXY is not set in production/);
});

test('static cache headers, SPA fallback, and JSON 404 for missing files', async (t) => {
  if (!hasDist) {
    t.skip('dist/ not built in this checkout');
    return;
  }
  const asset = fs.readdirSync(path.join(distDir, 'assets')).find((f) => f.endsWith('.js'));
  assert.ok(asset, 'expected a built JS asset');
  const assetRes = await fetch(`${baseUrl}/assets/${asset}`);
  assert.equal(assetRes.status, 200);
  assert.equal(
    assetRes.headers.get('cache-control'),
    'public, max-age=31536000, immutable'
  );
  await assetRes.text();

  const indexRes = await fetch(`${baseUrl}/`, { headers: { Accept: 'text/html' } });
  assert.equal(indexRes.status, 200);
  assert.equal(indexRes.headers.get('cache-control'), 'no-cache');
  assert.match(await indexRes.text(), /<html/i);

  const spaRes = await fetch(`${baseUrl}/some/deep/route`, {
    headers: { Accept: 'text/html' },
  });
  assert.equal(spaRes.status, 200);
  assert.equal(spaRes.headers.get('cache-control'), 'no-cache');
  assert.match(await spaRes.text(), /<html/i);

  for (const missing of ['/assets/does-not-exist.js', '/missing.png', '/nope.css']) {
    const res = await fetch(`${baseUrl}${missing}`, { headers: { Accept: 'text/html' } });
    assert.equal(res.status, 404, missing);
    assert.match(res.headers.get('content-type') || '', /application\/json/);
    assert.equal(((await res.json()) as { error?: string }).error, 'Not found.');
  }

  const jsonAccept = await fetch(`${baseUrl}/some/route`, {
    headers: { Accept: 'application/json' },
  });
  assert.equal(jsonAccept.status, 404);
  await jsonAccept.text();
});

test('unknown API routes are JSON 404 and wrong methods are 405', async () => {
  const notFound = await fetch(`${baseUrl}/api/unknown-thing`, {
    headers: { 'X-Request-Id': 'test-req-123' },
  });
  assert.equal(notFound.status, 404);
  assert.equal(notFound.headers.get('x-request-id'), 'test-req-123');
  const notFoundBody = (await notFound.json()) as {
    error?: string;
    code?: string;
    requestId?: string;
  };
  assert.equal(notFoundBody.error, 'API route not found.');
  assert.equal(notFoundBody.code, 'NOT_FOUND');
  assert.equal(notFoundBody.requestId, 'test-req-123');

  const wrongMethod = await fetch(`${baseUrl}/api/ai/chat`);
  assert.equal(wrongMethod.status, 405);
  assert.match(wrongMethod.headers.get('allow') || '', /POST/);
  await wrongMethod.text();
});

test('Capacitor and allowlisted origins may call /api; other cross-origin is rejected', async () => {
  for (const origin of [
    'https://localhost',
    'http://localhost',
    'capacitor://localhost',
    'https://allowed.example',
  ]) {
    const preflight = await fetch(`${baseUrl}/api/ai/chat`, {
      method: 'OPTIONS',
      headers: {
        Origin: origin,
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'content-type',
      },
    });
    assert.equal(preflight.status, 204, origin);
    assert.equal(preflight.headers.get('access-control-allow-origin'), origin);
    assert.match(preflight.headers.get('vary') || '', /Origin/i);
    await preflight.text();

    // Empty body reaches validation (400), proving the origin gate passed.
    const res = await postJson('/api/ai/chat', {}, { Origin: origin });
    assert.equal(res.status, 400, origin);
    assert.equal(res.headers.get('access-control-allow-origin'), origin);
    await res.text();
  }

  const evilPreflight = await fetch(`${baseUrl}/api/ai/chat`, {
    method: 'OPTIONS',
    headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST' },
  });
  assert.equal(evilPreflight.status, 403);
  assert.equal(evilPreflight.headers.get('access-control-allow-origin'), null);
  assert.match(evilPreflight.headers.get('vary') || '', /Origin/i);
  await evilPreflight.text();

  const evilPost = await postJson(
    '/api/ai/chat',
    { message: 'hi' },
    { Origin: 'https://evil.example', 'Sec-Fetch-Site': 'cross-site' }
  );
  assert.equal(evilPost.status, 403);
  assert.equal(evilPost.headers.get('access-control-allow-origin'), null);
  await evilPost.text();

  // Lookalike Capacitor origins are not the exact allowlisted origins.
  const lookalike = await postJson(
    '/api/ai/chat',
    { message: 'hi' },
    { Origin: 'https://localhost.evil.example' }
  );
  assert.equal(lookalike.status, 403);
  await lookalike.text();
});

test('origin parsing drops wildcards and keeps capacitor origin exact', () => {
  assert.equal(normalizeOrigin('*'), null);
  assert.equal(normalizeOrigin('https://*.example'), null);
  assert.equal(normalizeOrigin('capacitor://localhost'), 'capacitor://localhost');
  assert.deepEqual(parseAllowedOrigins('*, https://a.example/path, capacitor://localhost'), [
    'https://a.example',
    'capacitor://localhost',
  ]);
});

test('credential-shaped text is redacted, normal text survives', () => {
  const fakeGoogleKey = `AIza${'A'.repeat(35)}`;
  const redacted = redactSensitiveText(
    `key ${fakeGoogleKey} password: hunter2secret Bearer abcdefgh12345678 ` +
      'see https://example.test/?api_key=supersecretvalue and mail person@example.com'
  );
  assert.doesNotMatch(redacted, /AIza|hunter2secret|abcdefgh12345678|supersecretvalue|person@example\.com/);
  assert.match(redacted, /\[redacted/);
  assert.equal(
    redactSensitiveText('Revise rotational mechanics chapter 4 tomorrow'),
    'Revise rotational mechanics chapter 4 tomorrow'
  );
});

test('API POSTs with a non-JSON body are 415; request ids are validated', async () => {
  const wrongType = await fetch(`${baseUrl}/api/ai/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain', 'X-Request-Id': 'req-415' },
    body: 'message=hi',
  });
  assert.equal(wrongType.status, 415);
  const wrongBody = (await wrongType.json()) as {
    error?: string;
    code?: string;
    requestId?: string;
  };
  assert.equal(wrongBody.code, 'UNSUPPORTED_MEDIA_TYPE');
  assert.equal(wrongBody.requestId, 'req-415');

  // MCP answers the same guard in-protocol.
  const mcpWrongType = await fetch(`${baseUrl}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain' },
    body: 'ping',
  });
  assert.equal(mcpWrongType.status, 415);
  const mcpBody = (await mcpWrongType.json()) as { error?: { code?: number } };
  assert.equal(mcpBody.error?.code, -32600);

  // A bogus inbound request id is replaced, never echoed.
  const bogus = await fetch(`${baseUrl}/api/health`, {
    headers: { 'X-Request-Id': 'x'.repeat(200) },
  });
  assert.equal(bogus.status, 200);
  assert.match(
    bogus.headers.get('x-request-id') || '',
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
  );
  await bogus.text();

  // Missing-key chat error keeps the consistent shape + code.
  const noKey = await postJson('/api/ai/chat', { message: 'hello' });
  assert.equal(noKey.status, 503);
  const noKeyBody = (await noKey.json()) as {
    error?: string;
    code?: string;
    requestId?: string;
  };
  assert.equal(noKeyBody.code, 'MISSING_API_KEY');
  assert.ok(noKeyBody.requestId);
  assert.equal(noKeyBody.requestId, noKey.headers.get('x-request-id'));
});

test('JSON structure guard caps depth/nodes/arrays/keys/strings', async () => {
  assert.equal(validateJsonStructure({ message: 'hi', history: [{ role: 'user' }] }).ok, true);
  let deep: unknown = 'leaf';
  for (let i = 0; i < 20; i += 1) deep = { child: deep };
  assert.equal(validateJsonStructure(deep).ok, false);
  assert.equal(validateJsonStructure({ items: Array.from({ length: 10001 }, () => 1) }).ok, false);
  assert.equal(
    validateJsonStructure(Object.fromEntries(Array.from({ length: 501 }, (_, i) => [`k${i}`, i]))).ok,
    false
  );
  assert.equal(validateJsonStructure({ ['k'.repeat(257)]: 1 }).ok, false);
  assert.equal(validateJsonStructure({ text: 'x'.repeat(250001) }).ok, false);
  // Legitimate largest payloads (80k import text) stay well under caps.
  assert.equal(validateJsonStructure({ text: 'x'.repeat(80000) }).ok, true);

  const rejected = await postJson('/api/ai/chat', deep as Record<string, unknown>);
  assert.equal(rejected.status, 400);
  const body = (await rejected.json()) as { code?: string; requestId?: string };
  assert.equal(body.code, 'INVALID_JSON_STRUCTURE');
  assert.ok(body.requestId);
});

test('GEMINI_MODEL validation, AI cost weights, and daily budget', () => {
  assert.equal(resolveGeminiModel('gemini-2.5-flash', 'gemini-helium'), 'gemini-2.5-flash');
  assert.equal(
    resolveGeminiModel('models/gemini-2.5-pro', 'gemini-helium'),
    'models/gemini-2.5-pro'
  );
  for (const bad of ['', '  ', 'gpt-4o', 'gemini flash', 'https://evil.example/x', 'gemini-../x', null, 42]) {
    assert.equal(resolveGeminiModel(bad, 'gemini-helium'), 'gemini-helium', String(bad));
  }

  assert.equal(aiCostForPath('/api/youtube/analyze'), 2);
  assert.equal(aiCostForPath('/api/youtube/search'), 3);
  assert.ok(aiCostForPath('/api/youtube/search') > aiCostForPath('/api/youtube/analyze'));
  assert.equal(aiCostForPath('/api/ai/chat'), 1);
  assert.equal(aiCostForPath('/api/youtube/oembed'), 0);
  assert.equal(aiCostForPath('/api/health'), 0);

  const charge = createDailyBudget({ max: 5 });
  const day1 = new Date('2027-01-03T12:00:00Z');
  assert.equal(charge(3, day1).allowed, true); // search
  assert.equal(charge(2, day1).allowed, true); // analyze -> cap reached
  const blocked = charge(1, day1);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSec > 0 && blocked.retryAfterSec <= 12 * 3600);
  // Next UTC day resets.
  assert.equal(charge(1, new Date('2027-01-04T00:00:01Z')).allowed, true);
});

test('provider auth errors map to friendly 503, never 401', () => {
  for (const err of [
    Object.assign(new Error('API_KEY_INVALID'), { status: 400 }),
    Object.assign(new Error('PERMISSION_DENIED'), { status: 403 }),
    Object.assign(new Error('unauthorized'), { status: 401 }),
    new Error('API key not valid. Please pass a valid API key.'),
  ]) {
    const classified = classifyProviderError(err);
    assert.equal(classified.status, 503, err.message);
    assert.equal(classified.code, 'PROVIDER_AUTH_ERROR');
    assert.doesNotMatch(classified.message, /API_KEY_INVALID|PERMISSION_DENIED/);
  }
  assert.equal(classifyProviderError(new Error('RESOURCE_EXHAUSTED')).status, 429);
  assert.equal(
    classifyProviderError(Object.assign(new Error('slow'), { name: 'TimeoutError' })).status,
    504
  );
  assert.equal(classifyProviderError(new Error('model gemini-x not found')).status, 503);
  assert.equal(classifyProviderError(new Error('boom')).status, 500);
});

test('normalizeOrigin caps input and needs no polynomial regex (CodeQL #21)', () => {
  assert.equal(normalizeOrigin('https://example.com///'), 'https://example.com');
  assert.equal(normalizeOrigin('https://example.com/path/'), 'https://example.com');
  assert.equal(normalizeOrigin(`https://example.com/${'/'.repeat(5000)}`), null);
  assert.equal(normalizeOrigin('/'.repeat(100000)), null);
  assert.equal(normalizeOrigin('capacitor://localhost/'), 'capacitor://localhost');
  const source = fs.readFileSync(path.join(rootDir, 'server/security.mjs'), 'utf8');
  assert.doesNotMatch(source, /replace\(\/\\\/\+\$\//);
});

test('oEmbed meta sanitization bounds fields and thumbnail host', () => {
  const meta = sanitizeOEmbedMeta(
    {
      title: `  ${'T'.repeat(500)}  `,
      author_name: 'A'.repeat(500),
      thumbnail_url: 'https://evil.example/vi/dQw4w9WgXcQ/hqdefault.jpg',
    },
    'dQw4w9WgXcQ'
  );
  assert.equal(meta?.title.length, 300);
  assert.equal(meta?.author.length, 200);
  assert.equal(meta?.thumbnailUrl, 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg');
  assert.equal(sanitizeOEmbedMeta({ title: '' }, 'dQw4w9WgXcQ'), null);
  assert.equal(sanitizeOEmbedMeta(null, 'dQw4w9WgXcQ'), null);
  // Singleflight + response bounds are wired in the server.
  const source = fs.readFileSync(path.join(rootDir, 'server.ts'), 'utf8');
  assert.match(source, /oembedInflight/);
  assert.match(source, /OEMBED_MAX_BYTES/);
  assert.match(source, /redirect: 'manual'/);
  // Provider cancellation/deadline + output caps are wired on AI routes.
  assert.match(source, /createProviderContext/);
  assert.ok((source.match(/signal: ctx\.signal/g) ?? []).length >= 7);
  assert.match(source, /ctx\.clientGone/);
  assert.match(source, /capProviderText/);
  assert.match(source, /capProviderFlashcards/);
  assert.match(source, /max_output_tokens/);
  assert.match(source, /chargeDailyBudget\(req, res\)/);
});

test('MCP tParam regexes are bounded and clamped (CodeQL #8/#9/#10)', () => {
  const parsed = parseYouTubeUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1h2m3s');
  assert.equal(parsed.isValid, true);
  assert.equal(parsed.startSeconds, 3723);
  assert.equal(
    parseYouTubeUrl('https://youtu.be/dQw4w9WgXcQ?t=999999999').startSeconds,
    7 * 24 * 3600
  );
  // Adversarial digit runs return quickly with a clamped/zero start.
  const evil = `https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=${'9'.repeat(5000)}h`;
  const started = Date.now();
  const evilParsed = parseYouTubeUrl(evil);
  assert.ok(Date.now() - started < 1000);
  assert.ok((evilParsed.startSeconds ?? 0) <= 7 * 24 * 3600);
  assert.equal(parseYouTubeUrl(`https://example.com/${'a'.repeat(5000)}`).isValid, false);
  // Playlist ids are validated before interpolation; non-YouTube hosts rejected.
  assert.equal(
    parseYouTubeUrl('https://evil.example/playlist?list=PL1234567890abcdef').isValid,
    false
  );
  const source = fs.readFileSync(path.join(rootDir, 'server/mcp.mjs'), 'utf8');
  assert.match(source, /\\d\{1,4\}\)h/);
  assert.match(source, /\\d\{1,5\}\)m/);
  assert.match(source, /\\d\{1,6\}\)s/);
  assert.doesNotMatch(source, /\(\\d\+\)[hms]/);
});

test('MCP JSON-RPC shape validation rejects malformed messages', async () => {
  assert.equal(validateJsonRpcMessage({ jsonrpc: '2.0', id: 1, method: 'ping' }).ok, true);
  assert.equal(
    validateJsonRpcMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }).ok,
    true
  );
  for (const bad of [
    null,
    'ping',
    [],
    { id: 1, method: 'ping' },
    { jsonrpc: '1.0', id: 1, method: 'ping' },
    { jsonrpc: '2.0', id: { evil: true }, method: 'ping' },
    { jsonrpc: '2.0', id: 1, method: '' },
    { jsonrpc: '2.0', id: 1, method: 'ping', params: [1, 2] },
    { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'x', arguments: [] } },
    { jsonrpc: '2.0', id: 1, method: 'resources/read', params: {} },
  ]) {
    assert.equal(validateJsonRpcMessage(bad).ok, false, JSON.stringify(bad));
  }

  const badId = await postJson('/mcp', {
    jsonrpc: '2.0',
    id: { evil: true },
    method: 'ping',
  });
  assert.equal(badId.status, 200);
  const badIdBody = (await badId.json()) as { id?: unknown; error?: { code?: number } };
  assert.equal(badIdBody.id, null);
  assert.equal(badIdBody.error?.code, -32600);

  const notification = await postJson('/mcp', {
    jsonrpc: '2.0',
    method: 'notifications/initialized',
  });
  assert.equal(notification.status, 202);
  await notification.text();

  // Concurrency cap is wired into the POST chain.
  const source = fs.readFileSync(path.join(rootDir, 'server/mcp.mjs'), 'utf8');
  assert.match(source, /mcpConcurrency/);
  assert.match(source, /MCP_CONCURRENCY_GLOBAL/);
});

test('JSON content-type and request-id middleware units', () => {
  const mockRes = () => {
    const res: Record<string, unknown> = {
      headers: {} as Record<string, string>,
      statusCode: 0,
      body: undefined,
      setHeader(k: string, v: string) {
        (this.headers as Record<string, string>)[k] = v;
      },
      status(code: number) {
        this.statusCode = code;
        return this;
      },
      json(body: unknown) {
        this.body = body;
        return this;
      },
    };
    return res;
  };

  const guard = jsonContentTypeMiddleware();
  let nextCalls = 0;
  const next = () => {
    nextCalls += 1;
  };
  guard(
    { method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8', 'content-length': '2' } },
    mockRes(),
    next
  );
  guard({ method: 'GET', headers: {} }, mockRes(), next);
  guard({ method: 'POST', headers: {} }, mockRes(), next); // bodyless
  assert.equal(nextCalls, 3);
  const rejected = mockRes();
  guard(
    { method: 'POST', headers: { 'content-type': 'text/plain', 'content-length': '5' }, requestId: 'r1' },
    rejected,
    next
  );
  assert.equal(nextCalls, 3);
  assert.equal(rejected.statusCode, 415);
  assert.deepEqual(rejected.body, {
    error: 'Content-Type must be application/json.',
    code: 'UNSUPPORTED_MEDIA_TYPE',
    requestId: 'r1',
  });

  const idMiddleware = requestIdMiddleware();
  const req: Record<string, unknown> = { headers: { 'x-request-id': 'good-id_1.2' } };
  const res = mockRes();
  idMiddleware(req, res, next);
  assert.equal(req.requestId, 'good-id_1.2');
  assert.equal((res.headers as Record<string, string>)['X-Request-Id'], 'good-id_1.2');

  // Concurrency cap: second in-flight request from a client is 429
  // until the first finishes (MCP POST chain uses this middleware).
  const concurrency = concurrencyMiddleware({ maxPerClient: 1, maxGlobal: 10 });
  const makeReqRes = () => {
    const listeners: Record<string, Array<() => void>> = {};
    const r = mockRes() as Record<string, unknown>;
    r.on = (event: string, cb: () => void) => {
      (listeners[event] ??= []).push(cb);
    };
    return {
      req: { headers: {}, socket: { remoteAddress: '203.0.113.7' } },
      res: r,
      finish: () => (listeners.finish ?? []).forEach((cb) => cb()),
    };
  };
  let concurrencyNext = 0;
  const cNext = () => {
    concurrencyNext += 1;
  };
  const first = makeReqRes();
  concurrency(first.req, first.res, cNext);
  const second = makeReqRes();
  concurrency(second.req, second.res, cNext);
  assert.equal(concurrencyNext, 1);
  assert.equal(second.res.statusCode, 429);
  first.finish();
  const third = makeReqRes();
  concurrency(third.req, third.res, cNext);
  assert.equal(concurrencyNext, 2);
});

test('expensive AI routes have a stricter per-IP sublimit', async () => {
  // Validation fails (400) before any provider call, but each attempt
  // still charges the expensive-route limiter (default 6/minute).
  for (let i = 0; i < 6; i += 1) {
    const res = await postJson('/api/youtube/search', {});
    assert.equal(res.status, 400, `attempt ${i + 1}`);
    await res.text();
  }
  const blocked = await postJson('/api/youtube/search', {});
  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers.get('retry-after')) >= 1);
  const body = (await blocked.json()) as { error?: string; code?: string };
  assert.match(body.error || '', /heavier AI action/);
  assert.equal(body.code, 'RATE_LIMITED');
});

test('MCP discovery, tool-args cap, and batch-charged rate limiting', async () => {
  const discovery = await fetch(`${baseUrl}/.well-known/mcp.json`);
  assert.equal(discovery.status, 200);
  assert.equal(discovery.headers.get('access-control-allow-origin'), null);
  const discoveryBody = (await discovery.json()) as { endpoint?: string };
  assert.match(discoveryBody.endpoint || '', /\/mcp$/);

  const info = await fetch(`${baseUrl}/mcp`);
  assert.equal(info.status, 200);
  await info.text();

  const ping = (id: number) => ({ jsonrpc: '2.0', id, method: 'ping' });
  // First batch: 9 pings + one oversized tool call (args > 256 KiB).
  const oversized = {
    jsonrpc: '2.0',
    id: 99,
    method: 'tools/call',
    params: {
      name: 'generate_recall_cards',
      arguments: { notes: 'x'.repeat(300 * 1024) },
    },
  };
  const firstBatch = [...Array.from({ length: 9 }, (_, i) => ping(i + 1)), oversized];
  const first = await postJson('/mcp', firstBatch);
  assert.equal(first.status, 200);
  const firstBody = (await first.json()) as Array<{
    id?: number;
    result?: { isError?: boolean; content?: Array<{ text?: string }> };
  }>;
  assert.equal(firstBody.length, 10);
  const oversizedResult = firstBody.find((entry) => entry.id === 99);
  assert.equal(oversizedResult?.result?.isError, true);
  assert.match(oversizedResult?.result?.content?.[0]?.text || '', /too large/);

  // Batches charge per message: repeated batches of 10 must hit the
  // 60/minute cap within a few requests (earlier tests in this file
  // already consumed a few units of the same per-IP budget).
  let blocked: Response | undefined;
  let batchesOk = 0;
  for (let batch = 0; batch < 8 && !blocked; batch += 1) {
    const res = await postJson(
      '/mcp',
      Array.from({ length: 10 }, (_, i) => ping(batch * 10 + i + 1))
    );
    if (res.status === 429) {
      blocked = res;
    } else {
      assert.equal(res.status, 200, `batch ${batch + 2}`);
      batchesOk += 1;
      await res.text();
    }
  }
  assert.ok(blocked, 'batch-charged limiter should eventually block');
  assert.ok(batchesOk >= 3, `expected several batches through, got ${batchesOk}`);
  assert.ok(Number(blocked.headers.get('retry-after')) >= 1);
  const blockedBody = (await blocked.json()) as { code?: string; requestId?: string };
  assert.equal(blockedBody.code, 'RATE_LIMITED');
  assert.ok(blockedBody.requestId);
});

test('static assets and SPA shell are rate-limited (CodeQL #2/#22)', async (t) => {
  if (!hasDist) {
    t.skip('dist/ not built in this checkout');
    return;
  }
  // Test server runs with STATIC_PER_MINUTE=40; earlier tests used a
  // handful. Repeated shell loads must eventually get a shaped 429.
  let blocked: Response | undefined;
  for (let i = 0; i < 80 && !blocked; i += 1) {
    const res = await fetch(`${baseUrl}/`, { headers: { Accept: 'text/html' } });
    if (res.status === 429) {
      blocked = res;
    } else {
      assert.equal(res.status, 200, `shell load ${i + 1}`);
      await res.text();
    }
  }
  assert.ok(blocked, 'static/SPA limiter should eventually block');
  assert.ok(Number(blocked.headers.get('retry-after')) >= 1);
  const body = (await blocked.json()) as { error?: string; code?: string; requestId?: string };
  assert.equal(body.code, 'RATE_LIMITED');
  assert.ok(body.requestId);

  // The limiter sits in both route chains, incl. the SPA fallback.
  const source = fs.readFileSync(path.join(rootDir, 'server.ts'), 'utf8');
  assert.match(source, /app\.use\(\s*staticRateLimit,\s*express\.static/);
  assert.match(source, /app\.get\('\*', spaRateLimit,/);
});
