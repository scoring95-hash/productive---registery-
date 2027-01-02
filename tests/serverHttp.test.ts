import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test, { after, before } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  normalizeOrigin,
  parseAllowedOrigins,
  redactSensitiveText,
} from '../server/security.mjs';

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
  const notFound = await fetch(`${baseUrl}/api/unknown-thing`);
  assert.equal(notFound.status, 404);
  assert.equal(((await notFound.json()) as { error?: string }).error, 'API route not found.');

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

  // Five more batches of 10 bring the charged total to 60/minute.
  for (let batch = 0; batch < 5; batch += 1) {
    const res = await postJson(
      '/mcp',
      Array.from({ length: 10 }, (_, i) => ping(batch * 10 + i + 1))
    );
    assert.equal(res.status, 200, `batch ${batch + 2}`);
    await res.text();
  }
  const blocked = await postJson('/mcp', ping(1000));
  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers.get('retry-after')) >= 1);
  await blocked.text();
});
