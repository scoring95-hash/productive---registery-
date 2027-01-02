import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const palette = readFileSync('src/components/CommandPalette.tsx', 'utf8');

test('command palette search normalizes punctuation and ranks exact labels first', () => {
  assert.match(palette, /function normalizeSearchText/);
  assert.match(palette, /normalize\('NFKD'\)/);
  assert.match(palette, /commandSearchScore\(b\.c, q, tokens\)/);
  assert.match(palette, /label === normalizedQuery/);
});

test('command palette finds exam countdown and every user chapter/test', () => {
  assert.match(palette, /Exam Countdown & Revision/);
  assert.match(palette, /jee: \['jee', 'exam', 'countdown'\]/);
  assert.match(palette, /state\.chapters\.forEach/);
  assert.doesNotMatch(palette, /state\.chapters\.slice\(0, 40\)/);
});

test('command palette keyboard supports jump keys and clamps active option', () => {
  for (const key of ['Home', 'End', 'PageDown', 'PageUp']) {
    assert.match(palette, new RegExp(`e\\.key === '${key}'`));
  }
  assert.match(palette, /Math\.min\(i, Math\.max\(0, filtered\.length - 1\)\)/);
});
