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
import { buildFlashcards, buildStudyGuide, NotebookSourceItem } from '../../utils/notebookEngine';
import { getExecutionBlocks } from '../../utils/storage';
import {
  buildYouTubeEmbedUrl,
  extractTimestampsFromNotes,
  formatSecondsToTimestamp,
  getYouTubeThumbnail,
  parseTitleAndYouTubeInput,
  parseTimestampToSeconds,
  parseYouTubeUrl,
  removeTimestampLine,
} from '../../utils/youtube';
import { SimpleMarkdown } from '../SimpleMarkdown';
import { isStrictOfflineEnabled, safeExternalUrl } from '../../utils/privacyCrypto';
import { redactSensitiveText, stripSecretFields } from '../../utils/privacy';
import {
  analyzeYouTubeWithGeminiHelium,
  GEMINI_HELIUM_LABEL,
} from '../../utils/geminiHelium';
import { loadOpenJarvisConfig } from '../../utils/openJarvis';
import { downloadTextFile } from './shared';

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

const YT_SESSION_KEY = 'pr_yt_session_draft_v1';

interface SavedYtSession {
  ytUrl: string;
  ytSubject: string;
  ytChapter: string;
  ytTitleEdit: string;
  ytTranscript: string;
  playerStartSec: number;
  watchSec: number;
  splitMode: boolean;
  useStandardPlayer: boolean;
  activeLibraryId: string | null;
  ytDraft: YouTubeDraft | null;
}

function sanitizeYtSessionForStorage(session: SavedYtSession): SavedYtSession {
  const clean = (value: string) => redactSensitiveText(value ?? '');
  const draft = session.ytDraft
    ? stripSecretFields({
        videoId: clean(session.ytDraft.videoId),
        ...(session.ytDraft.playlistId ? { playlistId: clean(session.ytDraft.playlistId) } : {}),
        url: clean(session.ytDraft.url),
        title: clean(session.ytDraft.title),
        author: clean(session.ytDraft.author),
        thumbnailUrl: clean(session.ytDraft.thumbnailUrl),
        summary: clean(session.ytDraft.summary),
        keyConcepts: session.ytDraft.keyConcepts.map(clean),
        actionPlan: session.ytDraft.actionPlan.map(clean),
        notebookNotes: clean(session.ytDraft.notebookNotes),
        flashcards: session.ytDraft.flashcards.map((card) => ({
          question: clean(card.question),
          answer: clean(card.answer),
          ...(card.formulaCue ? { formulaCue: clean(card.formulaCue) } : {}),
          ...(card.level ? { level: clean(card.level) } : {}),
        })),
        citations: session.ytDraft.citations.map((citation) => ({
          url: clean(citation.url),
          ...(citation.title ? { title: clean(citation.title) } : {}),
        })),
      })
    : null;
  return stripSecretFields({
    ytUrl: clean(session.ytUrl),
    ytSubject: clean(session.ytSubject),
    ytChapter: clean(session.ytChapter),
    ytTitleEdit: clean(session.ytTitleEdit),
    ytTranscript: clean(session.ytTranscript),
    playerStartSec: session.playerStartSec,
    watchSec: session.watchSec,
    splitMode: session.splitMode,
    useStandardPlayer: session.useStandardPlayer,
    activeLibraryId: session.activeLibraryId ? clean(session.activeLibraryId) : null,
    ytDraft: draft,
  });
}

