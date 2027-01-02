import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { pruneByRetention } from '../src/utils/privacy';

test('finite chat retention fails closed for undated or invalid records', () => {
  const now = Date.parse('2027-01-31T00:00:00Z');
  const items = [
    { id: 'new', updatedAt: '2027-01-30T00:00:00Z' },
    { id: 'undated' },
    { id: 'invalid', createdAt: 'not-a-date' },
  ];
  assert.deepEqual(pruneByRetention(items, 7, now).map((i) => i.id), ['new']);
  assert.equal(pruneByRetention(items, 0, now).length, 3);
});

test('plain JSON import is size-capped before reading the file', () => {
  const src = readFileSync('src/components/CustomizeView.tsx', 'utf8');
  const cap = src.indexOf('file.size > MAX_IMPORT_BYTES');
  const read = src.indexOf('reader.readAsText(file)');
  assert.ok(cap >= 0 && read > cap);
  assert.match(src, /Backup file is too large \(maximum 10 MB\)/);
});

test('privacy defaults comment matches Server AI by default', () => {
  const src = readFileSync('src/utils/privacyCrypto.ts', 'utf8');
  assert.match(src, /New installs start Balanced with Shield off/);
  assert.doesNotMatch(src, /New installs start Private/);
});
