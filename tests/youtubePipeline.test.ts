import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { sanitizeYouTubeAnalysis } from '../src/utils/geminiHelium';

test('youtube analysis sanitizer mirrors server caps for BYOK output', () => {
  const result = sanitizeYouTubeAnalysis(
    {
      summary: 's'.repeat(3000),
      keyConcepts: [...Array.from({ length: 12 }, (_, i) => `concept ${i}`), { bad: true }],
      actionPlan: Array.from({ length: 9 }, (_, i) => `action ${i}`),
      notebookNotes: 'n'.repeat(30000),
      flashcards: [
        { question: 'Q?', answer: 'A.', formulaCue: 'f'.repeat(400), level: 'Core' },
        { question: { nested: true }, answer: 'bad' },
        { question: 'missing answer' },
        ...Array.from({ length: 8 }, (_, i) => ({ question: `Q${i}?`, answer: `A${i}.` })),
      ],
    },
    [
      { url: 'https://example.com/source', title: 'Source' },
      { url: 'javascript:alert(1)', title: 'Bad' },
    ],
    true
  );

  assert.equal(result.summary.length, 2000);
  assert.equal(result.keyConcepts.length, 8);
  assert.equal(result.actionPlan.length, 5);
  assert.equal(result.notebookNotes.length, 24000);
  assert.equal(result.flashcards.length, 6);
  assert.equal(result.flashcards[0].formulaCue?.length, 300);
  assert.deepEqual(result.citations, [{ url: 'https://example.com/source', title: 'Source' }]);
  assert.equal(result.usedTranscript, true);
});

test('youtube analyze routes both pass through the client sanitizer', () => {
  const source = readFileSync('src/utils/geminiHelium.ts', 'utf8');
  assert.match(source, /return sanitizeYouTubeAnalysis\(parsed, extractCitations/);
  assert.match(source, /return sanitizeYouTubeAnalysis\(data, data\.citations/);
});
