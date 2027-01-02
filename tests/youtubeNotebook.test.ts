import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  buildYouTubeEmbedUrl,
  extractTimestampsFromNotes,
  parseYouTubeUrl,
  tryParseTimestampToSeconds,
  validateYouTubeEmbedUrl,
  validateYouTubeThumbnailUrl,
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

test('embed URL is re-validated at the iframe sink (CodeQL DOM text as HTML)', () => {
  // Valid embeds are rebuilt from validated parts only.
  assert.equal(
    validateYouTubeEmbedUrl(
      'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&start=90&autoplay=1'
    ),
    'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&modestbranding=1&start=90&autoplay=1'
  );
  assert.match(
    validateYouTubeEmbedUrl('https://www.youtube.com/embed/dQw4w9WgXcQ') ?? '',
    /^https:\/\/www\.youtube\.com\/embed\/dQw4w9WgXcQ\?/
  );
  assert.match(
    validateYouTubeEmbedUrl(
      'https://www.youtube-nocookie.com/embed/videoseries?list=PL1234567890abcdef'
    ) ?? '',
    /embed\/videoseries\?.*list=PL1234567890abcdef/
  );
  // Untrusted params never survive the rebuild.
  const rebuilt = validateYouTubeEmbedUrl(
    'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=1&evil=%3Cscript%3E&start=abc'
  );
  assert.doesNotMatch(rebuilt ?? '', /evil|script|start=/);
  // Everything else renders no player.
  for (const bad of [
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'http://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
    'https://evil.example/embed/dQw4w9WgXcQ',
    'https://www.youtube.com.evil.example/embed/dQw4w9WgXcQ',
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://www.youtube.com/embed/short',
    'https://user:pass@www.youtube.com/embed/dQw4w9WgXcQ',
    'https://www.youtube.com:8443/embed/dQw4w9WgXcQ',
    'https://www.youtube-nocookie.com/embed/videoseries',
    '',
    null,
    undefined,
    42,
    `https://www.youtube.com/embed/dQw4w9WgXcQ?x=${'a'.repeat(3000)}`,
  ]) {
    assert.equal(validateYouTubeEmbedUrl(bad), null, String(bad).slice(0, 60));
  }
  // The component actually uses the validated value at the sink.
  const tab = read('src/components/ai/YouTubeStudioTab.tsx');
  assert.match(tab, /const safeEmbedUrl = useMemo\(\(\) => validateYouTubeEmbedUrl\(embedUrl\)/);
  assert.match(tab, /src=\{safeEmbedUrl\}/);
  assert.doesNotMatch(tab, /src=\{embedUrl\}/);
});

test('thumbnail URL is re-validated at the img sink (CodeQL #4)', () => {
  assert.equal(
    validateYouTubeThumbnailUrl(
      'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg?sqp=abc',
      'dQw4w9WgXcQ'
    ),
    'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg'
  );
  const placeholder = validateYouTubeThumbnailUrl('javascript:alert(1)');
  assert.match(placeholder, /^data:image\/svg\+xml/);
  for (const bad of [
    'javascript:alert(1)',
    'data:image/svg+xml,<svg onload=alert(1)>',
    'http://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
    'https://i.ytimg.com.evil.example/vi/dQw4w9WgXcQ/hqdefault.jpg',
    'https://evil.example/vi/dQw4w9WgXcQ/hqdefault.jpg',
    'https://i.ytimg.com/vi/dQw4w9WgXcQ/evil.svg',
    'https://user:pass@i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
    '',
    null,
    undefined,
  ]) {
    // Falls back to the canonical thumbnail for the known video.
    assert.equal(
      validateYouTubeThumbnailUrl(bad, 'dQw4w9WgXcQ'),
      'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
      String(bad)
    );
  }
  // A thumbnail for a different video than the saved entry is rejected.
  assert.equal(
    validateYouTubeThumbnailUrl(
      'https://i.ytimg.com/vi/AAAAAAAAAAA/hqdefault.jpg',
      'dQw4w9WgXcQ'
    ),
    'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg'
  );
  const tab = read('src/components/ai/YouTubeStudioTab.tsx');
  assert.match(tab, /src=\{validateYouTubeThumbnailUrl\(vid\.thumbnailUrl, vid\.videoId\)\}/);
  assert.doesNotMatch(tab, /src=\{vid\.thumbnailUrl\}/);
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

test('youtube summarize destination is truthful and playlist-only disables cloud analyze', () => {
  const youtube = read('src/components/ai/YouTubeStudioTab.tsx');
  // Playlist-only drafts never reach the cloud route.
  assert.match(youtube, /const playlistOnly = ytDraft\.videoId\.startsWith\('pl-'\)/);
  assert.match(youtube, /!networkBlocked && cloudReady && !playlistOnly/);
  assert.match(youtube, /Playlist-only draft: cloud analyze is disabled\. Open a specific video/);
  assert.match(youtube, /playlist-only drafts cannot use cloud analyze/);
  // Private Mode / Shield and unready cloud stay on-device; copy says so.
  assert.match(youtube, /privacy\.strictOffline \|\| privacy\.mode === 'private'/);
  assert.match(youtube, /summarizeDestination/);
  assert.match(youtube, /Destination: this device only/);
  assert.match(youtube, /Destination: cloud \$\{GEMINI_HELIUM_LABEL\}/);
  // Draft stays memory-only and the embed keeps its referrer policy.
  assert.match(youtube, /ytSessionMemoryCache/);
  assert.doesNotMatch(youtube, /sessionStorage\.setItem\(YT|localStorage\.setItem/);
  assert.match(youtube, /referrerPolicy="strict-origin-when-cross-origin"/);
});

test('youtube generated cards lead to Recall with a real due-review count', () => {
  const youtube = read('src/components/ai/YouTubeStudioTab.tsx');
  assert.match(youtube, /Next step: review these cards in/);
  assert.match(youtube, /generatedCardsInRecall/);
  assert.match(youtube, /isReviewDue\(c, getTodayKey\(\)\)/);
  assert.match(youtube, /due for review now/);
  assert.match(youtube, /none are due yet/);
  assert.match(youtube, /First scheduled review is tomorrow/);
  assert.doesNotMatch(youtube, /sessionStorage\.setItem|localStorage\.setItem/);
  assert.match(youtube, /setActiveTab\('grill'\)/);
  // No invented rewards for generating/sending cards.
  assert.doesNotMatch(youtube, /\bXP\b|experience points/i);
});

test('notebook empty states, checked clarity, and export readiness', () => {
  const notebook = read('src/components/ai/NotebookLMTab.tsx');
  assert.match(notebook, /No sources yet — start with one/);
  assert.match(notebook, /Clear search &amp; filter/);
  assert.match(notebook, /No sources are checked, so Ask, Guide, Cards &amp; Audio have/);
  assert.match(notebook, /sources checked/);
  assert.match(notebook, /words in checked sources/);
  assert.match(notebook, /Unchecked sources are left out of those tools/);
  assert.match(notebook, /exportReadiness/);
  assert.match(notebook, /Ready to export:/);
  assert.match(notebook, /Not ready to export:/);
  assert.match(notebook, /not the checked sources in the Notebook studio/);
  assert.match(notebook, /disabled=\{!exportReady\}/);
  assert.match(notebook, /Last exported/);
});

test('notebook segmented controls and Ask form expose accessible state and labels', () => {
  const notebook = read('src/components/ai/NotebookLMTab.tsx');
  assert.match(notebook, /aria-pressed=\{viewMode === 'studio'\}/);
  assert.match(notebook, /aria-pressed=\{mobilePane === pane\.id\}/);
  assert.match(notebook, /aria-pressed=\{dockTab === t\.id\}/);
  assert.match(notebook, /htmlFor="notebook-ask-input"/);
  assert.match(notebook, /aria-describedby="notebook-ask-destination"/);
  assert.match(notebook, /aria-label="Send question"/);
  assert.match(notebook, /aria-label="Search notes and sources"/);
  assert.match(notebook, /setMobilePane\('sources'\)/);
  assert.match(notebook, /aria-pressed=\{centerMode === 'ask'\}/);
  assert.match(notebook, /aria-pressed=\{centerMode === 'editor'\}/);
  assert.match(notebook, /aria-pressed=\{customObj\.pinned\}/);
  assert.match(notebook, /Check all matching sources/);
  assert.doesNotMatch(notebook, /aria-label="Create a new note"/);
});

test('wave4 youtube save flow copy, disabled reason, and notice status', () => {
  const youtube = read('src/components/ai/YouTubeStudioTab.tsx');
  // Empty-library copy names the real sequence: Watch Here first,
  // Save to Library only exists after the video loads.
  assert.match(youtube, /Watch Here<\/strong>, then/);
  assert.match(youtube, /Save to Library<\/strong> once the/);
  assert.doesNotMatch(youtube, /Paste a YouTube link and tap/);
  // Disabled Watch Here has a visible, described reason (not title-only).
  assert.match(youtube, /id="yt-url-hint"/);
  assert.match(youtube, /Paste a YouTube link or type a topic to enable Watch Here\./);
  assert.match(youtube, /Save to Library appears after the video loads\./);
  assert.match(youtube, /aria-describedby=\{!ytUrl\.trim\(\) \? 'yt-url-hint' : undefined\}/);
  // Notice is a polite status, error stays an alert, both described.
  assert.match(youtube, /id="yt-notice"\s*\n\s*role="status"/);
  assert.match(youtube, /id="yt-error"\s*\n\s*role="alert"/);
  // Preserved: referrer policy + memory-only draft.
  assert.match(youtube, /referrerPolicy="strict-origin-when-cross-origin"/);
  assert.match(youtube, /ytSessionMemoryCache/);
  assert.doesNotMatch(youtube, /sessionStorage\.setItem|localStorage\.setItem/);
});
