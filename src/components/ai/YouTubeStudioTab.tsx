import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Loader2,
  PlayCircle,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useStudy } from '../../context/StudyContext';
import { AiCitation, YouTubeFlashcard, YouTubeSource } from '../../types/study';
import { SimpleMarkdown } from '../SimpleMarkdown';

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
}: {
  onOpenNotebookLM: () => void;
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
  } = useStudy();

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
  const [ytFetchingMeta, setYtFetchingMeta] = useState(false);
  const [ytAnalyzing, setYtAnalyzing] = useState(false);
  const [ytError, setYtError] = useState<string | null>(null);
  const [ytCardsSentFor, setYtCardsSentFor] = useState<string | null>(null);
  const [ytLibFilter, setYtLibFilter] = useState<WatchFilter>('all');
  const [ytLibSearch, setYtLibSearch] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [activeLibraryId, setActiveLibraryId] = useState<string | null>(null);
  const [ytDraft, setYtDraft] = useState<{
    videoId: string;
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
    setYtSearchNote(null);
    setYtSearching(true);
    try {
      const resp = await fetch('/api/youtube/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: q, subject: ytSubject }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data?.error || 'Could not search YouTube.');
      const list = Array.isArray(data.results) ? data.results : [];
      setYtSearchResults(list);
      if (data.note) setYtSearchNote(data.note);
      else if (list.length === 0) setYtSearchNote('No matching videos found. Try another keyword.');
    } catch (err) {
      setYtError(err instanceof Error ? err.message : 'YouTube search failed.');
    } finally {
      setYtSearching(false);
    }
  };

  const selectResult = (res: YouTubeSearchResult) => {
    setYtUrl(res.url);
    setYtCardsSentFor(null);
    setYtError(null);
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
    if (!ytUrl.trim()) return;
    setYtError(null);
    setYtCardsSentFor(null);
    setYtFetchingMeta(true);
    try {
      const resp = await fetch('/api/youtube/oembed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: ytUrl.trim() }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data?.error || 'Could not load video.');
      setYtDraft({
        videoId: data.videoId,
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
      setActiveLibraryId(null);
    } catch (err) {
      setYtError(err instanceof Error ? err.message : 'Failed to load YouTube link.');
    } finally {
      setYtFetchingMeta(false);
    }
  };

  const handleAnalyze = async () => {
    if (!ytDraft) return;
    setYtError(null);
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
      const data = await resp.json();
      if (!resp.ok) throw new Error(data?.error || 'Could not analyze video.');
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
      setYtError(err instanceof Error ? err.message : 'Analysis failed.');
    } finally {
      setYtAnalyzing(false);
    }
  };

  const handleSelectSaved = (v: YouTubeSource) => {
    setActiveLibraryId(v.id);
    setYtUrl(v.url);
    setYtSubject(v.subject);
    setYtChapter(v.chapter);
    setYtTranscript(v.userNotes || '');
    setYtCardsSentFor(null);
    setYtError(null);
    setYtDraft({
      videoId: v.videoId,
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

  const isSaved = Boolean(ytDraft && youtubeSources.some((v) => v.videoId === ytDraft.videoId));
  const watchedCount = youtubeSources.filter((v) => v.watched).length;
  const watchPct =
    youtubeSources.length > 0 ? Math.round((watchedCount / youtubeSources.length) * 100) : 0;

  const visibleLibrary = useMemo(() => {
    const q = ytLibSearch.trim().toLowerCase();
    return youtubeSources.filter((vid) => {
      if (ytLibFilter === 'watched' && !vid.watched) return false;
      if (ytLibFilter === 'unwatched' && vid.watched) return false;
      if (!q) return true;
      return (
        vid.title.toLowerCase().includes(q) ||
        vid.subject.toLowerCase().includes(q) ||
        vid.chapter.toLowerCase().includes(q) ||
        vid.author.toLowerCase().includes(q)
      );
    });
  }, [youtubeSources, ytLibFilter, ytLibSearch]);

  return (
    <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      <div className="space-y-4 lg:col-span-8">
        <div className="pr-panel p-4 space-y-3 sm:p-5">
          <div>
            <h2 className="pr-heading-sm text-sm font-bold text-ink">Search YouTube Lectures</h2>
            <p className="mt-0.5 text-xs text-ink-secondary">
              Find real educational videos (cached locally on repeat searches), then watch, summarize, and turn them into flashcards.
            </p>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSearch();
            }}
            className="flex flex-col gap-2 sm:flex-row"
          >
            <input
              value={ytSearchQuery}
              onChange={(e) => setYtSearchQuery(e.target.value)}
              placeholder={`Search e.g. "${subjects[0]} explained clearly"`}
              className="pr-control flex-1 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              disabled={ytSearching || ytSearchQuery.trim().length < 2}
              className="pr-btn-radius inline-flex items-center justify-center gap-1.5 border border-primary bg-primary-soft px-4 py-2 text-xs font-semibold text-primary hover:bg-primary hover:text-primary-ink disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              {ytSearching ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Search className="h-3.5 w-3.5" />
              )}
              <span>{ytSearching ? 'Searching…' : 'Search'}</span>
            </button>
          </form>

          {ytSearchNote && <p className="text-xs text-ink-muted">{ytSearchNote}</p>}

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
        </div>

        <div className="pr-panel p-4 space-y-3 sm:p-5">
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="url"
              value={ytUrl}
              onChange={(e) => setYtUrl(e.target.value)}
              placeholder="Or paste a YouTube link: https://www.youtube.com/watch?v=..."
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
              <span>Load Video</span>
            </button>
          </div>

          {ytError && (
            <p className="pr-card border-alert/40 bg-alert-soft px-3 py-2 text-xs text-alert">
              {ytError}
            </p>
          )}

          {ytDraft && (
            <div className="space-y-4 border-t border-line pt-4">
              <div className="overflow-hidden rounded-[var(--radius-card)] border border-line bg-black aspect-video">
                <iframe
                  title={ytDraft.title}
                  src={`https://www.youtube-nocookie.com/embed/${ytDraft.videoId}`}
                  className="h-full w-full"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                />
              </div>

              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-semibold text-ink">{ytDraft.title}</h3>
                  <p className="text-xs text-ink-secondary">{ytDraft.author}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      addYouTubeSource({
                        videoId: ytDraft.videoId,
                        url: ytDraft.url,
                        title: ytDraft.title,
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
                    className="pr-btn-radius inline-flex items-center gap-1.5 border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:border-line-strong cursor-pointer"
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
                    <CheckCircle2 className="h-3.5 w-3.5 text-primary" /> Log as Session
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
                  <span>Chapter or Topic</span>
                  <input
                    value={ytChapter}
                    onChange={(e) => setYtChapter(e.target.value)}
                    placeholder="e.g. Electrostatics, Design Basics..."
                    className="pr-control w-full px-3 py-2 text-xs"
                  />
                </label>
              </div>

              <label className="block space-y-1 text-xs text-ink-secondary">
                <span>Your Notes or Transcript (auto-saved & sent to NotebookLM)</span>
                <textarea
                  rows={4}
                  value={ytTranscript}
                  onChange={(e) => {
                    setYtTranscript(e.target.value);
                    if (activeLibraryId) {
                      updateYouTubeSource(activeLibraryId, { userNotes: e.target.value });
                    }
                  }}
                  placeholder="Paste transcript text or type your takeaways here…"
                  className="pr-control w-full px-3 py-2 text-xs"
                />
              </label>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleAnalyze()}
                  disabled={ytAnalyzing}
                  className="pr-btn-radius inline-flex items-center gap-1.5 border border-primary bg-primary px-4 py-2 text-xs font-semibold text-primary-ink disabled:opacity-50 cursor-pointer"
                >
                  {ytAnalyzing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  <span>{ytAnalyzing ? 'Analyzing…' : 'Summarize & Make Cards'}</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenNotebookLM}
                  className="pr-btn-radius inline-flex items-center gap-1.5 border border-line bg-surface px-3 py-2 text-xs text-ink-secondary hover:text-ink cursor-pointer"
                >
                  <BookOpen className="h-3.5 w-3.5" /> Open NotebookLM
                </button>
                <a
                  href={ytDraft.url}
                  target="_blank"
                  rel="noreferrer"
                  className="pr-btn-radius inline-flex items-center gap-1.5 border border-line bg-surface px-3 py-2 text-xs text-ink-secondary hover:text-ink"
                >
                  <ExternalLink className="h-3.5 w-3.5" /> Open YouTube
                </a>
              </div>

              {(ytDraft.summary || ytDraft.keyConcepts.length > 0) && (
                <div className="pr-card bg-canvas p-4 space-y-4">
                  <div>
                    <p className="text-xs font-semibold text-ink">AI Summary</p>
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
                      <p className="text-xs font-semibold text-ink">3-Step Action Plan</p>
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
                            showToast(`Added ${ytDraft.flashcards.length} cards to ${ws.navLabels.grill}.`, 'success');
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
                        <p className="text-xs font-semibold text-ink">NotebookLM-Ready Notes</p>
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

      <div className="pr-panel p-4 space-y-3 lg:col-span-4">
        <div className="space-y-2">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="pr-heading-sm text-sm font-bold text-ink">
              Video Library ({youtubeSources.length})
            </h3>
            {youtubeSources.length > 0 && (
              <span className="text-[11px] tabular-nums text-ink-muted">
                {watchedCount}/{youtubeSources.length} watched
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
            <div className="flex items-center gap-1">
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
            </div>
          </div>
        )}

        {youtubeSources.length === 0 ? (
          <p className="pr-card bg-canvas p-4 text-xs leading-relaxed text-ink-secondary">
            No videos saved yet. Search or load a lecture on the left and click{' '}
            <strong className="text-ink">Save to Library</strong>.
          </p>
        ) : visibleLibrary.length === 0 ? (
          <p className="py-4 text-center text-xs text-ink-muted">No matching saved videos.</p>
        ) : (
          <div className="space-y-2.5 max-h-[640px] overflow-y-auto pr-1">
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
