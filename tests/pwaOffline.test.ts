import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const sw = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
const main = readFileSync(new URL('../src/main.tsx', import.meta.url), 'utf8');
const manifest = JSON.parse(
  readFileSync(new URL('../public/manifest.webmanifest', import.meta.url), 'utf8')
);

test('service worker caches shell only, never API/MCP or non-GET', () => {
  assert.match(sw, /startsWith\('\/api\/'\)/);
  assert.match(sw, /pathname === '\/mcp'/);
  assert.match(sw, /request\.method !== 'GET'/);
  assert.match(sw, /url\.origin !== self\.location\.origin/);
  assert.match(sw, /request\.mode === 'navigate'/);
  assert.match(sw, /startsWith\('\/assets\/'\)/);
});

test('registration is web-production only, not native', () => {
  assert.match(main, /!isNativePlatform && import\.meta\.env\.PROD/);
  assert.match(main, /serviceWorker\.register\('\/sw\.js'\)/);
});

test('manifest is installable-shaped', () => {
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.scope, '/');
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length > 0);
});
