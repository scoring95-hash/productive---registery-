import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { buildUnifiedContextMarkdown } from '../src/components/ai/shared';

const base = {
  appName: 'Productive Registry',
  selectedDate: '2027-01-03',
  chapters: [],
  errorLog: [],
  errorLogTitle: 'Error Log',
  statusLabels: {},
  youtubeSources: [],
  sessions: [],
  sessionPlural: 'Sessions',
  pairCheck1Label: 'Notes revised',
  pairCheck2Label: 'DPP solved',
};

test('notebook export does not duplicate the app name in the heading', () => {
  const md = buildUnifiedContextMarkdown({
    ...base,
    heading: 'Productive Registry — Unified Study Source Pack',
  });
  assert.ok(md.startsWith('# Productive Registry — Unified Study Source Pack'));
  assert.ok(!md.includes('Productive Registry — Productive Registry'));
});

test('notebook export redacts credential-shaped text pasted into notes', () => {
  const fakeKey = 'AI' + 'za' + 'A'.repeat(24);
  const md = buildUnifiedContextMarkdown({
    ...base,
    localNotes: [
      { title: 'Keys', subject: 'Physics', content: `my key is ${fakeKey} keep safe` },
    ],
  });
  assert.ok(!md.includes(fakeKey));
  assert.ok(md.includes('[redacted API key]'));
});

test('notebook export keeps chapters with unknown statuses', () => {
  const md = buildUnifiedContextMarkdown({
    ...base,
    chapters: [{ subject: 'Physics', title: 'Optics', status: 'In Progress' }],
  });
  assert.ok(md.includes('### Other'));
  assert.ok(md.includes('Optics'));
});

test('notebook export discloses truncation instead of silently dropping content', () => {
  const errors = Array.from({ length: 45 }, (_, i) => ({
    subject: 'Maths',
    chapter: `Ch ${i}`,
    mistakeType: 'Silly',
    summary: 's',
    takeaway: 't',
    status: 'Revisit',
  }));
  const md = buildUnifiedContextMarkdown({
    ...base,
    errorLog: errors,
    localNotes: [{ title: 'Long', subject: 'Maths', content: 'x'.repeat(3100) }],
  });
  assert.ok(md.includes('first 40 of 45'));
  assert.ok(md.includes('truncated at 3,000 characters'));
});

test('notebook export shows an empty notes section when notes are included', () => {
  const md = buildUnifiedContextMarkdown({ ...base, localNotes: [] });
  assert.ok(md.includes('## 5. Custom Notebook Notes'));
  assert.ok(md.includes('_No custom notes in this filter yet._'));
});

test('sessions export defaults off and Private Mode export warns', () => {
  const tab = readFileSync(new URL('../src/components/ai/NotebookLMTab.tsx', import.meta.url), 'utf8');
  assert.match(tab, /const \[includeSessions, setIncludeSessions\] = useState\(false\)/);
  assert.match(tab, /Private Mode is on\. This source pack will leave the app/);
  const shared = readFileSync(new URL('../src/components/ai/shared.ts', import.meta.url), 'utf8');
  assert.match(shared, /includeSessions = false/);
});
