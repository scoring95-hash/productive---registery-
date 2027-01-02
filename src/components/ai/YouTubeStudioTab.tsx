import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  PlayCircle,
  Plus,
  RotateCcw,
  Sparkles,
  Timer,
  Trash2,
  X,
} from 'lucide-react';
import { useStudy } from '../../context/StudyContext';
import { AiCitation, YouTubeFlashcard, YouTubeSource } from '../../types/study';
import {
  buildFlashcards,
  buildStudyGuide,
  flashcardFingerprint,
  NotebookSourceItem,
} from '../../utils/notebookEngine';
import { getExecutionBlocks, getTodayKey } from '../../utils/storage';
import { isReviewDue } from '../../utils/reviewSchedule';
import {
  buildYouTubeEmbedUrl,
  clampYouTubePositionSec,
  extractTimestampsFromNotes,
  formatSecondsToTimestamp,
  getYouTubeThumbnail,
  parseTitleAndYouTubeInput,
  parseYouTubeUrl,
  removeTimestampLine,
  tryParseTimestampToSeconds,
  validateYouTubeEmbedUrl,
  validateYouTubeThumbnailUrl,
  youtubeLogDurationMin,
} from '../../utils/youtube';
import { SimpleMarkdown } from '../SimpleMarkdown';
import { getPrivacyPrefs, isStrictOfflineEnabled, safeExternalUrl } from '../../utils/privacyCrypto';
import {
  analyzeYouTubeWithGeminiHelium,
  GEMINI_HELIUM_LABEL,
  getGeminiHeliumStatus,
} from '../../utils/geminiHelium';
import { loadOpenJarvisConfig } from '../../utils/openJarvis';
import { copyTextWithFallback, downloadTextFile } from './shared';

type WatchFilter = 'all' | 'unwatched' | 'watched';

interface YouTubeDraft {
  videoId: string;
  playlistId?: string;
  url: string;
  title: string;
  author: string;
  thumbnailUrl: string;
  summary: string;
  keyConcepts: string[];
  actionPlan: string[];
  notebookNotes: string;
  flashcards: YouTubeFlashcard[];
  citations: AiCitation[];
}

const YT_LEGACY_SESSION_KEY = 'pr_yt_session_draft_v1';

interface SavedYtSession {
  ytUrl: string;
  ytSubject: string;
  ytChapter: string;
  ytTitleEdit: string;
  ytTranscript: string;
  playerStartSec: number;
  watchSec: number;
  watchElapsedSec?: number;
  splitMode: boolean;
  useStandardPlayer: boolean;
  activeLibraryId: string | null;
  ytDraft: YouTubeDraft | null;
}

// Drafts/transcripts stay in module memory for this SPA page session only.
// They are never written to sessionStorage/localStorage and are lost on reload.
let ytSessionMemoryCache: SavedYtSession | null = null;

function loadYtSession(): Partial<SavedYtSession> | null {
  try {
    window.sessionStorage.removeItem(YT_LEGACY_SESSION_KEY);
  } catch {
    // Ignore restricted storage
  }
  return ytSessionMemoryCache;
}

