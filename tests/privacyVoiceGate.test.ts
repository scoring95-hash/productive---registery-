import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('browser speech recognition is blocked in Private Mode and Strict Offline', () => {
  const shared = readFileSync(
    new URL('../src/components/ai/shared.ts', import.meta.url),
    'utf8'
  );
  assert.match(shared, /getPrivacyPrefs\(\)/);
  assert.match(
    shared,
    /privacy\.mode === 'private' \|\| privacy\.strictOffline/
  );
  assert.match(shared, /vendor servers/);
});
