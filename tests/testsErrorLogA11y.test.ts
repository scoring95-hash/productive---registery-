import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const src = readFileSync(new URL('../src/components/TestsErrorLogView.tsx', import.meta.url), 'utf8');

test('tests and error log inputs have accessible names beyond placeholders', () => {
  for (const label of [
    'aria-expanded={showAddTest}',
    'aria-label="Maximum score"',
    'aria-label="Scope, topics, or deliverables covered"',
    'aria-label="Topic or area"',
    'aria-label="What went wrong or needs attention"',
    'aria-label="Fix or key takeaway for next time"',
    'aria-label="Edit topic or area"',
    'aria-label="Edit what went wrong"',
    'aria-label="Edit takeaway"',
  ]) assert.ok(src.includes(label), label);
});

test('score is bounded by max score and entry actions are specific', () => {
  assert.ok(src.includes('max={t.maxScore}'));
  assert.ok(src.includes('aria-label={`Edit entry: ${entry.summary}`}'));
  assert.ok(src.includes('aria-label={`Delete entry: ${entry.summary}`}'));
});
