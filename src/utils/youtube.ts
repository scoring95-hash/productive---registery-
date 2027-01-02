export interface ParsedYouTubeLink {
  videoId?: string;
  playlistId?: string;
  startSeconds: number;
  /** True when the link explicitly carried t=/start= (even t=0). */
  hasStartSeconds?: boolean;
  isValid: boolean;
}

/** Longest plausible resume/stamp position (7 days); guards overflow/garbage. */
export const MAX_YOUTUBE_POSITION_SEC = 7 * 24 * 3600;

export interface TimestampNote {
  seconds: number;
  label: string;
  snippet: string;
}

/**
 * Strict timestamp parse: returns null for garbage instead of silently
 * collapsing to 0 (which used to stamp bogus [00:00] cues for "99:99" etc).
 * Accepts mm:ss (minutes may exceed 59), h:mm:ss, 1h2m3s, or plain seconds.
 */
export function tryParseTimestampToSeconds(raw: string): number | null {
  if (typeof raw !== 'string' || raw.length > 32) return null;
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned) return null;

  let total: number | null = null;
  if (cleaned.includes(':')) {
    if (!/^\d{1,6}(?::\d{1,2}){1,2}$/.test(cleaned)) return null;
    const parts = cleaned.split(':').map((p) => Number(p));
    // Trailing minute/second components must be real clock components.
    if (parts.slice(1).some((n) => n > 59)) return null;
    total =
      parts.length === 2
        ? parts[0] * 60 + parts[1]
        : parts[0] * 3600 + parts[1] * 60 + parts[2];
  } else if (/^(?:\d{1,4}\s*h)?\s*(?:\d{1,5}\s*m)?\s*(?:\d{1,6}\s*s)?$/.test(cleaned) && /[hms]/.test(cleaned)) {
    const h = cleaned.match(/(\d{1,4})\s*h/);
    const m = cleaned.match(/(\d{1,5})\s*m/);
    const s = cleaned.match(/(\d{1,6})\s*s/);
    total =
      (h ? Number(h[1]) * 3600 : 0) + (m ? Number(m[1]) * 60 : 0) + (s ? Number(s[1]) : 0);
  } else if (/^\d{1,7}$/.test(cleaned)) {
    total = Number(cleaned);
  }

  if (total === null || !Number.isFinite(total) || total < 0 || total > MAX_YOUTUBE_POSITION_SEC) {
    return null;
  }
  return Math.floor(total);
}

export function parseTimestampToSeconds(raw: string): number {
  return tryParseTimestampToSeconds(raw) ?? 0;
}

/** Clamp any stored/computed position to a finite, plausible resume point. */
export function clampYouTubePositionSec(seconds: unknown): number {
  const n = typeof seconds === 'number' ? seconds : Number(seconds);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(MAX_YOUTUBE_POSITION_SEC, Math.floor(n));
}

/**
 * Minutes to log for a watch session. Uses actually-elapsed synced time
 * (never the resume/seek position); falls back to the workspace default
 * only when the timer was barely used. Always a sane 1..600 range.
 */
export function youtubeLogDurationMin(elapsedSec: number, defaultMin: number): number {
  const fallback = Number.isFinite(defaultMin) && defaultMin > 0 ? defaultMin : 45;
  const elapsed = Number.isFinite(elapsedSec) && elapsedSec > 0 ? elapsedSec : 0;
  const minutes = elapsed >= 60 ? Math.round(elapsed / 60) : Math.round(fallback);
  return Math.min(600, Math.max(1, minutes));
}

