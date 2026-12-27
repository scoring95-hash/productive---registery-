import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Cpu,
  ExternalLink,
  Loader2,
  Maximize2,
  Minimize2,
  Play,
  PlayCircle,
  Plus,
  Search,
  Sparkles,
  Timer,
  Trash2,
} from 'lucide-react';
import { useStudy } from '../../context/StudyContext';
import { AiCitation, YouTubeFlashcard, YouTubeSource } from '../../types/study';
import { buildFlashcards, buildStudyGuide, NotebookSourceItem } from '../../utils/notebookEngine';
import {
  buildYouTubeEmbedUrl,
  extractTimestampsFromNotes,
  formatSecondsToTimestamp,
  getYouTubeThumbnail,
  parseTimestampToSeconds,
  parseYouTubeUrl,
} from '../../utils/youtube';
import { SimpleMarkdown } from '../SimpleMarkdown';
import { useServerCapabilities } from './shared';

type WatchFilter = 'all' | 'unwatched' | 'watched';

interface YouTubeSearchResult {
  videoId: string;
  url: string;
  title: string;
  author: string;
  thumbnailUrl: string;
}

export function YouTubeStudioTab({
  onOpenNotebookLM,
  onOpenOpenJarvis,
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
  const serverCaps = useServerCapabilities();

  const ws = state.settings.workspace;
  const subjects = ws.subjects.length > 0 ? ws.subjects : ['General'];
  const youtubeSources = state.youtubeSources ?? [];

  const [ytSearchQuery, setYtSearchQuery] = useState('');
  const [ytSearching, setYtSearching] = useState(false);
  const [ytSearchResults, setYtSearchResults] = useState<YouTubeSearchResult[]>([]);
  const [ytSearchNote, setYtSearchNote] = useState<string | null>(null);
  const [ytUrl, setYtUrl] = useState('');
  const [ytSubject, setYtSubject] = useState(subjects[0]);
  const [ytChapter, setYtChapter] = useState('');
  const [ytTranscript, setYtTranscript] = useState('');
  const [stampInput, setStampInput] = useState('02:30');
  const [stampText, setStampText] = useState('');
  const [playerStartSec, setPlayerStartSec] = useState(0);
  const [playerAutoplay, setPlayerAutoplay] = useState(false);
  const [theaterMode, setTheaterMode] = useState(false);

  const [ytFetchingMeta, setYtFetchingMeta] = useState(false);
  const [ytAnalyzing, setYtAnalyzing] = useState(false);
  const [ytError, setYtError] = useState<string | null>(null);
  const [ytNotice, setYtNotice] = useState<string | null>(null);
  const [ytCardsSentFor, setYtCardsSentFor] = useState<string | null>(null);
  const [ytLibFilter, setYtLibFilter] = useState<WatchFilter>('all');
  const [ytSubjectFilter, setYtSubjectFilter] = useState<string>('all');
  const [ytLibSearch, setYtLibSearch] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [activeLibraryId, setActiveLibraryId] = useState<string | null>(null);
  const [ytDraft, setYtDraft] = useState<{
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
  } | null>(null);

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

  const handleSearch = async () => {
    const q = ytSearchQuery.trim();
    if (q.length < 2) return;
    setYtError(null);
    setYtNotice(null);
    setYtSearchNote(null);
    setYtSearching(true);
    try {
      const resp = await fetch('/api/youtube/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: q, subject: ytSubject }),
      });
      const ct = resp.headers.get('content-type') || '';
      const data = ct.includes('application/json') ? await resp.json() : null;
      if (!resp.ok || !data) {
        throw new Error(
          data?.error || 'Could not reach YouTube search right now. Paste a video URL directly above.'
        );
      }
      const list = Array.isArray(data.results) ? data.results : [];
      setYtSearchResults(list);
      if (data.note) setYtSearchNote(data.note);
      else if (list.length === 0) setYtSearchNote('No matching videos found. Try another keyword.');
    } catch (err) {
      setYtNotice(err instanceof Error ? err.message : 'YouTube search unavailable.');
    } finally {
      setYtSearching(false);
    }
  };

  const selectResult = (res: YouTubeSearchResult) => {
    setYtUrl(res.url);
    setYtCardsSentFor(null);
    setYtError(null);
    setYtNotice(null);
    setPlayerStartSec(0);
    setPlayerAutoplay(false);
    setActiveLibraryId(null);
    setYtDraft({
      videoId: res.videoId,
      url: res.url,
      title: res.title,
      author: res.author,
      thumbnailUrl: res.thumbnailUrl,
      summary: '',
      keyConcepts: [],
      actionPlan: [],
      notebookNotes: '',
      flashcards: [],
      citations: [],
    });
  };

  const handleLoadUrl = async () => {
    const raw = ytUrl.trim();
    if (!raw) return;
    setYtError(null);
    setYtNotice(null);
    setYtCardsSentFor(null);
    setYtFetchingMeta(true);

    const parsedLocal = parseYouTubeUrl(raw);
    if (!parsedLocal.isValid) {
      setYtFetchingMeta(false);
      setYtError(
        'Could not recognize that YouTube link. Paste a watch, youtu.be, Shorts, live, playlist URL, or 11-character video ID.'
      );
      return;
    }

    try {
      if (!serverCaps.serverActive) {
        throw new Error('fallback');
      }
      const resp = await fetch('/api/youtube/oembed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: raw }),
      });
      const ct = resp.headers.get('content-type') || '';
      const data = ct.includes('application/json') ? await resp.json() : null;
      if (resp.ok && data?.videoId) {
        setYtDraft({
          videoId: data.videoId,
          playlistId: parsedLocal.playlistId,
          url: data.url,
          title: data.title,
          author: data.author,
          thumbnailUrl: data.thumbnailUrl,
          summary: '',
          keyConcepts: [],
          actionPlan: [],
          notebookNotes: '',
          flashcards: [],
          citations: [],
        });
        setPlayerStartSec(parsedLocal.startSeconds);
        setPlayerAutoplay(false);
        setActiveLibraryId(null);
        return;
      }
      throw new Error('fallback');
    } catch {
      // Zero-cost client-side fallback for static hosting or offline mode
      const vid = parsedLocal.videoId || `pl-${parsedLocal.playlistId}`;
      const canonical = parsedLocal.videoId
        ? `https://www.youtube.com/watch?v=${parsedLocal.videoId}${parsedLocal.playlistId ? `&list=${parsedLocal.playlistId}` : ''}`
        : `https://www.youtube.com/playlist?list=${parsedLocal.playlistId}`;
      setYtDraft({
        videoId: vid,
        playlistId: parsedLocal.playlistId,
        url: canonical,
        title: parsedLocal.videoId
          ? `YouTube Video (${parsedLocal.videoId})`
          : `YouTube Playlist (${parsedLocal.playlistId?.slice(0, 10)}…)`,
        author: 'Direct Embed (Free · Zero API Key)',
        thumbnailUrl: getYouTubeThumbnail(parsedLocal.videoId),
        summary: '',
        keyConcepts: [],
        actionPlan: [],
        notebookNotes: '',
        flashcards: [],
        citations: [],
      });
      setPlayerStartSec(parsedLocal.startSeconds);
      setPlayerAutoplay(false);
      setActiveLibraryId(null);
      setYtNotice(
        'Loaded directly in privacy-enhanced focus mode (free, no server API needed). You can rename the topic/chapter below and paste notes or timestamps.'
      );
    } finally {
      setYtFetchingMeta(false);
    }
  };

  const handleLocalSummarize = () => {
    if (!ytDraft) return;
    const text = ytTranscript.trim();
    if (text.length < 30) {
      setYtError('Paste at least a short transcript or study notes above to generate free local flashcards & summary.');
      return;
    }
    setYtError(null);
    setYtCardsSentFor(null);
    const source: NotebookSourceItem = {
      id: ytDraft.videoId,
      title: ytChapter.trim() || ytDraft.title,
      kind: 'youtube',
      content: text,
      meta: ytSubject,
    };
    const guide = buildStudyGuide(source.title, [source]);
    const localCards = buildFlashcards([source]).map((c) => ({
      question: c.question,
      answer: c.answer,
      level: ws.grillLevels[0] || 'Core',
    }));
    const updated = {
      ...ytDraft,
      summary:
        guide.takeaways
          .slice(0, 3)
          .map((t) => `- ${t.text}`)
          .join('\n') || 'Notes captured and indexed locally.',
      keyConcepts: guide.keyTerms.slice(0, 6).map((k) => `${k.term} (${k.count}×)`),
      actionPlan: [
        `Re-watch key timestamp markers (${timestampCues.length} saved).`,
        `Send ${localCards.length} generated flashcards to ${ws.navLabels.grill}.`,
        'Open NotebookLM → Audio Overview for a 2-host spoken recap.',
      ],
      notebookNotes: guide.markdown,
      flashcards: localCards,
    };
    setYtDraft(updated);
    if (activeLibraryId) {
      updateYouTubeSource(activeLibraryId, {
        subject: ytSubject,
        chapter: ytChapter.trim() || ytDraft.title,
        userNotes: text,
        summary: updated.summary,
        keyConcepts: updated.keyConcepts,
        actionPlan: updated.actionPlan,
        notebookNotes: updated.notebookNotes,
        flashcards: updated.flashcards,
      });
    }
    showToast('Free local summary & flashcards generated!', 'success');
  };

  const handleAnalyze = async () => {
    if (!ytDraft) return;
    setYtError(null);
    setYtNotice(null);
    setYtCardsSentFor(null);
    setYtAnalyzing(true);
    try {
      const resp = await fetch('/api/youtube/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: ytDraft.url,
          title: ytDraft.title,
          author: ytDraft.author,
          subject: ytSubject,
          chapter: ytChapter.trim() || ytDraft.title,
          transcriptOrNotes: ytTranscript.trim(),
        }),
      });
      const ct = resp.headers.get('content-type') || '';
      const data = ct.includes('application/json') ? await resp.json() : null;
      if (!resp.ok || !data) {
        throw new Error(
          data?.error ||
            'Cloud Gemini analyzer is not configured on this host — using Free Local Summarizer instead!'
        );
      }
      const updated = {
        ...ytDraft,
        summary: data.summary || '',
        keyConcepts: Array.isArray(data.keyConcepts) ? data.keyConcepts : [],
        actionPlan: Array.isArray(data.actionPlan) ? data.actionPlan : [],
        notebookNotes: data.notebookNotes || '',
        flashcards: Array.isArray(data.flashcards) ? data.flashcards : [],
        citations: Array.isArray(data.citations) ? data.citations : [],
      };
      setYtDraft(updated);
      if (activeLibraryId) {
        updateYouTubeSource(activeLibraryId, {
          subject: ytSubject,
          chapter: ytChapter.trim() || ytDraft.title,
          userNotes: ytTranscript.trim(),
          summary: updated.summary,
          keyConcepts: updated.keyConcepts,
          actionPlan: updated.actionPlan,
          notebookNotes: updated.notebookNotes,
          flashcards: updated.flashcards,
          citations: updated.citations,
        });
      }
      showToast('Video summarized and cards ready.', 'success');
    } catch (err) {
      if (ytTranscript.trim().length >= 30) {
        setYtNotice('Server Gemini unavailable here — generated a free local study pack from your notes instead!');
        handleLocalSummarize();
      } else {
        setYtNotice(err instanceof Error ? err.message : 'Server analysis unavailable.');
      }
    } finally {
      setYtAnalyzing(false);
    }
  };

  const handleAddTimestampLine = () => {
    const secs = parseTimestampToSeconds(stampInput);
    const label = formatSecondsToTimestamp(secs);
    const note = stampText.trim() || 'Key concept';
    const nextNotes = ytTranscript.trim()
      ? `${ytTranscript.trim()}\n[${label}] ${note}`
      : `[${label}] ${note}`;
    setYtTranscript(nextNotes);
    setStampText('');
    if (activeLibraryId) {
      updateYouTubeSource(activeLibraryId, { userNotes: nextNotes });
    }
    showToast(`Added timestamp marker [${label}].`, 'success');
  };

  const handleJumpTo = (secs: number) => {
    setPlayerStartSec(secs);
    setPlayerAutoplay(true);
    showToast(`Jumping player to ${formatSecondsToTimestamp(secs)}`, 'info');
  };

  const handleSelectSaved = (v: YouTubeSource) => {
    const parsed = parseYouTubeUrl(v.url);
    setActiveLibraryId(v.id);
    setYtUrl(v.url);
    setYtSubject(v.subject);
    setYtChapter(v.chapter);
    setYtTranscript(v.userNotes || '');
    setPlayerStartSec(parsed.startSeconds);
    setPlayerAutoplay(false);
    setYtCardsSentFor(null);
    setYtError(null);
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

  const embedUrl = useMemo(() => {
    if (!ytDraft) return null;
    const realId = ytDraft.videoId.startsWith('pl-') ? undefined : ytDraft.videoId;
    return buildYouTubeEmbedUrl(realId, ytDraft.playlistId, playerStartSec, playerAutoplay);
  }, [ytDraft, playerStartSec, playerAutoplay]);

  const isSaved = Boolean(ytDraft && youtubeSources.some((v) => v.videoId === ytDraft.videoId));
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
        vid.author.toLowerCase().includes(q)
      );
    });
  }, [youtubeSources, ytLibFilter, ytSubjectFilter, ytLibSearch]);

  return (
    <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      <div className={`space-y-4 ${theaterMode ? 'lg:col-span-12' : 'lg:col-span-8'}`}>
        {/* Focus URL Loader Bar (always fast, zero API key required) */}
        <div className="pr-panel p-4 space-y-3 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="pr-heading-sm text-sm font-bold text-ink">
                YouTube Focus Player
              </h2>
              <p className="mt-0.5 text-xs text-ink-secondary">
                Paste any YouTube video, Shorts, or playlist link to watch distraction-free with clickable timestamp notes — 100% free.
              </p>
            </div>
            {ytDraft && (
              <button
                type="button"
                onClick={() => setTheaterMode((v) => !v)}
                className="pr-btn-radius inline-flex items-center gap-1.5 border border-line bg-surface px-2.5 py-1.5 text-[11px] font-medium text-ink-secondary hover:text-ink cursor-pointer"
              >
                {theaterMode ? (
                  <>
                    <Minimize2 className="h-3.5 w-3.5" /> Exit Theater
                  </>
                ) : (
                  <>
                    <Maximize2 className="h-3.5 w-3.5" /> Theater Mode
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
                  void handleLoadUrl();
                }
              }}
              placeholder="Paste a YouTube link here (e.g. https://youtu.be/…)"
              className="pr-control flex-1 px-3 py-2 text-sm"
            />
            <button
              type="button"
              onClick={() => void handleLoadUrl()}
              disabled={ytFetchingMeta || !ytUrl.trim()}
              className="pr-btn-radius inline-flex items-center justify-center gap-1.5 border border-primary bg-primary px-4 py-2 text-xs font-semibold text-primary-ink disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {ytFetchingMeta ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <PlayCircle className="h-3.5 w-3.5" />
              )}
              <span>Watch Here</span>
            </button>
          </div>

          {/* Optional AI Lecture Search (shown only when server Gemini API is active) */}
          {serverCaps.geminiConfigured && (
            <details className="border-t border-line pt-2.5 group">
              <summary className="cursor-pointer list-none text-[11px] font-medium text-ink-muted hover:text-ink">
                ▸ Search YouTube by topic
              </summary>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSearch();
                }}
                className="mt-2 flex flex-col gap-2 sm:flex-row"
              >
                <input
                  value={ytSearchQuery}
                  onChange={(e) => setYtSearchQuery(e.target.value)}
                  placeholder={`Search e.g. "${subjects[0]} explained clearly"`}
                  className="pr-control flex-1 px-3 py-1.5 text-xs"
                />
                <button
                  type="submit"
                  disabled={ytSearching || ytSearchQuery.trim().length < 2}
                  className="pr-btn-radius inline-flex items-center justify-center gap-1.5 border border-line bg-canvas px-3.5 py-1.5 text-xs font-medium text-ink hover:border-primary disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  {ytSearching ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Search className="h-3.5 w-3.5" />
                  )}
                  <span>Search</span>
                </button>
              </form>
            </details>
          )}

          {ytSearchNote && <p className="text-xs text-ink-muted">{ytSearchNote}</p>}
          {ytNotice && (
            <p className="pr-card border-primary/30 bg-primary-soft/35 px-3 py-2 text-xs text-ink-secondary">
              {ytNotice}
            </p>
          )}
          {ytError && (
            <p className="pr-card border-alert/40 bg-alert-soft px-3 py-2 text-xs text-alert">
              {ytError}
            </p>
          )}

          {ytSearchResults.length > 0 && (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {ytSearchResults.map((res) => (
                <button
                  key={res.videoId}
                  type="button"
                  onClick={() => selectResult(res)}
                  className="pr-card flex items-start gap-2.5 bg-canvas p-2 text-left hover:border-primary transition-colors cursor-pointer"
                >
                  <img
                    src={res.thumbnailUrl}
                    alt=""
                    loading="lazy"
                    className="h-14 w-24 shrink-0 rounded-md object-cover border border-line"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 text-xs font-semibold text-ink">{res.title}</p>
                    <p className="mt-0.5 truncate text-[11px] text-ink-muted">{res.author}</p>
                  </div>
                </button>
              ))}
            </div>
          )}

          {ytDraft && (
            <div className="space-y-4 border-t border-line pt-4">
              {embedUrl && (
                <div className="overflow-hidden rounded-[var(--radius-card)] border border-line bg-black aspect-video shadow-sm">
                  <iframe
                    key={embedUrl}
                    title={ytDraft.title}
                    src={embedUrl}
                    className="h-full w-full"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                  />
                </div>
              )}

              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <h3 className="text-base font-semibold text-ink">{ytDraft.title}</h3>
                  <p className="text-xs text-ink-secondary">{ytDraft.author}</p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      addYouTubeSource({
                        videoId: ytDraft.videoId,
                        url: ytDraft.url,
                        title: ytChapter.trim() && ytDraft.title.startsWith('YouTube Video (')
                          ? ytChapter.trim()
                          : ytDraft.title,
                        author: ytDraft.author,
                        thumbnailUrl: ytDraft.thumbnailUrl,
                        subject: ytSubject,
                        chapter: ytChapter.trim() || ytDraft.title,
                        userNotes: ytTranscript.trim(),
                        summary: ytDraft.summary,
                        keyConcepts: ytDraft.keyConcepts,
                        actionPlan: ytDraft.actionPlan,
                        notebookNotes: ytDraft.notebookNotes,
                        flashcards: ytDraft.flashcards,
                        citations: ytDraft.citations,
                        watched: false,
                      })
                    }
                    className="pr-btn-radius inline-flex items-center gap-1.5 border border-primary bg-primary-soft px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary hover:text-primary-ink cursor-pointer"
                  >
                    {isSaved ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-recovery" />
                    ) : (
                      <Plus className="h-3.5 w-3.5" />
                    )}
                    <span>{isSaved ? 'Update Saved' : 'Save to Library'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      startTimer('block1');
                      showToast('Focus timer started for Block 1.', 'success', {
                        label: 'Open Today',
                        onClick: () => setActiveTab('today'),
                      });
                    }}
                    className="pr-btn-radius inline-flex items-center gap-1.5 border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:border-line-strong cursor-pointer"
                  >
                    <Timer className="h-3.5 w-3.5 text-primary" /> Start Timer
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      addPwLecture(selectedDate, {
                        subject: ytSubject,
                        chapter: ytChapter.trim() || 'YouTube Lecture',
                        topic: ytDraft.title,
                        durationMin: ws.defaultSessionDurationMin || 60,
                        track: 'main12',
                        notesRevised: false,
                        dppSolved: false,
                      })
                    }
                    className="pr-btn-radius inline-flex items-center gap-1.5 border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:border-line-strong cursor-pointer"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 text-recovery" /> Log Session
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="space-y-1 text-xs text-ink-secondary">
                  <span>Subject / Category</span>
                  <select
                    value={ytSubject}
                    onChange={(e) => setYtSubject(e.target.value)}
                    className="pr-control w-full px-3 py-2 text-xs"
                  >
                    {subjects.map((sub) => (
                      <option key={sub} value={sub}>
                        {sub}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1 text-xs text-ink-secondary">
                  <span>Title / Chapter Tag</span>
                  <input
                    value={ytChapter}
                    onChange={(e) => setYtChapter(e.target.value)}
                    placeholder="e.g. Electrostatics L3 — Gauss Law"
                    className="pr-control w-full px-3 py-2 text-xs"
                  />
                </label>
              </div>

              {/* Quick Timestamp Marker Builder */}
              <div className="pr-card bg-canvas p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink">
                    <Clock className="h-3.5 w-3.5 text-primary" />
                    Clickable Timestamp Jump Notes
                  </p>
                  <span className="text-[10px] text-ink-muted">
                    Write <code className="font-mono">[04:32] formula</code> to create jump pills
                  </span>
                </div>

                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    value={stampInput}
                    onChange={(e) => setStampInput(e.target.value)}
                    placeholder="mm:ss"
                    aria-label="Timestamp"
                    className="pr-control w-full sm:w-24 px-2.5 py-1.5 font-mono text-xs"
                  />
                  <input
                    value={stampText}
                    onChange={(e) => setStampText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddTimestampLine();
                      }
                    }}
                    placeholder="Note at this timestamp (e.g. Key derivation)…"
                    className="pr-control flex-1 px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    onClick={handleAddTimestampLine}
                    className="pr-btn-radius inline-flex items-center justify-center gap-1 border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:border-primary cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="h-3 w-3" /> Stamp
                  </button>
                </div>

                {timestampCues.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {timestampCues.map((cue) => (
                      <button
                        key={cue.seconds}
                        type="button"
                        onClick={() => handleJumpTo(cue.seconds)}
                        className="pr-pill inline-flex items-center gap-1.5 border border-primary/40 bg-primary-soft/50 px-2.5 py-1 text-[11px] font-medium text-ink hover:border-primary cursor-pointer"
                      >
                        <Play className="h-2.5 w-2.5 text-primary fill-current" />
                        <span className="font-mono text-primary">{cue.label}</span>
                        <span className="max-w-[160px] truncate text-ink-secondary">
                          {cue.snippet}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <label className="block space-y-1 text-xs text-ink-secondary">
                <span>Your Notes or Transcript (auto-synced to NotebookLM &amp; OpenJarvis)</span>
                <textarea
                  rows={5}
                  value={ytTranscript}
                  onChange={(e) => {
                    setYtTranscript(e.target.value);
                    if (activeLibraryId) {
                      updateYouTubeSource(activeLibraryId, { userNotes: e.target.value });
                    }
                  }}
                  placeholder="Paste transcript text or write timestamped takeaways here…"
                  className="pr-control w-full px-3 py-2 text-xs leading-relaxed"
                />
              </label>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleLocalSummarize}
                  className="pr-btn-radius inline-flex items-center gap-1.5 border border-primary bg-primary px-3.5 py-2 text-xs font-semibold text-primary-ink cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Free Local Summary &amp; Cards</span>
                </button>
                {serverCaps.geminiConfigured && (
                  <button
                    type="button"
                    onClick={() => void handleAnalyze()}
                    disabled={ytAnalyzing}
                    className="pr-btn-radius inline-flex items-center gap-1.5 border border-line bg-surface px-3 py-2 text-xs font-medium text-ink hover:border-primary disabled:opacity-50 cursor-pointer"
                  >
                    {ytAnalyzing ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5 text-primary" />
                    )}
                    <span>{ytAnalyzing ? 'Analyzing…' : 'Gemini Analyze'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onOpenNotebookLM}
                  className="pr-btn-radius inline-flex items-center gap-1.5 border border-line bg-surface px-3 py-2 text-xs text-ink-secondary hover:text-ink cursor-pointer"
                >
                  <BookOpen className="h-3.5 w-3.5" /> NotebookLM
                </button>
                {onOpenOpenJarvis && (
                  <button
                    type="button"
                    onClick={onOpenOpenJarvis}
                    className="pr-btn-radius inline-flex items-center gap-1.5 border border-line bg-surface px-3 py-2 text-xs text-ink-secondary hover:text-ink cursor-pointer"
                  >
                    <Cpu className="h-3.5 w-3.5" /> Local AI
                  </button>
                )}
                <a
                  href={ytDraft.url}
                  target="_blank"
                  rel="noreferrer"
                  className="pr-btn-radius inline-flex items-center gap-1.5 border border-line bg-surface px-3 py-2 text-xs text-ink-secondary hover:text-ink"
                >
                  <ExternalLink className="h-3.5 w-3.5" /> YouTube
                </a>
              </div>

              {(ytDraft.summary || ytDraft.keyConcepts.length > 0) && (
                <div className="pr-card bg-canvas p-4 space-y-4">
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
                      <ul className="mt-1.5 list-disc space-y-1 pl-5 text-xs text-ink-secondary">
                        {ytDraft.keyConcepts.map((c, i) => (
                          <li key={i}>{c}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {ytDraft.actionPlan.length > 0 && (
                    <div>
                      <p className="text-xs font-semibold text-ink">Action Plan</p>
                      <ol className="mt-1.5 list-decimal space-y-1 pl-5 text-xs text-ink-secondary">
                        {ytDraft.actionPlan.map((step, i) => (
                          <li key={i}>{step}</li>
                        ))}
                      </ol>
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
                                chapter: ytChapter.trim() || ytDraft.title,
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
                          className="pr-btn-radius inline-flex items-center gap-1 border border-primary bg-primary-soft px-2.5 py-1 text-[11px] font-medium text-primary hover:bg-primary hover:text-primary-ink disabled:opacity-60 cursor-pointer"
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
                  {ytDraft.notebookNotes && (
                    <div className="border-t border-line pt-3 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-ink">NotebookLM / OpenJarvis Notes</p>
                        <button
                          type="button"
                          onClick={() =>
                            void copyText('yt-nb', ytDraft.notebookNotes, 'Notes copied.')
                          }
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-primary cursor-pointer"
                        >
                          <Copy className="h-3 w-3" />
                          {copiedKey === 'yt-nb' ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                      <pre className="pr-control max-h-48 overflow-y-auto whitespace-pre-wrap p-3 font-sans text-xs text-ink-secondary">
                        {ytDraft.notebookNotes}
                      </pre>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Library Sidebar */}
      <div className={`pr-panel p-4 space-y-3 ${theaterMode ? 'lg:col-span-12' : 'lg:col-span-4'}`}>
        <div className="space-y-2">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="pr-heading-sm text-sm font-bold text-ink">
              Video Library ({youtubeSources.length})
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
              placeholder="Filter saved videos…"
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
            No videos saved yet. Paste any YouTube link on the left and click{' '}
            <strong className="text-ink">Save to Library</strong> — saved videos automatically become grounded sources inside{' '}
            <strong className="text-ink">NotebookLM Studio</strong> and <strong className="text-ink">OpenJarvis</strong>.
          </p>
        ) : visibleLibrary.length === 0 ? (
          <p className="py-4 text-center text-xs text-ink-muted">No matching saved videos.</p>
        ) : (
          <div className="space-y-2.5 max-h-[640px] overflow-y-auto pr-1 pr-scroll-subtle">
            {visibleLibrary.map((vid) => {
              const selected = activeLibraryId === vid.id;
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
                    <img
                      src={vid.thumbnailUrl}
                      alt=""
                      loading="lazy"
                      className="h-12 w-20 shrink-0 rounded-md object-cover border border-line"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-2 text-xs font-semibold text-ink">{vid.title}</p>
                      <p className="mt-0.5 truncate text-[11px] text-ink-muted">
                        {vid.subject} · {vid.author}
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
                        onClick={() => deleteYouTubeSource(vid.id)}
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
