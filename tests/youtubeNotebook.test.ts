import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  buildYouTubeEmbedUrl,
  extractTimestampsFromNotes,
  parseYouTubeUrl,
  tryParseTimestampToSeconds,
  youtubeLogDurationMin,
} from '../src/utils/youtube';
import {
  createLocalNoteId,
  findDuplicateCustomNote,
  flashcardFingerprint,
  MAX_LOCAL_NOTES,
  saveLocalCustomNotes,
  truncateNoteContent,
  type LocalCustomNote,
} from '../src/utils/notebookEngine';

const read = (path: string) => readFileSync(path, 'utf8');

test('timestamp parsing rejects garbage instead of collapsing to 00:00', () => {
  assert.equal(tryParseTimestampToSeconds('04:32'), 272);
  assert.equal(tryParseTimestampToSeconds('90:00'), 5400);
  assert.equal(tryParseTimestampToSeconds('1:02:15'), 3735);
  assert.equal(tryParseTimestampToSeconds('1h2m3s'), 3723);
  assert.equal(tryParseTimestampToSeconds('0'), 0);
  assert.equal(tryParseTimestampToSeconds('99:99'), null);
  assert.equal(tryParseTimestampToSeconds('1:99:00'), null);
  assert.equal(tryParseTimestampToSeconds('12:'), null);
  assert.equal(tryParseTimestampToSeconds(':30'), null);
  assert.equal(tryParseTimestampToSeconds('abc1h'), null);
  assert.equal(tryParseTimestampToSeconds('-5'), null);
  assert.equal(tryParseTimestampToSeconds('99999999'), null);
});

test('explicit t=0 is distinguishable from no start time (resume correctness)', () => {
  const restart = parseYouTubeUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=0');
  assert.equal(restart.hasStartSeconds, true);
  assert.equal(restart.startSeconds, 0);
  const plain = parseYouTubeUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.equal(plain.hasStartSeconds, false);
  const offset = parseYouTubeUrl('https://youtu.be/dQw4w9WgXcQ?t=1m30s');
  assert.equal(offset.hasStartSeconds, true);
  assert.equal(offset.startSeconds, 90);
});

test('embed URL validates ids and clamps start position', () => {
  assert.equal(buildYouTubeEmbedUrl('bad" onload="x'), null);
  assert.match(
    buildYouTubeEmbedUrl('dQw4w9WgXcQ', undefined, Number.POSITIVE_INFINITY) ?? '',
    /youtube-nocookie\.com\/embed\/dQw4w9WgXcQ/
  );
  assert.doesNotMatch(buildYouTubeEmbedUrl('dQw4w9WgXcQ', undefined, -10) ?? '', /start=/);
});

test('timestamp cues skip invalid clock components', () => {
  const cues = extractTimestampsFromNotes('[99:99] bogus\n[04:32] real\n[100:00] long lecture');
  assert.deepEqual(
    cues.map((c) => c.seconds),
    [272, 6000]
  );
});

test('logged duration comes from elapsed time, never resume position', () => {
  assert.equal(youtubeLogDurationMin(0, 45), 45);
  assert.equal(youtubeLogDurationMin(30, 45), 45);
  assert.equal(youtubeLogDurationMin(600, 45), 10);
  assert.equal(youtubeLogDurationMin(90, 45), 2);
  assert.equal(youtubeLogDurationMin(10_000_000, 45), 600);
  assert.equal(youtubeLogDurationMin(Number.NaN, 0), 45);
});

test('note ids are unique even within one millisecond', () => {
  const ids = new Set(Array.from({ length: 1000 }, () => createLocalNoteId()));
  assert.equal(ids.size, 1000);
});

test('note truncation and duplicate detection are explicit', () => {
  const long = truncateNoteContent('x'.repeat(30000));
  assert.equal(long.truncated, true);
  assert.equal(long.originalLength, 30000);
  assert.equal(long.content.length, 24000);

  const notes: LocalCustomNote[] = [
    {
      id: 'n-1',
      title: 'Optics',
      subject: 'Physics',
      content: 'Lens formula',
      createdAt: '2027-01-01T00:00:00.000Z',
    },
  ];
  assert.equal(
    findDuplicateCustomNote(notes, { title: ' optics ', subject: 'physics', content: 'Lens formula' })?.id,
    'n-1'
  );
  assert.equal(
    findDuplicateCustomNote(notes, { title: 'Optics', subject: 'Physics', content: 'Different' }),
    undefined
  );
  assert.equal(flashcardFingerprint(' Q? ', 'A'), flashcardFingerprint('q?', 'a'));
});

test('saving over the note cap reports how many were dropped', () => {
  const notes: LocalCustomNote[] = Array.from({ length: MAX_LOCAL_NOTES + 5 }, (_, i) => ({
    id: `n-${i}`,
    title: `Note ${i}`,
    subject: 'Physics',
    content: 'x',
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: new Date(Date.UTC(2027, 0, 1, 0, i)).toISOString(),
  }));
  const result = saveLocalCustomNotes(notes);
  assert.equal(result.keptCount, MAX_LOCAL_NOTES);
  assert.equal(result.droppedCount, 5);
});

test('youtube tab guards stale async work, duplicate logs/cards, and keeps PR31/privacy behavior', () => {
  const youtube = read('src/components/ai/YouTubeStudioTab.tsx');
  assert.match(youtube, /titleFetchGenRef/);
  assert.match(youtube, /analysisGenRef/);
  assert.match(youtube, /invalidatePendingAsync/);
  assert.match(youtube, /sessionAlreadyLogged/);
  assert.match(youtube, /watchElapsedSec/);
  assert.match(youtube, /unsentFlashcards/);
  assert.match(youtube, /parsed\.hasStartSeconds/);
  assert.match(youtube, /referrerPolicy="strict-origin-when-cross-origin"/);
  assert.match(youtube, /ytSessionMemoryCache/);
  assert.doesNotMatch(youtube, /sessionStorage\.setItem|localStorage\.setItem/);
});

test('notebook tab warns on save/truncation and guards stale ask/parse/audio work', () => {
  const notebook = read('src/components/ai/NotebookLMTab.tsx');
  assert.match(notebook, /noteSaveWarning/);
  assert.match(notebook, /ensureNoteCapacity/);
  assert.match(notebook, /openDuplicateIfExists/);
  assert.match(notebook, /nbImportWarning/);
  assert.match(notebook, /askGenRef/);
  assert.match(notebook, /parseGenRef/);
  assert.match(notebook, /audioGenRef/);
  assert.match(notebook, /unsentStudioCards/);
  assert.match(notebook, /unsentNbCards/);
  assert.match(notebook, /newNbTasks/);
  assert.match(notebook, /notesDirtyRef/);
});