function loadYtSession(): Partial<SavedYtSession> | null {
  try {
    const raw = window.sessionStorage.getItem(YT_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Partial<SavedYtSession>) : null;
  } catch {
    return null;
  }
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

  useEffect(() => {
    const sync = () => setOfflineShield(isStrictOfflineEnabled());
    window.addEventListener('pr-privacy-prefs-updated', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('pr-privacy-prefs-updated', sync);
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

  // Built-in lightweight watch stopwatch so "Now" stamps real elapsed time
  const [watchSec, setWatchSec] = useState(() => initialSession?.watchSec || 0);
  const [watchRunning, setWatchRunning] = useState(false);
  const notesRef = useRef<HTMLTextAreaElement | null>(null);

  const [ytError, setYtError] = useState<string | null>(null);
  const [ytAnalyzeError, setYtAnalyzeError] = useState<string | null>(null);
  const [ytNotice, setYtNotice] = useState<string | null>(null);
  const [ytCardsSentFor, setYtCardsSentFor] = useState<string | null>(null);
  const [ytLibFilter, setYtLibFilter] = useState<WatchFilter>('all');
  const [ytSubjectFilter, setYtSubjectFilter] = useState<string>('all');
  const [ytLibSearch, setYtLibSearch] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [activeLibraryId, setActiveLibraryId] = useState<string | null>(
    () => initialSession?.activeLibraryId || null
  );
  const [ytDraft, setYtDraft] = useState<YouTubeDraft | null>(() => initialSession?.ytDraft || null);
  const [ytAnalyzing, setYtAnalyzing] = useState(false);

  // Persist active draft across AI sub-tabs (Notes / Assistant / YouTube)
  useEffect(() => {
    try {
      const payload: SavedYtSession = {
        ytUrl,
        ytSubject,
        ytChapter,
        ytTitleEdit,
        ytTranscript,
        playerStartSec,
        watchSec,
        splitMode,
        useStandardPlayer,
        activeLibraryId,
        ytDraft,
      };
      window.sessionStorage.setItem(
        YT_SESSION_KEY,
        JSON.stringify(sanitizeYtSessionForStorage(payload))
      );
    } catch {
      // Ignore restricted sessionStorage
    }
  }, [
    ytUrl,
    ytSubject,
    ytChapter,
    ytTitleEdit,
    ytTranscript,
    playerStartSec,
    watchSec,
    splitMode,
    useStandardPlayer,
    activeLibraryId,
    ytDraft,
  ]);

  useEffect(() => {
    if (!watchRunning) return;
    const id = window.setInterval(() => {
      setWatchSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [watchRunning]);

  const timestampCues = useMemo(
    () => extractTimestampsFromNotes(ytTranscript),
    [ytTranscript]
  );

  const copyText = async (key: string, text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      showToast(label, 'success');
      window.setTimeout(() => setCopiedKey((c) => (c === key ? null : c)), 1600);
    } catch {
      showToast('Copy failed.', 'warning');
    }
  };

  const resetStopwatch = (startAt = 0) => {
    setWatchRunning(false);
    setWatchSec(startAt);
    setStampInput(formatSecondsToTimestamp(startAt));
  };

  const fetchRealTitle = async (canonicalUrl: string, expectedVideoId: string) => {
    if (isStrictOfflineEnabled()) return;
    setLoadingMeta(true);
    try {
      const resp = await fetch('/api/youtube/oembed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: canonicalUrl }),
      });
      if (!resp.ok) return;
      const meta = (await resp.json()) as {
        videoId?: string;
        title?: string;
        author?: string;
        thumbnailUrl?: string;
      };
      if (
        meta?.title &&
        meta.videoId === expectedVideoId &&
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
        setYtTitleEdit((prev) => (prev.startsWith('Video · ') ? meta.title! : prev));
      }
    } catch {
      // Non-fatal: keep local fallback title
    } finally {
      setLoadingMeta(false);
    }
  };

  const handleLoadUrl = () => {
    const raw = ytUrl.trim();
    if (!raw) return;
    setYtError(null);
    setYtAnalyzeError(null);
    setYtNotice(null);
    setSearchTopic(null);
    setYtCardsSentFor(null);
    userEditedTitleRef.current = false;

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

    const vid = parsed.videoId || `pl-${parsed.playlistId}`;
    const existing = youtubeSources.find((v) => v.videoId === vid);
    if (existing) {
      handleSelectSaved(existing, parsed.startSeconds || existing.lastTimestampSec || 0);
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
      'Ready! Rename the title below if you like, press Sync as you watch, and stamp clickable notes.'
    );
    if (parsed.videoId && !inlineTitle) {
      void fetchRealTitle(canonical, parsed.videoId);
    }
  };

  const handleSaveCurrent = () => {
    if (!ytDraft) return;
    const cleanTitle = ytTitleEdit.trim() || ytDraft.title;
    const savedId = addYouTubeSource({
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
      watched: false,
      lastTimestampSec: playerStartSec > 0 ? playerStartSec : watchSec > 0 ? watchSec : undefined,
    });
    setYtDraft((prev) => (prev ? { ...prev, title: cleanTitle } : null));
    setActiveLibraryId(savedId);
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
    const useGemini = cfg.provider === 'gemini' && !isStrictOfflineEnabled();

    if (!useGemini && text.length < 30) {
      setYtAnalyzeError(
        'Add at least a short transcript or a few timestamped notes (30+ chars) so I can extract key points & flashcards.'
      );
      notesRef.current?.focus();
      return;
    }

    setYtError(null);
    setYtAnalyzeError(null);
    setYtCardsSentFor(null);
    setYtAnalyzing(true);
    const displayTitle = ytTitleEdit.trim() || ytDraft.title;

    try {
      if (useGemini) {
        try {
          const res = await analyzeYouTubeWithGeminiHelium({
            url: ytDraft.url,
            title: displayTitle,
            author: ytDraft.author,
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
          const updated: YouTubeDraft = {
            ...ytDraft,
            title: displayTitle,
            summary: res.summary,
            keyConcepts: res.keyConcepts,
            actionPlan: res.actionPlan,
            notebookNotes: res.notebookNotes,
            flashcards: aiCards,
            citations: res.citations,
          };
          setYtDraft(updated);
          if (activeLibraryId) {
            updateYouTubeSource(activeLibraryId, {
              title: displayTitle,
              subject: ytSubject,
              chapter: ytChapter.trim(),
              userNotes: text,
              summary: updated.summary,
              keyConcepts: updated.keyConcepts,
              actionPlan: updated.actionPlan,
              notebookNotes: updated.notebookNotes,
              flashcards: updated.flashcards,
              citations: updated.citations,
            });
          }
          showToast(
            `Analyzed with ${GEMINI_HELIUM_LABEL} — ${aiCards.length} card${aiCards.length === 1 ? '' : 's'} ready.`,
            'success'
          );
          return;
        } catch (err) {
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

      const source: NotebookSourceItem = {
        id: ytDraft.videoId,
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
      const updated: YouTubeDraft = {
        ...ytDraft,
        title: displayTitle,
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
      };
      setYtDraft(updated);
      if (activeLibraryId) {
        updateYouTubeSource(activeLibraryId, {
          title: displayTitle,
          subject: ytSubject,
          chapter: ytChapter.trim(),
          userNotes: text,
          summary: updated.summary,
          keyConcepts: updated.keyConcepts,
          actionPlan: updated.actionPlan,
          notebookNotes: updated.notebookNotes,
          flashcards: updated.flashcards,
        });
      }
      showToast(`Generated summary & ${localCards.length} cards locally.`, 'success');
    } finally {
      setYtAnalyzing(false);
    }
  };

  const handleAddTimestampLine = (overrideSecs?: number) => {
    const secs = overrideSecs !== undefined ? overrideSecs : parseTimestampToSeconds(stampInput);
    const label = formatSecondsToTimestamp(secs);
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

  const handleJumpTo = (secs: number) => {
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
    const resumeAt = startOverride ?? v.lastTimestampSec ?? parsed.startSeconds ?? 0;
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
    setYtCardsSentFor(null);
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
    if (activeLibraryId === vid.id) {
      setActiveLibraryId(null);
      setYtDraft(null);
      setYtUrl('');
      setYtTranscript('');
      setYtChapter('');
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

  const savedEntry = ytDraft ? youtubeSources.find((v) => v.videoId === ytDraft.videoId) : undefined;
  const isSaved = Boolean(savedEntry);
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
              onClick={() => setWatchRunning((r) => !r)}
              aria-label={watchRunning ? 'Pause watch timer' : 'Start watch timer'}
              className="pr-pill inline-flex h-6 items-center gap-1 border border-line bg-surface px-2 text-[10px] font-medium text-ink hover:border-line-strong cursor-pointer"
            >
              {watchRunning ? <Pause className="h-2.5 w-2.5" /> : <Play className="h-2.5 w-2.5 fill-current" />}
              <span>{watchRunning ? 'Pause' : 'Sync'}</span>
            </button>
            <button
              type="button"
              onClick={() => setWatchSec((s) => s + 60)}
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
          <span>Notes / Transcript {isSaved ? '(auto-saved to Library & Notes)' : '(save to keep)'}</span>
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

      <div className="flex flex-wrap items-center gap-2">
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
          <BookOpen className="h-3.5 w-3.5" /> Notes
        </button>
        <button
          type="button"
          onClick={handleExportVideoMarkdown}
          className="pr-btn-radius inline-flex items-center gap-1.5 border border-line bg-surface px-3 py-2 text-xs text-ink-secondary hover:text-ink cursor-pointer"
        >
          <Download className="h-3.5 w-3.5" /> .md
        </button>
        {safeExternalUrl(ytDraft.url) && (
          <a
            href={safeExternalUrl(ytDraft.url) || '#'}
            target="_blank"
            rel="noopener noreferrer"
            className="pr-btn-radius inline-flex items-center gap-1.5 border border-line bg-surface px-3 py-2 text-xs text-ink-secondary hover:text-ink"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Open
          </a>
        )}
      </div>
      {ytAnalyzeError && (
        <p role="alert" className="pr-card border-alert/40 bg-alert-soft px-3 py-2 text-xs text-alert">
          {ytAnalyzeError}
        </p>
      )}
    </div>
  ) : null;

  return (
    <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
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

          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={ytUrl}
              onChange={(e) => setYtUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleLoadUrl();
                }
              }}
              placeholder='Paste link, "Title | URL", or type a topic to search…'
              className="pr-control flex-1 px-3 py-2 text-sm"
            />
            <button
              type="button"
              onClick={handleLoadUrl}
              disabled={!ytUrl.trim()}
              className="pr-pill inline-flex min-h-[38px] items-center justify-center gap-1.5 bg-primary px-4 py-2 text-xs font-semibold text-primary-ink hover:bg-primary-hover disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <PlayCircle className="h-3.5 w-3.5" />
              <span>Watch Here</span>
            </button>
          </div>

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
                <p className="mt-0.5 text-[11px] text-ink-muted">Saved videos sync straight into Notebook, Q&amp;A, and flashcards.</p>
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
            <p className="pr-card border-primary/30 bg-primary-soft/35 px-3 py-2 text-xs text-ink-secondary">
              {ytNotice}
            </p>
          )}
          {ytError && (
            <p role="alert" className="pr-card border-alert/40 bg-alert-soft px-3 py-2 text-xs text-alert">
              {ytError}
            </p>
          )}

          {ytDraft && (
            <div className={`border-t border-line pt-4 ${splitMode ? 'grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start' : 'space-y-4'}`}>
              <div className={`space-y-3 ${splitMode ? 'lg:col-span-7' : ''}`}>
                {embedUrl &&
                  (offlineShield ? (
                    <div className="flex aspect-video flex-col items-center justify-center gap-2 rounded-[var(--radius-card)] border border-line bg-surface-muted/60 px-6 text-center text-xs text-ink-muted">
                      <p>Video embed paused while Strict Offline Shield is on.</p>
                      <p className="text-[11px]">You can still edit notes, cues, and flashcards offline below.</p>
                    </div>
                  ) : (
                    <div
                      className={`mx-auto w-[min(100%,calc((100dvh-10rem)*16/9))] overflow-hidden rounded-[var(--radius-card)] border border-line bg-black shadow-sm aspect-video lg:w-full ${
                        splitMode ? '' : 'lg:max-h-[46vh] lg:w-full'
                      }`}
                    >
                      <iframe
                        key={embedUrl}
                        title={ytTitleEdit || ytDraft.title}
                        src={embedUrl}
                        className="h-full w-full"
                        referrerPolicy="no-referrer"
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                        allowFullScreen
                      />
                    </div>
                  ))}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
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
                      onClick={() =>
                        addPwLecture(selectedDate, {
                          subject: ytSubject,
                          chapter: ytChapter.trim() || ytTitleEdit.trim() || 'YouTube Study',
                          topic: ytTitleEdit.trim() || ytDraft.title,
                          durationMin: Math.max(
                            5,
                            watchSec >= 300 ? Math.round(watchSec / 60) : ws.defaultSessionDurationMin || 45
                          ),
                          track: 'main12',
                          notesRevised: Boolean(ytTranscript.trim()),
                          dppSolved: false,
                        })
                      }
                      className="pr-pill inline-flex min-h-[34px] items-center gap-1.5 border border-line bg-surface px-3 py-1 text-xs font-medium text-ink hover:border-line-strong cursor-pointer"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5 text-recovery" />
                      <span>Log {watchSec >= 300 ? `${Math.round(watchSec / 60)}m` : 'Session'}</span>
                    </button>
                  </div>
                  <button
                    type="button"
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
                    Blank or blocked in Brave? Tap{' '}
                    <button
                      type="button"
                      onClick={() => setUseStandardPlayer((v) => !v)}
                      className="font-medium text-ink-secondary underline underline-offset-2 hover:text-ink cursor-pointer"
                    >
                      {useStandardPlayer ? 'Privacy player' : 'Standard player'}
                    </button>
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
                  {ytDraft.flashcards.length > 0 && (
                    <div className="space-y-2 border-t border-line pt-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-ink">
                          Active-Recall Cards ({ytDraft.flashcards.length})
                        </p>
                        <button
                          type="button"
                          disabled={ytCardsSentFor === ytDraft.videoId}
                          onClick={() => {
                            if (ytCardsSentFor === ytDraft.videoId) return;
                            const level = ws.grillLevels[0] || 'Core';
                            ytDraft.flashcards.forEach((fc) =>
                              addGrillCard({
                                subject: ytSubject || subjects[0],
                                chapter: ytChapter.trim() || ytTitleEdit.trim() || ytDraft.title,
                                level: fc.level || level,
                                question: fc.question,
                                answer: fc.answer,
                                formulaCue: fc.formulaCue || undefined,
                              })
                            );
                            setYtCardsSentFor(ytDraft.videoId);
                            showToast(
                              `Added ${ytDraft.flashcards.length} cards to ${ws.navLabels.grill}.`,
                              'success'
                            );
                          }}
                          className="pr-pill inline-flex items-center gap-1 border border-primary bg-primary-soft px-3 py-1 text-[11px] font-medium text-primary hover:bg-primary hover:text-primary-ink disabled:opacity-60 cursor-pointer"
                        >
                          {ytCardsSentFor === ytDraft.videoId ? (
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
      <div className={`pr-panel p-4 space-y-3 ${splitMode ? 'lg:col-span-12' : 'lg:col-span-4'}`}>
        <div className="space-y-2">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="pr-heading-sm text-sm font-bold text-ink">
              Library ({youtubeSources.length})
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
            No saved videos yet. Paste a link and tap <strong className="text-ink">Save to Library</strong> so it stays searchable and automatically feeds into <strong className="text-ink">Notes</strong>.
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
                        src={vid.thumbnailUrl}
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
