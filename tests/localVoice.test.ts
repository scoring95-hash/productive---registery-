import assert from 'node:assert/strict';
import test from 'node:test';
import { stripMarkdownForSpeech, truncateForSpeech } from '../src/utils/localVoice';

test('speech text removes markdown, html, urls, and table separators', () => {
  const spoken = stripMarkdownForSpeech(
    '# Plan\nRead [notes](https://example.com/a) <strong>now</strong>.\n| Physics | Optics |\n| --- | --- |'
  );
  assert.equal(spoken, 'Plan Read notes now. Physics, Optics');
});

test('speech truncation ends at a sentence or word boundary', () => {
  assert.equal(
    truncateForSpeech('First sentence is complete. Second sentence continues here.', 32),
    'First sentence is complete. …'
  );
  assert.equal(truncateForSpeech('alpha beta gamma', 11), 'alpha beta …');
});
