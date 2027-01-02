import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync('src/components/MonthlyFilesPanel.tsx', 'utf8');

test('empty month explains next step and blocks empty save/export', () => {
  assert.match(src, /const isEmptyMonth/);
  assert.match(src, /id="monthly-empty-hint" role="status"/);
  assert.match(src, /Log a session, task, test, or review first/);
  assert.match(src, /disabled=\{savingVault \|\| isEmptyMonth\}/);
  assert.equal((src.match(/disabled=\{isEmptyMonth\}/g) || []).length, 3);
});

test('empty vault offers direct save/open actions and accessible loading/error states', () => {
  assert.match(src, /No monthly files saved yet\. Save a month with real work/);
  assert.match(src, /Open monthly file/);
  assert.match(src, /role="status" aria-busy="true"/);
  assert.match(src, /<p role="alert"/);
  assert.match(src, /Restoring it will not add daily logs/);
});