export function formatSecondsToTimestamp(seconds: number): string {
  const s = clampYouTubePositionSec(seconds);
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function parseYouTubeUrl(raw: string): ParsedYouTubeLink {
  const input = raw.trim();
  if (!input) return { startSeconds: 0, isValid: false };

  if (/^[A-Za-z0-9_-]{11}$/.test(input)) {
    return { videoId: input, startSeconds: 0, isValid: true };
  }

  let parsed: URL;
  try {
    parsed = new URL(input.startsWith('http') ? input : `https://${input}`);
  } catch {
    return { startSeconds: 0, isValid: false };
  }

  const host = parsed.hostname.replace(/^www\.|^m\./, '').toLowerCase();
  const isYtHost =
    host === 'youtube.com' ||
    host === 'youtu.be' ||
    host === 'youtube-nocookie.com' ||
    host === 'music.youtube.com';

  if (!isYtHost) return { startSeconds: 0, isValid: false };

  const startRaw = parsed.searchParams.get('t') ?? parsed.searchParams.get('start');
  const hasStartSeconds = startRaw !== null && startRaw.trim() !== '';
  const startSeconds = hasStartSeconds ? parseTimestampToSeconds(startRaw) : 0;
  const playlistId = parsed.searchParams.get('list') || undefined;

  let videoId: string | undefined;
  if (host === 'youtu.be') {
    const candidate = parsed.pathname.split('/').filter(Boolean)[0];
    if (candidate && /^[A-Za-z0-9_-]{11}$/.test(candidate)) {
      videoId = candidate;
    }
  } else {
    const vParam = parsed.searchParams.get('v');
    if (vParam && /^[A-Za-z0-9_-]{11}$/.test(vParam)) {
      videoId = vParam;
    } else {
      const segs = parsed.pathname.split('/').filter(Boolean);
      const markerIdx = segs.findIndex((s) =>
        ['embed', 'shorts', 'live', 'v'].includes(s)
      );
      if (
        markerIdx >= 0 &&
        segs[markerIdx + 1] &&
        /^[A-Za-z0-9_-]{11}$/.test(segs[markerIdx + 1])
      ) {
        videoId = segs[markerIdx + 1];
      }
    }
  }

  const safePlaylist =
    playlistId && /^[A-Za-z0-9_-]{10,60}$/.test(playlistId) ? playlistId : undefined;

  return {
    videoId,
    playlistId: safePlaylist,
    startSeconds,
    hasStartSeconds,
    isValid: Boolean(videoId || safePlaylist),
  };
}

export function buildYouTubeEmbedUrl(
  videoId?: string,
  playlistId?: string,
  startSeconds = 0,
  autoplay = false,
  useStandardDomain = false
): string | null {
  // Never interpolate unvalidated IDs (e.g. from corrupted saved data) into URLs.
  const safeVideoId = videoId && /^[A-Za-z0-9_-]{11}$/.test(videoId) ? videoId : undefined;
  const safePlaylistId =
    playlistId && /^[A-Za-z0-9_-]{10,60}$/.test(playlistId) ? playlistId : undefined;
  const params = new URLSearchParams();
  params.set('rel', '0');
  params.set('modestbranding', '1');
  const start = clampYouTubePositionSec(startSeconds);
  if (start > 0) params.set('start', String(start));
  if (autoplay) params.set('autoplay', '1');

  const host = useStandardDomain ? 'https://www.youtube.com' : 'https://www.youtube-nocookie.com';

  if (safeVideoId) {
    if (safePlaylistId) params.set('list', safePlaylistId);
    return `${host}/embed/${safeVideoId}?${params.toString()}`;
  }

  if (safePlaylistId) {
    params.set('list', safePlaylistId);
    return `${host}/embed/videoseries?${params.toString()}`;
  }

  return null;
}

export function getYouTubeThumbnail(videoId?: string): string {
  return videoId && /^[A-Za-z0-9_-]{11}$/.test(videoId)
    ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`
    : 'data:image/svg+xml;charset=utf-8,' +
        encodeURIComponent(
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 90"><rect width="160" height="90" fill="#18181b"/><polygon points="68,30 104,45 68,60" fill="#ffffff"/></svg>'
        );
}

/**
 * Extracts clickable timestamp cues (e.g. `04:32 Key formula` or `[1:02:15] Recap`)
 * from freeform video notes so learners can jump directly in the embedded player.
 */
export function extractTimestampsFromNotes(notes: string): TimestampNote[] {
  if (!notes.trim()) return [];
  const seen = new Set<number>();
  const out: TimestampNote[] = [];
  const lines = notes.split(/\r?\n/);
  const pattern = /(?:\[|\()?\b(\d{1,3}:\d{2}(?::\d{2})?)\b(?:\]|\))?/;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const m = line.match(pattern);
    if (!m) continue;
    const secs = tryParseTimestampToSeconds(m[1]);
    if (secs === null || seen.has(secs)) continue;
    seen.add(secs);
    const cleanedSnippet = line
      .replace(m[0], '')
      .replace(/^[\s\-–—:|]+/, '')
      .trim()
      .slice(0, 72);
    out.push({
      seconds: secs,
      label: formatSecondsToTimestamp(secs),
      snippet: cleanedSnippet || 'Jump here',
    });
    if (out.length >= 16) break;
  }

  return out.sort((a, b) => a.seconds - b.seconds);
}

/**
 * Accepts a plain URL/ID, `"Custom Title | https://youtu.be/..."`, `"Custom Title, https://youtu.be/..."`,
 * or mobile Share text containing a YouTube URL anywhere inside it.
 */
export function parseTitleAndYouTubeInput(raw: string): {
  title?: string;
  urlPart: string;
  parsed: ParsedYouTubeLink;
} {
  const input = raw.trim();

  // 1. Explicit pipe separator ("Title | URL" or "URL | Title")
  const pipeIdx = input.indexOf('|');
  if (pipeIdx > 0 && pipeIdx < input.length - 1) {
    const left = input.slice(0, pipeIdx).trim();
    const right = input.slice(pipeIdx + 1).trim();
    const parsedRight = parseYouTubeUrl(right);
    if (parsedRight.isValid) {
      return { title: left, urlPart: right, parsed: parsedRight };
    }
    const parsedLeft = parseYouTubeUrl(left);
    if (parsedLeft.isValid) {
      return { title: right, urlPart: left, parsed: parsedLeft };
    }
  }

  // 2. Comma separator ("Title, URL" or "URL, Title")
  const lastComma = input.lastIndexOf(',');
  if (lastComma > 0 && lastComma < input.length - 1) {
    const left = input.slice(0, lastComma).trim();
    const right = input.slice(lastComma + 1).trim();
    const parsedRight = parseYouTubeUrl(right);
    if (parsedRight.isValid) {
      return { title: left, urlPart: right, parsed: parsedRight };
    }
    const firstComma = input.indexOf(',');
    const fLeft = input.slice(0, firstComma).trim();
    const fRight = input.slice(firstComma + 1).trim();
    const parsedFLeft = parseYouTubeUrl(fLeft);
    if (parsedFLeft.isValid) {
      return { title: fRight, urlPart: fLeft, parsed: parsedFLeft };
    }
  }

  // 3. Direct URL or 11-char ID
  const direct = parseYouTubeUrl(input);
  if (direct.isValid) {
    return { urlPart: input, parsed: direct };
  }

  // 4. Shared text containing a YouTube URL anywhere inside (e.g. from mobile Share sheet)
  const embeddedMatch = input.match(
    /(?:https?:\/\/)?(?:www\.|m\.|music\.)?(?:youtube\.com|youtu\.be|youtube-nocookie\.com)\/[^\s,;)]+/i
  );
  if (embeddedMatch) {
    const candidateUrl = embeddedMatch[0].replace(/[.)]+$/, '');
    const embeddedParsed = parseYouTubeUrl(candidateUrl);
    if (embeddedParsed.isValid) {
      const leftover = input
        .replace(embeddedMatch[0], '')
        .replace(/^[\s\-–—:|,]+|[\s\-–—:|,]+$/g, '')
        .trim();
      return {
        title: leftover.length >= 2 && leftover.length <= 120 ? leftover : undefined,
        urlPart: candidateUrl,
        parsed: embeddedParsed,
      };
    }
  }

  return { urlPart: input, parsed: direct };
}

/**
 * Removes the first note line containing a timestamp cue matching `targetSeconds`.
 */
export function removeTimestampLine(notes: string, targetSeconds: number): string {
  const pattern = /(?:\[|\()?\b(\d{1,3}:\d{2}(?::\d{2})?)\b(?:\]|\))?/;
  let removed = false;
  return notes
    .split(/\r?\n/)
    .filter((line) => {
      if (removed) return true;
      const m = line.trim().match(pattern);
      if (m && tryParseTimestampToSeconds(m[1]) === targetSeconds) {
        removed = true;
        return false;
      }
      return true;
    })
    .join('\n')
    .trim();
}

const YOUTUBE_EMBED_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);

/**
 * Re-validate an embed URL at the iframe sink (CodeQL DOM-text-as-HTML
 * defense): the value must parse as an https URL on an exact
 * youtube / youtube-nocookie host with an `/embed/<videoId>` (or
 * `/embed/videoseries`) path and no credentials/port. The returned
 * URL is rebuilt from validated parts only — allowlisted query params
 * (rel, modestbranding, start, autoplay, list) with validated values —
 * so no substring of the untrusted input reaches the DOM. Anything
 * else returns null and the player is not rendered.
 */
export function validateYouTubeEmbedUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 2048) return null;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password || parsed.port) return null;
  const host = parsed.hostname.toLowerCase();
  if (!YOUTUBE_EMBED_HOSTS.has(host)) return null;

  const embedMatch = parsed.pathname.match(
    /^\/embed\/([A-Za-z0-9_-]{11}|videoseries)$/
  );
  if (!embedMatch) return null;

  const params = new URLSearchParams();
  params.set('rel', '0');
  params.set('modestbranding', '1');
  const startRaw = parsed.searchParams.get('start');
  if (startRaw && /^\d{1,7}$/.test(startRaw)) {
    const start = clampYouTubePositionSec(Number(startRaw));
    if (start > 0) params.set('start', String(start));
  }
  if (parsed.searchParams.get('autoplay') === '1') params.set('autoplay', '1');
  const listRaw = parsed.searchParams.get('list');
  if (listRaw && /^[A-Za-z0-9_-]{10,60}$/.test(listRaw)) {
    params.set('list', listRaw);
  } else if (embedMatch[1] === 'videoseries') {
    // A playlist embed without a valid playlist id cannot play.
    return null;
  }
  return `https://${host}/embed/${embedMatch[1]}?${params.toString()}`;
}

const YOUTUBE_THUMBNAIL_FILES = new Set([
  'default.jpg',
  'mqdefault.jpg',
  'hqdefault.jpg',
  'sddefault.jpg',
  'maxresdefault.jpg',
  'hq720.jpg',
  '0.jpg',
  '1.jpg',
  '2.jpg',
  '3.jpg',
]);

/**
 * Re-validate a thumbnail URL at the <img> sink (CodeQL #4): only an
 * https://i.ytimg.com/vi/<videoId>/<known-file> URL survives, rebuilt
 * from validated parts. When `videoId` is known the path must match
 * it exactly. Anything else (javascript:/data: URLs, lookalike hosts,
 * credential-bearing URLs, saved-data corruption) falls back to the
 * canonical thumbnail for the video, or a safe inline placeholder.
 */
export function validateYouTubeThumbnailUrl(
  raw: unknown,
  videoId?: string
): string {
  const fallback = getYouTubeThumbnail(videoId);
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 2048) {
    return fallback;
  }
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return fallback;
  }
  if (parsed.protocol !== 'https:') return fallback;
  if (parsed.username || parsed.password || parsed.port) return fallback;
  if (parsed.hostname.toLowerCase() !== 'i.ytimg.com') return fallback;
  const match = parsed.pathname.match(
    /^\/vi\/([A-Za-z0-9_-]{11})\/([A-Za-z0-9_-]{1,32}\.jpg)$/
  );
  if (!match || !YOUTUBE_THUMBNAIL_FILES.has(match[2])) return fallback;
  if (videoId && /^[A-Za-z0-9_-]{11}$/.test(videoId) && match[1] !== videoId) {
    return fallback;
  }
  return `https://i.ytimg.com/vi/${match[1]}/${match[2]}`;
}