export function YouTubeStudioTab({
  onOpenNotebookLM,
}: {
  onOpenNotebookLM: () => void;
  onOpenOpenJarvis?: () => void;
}) {
  const {
    state,
    selectedDate,
    showToast,
    addYouTubeSource,
    updateYouTubeSource,
    toggleYouTubeWatched,
    deleteYouTubeSource,
    addGrillCard,
    addPwLecture,
    startTimer,
    setActiveTab,
  } = useStudy();

  const [offlineShield, setOfflineShield] = useState(() => isStrictOfflineEnabled());
  const [summarizeRoute, setSummarizeRoute] = useState(() => ({
    provider: loadOpenJarvisConfig().provider,
    privacy: getPrivacyPrefs(),
    heliumStatus: getGeminiHeliumStatus(),
  }));

  useEffect(() => {
    const sync = () => {
      setOfflineShield(isStrictOfflineEnabled());
      setSummarizeRoute({
        provider: loadOpenJarvisConfig().provider,
        privacy: getPrivacyPrefs(),
        heliumStatus: getGeminiHeliumStatus(),
      });
    };
    window.addEventListener('pr-privacy-prefs-updated', sync);
    window.addEventListener('pr-openjarvis-config-updated', sync);
    window.addEventListener('pr-gemini-status-updated', sync);
    window.addEventListener('pr-gemini-config-updated', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('pr-privacy-prefs-updated', sync);
      window.removeEventListener('pr-openjarvis-config-updated', sync);
      window.removeEventListener('pr-gemini-status-updated', sync);
      window.removeEventListener('pr-gemini-config-updated', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const ws = state.settings.workspace;
  const aiName = ws.navLabels.ai || 'AI';
  const subjects = ws.subjects.length > 0 ? ws.subjects : ['General'];
  const youtubeSources = state.youtubeSources ?? [];

  const initialSession = useMemo(() => loadYtSession(), []);

  const [ytUrl, setYtUrl] = useState(() => initialSession?.ytUrl || '');
  const [ytSubject, setYtSubject] = useState(() => initialSession?.ytSubject || subjects[0]);
  const [ytChapter, setYtChapter] = useState(() => initialSession?.ytChapter || '');
  const [ytTitleEdit, setYtTitleEdit] = useState(() => initialSession?.ytTitleEdit || '');
  const [ytTranscript, setYtTranscript] = useState(() => initialSession?.ytTranscript || '');
  const [stampInput, setStampInput] = useState(() =>
    formatSecondsToTimestamp(initialSession?.watchSec || initialSession?.playerStartSec || 0)
  );
  const [stampText, setStampText] = useState('');
  const [playerStartSec, setPlayerStartSec] = useState(() => initialSession?.playerStartSec || 0);
  const [playerAutoplay, setPlayerAutoplay] = useState(false);
  const [splitMode, setSplitMode] = useState(() => Boolean(initialSession?.splitMode));
  const [useStandardPlayer, setUseStandardPlayer] = useState(() =>
    Boolean(initialSession?.useStandardPlayer)
  );
  const [searchTopic, setSearchTopic] = useState<string | null>(null);
  const [loadingMeta, setLoadingMeta] = useState(false);
  const userEditedTitleRef = useRef(false);
  // Generation counters: any async result (title fetch / analysis) whose
  // generation was superseded by loading/selecting/deleting a video is
  // discarded instead of overwriting the newer draft.
  const titleFetchGenRef = useRef(0);
  const analysisGenRef = useRef(0);

  // watchSec = playback position (resume/stamps). watchElapsedSec = time the
  // Sync timer actually ran; only the latter may become a logged duration,
  // so resuming at 1:00:00 never logs a 60-minute session instantly.
  const [watchSec, setWatchSec] = useState(() => clampYouTubePositionSec(initialSession?.watchSec));
  const [watchElapsedSec, setWatchElapsedSec] = useState(() =>
    clampYouTubePositionSec(initialSession?.watchElapsedSec)
  );
  const [watchRunning, setWatchRunning] = useState(false);
  const [lastSessionLog, setLastSessionLog] = useState<{ key: string; elapsedAtLog: number } | null>(
    null
  );
  const notesRef = useRef<HTMLTextAreaElement | null>(null);

  const [ytError, setYtError] = useState<string | null>(null);
  const [ytAnalyzeError, setYtAnalyzeError] = useState<string | null>(null);
  const [ytNotice, setYtNotice] = useState<string | null>(null);
  const [ytLibFilter, setYtLibFilter] = useState<WatchFilter>('all');
  const [ytSubjectFilter, setYtSubjectFilter] = useState<string>('all');
  const [ytLibSearch, setYtLibSearch] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [activeLibraryId, setActiveLibraryId] = useState<string | null>(
    () => initialSession?.activeLibraryId || null
  );
  const [ytDraft, setYtDraft] = useState<YouTubeDraft | null>(() => initialSession?.ytDraft || null);
  const [ytAnalyzing, setYtAnalyzing] = useState(false);

  // Latest-value refs so async completions can tell whether the user has
  // moved on (new video / edited notes) while a request was in flight.
  const ytDraftRef = useRef(ytDraft);
  const ytTitleEditRef = useRef(ytTitleEdit);
  const ytTranscriptRef = useRef(ytTranscript);
  const ytSubjectRef = useRef(ytSubject);
  const ytChapterRef = useRef(ytChapter);
  const activeLibraryIdRef = useRef(activeLibraryId);
  useEffect(() => {
    ytDraftRef.current = ytDraft;
    ytTitleEditRef.current = ytTitleEdit;
    ytTranscriptRef.current = ytTranscript;
    ytSubjectRef.current = ytSubject;
    ytChapterRef.current = ytChapter;
    activeLibraryIdRef.current = activeLibraryId;
  });

  // Keep the active draft across AI sub-tabs in memory only (lost on reload).
  useEffect(() => {
    ytSessionMemoryCache = {
      ytUrl,
      ytSubject,
      ytChapter,
      ytTitleEdit,
      ytTranscript,
      playerStartSec,
      watchSec,
      watchElapsedSec,
      splitMode,
      useStandardPlayer,
      activeLibraryId,
      ytDraft,
    };
  }, [
    ytUrl,
    ytSubject,
    ytChapter,
    ytTitleEdit,
    ytTranscript,
    playerStartSec,
    watchSec,
    watchElapsedSec,
    splitMode,
    useStandardPlayer,
    activeLibraryId,
    ytDraft,
  ]);

  useEffect(() => {
    if (!watchRunning) return;
    const id = window.setInterval(() => {
      setWatchSec((s) => clampYouTubePositionSec(s + 1));
      setWatchElapsedSec((s) => clampYouTubePositionSec(s + 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [watchRunning]);

  const timestampCues = useMemo(
    () => extractTimestampsFromNotes(ytTranscript),
    [ytTranscript]
  );

  const copyText = async (key: string, text: string, label: string) => {
    try {
      if (!(await copyTextWithFallback(text))) throw new Error("copy failed");
      setCopiedKey(key);
      showToast(label, 'success');
      window.setTimeout(() => setCopiedKey((c) => (c === key ? null : c)), 1600);
    } catch {
      showToast('Copy failed.', 'warning');
    }
  };

  const resetStopwatch = (startAt = 0) => {
    const position = clampYouTubePositionSec(startAt);
    setWatchRunning(false);
    setWatchSec(position);
    setWatchElapsedSec(0);
    setStampInput(formatSecondsToTimestamp(position));
  };

  /** Switching videos supersedes any in-flight title fetch / analysis. */
  const invalidatePendingAsync = () => {
    titleFetchGenRef.current += 1;
    analysisGenRef.current += 1;
    setLoadingMeta(false);
    setYtAnalyzing(false);
  };

  const fetchRealTitle = async (canonicalUrl: string, expectedVideoId: string) => {
    if (isStrictOfflineEnabled()) return;
    const gen = ++titleFetchGenRef.current;
    setLoadingMeta(true);
    try {
      const resp = await fetch('/api/youtube/oembed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: canonicalUrl }),
      });
      if (!resp.ok || gen !== titleFetchGenRef.current) return;
      const meta = (await resp.json()) as {
        videoId?: string;
        title?: string;
        author?: string;
        thumbnailUrl?: string;
      };
      if (
        gen === titleFetchGenRef.current &&
        meta?.title &&
        meta.videoId === expectedVideoId &&
        ytDraftRef.current?.videoId === expectedVideoId &&
        !/^Video\s*·\s*/i.test(meta.title) &&
        !userEditedTitleRef.current
      ) {
        setYtDraft((prev) =>
          prev && prev.videoId === expectedVideoId
            ? {
                ...prev,
                title: meta.title!,
                author: meta.author || prev.author,
                thumbnailUrl: meta.thumbnailUrl || prev.thumbnailUrl,
              }
            : prev
        );
        // Only replace this video's own placeholder, never a newer title.
        setYtTitleEdit((prev) => (prev === `Video · ${expectedVideoId}` ? meta.title! : prev));
      }
    } catch {
      // Non-fatal: keep local fallback title
    } finally {
      if (gen === titleFetchGenRef.current) setLoadingMeta(false);
    }
  };

  const handleLoadUrl = () => {
    const raw = ytUrl.trim();
    if (!raw) return;
    setYtError(null);
    setYtAnalyzeError(null);
    setYtNotice(null);
    setSearchTopic(null);

    const { title: inlineTitle, parsed } = parseTitleAndYouTubeInput(raw);
    if (!parsed.isValid) {
      // Treat plain text without URL/domain syntax as a topic search helper instead of only failing
      const looksLikeUrl = /https?:\/\/|youtube\.|youtu\.be/i.test(raw);
      if (!looksLikeUrl && raw.length >= 2) {
        setSearchTopic(raw);
        setYtError(null);
      } else {
        setYtError(
          'Could not recognize that link. Paste a watch, youtu.be, Shorts, live, playlist URL, 11-char ID, or "Title | URL".'
        );
      }
      return;
    }

    userEditedTitleRef.current = false;
    const vid = parsed.videoId || `pl-${parsed.playlistId}`;
    const existing = youtubeSources.find((v) => v.videoId === vid);
    if (existing) {
      // An explicit t= in the pasted link wins over the saved resume point,
      // including t=0 (restart from the beginning).
      handleSelectSaved(
        existing,
        parsed.hasStartSeconds ? parsed.startSeconds : existing.lastTimestampSec ?? 0
      );
      showToast('Loaded your saved video and notes.', 'info');
      return;
    }

    const canonical = parsed.videoId
      ? `https://www.youtube.com/watch?v=${parsed.videoId}${parsed.playlistId ? `&list=${parsed.playlistId}` : ''}`
      : `https://www.youtube.com/playlist?list=${parsed.playlistId}`;

    const initialTitle =
      inlineTitle ||
      (parsed.videoId
        ? `Video · ${parsed.videoId}`
        : `Playlist · ${parsed.playlistId?.slice(0, 10)}…`);

    invalidatePendingAsync();
    setYtDraft({
      videoId: vid,
      playlistId: parsed.playlistId,
      url: canonical,
      title: initialTitle,
      author: 'YouTube Focus Mode',
      thumbnailUrl: getYouTubeThumbnail(parsed.videoId),
      summary: '',
      keyConcepts: [],
      actionPlan: [],
      notebookNotes: '',
      flashcards: [],
      citations: [],
    });
    setYtTitleEdit(initialTitle);
    setYtChapter('');
    setYtTranscript('');
    setPlayerStartSec(parsed.startSeconds);
    setPlayerAutoplay(false);
    resetStopwatch(parsed.startSeconds);
    setActiveLibraryId(null);
    setYtNotice(
      parsed.videoId
        ? 'Ready! Rename the title below if you like, press Sync as you watch, and stamp clickable notes.'
        : 'Playlist loaded. Open a specific video from the playlist to use cloud analyze — a playlist-only draft can only be summarized locally from your notes.'
    );
    if (parsed.videoId && !inlineTitle) {
      void fetchRealTitle(canonical, parsed.videoId);
    }
  };

  const handleSaveCurrent = () => {
    if (!ytDraft) return;
    const cleanTitle = ytTitleEdit.trim() || ytDraft.title;
    // Resume point is the current playback position, not the (stale) seek
    // target the player was loaded with. 0 is a real position: keep it.
    const fields = {
      videoId: ytDraft.videoId,
      url: ytDraft.url,
      title: cleanTitle,
      author: ytDraft.author,
      thumbnailUrl: ytDraft.thumbnailUrl,
      subject: ytSubject,
      chapter: ytChapter.trim(),
      userNotes: ytTranscript.trim(),
      summary: ytDraft.summary,
      keyConcepts: ytDraft.keyConcepts,
      actionPlan: ytDraft.actionPlan,
      notebookNotes: ytDraft.notebookNotes,
      flashcards: ytDraft.flashcards,
      citations: ytDraft.citations,
      lastTimestampSec: clampYouTubePositionSec(watchSec),
    };
    const existing = youtubeSources.find((v) => v.videoId === ytDraft.videoId);
    if (existing) {
      // Already in the library: update in place, never create a duplicate
      // or reset its watched flag.
      updateYouTubeSource(existing.id, fields);
      setActiveLibraryId(existing.id);
      showToast('Saved — library entry and resume point updated.', 'success');
    } else {
      setActiveLibraryId(addYouTubeSource({ ...fields, watched: false }));
    }
    setYtDraft((prev) =>
      prev && prev.videoId === fields.videoId ? { ...prev, title: cleanTitle } : prev
    );
  };

  const sessionLogKey = ytDraft ? `${selectedDate}|${ytDraft.videoId}` : '';
  const sessionLogDeltaSec =
    lastSessionLog && lastSessionLog.key === sessionLogKey
      ? watchElapsedSec - lastSessionLog.elapsedAtLog
      : watchElapsedSec;
  const sessionAlreadyLogged = Boolean(
    ytDraft &&
      lastSessionLog?.key === sessionLogKey &&
      // A default-duration log already covered this video today; a timed
      // log can be topped up only once another full minute has elapsed.
      (lastSessionLog.elapsedAtLog < 60 || sessionLogDeltaSec < 60)
  );

  const handleLogSession = () => {
    if (!ytDraft) return;
    if (sessionAlreadyLogged) {
      showToast('This watch session is already logged for today.', 'info');
      return;
    }
    const title = ytTitleEdit.trim() || ytDraft.title;
    // Only newly-elapsed synced time counts toward a repeat log; a first
    // log with the timer barely used falls back to the default duration.
    const elapsedForLog =
      watchElapsedSec >= 60 ? Math.max(0, sessionLogDeltaSec) : watchElapsedSec;
    const durationMin = youtubeLogDurationMin(elapsedForLog, ws.defaultSessionDurationMin || 45);
    const todaysLectures = state.dailyLogs[selectedDate]?.pwLectures ?? [];
    const duplicate = todaysLectures.some(
      (l) =>
        l.subject === ytSubject &&
        l.topic.trim().toLowerCase() === title.trim().toLowerCase() &&
        l.durationMin === durationMin
    );
    if (duplicate) {
      setLastSessionLog({ key: sessionLogKey, elapsedAtLog: watchElapsedSec });
      showToast('An identical session is already logged for today — skipped the duplicate.', 'info');
      return;
    }
    addPwLecture(selectedDate, {
      subject: ytSubject,
      chapter: ytChapter.trim() || title || 'YouTube Study',
      topic: title,
      durationMin,
      track: 'main12',
      notesRevised: Boolean(ytTranscript.trim()),
      dppSolved: false,
    });
    setLastSessionLog({ key: sessionLogKey, elapsedAtLog: watchElapsedSec });
  };

  const handleTitleChange = (val: string) => {
    userEditedTitleRef.current = true;
    setYtTitleEdit(val);
    if (activeLibraryId && val.trim()) {
      updateYouTubeSource(activeLibraryId, { title: val.trim() });
    }
    setYtDraft((prev) => (prev ? { ...prev, title: val || prev.title } : null));
  };

  const handleSubjectChange = (val: string) => {
    setYtSubject(val);
    if (activeLibraryId) {
      updateYouTubeSource(activeLibraryId, { subject: val });
    }
  };

  const handleChapterChange = (val: string) => {
    setYtChapter(val);
    if (activeLibraryId) {
      updateYouTubeSource(activeLibraryId, { chapter: val });
    }
  };

  const handleTranscriptChange = (val: string) => {
    setYtTranscript(val);
    if (ytAnalyzeError && val.trim().length >= 30) {
      setYtAnalyzeError(null);
    }
    if (activeLibraryId) {
      updateYouTubeSource(activeLibraryId, { userNotes: val });
    }
  };

  const handleAnalyze = async () => {
    if (!ytDraft || ytAnalyzing) return;
    const text = ytTranscript.trim();
    const cfg = loadOpenJarvisConfig();
    const privacy = getPrivacyPrefs();
    const playlistOnly = ytDraft.videoId.startsWith('pl-');
    const networkBlocked = privacy.strictOffline || privacy.mode === 'private';
    const heliumStatus = getGeminiHeliumStatus();
    const cloudReady = heliumStatus === 'server-ready' || heliumStatus === 'byok-ready';
    // Cloud analyze needs a single video, a ready cloud route, and privacy
    // flags that allow network AI. Otherwise extraction stays on-device.
    const useGemini =
      cfg.provider === 'gemini' && !networkBlocked && cloudReady && !playlistOnly;

    if (!useGemini && text.length < 30) {
      setYtAnalyzeError(
        playlistOnly
          ? 'Playlist-only draft: cloud analyze is disabled. Open a specific video from the playlist to analyze it in the cloud, or add 30+ chars of notes below to summarize locally on this device.'
          : networkBlocked
            ? 'Private Mode / Strict Offline Shield keeps Summarize on this device. Add 30+ chars of transcript or timestamped notes to extract key points & flashcards locally — nothing is sent.'
            : cfg.provider === 'gemini' && !cloudReady
              ? 'Cloud Personal Assistant is not ready yet (still checking, or no server/key configured), so nothing was sent. Add 30+ chars of notes to summarize locally, or configure cloud AI and try again.'
              : 'Summarize runs locally on this device for the selected engine. Add at least a short transcript or a few timestamped notes (30+ chars) so I can extract key points & flashcards.'
      );
      notesRef.current?.focus();
      return;
    }

    setYtError(null);
    setYtAnalyzeError(null);
    setYtAnalyzing(true);
    const displayTitle = ytTitleEdit.trim() || ytDraft.title;
    // Snapshot everything the result belongs to. If the user loads another
    // video (generation bump) or edits the notes mid-flight, the stale
    // result is discarded; a newer title/subject/tag is preserved.
    const gen = ++analysisGenRef.current;
    const snapshot = {
      videoId: ytDraft.videoId,
      url: ytDraft.url,
      author: ytDraft.author,
      text,
    };
    const isCurrentVideo = () =>
      gen === analysisGenRef.current &&
      ytDraftRef.current?.videoId === snapshot.videoId &&
      ytDraftRef.current?.url === snapshot.url;
    const applyAnalysis = (
      fields: Pick<
        YouTubeDraft,
        'summary' | 'keyConcepts' | 'actionPlan' | 'notebookNotes' | 'flashcards' | 'citations'
      >
    ): boolean => {
      if (!isCurrentVideo()) return false;
      if (ytTranscriptRef.current.trim() !== snapshot.text) {
        showToast('Notes changed while analyzing — run Summarize again for the new notes.', 'info');
        return false;
      }
      const currentTitle = ytTitleEditRef.current.trim() || ytDraftRef.current?.title || displayTitle;
      setYtDraft((prev) =>
        prev && prev.videoId === snapshot.videoId
          ? { ...prev, ...fields, title: currentTitle }
          : prev
      );
      const libraryId = activeLibraryIdRef.current;
      if (libraryId) {
        updateYouTubeSource(libraryId, {
          title: currentTitle,
          subject: ytSubjectRef.current,
          chapter: ytChapterRef.current.trim(),
          userNotes: ytTranscriptRef.current,
          ...fields,
        });
      }
      return true;
    };

    try {
      if (useGemini) {
        try {
          const res = await analyzeYouTubeWithGeminiHelium({
            url: snapshot.url,
            title: displayTitle,
            author: snapshot.author,
            subject: ytSubject,
            chapter: ytChapter.trim() || displayTitle,
            transcriptOrNotes: text.length >= 20 ? text : undefined,
          });
          const aiCards: YouTubeFlashcard[] = res.flashcards.map((c) => ({
            question: c.question,
            answer: c.answer,
            formulaCue: c.formulaCue,
            level: c.level || ws.grillLevels[0] || 'Core',
          }));
          if (
            applyAnalysis({
              summary: res.summary,
              keyConcepts: res.keyConcepts,
              actionPlan: res.actionPlan,
              notebookNotes: res.notebookNotes,
              flashcards: aiCards,
              citations: res.citations,
            })
          ) {
            showToast(
              `Analyzed with ${GEMINI_HELIUM_LABEL} — ${aiCards.length} card${aiCards.length === 1 ? '' : 's'} ready.`,
              'success'
            );
          }
          return;
        } catch (err) {
          if (!isCurrentVideo()) return;
          if (text.length < 30) {
            setYtAnalyzeError(
              err instanceof Error
                ? `${err.message} — or add 30+ chars of notes below to summarize locally.`
                : 'Add at least a short transcript or a few timestamped notes (30+ chars) so I can extract key points & flashcards.'
            );
            notesRef.current?.focus();
            return;
          }
          // Fall back to local extraction below when transcript/notes are available
        }
      }

      if (!isCurrentVideo()) return;
      const source: NotebookSourceItem = {
        id: snapshot.videoId,
        title: displayTitle,
        kind: 'youtube',
        content: text,
        meta: ytSubject,
        subject: ytSubject,
      };
      const guide = buildStudyGuide(source.title, [source]);
      const localCards = buildFlashcards([source]).map((c) => ({
        question: c.question,
        answer: c.answer,
        level: ws.grillLevels[0] || 'Core',
      }));
      if (
        applyAnalysis({
          summary:
            guide.takeaways
              .slice(0, 3)
              .map((t) => `- ${t.text}`)
              .join('\n') || 'Notes captured and indexed locally.',
          keyConcepts: guide.keyTerms.slice(0, 6).map((k) => `${k.term} (${k.count}×)`),
          actionPlan: [
            `Re-watch key timestamp markers (${timestampCues.length} saved).`,
            `Send ${localCards.length} generated flashcards to ${ws.navLabels.grill}.`,
            'Open Notebook for Q&A, Glossary, and 2-host audio recap.',
          ],
          notebookNotes: guide.markdown,
          flashcards: localCards,
          citations: ytDraftRef.current?.citations ?? [],
        })
      ) {
        showToast(`Generated summary & ${localCards.length} cards locally.`, 'success');
      }
    } finally {
      if (gen === analysisGenRef.current) setYtAnalyzing(false);
    }
  };

  const handleAddTimestampLine = (overrideSecs?: number) => {
    const parsedSecs =
      overrideSecs !== undefined
        ? clampYouTubePositionSec(overrideSecs)
        : tryParseTimestampToSeconds(stampInput);
    if (parsedSecs === null) {
      showToast('Enter a valid timestamp like 04:32 or 1:02:15 — nothing was stamped.', 'warning');
      return;
    }
    const secs = parsedSecs;
    const label = formatSecondsToTimestamp(secs);
    if (timestampCues.some((cue) => cue.seconds === secs)) {
      showToast(`A cue already exists at [${label}] — edit that note instead of duplicating it.`, 'info');
      return;
    }
    const note = stampText.trim() || 'Key point';
    const nextNotes = ytTranscript.trim()
      ? `${ytTranscript.trim()}\n[${label}] ${note}`
      : `[${label}] ${note}`;
    handleTranscriptChange(nextNotes);
    setStampText('');
    setStampInput(label);
    if (activeLibraryId) {
      updateYouTubeSource(activeLibraryId, { lastTimestampSec: secs });
    }
    showToast(`Stamped [${label}] in notes.`, 'success');
  };

  const handleJumpTo = (rawSecs: number) => {
    const secs = clampYouTubePositionSec(rawSecs);
    setPlayerStartSec(secs);
    setWatchSec(secs);
    setStampInput(formatSecondsToTimestamp(secs));
    setPlayerAutoplay(true);
    if (activeLibraryId) {
      updateYouTubeSource(activeLibraryId, { lastTimestampSec: secs });
    }
  };

  const handleDeleteCue = (secs: number) => {
    const nextNotes = removeTimestampLine(ytTranscript, secs);
    handleTranscriptChange(nextNotes);
  };

  const handleSelectSaved = (v: YouTubeSource, startOverride?: number) => {
    const parsed = parseYouTubeUrl(v.url);
    const resumeAt = clampYouTubePositionSec(
      startOverride ?? v.lastTimestampSec ?? (parsed.hasStartSeconds ? parsed.startSeconds : 0)
    );
    invalidatePendingAsync();
    userEditedTitleRef.current = true;
    setActiveLibraryId(v.id);
    setYtUrl(v.url);
    setYtSubject(v.subject);
    setYtChapter(v.chapter);
    setYtTitleEdit(v.title);
    setYtTranscript(v.userNotes || '');
    setPlayerStartSec(resumeAt);
    resetStopwatch(resumeAt);
    setPlayerAutoplay(false);
    setSearchTopic(null);
    setStampText('');
    setYtError(null);
    setYtAnalyzeError(null);
    setYtNotice(null);
    setYtDraft({
      videoId: v.videoId,
      playlistId: parsed.playlistId,
      url: v.url,
      title: v.title,
      author: v.author,
      thumbnailUrl: v.thumbnailUrl,
      summary: v.summary,
      keyConcepts: v.keyConcepts,
      actionPlan: v.actionPlan,
      notebookNotes: v.notebookNotes,
      flashcards: v.flashcards,
      citations: v.citations,
    });
  };

  const handleDeleteSaved = (vid: YouTubeSource) => {
    deleteYouTubeSource(vid.id);
    if (activeLibraryId === vid.id || ytDraft?.videoId === vid.videoId) {
      // Pending title/analysis results must not resurrect the deleted draft.
      invalidatePendingAsync();
      setActiveLibraryId(null);
      setYtDraft(null);
      setYtUrl('');
      setYtTitleEdit('');
      setYtTranscript('');
      setYtChapter('');
      setStampText('');
      setPlayerStartSec(0);
      setPlayerAutoplay(false);
      setYtError(null);
      setYtAnalyzeError(null);
      setYtNotice(null);
      resetStopwatch(0);
    }
  };

  const handleExportVideoMarkdown = () => {
    if (!ytDraft) return;
    const title = ytTitleEdit.trim() || ytDraft.title;
    const md = [
      `# ${title}`,
      `- **Subject:** ${ytSubject}`,
      ytChapter.trim() ? `- **Tag:** ${ytChapter.trim()}` : '',
      `- **Link:** ${ytDraft.url}`,
      '',
      '## Timestamped Notes',
      ytTranscript.trim() || '_No notes yet._',
      ytDraft.summary ? `\n## Summary\n${ytDraft.summary}` : '',
      ytDraft.notebookNotes ? `\n${ytDraft.notebookNotes}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'video';
    downloadTextFile(`youtube-${slug}-${selectedDate}.md`, md, 'text/markdown');
    showToast('Downloaded video notes as Markdown.', 'success');
  };

  const handleAskQuickAi = () => {
    if (!ytDraft) return;
    const title = ytTitleEdit.trim() || ytDraft.title;
    const snippet = ytTranscript.trim().slice(0, 500);
    window.dispatchEvent(
      new CustomEvent('pr-open-quick-ai', {
        detail: {
          prompt: snippet
            ? `Summarize & quiz my notes for "${title}": ${snippet}`
            : `Give me 3 focus questions to keep in mind while watching "${title}" (${ytSubject}).`,
          displayLabel: snippet
            ? `Summarize and quiz my notes for “${title}”`
            : `Focus questions for “${title}”`,
        },
      })
    );
  };

  const embedUrl = useMemo(() => {
    if (!ytDraft) return null;
    const realId = ytDraft.videoId.startsWith('pl-') ? undefined : ytDraft.videoId;
    return buildYouTubeEmbedUrl(
      realId,
      ytDraft.playlistId,
      playerStartSec,
      playerAutoplay,
      useStandardPlayer
    );
  }, [ytDraft, playerStartSec, playerAutoplay, useStandardPlayer]);

  const safeEmbedUrl = useMemo(() => validateYouTubeEmbedUrl(embedUrl), [embedUrl]);

  const savedEntry = ytDraft ? youtubeSources.find((v) => v.videoId === ytDraft.videoId) : undefined;
  const isSaved = Boolean(savedEntry);
  // Cards already in Grill (by question+answer) are never re-sent, even
  // after re-analysis, switching videos, or remounting this tab.
  const unsentFlashcards = useMemo(() => {
    if (!ytDraft) return [];
    const existing = new Set(
      (state.customGrillCards ?? []).map((c) => flashcardFingerprint(c.question, c.answer))
    );
    const seen = new Set<string>();
    return ytDraft.flashcards.filter((fc) => {
      const key = flashcardFingerprint(fc.question, fc.answer);
      if (existing.has(key) || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [ytDraft, state.customGrillCards]);
  const isPlaylistOnlyDraft = Boolean(ytDraft?.videoId.startsWith('pl-'));
  // Generated cards already saved to Recall, matched by content, so the
  // due-review count below reflects real scheduled cards — never invented.
  const generatedCardsInRecall = useMemo(() => {
    if (!ytDraft || ytDraft.flashcards.length === 0) return [];
    const generated = new Set(
      ytDraft.flashcards.map((fc) => flashcardFingerprint(fc.question, fc.answer))
    );
    return (state.customGrillCards ?? []).filter((c) =>
      generated.has(flashcardFingerprint(c.question, c.answer))
    );
  }, [ytDraft, state.customGrillCards]);
  const generatedDueCount = useMemo(
    () => generatedCardsInRecall.filter((c) => isReviewDue(c, getTodayKey())).length,
    [generatedCardsInRecall]
  );

  const handleSendFlashcardsToRecall = () => {
    if (!ytDraft || unsentFlashcards.length === 0) return;
    const level = ws.grillLevels[0] || 'Core';
    unsentFlashcards.forEach((fc) =>
      addGrillCard({
        subject: ytSubject || subjects[0],
        chapter: ytChapter.trim() || ytTitleEdit.trim() || ytDraft.title,
        level: fc.level || level,
        question: fc.question,
        answer: fc.answer,
        formulaCue: fc.formulaCue || undefined,
      })
    );
    const skipped = ytDraft.flashcards.length - unsentFlashcards.length;
    showToast(
      `Added ${unsentFlashcards.length} cards to ${ws.navLabels.grill}${
        skipped > 0 ? ` (${skipped} already there)` : ''
      }. First scheduled review is tomorrow.`,
      'success'
    );
  };

  const handleReviewInRecall = () => {
    // Send first so the cards are actually in Recall when it opens.
    // (No storage handoff: the YouTube draft/session stays memory-only.)
    handleSendFlashcardsToRecall();
    setActiveTab('grill');
  };

  const summarizeDestination = (() => {
    if (isPlaylistOnlyDraft) {
      return 'Destination: this device only — playlist-only drafts cannot use cloud analyze. Open a specific video from the playlist for cloud analyze, or add notes and summarize locally here.';
    }
    const networkBlocked =
      summarizeRoute.privacy.strictOffline || summarizeRoute.privacy.mode === 'private';
    if (networkBlocked) {
      return 'Destination: this device only (local extraction) — Private Mode / Strict Offline Shield blocks cloud analyze, so your notes stay here.';
    }
    if (summarizeRoute.provider !== 'gemini') {
      return 'Destination: this device only (local extraction from your notes) — YouTube Summarize does not use the selected on-device/local-server engine, and nothing is sent.';
    }
    const cloudReady =
      summarizeRoute.heliumStatus === 'server-ready' ||
      summarizeRoute.heliumStatus === 'byok-ready';
    if (!cloudReady) {
      return summarizeRoute.heliumStatus === 'checking'
        ? 'Destination: this device only for now — cloud Personal Assistant is still checking, so Summarize will extract locally from your notes and send nothing.'
        : 'Destination: this device only (local extraction) — cloud Personal Assistant needs a configured server or your key, so nothing is sent.';
    }
    return ytTranscript.trim().length >= 20
      ? `Destination: cloud ${GEMINI_HELIUM_LABEL} — the video link, title/subject/tag, and your notes will be sent to generate the summary and cards.`
      : `Destination: cloud ${GEMINI_HELIUM_LABEL} — the video link and title/subject/tag will be sent (notes under 20 chars are not included) to generate the summary and cards.`;
  })();

  const watchedCount = youtubeSources.filter((v) => v.watched).length;
  const watchPct =
    youtubeSources.length > 0 ? Math.round((watchedCount / youtubeSources.length) * 100) : 0;

  const visibleLibrary = useMemo(() => {
    const q = ytLibSearch.trim().toLowerCase();
    return youtubeSources.filter((vid) => {
      if (ytLibFilter === 'watched' && !vid.watched) return false;
      if (ytLibFilter === 'unwatched' && vid.watched) return false;
      if (ytSubjectFilter !== 'all' && vid.subject.toLowerCase() !== ytSubjectFilter.toLowerCase()) {
        return false;
      }
      if (!q) return true;
      return (
        vid.title.toLowerCase().includes(q) ||
        vid.subject.toLowerCase().includes(q) ||
        vid.chapter.toLowerCase().includes(q) ||
        vid.userNotes.toLowerCase().includes(q)
      );
    });
  }, [youtubeSources, ytLibFilter, ytSubjectFilter, ytLibSearch]);

  const notesPane = ytDraft ? (
    <div className="space-y-3">
      {/* Editable Title, Subject & Chapter Tag */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
        <label className="space-y-1 text-[11px] font-medium text-ink-secondary sm:col-span-6">
          <span>
            Title {loadingMeta ? '(loading title…)' : isSaved ? '(auto-saved)' : ''}
          </span>
          <input
            value={ytTitleEdit}
            onChange={(e) => handleTitleChange(e.target.value)}
            placeholder="Give this video a clear name"
            className="pr-control w-full px-3 py-1.5 text-xs font-medium text-ink"
          />
        </label>
        <label className="space-y-1 text-[11px] font-medium text-ink-secondary sm:col-span-3">
          <span>Subject</span>
          <select
            value={ytSubject}
            onChange={(e) => handleSubjectChange(e.target.value)}
            className="pr-control w-full px-2.5 py-1.5 text-xs text-ink"
          >
            {!subjects.includes(ytSubject) && <option value={ytSubject}>{ytSubject}</option>}
            {subjects.map((sub) => (
              <option key={sub} value={sub}>
                {sub}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-[11px] font-medium text-ink-secondary sm:col-span-3">
          <span>Topic / Tag</span>
          <input
            value={ytChapter}
            onChange={(e) => handleChapterChange(e.target.value)}
            placeholder="Optional tag"
            className="pr-control w-full px-2.5 py-1.5 text-xs text-ink"
          />
        </label>
      </div>

      {/* Live Stopwatch + Quick Timestamp Builder */}
      <div className="pr-card bg-canvas p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink">
            <Clock className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
            <span>Timestamp Notes</span>
          </p>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="font-mono font-semibold tabular-nums text-ink">
              {formatSecondsToTimestamp(watchSec)}
            </span>
            <button
              type="button"
              onClick={() => {
                if (watchRunning && activeLibraryId) {
                  // Pausing is the natural resume checkpoint.
                  updateYouTubeSource(activeLibraryId, {
                    lastTimestampSec: clampYouTubePositionSec(watchSec),
                  });
                }
                setWatchRunning((r) => !r);
              }}
              aria-label={watchRunning ? 'Pause watch timer' : 'Start watch timer'}
              className="pr-pill inline-flex h-6 items-center gap-1 border border-line bg-surface px-2 text-[10px] font-medium text-ink hover:border-line-strong cursor-pointer"
            >
              {watchRunning ? <Pause className="h-2.5 w-2.5" /> : <Play className="h-2.5 w-2.5 fill-current" />}
              <span>{watchRunning ? 'Pause' : 'Sync'}</span>
            </button>
            <button
              type="button"
              onClick={() => setWatchSec((s) => clampYouTubePositionSec(s + 60))}
              className="pr-pill h-6 border border-line bg-surface px-1.5 font-mono text-[10px] text-ink-secondary hover:text-ink cursor-pointer"
            >
              +1m
            </button>
            <button
              type="button"
              onClick={() => resetStopwatch(0)}
              aria-label="Reset watch timer"
              className="pr-pill inline-flex h-6 w-6 items-center justify-center border border-line bg-surface text-ink-muted hover:text-ink cursor-pointer"
            >
              <RotateCcw className="h-2.5 w-2.5" />
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="flex items-center gap-1">
            <input
              value={stampInput}
              onChange={(e) => setStampInput(e.target.value)}
              placeholder="mm:ss"
              aria-label="Timestamp"
              className="pr-control w-20 px-2 py-1.5 font-mono text-xs"
            />
            <button
              type="button"
              onClick={() => setStampInput(formatSecondsToTimestamp(watchSec))}
              title="Use current stopwatch time"
              className="pr-btn-radius h-[30px] border border-line bg-surface px-2 text-[11px] font-medium text-ink-secondary hover:text-ink cursor-pointer whitespace-nowrap"
            >
              Now
            </button>
          </div>
          <input
            value={stampText}
            onChange={(e) => setStampText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddTimestampLine(watchRunning && !stampText.trim() ? watchSec : undefined);
              }
            }}
            placeholder="Write a quick note at this moment…"
            className="pr-control flex-1 px-2.5 py-1.5 text-xs"
          />
          <button
            type="button"
            onClick={() => handleAddTimestampLine(watchRunning && stampInput === '00:00' ? watchSec : undefined)}
            className="pr-btn-radius inline-flex items-center justify-center gap-1 border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:border-primary cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3 w-3" /> Stamp
          </button>
        </div>

        {timestampCues.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {timestampCues.map((cue) => (
              <span
                key={cue.seconds}
                className="pr-pill inline-flex max-w-full items-center gap-1 border border-primary/35 bg-primary-soft/45 pl-2.5 pr-1 py-0.5 text-[11px]"
              >
                <button
                  type="button"
                  onClick={() => handleJumpTo(cue.seconds)}
                  className="inline-flex items-center gap-1 font-medium text-ink hover:text-primary cursor-pointer"
                >
                  <Play className="h-2.5 w-2.5 text-primary fill-current shrink-0" />
                  <span className="font-mono text-primary shrink-0">{cue.label}</span>
                  <span className="max-w-[140px] truncate text-ink-secondary">{cue.snippet}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteCue(cue.seconds)}
                  aria-label={`Remove cue ${cue.label}`}
                  data-compact-target
                  className="inline-flex h-4 w-4 items-center justify-center rounded-full text-ink-muted hover:bg-alert-soft hover:text-alert cursor-pointer"
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      <label className="block space-y-1 text-[11px] font-medium text-ink-secondary">
        <span className="flex items-center justify-between gap-2">
          <span>Notes / Transcript {isSaved ? '(auto-saved to YouTube Library & Notebook)' : '(save the video to keep these notes)'}</span>
          <span className="font-mono text-[10px] text-ink-muted">
            {ytTranscript.trim() ? ytTranscript.trim().split(/\s+/).length : 0} words
          </span>
        </span>
        <textarea
          ref={notesRef}
          rows={5}
          value={ytTranscript}
          onChange={(e) => handleTranscriptChange(e.target.value)}
          placeholder="Paste a transcript or type timestamped notes (e.g. [04:32] Key formula)…"
          className="pr-control w-full px-3 py-2 text-xs leading-relaxed text-ink"
        />
      </label>

      <div className="pr-youtube-note-actions flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void handleAnalyze()}
          disabled={ytAnalyzing}
          className="pr-btn-radius inline-flex items-center gap-1.5 border border-primary bg-primary px-3.5 py-2 text-xs font-semibold text-primary-ink hover:bg-primary-hover disabled:opacity-60 cursor-pointer"
        >
          {ytAnalyzing ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>Analyzing…</span>
            </>
          ) : (
            <>
              <Sparkles className="h-3.5 w-3.5" />
              <span>Summarize &amp; Cards</span>
            </>
          )}
        </button>
        <button
          type="button"
          onClick={handleAskQuickAi}
          className="pr-btn-radius inline-flex items-center gap-1.5 border border-line bg-surface px-3 py-2 text-xs font-medium text-ink hover:border-line-strong cursor-pointer"
        >
          <Sparkles className="h-3.5 w-3.5 text-primary" />
          <span>Ask {aiName}</span>
        </button>
        <button
          type="button"
          onClick={onOpenNotebookLM}
          className="pr-btn-radius inline-flex items-center gap-1.5 border border-line bg-surface px-3 py-2 text-xs text-ink-secondary hover:text-ink cursor-pointer"
        >
          <BookOpen className="h-3.5 w-3.5" /> Open Notebook
        </button>
        <button
          type="button"
          onClick={handleExportVideoMarkdown}
          className="pr-btn-radius inline-flex items-center gap-1.5 border border-line bg-surface px-3 py-2 text-xs text-ink-secondary hover:text-ink cursor-pointer"
        >
          <Download className="h-3.5 w-3.5" /> Download .md
        </button>
        {safeExternalUrl(ytDraft.url) && (
          <a
            href={safeExternalUrl(ytDraft.url) || '#'}
            target="_blank"
            rel="noopener noreferrer"
            className="pr-btn-radius inline-flex items-center gap-1.5 border border-line bg-surface px-3 py-2 text-xs text-ink-secondary hover:text-ink"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Open on YouTube
          </a>
        )}
      </div>
      <p className="text-[11px] leading-relaxed text-ink-muted">{summarizeDestination}</p>
      {ytAnalyzeError && (
        <p role="alert" className="pr-card border-alert/40 bg-alert-soft px-3 py-2 text-xs text-alert">
          {ytAnalyzeError}
        </p>
      )}
    </div>
  ) : null;

  return (
    <section className="pr-ios-youtube pr-youtube-studio grid grid-cols-1 gap-4 lg:grid-cols-12">
      <div className={`space-y-4 ${splitMode ? 'lg:col-span-12' : 'lg:col-span-8'}`}>
        <div className="pr-panel p-4 space-y-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="pr-heading-sm text-sm font-bold text-ink">
                YouTube Focus Player
              </h2>
              <p className="mt-0.5 text-xs text-ink-secondary">
                Watch distraction-free, stamp clickable notes, and turn them into flashcards &amp; Notes sources.
              </p>
            </div>
            {ytDraft && (
              <button
                type="button"
                onClick={() => setSplitMode((v) => !v)}
                className="pr-pill inline-flex min-h-[32px] items-center gap-1.5 border border-line bg-surface px-3 py-1 text-[11px] font-medium text-ink-secondary hover:text-ink cursor-pointer whitespace-nowrap"
              >
                {splitMode ? (
                  <>
                    <Minimize2 className="h-3.5 w-3.5" /> Standard View
                  </>
                ) : (
                  <>
                    <Maximize2 className="h-3.5 w-3.5" /> Split Study View
                  </>
                )}
              </button>
            )}
          </div>

          <div className="pr-youtube-urlbar flex flex-col gap-2 sm:flex-row">
            <input
              type="url"
              inputMode="url"
              autoCapitalize="none"
              autoCorrect="off"
              enterKeyHint="go"
              value={ytUrl}
              onChange={(e) => setYtUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleLoadUrl();
                }
              }}
              aria-label="YouTube link or search topic"
              aria-describedby={
                [
                  !ytUrl.trim() ? 'yt-url-hint' : null,
                  ytNotice ? 'yt-notice' : null,
                  ytError ? 'yt-error' : null,
                ]
                  .filter(Boolean)
                  .join(' ') || undefined
              }
              placeholder='Paste link, "Title | URL", or type a topic to search…'
              className="pr-control flex-1 px-3 py-2 text-sm"
            />
            <button
              type="button"
              onClick={handleLoadUrl}
              disabled={!ytUrl.trim()}
              aria-describedby={!ytUrl.trim() ? 'yt-url-hint' : undefined}
              title={!ytUrl.trim() ? 'Paste a YouTube link or type a topic first' : 'Load this video here'}
              className="pr-pill inline-flex min-h-[38px] items-center justify-center gap-1.5 bg-primary px-4 py-2 text-xs font-semibold text-primary-ink hover:bg-primary-hover disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <PlayCircle className="h-3.5 w-3.5" />
              <span>Watch Here</span>
            </button>
          </div>

          {!ytUrl.trim() && (
            <p id="yt-url-hint" className="text-[11px] text-ink-muted">
              Paste a YouTube link or type a topic to enable Watch Here.
              Save to Library appears after the video loads.
            </p>
          )}

          {!ytDraft && (
            <div className="grid grid-cols-1 gap-2 rounded-2xl bg-surface-muted/45 p-3.5 text-xs sm:grid-cols-3">
              <div>
                <p className="font-semibold text-ink">1. Paste any link</p>
                <p className="mt-0.5 text-[11px] text-ink-muted">
                  Videos, Shorts, playlists, or{' '}
                  <code className="rounded bg-surface-muted px-1 py-0.5 font-mono text-[10px] text-ink-secondary">
                    Title | URL
                  </code>{' '}
                  — no API key needed.
                </p>
              </div>
              <div>
                <p className="font-semibold text-ink">2. Stamp notes while watching</p>
                <p className="mt-0.5 text-[11px] text-ink-muted">
                  Use Split View + stopwatch to create clickable{' '}
                  <code className="rounded bg-surface-muted px-1 py-0.5 font-mono text-[10px] text-ink-secondary">
                    [mm:ss]
                  </code>{' '}
                  jump pills.
                </p>
              </div>
              <div>
                <p className="font-semibold text-ink">3. Save &amp; review</p>
                <p className="mt-0.5 text-[11px] text-ink-muted">Saved YouTube videos sync straight into your Notebook, Q&amp;A, and flashcards.</p>
              </div>
            </div>
          )}

          {searchTopic && (
            <div className="pr-card flex flex-col gap-3 border-primary/35 bg-primary-soft/25 p-3.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-ink">
                  Search YouTube for “{searchTopic}”
                </p>
                <p className="mt-0.5 text-[11px] text-ink-secondary">
                  Copy any lecture link from YouTube and paste it above to watch distraction-free with timestamp notes.
                </p>
              </div>
              <a
                href={`https://www.youtube.com/results?search_query=${encodeURIComponent(searchTopic)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="pr-pill inline-flex shrink-0 items-center justify-center gap-1.5 bg-primary px-3.5 py-2 text-xs font-semibold text-primary-ink hover:bg-primary-hover whitespace-nowrap"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Open YouTube Search</span>
              </a>
            </div>
          )}

          {ytNotice && (
            <p
              id="yt-notice"
              role="status"
              className="pr-card border-primary/30 bg-primary-soft/35 px-3 py-2 text-xs text-ink-secondary"
            >
              {ytNotice}
            </p>
          )}
          {ytError && (
            <p
              id="yt-error"
              role="alert"
              className="pr-card border-alert/40 bg-alert-soft px-3 py-2 text-xs text-alert"
            >
              {ytError}
            </p>
          )}

          {ytDraft && (
            <div className={`border-t border-line pt-4 ${splitMode ? 'grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start' : 'space-y-4'}`}>
              <div className={`space-y-3 ${splitMode ? 'lg:col-span-7' : ''}`}>
                {safeEmbedUrl &&
                  (offlineShield ? (
                    <div className="pr-youtube-player flex aspect-video flex-col items-center justify-center gap-2 rounded-[var(--radius-card)] border border-line bg-surface-muted/60 px-6 text-center text-xs text-ink-muted">
                      <p>Video embed paused while Strict Offline Shield is on.</p>
                      <p className="text-[11px]">You can still edit notes, cues, and flashcards offline below.</p>
                    </div>
                  ) : (
                    <div
                      className={`pr-youtube-player mx-auto w-[min(100%,calc((100dvh-10rem)*16/9))] overflow-hidden rounded-[var(--radius-card)] border border-line bg-black shadow-sm aspect-video lg:w-full ${
                        splitMode ? '' : 'lg:max-h-[46vh] lg:w-full'
                      }`}
                    >
                      <iframe
                        key={safeEmbedUrl}
                        title={ytTitleEdit || ytDraft.title}
                        src={safeEmbedUrl}
                        className="h-full w-full"
                        referrerPolicy="strict-origin-when-cross-origin"
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                        allowFullScreen
                      />
                    </div>
                  ))}

                <div className="pr-youtube-actions flex flex-wrap items-center justify-between gap-2">
                  <div className="pr-youtube-action-grid flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      aria-pressed={isSaved}
                      aria-label={isSaved ? 'Saved to Library. Tap to update saved copy' : 'Save to Library'}
                      onClick={handleSaveCurrent}
                      className="pr-pill inline-flex min-h-[34px] items-center gap-1.5 border border-primary bg-primary-soft px-3.5 py-1 text-xs font-semibold text-primary hover:bg-primary hover:text-primary-ink cursor-pointer"
                    >
                      {isSaved ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-recovery" />
                      ) : (
                        <Plus className="h-3.5 w-3.5" />
                      )}
                      <span>{isSaved ? 'Saved ✓' : 'Save to Library'}</span>
                    </button>
                    {savedEntry && (
                      <button
                        type="button"
                        onClick={() => toggleYouTubeWatched(savedEntry.id)}
                        className={`pr-pill inline-flex min-h-[34px] items-center gap-1.5 border px-3 py-1 text-xs font-medium cursor-pointer ${
                          savedEntry.watched
                            ? 'border-recovery/40 bg-recovery/10 text-recovery'
                            : 'border-line bg-surface text-ink-secondary hover:text-ink'
                        }`}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>{savedEntry.watched ? 'Watched' : 'Mark watched'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        const blocks = getExecutionBlocks(state.settings);
                        const firstFocus = blocks.find((b) => !b.isRecovery) ?? blocks[0];
                        if (!firstFocus) return;
                        startTimer(firstFocus.id);
                        showToast(`Focus timer started for ${firstFocus.title}.`, 'success', {
                          label: 'Open Today',
                          onClick: () => setActiveTab('today'),
                        });
                      }}
                      className="pr-pill inline-flex min-h-[34px] items-center gap-1.5 border border-line bg-surface px-3 py-1 text-xs font-medium text-ink hover:border-line-strong cursor-pointer"
                    >
                      <Timer className="h-3.5 w-3.5 text-primary" /> Focus Timer
                    </button>
                    <button
                      type="button"
                      onClick={handleLogSession}
                      disabled={sessionAlreadyLogged}
                      title={
                        sessionAlreadyLogged
                          ? 'Already logged for today — keep the Sync timer running to log more time'
                          : undefined
                      }
                      className="pr-pill inline-flex min-h-[34px] items-center gap-1.5 border border-line bg-surface px-3 py-1 text-xs font-medium text-ink hover:border-line-strong disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5 text-recovery" />
                      <span>
                        {sessionAlreadyLogged
                          ? 'Logged ✓'
                          : `Log ${
                              watchElapsedSec >= 60
                                ? `${youtubeLogDurationMin(
                                    lastSessionLog?.key === sessionLogKey
                                      ? Math.max(0, sessionLogDeltaSec)
                                      : watchElapsedSec,
                                    ws.defaultSessionDurationMin || 45
                                  )}m`
                                : 'Session'
                            }`}
                      </span>
                    </button>
                  </div>
                  <button
                    type="button"
                    aria-pressed={useStandardPlayer}
                    aria-label={useStandardPlayer ? 'Standard player on. Switch to privacy player' : 'Privacy player on. Switch to standard player'}
                    onClick={() => setUseStandardPlayer((v) => !v)}
                    title={
                      useStandardPlayer
                        ? 'Using standard youtube.com player — click to switch back to privacy-enhanced youtube-nocookie.com'
                        : 'Video blocked in Brave or another browser? Click to switch to the standard youtube.com player'
                    }
                    className="pr-pill inline-flex min-h-[32px] items-center gap-1 border border-line bg-surface px-2.5 py-1 text-[11px] font-medium text-ink-muted hover:border-line-strong hover:text-ink cursor-pointer whitespace-nowrap"
                  >
                    <span>{useStandardPlayer ? 'Standard player' : 'Privacy player'}</span>
                  </button>
                </div>
                {!offlineShield && (
                  <p className="text-[11px] text-ink-muted">
                    Blank or blocked in Brave? Use the player toggle above ({useStandardPlayer ? 'Privacy player' : 'Standard player'})
                    {safeExternalUrl(ytDraft.url) && (
                      <>
                        {' '}
                        or{' '}
                        <a
                          href={safeExternalUrl(ytDraft.url) || '#'}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-medium text-ink-secondary underline underline-offset-2 hover:text-ink"
                        >
                          open on YouTube
                        </a>
                      </>
                    )}
                    .
                  </p>
                )}
              </div>

              <div className={splitMode ? 'lg:col-span-5' : ''}>{notesPane}</div>

              {(ytDraft.summary || ytDraft.keyConcepts.length > 0) && (
                <div className={`pr-card bg-canvas p-4 space-y-4 ${splitMode ? 'lg:col-span-12' : ''}`}>
                  <div>
                    <p className="text-xs font-semibold text-ink">Summary</p>
                    <SimpleMarkdown
                      content={ytDraft.summary}
                      className="mt-1 text-sm text-ink-secondary"
                    />
                  </div>
                  {ytDraft.keyConcepts.length > 0 && (
                    <div>
                      <p className="text-xs font-semibold text-ink">Key Concepts</p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {ytDraft.keyConcepts.map((c, i) => (
                          <span
                            key={i}
                            className="pr-pill border border-line bg-surface px-2.5 py-0.5 text-[11px] text-ink-secondary"
                          >
                            {c}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                  {ytDraft.flashcards.length === 0 && ytDraft.summary && (
                    <p className="border-t border-line pt-3 text-[11px] leading-relaxed text-ink-secondary">
                      Next step: no recall cards were generated from this summary yet. Add
                      timestamped notes above and run Summarize &amp; Cards again, or open
                      Notebook to ask questions across this video once it is saved.
                    </p>
                  )}
                  {ytDraft.flashcards.length > 0 && (
                    <div className="space-y-2 border-t border-line pt-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-ink">
                          Active-Recall Cards ({ytDraft.flashcards.length})
                        </p>
                        <button
                          type="button"
                          disabled={unsentFlashcards.length === 0}
                          onClick={handleSendFlashcardsToRecall}
                          className="pr-pill inline-flex items-center gap-1 border border-primary bg-primary-soft px-3 py-1 text-[11px] font-medium text-primary hover:bg-primary hover:text-primary-ink disabled:opacity-60 cursor-pointer"
                        >
                          {unsentFlashcards.length === 0 ? (
                            <>
                              <CheckCircle2 className="h-3 w-3" /> Sent to {ws.navLabels.grill}
                            </>
                          ) : (
                            <>
                              <Plus className="h-3 w-3" /> Send all to {ws.navLabels.grill}
                            </>
                          )}
                        </button>
                      </div>
                      <div className="pr-card border-primary/35 bg-primary-soft/25 px-3 py-2.5 space-y-1.5">
                        <p className="text-xs font-semibold text-ink">
                          Next step: review these cards in {ws.navLabels.grill}
                        </p>
                        <p className="text-[11px] leading-relaxed text-ink-secondary">
                          {unsentFlashcards.length > 0
                            ? `${unsentFlashcards.length} of ${ytDraft.flashcards.length} generated card${ytDraft.flashcards.length === 1 ? '' : 's'} still need${unsentFlashcards.length === 1 ? 's' : ''} sending. Sending schedules the first review for tomorrow; open ${ws.navLabels.grill} to practise, where due cards come first in a round.`
                            : generatedCardsInRecall.length > 0
                              ? generatedDueCount > 0
                                ? `${generatedDueCount} of your ${generatedCardsInRecall.length} generated card${generatedCardsInRecall.length === 1 ? '' : 's'} in ${ws.navLabels.grill} ${generatedDueCount === 1 ? 'is' : 'are'} due for review now. Due cards come first in a round.`
                                : `All ${generatedCardsInRecall.length} generated card${generatedCardsInRecall.length === 1 ? '' : 's'} ${generatedCardsInRecall.length === 1 ? 'is' : 'are'} in ${ws.navLabels.grill}; none are due yet. You can still practise now — the scheduled review stays as set.`
                              : `These cards are already in ${ws.navLabels.grill}. Open it to practise them.`}
                        </p>
                        <button
                          type="button"
                          onClick={handleReviewInRecall}
                          className="pr-pill inline-flex items-center gap-1.5 bg-primary px-3.5 py-1.5 text-[11px] font-semibold text-primary-ink hover:bg-primary-hover cursor-pointer"
                        >
                          {unsentFlashcards.length > 0
                            ? `Send & review in ${ws.navLabels.grill}`
                            : `Review cards in ${ws.navLabels.grill}`}
                        </button>
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {ytDraft.flashcards.map((fc, i) => (
                          <div key={i} className="pr-control p-2.5 text-xs space-y-1">
                            <p className="font-medium text-ink">Q: {fc.question}</p>
                            <p className="text-ink-secondary">A: {fc.answer}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Library Sidebar */}
      <div className={`pr-youtube-library pr-panel p-4 space-y-3 ${splitMode ? 'lg:col-span-12' : 'lg:col-span-4'}`}>
        <div className="space-y-2">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="pr-heading-sm text-sm font-bold text-ink">
              YouTube Library ({youtubeSources.length})
            </h3>
            {youtubeSources.length > 0 && (
              <span className="text-[11px] tabular-nums text-ink-muted">
                {watchedCount}/{youtubeSources.length} watched ({watchPct}%)
              </span>
            )}
          </div>
          {youtubeSources.length > 0 && (
            <div className="pr-progress-track h-1.5 w-full">
              <div
                className="h-full rounded-full bg-recovery transition-all duration-300"
                style={{ width: `${watchPct}%` }}
              />
            </div>
          )}
        </div>

        {youtubeSources.length > 0 && (
          <div className="space-y-2">
            <input
              value={ytLibSearch}
              onChange={(e) => setYtLibSearch(e.target.value)}
              inputMode="search" enterKeyHint="search" placeholder="Search titles or notes…"
              className="pr-control w-full px-2.5 py-1.5 text-xs"
            />
            <div className="flex flex-wrap items-center gap-1">
              {(['all', 'unwatched', 'watched'] as WatchFilter[]).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setYtLibFilter(f)}
                  className={`pr-pill border px-2.5 py-0.5 text-[11px] capitalize cursor-pointer ${
                    ytLibFilter === f
                      ? 'border-primary bg-primary text-primary-ink'
                      : 'border-line bg-canvas text-ink-secondary hover:text-ink'
                  }`}
                >
                  {f}
                </button>
              ))}
              <select
                value={ytSubjectFilter}
                onChange={(e) => setYtSubjectFilter(e.target.value)}
                aria-label="Filter library by subject"
                className="pr-control ml-auto px-2 py-0.5 text-[11px]"
              >
                <option value="all">All Subjects</option>
                {subjects.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        {youtubeSources.length === 0 ? (
          <p className="pr-card bg-canvas p-4 text-xs leading-relaxed text-ink-secondary">
            No saved YouTube videos yet. Paste a YouTube link above, tap{' '}
            <strong className="text-ink">Watch Here</strong>, then{' '}
            <strong className="text-ink">Save to Library</strong> once the
            video loads, so it stays searchable and automatically
            feeds into your <strong className="text-ink">Notebook notes</strong>.
          </p>
        ) : visibleLibrary.length === 0 ? (
          <p className="py-4 text-center text-xs text-ink-muted">No matching videos.</p>
        ) : (
          <div className={`gap-2.5 max-h-[68dvh] lg:max-h-[640px] overflow-y-auto pr-1 pr-scroll-subtle ${splitMode ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3' : 'space-y-2.5'}`}>
            {visibleLibrary.map((vid) => {
              const selected = activeLibraryId === vid.id;
              const cueCount = extractTimestampsFromNotes(vid.userNotes || '').length;
              return (
                <div
                  key={vid.id}
                  className={`pr-card p-2.5 transition-colors ${
                    selected ? 'border-primary bg-primary-soft/35' : 'bg-canvas'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleSelectSaved(vid)}
                    className="flex w-full items-start gap-2.5 text-left cursor-pointer"
                  >
                    {offlineShield ? (
                      <div className="flex h-12 w-20 shrink-0 items-center justify-center rounded-md border border-line bg-surface-muted text-[10px] font-medium text-ink-muted">
                        Offline
                      </div>
                    ) : (
                      <img
                        src={validateYouTubeThumbnailUrl(vid.thumbnailUrl, vid.videoId)}
                        alt=""
                        loading="lazy"
                        className="h-12 w-20 shrink-0 rounded-md object-cover border border-line"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-2 text-xs font-semibold text-ink">{vid.title}</p>
                      <p className="mt-0.5 truncate text-[11px] text-ink-muted">
                        {vid.subject}
                        {cueCount > 0 ? ` · ${cueCount} cues` : ''}
                        {vid.lastTimestampSec && vid.lastTimestampSec > 0
                          ? ` · ${formatSecondsToTimestamp(vid.lastTimestampSec)}`
                          : ''}
                      </p>
                    </div>
                  </button>
                  <div className="mt-2 flex items-center justify-between border-t border-line pt-1.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => toggleYouTubeWatched(vid.id)}
                      className={`inline-flex items-center gap-1 cursor-pointer ${
                        vid.watched ? 'text-recovery font-medium' : 'text-ink-secondary hover:text-ink'
                      }`}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>{vid.watched ? 'Watched' : 'Mark watched'}</span>
                    </button>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void copyText(`vid-${vid.id}`, vid.url, 'Video link copied.')}
                        aria-label="Copy video link"
                        className="text-ink-muted hover:text-primary cursor-pointer"
                      >
                        {copiedKey === `vid-${vid.id}` ? (
                          <Check className="h-3.5 w-3.5 text-recovery" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteSaved(vid)}
                        aria-label={`Delete ${vid.title}`}
                        className="text-ink-muted hover:text-alert cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
